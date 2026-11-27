// Las restricciones conservan sus referencias; nunca convertirlas a codigos ni vaciarlas.
export const normalizarRolesDeRutas = async rutas => rutas.map(ruta => ({
    ...ruta, roles: [...new Set((ruta.roles ?? []).map(String))],
}));
