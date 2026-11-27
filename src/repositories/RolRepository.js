import Rol from '../models/rol.js';
import IRolRepository from '../interfaces/IRolRepository.js';

export default class RolRepository extends IRolRepository {
    listar() {
        return Rol.find().sort({ codigo: 1 }).lean();
    }

    buscarPorIds(ids) {
        return ids?.length ? Rol.find({ _id: { $in: ids } }).lean() : Promise.resolve([]);
    }

    contarPorIds(ids) {
        return Rol.countDocuments({ _id: { $in: ids } });
    }

    guardar(codigo, { nombre, acciones }, { session } = {}) {
        return Rol.findOneAndUpdate(
            { codigo },
            { $set: { nombre, acciones } },
            { upsert: true, returnDocument: 'after', runValidators: true, session },
        ).lean();
    }
}
