import mongoose from 'mongoose';
const schema = new mongoose.Schema({
    solicitudId: { type: String, required: true, unique: true },
    formulario: { type: String, required: true },
    accion: { type: String, required: true },
    metodo: { type: String, required: true },
    endpoint: { type: String, required: true },
    usuarioId: { type: mongoose.Schema.Types.ObjectId },
    correo: { type: String },
    autenticado: { type: Boolean, required: true },
    fecha: { type: Date, required: true },
    finalizadaEn: Date,
    estado: { type: String, enum: ['PENDIENTE', 'EXITO', 'ERROR', 'DENEGADO', 'INTERRUMPIDO'], required: true },
    cambioDatos: { type: String, enum: ['MODIFICADO', 'SIN_CAMBIOS', 'CREADO', 'NO_APLICA', 'NO_DETERMINADO', 'NO_CONFIRMADO'] },
    codigoHttp: Number,
    duracionMs: Number,
}, { collection: 'auditoriausuarios', versionKey: false });
schema.index({ formulario: 1, fecha: -1, _id: -1 });
schema.index({ usuarioId: 1, fecha: -1 });
export default mongoose.model('AuditoriaUsuario', schema);
