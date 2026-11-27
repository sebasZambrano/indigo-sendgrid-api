import { getPool } from '../conexion/sql.js';
import BaseAuditoria from '../models/baseAuditoria.js';

// Empresa de dbo.INEMPRESU de una base de Azure SQL (una sola fila por base).
// dbo.spAuditResponseSendEmpresa esta en sql/spAuditResponseSend.sql
export const leerEmpresaDeBase = async (baseDatos) => {
    const pool = await getPool(baseDatos);
    const { recordset: [empresa] } = await pool.request()
        .execute('dbo.spAuditResponseSendEmpresa');

    if (!empresa?.nit) {
        throw new Error(`dbo.INEMPRESU de ${baseDatos} no tiene empresa`);
    }
    return { ...empresa, digitoVerificacion: empresa.digitoVerificacion?.toString() ?? null };
};

// Busca el NIT entre las bases configuradas en la auditoria (coleccion basesauditoria)
export const buscarEmpresaPorNit = async (nit) => {
    const base = await BaseAuditoria.findOne({ nit }).lean();
    return base && {
        nit: base.nit,
        digitoVerificacion: base.digitoVerificacion ?? null,
        nombre: base.nombre,
        baseDatos: base.baseDatos,
    };
};
