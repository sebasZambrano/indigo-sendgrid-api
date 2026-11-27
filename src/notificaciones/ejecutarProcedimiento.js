import { validarFechas } from './fechas.js';
const PROCEDIMIENTO = 'dbo.spConsultarNotificacionesFactura';
const numerosError = error => [error, error?.originalError?.info, ...(error?.precedingErrors ?? [])]
    .map(dato => dato?.number);

// Contrato unico con sql/spConsultarNotificacionesFactura.sql.
// NULL sin facturas selecciona la rama de consulta por estado; nunca se omiten filtros.
export async function ejecutarProcedimiento(pool, sql, { facturas, status, max, desde, hasta, orden = 'DESC' }) {
    validarFechas(desde, hasta);
    if (!['ASC', 'DESC'].includes(orden)) { const error = new Error('Orden debe ser ASC o DESC'); error.status = 400; throw error; }
    try {
        return await pool.request()
            .input('Facturas', sql.NVarChar(sql.MAX), facturas.length ? JSON.stringify(facturas) : null)
            .input('Status', sql.Bit, status)
            .input('Max', sql.Int, max)
            .input('Desde', sql.Date, desde)
            .input('Hasta', sql.Date, hasta)
            .input('Orden', sql.VarChar(4), orden)
            .execute(PROCEDIMIENTO);
    } catch (error) {
        if (numerosError(error).some(numero => [8144, 8145, 201, 50010].includes(numero))) {
            const incompatible = new Error('El procedimiento instalado no coincide con la version del backend. Ejecute backend/sql/spConsultarNotificacionesFactura.sql en esta base (guardar el archivo local no lo actualiza). Luego vuelva a consultar');
            incompatible.cause = error;
            throw incompatible;
        }
        throw error;
    }
}
