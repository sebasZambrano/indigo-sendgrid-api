import { validationResult } from 'express-validator';
import { manejar } from './errorHttp.js';
export function crearAuthController(service, { guardarCookieSesion, borrarCookieSesion, ofuscarId }) {
    const valido = (req, res) => {
        const errores = validationResult(req);
        if (errores.isEmpty()) return true;
        res.status(400).json({ errores: errores.array() });
        return false;
    };
    return {
        login: manejar(async (req, res) => {
            if (!valido(req, res)) return;
            const { usuario, acciones, token, expiraEn } = await service.iniciarSesion(req.body);
            req.usuarioAuditoria = { id: String(usuario._id), correo: usuario.correo };
            guardarCookieSesion(res, token, expiraEn);
            res.json({ usuario: { ...usuario.toJSON(), roles: (usuario.roles ?? []).map(ofuscarId), acciones }, expiraEn });
        }),
        registro: manejar(async (req, res) => {
            if (!valido(req, res)) return;
            const usuario = await service.registrar(req.body);
            res.status(201).json({ usuario });
        }),
        sesion: (req, res) => res.json({ usuario: { ...req.usuario, id: ofuscarId(req.usuario.id), roles: (req.usuario.roles ?? []).map(ofuscarId) } }),
        logout: (req, res) => { borrarCookieSesion(res); res.status(204).end(); },
    };
}
