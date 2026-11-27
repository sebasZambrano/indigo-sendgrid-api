import { permitir } from '../auth/permisos.js';
import { Router } from 'express';
import { body, matchedData, param, query, validationResult } from 'express-validator';
import { sincronizarAuditoria } from '../auditoria/sincronizar.js';
import { consultarAuditoria } from '../auditoria/consultar.js';
import { exportarAuditoria } from '../auditoria/exportar.js';
import { actualizarBase, crearBase, eliminarBase, listarBases } from '../auditoria/bases.js';
import { ESTADOS_AUDITADOS } from '../auditoria/estados.js';
import { idOfuscado } from '../auth/ids.js';
import { enviarRechazosANewRelic, estadoNewRelic } from '../auditoria/newrelic.js';
import { ejecutarAhora, estadoWatcher, guardarProgramacion } from '../auditoria/watcher.js';
import {
    contarDuplicados,
    contarEliminables,
    eliminarDuplicados,
    ejecutarLimpiezaAhora,
    estadoLimpieza,
    guardarProgramacion as guardarLimpieza,
    LIMITES_FRECUENCIA,
} from '../auditoria/limpieza.js';

const router = Router();
router.use((req, res, next) => {
    const path = req.path.toLowerCase().replace(/\/+$/, '') || '/';
    let accion;
    if (path === '/') accion = 'auditoria.consultar';
    else if (path === '/exportar') accion = 'auditoria.exportar';
    else if (path === '/sincronizar') accion = 'auditoria.sincronizar';
    else if (path === '/bases' || path.startsWith('/bases/')) accion = 'bases.administrar';
    else if (path === '/watcher' || path.startsWith('/watcher/')) accion = req.method === 'GET' ? 'auditoria.consultar' : 'watcher.administrar';
    else if (path === '/limpieza' || path.startsWith('/limpieza/') || path === '/duplicados' || path.startsWith('/duplicados/')) accion = 'limpieza.administrar';
    else if (path === '/newrelic' || path.startsWith('/newrelic/')) accion = req.method === 'GET' ? 'auditoria.consultar' : 'newrelic.enviar';
    if (!accion) return res.status(403).json({ mensaje: 'Accion sin permiso definido' });
    return permitir(accion)(req, res, next);
});

const hayErrores = (req, res) => {
    const errores = validationResult(req);
    if (errores.isEmpty()) {
        return false;
    }
    res.status(400).json({ errores: errores.array() });
    return true;
};

const responderError = (res, err) => {
    if (err.code === 11000) {
        const mensaje = err.keyPattern?.nit
            ? `El NIT ${err.keyValue?.nit} ya esta configurado en otra base`
            : `La base ${err.keyValue?.baseDatos ?? ''} ya esta configurada`;
        return res.status(409).json({ mensaje });
    }
    if (err.name === 'ValidationError') {
        return res.status(400).json({ mensaje: Object.values(err.errors).map((e) => e.message).join(', ') });
    }
    console.error('❌', err.message, err.detalle ?? '');
    res.status(err.status ?? 500).json({
        mensaje: err.message,
        detalle: err.detalle ?? null,
    });
};

// Lista opcional de valores; cada uno debe cumplir la expresion
const validarLista = (campo, patron, max = 100) => [
    body(campo).optional().isArray({ max }).withMessage(`${campo} debe ser una lista de maximo ${max}`),
    body(`${campo}.*`).isString().trim().matches(patron),
];

const validarNits = validarLista('nits', /^\d{1,15}$/);

const validarFecha = (campo) => body(campo).matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Use YYYY-MM-DD')
    .custom((valor) => !Number.isNaN(new Date(`${valor}T00:00:00Z`).getTime())).withMessage('Fecha invalida');

// Filtros de rechazos; listas vacias = sin filtro. desde/hasta son YYYY-MM-DD en hora Colombia
const validarFiltros = [
    ...validarNits,
    ...validarLista('facturas', /^[A-Za-z0-9-]+$/, 500),
    // Correo completo o parte de el, sin espacios
    ...validarLista('destinatarios', /^[^\s,;]{1,254}$/, 50),
    body('estados').optional().isArray({ max: ESTADOS_AUDITADOS.length }),
    body('estados.*').isIn(ESTADOS_AUDITADOS),
    body('pendientes').optional().isBoolean().toBoolean(),
    body(['desde', 'hasta']).optional({ values: 'falsy' }).matches(/^\d{4}-\d{2}-\d{2}$/),
];

const filtrosDe = ({ nits, facturas, destinatarios, estados, pendientes, desde, hasta }) =>
    ({ nits, facturas, destinatarios, estados, pendientes, desde, hasta });

