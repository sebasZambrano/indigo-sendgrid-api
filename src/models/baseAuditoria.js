import mongoose from 'mongoose';

// Bases de Azure SQL (una por cliente) que se auditan en SendGrid.
// Reemplaza SQL_DATABASES y FECHAINITIAL del .env; se configura desde el frontend.
const BaseAuditoriaSchema = new mongoose.Schema(
    {
        baseDatos: {
            type: String,
            required: [true, 'La base de datos es obligatoria'],
            unique: true,
            trim: true,
            uppercase: true,
            match: [/^[A-Z0-9_-]+$/, 'Nombre de base invalido: solo letras, numeros, - y _'],
        },
        // Empresa de dbo.INEMPRESU de la base; se lee al guardar y en cada sincronizacion
        nit: { type: String, required: true, unique: true, trim: true },
        digitoVerificacion: { type: String, trim: true },
        nombre: { type: String, trim: true },
        // Desde que dia se auditan los envios (YYYY-MM-DD, hora Colombia)
        fechaInicial: {
            type: String,
            required: [true, 'La fecha inicial es obligatoria'],
            match: [/^\d{4}-\d{2}-\d{2}$/, 'La fecha inicial debe ser YYYY-MM-DD'],
        },
        // Las inactivas no entran en la sincronizacion de todas las bases
        activo: { type: Boolean, default: true },
        ultimaSincronizacion: { type: Date, default: null },
        ultimoError: { type: String, default: null },
    },
    {
        collection: 'basesauditoria',
        timestamps: { createdAt: 'fechaCreacion', updatedAt: 'fechaActualizacion' },
    }
);

export default mongoose.model('BaseAuditoria', BaseAuditoriaSchema);
