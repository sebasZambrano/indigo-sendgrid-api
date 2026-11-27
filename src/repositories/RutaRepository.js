import RutaSeguridad from '../models/rutaSeguridad.js';
import IRutaRepository from '../interfaces/IRutaRepository.js';

const conAcceso = (consulta) => consulta.populate('accessType', 'codigo nombre');

export default class RutaRepository extends IRutaRepository {
    listar({ soloActivas = false } = {}, { session } = {}) {
        return conAcceso(RutaSeguridad.find(soloActivas ? { activo: true } : {}))
            .sort({ orden: 1, path: 1 })
            .session(session ?? null)
            .lean();
    }

    buscarPorId(id, { session } = {}) {
        return conAcceso(RutaSeguridad.findById(id)).session(session ?? null).lean();
    }

    contar({ session } = {}) {
        return RutaSeguridad.countDocuments().session(session ?? null);
    }

    async ultimoOrden({ session } = {}) {
        const ultima = await RutaSeguridad.findOne().sort({ orden: -1 }).select('orden').session(session ?? null).lean();
        return ultima?.orden ?? 0;
    }

    async ordenes({ session } = {}) {
        const rutas = await RutaSeguridad.find().sort({ orden: 1, path: 1 }).select('orden').session(session ?? null).lean();
        return rutas.map((r) => ({ id: r._id, orden: r.orden }));
    }

    vecina(orden, direccion, { session } = {}) {
        const arriba = direccion === 'arriba';
        return RutaSeguridad.findOne({ orden: arriba ? { $lt: orden } : { $gt: orden } })
            .sort({ orden: arriba ? -1 : 1 })
            .select('orden')
            .session(session ?? null)
            .lean();
    }

    async crear(datos, { session } = {}) {
        const [ruta] = await RutaSeguridad.create([datos], { session });
        return ruta;
    }

    crearVarias(rutas, { session } = {}) {
        return RutaSeguridad.insertMany(rutas, { session });
    }

    actualizar(id, datos, { session } = {}) {
        return RutaSeguridad.findByIdAndUpdate(id, datos, { returnDocument: 'after', runValidators: true, session });
    }

    eliminar(id, { session } = {}) {
        return RutaSeguridad.findByIdAndDelete(id, { session });
    }

    asignarOrdenes(cambios, { session } = {}) {
        if (!cambios.length) return Promise.resolve();
        return RutaSeguridad.bulkWrite(cambios.map(({ id, orden }) => ({
            updateOne: { filter: { _id: id }, update: { $set: { orden } } },
        })), { session });
    }
}
