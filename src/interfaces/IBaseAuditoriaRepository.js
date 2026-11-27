import { definirInterfaz } from './interfaz.js';

/**
 * IBaseAuditoriaRepository: Bases de Azure SQL configuradas para la auditoria (coleccion basesauditoria)
 *   listar() -> bases ordenadas por nombre
 *   listarParaSincronizar(nits) -> bases de esos NIT, o las activas si nits esta vacio
 *   buscarPorNit(nit) -> base | null
 *   buscarPorNits(nits) -> bases
 *   crear(datos, { session }) -> base
 *   actualizar(id, datos, { session }) -> base | null
 *   eliminar(id, { session }) -> base eliminada | null
 *   registrarSincronizacion(id, cambios, { session })
 */
export default definirInterfaz('IBaseAuditoriaRepository', [
    'listar',
    'listarParaSincronizar',
    'buscarPorNit',
    'buscarPorNits',
    'crear',
    'actualizar',
    'eliminar',
    'registrarSincronizacion',
]);
