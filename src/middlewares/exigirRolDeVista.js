import RutaSeguridad from '../models/rutaSeguridad.js';
import { rolPermite } from '../rutas/accesoRoles.js';
import { normalizarRolesDeRutas } from '../rutas/normalizarRoles.js';

// Ejecutar la API de una vista exige, ademas de la accion del rol (permitir), tener uno de los roles
// configurados para esa vista en rutasseguridad. Sin roles configurados no restringe.
// Va despues de autenticar. `componente` es el nombre registrado en el frontend (ej. 'Facturas').
export const exigirRolDeVista = (componente) => async (req, res, next) => {
    try {
        const ruta = await RutaSeguridad.findOne({ componente }, 'componente titulo roles accessType activo')
            .populate('accessType', 'codigo')
            .lean();
        const [normalizada] = ruta ? await normalizarRolesDeRutas([ruta]) : [];
        if (!normalizada || rolPermite(req.usuario, normalizada)) {
            return next();
        }
        return res.status(403).json({
            mensaje: `Tu rol no tiene acceso a la vista "${ruta.titulo ?? componente}"`,
            vista: componente,
        });
    } catch (err) {
        console.error('❌ Rol de vista:', err.message);
        return res.status(500).json({ mensaje: err.message });
    }
};
