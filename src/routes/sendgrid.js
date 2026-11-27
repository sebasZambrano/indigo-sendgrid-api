import { Router } from 'express';
import { body, validationResult } from 'express-validator';
import { consultarLogs, buscarFacturasVarias } from '../sendgrid/logs.js';
import { buscarEmpresaPorNit } from '../empresas/empresas.js';

const router = Router();

const validarNit = (opcional = false) => {
    const campo = body('nit');
    return (opcional ? campo.optional() : campo).isString().trim().matches(/^\d{1,15}$/);
};

const responderError = (res, err) => {
    console.error('❌', err.message, err.detalle ?? '');
    res.status(err.status ?? 500).json({
        mensaje: err.message,
        detalle: err.detalle ?? null,
    });
};

const hayErrores = (req, res) => {
    const errores = validationResult(req);
    if (errores.isEmpty()) {
        return false;
    }
    res.status(400).json({ errores: errores.array() });
    return true;
};

// POST /api/sendgrid/logs  body: { query: string, limit?: number }
router.post(
    '/logs',
    body('query').isString().notEmpty(),
    body('limit').optional().isInt({ min: 1, max: 1000 }).toInt(),
    async (req, res) => {
        if (hayErrores(req, res)) return;

        try {
            res.json(await consultarLogs(req.body));
        } catch (err) {
            responderError(res, err);
        }
    }
);

// POST /api/sendgrid/facturas
// body: { nits?: string[], facturas?: string[], limit?: number, desde?, hasta?, destinatarios?: string[], estados?: string[] }
// Todos los filtros son opcionales; sin nits se busca en toda la cuenta (las facturas si requieren NIT).
// desde/hasta: dias de Colombia YYYY-MM-DD (inclusivos); SendGrid solo guarda los ultimos 30 dias.
// Tambien acepta { nit, factura? } (un solo valor). Cada NIT debe ser de una base configurada
// en la auditoria (coleccion basesauditoria). limit aplica a cada consulta a SendGrid.
router.post(
    '/facturas',
    body('nits').default([]).isArray({ max: 20 }).withMessage('nits debe ser una lista de maximo 20'),
    body('nits.*').isString().trim().matches(/^\d{1,15}$/),
    validarNit(true),
    body('facturas').default([]).isArray({ max: 50 }).withMessage('facturas debe ser una lista de maximo 50'),
    body('facturas.*').isString().trim().matches(/^[A-Za-z0-9-]+$/),
    body('factura').optional().isString().trim().matches(/^[A-Za-z0-9-]+$/),
    body('limit').optional().isInt({ min: 1, max: 1000 }).toInt(),
    body(['desde', 'hasta']).optional({ values: 'falsy' }).matches(/^\d{4}-\d{2}-\d{2}$/).isISO8601({ strict: true })
        .withMessage('Fecha invalida; use YYYY-MM-DD'),
    body('destinatarios').default([]).isArray({ max: 50 }).withMessage('destinatarios debe ser una lista de maximo 50'),
    body('destinatarios.*').isString().trim().isLength({ min: 1, max: 254 }),
    body('estados').default([]).isArray({ max: 10 }),
    body('estados.*').isString().matches(/^[a-z_]{1,30}$/).withMessage('Estado invalido'),
    async (req, res) => {
        if (hayErrores(req, res)) return;

        const { nit, factura, limit, desde, hasta, destinatarios, estados } = req.body;
        const nits = [...new Set([...req.body.nits, ...(nit ? [nit] : [])])];
        const facturas = [...new Set([...req.body.facturas, ...(factura ? [factura] : [])])];
        if (facturas.length && nits.length === 0) {
            // El asunto empieza por NIT;RazonSocial;Factura y SendGrid solo permite LIKE con % al final
            return res.status(400).json({ mensaje: 'Para buscar por factura elija la empresa' });
        }

        try {
            const empresas = await Promise.all(nits.map(buscarEmpresaPorNit));
            const faltantes = nits.filter((_, i) => !empresas[i]);
            if (faltantes.length) {
                return res.status(404).json({ mensaje: `NIT no configurados en las bases: ${faltantes.join(', ')}` });
            }

            const datos = await buscarFacturasVarias({ nits, facturas, limit, desde, hasta, destinatarios, estados });
            res.json({ empresas, ...datos });
        } catch (err) {
            responderError(res, err);
        }
    }
);

export default router;
