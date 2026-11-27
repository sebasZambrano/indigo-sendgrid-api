import NewRelicEnviado from '../models/newRelicEnviado.js';
import INewRelicEnviadoRepository from '../interfaces/INewRelicEnviadoRepository.js';

export default class NewRelicEnviadoRepository extends INewRelicEnviadoRepository {
    buscarPares(correos, estados) {
        return NewRelicEnviado.find({ toEmail: { $in: correos }, estado: { $in: estados } }, 'toEmail estado').lean();
    }

    recordar(pares, { session } = {}) {
        if (!pares.length) return Promise.resolve();
        return NewRelicEnviado.bulkWrite(pares.map(({ toEmail, estado }) => ({
            updateOne: { filter: { toEmail, estado }, update: { $setOnInsert: { toEmail, estado } }, upsert: true },
        })), { ordered: false, session });
    }
}
