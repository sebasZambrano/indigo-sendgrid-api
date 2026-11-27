import BaseAuditoria from '../models/baseAuditoria.js';
import IBaseAuditoriaRepository from '../interfaces/IBaseAuditoriaRepository.js';

export default class BaseAuditoriaRepository extends IBaseAuditoriaRepository {
    listar() {
        return BaseAuditoria.find().sort({ baseDatos: 1 }).lean();
    }

    listarParaSincronizar(nits = []) {
        return BaseAuditoria.find(nits.length ? { nit: { $in: nits } } : { activo: true }).sort({ baseDatos: 1 }).lean();
    }

    buscarPorNit(nit) {
        return BaseAuditoria.findOne({ nit }).lean();
    }

    buscarPorNits(nits) {
        return BaseAuditoria.find({ nit: { $in: nits } }, 'nit nombre baseDatos').lean();
    }

    async crear(datos, { session } = {}) {
        const [base] = await BaseAuditoria.create([datos], { session });
        return base;
    }

    actualizar(id, datos, { session } = {}) {
        return BaseAuditoria.findByIdAndUpdate(id, datos, { returnDocument: 'after', runValidators: true, session });
    }

    eliminar(id, { session } = {}) {
        return BaseAuditoria.findByIdAndDelete(id, { session });
    }

    registrarSincronizacion(id, cambios, { session } = {}) {
        return BaseAuditoria.updateOne({ _id: id }, { $set: cambios }, { session });
    }
}
