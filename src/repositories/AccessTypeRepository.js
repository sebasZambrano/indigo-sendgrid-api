import AccessType from '../models/accessType.js';
import IAccessTypeRepository from '../interfaces/IAccessTypeRepository.js';

export default class AccessTypeRepository extends IAccessTypeRepository {
    listar({ session } = {}) {
        return AccessType.find().sort({ codigo: 1 }).session(session ?? null).lean();
    }

    async existe(id, { session } = {}) {
        return Boolean(await AccessType.exists({ _id: id }).session(session ?? null));
    }

    // Agrega los tipos que falten (por codigo); no modifica los existentes
    asegurar(tipos, { session } = {}) {
        return AccessType.bulkWrite(tipos.map((tipo) => ({
            updateOne: { filter: { codigo: tipo.codigo }, update: { $setOnInsert: tipo }, upsert: true },
        })), { session });
    }
}
