import { guardarConAuditoria } from '../core/cambiosAuditoria.js';
import express, { Router } from 'express';
import { body, validationResult } from 'express-validator';
import ConfiguracionSitio from '../models/configuracionSitio.js';
import RutaSeguridad from '../models/rutaSeguridad.js';
import autenticar from '../middlewares/autenticar.js';
import { permitir } from '../auth/permisos.js';
import { idOfuscado, ofuscarId } from '../auth/ids.js';

import TemaRepository from '../repositories/TemaRepository.js';
import TemaService from '../services/TemaService.js';
import { crearTemaController } from '../controllers/temaController.js';
const router = Router();
const temaController = crearTemaController(new TemaService(new TemaRepository(ConfiguracionSitio)));
router.get('/tema', temaController.obtener);
router.put('/tema', autenticar, permitir('configuracion.administrar'), temaController.guardar);

const MAX_LOGO_BYTES = 512 * 1024;

// Firmas (primeros bytes) de los formatos aceptados. No se acepta SVG: puede llevar scripts.
const FIRMAS = {
    'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
    'image/webp': (b) => b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP',
};

const CLAVE = { clave: 'sitio' };

const responderError = (res, err) => {
    console.error('❌', err.message);
    res.status(500).json({ mensaje: err.message });
};

// GET /api/configuracion/sitio  (publico: el login tambien muestra el logo)
// -> { logo: { tipo, actualizado } | null, rutaInicio: id | null }
router.get('/sitio', async (req, res) => {
    try {
        const config = await ConfiguracionSitio.findOne(CLAVE, 'logo.tipo logo.actualizado rutaInicio').lean();
        res.json({
            logo: config?.logo?.tipo ? { tipo: config.logo.tipo, actualizado: config.logo.actualizado } : null,
            rutaInicio: ofuscarId(config?.rutaInicio),
        });
    } catch (err) {
        responderError(res, err);
    }
});

// PUT /api/configuracion/inicio  body: { rutaInicio: id | null }
// Pagina despues de iniciar sesion; debe ser una ruta PRIVADA. null = la primera privada por orden
router.put(
    '/inicio',
    autenticar, permitir('configuracion.administrar'),
    idOfuscado(body('rutaInicio').optional({ values: 'null' }), 'Ruta invalida'),
    async (req, res) => {
        const errores = validationResult(req);
        if (!errores.isEmpty()) {
            return res.status(400).json({ errores: errores.array() });
        }

        try {
            const rutaInicio = req.body.rutaInicio ?? null;
            if (rutaInicio) {
                const ruta = await RutaSeguridad.findById(rutaInicio).populate('accessType', 'codigo').lean();
                if (!ruta) {
                    return res.status(404).json({ mensaje: 'La ruta no existe' });
                }
                if (ruta.accessType?.codigo !== 'PRIVADA') {
                    return res.status(400).json({ mensaje: 'La página de inicio debe ser una ruta privada' });
                }
            }
            await guardarConAuditoria(ConfiguracionSitio, CLAVE, { rutaInicio }, { upsert: true });
            res.json({ rutaInicio: ofuscarId(rutaInicio) });
        } catch (err) {
            responderError(res, err);
        }
    }
);

// GET /api/configuracion/logo  (publico) -> la imagen; el frontend agrega ?v=<actualizado> para refrescar cache
router.get('/logo', async (req, res) => {
    try {
        const config = await ConfiguracionSitio.findOne(CLAVE, 'logo').lean();
        if (!config?.logo?.datos) {
            return res.status(404).json({ mensaje: 'No hay logo configurado' });
        }
        res.set({
            'Content-Type': config.logo.tipo,
            'Cache-Control': 'public, max-age=86400',
            'X-Content-Type-Options': 'nosniff',
        });
        // Con .lean() el campo llega como Binary de MongoDB (bytes en .buffer), no como Buffer
        const { datos } = config.logo;
        res.send(Buffer.isBuffer(datos) ? datos : Buffer.from(datos.buffer));
    } catch (err) {
        responderError(res, err);
    }
});

// PUT /api/configuracion/logo  body: la imagen en binario (Content-Type image/png, image/jpeg o image/webp)
router.put(
    '/logo',
    autenticar, permitir('configuracion.administrar'),
    express.raw({ type: Object.keys(FIRMAS), limit: MAX_LOGO_BYTES }),
    async (req, res) => {
        const tipo = req.get('Content-Type')?.split(';')[0].trim();
        const datos = req.body;

        if (!FIRMAS[tipo] || !Buffer.isBuffer(datos) || datos.length === 0) {
            return res.status(400).json({ mensaje: 'El logo debe ser una imagen PNG, JPG o WebP' });
        }
        if (!FIRMAS[tipo](datos)) {
            return res.status(400).json({ mensaje: `El archivo no es una imagen ${tipo.replace('image/', '').toUpperCase()} valida` });
        }

        try {
            const actualizado = new Date();
            await guardarConAuditoria(ConfiguracionSitio, CLAVE, { logo: { datos, tipo, actualizado } }, { upsert: true });
            res.json({ logo: { tipo, actualizado } });
        } catch (err) {
            responderError(res, err);
        }
    }
);

// DELETE /api/configuracion/logo -> vuelve al encabezado sin logo
router.delete('/logo', autenticar, permitir('configuracion.administrar'), async (req, res) => {
    try {
        await guardarConAuditoria(ConfiguracionSitio, CLAVE, { $unset: { logo: 1 } });
        res.status(204).end();
    } catch (err) {
        responderError(res, err);
    }
});

// La imagen supera MAX_LOGO_BYTES (express.raw responde 413)
router.use((err, req, res, next) => {
    if (err.type === 'entity.too.large') {
        return res.status(413).json({ mensaje: `El logo no puede pesar mas de ${MAX_LOGO_BYTES / 1024} KB` });
    }
    next(err);
});

export default router;
