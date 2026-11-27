// Las etiquetas las determina el servidor; no se confia en nombres enviados por el cliente.
export const formularioDe = ruta => {
    const path = ruta.split('?')[0].toLowerCase().replace(/\/+$/, '') || '/';
    if (path === '/api/auth/login') return 'Login';
    if (path === '/api/auth/registro') return 'Registro';
    if (path.startsWith('/api/auth/')) return 'Sesion';
    if (/^\/api\/roles\/usuarios(?:\/|$)/.test(path)) return 'AsignacionRoles';
    if (path === '/api/roles' || path.startsWith('/api/roles/')) return 'RegistroRoles';
    if (path === '/api/rutas' || path.startsWith('/api/rutas/') || path.startsWith('/api/catalogos/')) return 'ConfiguracionRutas';
    if (path === '/api/configuracion/tema') return 'ConfiguracionApariencia';
    if (path === '/api/configuracion/logo') return 'ConfiguracionLogo';
    if (path === '/api/configuracion/inicio') return 'ConfiguracionInicio';
    if (path.startsWith('/api/configuracion/')) return 'ConfiguracionSitio';
    if (path === '/api/servicios' || path.startsWith('/api/servicios/')) return 'EstadoServicios';
    if (path === '/api/notificaciones' || path.startsWith('/api/notificaciones/')) return 'ConsultaNotificaciones';
    for (const [segmento, formulario] of [['bases', 'BasesAuditoria'], ['watcher', 'Watcher'], ['limpieza', 'LimpiezaAuditoria'], ['duplicados', 'DuplicadosExistentes'], ['newrelic', 'NewRelic']]) {
        if (path === '/api/sendgrid/auditoria/' + segmento || path.startsWith('/api/sendgrid/auditoria/' + segmento + '/')) return formulario;
    }
    if (path === '/api/sendgrid/auditoria' || path.startsWith('/api/sendgrid/auditoria/')) return 'EventosRechazos';
    if (path === '/api/sendgrid' || path.startsWith('/api/sendgrid/')) return 'Facturas';
    if (path === '/api/auditoria-usuarios' || path.startsWith('/api/auditoria-usuarios/')) return 'AuditoriaUsuarios';
    return 'OtrosEndpoints';
};
export const accionDe = (metodo, endpoint) => {
    const path = endpoint.toLowerCase();
    if (path.endsWith('/login')) return 'INICIAR_SESION';
    if (path.endsWith('/logout')) return 'CERRAR_SESION';
    if (path.endsWith('/registro')) return 'REGISTRAR_USUARIO';
    if (path.endsWith('/exportar')) return 'EXPORTAR';
    if (path.endsWith('/sincronizar')) return 'SINCRONIZAR';
    if (path.endsWith('/ejecutar') || path.endsWith('/enviar')) return 'EJECUTAR';
    if (metodo === 'POST' && (/^\/api\/notificaciones\/facturas$/.test(path) || path === '/api/sendgrid/auditoria' || /^\/api\/sendgrid\/(facturas|logs)$/.test(path))) return 'CONSULTAR';
    return ({ GET: 'CONSULTAR', HEAD: 'CONSULTAR', OPTIONS: 'PREFLIGHT', POST: 'CREAR', PUT: 'GUARDAR', PATCH: 'ACTUALIZAR', DELETE: 'ELIMINAR' })[metodo] ?? metodo;
};
export const actorDe = usuario => usuario?.id
    ? { usuarioId: usuario.id, correo: usuario.correo, autenticado: true }
    : { autenticado: false };
export const FORMULARIOS_AUDITORIA = Object.freeze([
    'Login', 'Registro', 'Sesion', 'RegistroRoles', 'AsignacionRoles', 'ConfiguracionRutas',
    'ConfiguracionLogo', 'ConfiguracionApariencia', 'ConfiguracionInicio', 'ConfiguracionSitio', 'EstadoServicios',
    'ConsultaNotificaciones', 'Facturas', 'EventosRechazos', 'BasesAuditoria', 'Watcher', 'LimpiezaAuditoria',
    'DuplicadosExistentes', 'NewRelic', 'AuditoriaUsuarios', 'OtrosEndpoints',
]);
export default class AuditoriaUsuarioService {
    constructor(repository, transaccion) { this.repository = repository; this.transaccion = transaccion; }
    iniciar({ solicitudId, metodo, endpoint, usuario }) {
        const datos = { solicitudId, metodo, endpoint, formulario: formularioDe(endpoint), accion: accionDe(metodo, endpoint),
            ...actorDe(usuario), fecha: new Date(), estado: 'PENDIENTE' };
        return this.transaccion(session => this.repository.crear(datos, { session }));
    }
    finalizar(solicitudId, { codigoHttp, duracionMs, interrumpido, usuario, cambioDatos }) {
        const datos = { ...actorDe(usuario), codigoHttp, duracionMs, cambioDatos, finalizadaEn: new Date(),
            estado: interrumpido ? 'INTERRUMPIDO' : [401,403].includes(codigoHttp) ? 'DENEGADO' : codigoHttp >= 400 ? 'ERROR' : 'EXITO' };
        return this.transaccion(session => this.repository.finalizar(solicitudId, datos, { session }));
    }
    async listar(formulario, { pagina = 1, limite = 50, usuarioId } = {}) {
        if (!/^[A-Za-z][A-Za-z0-9]{0,79}$/.test(formulario) || !Number.isInteger(pagina) || pagina < 1 || pagina > 10000 || !Number.isInteger(limite) || limite < 1 || limite > 100) {
            const error = new Error('Formulario o paginacion invalida'); error.status = 400; throw error;
        }
        const filtro = { formulario, ...(usuarioId && { usuarioId }) };
        const registros = await this.repository.listar(filtro, pagina, limite);
        const total = await this.repository.contar(filtro);
        return { formulario, pagina, limite, total, registros };
    }
}
