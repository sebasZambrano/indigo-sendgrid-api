import mongoose from 'mongoose';

// Cuanto tiempo se conservan los registros de auditoria de usuarios (coleccion auditoriausuarios)
// por componente y, opcionalmente, por accion. accion '*' = todas las acciones del componente.
// Una regla de una accion concreta tiene prioridad sobre la de '*' del mismo componente.
const RetencionAuditoriaSchema = new mongoose.Schema(
    {
        formulario: { type: String, required: true, trim: true },
        accion: { type: String, required: true, trim: true, default: '*' },
        dias: { type: Number, required: true, min: 1, max: 3650 },
        activo: { type: Boolean, default: true },
    },
    {
        collection: 'retencionauditoria',
        timestamps: { createdAt: 'fechaCreacion', updatedAt: 'fechaActualizacion' },
    }
);

RetencionAuditoriaSchema.index({ formulario: 1, accion: 1 }, { unique: true });

export default mongoose.model('RetencionAuditoria', RetencionAuditoriaSchema);
