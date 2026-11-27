import IAuditoriaUsuarioRepository from '../interfaces/IAuditoriaUsuarioRepository.js';
export default class AuditoriaUsuarioRepository extends IAuditoriaUsuarioRepository {
    constructor(modelo) { super(); this.modelo = modelo; }
    crear(datos, { session }) {
        if (!session) throw new Error('Auditoria requiere session');
        return this.modelo.create([datos], { session });
    }
    finalizar(solicitudId, datos, { session }) {
        if (!session) throw new Error('Auditoria requiere session');
        return this.modelo.updateOne({ solicitudId }, { $set: datos }, { session, runValidators: true });
    }
    listar(filtro, pagina, limite) {
        return this.modelo.find(filtro).sort({ fecha: -1, _id: -1 }).skip((pagina - 1) * limite).limit(limite).select('-_id').lean();
    }
    contar(filtro) { return this.modelo.countDocuments(filtro); }
}
