import { guardarConAuditoria } from '../core/cambiosAuditoria.js';
import { Router } from 'express';
import { body, param, validationResult } from 'express-validator';
import RutaSeguridad from '../models/rutaSeguridad.js';
import AccessType from '../models/accessType.js';
import autenticar from '../middlewares/autenticar.js';
import sesionOpcional from '../middlewares/sesionOpcional.js';
import Rol from '../models/rol.js';
import { rolPermite } from '../rutas/accesoRoles.js';
import { normalizarRolesDeRutas } from '../rutas/normalizarRoles.js';
import { permitir } from '../auth/permisos.js';
import { moverRuta, normalizarOrden, siguienteOrden } from '../rutas/orden.js';
import { idOfuscado, ofuscarId } from '../auth/ids.js';

const router = Router();

// Los ids salen ofuscados (src/auth/ids.js)
const aDto = (r) => ({
    id: ofuscarId(r._id),
    path: r.path,
    componente: r.componente,
    titulo: r.titulo ?? null,
    orden: r.orden,
    activo: r.activo,
    roles: (r.roles ?? []).map(ofuscarId),
    accessType: r.accessType && { id: ofuscarId(r.accessType._id), codigo: r.accessType.codigo, nombre: r.accessType.nombre },
});

// Una ruta publica o privada con roles solo la ven usuarios con alguno de esos roles
// (regla en src/rutas/accesoRoles.js). Sin sesion se devuelven todas: las que piden
// sesion o rol redirigen al login en el frontend.
const puedeVer = (usuario) => (ruta) => !usuario || rolPermite(usuario, ruta);

const listar = async (filtro) => normalizarRolesDeRutas(await RutaSeguridad.find(filtro)
    .populate('accessType', 'codigo nombre')
    .sort({ orden: 1, path: 1 })
    .lean());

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
        const mensaje = err.keyPattern?.componente
            ? `El componente ${err.keyValue?.componente} ya está asignado a otra ruta`
            : `Ya existe una ruta con el path ${err.keyValue?.path ?? ''}`.trim();
        return res.status(409).json({ mensaje });
    }
    if (err.name === 'ValidationError') {
        return res.status(400).json({ mensaje: Object.values(err.errors).map((e) => e.message).join(', ') });
    }
    console.error('❌', err.message);
    res.status(500).json({ mensaje: err.message });
};

// '/Facturas/' -> '/facturas' (el enrutador no distingue mayusculas ni la / final)
const normalizarPath = (path) => path.toLowerCase().replace(/\/+$/, '') || '/';

// El orden no se recibe: lo asigna el backend (ver src/rutas/orden.js)
const validarRuta = [
    body('path').isString().trim().customSanitizer(normalizarPath)
        .matches(/^\/[a-z0-9\-_/:]*$/).withMessage('El path debe empezar con / y solo usar letras, numeros, - _ / :')
        .not().contains('//').withMessage('El path no puede tener // seguidos'),
    body('componente').isString().trim().matches(/^[A-Za-z][A-Za-z0-9]*$/)
        .withMessage('Nombre de componente invalido'),
    body('titulo').optional({ values: 'null' }).isString().trim().isLength({ max: 60 }),
    idOfuscado(body('accessType'), 'Tipo de acceso invalido'),
    body('activo').optional().isBoolean().toBoolean(),
    body('roles').default([]).isArray({ max: 50 }).withMessage('roles debe ser una lista'),
    idOfuscado(body('roles.*'), 'Id de rol invalido'),
];

const existeAccessType = async (id) => Boolean(await AccessType.exists({ _id: id }));

// IDs de rol que no existen en la coleccion roles
const rolesInexistentes = async (roles) => {
    if (!roles.length) return [];
    const existentes = await Rol.find({ _id: { $in: roles } }, '_id').lean();
    return roles.filter((rol) => !existentes.some((e) => String(e._id) === String(rol)));
};

const datosRuta = ({ path, componente, titulo, accessType, activo, roles = [] }) =>
    ({ path, componente, titulo: titulo || undefined, accessType, activo, roles: [...new Set(roles)] });

