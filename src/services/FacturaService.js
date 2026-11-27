import { noEncontrado, solicitudInvalida } from '../core/errores.js';
import { enParalelo, escaparLike } from '../core/sendgridConsulta.js';

// Cada consulta tarda ~1 s en SendGrid sin importar el limit; en paralelo se reduce el tiempo total
const CONSULTAS_SIMULTANEAS = 5;
// La razon social del asunto casi nunca cambia; se guarda para no consultarla en cada busqueda
const VIGENCIA_RAZON_SOCIAL_MS = 60 * 60 * 1000;

// Consulta en vivo de envios de facturas en SendGrid (solo lectura; no escribe en MongoDB)
export default class FacturaService {
    constructor({ sendgrid, bases }) {
        this.sendgrid = sendgrid;
        this.bases = bases;
        // NIT -> { valor: Promise<razonSocial|null>, expira }. Guarda la promesa para que consultas
        // simultaneas del mismo NIT compartan una sola llamada a SendGrid
        this.razonesSociales = new Map();
    }

    // Consulta libre con la sintaxis de SendGrid
    consultarLogs({ query, limit }) {
        return this.sendgrid.consultarLogs({ query, limit });
    }

    // Empresa configurada en la auditoria para el NIT (null si no esta)
    async empresaPorNit(nit) {
        const base = await this.bases.buscarPorNit(nit);
        return base && {
            nit: base.nit,
            digitoVerificacion: base.digitoVerificacion ?? null,
            nombre: base.nombre,
            baseDatos: base.baseDatos,
        };
    }

    // Razon social exacta como aparece en el asunto de los correos del NIT (null si no hay correos)
    #razonSocialDe(nit) {
        const guardada = this.razonesSociales.get(nit);
        if (guardada && guardada.expira > Date.now()) {
            return guardada.valor;
        }

        const valor = this.sendgrid.consultarLogs({ query: `subject LIKE '${escaparLike(nit)};%'`, limit: 1 })
            .then(({ messages: [muestra] = [] }) => muestra?.subject.split(';')[1] ?? null);
        this.razonesSociales.set(nit, { valor, expira: Date.now() + VIGENCIA_RAZON_SOCIAL_MS });

        // Si falla o el NIT aun no tiene correos, no se guarda para reintentar en la proxima busqueda
        valor.then((razon) => razon ?? this.razonesSociales.delete(nit), () => this.razonesSociales.delete(nit));
        return valor;
    }

    // Asunto DIAN: NIT;RazonSocial;NumeroFactura;TipoDocumento;NombreComercial
    // SendGrid solo permite LIKE con % al final, por eso se arma el prefijo completo con la razon social
    async #buscarFactura({ nit, factura, limit }) {
        const prefijoNit = `${escaparLike(nit)};`;
        if (!factura) {
            return this.sendgrid.consultarLogs({ query: `subject LIKE '${prefijoNit}%'`, limit });
        }

        const razonSocial = await this.#razonSocialDe(nit);
        if (razonSocial === null) {
            return { messages: [] };
        }
        return this.sendgrid.consultarLogs({
            query: `subject LIKE '${prefijoNit}${escaparLike(razonSocial)};${escaparLike(factura)};%'`,
            limit,
        });
    }

    // Varios NIT y facturas: una consulta por combinacion, porque SendGrid no permite LIKE con %
    // en medio ni OR. De a CONSULTAS_SIMULTANEAS a la vez. Cada NIT debe estar configurado.
    // -> { empresas, messages } del mas reciente al mas antiguo
    async buscar({ nits, facturas = [], limit = 100 }) {
        if (!nits.length) {
            throw solicitudInvalida('Indique al menos un NIT');
        }
        const empresas = await Promise.all(nits.map((nit) => this.empresaPorNit(nit)));
        const faltantes = nits.filter((_, i) => !empresas[i]);
        if (faltantes.length) {
            throw noEncontrado(`NIT no configurados en las bases: ${faltantes.join(', ')}`);
        }

        const busquedas = nits.flatMap((nit) =>
            (facturas.length ? facturas.map((factura) => ({ nit, factura })) : [{ nit }]));
        const respuestas = await enParalelo(
            busquedas.map((b) => () => this.#buscarFactura({ ...b, limit })),
            CONSULTAS_SIMULTANEAS,
        );

        const mensajes = new Map();
        respuestas.forEach(({ messages = [] }) =>
            messages.forEach((m) => mensajes.set(`${m.sg_message_id}|${m.status}`, m)));

        const messages = [...mensajes.values()]
            .sort((a, b) => b.sg_message_id_created_at.localeCompare(a.sg_message_id_created_at));
        return { empresas, messages };
    }
}
