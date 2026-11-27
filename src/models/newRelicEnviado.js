import mongoose from 'mongoose';

// Destinatario + estado que ya tiene un evento SendgridRechazo en New Relic.
// Es la memoria de la regla "un evento por destinatario y estado": se guarda aparte de los rechazos
// para que siga valiendo aunque la limpieza programada borre los rechazos antiguos.
const NewRelicEnviadoSchema = new mongoose.Schema(
    {
        toEmail: { type: String, required: true },   // en minusculas
        estado: { type: String, required: true },
        primerEnvio: { type: Date, default: Date.now },
    },
    { collection: 'newrelicenviados' }
);

NewRelicEnviadoSchema.index({ toEmail: 1, estado: 1 }, { unique: true });

export default mongoose.model('NewRelicEnviado', NewRelicEnviadoSchema);
