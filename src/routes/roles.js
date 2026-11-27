import { obtenerVigenciaToken, guardarVigenciaToken, vigenciaValida } from '../services/configuracionToken.js';
import { Router } from 'express';
import { permitir } from '../auth/permisos.js';
import { revelarId, ofuscarId } from '../auth/ids.js';
import { rolesService } from '../conexion/seguridad.js';
import { body, param, validationResult } from 'express-validator';
import { crearRolesController } from '../controllers/rolesController.js';
const router = Router();
const controller = crearRolesController(rolesService, { revelarId, ofuscarId });
router.get('/acciones', permitir('roles.administrar'), controller.acciones);
router.get('/usuarios/catalogo', permitir('usuarios.administrar'), controller.catalogo);
router.get('/usuarios', permitir('usuarios.administrar'), controller.usuarios);
router.get('/usuarios/vigencia-token', permitir('usuarios.administrar'), (req, res) => {
    res.set('Cache-Control', 'no-store').json(obtenerVigenciaToken());
});
router.put('/usuarios/vigencia-token', permitir('usuarios.administrar'),
    body('vigencia').isString().bail().trim().custom(vigenciaValida),
    async (req, res) => {
        if (!validationResult(req).isEmpty()) return res.status(400).json({ mensaje: 'Indique una duracion positiva. Ejemplos: 30m, 8h, 1d' });
        try { res.json(await guardarVigenciaToken(req.body.vigencia)); }
        catch (error) { res.status(error.status ?? 500).json({ mensaje: error.status === 400 ? error.message : 'No se pudo guardar VIGENCIA en el .env del backend' }); }
    },
);
router.put('/usuarios/:id', permitir('usuarios.administrar'), controller.asignar);
router.get('/', permitir('roles.administrar'), controller.listar);
router.post('/', permitir('roles.administrar'), controller.guardar);
router.put('/:id', permitir('roles.administrar'), param('id').custom(valor => revelarId(valor) !== null), (req, res, next) => {
    if (!validationResult(req).isEmpty()) return res.status(400).json({ mensaje: 'Id de rol invalido' });
    next();
}, controller.guardar);
export default router;
