import { verificarToken } from '../auth/token.js';
import { COOKIE_SESION } from '../auth/cookie.js';
import { usuariosService } from '../conexion/seguridad.js';

// Como autenticar, pero sin exigir sesion: si la cookie es valida deja req.usuario,
// si no hay o no es valida sigue sin usuario (para endpoints publicos que cambian segun quien pide)
export default async function sesionOpcional(req, res, next) {
    const token = req.cookies?.[COOKIE_SESION];
    if (!token) return next();
    try {
        const { id, versionCredenciales } = await verificarToken(token);
        req.usuario = await usuariosService.obtenerSesion(id, versionCredenciales);
    } catch {
        // Sesion vencida o invalida: se atiende como visitante
    }
    return next();
}
