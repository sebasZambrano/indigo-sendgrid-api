import mongoose from 'mongoose';

// Seguimiento de las notificaciones de facturas marcadas para reenvio (Status = 0 en la base del cliente).
// El watcher de reenvios (src/reenvios/watcher.js) avanza el estado:
//   PENDIENTE     marcada en 0; esperando que facturacion la reenvie (vuelve a Status = 1)
//   REENVIADA     facturacion la reenvio; esperando el resultado en SendGrid
//   ENTREGADA     SendGrid la entrego (delivered)
//   NO_ENTREGADA  SendGrid la descarto o el buzon la rechazo (dropped, bounced, blocked)
//   SIN_CONFIRMAR paso el tiempo maximo sin que facturacion la reenviara o sin registro en SendGrid
export const ESTADOS_REENVIO = ['PENDIENTE', 'REENVIADA', 'ENTREGADA', 'NO_ENTREGADA', 'SIN_CONFIRMAR'];

const ReenvioNotificacionSchema = new mongoose.Schema(
    {
        nit: { type: String, required: true },
        baseDatos: { type: String, required: true },
        empresa: String,
        notificacionId: { type: Number, required: true },   // Billing.ElectronicDocumentNotification.Id
        factura: String,
        email: { type: String, required: true, lowercase: true, trim: true },
        estadoAnterior: Number,                             // Status antes de marcar (0 o 1)
        estado: { type: String, enum: ESTADOS_REENVIO, default: 'PENDIENTE' },
        usuario: String,                                    // quien marco el reenvio
        marcadoEn: { type: Date, default: Date.now },
        fechaReenvio: { type: Date, default: null },        // ShippingDate cuando facturacion la reenvio
        estadoSendgrid: { type: String, default: null },
        motivo: { type: String, default: null },
        sgMessageId: { type: String, default: null },
        ultimaRevision: { type: Date, default: null },
        fechaActualizacion: { type: Date, default: Date.now },
    },
    { collection: 'reenviosnotificacion' }
);

ReenvioNotificacionSchema.index({ estado: 1, marcadoEn: 1 });
ReenvioNotificacionSchema.index({ email: 1, marcadoEn: -1 });

export default mongoose.model('ReenvioNotificacion', ReenvioNotificacionSchema);
