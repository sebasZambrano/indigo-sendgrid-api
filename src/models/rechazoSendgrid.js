import mongoose from 'mongoose';
import { ESTADOS_AUDITADOS, ESTADOS_RESOLUCION, REGLAS } from '../core/estadosSendgrid.js';

// Correos de SendGrid no entregados o con entrega demorada (antes dbo.auditResponseSend).
// Un documento por (mensaje, estado): un mismo correo puede tener 'deferred' y luego 'bounced'.
// Todas las fechas en UTC. fechaRegistro/fechaActualizacion las maneja la sincronizacion.
const RechazoSendgridSchema = new mongoose.Schema(
    {
        sgMessageId: { type: String, required: true },
        baseDatos: { type: String, required: true },
        nit: { type: String, required: true },         // posicion 1 del asunto
        razonSocial: String,                           // posicion 2 del asunto
        factura: String,                               // posicion 3 del asunto
        tipoDocumento: String,                         // posicion 4 del asunto (01 = factura de venta)
        asunto: String,
        fromEmail: String,
        toEmail: { type: String, required: true },
        estado: { type: String, required: true, enum: ESTADOS_AUDITADOS },
        tipoFalla: { type: String, required: true, enum: Object.values(REGLAS).map((r) => r.tipoFalla) },
        esFinal: { type: Boolean, required: true },    // false = SendGrid sigue reintentando (deferred)
        codigoSmtp: String,                            // ej. '550 5.1.1', extraido de reason
        reason: String,                                // respuesta del servidor destino
        fechaEnvio: { type: Date, required: true },    // sg_message_id_created_at
        estadoResolucion: { type: String, enum: [...ESTADOS_RESOLUCION, null], default: null }, // solo deferred
        fechaResolucion: { type: Date, default: null },
        // Cuando se proceso para New Relic (null = pendiente)
        enviadoNewRelic: { type: Date, default: null },
        // true = no se envio porque ese destinatario ya tenia un evento con el mismo estado
        omitidoNewRelic: { type: Boolean, default: false },
        fechaRegistro: { type: Date, default: Date.now },
        fechaActualizacion: { type: Date, default: Date.now },
    },
    { collection: 'auditresponsesend' }
);

RechazoSendgridSchema.index({ sgMessageId: 1, estado: 1 }, { unique: true });
RechazoSendgridSchema.index({ nit: 1, factura: 1 });
RechazoSendgridSchema.index({ nit: 1, fechaEnvio: -1 });
RechazoSendgridSchema.index({ estado: 1, fechaEnvio: -1 });
RechazoSendgridSchema.index({ nit: 1, estado: 1, estadoResolucion: 1 });
RechazoSendgridSchema.index({ nit: 1, enviadoNewRelic: 1, fechaEnvio: 1 });
RechazoSendgridSchema.index({ enviadoNewRelic: 1, fechaEnvio: 1 });
// Clave de duplicado de la sincronizacion: empresa + factura + destinatario + estado
RechazoSendgridSchema.index({ nit: 1, factura: 1, toEmail: 1, estado: 1 });
// Limpieza programada: rechazos con fechaEnvio anterior a la retencion
RechazoSendgridSchema.index({ fechaEnvio: 1 });
// Regla de New Relic: ya se envio un evento de este destinatario con este estado?
RechazoSendgridSchema.index({ toEmail: 1, estado: 1, enviadoNewRelic: 1 });

export default mongoose.model('RechazoSendgrid', RechazoSendgridSchema);
