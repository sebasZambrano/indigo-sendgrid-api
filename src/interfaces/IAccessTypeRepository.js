import { definirInterfaz } from './interfaz.js';

/**
 * IAccessTypeRepository: Catalogo de tipos de acceso de las rutas (coleccion accesstype)
 *   listar({ session }) -> tipos ordenados por codigo
 *   existe(id, { session }) -> boolean
 *   asegurar(tipos, { session }) -> crea los que falten por codigo
 */
export default definirInterfaz('IAccessTypeRepository', [
    'listar',
    'existe',
    'asegurar',
]);
