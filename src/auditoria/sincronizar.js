import { consultarLogs, escaparLike } from '../sendgrid/logs.js';
import { leerEmpresaDeBase } from '../empresas/empresas.js';
import BaseAuditoria from '../models/baseAuditoria.js';
import RechazoSendgrid from '../models/rechazoSendgrid.js';
import { INDIGO_CONFIG } from '../env/env.js';
import { ESTADOS_AUDITADOS, ESTADOS_RESOLUCION, REGLAS } from './estados.js';
import { enviarRechazosANewRelic } from './newrelic.js';
import { crearEjecucionUnica, mapConLimite } from '../core/concurrencia.js';

const LIMITE_SENDGRID = 1000;   // maximo por consulta en /v3/logs (no hay paginacion)
const MAX_PAGINAS = 50;
const LOTE_IDS = 100;           // sg_message_id por consulta a SendGrid
const HORAS_REINTENTO = 72;     // SendGrid reintenta un deferred hasta 72 h
// SendGrid solo guarda 30 dias y rechaza (400) un limite inferior mas antiguo; 1 h de margen
// para que no se pase mientras pagina
const HISTORIAL_SENDGRID_MS = (30 * 24 - 1) * 3600 * 1000;

// Medianoche Colombia (UTC-5) de la fecha inicial, en UTC
const inicioUtc = (fechaInicial) => {
    const fecha = new Date(`${fechaInicial}T05:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaInicial ?? '') || Number.isNaN(fecha.getTime())) {
        throw new Error(`Fecha inicial invalida ("${fechaInicial ?? ''}"); use YYYY-MM-DD`);
    }
    return fecha;
};

// Formato que acepta SendGrid en TIMESTAMP '...'
const aTimestamp = (fecha) => fecha.toISOString().replace(/\.\d{3}Z$/, 'Z');

const enLotes = (lista, tamano) =>
    Array.from({ length: Math.ceil(lista.length / tamano) }, (_, i) => lista.slice(i * tamano, (i + 1) * tamano));

// 72 h antes del ultimo envio auditado del NIT (un envio reciente puede haber cambiado de estado
// despues de la ultima corrida), nunca antes de la fecha inicial ni de los 30 dias de SendGrid
const calcularDesde = async (nit, inicio) => {
    const ultimo = await RechazoSendgrid.findOne({ nit }, 'fechaEnvio').sort({ fechaEnvio: -1 }).lean();
    const candidatos = [inicio, new Date(Date.now() - HISTORIAL_SENDGRID_MS)];
    if (ultimo) {
        candidatos.push(new Date(ultimo.fechaEnvio.getTime() - HORAS_REINTENTO * 3600 * 1000));
    }
    return new Date(Math.max(...candidatos.map((f) => f.getTime())));
};

// Trae de SendGrid las fallas del NIT desde una fecha, paginando hacia atras por fecha.
// SendGrid devuelve los mensajes del mas reciente al mas antiguo.
const traerFallas = async (nit, desde) => {
    const estados = ESTADOS_AUDITADOS.map((e) => `'${e}'`).join(', ');
    const base = `subject LIKE '${escaparLike(nit)};%' AND status IN (${estados})`
        + ` AND sg_message_id_created_at >= TIMESTAMP '${aTimestamp(desde)}'`;

    const mensajes = new Map();
    let hasta;

    for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
        const query = hasta ? `${base} AND sg_message_id_created_at <= TIMESTAMP '${hasta}'` : base;
        const { messages = [] } = await consultarLogs({ query, limit: LIMITE_SENDGRID });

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
};

// Estado actual en SendGrid de los deferred pendientes
const traerResoluciones = async (ids) => {
    const resoluciones = [];
    const validos = ids.filter((id) => /^[\w.-]+$/.test(id));

    for (const lote of enLotes(validos, LOTE_IDS)) {
        const { messages = [] } = await consultarLogs({
            query: `sg_message_id IN (${lote.map((id) => `'${id}'`).join(', ')})`,
            limit: LIMITE_SENDGRID,
        });

        messages
            .filter((m) => ESTADOS_RESOLUCION.includes(m.status))
            .forEach((m) => resoluciones.push({ sgMessageId: m.sg_message_id, estado: m.status }));
    }
    return resoluciones;
};

// '550 5.1.1 The email account...' -> '550 5.1.1'; '421 Try again' -> '421'
const extraerCodigoSmtp = (reason) => {
    const completo = /^([2-5]\d\d)[ -]([2-5]\.\d+\.\d+)/.exec(reason ?? '');
    if (completo) {
        return `${completo[1]} ${completo[2]}`;
    }
    return /^[2-5]\d\d/.exec(reason ?? '')?.[0] ?? null;
};

// Mensaje de SendGrid -> documento de auditresponsesend (null si no aplica)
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

// Inserta las fallas nuevas sin duplicados y actualiza el reason del mismo mensaje si cambio.
// El upsert busca por la clave de duplicado: si ya hay un rechazo de esa factura, destinatario y
// estado (aunque sea de otro envio), no se inserta otro.
const guardarRechazos = async (todos) => {
    const rechazos = quitarDuplicados(todos);
    const duplicadosEnLote = todos.length - rechazos.length;
    if (rechazos.length === 0) {
        return { insertados: 0, actualizados: 0, duplicadosOmitidos: duplicadosEnLote };
    }

    const ahora = new Date();
    const resultado = await RechazoSendgrid.bulkWrite(rechazos.flatMap((r) => [
        {
            updateOne: {
                filter: claveDuplicado(r),
                update: { $setOnInsert: { ...r, estadoResolucion: null, fechaRegistro: ahora, fechaActualizacion: ahora } },
                upsert: true,
            },
        },
        {
            updateOne: {
                filter: { sgMessageId: r.sgMessageId, estado: r.estado, reason: { $ne: r.reason } },
                update: { $set: { reason: r.reason, codigoSmtp: r.codigoSmtp, fechaActualizacion: ahora } },
            },
        },
    ]));

    return {
        insertados: resultado.upsertedCount,
        actualizados: resultado.modifiedCount,
        // Repetidos dentro de lo leido de SendGrid; los que ya estaban en Mongo simplemente no se insertan
        duplicadosOmitidos: duplicadosEnLote,
    };
};

// Marca en que termino cada deferred pendiente del NIT: primero por otra falla guardada del mismo
// mensaje (bounced/blocked/dropped) y si no, por su estado actual en SendGrid (ej. delivered)
const resolverDeferred = async (nit, resolucionesSendGrid) => {
    const pendientes = await RechazoSendgrid
        .find({ nit, estado: 'deferred', estadoResolucion: null }, 'sgMessageId').lean();
    const ids = pendientes.map((p) => p.sgMessageId);
    const esPendiente = new Set(ids);

    const resolucion = new Map();
    const fallas = await RechazoSendgrid
        .find({ sgMessageId: { $in: ids }, estado: { $ne: 'deferred' } }, 'sgMessageId estado').lean();
    fallas.forEach((f) => resolucion.set(f.sgMessageId, f.estado));
    resolucionesSendGrid
        .filter((r) => esPendiente.has(r.sgMessageId) && !resolucion.has(r.sgMessageId))
        .forEach((r) => resolucion.set(r.sgMessageId, r.estado));

    let resueltos = 0;
    if (resolucion.size > 0) {
        const ahora = new Date();
        const resultado = await RechazoSendgrid.bulkWrite([...resolucion].map(([sgMessageId, estado]) => ({
            updateOne: {
                filter: { sgMessageId, estado: 'deferred', estadoResolucion: null },
                update: { $set: { estadoResolucion: estado, fechaResolucion: ahora, fechaActualizacion: ahora } },
            },
        })));
        resueltos = resultado.modifiedCount;
    }

    return { deferredResueltos: resueltos, deferredPendientes: ids.length - resueltos };
};

const sincronizarBase = async (base) => {
    const inicio = inicioUtc(base.fechaInicial);
    const empresa = await leerEmpresaDeBase(base.baseDatos);
    const { nit } = empresa;

    const desde = await calcularDesde(nit, inicio);
    const pendientes = await RechazoSendgrid
        .find({ nit, estado: 'deferred', estadoResolucion: null }, 'sgMessageId').lean();

    const fallas = await traerFallas(nit, desde);
    const resoluciones = await traerResoluciones(pendientes.map((p) => p.sgMessageId));

    const rechazos = fallas.map((m) => aRechazo(m, { nit, baseDatos: base.baseDatos, inicio })).filter(Boolean);
    const guardados = await guardarRechazos(rechazos);
    const deferred = await resolverDeferred(nit, resoluciones);
    // Rechazos del NIT en Mongo que aun no estan en New Relic (si APIKEY_NEW_RELIC esta configurada)
    const newRelic = INDIGO_CONFIG.newRelic.apiKey ? await enviarRechazosANewRelic(nit) : undefined;

    // Refresca la empresa por si cambio en INEMPRESU
    await BaseAuditoria.updateOne({ _id: base._id }, {
        nit,
        digitoVerificacion: empresa.digitoVerificacion,
        nombre: empresa.nombre,
        ultimaSincronizacion: new Date(),
        ultimoError: null,
    });

    return {
        baseDatos: base.baseDatos,
        nit,
        desde: desde.toISOString(),

        leidosSendGrid: fallas.length,
        ...guardados,
        ...deferred,
        newRelic,
    };
};

// Una sincronizacion por base a la vez: bases distintas corren en paralelo y, si piden una base
// que ya se esta sincronizando (ej. el watcher y un usuario), se espera esa misma ejecucion.
const sincronizarUnaVez = crearEjecucionUnica();

const sincronizarBaseSegura = (base) => sincronizarUnaVez(base.baseDatos, async () => {
    try {
        return await sincronizarBase(base);
    } catch (err) {
        console.error(`❌ Auditoria ${base.baseDatos}:`, err.message, err.detalle ?? '');
        await BaseAuditoria.updateOne({ _id: base._id }, { ultimaSincronizacion: new Date(), ultimoError: err.message });
        return { baseDatos: base.baseDatos, error: err.message };
    }
});

// Bases que se estan sincronizando en este momento
export const basesSincronizando = () => sincronizarUnaVez.enCurso();

// Sincroniza las bases activas de basesauditoria, o solo las de los NIT indicados.
// No bloquea otras sincronizaciones: atiende hasta SYNC_CONCURRENCIA bases en paralelo.
export const sincronizarAuditoria = async ({ nits = [] } = {}) => {
    const bases = await BaseAuditoria
        .find(nits.length ? { nit: { $in: nits } } : { activo: true })
        .sort({ baseDatos: 1 })
        .lean();
    if (nits.length && bases.length === 0) {
        const error = new Error(`Los NIT ${nits.join(', ')} no estan en las bases configuradas para la auditoria`);
        error.status = 404;
        throw error;
    }

    const resultados = await mapConLimite(bases, INDIGO_CONFIG.concurrencia.sincronizacion, sincronizarBaseSegura);
    return resultados.map((r, i) => (r.status === 'fulfilled'
        ? r.value
        : { baseDatos: bases[i].baseDatos, error: r.reason?.message ?? 'Error desconocido' }));
};
