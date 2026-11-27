import mongoose from 'mongoose';

// Todas las escrituras en MongoDB van dentro de una sesion con transaccion:
//   await transaccion(async (session) => {
//       await repo.crear(datos, { session });
//       await otroRepo.actualizar(id, cambios, { session });
//   });
// Si algo falla, no queda nada a medias. withTransaction reintenta el bloque ante errores
// transitorios, asi que dentro solo van operaciones de Mongo (nunca llamadas HTTP a SendGrid
// o New Relic). Dentro de una transaccion las operaciones van en serie, no con Promise.all.
//
// Las transacciones requieren replica set (Atlas lo es). En un MongoDB standalone se usa
// la sesion sin transaccion y se avisa una vez al arrancar.

let soportaTransacciones = true;

// Se llama al conectar: detecta si el servidor admite transacciones
export const detectarTransacciones = async () => {
    const hola = await mongoose.connection.db.admin().command({ hello: 1 });
    soportaTransacciones = Boolean(hola.setName || hola.msg === 'isdbgrid');
    if (!soportaTransacciones) {
        console.warn('⚠️  MongoDB no es replica set: las escrituras usan sesión pero sin transacción');
    }
    return soportaTransacciones;
};

export const transaccion = async (trabajo) => {
    const session = await mongoose.startSession();
    try {
        if (!soportaTransacciones) {
            return await trabajo(session);
        }
        let resultado;
        await session.withTransaction(async () => {
            resultado = await trabajo(session);
        });
        return resultado;
    } finally {
        await session.endSession();
    }
};
