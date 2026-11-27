import { Router } from 'express';
import { body } from 'express-validator';
import { usuariosService } from '../conexion/seguridad.js';
import { crearAuthController } from '../controllers/authController.js';
import { guardarCookieSesion, borrarCookieSesion } from '../auth/cookie.js';
import { ofuscarId } from '../auth/ids.js';
import autenticar from '../middlewares/autenticar.js';
import autenticarRegistro from '../middlewares/autenticarRegistro.js';
const router = Router();
const controller = crearAuthController(usuariosService, { guardarCookieSesion, borrarCookieSesion, ofuscarId });
router.post('/login',
    body('correo').trim().toLowerCase().isEmail(),
    body('contrasena').isString().notEmpty(), controller.login);
router.post('/registro', autenticarRegistro,
    body('correo').trim().toLowerCase().isEmail().withMessage('Correo invalido'),
    body('contrasena').isString().isLength({ min: 8 }).withMessage('La contrasena debe tener al menos 8 caracteres'), controller.registro);
router.get('/sesion', autenticar, controller.sesion);
router.post('/logout', controller.logout);
export default router;
