import { contextoCambios, resumirCambios } from '../core/cambiosAuditoria.js';
import { publicarCambio } from '../core/eventosTiempoReal.js';
import { randomUUID } from 'node:crypto';
export const crearAuditarPeticion = (service, resolverUsuario = async () => null, informarError = console.error) => async (req, res, next) => {
    const inicio = performance.now();
    const solicitudId = randomUUID();
    // Solo ruta sin query ni body: nunca registrar contrasenas, tokens, cookies o archivos.
    const endpoint = (req.originalUrl ?? req.url).split('?')[0].slice(0, 500);
    let usuario;
    try { usuario = await resolverUsuario(req); } catch { usuario = null; }
    try {
        await service.iniciar({ solicitudId, metodo: req.method, endpoint, usuario });
    } catch (error) {
        informarError('No se pudo iniciar auditoria', solicitudId, error.message);
        return res.status(503).json({ mensaje: 'No se pudo registrar la auditoria de la solicitud', solicitudId });
    }
    res.setHeader('X-Solicitud-Id', solicitudId);
    const cambios = { resultados: [] };
    let finalizada = false;
    const terminar = interrumpido => {
        if (finalizada) return;
        finalizada = true;
        const publicar = () => {
            if (!interrumpido && res.statusCode < 400 && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
                const esConsulta = req.method === 'POST' && ['/api/notificaciones/facturas', '/api/sendgrid/facturas', '/api/dropped/consultar', '/api/dropped/trazabilidad', '/api/dropped/facturas-afectadas', '/api/sendgrid/logs', '/api/sendgrid/auditoria', '/api/sendgrid/auditoria/exportar'].includes(endpoint);
                if (!esConsulta) publicarCambio(endpoint.startsWith('/api/configuracion') ? 'sitio' : 'datos');
            }
        };
        void service.finalizar(solicitudId, { codigoHttp: res.statusCode,
            cambioDatos: resumirCambios(cambios.resultados, req.method, res.statusCode, interrumpido),
            duracionMs: Math.round(performance.now() - inicio), interrumpido,
            usuario: req.usuarioAuditoria ?? req.usuario ?? usuario,
        }).catch(error => informarError('No se pudo finalizar auditoria; registro PENDIENTE', solicitudId, error.message)).finally(publicar);
    };
    res.once('finish', () => terminar(false));
    res.once('close', () => terminar(!res.writableFinished));
    contextoCambios.run(cambios, next);
};
