// Regla de roles de las vistas (coleccion rutasseguridad), usada para listar rutas y al ejecutar la API:
// - Solo invitado: los roles no aplican.
// - Publica o privada SIN roles: no restringe por rol (ejecutar sigue dependiendo de las acciones del rol).
// - Publica o privada CON roles: solo usuarios con alguno de esos roles (ademas de la accion).
// - Quien tiene 'rutas.administrar' pasa siempre, para no quedar sin acceso a la configuracion.
export const ACCESOS_CON_ROLES = ['PRIVADA', 'PUBLICA'];

export const restringePorRol = (ruta) =>
    ACCESOS_CON_ROLES.includes(ruta.accessType?.codigo) && (ruta.roles?.length ?? 0) > 0;

export const rolPermite = (usuario, ruta) => {
    if (!restringePorRol(ruta)) return true;
    if (!usuario) return false;
    if (usuario.acciones?.includes('rutas.administrar')) return true;
    return ruta.roles.some((rol) => usuario.roles?.some(id => String(id) === String(rol)));
};
