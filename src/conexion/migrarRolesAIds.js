import mongoose from 'mongoose';
import Rol from '../models/rol.js';
import Usuario from '../models/usuario.js';
import RutaSeguridad from '../models/rutaSeguridad.js';
import { transaccion } from '../core/transaccion.js';
import { convertirReferenciasRoles } from '../core/referenciasRoles.js';

// Lectura nativa: evita que el nuevo esquema ObjectId descarte codigos antiguos.
// Se valida todo antes de escribir. La migracion es idempotente y conserva restricciones.
export async function migrarRolesAIds() {
    return transaccion(async session => {
        const catalogo = await Rol.find({}, '_id codigo').session(session).lean();
        const lotes = [];
        for (const modelo of [Usuario, RutaSeguridad]) {
            const documentos = await modelo.collection.find({ roles: { $exists: true } }, {
                session, projection: { _id: 1, roles: 1 },
            }).toArray();
            const operaciones = [];
            for (const documento of documentos) {
                const ids = convertirReferenciasRoles(documento.roles, catalogo);
                const originales = documento.roles;
                if (originales.length === ids.length && originales.every((valor, i) =>
                    valor?._bsontype === 'ObjectId' && String(valor) === ids[i])) continue;
                operaciones.push({ updateOne: {
                    filter: { _id: documento._id, roles: originales },
                    update: { $set: { roles: ids.map(id => new mongoose.Types.ObjectId(id)) } },
                } });
            }
            lotes.push({ modelo, operaciones });
        }
        for (const { modelo, operaciones } of lotes) {
            if (operaciones.length) await modelo.collection.bulkWrite(operaciones, { session });
        }
    });
}
