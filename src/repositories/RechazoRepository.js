import RechazoSendgrid from '../models/rechazoSendgrid.js';
import IRechazoRepository from '../interfaces/IRechazoRepository.js';
import { patronDestinatario } from '../auditoria/consultar.js';

// 'YYYY-MM-DD' (hora Colombia) -> medianoche Colombia en UTC
const medianocheColombia = (texto, diasMas = 0) => {
    const fecha = new Date(`${texto}T05:00:00Z`);
    fecha.setUTCDate(fecha.getUTCDate() + diasMas);
    return fecha;
};

// Filtros de la pantalla -> filtro de Mongo. Listas vacias = sin filtro.
// pendientes: ademas de los estados elegidos, los deferred que aun no se sabe en que terminaron
const filtroDe = ({ nits = [], facturas = [], destinatarios = [], estados = [], pendientes, desde, hasta } = {}) => {
    const filtro = {};
    if (nits.length) filtro.nit = { $in: nits };
    if (facturas.length) filtro.factura = { $in: facturas };
    if (destinatarios.length) filtro.toEmail = { $in: destinatarios.map(patronDestinatario) };

    const porEstado = [];
    if (estados.length) porEstado.push({ estado: { $in: estados } });
    if (pendientes) porEstado.push({ estado: 'deferred', estadoResolucion: null });
    if (porEstado.length === 1) Object.assign(filtro, porEstado[0]);
    if (porEstado.length > 1) filtro.$or = porEstado;

    if (desde || hasta) {
        filtro.fechaEnvio = {
            ...(desde && { $gte: medianocheColombia(desde) }),
            ...(hasta && { $lt: medianocheColombia(hasta, 1) }),
        };
    }
    return filtro;
};

// Pendientes de procesar para New Relic (null tambien cubre los guardados antes de la integracion)
const filtroPendientesNewRelic = (nit) => ({ ...(nit && { nit }), enviadoNewRelic: null });

const filtroAnterioresA = (fecha, { soloProcesadosNewRelic }) => ({
    fechaEnvio: { $lt: fecha },
    ...(soloProcesadosNewRelic && { enviadoNewRelic: { $ne: null } }),
});

const ORDEN_RECIENTES = { fechaEnvio: -1, _id: -1 };

export default class RechazoRepository extends IRechazoRepository {
    // ---- Consultas de la pantalla ----

    consultarPagina(filtros, { pagina, porPagina }) {
        return RechazoSendgrid.find(filtroDe(filtros))
            .sort(ORDEN_RECIENTES)
            .skip((pagina - 1) * porPagina)
            .limit(porPagina)
            .lean();
    }

    contar(filtros) {
        return RechazoSendgrid.countDocuments(filtroDe(filtros));
    }

    async totalesPorEstado(filtros) {
        const totales = await RechazoSendgrid.aggregate([
            { $match: filtroDe(filtros) },
            { $group: { _id: '$estado', total: { $sum: 1 } } },
        ]);
        return Object.fromEntries(totales.map((t) => [t._id, t.total]));
    }

    // Uno por uno, sin cargar todo en memoria (exportacion)
    recorrer(filtros) {
        return RechazoSendgrid.find(filtroDe(filtros)).sort(ORDEN_RECIENTES).lean().cursor();
    }

    // ---- Sincronizacion ----

    async ultimoEnvioDeNit(nit) {
        const ultimo = await RechazoSendgrid.findOne({ nit }, 'fechaEnvio').sort({ fechaEnvio: -1 }).lean();
        return ultimo?.fechaEnvio ?? null;
    }

    async idsDeferredPendientes(nit, { session } = {}) {
        const pendientes = await RechazoSendgrid
            .find({ nit, estado: 'deferred', estadoResolucion: null }, 'sgMessageId')
            .session(session ?? null)
            .lean();
        return pendientes.map((p) => p.sgMessageId);
    }

    estadosNoDeferredDe(sgMessageIds, { session } = {}) {
        return RechazoSendgrid
            .find({ sgMessageId: { $in: sgMessageIds }, estado: { $ne: 'deferred' } }, 'sgMessageId estado')
            .session(session ?? null)
            .lean();
    }

