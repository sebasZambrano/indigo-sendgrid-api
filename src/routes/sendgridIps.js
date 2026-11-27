import { Router } from 'express';
import { body, param, validationResult } from 'express-validator';
import SendgridIpsService from '../services/SendgridIpsService.js';
import { INDIGO_CONFIG } from '../env/env.js';

const router = Router();
const servicio = new SendgridIpsService(() => INDIGO_CONFIG.sendgridApiKey);
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
const error = (res, err) => res.status(err.status ?? 500).json({ mensaje: err.status ? err.message : 'No se pudo completar la operacion.' });

router.get('/', async (req, res) => {
    try { res.json(await servicio.listar()); } catch (err) { error(res, err); }
});
router.post('/',
    body('ip').isString().bail().trim().isIP(4).withMessage('Ingrese una direccion IPv4 individual valida.'),
    async (req, res) => {
        if (!validationResult(req).isEmpty()) return res.status(400).json({ mensaje: 'Ingrese una direccion IPv4 individual valida, sin rangos ni comodines.' });
        try { res.status(201).json(await servicio.agregar(req.body.ip)); } catch (err) { error(res, err); }
    },
);
const validarId = param('id').matches(/^[1-9][0-9]{0,15}$/);
const revisar = (req, res, next) => {
 if (!validationResult(req).isEmpty()) return res.status(400).json({ mensaje: 'Revise el identificador y la direccion IPv4.' });
 next();
};
router.get('/:id', validarId, revisar, async (req, res) => {
 try { res.json({ ip: await servicio.obtener(req.params.id) }); } catch (err) { error(res, err); }
});
router.put('/:id', validarId, body('ip').isString().bail().trim().isIP(4), revisar, async (req, res) => {
 try { res.json(await servicio.actualizar(req.params.id, req.body.ip)); } catch (err) { error(res, err); }
});
router.delete('/:id', validarId, revisar, async (req, res) => {
 try { await servicio.eliminar(req.params.id); res.sendStatus(204); } catch (err) { error(res, err); }
});
export default router;