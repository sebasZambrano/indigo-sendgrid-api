import ITemaRepository from '../interfaces/ITemaRepository.js';
import { guardarConAuditoria } from '../core/cambiosAuditoria.js';
export default class TemaRepository extends ITemaRepository {
    constructor(modelo) { super(); this.modelo = modelo; }
    async obtener() { return (await this.modelo.findOne({ clave: 'sitio' }).select('tema').lean())?.tema ?? null; }
    async guardar(tema) { return (await guardarConAuditoria(this.modelo, { clave: 'sitio' }, { $set: { tema } }, { upsert: true, runValidators: true })).tema; }
}
