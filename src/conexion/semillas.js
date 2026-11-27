import { migrarRolesAIds } from './migrarRolesAIds.js';
import { rolesService } from './seguridad.js';
import mongoose from 'mongoose';
import AccessType from '../models/accessType.js';
import RutaSeguridad from '../models/rutaSeguridad.js';
import { normalizarOrden } from '../rutas/orden.js';

// Catalogo de tipos de acceso. El frontend usa el codigo para decidir quien entra a la ruta.
const ACCESS_TYPES = [
    { codigo: 'PUBLICA', nombre: 'Pública', descripcion: 'Visible para todos, con o sin sesión' },
    { codigo: 'PRIVADA', nombre: 'Privada', descripcion: 'Requiere sesión iniciada' },
    { codigo: 'SOLO_INVITADO', nombre: 'Solo invitado', descripcion: 'Solo sin sesión (ej. login y registro); con sesión redirige al inicio' },
];

// Rutas iniciales: sin ellas no se podria entrar al login ni a la configuracion de rutas
const RUTAS_INICIALES = [
    { path: '/login', componente: 'Login', titulo: 'Iniciar sesión', accessType: 'SOLO_INVITADO', orden: 1 },
    // Privada: crear usuarios exige sesion (POST /api/auth/registro)
    { path: '/registro', componente: 'Registro', titulo: 'Crear cuenta', accessType: 'PRIVADA', orden: 2 },
    { path: '/facturas', componente: 'Facturas', titulo: 'Facturas', accessType: 'PRIVADA', orden: 3 },
    { path: '/configuracion/rutas', componente: 'ConfiguracionRutas', titulo: 'Rutas', accessType: 'PRIVADA', orden: 4 },
];

// Idempotente: agrega los tipos de acceso que falten, crea las rutas solo si la coleccion
// esta vacia y deja el orden consecutivo (1..n)
export const cargarSemillas = async () => {
    await migrarRolesAIds();
    await rolesService.sembrarAdministrador();
    await AccessType.bulkWrite(ACCESS_TYPES.map((tipo) => ({
        updateOne: { filter: { codigo: tipo.codigo }, update: { $setOnInsert: tipo }, upsert: true },
    })));

    if (await RutaSeguridad.estimatedDocumentCount() === 0) {
        const tipos = await AccessType.find().lean();
        const idPorCodigo = Object.fromEntries(tipos.map((t) => [t.codigo, t._id]));
        await RutaSeguridad.insertMany(RUTAS_INICIALES.map((r) => ({ ...r, accessType: idPorCodigo[r.accessType] })));
        console.log(`✅ Rutas iniciales creadas en rutasseguridad: ${RUTAS_INICIALES.map((r) => r.path).join(', ')}`);
    }

    const session = await mongoose.startSession();
    try {
        await session.withTransaction(async () => {
            const existente = await RutaSeguridad.exists({ $or: [{ path: '/estado-servicios' }, { componente: 'EstadoServicios' }] }).session(session);
            if (existente) return;
            const privada = await AccessType.findOne({ codigo: 'PRIVADA' }).session(session).lean();
            if (!privada) throw new Error('No existe el tipo de acceso PRIVADA');
            const ultima = await RutaSeguridad.findOne().sort({ orden: -1 }).session(session).lean();
            await RutaSeguridad.create([{
                path: '/estado-servicios', componente: 'EstadoServicios', titulo: 'Estado de servicios',
                accessType: privada._id, activo: true, orden: (ultima?.orden ?? 0) + 1,
            }], { session });
        });
    } finally { await session.endSession(); }

    const renumeradas = await normalizarOrden();
    if (renumeradas) {
        console.log(`✅ Orden de rutas renumerado (1..n): ${renumeradas} ruta(s) ajustada(s)`);
    }
};