// Valida accessType y roles; devuelve el mensaje de error o null
const validarReferencias = async ({ accessType, roles = [] }) => {
    if (!(await existeAccessType(accessType))) {
        return 'El tipo de acceso no existe en el catalogo';
    }
    const faltantes = await rolesInexistentes(roles);
    return faltantes.length ? `Roles inexistentes: ${faltantes.join(', ')}` : null;
};

// GET /api/rutas -> rutas activas (publico: el frontend las necesita antes de iniciar sesion).
// Con sesion, solo las que permiten los roles del usuario.
router.get('/', sesionOpcional, async (req, res) => {
    try {
        const rutas = (await listar({ activo: true })).filter(puedeVer(req.usuario));
        res.json({ rutas: rutas.map(aDto) });
    } catch (err) {
        responderError(res, err);
    }
});

// GET /api/rutas/roles -> roles que se pueden asignar a una ruta (pantalla de configuracion)
router.get('/roles', autenticar, permitir('rutas.administrar'), async (req, res) => {
    try {
        const roles = await Rol.find({}, 'codigo nombre').sort({ codigo: 1 }).lean();
        res.json({ roles: roles.map((r) => ({ id: ofuscarId(r._id), codigo: r.codigo, nombre: r.nombre })) });
    } catch (err) {
        responderError(res, err);
    }
});

// GET /api/rutas/todas -> todas las rutas, incluidas las inactivas (pantalla de configuracion)
router.get('/todas', autenticar, permitir('rutas.administrar'), async (req, res) => {
    try {
        res.json({ rutas: (await listar({})).map(aDto) });
    } catch (err) {
        responderError(res, err);
    }
});

// POST /api/rutas  body: { path, componente, titulo?, accessType, activo? }  (queda al final del orden)
router.post('/', autenticar, permitir('rutas.administrar'), validarRuta, async (req, res) => {
    if (hayErrores(req, res)) return;

    try {
        const invalido = await validarReferencias(req.body);
        if (invalido) {
            return res.status(400).json({ mensaje: invalido });
        }
        const ruta = await RutaSeguridad.create({ ...datosRuta(req.body), orden: await siguienteOrden() });
        const [creada] = await listar({ _id: ruta._id });
        res.status(201).json({ ruta: aDto(creada) });
    } catch (err) {
        responderError(res, err);
    }
});

// PUT /api/rutas/:id
router.put('/:id', autenticar, permitir('rutas.administrar'), idOfuscado(param('id')), validarRuta, async (req, res) => {
    if (hayErrores(req, res)) return;

    try {
        const invalido = await validarReferencias(req.body);
        if (invalido) {
            return res.status(400).json({ mensaje: invalido });
        }
        const ruta = await guardarConAuditoria(RutaSeguridad, { _id: req.params.id }, datosRuta(req.body), {
            returnDocument: 'after',
            runValidators: true,
        });
        if (!ruta) {
            return res.status(404).json({ mensaje: 'La ruta no existe' });
        }
        const [actualizada] = await listar({ _id: ruta._id });
        res.json({ ruta: aDto(actualizada) });
    } catch (err) {
        responderError(res, err);
    }
});

// DELETE /api/rutas/:id
router.delete('/:id', autenticar, permitir('rutas.administrar'), idOfuscado(param('id')), async (req, res) => {
    if (hayErrores(req, res)) return;

    try {
        const ruta = await RutaSeguridad.findByIdAndDelete(req.params.id);
        if (!ruta) {
            return res.status(404).json({ mensaje: 'La ruta no existe' });
        }
        await normalizarOrden();
        res.status(204).end();
    } catch (err) {
        responderError(res, err);
    }
});

// PATCH /api/rutas/:id/orden  body: { direccion: 'arriba' | 'abajo' }
router.patch(
    '/:id/orden',
    autenticar, permitir('rutas.administrar'),
    idOfuscado(param('id')),
    body('direccion').isIn(['arriba', 'abajo']).withMessage("La direccion debe ser 'arriba' o 'abajo'"),
    async (req, res) => {
        if (hayErrores(req, res)) return;

        try {
            const { error, mensaje } = await moverRuta(req.params.id, req.body.direccion);
            if (error) {
                return res.status(error).json({ mensaje });
            }
            res.json({ rutas: (await listar({})).map(aDto) });
        } catch (err) {
            responderError(res, err);
        }
    }
);

export default router;
