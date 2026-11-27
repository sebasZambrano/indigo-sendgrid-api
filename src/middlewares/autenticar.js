import { verificarToken } from '../auth/token.js';
import { COOKIE_SESION, borrarCookieSesion } from '../auth/cookie.js';
import { usuariosService } from '../conexion/seguridad.js';
import { responderError } from '../controllers/errorHttp.js';
export default async function autenticar(req, res, next) {
    const token = req.cookies?.[COOKIE_SESION];
    if (!token) return res.status(401).json({ mensaje: 'No hay sesion iniciada' });
    let id, versionCredenciales;
    try {
        ({ id, versionCredenciales } = await verificarToken(token));
    } catch (err) {
        borrarCookieSesion(res);
        return res.status(401).json({ mensaje: err.code === 'ERR_JWT_EXPIRED' ? 'La sesion vencio' : 'Sesion invalida' });
    }
    try {
        req.usuario = await usuariosService.obtenerSesion(id, versionCredenciales);
    } catch (err) {
        if (err.status === 401) borrarCookieSesion(res);
        return responderError(res, err);
    }
    return next();
}
