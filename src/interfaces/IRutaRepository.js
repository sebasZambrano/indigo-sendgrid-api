import { definirInterfaz } from './interfaz.js';

/**
 * IRutaRepository: Rutas dinamicas del frontend (coleccion rutasseguridad)
 *   listar({ soloActivas }, { session }) -> rutas con accessType, ordenadas
 *   buscarPorId(id, { session }) -> ruta con accessType | null
 *   contar({ session }) -> numero de rutas
 *   ultimoOrden({ session }) -> mayor orden o 0
 *   ordenes({ session }) -> [{ id, orden }] en el orden actual
 *   vecina(orden, direccion, { session }) -> ruta anterior/siguiente | null
 *   crear(datos, { session }) -> ruta
 *   crearVarias(rutas, { session })
 *   actualizar(id, datos, { session }) -> ruta | null
 *   eliminar(id, { session }) -> ruta eliminada | null
 *   asignarOrdenes([{ id, orden }], { session })
 */
export default definirInterfaz('IRutaRepository', [
    'listar',
    'buscarPorId',
    'contar',
    'ultimoOrden',
    'ordenes',
    'vecina',
    'crear',
    'crearVarias',
    'actualizar',
    'eliminar',
    'asignarOrdenes',
]);
