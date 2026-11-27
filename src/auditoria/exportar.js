import { recorrerAuditoria } from './consultar.js';

// Tope de filas por exportacion: el Excel/PDF se arma en el navegador
export const MAX_EXPORTAR = 50000;

// Todos los rechazos del filtro (sin paginacion), con los campos que van en el Excel/PDF
export const exportarAuditoria = async (filtros) => {
    const registros = [];
    for await (const r of recorrerAuditoria(filtros)) {
        if (registros.length === MAX_EXPORTAR) {
            const error = new Error(`La busqueda tiene mas de ${MAX_EXPORTAR} rechazos; acote los filtros para exportar`);
            error.status = 400;
            throw error;
        }
        registros.push({
            fechaEnvio: r.fechaEnvio,
            baseDatos: r.baseDatos,
            nit: r.nit,
            razonSocial: r.razonSocial ?? null,
            factura: r.factura ?? null,
            tipoDocumento: r.tipoDocumento ?? null,
            toEmail: r.toEmail,
            fromEmail: r.fromEmail ?? null,
            estado: r.estado,
            tipoFalla: r.tipoFalla,
            esFinal: r.esFinal,
            codigoSmtp: r.codigoSmtp ?? null,
            reason: r.reason ?? null,
            estadoResolucion: r.estadoResolucion ?? null,
            fechaResolucion: r.fechaResolucion ?? null,
            sgMessageId: r.sgMessageId,
        });
    }
    return registros;
};
