import mongoose from 'mongoose';

// Configuracion general (un solo documento, clave 'sitio'): logo, pagina de inicio y watcher
const ConfiguracionSitioSchema = new mongoose.Schema(
    {
        clave: { type: String, required: true, unique: true, default: 'sitio' },
        // Programacion del watcher de rechazos (SendGrid -> Mongo -> New Relic)
        watcher: {
            activo: { type: Boolean, default: true },
            cadaMinutos: { type: Number, default: 5, min: 1, max: 1440 },
        },
        // Eliminacion programada de rechazos antiguos (coleccion auditresponsesend)
        limpieza: {
            activo: { type: Boolean, default: false },
            // Minimo 31: SendGrid guarda 30 dias; borrar menos los volveria a traer la sincronizacion
            diasRetencion: { type: Number, default: 90, min: 31, max: 3650 },
            // Cada cuanto se ejecuta: cada <cada> horas, o cada <cada> dias a la <hora> (Colombia)
            unidad: { type: String, enum: ['horas', 'dias'], default: 'dias' },
            cada: { type: Number, default: 1, min: 1, max: 365 },
            // Hora del dia (Colombia) en que se ejecuta cuando la unidad es dias
            hora: { type: Number, default: 2, min: 0, max: 23 },
            // Ultima ejecucion (persistida para respetar la frecuencia aunque se reinicie el backend)
            ultimaEjecucion: { type: Date, default: null },
        },
        // Ruta a la que se va despues de iniciar sesion (null = la primera privada por orden)
        rutaInicio: { type: mongoose.Schema.Types.ObjectId, ref: 'RutaSeguridad', default: null },
        tema: { type: new mongoose.Schema(Object.fromEntries(["fondo","superficie","texto","textoTitulo","borde","boton","textoBoton","botonSecundario","textoSecundario","formulario","textoFormulario","campo","textoCampo","exito","advertencia","error","fondoError","textoError","fondoInfo","textoInfo"].map(campo => [campo, { type: String, match: /^#[0-9A-Fa-f]{6}$/ }])), { _id: false }), default: undefined },
        logo: {
            datos: Buffer,
            tipo: { type: String, enum: ['image/png', 'image/jpeg', 'image/webp'] },
            actualizado: Date,
        },
    },
    {
        collection: 'configuracionsitio',
        timestamps: { createdAt: 'fechaCreacion', updatedAt: 'fechaActualizacion' },
    }
);

export default mongoose.model('ConfiguracionSitio', ConfiguracionSitioSchema);
