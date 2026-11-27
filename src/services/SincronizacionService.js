import { conflicto, noEncontrado } from '../core/errores.js';
import { transaccion } from '../core/transaccion.js';
import { aTimestamp, escaparLike } from '../core/sendgridConsulta.js';
import { ESTADOS_AUDITADOS, ESTADOS_RESOLUCION, REGLAS } from '../core/estadosSendgrid.js';

const LIMITE_SENDGRID = 1000;   // maximo por consulta en /v3/logs (no hay paginacion)
const MAX_PAGINAS = 50;
const LOTE_IDS = 100;           // sg_message_id por consulta a SendGrid
const HORAS_REINTENTO = 72;     // SendGrid reintenta un deferred hasta 72 h
// SendGrid solo guarda 30 dias y rechaza (400) un limite inferior mas antiguo; 1 h de margen
const HISTORIAL_SENDGRID_MS = (30 * 24 - 1) * 3600 * 1000;

// Medianoche Colombia (UTC-5) de la fecha inicial, en UTC
const inicioUtc = (fechaInicial) => {
    const fecha = new Date(`${fechaInicial}T05:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaInicial ?? '') || Number.isNaN(fecha.getTime())) {
        throw new Error(`Fecha inicial invalida ("${fechaInicial ?? ''}"); use YYYY-MM-DD`);
    }
    return fecha;
};

const enLotes = (lista, tamano) =>
    Array.from({ length: Math.ceil(lista.length / tamano) }, (_, i) => lista.slice(i * tamano, (i + 1) * tamano));

// '550 5.1.1 The email account...' -> '550 5.1.1'; '421 Try again' -> '421'
const extraerCodigoSmtp = (reason) => {
    const completo = /^([2-5]\d\d)[ -]([2-5]\.\d+\.\d+)/.exec(reason ?? '');
    if (completo) {
        return `${completo[1]} ${completo[2]}`;
    }
    return /^[2-5]\d\d/.exec(reason ?? '')?.[0] ?? null;
};

// Mensaje de SendGrid -> rechazo (null si no aplica)
const aRechazo = (m, { nit, baseDatos, inicio }) => {
    const regla = REGLAS[m.status];
    const fechaEnvio = new Date(m.sg_message_id_created_at);
    const asunto = m.subject ?? '';

    if (!regla || !m.sg_message_id || Number.isNaN(fechaEnvio.getTime())
        || fechaEnvio < inicio || !asunto.startsWith(`${nit};`)) {
        return null;
    }

    // Asunto DIAN 'NIT;RazonSocial;Factura;TipoDocumento;NombreComercial'
    const partes = asunto.split(';').map((p) => p.trim());

    return {
        sgMessageId: m.sg_message_id,
        baseDatos,
        nit,
        razonSocial: partes[1] || null,
        factura: partes[2] || null,
        tipoDocumento: partes[3] || null,
        asunto,
        fromEmail: m.from_email ?? null,
        // En minusculas: la regla de New Relic agrupa por destinatario
        toEmail: (m.to_email ?? '').trim().toLowerCase(),
        estado: m.status,
        tipoFalla: regla.tipoFalla,
        esFinal: regla.esFinal,
        codigoSmtp: extraerCodigoSmtp(m.reason),
        reason: m.reason ?? null,
        fechaEnvio,
    };
};

// Duplicado = misma empresa, factura, destinatario y estado (ej. la misma factura reenviada varias
// veces al mismo correo y bloqueada cada vez). Sin factura (asunto no DIAN) cuenta cada mensaje.
export const claveDuplicado = (r) => (r.factura
    ? { nit: r.nit, factura: r.factura, toEmail: r.toEmail, estado: r.estado }
    : { sgMessageId: r.sgMessageId, estado: r.estado });

// Deja un rechazo por clave: el primer envio (el mas antiguo)
const quitarDuplicados = (rechazos) => {
    const unicos = new Map();
    [...rechazos]
        .sort((a, b) => a.fechaEnvio - b.fechaEnvio)
        .forEach((r) => {
            const clave = JSON.stringify(claveDuplicado(r));
            if (!unicos.has(clave)) unicos.set(clave, r);
        });
    return [...unicos.values()];
};

// Sincroniza SendGrid -> MongoDB por base: lee la empresa (SQL) y las fallas (SendGrid) fuera de la
// transaccion, y guarda rechazos, resoluciones de deferred y el estado de la base en una sola
// transaccion. Despues envia a New Relic lo pendiente del NIT.
export default class SincronizacionService {
    constructor({ bases, empresas, rechazos, sendgrid, newRelicService }) {
        this.bases = bases;
        this.empresas = empresas;
        this.rechazos = rechazos;
        this.sendgrid = sendgrid;
        this.newRelicService = newRelicService;
        this.enCurso = false;
    }

    // 72 h antes del ultimo envio auditado del NIT, nunca antes de la fecha inicial ni de los 30 dias de SendGrid
    async #calcularDesde(nit, inicio) {
        const ultimo = await this.rechazos.ultimoEnvioDeNit(nit);
        const candidatos = [inicio, new Date(Date.now() - HISTORIAL_SENDGRID_MS)];
        if (ultimo) {
            candidatos.push(new Date(ultimo.getTime() - HORAS_REINTENTO * 3600 * 1000));
        }
        return new Date(Math.max(...candidatos.map((f) => f.getTime())));
    }

    // Fallas del NIT desde una fecha, paginando hacia atras (SendGrid devuelve de la mas reciente a la mas antigua)
    async #traerFallas(nit, desde) {
        const estados = ESTADOS_AUDITADOS.map((e) => `'${e}'`).join(', ');
        const base = `subject LIKE '${escaparLike(nit)};%' AND status IN (${estados})`
            + ` AND sg_message_id_created_at >= TIMESTAMP '${aTimestamp(desde)}'`;

        const mensajes = new Map();
        let hasta;

        for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
            const query = hasta ? `${base} AND sg_message_id_created_at <= TIMESTAMP '${hasta}'` : base;
            const { messages = [] } = await this.sendgrid.consultarLogs({ query, limit: LIMITE_SENDGRID });

            // <= hasta repite los mensajes del mismo segundo; el Map los deduplica
            messages.forEach((m) => mensajes.set(`${m.sg_message_id}|${m.status}`, m));

            if (messages.length < LIMITE_SENDGRID) {
                return [...mensajes.values()];
            }

            const masAntigua = messages.reduce(
                (min, m) => (m.sg_message_id_created_at < min ? m.sg_message_id_created_at : min),
                messages[0].sg_message_id_created_at,
            );
            if (masAntigua === hasta) {
                throw new Error(`Mas de ${LIMITE_SENDGRID} fallas en el mismo segundo (${hasta}); no se puede paginar`);
            }
            hasta = masAntigua;
        }

        throw new Error(`Se supero el maximo de ${MAX_PAGINAS} paginas de SendGrid`);
    }

    // Estado actual en SendGrid de los deferred pendientes
    async #traerResoluciones(ids) {
        const resoluciones = [];
        const validos = ids.filter((id) => /^[\w.-]+$/.test(id));

        for (const lote of enLotes(validos, LOTE_IDS)) {
            const { messages = [] } = await this.sendgrid.consultarLogs({
                query: `sg_message_id IN (${lote.map((id) => `'${id}'`).join(', ')})`,
                limit: LIMITE_SENDGRID,
            });
            messages
                .filter((m) => ESTADOS_RESOLUCION.includes(m.status))
                .forEach((m) => resoluciones.push({ sgMessageId: m.sg_message_id, estado: m.status }));
        }
        return resoluciones;
    }

    // En que termino cada deferred pendiente: primero por otra falla guardada del mismo mensaje
    // (bounced/blocked/dropped) y si no, por su estado actual en SendGrid (ej. delivered)
    async #resolverDeferred(nit, resolucionesSendGrid, session) {
        const ids = await this.rechazos.idsDeferredPendientes(nit, { session });
        const esPendiente = new Set(ids);

        const resolucion = new Map();
        const fallas = await this.rechazos.estadosNoDeferredDe(ids, { session });
        fallas.forEach((f) => resolucion.set(f.sgMessageId, f.estado));
        resolucionesSendGrid
            .filter((r) => esPendiente.has(r.sgMessageId) && !resolucion.has(r.sgMessageId))
            .forEach((r) => resolucion.set(r.sgMessageId, r.estado));

        const resueltos = await this.rechazos.resolverDeferred([...resolucion], { session });
        return { deferredResueltos: resueltos, deferredPendientes: ids.length - resueltos };
    }

    async #sincronizarBase(base) {
        // Lecturas externas (fuera de la transaccion)
        const inicio = inicioUtc(base.fechaInicial);
        const empresa = await this.empresas.leerDeBase(base.baseDatos);
        const { nit } = empresa;
        const desde = await this.#calcularDesde(nit, inicio);
        const pendientes = await this.rechazos.idsDeferredPendientes(nit);
        const fallas = await this.#traerFallas(nit, desde);
        const resoluciones = await this.#traerResoluciones(pendientes);

        const todos = fallas.map((m) => aRechazo(m, { nit, baseDatos: base.baseDatos, inicio })).filter(Boolean);
        const rechazos = quitarDuplicados(todos);

        // Escrituras en MongoDB: todo o nada
        const { guardados, deferred } = await transaccion(async (session) => {
            const resultado = {
                guardados: await this.rechazos.guardarSinDuplicados(rechazos, claveDuplicado, { session }),
                deferred: await this.#resolverDeferred(nit, resoluciones, session),
            };
            // Refresca la empresa por si cambio en INEMPRESU
            await this.bases.registrarSincronizacion(base._id, {
                nit,
                digitoVerificacion: empresa.digitoVerificacion,
                nombre: empresa.nombre,
                ultimaSincronizacion: new Date(),
                ultimoError: null,
            }, { session });
            return resultado;
        });

        // Rechazos del NIT en Mongo que aun no estan en New Relic (si APIKEY_NEW_RELIC esta configurada)
        const newRelic = this.newRelicService.tieneClave() ? await this.newRelicService.enviarPendientes(nit) : undefined;

        return {
            baseDatos: base.baseDatos,
            nit,
            desde: desde.toISOString(),

            leidosSendGrid: fallas.length,
            ...guardados,
            // Repetidos dentro de lo leido de SendGrid; los que ya estaban en Mongo simplemente no se insertan
            duplicadosOmitidos: todos.length - rechazos.length,
            ...deferred,
            newRelic,
        };
    }

    // Sincroniza las bases activas, o solo las de los NIT indicados
    async sincronizar({ nits = [] } = {}) {
        if (this.enCurso) {
            throw conflicto('Ya hay una sincronizacion en curso');
        }

        this.enCurso = true;
        try {
            const bases = await this.bases.listarParaSincronizar(nits);
            if (nits.length && bases.length === 0) {
                throw noEncontrado(`Los NIT ${nits.join(', ')} no estan en las bases configuradas para la auditoria`);
            }

            const resultados = [];
            for (const base of bases) {
                try {
                    resultados.push(await this.#sincronizarBase(base));
                } catch (err) {
                    console.error(`❌ Auditoria ${base.baseDatos}:`, err.message, err.detalle ?? '');
                    await transaccion((session) => this.bases.registrarSincronizacion(
                        base._id,
                        { ultimaSincronizacion: new Date(), ultimoError: err.message },
                        { session },
                    ));
                    resultados.push({ baseDatos: base.baseDatos, error: err.message });
                }
            }
            return resultados;
        } finally {
            this.enCurso = false;
        }
    }
}
