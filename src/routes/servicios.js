import { body, validationResult } from 'express-validator';
import { obtenerIntegraciones, guardarIntegraciones } from '../services/configuracionIntegraciones.js';
import { estadoServicioNewRelic } from '../monitoreo/newrelic.js';
import { Router } from 'express';
import mongoose from 'mongoose';
import { INDIGO_CONFIG } from '../env/env.js';
import { estadoPoolsSql } from '../conexion/sql.js';
import { estadoWatcherEnMemoria } from '../auditoria/watcher.js';
import { estadoLimpiezaEnMemoria } from '../auditoria/limpieza.js';
import EstadoSendgridRepository from '../repositories/EstadoSendgridRepository.js';
import EstadoServiciosRepository from '../repositories/EstadoServiciosRepository.js';
import IEstadoServiciosRepository from '../interfaces/IEstadoServiciosRepository.js';
import { verificar } from '../interfaces/interfaz.js';
import EstadoServiciosService from '../services/EstadoServiciosService.js';
import { crearEstadoServiciosController } from '../controllers/estadoServiciosController.js';
const sendgrid = new EstadoSendgridRepository(() => INDIGO_CONFIG.sendgridApiKey);
const repository = verificar(new EstadoServiciosRepository({
    sendgrid: () => sendgrid.obtener(),
    newrelic: estadoServicioNewRelic,
    mongo: () => mongoose.connection.readyState,
    sql: estadoPoolsSql,
    watcher: estadoWatcherEnMemoria,
    limpieza: estadoLimpiezaEnMemoria,
    uptime: () => process.uptime(),
    configuracion: () => ({
        sendgrid: Boolean(INDIGO_CONFIG.sendgridApiKey),
    }),
}), IEstadoServiciosRepository);
const router = Router();
router.get('/', crearEstadoServiciosController(new EstadoServiciosService(repository)));
router.get('/integraciones', (req, res) => res.json(obtenerIntegraciones()));
router.put('/integraciones',
    body('sendgridApiKey').optional().isString().bail().trim().matches(/^[A-Za-z0-9_.-]{0,500}$/),
    body('newrelicApiKey').optional().isString().bail().trim().matches(/^[A-Za-z0-9_.-]{0,500}$/)
        .custom(valor => !valor.startsWith('NRAK-')).withMessage('Use una License key o Insert key de New Relic'),
    body('keyId').isString().bail().trim().matches(/^[A-Za-z0-9_-]{0,100}$/),
    body('account').isString().bail().trim().matches(/^([0-9]{1,30})?$/).withMessage('Account ID debe ser numerico'),
    body('region').isIn(['US', 'EU']),
    body('enabled').isBoolean({ strict: true }),
    async (req, res) => {
        if (!validationResult(req).isEmpty()) return res.status(400).json({ mensaje: 'Revise los datos de configuracion' });
        res.set('Cache-Control', 'no-store');
        try {
            const { sendgridApiKey, newrelicApiKey, keyId, account, region, enabled } = req.body;
            res.json(await guardarIntegraciones({ sendgridApiKey, newrelicApiKey, keyId, account, region, enabled }));
        } catch {
            res.status(500).json({ mensaje: 'No se pudo guardar la configuracion en el archivo .env del backend' });
        }
    },
);
export default router;
