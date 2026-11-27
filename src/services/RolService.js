import { noEncontrado, solicitudInvalida } from '../core/errores.js';
import { transaccion } from '../core/transaccion.js';
import { ACCIONES } from '../auth/permisos.js';

const CODIGO_ROL = /^[A-Z][A-Z0-9_]{1,39}$/;

// Roles (acciones permitidas) y su asignacion a usuarios
export default class RolService {
    constructor({ roles, usuarios }) {
        this.roles = roles;
        this.usuarios = usuarios;
    }

    acciones() {
        return ACCIONES;
    }

    listar() {
        return this.roles.listar();
    }

    // Crea o actualiza el rol
    guardar(codigo, { nombre, acciones }) {
        if (!CODIGO_ROL.test(codigo) || typeof nombre !== 'string' || !nombre.trim() || nombre.length > 80
            || !Array.isArray(acciones) || acciones.some((a) => !ACCIONES.includes(a))) {
            throw solicitudInvalida('Rol o acciones invalidos');
        }
        return transaccion((session) => this.roles.guardar(
            codigo,
            { nombre: nombre.trim(), acciones: [...new Set(acciones)] },
            { session },
        ));
    }

    listarUsuarios() {
        return this.usuarios.listar();
    }

    asignarRoles(idUsuario, roles) {
        if (!Array.isArray(roles) || roles.some((r) => typeof r !== 'string')) {
            throw solicitudInvalida('Usuario o roles invalidos');
        }
        const ids = [...new Set(roles)];
        return transaccion(async (session) => {
            if (await this.roles.contarPorIds(ids) !== ids.length) {
                throw solicitudInvalida('Hay roles inexistentes');
            }
            const usuario = await this.usuarios.actualizarRoles(idUsuario, ids, { session });
            if (!usuario) throw noEncontrado('Usuario inexistente');
            return usuario;
        });
    }
}
