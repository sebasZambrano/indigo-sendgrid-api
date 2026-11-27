import { ErrorAplicacion } from './errorAplicacion.js';
/** @param {import('../interfaces/rolesRepository.js').IRolesRepository} rolesRepository */
export class RolesService {
    constructor(rolesRepository, usuariosRepository, sesionEscritura, acciones) {
        this.roles = rolesRepository;
        this.usuarios = usuariosRepository;
        this.sesion = sesionEscritura;
        this.acciones = acciones;
    }
    async sembrarAdministrador() {
        return this.sesion.ejecutar(async session => {
            const codigo = 'ADMINISTRADOR';
            const rol = await this.roles.crearSemilla({ codigo, nombre: 'Administrador', acciones: [...this.acciones] }, session);
            if (await this.usuarios.existeConRol(rol._id, session)) return { asignado: false };
            const candidatos = await this.usuarios.candidatosSemilla(session);
            if (candidatos.length === 0) return { asignado: false };
            if (candidatos.length > 1) {
                throw new ErrorAplicacion(409, 'Hay varios usuarios registrados. Indique a cual asignar ADMINISTRADOR antes de ejecutar la semilla');
            }
            await this.usuarios.agregarRol(candidatos[0]._id, rol._id, session);
            return { asignado: true };
        });
    }
    listarAcciones() { return [...this.acciones]; }
    listar() { return this.roles.listar(); }
    async listarUsuarios() {
        const usuarios = await this.usuarios.listar();
        return Promise.all(usuarios.map(async usuario => ({ ...usuario, roles: await this.idsDe(usuario.roles) })));
    }
    async idsDe(valores) {
        if (!valores?.length) return [];
        return [...new Set((await this.roles.buscarPorIds(valores)).map(rol => String(rol._id)))];
    }
    async accionesDe(ids) {
        if (!ids?.length) return [];
        const roles = await this.roles.buscarPorIds(ids);
        return [...new Set(roles.flatMap(rol => rol.acciones ?? []))];
    }
    async guardar(id, datos) {
        const { codigo, nombre, acciones } = datos ?? {};
        if (!/^[A-Z][A-Z0-9_]{1,39}$/.test(codigo) || typeof nombre !== 'string' || !nombre.trim() || nombre.length > 80 || !Array.isArray(acciones) || acciones.some(a => !this.acciones.includes(a))) {
            throw new ErrorAplicacion(400, 'Rol o acciones invalidos');
        }
        return this.sesion.ejecutar(async session => {
            const rol = await this.roles.guardar(id, { codigo, nombre: nombre.trim(), acciones: [...new Set(acciones)] }, session);
            if (!rol) throw new ErrorAplicacion(404, 'Rol inexistente');
            return rol;
        });
    }
    async asignarRoles(id, roles, verificado, actorId, contrasena, accionesActor = [], rolesContrasena = []) {
        if (contrasena !== undefined) {
            if (!accionesActor.some(accion => ['usuarios.administrar', 'usuarios.contrasenas'].includes(accion))) throw new ErrorAplicacion(403, 'No tiene permiso para cambiar contrasenas de usuarios');
            if (typeof contrasena !== 'string' || contrasena.length < 8 || Buffer.byteLength(contrasena, 'utf8') > 72) {
                throw new ErrorAplicacion(400, 'La contrasena debe tener al menos 8 caracteres y no superar 72 bytes');
            }
        }
        if (!Array.isArray(rolesContrasena) || rolesContrasena.some(rol => typeof rol !== 'string' || !/^[a-f0-9]{24}$/i.test(rol))) throw new ErrorAplicacion(400, 'Roles del cambio de contrasena invalidos');
        if (rolesContrasena.length && contrasena === undefined) throw new ErrorAplicacion(400, 'Ingrese la nueva contrasena para cambiarla por rol');
        const alcance = [...new Set(rolesContrasena)];
        if (verificado !== undefined && typeof verificado !== 'boolean') throw new ErrorAplicacion(400, 'Estado de verificacion invalido');
        if (!id || !Array.isArray(roles) || roles.some(r => typeof r !== 'string' || !/^[a-f0-9]{24}$/i.test(r))) throw new ErrorAplicacion(400, 'Usuario o roles invalidos');
        const ids = [...new Set(roles)];
        return this.sesion.ejecutar(async session => {
            const existentes = await this.roles.buscarPorIds(ids, session);
            if (existentes.length !== ids.length) throw new ErrorAplicacion(400, 'Hay roles inexistentes');
            if (alcance.some(rol => !ids.includes(rol))) throw new ErrorAplicacion(400, 'El alcance debe usar roles asignados al usuario editado');
            if (String(id) === String(actorId) && (verificado === false || !existentes.some(rol => rol.acciones?.includes('usuarios.administrar')))) {
                throw new ErrorAplicacion(400, 'No puede quitar su propia verificacion ni su permiso para administrar usuarios');
            }
            const usuario = await this.usuarios.asignarRoles(id, existentes.map(rol => String(rol._id)), session, verificado, contrasena);
            if (!usuario) throw new ErrorAplicacion(404, 'Usuario inexistente');
            if (alcance.length) await this.usuarios.cambiarContrasenasPorRoles(alcance, id, contrasena, session);
            return usuario;
        });
    }
}