// POST /api/sendgrid/auditoria
// body: { nits?: [], facturas?: [], destinatarios?: [], estados?: [], pendientes?, desde?, hasta?, pagina?, porPagina? }
// Rechazos guardados en Mongo (auditresponsesend), paginados (5 por pagina por defecto)
router.post(
    '/',
    validarFiltros,
    body('pagina').optional().isInt({ min: 1 }).toInt(),
    body('porPagina').optional().isInt({ min: 1, max: 100 }).toInt(),
    async (req, res) => {
        if (hayErrores(req, res)) return;

        try {
            const { pagina, porPagina } = req.body;
            res.json(await consultarAuditoria({ ...filtrosDe(req.body), pagina, porPagina }));
        } catch (err) {
            responderError(res, err);
        }
    }
);

// POST /api/sendgrid/auditoria/exportar  body: mismos filtros, sin paginacion
// Todos los rechazos de la busqueda (maximo 50000); el frontend arma el Excel o el PDF
router.post('/exportar', validarFiltros, async (req, res) => {
    if (hayErrores(req, res)) return;

    try {
        res.json({ registros: await exportarAuditoria(filtrosDe(req.body)) });
    } catch (err) {
        responderError(res, err);
    }
});

// POST /api/sendgrid/auditoria/sincronizar  body: { nits?: string[] }
// Trae de SendGrid los deferred/bounced/blocked/dropped; sin nits sincroniza todas las bases activas
router.post(
    '/sincronizar',
    validarNits,
    async (req, res) => {
        if (hayErrores(req, res)) return;

        try {
            res.json({ resultados: await sincronizarAuditoria({ nits: req.body.nits }) });
        } catch (err) {
            responderError(res, err);
        }
    }
);

// Bases de Azure SQL a auditar (coleccion basesauditoria)
const validarBase = [
    body('baseDatos').isString().trim().matches(/^[A-Za-z0-9_-]+$/)
        .withMessage('Nombre de base invalido: solo letras, numeros, - y _'),
    validarFecha('fechaInicial'),
    body('activo').optional().isBoolean().toBoolean(),
];

// GET /api/sendgrid/auditoria/watcher -> ultima vuelta del watcher, proxima y estado de New Relic
router.get('/watcher', async (req, res) => {
    try {
        res.json(await estadoWatcher());
    } catch (err) {
        responderError(res, err);
    }
});

// PUT /api/sendgrid/auditoria/watcher  body: { activo: boolean, cadaMinutos: 1..1440 }
// Programacion del watcher (parametro en Mongo); aplica de inmediato, sin reiniciar
router.put(
    '/watcher',
    body('activo').isBoolean().withMessage('activo debe ser true o false').toBoolean(),
    body('cadaMinutos').isInt({ min: 1, max: 1440 }).withMessage('cadaMinutos debe estar entre 1 y 1440').toInt(),
    async (req, res) => {
        if (hayErrores(req, res)) return;

        try {
            await guardarProgramacion(req.body);
            res.json(await estadoWatcher());
        } catch (err) {
            responderError(res, err);
        }
    }
);

// GET /api/sendgrid/auditoria/limpieza[?diasRetencion=N]
// Programacion de la eliminacion de rechazos antiguos, ultima ejecucion y cuantos se borrarian.
// Con diasRetencion calcula la vista previa para ese valor sin guardarlo.
router.get(
    '/limpieza',
    query('diasRetencion').optional().isInt({ min: 31, max: 3650 }).toInt(),
    async (req, res) => {
        if (hayErrores(req, res)) return;

        try {
            const estado = await estadoLimpieza();
            // Express 5: req.query es de solo lectura; el valor ya convertido viene en matchedData
            const { diasRetencion } = matchedData(req, { locations: ['query'] });
            res.json(diasRetencion ? { ...estado, ...(await contarEliminables(diasRetencion)) } : estado);
        } catch (err) {
            responderError(res, err);
        }
    }
);

