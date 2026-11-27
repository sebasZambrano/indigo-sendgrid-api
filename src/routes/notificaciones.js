import { validarFechas } from '../notificaciones/fechas.js';
import { Router } from 'express';
import { body, validationResult } from 'express-validator';
import { consultarNotificaciones, listarEmpresas } from '../notificaciones/consultar.js';

const router = Router();

const hayErrores = (req, res) => {
    const errores = validationResult(req);
    if (errores.isEmpty()) {
        return false;
    }
    res.status(400).json({ errores: errores.array() });
    return true;
};

const responderError = (res, err) => {
    console.error('❌', err.message);
    res.status(err.status ?? 500).json({ mensaje: err.message });
};

// GET /api/notificaciones/empresas -> empresas (bases activas) que se pueden consultar
router.get('/empresas', async (req, res) => {
    try {
        res.json({ empresas: await listarEmpresas() });
    } catch (err) {
        responderError(res, err);
    }
});

// POST /api/notificaciones/facturas
// body: { nits: string[], facturas?: string[], status?: 0 | 1 | null }
// Hay que indicar facturas o status (solo por estado trae las notificaciones mas recientes de ese estado).
// Ejecuta dbo.spConsultarNotificacionesFactura en la base de cada NIT.
router.post(
    '/facturas',
    body('nits').isArray({ min: 1, max: 20 }).withMessage('Indique entre 1 y 20 empresas (nits)'),
    body('nits.*').isString().trim().matches(/^\d{1,15}$/).withMessage('NIT invalido'),
    body('facturas').default([]).isArray({ max: 200 }).withMessage('Maximo 200 facturas'),
    body('facturas.*').isString().trim().toUpperCase().matches(/^[A-Z0-9-]{1,50}$/).withMessage('Numero de factura invalido'),
    body('orden').optional().isIn(['ASC', 'DESC']).withMessage('orden debe ser ASC o DESC'),
    body('status').optional({ values: 'null' }).isIn([0, 1, '0', '1']).withMessage('status debe ser 0, 1 o null').toInt(),
    async (req, res) => {
        if (hayErrores(req, res)) return;

        try {
            const { desde, hasta, orden = 'DESC' } = req.body;
            validarFechas(desde, hasta);
            const nits = [...new Set(req.body.nits)];
            const facturas = [...new Set(req.body.facturas)];
            const status = req.body.status ?? null;
            if (facturas.length === 0 && status === null) {
                return res.status(400).json({ mensaje: 'Indique facturas o un estado' });
            }
            res.json({ ...(await consultarNotificaciones({ nits, facturas, status, desde, hasta, orden })), facturas, desde, hasta, orden });
        } catch (err) {
            responderError(res, err);
        }
    }
);

export default router;
