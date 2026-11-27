import { ejecutarProcedimiento } from './ejecutarProcedimiento.js';
import { getPool, sql } from '../conexion/sql.js';
import BaseAuditoria from '../models/baseAuditoria.js';
import { INDIGO_CONFIG } from '../env/env.js';
import { mapConLimite } from '../core/concurrencia.js';

// Empresas que se pueden consultar: las bases activas configuradas en la auditoria (basesauditoria)
export const listarEmpresas = async () => {
    const bases = await BaseAuditoria.find({ activo: true }, 'nit nombre baseDatos').sort({ nombre: 1 }).lean();
    return bases.map((b) => ({ nit: b.nit, nombre: b.nombre ?? b.baseDatos, baseDatos: b.baseDatos }));
};

// Maximo de notificaciones por base (las mas recientes); el SP admite hasta 5000
export const MAX_POR_BASE = 500;

// Ejecuta dbo.spConsultarNotificacionesFactura (sql/spConsultarNotificacionesFactura.sql) en la base de cada NIT.
// facturas: [] = cualquier factura (entonces status es obligatorio)
// status: null = todas, 0 = aun no enviadas, 1 = enviadas
export const consultarNotificaciones = async ({ nits, facturas = [], status = null, desde, hasta, orden = 'DESC' }) => {
    const bases = await BaseAuditoria.find({ nit: { $in: nits } }, 'nit nombre baseDatos').lean();
    const faltantes = nits.filter((nit) => !bases.some((b) => b.nit === nit));
    if (faltantes.length) {
        const error = new Error(`NIT no configurados en las bases: ${faltantes.join(', ')}`);
        error.status = 404;
        throw error;
    }

    const notificaciones = [];
    const errores = [];
    // Bases que devolvieron el maximo: puede haber mas notificaciones que no se muestran
    const truncadas = [];

    // Cada base es una Azure SQL distinta: se consultan en paralelo (hasta NOTIFICACIONES_CONCURRENCIA)
    // y una base lenta o con error no retrasa ni tumba a las demas
    const resultados = await mapConLimite(bases, INDIGO_CONFIG.concurrencia.notificaciones, async (base) => {
        const pool = await getPool(base.baseDatos);
        const { recordset } = await ejecutarProcedimiento(pool, sql, {
            facturas, status, desde, hasta, orden, max: MAX_POR_BASE,
        });
        return recordset;
    });

    // Se arma la respuesta en el orden de las bases, sin importar cual termino primero
    resultados.forEach((resultado, i) => {
        const base = bases[i];
        if (resultado.status === 'rejected') {
            console.error(`❌ Notificaciones ${base.baseDatos}:`, resultado.reason?.message);
            errores.push({ nit: base.nit, baseDatos: base.baseDatos, error: resultado.reason?.message ?? 'Error desconocido' });
            return;
        }

        const recordset = resultado.value;
        if (recordset.length >= MAX_POR_BASE) {
            truncadas.push(base.nit);
        }
        recordset.slice(0, MAX_POR_BASE).forEach((r) => notificaciones.push({
            nit: base.nit,
            empresa: base.nombre ?? base.baseDatos,
            factura: r.Factura,
            id: r.Id,
            documentoElectronicoId: r.ElectronicDocumentId,
            correo: r.Email,
            enviado: r.Status === true || r.Status === 1,
            fechaCreacion: r.CreationDate,
            fechaEnvio: r.ShippingDate,
        }));
    });

    // Orden global cuando se consultan varias empresas; SQL ya aplico TOP por base.
    const direccion = orden === 'ASC' ? 1 : -1;
    notificaciones.sort((a, b) => direccion * (
        (new Date(a.fechaCreacion).getTime() - new Date(b.fechaCreacion).getTime())
        || String(a.id).localeCompare(String(b.id), 'en', { numeric: true })
        || a.nit.localeCompare(b.nit)
    ));
    return {
        empresas: bases.map((b) => ({ nit: b.nit, nombre: b.nombre ?? b.baseDatos, baseDatos: b.baseDatos })),
        notificaciones,
        errores,
        maxPorBase: MAX_POR_BASE,
        truncadas,
    };
};
