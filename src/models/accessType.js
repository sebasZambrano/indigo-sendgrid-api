import mongoose from 'mongoose';

// Catalogo de tipos de acceso de las rutas del frontend
const AccessTypeSchema = new mongoose.Schema(
    {
        codigo: { type: String, required: true, unique: true, uppercase: true, trim: true },
        nombre: { type: String, required: true, trim: true },
        descripcion: { type: String, trim: true },
    },
    {
        collection: 'accesstype',
        timestamps: { createdAt: 'fechaCreacion', updatedAt: 'fechaActualizacion' },
    }
);

export default mongoose.model('AccessType', AccessTypeSchema);
