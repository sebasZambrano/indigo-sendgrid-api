import { IRolesRepository } from '../interfaces/rolesRepository.js';
import { guardarConAuditoria } from '../core/cambiosAuditoria.js';
import { exigirSesion } from './sesionEscritura.js';
export class RolesRepository extends IRolesRepository {
    constructor(modelo) { super(); this.modelo = modelo; }
    listar() { return this.modelo.find().sort({ codigo: 1 }).lean(); }
    buscarPorIds(ids, session) {
        const validos = ids.map(String).filter(id => /^[a-f0-9]{24}$/i.test(id));
        return this.modelo.find({ _id: { $in: validos } }).session(session ?? null).lean();
    }
    crearSemilla({ codigo, nombre, acciones }, session) {
        exigirSesion(session);
        return this.modelo.findOneAndUpdate({ codigo }, { $setOnInsert: { codigo, nombre, acciones } }, {
            session, upsert: true, runValidators: true, returnDocument: 'after',
        });
    }
    guardar(id, { codigo, nombre, acciones }, session) {
        exigirSesion(session);
        return guardarConAuditoria(this.modelo, { _id: id ?? new this.modelo()._id }, { $set: { codigo, nombre, acciones } }, {
            session, upsert: !id, returnDocument: 'after', runValidators: true,
        });
    }
}
