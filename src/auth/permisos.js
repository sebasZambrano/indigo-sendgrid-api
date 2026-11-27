export const ACCIONES = Object.freeze([
    'usuarios.administrar', 'usuarios.contrasenas', 'roles.administrar', 'rutas.administrar',
    'configuracion.administrar', 'facturas.consultar', 'auditoria.consultar',
    'auditoria.exportar', 'auditoria.sincronizar', 'bases.administrar',
    'watcher.administrar', 'limpieza.administrar', 'newrelic.enviar',
    'supresiones.administrar', 'reenvios.administrar', 'sendgrid.ips.administrar', 'empresas.dominios.administrar',
]);
export const permitir = accion => (req, res, next) => {
    if (!req.usuario?.acciones?.includes(accion)) return res.status(403).json({ mensaje: 'No tiene permiso para esta accion', accion });
    next();
};
