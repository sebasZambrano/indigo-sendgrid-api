import bcrypt from 'bcryptjs';
import { IUsuariosRepository } from '../interfaces/usuariosRepository.js';
import { guardarConAuditoria } from '../core/cambiosAuditoria.js';
import { exigirSesion } from './sesionEscritura.js';
export class UsuariosRepository extends IUsuariosRepository {
    constructor(modelo) { super(); this.modelo = modelo; }
    existeConRol(rolId, session) {
        return this.modelo.exists({ roles: rolId }).session(session);
    }
    candidatosSemilla(session) {
        return this.modelo.find().select('_id').sort({ _id: 1 }).limit(2).session(session).lean();
    }
    agregarRol(id, rolId, session) {
        exigirSesion(session);
        return this.modelo.updateOne({ _id: id }, { $addToSet: { roles: rolId } }, { session, runValidators: true });
    }
    listar() { return this.modelo.find().sort({ correo: 1 }).lean(); }
    buscarPorId(id, session) { return this.modelo.findById(id).session(session ?? null).lean(); }
    buscarPorCorreo(correo) { return this.modelo.findOne({ correo }).select('+contrasena'); }
    contar() { return this.modelo.estimatedDocumentCount(); }
    async crear({ correo, contrasena, verificado }, session) {
        exigirSesion(session);
        const [usuario] = await this.modelo.create([{ correo, contrasena, verificado }], { session });
        return usuario;
    }
    async asignarRoles(id, roles, session, verificado, contrasena) {
        exigirSesion(session);
        // findOneAndUpdate no ejecuta el hook pre-save: cifrar antes de actualizar.
        const hash = contrasena === undefined ? undefined : await bcrypt.hash(contrasena, 10);
        return guardarConAuditoria(this.modelo, { _id: id }, {
            $set: { roles, ...(verificado === undefined ? {} : { verificado }), ...(hash === undefined ? {} : { contrasena: hash }) },
            ...(hash === undefined ? {} : { $inc: { versionCredenciales: 1 } }),
        }, {
            session, returnDocument: 'after', runValidators: true,
        });
    }
    async cambiarContrasenasPorRoles(roles, excluirId, contrasena, session) {
        exigirSesion(session);
        const usuarios = await this.modelo.find({ roles: { $in: roles }, _id: { $ne: excluirId } })
            .select('_id').session(session).lean();
        // Una sola seleccion evita repetir usuarios con varios roles marcados.
        // Cada usuario recibe su propio hash y conserva estado y roles.
        for (const usuario of usuarios) {
            const hash = await bcrypt.hash(contrasena, 10);
            await guardarConAuditoria(this.modelo, { _id: usuario._id }, {
                $set: { contrasena: hash }, $inc: { versionCredenciales: 1 },
            }, { session, returnDocument: 'after', runValidators: true });
        }
        return usuarios.length;
    }

}