    // Upsert por la clave de duplicado: si ya hay un rechazo con esa clave (aunque sea de otro envio)
    // no se inserta otro. Del mismo mensaje se actualiza el reason si cambio.
    async guardarSinDuplicados(rechazos, claveDuplicado, { session } = {}) {
        if (!rechazos.length) return { insertados: 0, actualizados: 0 };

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
        ]), { session });

        return { insertados: resultado.upsertedCount, actualizados: resultado.modifiedCount };
    }

    async resolverDeferred(resoluciones, { session } = {}) {
        if (!resoluciones.length) return 0;
        const ahora = new Date();
        const resultado = await RechazoSendgrid.bulkWrite(resoluciones.map(([sgMessageId, estado]) => ({
            updateOne: {
                filter: { sgMessageId, estado: 'deferred', estadoResolucion: null },
                update: { $set: { estadoResolucion: estado, fechaResolucion: ahora, fechaActualizacion: ahora } },
            },
        })), { session });
        return resultado.modifiedCount;
    }

    // ---- New Relic ----

    pendientesNewRelic(nit, limite) {
        return RechazoSendgrid.find(filtroPendientesNewRelic(nit)).sort({ fechaEnvio: 1, _id: 1 }).limit(limite).lean();
    }

    contarPendientesNewRelic(nit) {
        return RechazoSendgrid.countDocuments(filtroPendientesNewRelic(nit));
    }

    async estadisticasNewRelic() {
        const total = await RechazoSendgrid.estimatedDocumentCount();
        const pendientes = await RechazoSendgrid.countDocuments(filtroPendientesNewRelic());
        const omitidos = await RechazoSendgrid.countDocuments({ omitidoNewRelic: true });
        const ultimo = await RechazoSendgrid.findOne({ enviadoNewRelic: { $ne: null } }, 'enviadoNewRelic')
            .sort({ enviadoNewRelic: -1 })
            .lean();
        return { total, pendientes, omitidos, ultimoEnvio: ultimo?.enviadoNewRelic ?? null };
    }

    async paresEnviadosNewRelic(correos, estados) {
        const pares = await RechazoSendgrid.aggregate([
            {
                $match: {
                    toEmail: { $in: correos },
                    estado: { $in: estados },
                    enviadoNewRelic: { $ne: null },
                    omitidoNewRelic: { $ne: true },
                },
            },
            { $group: { _id: { toEmail: '$toEmail', estado: '$estado' } } },
        ]);
        return pares.map(({ _id }) => _id);
    }

    async todosParesEnviadosNewRelic() {
        const pares = await RechazoSendgrid.aggregate([
            { $match: { enviadoNewRelic: { $ne: null }, omitidoNewRelic: { $ne: true } } },
            { $group: { _id: { toEmail: { $toLower: '$toEmail' }, estado: '$estado' } } },
        ]);
        return pares.map(({ _id }) => _id);
    }

    marcarNewRelic(ids, omitido, fecha, { session } = {}) {
        if (!ids.length) return Promise.resolve();
        return RechazoSendgrid.updateMany(
            { _id: { $in: ids } },
            { $set: { enviadoNewRelic: fecha, omitidoNewRelic: omitido } },
            { session },
        );
    }

    // ---- Limpieza y duplicados ----

    contarAnterioresA(fecha, opciones) {
        return RechazoSendgrid.countDocuments(filtroAnterioresA(fecha, opciones));
    }

    async eliminarAnterioresA(fecha, opciones, { session } = {}) {
        const { deletedCount } = await RechazoSendgrid.deleteMany(filtroAnterioresA(fecha, opciones), { session });
        return deletedCount;
    }

    // Mismo NIT, factura, destinatario y estado; ids del mas antiguo al mas reciente
    gruposDuplicados({ session } = {}) {
        return RechazoSendgrid.aggregate([
            { $match: { factura: { $ne: null } } },
            { $sort: { fechaEnvio: 1, _id: 1 } },
            {
                $group: {
                    _id: { nit: '$nit', factura: '$factura', toEmail: { $toLower: '$toEmail' }, estado: '$estado' },
                    ids: { $push: '$_id' },
                    total: { $sum: 1 },
                },
            },
            { $match: { total: { $gt: 1 } } },
        ], { allowDiskUse: true }).session(session ?? null);
    }

    correosAMinusculas({ session } = {}) {
        return RechazoSendgrid.updateMany({ toEmail: /[A-Z]/ }, [{ $set: { toEmail: { $toLower: '$toEmail' } } }], { session, updatePipeline: true });
    }

    async eliminarPorIds(ids, { session } = {}) {
        if (!ids.length) return 0;
        const { deletedCount } = await RechazoSendgrid.deleteMany({ _id: { $in: ids } }, { session });
        return deletedCount;
    }
}
