import { usuariosService } from '../conexion/seguridad.js';
import autenticar from './autenticar.js';
import { permitir } from '../auth/permisos.js';
import { responderError } from '../controllers/errorHttp.js';
export default async function autenticarRegistro(req, res, next) {
    try {
        // Conserva el primer registro existente, sin asignarle roles ni permisos.
        if (await usuariosService.permitePrimerRegistro()) return next();
        return autenticar(req, res, () => permitir('usuarios.administrar')(req, res, next));
    } catch (err) { return responderError(res, err); }
}
