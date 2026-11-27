import { definirInterfaz } from './interfaz.js';

/**
 * IUsuarioRepository: Usuarios del inicio de sesion (coleccion usuarios)
 *   contar() -> numero de usuarios
 *   buscarPorId(id) -> usuario | null
 *   buscarPorCorreoConContrasena(correo) -> documento con compararContrasena() | null
 *   listar() -> usuarios ordenados por correo
 *   crear({ correo, contrasena }, { session }) -> documento creado
 *   actualizarRoles(id, roles, { session }) -> documento actualizado | null
 */
export default definirInterfaz('IUsuarioRepository', [
    'contar',
    'buscarPorId',
    'buscarPorCorreoConContrasena',
    'listar',
    'crear',
    'actualizarRoles',
]);
