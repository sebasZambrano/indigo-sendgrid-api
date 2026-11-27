import { getPool } from '../conexion/sql.js';
import IEmpresaRepository from '../interfaces/IEmpresaRepository.js';

// Azure SQL solo aporta la empresa de cada base (solo lectura).
// dbo.spAuditResponseSendEmpresa esta en sql/spAuditResponseSend.sql
export default class EmpresaSqlRepository extends IEmpresaRepository {
    async leerDeBase(baseDatos) {
        const pool = await getPool(baseDatos);
        const { recordset: [empresa] } = await pool.request().execute('dbo.spAuditResponseSendEmpresa');

        if (!empresa?.nit) {
            throw new Error(`dbo.INEMPRESU de ${baseDatos} no tiene empresa`);
        }
        return {
            nit: empresa.nit,
            digitoVerificacion: empresa.digitoVerificacion?.toString() ?? null,
            nombre: empresa.nombre,
        };
    }

    conectar(baseDatos) {
        return getPool(baseDatos);
    }
}
