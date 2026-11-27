import { definirInterfaz } from './interfaz.js';

/**
 * IEmpresaRepository: Empresa de cada base de Azure SQL (dbo.INEMPRESU via dbo.spAuditResponseSendEmpresa). Solo lectura
 *   leerDeBase(baseDatos) -> { nit, digitoVerificacion, nombre }
 *   conectar(baseDatos) -> abre el pool de conexiones
 */
export default definirInterfaz('IEmpresaRepository', [
    'leerDeBase',
    'conectar',
]);
