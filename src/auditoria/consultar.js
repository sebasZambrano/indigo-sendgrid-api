import RechazoSendgrid from '../models/rechazoSendgrid.js';
import BaseAuditoria from '../models/baseAuditoria.js';
import { ofuscarId } from '../auth/ids.js';

const POR_PAGINA = 5;

// 'YYYY-MM-DD' (hora Colombia) -> medianoche Colombia en UTC
const medianocheColombia = (texto, diasMas = 0) => {
    const fecha = new Date(`${texto}T05:00:00Z`);
    fecha.setUTCDate(fecha.getUTCDate() + diasMas);
    return fecha;
};

const aDto = (r) => ({
    id: ofuscarId(r._id),
    baseDatos: r.baseDatos,
    nit: r.nit,
    razonSocial: r.razonSocial ?? null,
    factura: r.factura ?? null,
    toEmail: r.toEmail,
    estado: r.estado,
    tipoFalla: r.tipoFalla,
    codigoSmtp: r.codigoSmtp ?? null,
    reason: r.reason ?? null,
    fechaEnvio: r.fechaEnvio,
    estadoResolucion: r.estadoResolucion ?? null,
    fechaResolucion: r.fechaResolucion ?? null,
});

const escaparRegex = (texto) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Correo completo -> igual al correo; parte -> que lo contenga. Siempre sin distinguir mayusculas
export const patronDestinatario = (texto) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(texto)
    ? new RegExp(`^${escaparRegex(texto)}$`, 'i')
    : new RegExp(escaparRegex(texto), 'i'));

// Filtro de Mongo a partir de los filtros de la pantalla. Listas vacias = sin filtro.
// pendientes: ademas de los estados elegidos, los deferred que aun no se sabe en que terminaron
// destinatarios: correo completo = igual; parte del correo = contiene (sin distinguir mayusculas)
export const construirFiltro = ({ nits = [], facturas = [], destinatarios = [], estados = [], pendientes, desde, hasta }) => {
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

// Rechazos guardados en la coleccion auditresponsesend, paginados.
// totales cuenta por estado sin el filtro de estado (si respeta empresa, facturas y fechas), para que
// el frontend muestre todos los estados como filtros aunque haya uno elegido. total si usa el filtro completo.
export const consultarAuditoria = async ({ pagina = 1, porPagina = POR_PAGINA, ...filtros }) => {
    const filtro = construirFiltro(filtros);
    const sinEstado = construirFiltro({ ...filtros, estados: [], pendientes: false });

    const [empresas, registros, total, totales, pendientes] = await Promise.all([
        filtros.nits?.length
            ? BaseAuditoria.find({ nit: { $in: filtros.nits } }, 'nit nombre baseDatos').lean()
            : [],
        RechazoSendgrid.find(filtro)
            .sort({ fechaEnvio: -1, _id: -1 })
            .skip((pagina - 1) * porPagina)
            .limit(porPagina)
            .lean(),
        RechazoSendgrid.countDocuments(filtro),
        RechazoSendgrid.aggregate([{ $match: sinEstado }, { $group: { _id: '$estado', total: { $sum: 1 } } }]),
        RechazoSendgrid.countDocuments({ ...sinEstado, estado: 'deferred', estadoResolucion: null }),
    ]);

    return {
        empresas: empresas.map(({ nit, nombre, baseDatos }) => ({ nit, nombre, baseDatos })),
        // Por estado, mas 'pendientes' (deferred sin resolver)
        totales: { ...Object.fromEntries(totales.map((t) => [t._id, t.total])), pendientes },
        total,
        pagina,
        porPagina,
        registros: registros.map(aDto),
    };
};

// Todos los rechazos del filtro, uno por uno (para exportar sin cargarlos todos en memoria)
export const recorrerAuditoria = (filtros) =>
    RechazoSendgrid.find(construirFiltro(filtros)).sort({ fechaEnvio: -1, _id: -1 }).lean().cursor();