// PUT /api/sendgrid/auditoria/limpieza
// body: { activo, diasRetencion: 31..3650, unidad: 'horas' | 'dias', cada, hora: 0..23 }
// Frecuencia: cada 1..168 horas, o cada 1..365 dias a la hora indicada (Colombia).
// Sin unidad/cada se asume cada 1 dia (como antes).
router.put(
    '/limpieza',
    body('activo').isBoolean().withMessage('activo debe ser true o false').toBoolean(),
    body('diasRetencion').isInt({ min: 31, max: 3650 })
        .withMessage('La retención debe estar entre 31 y 3650 días (SendGrid guarda 30)').toInt(),
    body('unidad').default('dias').isIn(['horas', 'dias']).withMessage("La unidad debe ser 'horas' o 'dias'"),
    body('cada').default(1).isInt().toInt()
        .custom((cada, { req }) => {
            const { min, max } = LIMITES_FRECUENCIA[req.body.unidad] ?? LIMITES_FRECUENCIA.dias;
            if (cada < min || cada > max) {
                throw new Error(`La frecuencia debe estar entre ${min} y ${max} ${req.body.unidad === 'horas' ? 'horas' : 'días'}`);
            }
            return true;
        }),
    body('hora').isInt({ min: 0, max: 23 }).withMessage('La hora debe estar entre 0 y 23').toInt(),
    async (req, res) => {
        if (hayErrores(req, res)) return;

        try {
            const { activo, diasRetencion, unidad, cada, hora } = req.body;
            await guardarLimpieza({ activo, diasRetencion, unidad, cada, hora });
            res.json(await estadoLimpieza());
        } catch (err) {
            responderError(res, err);
        }
    }
);

// GET /api/sendgrid/auditoria/duplicados -> rechazos repetidos ya guardados (mismo NIT, factura, destinatario y estado)
router.get('/duplicados', async (req, res) => {
    try {
        res.json(await contarDuplicados());
    } catch (err) {
        responderError(res, err);
    }
});

// POST /api/sendgrid/auditoria/duplicados/eliminar -> deja el primero de cada grupo. No se puede deshacer
router.post('/duplicados/eliminar', async (req, res) => {
    try {
        res.json(await eliminarDuplicados());
    } catch (err) {
        responderError(res, err);
    }
});

// POST /api/sendgrid/auditoria/limpieza/ejecutar -> elimina ya con la retencion guardada
router.post('/limpieza/ejecutar', async (req, res) => {
    try {
        await ejecutarLimpiezaAhora();
        res.json(await estadoLimpieza());
    } catch (err) {
        responderError(res, err);
    }
});

// POST /api/sendgrid/auditoria/watcher/ejecutar -> lanza una vuelta ya (409 si hay una en curso)
router.post('/watcher/ejecutar', async (req, res) => {
    try {
        ejecutarAhora();
        res.status(202).json(await estadoWatcher());
    } catch (err) {
        responderError(res, err);
    }
});

// GET /api/sendgrid/auditoria/newrelic
// Valida la coleccion de Mongo: cuantos rechazos hay, cuantos ya estan en New Relic y cuantos faltan
router.get('/newrelic', async (req, res) => {
    try {
        res.json(await estadoNewRelic());
    } catch (err) {
        responderError(res, err);
    }
});

// POST /api/sendgrid/auditoria/newrelic/enviar  body: { nits?: string[] }
// Envia a New Relic los rechazos pendientes de Mongo, sin sincronizar con SendGrid
router.post('/newrelic/enviar', validarNits, async (req, res) => {
    if (hayErrores(req, res)) return;

    try {
        const nits = req.body.nits?.length ? req.body.nits : [undefined];
        const resultados = [];
        for (const nit of nits) {
            resultados.push({ nit: nit ?? 'todos', ...(await enviarRechazosANewRelic(nit)) });
        }
        res.json({ resultados, estado: await estadoNewRelic() });
    } catch (err) {
        responderError(res, err);
    }
});

// GET /api/sendgrid/auditoria/bases
router.get('/bases', async (req, res) => {
    try {
        res.json({ bases: await listarBases() });
    } catch (err) {
        responderError(res, err);
    }
});

// POST /api/sendgrid/auditoria/bases  body: { baseDatos, fechaInicial, activo? }
// Lee la empresa de INEMPRESU de la base; si no conecta, responde 400
router.post('/bases', validarBase, async (req, res) => {
    if (hayErrores(req, res)) return;

    try {
        res.status(201).json({ base: await crearBase(req.body) });
    } catch (err) {
        responderError(res, err);
    }
});

// PUT /api/sendgrid/auditoria/bases/:id  body: { baseDatos, fechaInicial, activo? }
router.put('/bases/:id', idOfuscado(param('id')), validarBase, async (req, res) => {
    if (hayErrores(req, res)) return;

    try {
        const base = await actualizarBase(req.params.id, req.body);
        if (!base) {
            return res.status(404).json({ mensaje: 'La base no existe' });
        }
        res.json({ base });
    } catch (err) {
        responderError(res, err);
    }
});

// DELETE /api/sendgrid/auditoria/bases/:id  (los rechazos ya guardados se conservan)
router.delete('/bases/:id', idOfuscado(param('id')), async (req, res) => {
    if (hayErrores(req, res)) return;

    try {
        if (!(await eliminarBase(req.params.id))) {
            return res.status(404).json({ mensaje: 'La base no existe' });
        }
        res.status(204).end();
    } catch (err) {
        responderError(res, err);
    }
});

export default router;
