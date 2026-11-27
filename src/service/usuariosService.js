import { ErrorAplicacion } from './errorAplicacion.js';
/** Persistencia inyectada mediante IUsuariosRepository e ISesionEscritura. */
export class UsuariosService {
    constructor(usuariosRepository, rolesService, sesionEscritura, generarToken) {
        this.usuarios = usuariosRepository;
        this.roles = rolesService;
        this.sesion = sesionEscritura;
        this.generarToken = generarToken;
    }
    async permitePrimerRegistro() { return (await this.usuarios.contar()) === 0; }
    async registrar({ correo, contrasena }) {
        const verificado = await this.permitePrimerRegistro();
        return this.sesion.ejecutar(session => this.usuarios.crear({ correo, contrasena, verificado }, session));
    }
    async iniciarSesion({ correo, contrasena }) {
        const usuario = await this.usuarios.buscarPorCorreo(correo);
        if (!usuario || !(await usuario.compararContrasena(contrasena))) throw new ErrorAplicacion(401, 'Correo o contrasena incorrectos');
        if (usuario.verificado === false) throw new ErrorAplicacion(403, 'Cuenta pendiente de verificacion por un administrador');
        const roles = await this.roles.idsDe(usuario.roles);
        const credenciales = await this.generarToken(usuario);
        return { ...credenciales, usuario, acciones: await this.roles.accionesDe(roles) };
    }
    async obtenerSesion(id, versionCredenciales) {
        const usuario = await this.usuarios.buscarPorId(id);
        if (!usuario) throw new ErrorAplicacion(401, 'Usuario inexistente');
        if (versionCredenciales !== undefined && versionCredenciales !== (usuario.versionCredenciales ?? 0)) throw new ErrorAplicacion(401, 'La contrasena cambio. Inicie sesion nuevamente');
        if (usuario.verificado === false) throw new ErrorAplicacion(401, 'Cuenta pendiente de verificacion por un administrador');
        const roles = await this.roles.idsDe(usuario.roles);
        return { id, correo: usuario.correo, verificado: true, roles, acciones: await this.roles.accionesDe(roles) };
    }
}
