import mongoose from 'mongoose';

// Rutas del frontend: que componente se muestra en cada path y con que tipo de acceso
const RutaSeguridadSchema = new mongoose.Schema(
    {
        // Unico y en minusculas: el enrutador del frontend no distingue mayusculas
        path: {
            type: String,
            required: [true, 'El path es obligatorio'],
            unique: true,
            trim: true,
            lowercase: true,
            match: [/^\/[a-z0-9\-_/:]*$/, 'El path debe empezar con / y solo usar letras, numeros, - _ / :'],
        },
        // Nombre del componente registrado en el frontend (src/rutas/componentes.ts); un componente por ruta
        componente: {
            type: String,
            required: [true, 'El componente es obligatorio'],
            unique: true,
            trim: true,
            match: [/^[A-Za-z][A-Za-z0-9]*$/, 'Nombre de componente invalido'],
        },
        // Texto del menu; las rutas privadas con titulo aparecen en la barra superior
        titulo: { type: String, trim: true, maxlength: 60 },
        accessType: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'AccessType',
            required: [true, 'El tipo de acceso es obligatorio'],
        },
        // Roles (ObjectId) que ven la ruta. Vacio = todos los usuarios con sesion.
        // Solo aplica a rutas privadas; quien tiene 'rutas.administrar' ve todas.
        roles: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Rol' }], default: [] },
        // Consecutivo 1..n; lo asigna el backend (ver src/rutas/orden.js)
        orden: { type: Number, min: 1 },
        activo: { type: Boolean, default: true },
    },
    {
        collection: 'rutasseguridad',
        timestamps: { createdAt: 'fechaCreacion', updatedAt: 'fechaActualizacion' },
    }
);

export default mongoose.model('RutaSeguridad', RutaSeguridadSchema);
