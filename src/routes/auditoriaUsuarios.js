import { Router } from 'express';
import { body, validationResult } from 'express-validator';
import { FORMULARIOS_AUDITORIA } from '../services/AuditoriaUsuarioService.js';
import { auditoriaUsuariosService } from '../conexion/auditoriaUsuarios.js';
import { crearAuditoriaUsuariosController } from '../controllers/auditoriaUsuariosController.js';
import { revelarId, ofuscarId } from '../auth/ids.js';
import {
    ACCIONES_AUDITORIA,
    TODAS,
    ejecutarRetencion,
    estadoRetencion,
    guardarReglas,
} from '../auditoria/retencionUsuarios.js';

const router = Router();

const responderError = (res, err) => {
    console.error('❌', err.message);
    res.status(err.status ?? 500).json({ mensaje: err.message });
};

router.get('/', (req, res) => res.json({ componentes: FORMULARIOS_AUDITORIA }));

// Toda respuesta de retencion lleva los catalogos: la pantalla los usa al redibujar tras guardar o eliminar
const conCatalogos = (estado) => ({ ...estado, componentes: FORMULARIOS_AUDITORIA, acciones: ACCIONES_AUDITORIA });

// Retencion por componente y accion (va antes de '/:formulario')
// GET /api/auditoria-usuarios/retencion -> reglas, cuantos borraria cada una, ultima/proxima revision
router.get('/retencion', async (req, res) => {
    try {
        res.json(conCatalogos(await estadoRetencion()));
    } catch (err) {
        responderError(res, err);
    }
});

// PUT /api/auditoria-usuarios/retencion  body: { reglas: [{ formulario, accion: '*' | ACCION, dias: 1..3650, activo }] }
// Reemplaza todas las reglas. Sin regla, un componente conserva su auditoria indefinidamente.
router.put(
    '/retencion',
    body('reglas').isArray({ max: 500 }).withMessage('reglas debe ser una lista'),
    body('reglas.*.formulario').isIn(FORMULARIOS_AUDITORIA).withMessage('Componente invalido'),
    body('reglas.*.accion').default(TODAS).isIn([TODAS, ...ACCIONES_AUDITORIA]).withMessage('Accion invalida'),
    body('reglas.*.dias').isInt({ min: 1, max: 3650 }).withMessage('Los dias deben estar entre 1 y 3650').toInt(),
    body('reglas.*.activo').default(true).isBoolean().toBoolean(),
    async (req, res) => {
        const errores = validationResult(req);
        if (!errores.isEmpty()) {
            return res.status(400).json({ errores: errores.array() });
        }

        const reglas = req.body.reglas.map(({ formulario, accion, dias, activo }) => ({ formulario, accion, dias, activo }));
        const claves = reglas.map((r) => `${r.formulario}|${r.accion}`);
        const repetida = claves.find((c, i) => claves.indexOf(c) !== i);
        if (repetida) {
            const [formulario, accion] = repetida.split('|');
            return res.status(400).json({ mensaje: `Regla repetida: ${formulario} · ${accion === TODAS ? 'todas las acciones' : accion}` });
        }

        try {
            res.json(conCatalogos(await guardarReglas(reglas)));
        } catch (err) {
            responderError(res, err);
        }
    }
);

// POST /api/auditoria-usuarios/retencion/ejecutar -> aplica ya las reglas activas
router.post('/retencion/ejecutar', async (req, res) => {
    try {
        res.json(conCatalogos(await ejecutarRetencion()));
    } catch (err) {
        responderError(res, err);
    }
});

router.get('/:formulario', crearAuditoriaUsuariosController(auditoriaUsuariosService, { revelarId, ofuscarId }));
export default router;
