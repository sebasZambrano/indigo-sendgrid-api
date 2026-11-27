import { ErrorApp, conDuplicado } from '../core/errores.js';
import { transaccion } from '../core/transaccion.js';
import { generarToken, verificarToken } from '../auth/token.js';

// Inicio de sesion, sesion actual y registro de usuarios
export default class AuthService {
    constructor({ usuarios, roles }) {
        this.usuarios = usuarios;
        this.roles = roles;
    }

    // Acciones permitidas: la union de las acciones de los roles del usuario
    async accionesDe(idsRoles) {
        const roles = await this.roles.buscarPorIds(idsRoles ?? []);
        return [...new Set(roles.flatMap((r) => r.acciones ?? []))];
    }

    // -> { usuario (documento), acciones, token, expiraEn }
    async iniciarSesion(correo, contrasena) {
        const usuario = await this.usuarios.buscarPorCorreoConContrasena(correo);
        // Mismo mensaje si no existe el correo o la contraseña no coincide
        if (!usuario || !(await usuario.compararContrasena(contrasena))) {
            throw new ErrorApp(401, 'Correo o contraseña incorrectos');
        }
        const { token, expiraEn } = await generarToken(usuario);
        return { usuario, acciones: await this.accionesDe(usuario.roles), token, expiraEn };
    }

    // Usuario de la cookie de sesion -> { id, correo, roles, acciones }. ErrorApp 401 si no es valida.
    async usuarioDeSesion(token) {
        let id;
        try {
            ({ id } = await verificarToken(token));
        } catch (err) {
            throw new ErrorApp(401, err.code === 'ERR_JWT_EXPIRED' ? 'La sesión venció' : 'Sesión inválida');
        }
        const usuario = await this.usuarios.buscarPorId(id);
        if (!usuario) {
            throw new ErrorApp(401, 'Usuario inexistente');
        }
        const roles = usuario.roles ?? [];
        return { id, correo: usuario.correo, roles, acciones: await this.accionesDe(roles) };
    }

    async hayUsuarios() {
        return (await this.usuarios.contar()) > 0;
    }

    // Crea el usuario (contraseña cifrada con bcrypt en el modelo); no cambia la sesion de quien lo crea
    registrar({ correo, contrasena }) {
        return conDuplicado(
            transaccion((session) => this.usuarios.crear({ correo, contrasena }, { session })),
            { correo: () => 'Ya existe un usuario con ese correo' },
        );
    }
}
