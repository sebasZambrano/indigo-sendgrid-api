import Usuario from '../models/usuario.js';
import IUsuarioRepository from '../interfaces/IUsuarioRepository.js';

export default class UsuarioRepository extends IUsuarioRepository {
    contar() {
        return Usuario.estimatedDocumentCount();
    }

    buscarPorId(id) {
        return Usuario.findById(id).lean();
    }

    // Documento (no lean) para usar compararContrasena()
    buscarPorCorreoConContrasena(correo) {
        return Usuario.findOne({ correo }).select('+contrasena');
    }

    listar() {
        return Usuario.find().sort({ correo: 1 }).lean();
    }

    // create con session exige un arreglo
    async crear({ correo, contrasena }, { session } = {}) {
        const [usuario] = await Usuario.create([{ correo, contrasena }], { session });
        return usuario;
    }

    actualizarRoles(id, roles, { session } = {}) {
        return Usuario.findByIdAndUpdate(id, { $set: { roles } }, { returnDocument: 'after', runValidators: true, session });
    }
}
