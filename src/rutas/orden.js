import RutaSeguridad from '../models/rutaSeguridad.js';

// El orden de las rutas es consecutivo (1, 2, 3...) y lo maneja el backend:
// - una ruta nueva va al final
// - al eliminar se cierran los huecos
// - para reordenar se intercambia con la ruta vecina

export const siguienteOrden = async () => {
    const ultima = await RutaSeguridad.findOne().sort({ orden: -1 }).select('orden').lean();
    return (ultima?.orden ?? 0) + 1;
};

// Renumera todas las rutas 1..n respetando el orden actual
export const normalizarOrden = async () => {
    const rutas = await RutaSeguridad.find().sort({ orden: 1, path: 1 }).select('orden').lean();
    const cambios = rutas
        .map((r, i) => ({ id: r._id, actual: r.orden, nuevo: i + 1 }))
        .filter((r) => r.actual !== r.nuevo)
        .map((r) => ({ updateOne: { filter: { _id: r.id }, update: { $set: { orden: r.nuevo } } } }));

    if (cambios.length) {
        await RutaSeguridad.bulkWrite(cambios);
    }
    return cambios.length;
};

// Intercambia el orden de la ruta con la anterior ('arriba') o la siguiente ('abajo')
export const moverRuta = async (id, direccion) => {
    const ruta = await RutaSeguridad.findById(id).select('orden').lean();
    if (!ruta) {
        return { error: 404, mensaje: 'La ruta no existe' };
    }

    const arriba = direccion === 'arriba';
    const vecina = await RutaSeguridad.findOne({ orden: arriba ? { $lt: ruta.orden } : { $gt: ruta.orden } })
        .sort({ orden: arriba ? -1 : 1 })
        .select('orden')
        .lean();
    if (!vecina) {
        return { error: 400, mensaje: `La ruta ya es la ${arriba ? 'primera' : 'ultima'}` };
    }

    await RutaSeguridad.bulkWrite([
        { updateOne: { filter: { _id: ruta._id }, update: { $set: { orden: vecina.orden } } } },
        { updateOne: { filter: { _id: vecina._id }, update: { $set: { orden: ruta.orden } } } },
    ]);
    return {};
};
