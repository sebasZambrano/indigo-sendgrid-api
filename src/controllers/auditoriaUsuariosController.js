import { manejar } from './errorHttp.js';
export const crearAuditoriaUsuariosController = (service, { revelarId, ofuscarId }) => manejar(async (req, res) => {
    const usuarioId = req.query.usuario ? revelarId(req.query.usuario) : undefined;
    if (req.query.usuario && !usuarioId) return res.status(400).json({ mensaje: 'Usuario invalido' });
    const datos = await service.listar(req.params.formulario, {
        pagina: req.query.pagina === undefined ? 1 : Number(req.query.pagina),
        limite: req.query.limite === undefined ? 50 : Number(req.query.limite), usuarioId,
    });
    res.set('Cache-Control', 'no-store');
    res.json({ ...datos, registros: datos.registros.map(r => ({ ...r, usuarioId: ofuscarId(r.usuarioId) })) });
});
