import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { ofuscarId } from '../auth/ids.js';

const RONDAS_BCRYPT = 10;

const UsuarioSchema = new mongoose.Schema(
    {
        roles: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Rol' }], default: undefined },
        // Sin campo: cuenta anterior al flujo de verificacion.
        verificado: { type: Boolean, default: undefined },
        versionCredenciales: { type: Number, default: 0, min: 0 },
        correo: {
            type: String,
            required: [true, 'El correo es obligatorio'],
            unique: true,
            lowercase: true,
            trim: true,
            match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Correo invalido'],
        },
        // Se guarda el hash de bcrypt, nunca la contraseña en texto plano
        contrasena: {
            type: String,
            required: [true, 'La contraseña es obligatoria'],
            minlength: [8, 'La contraseña debe tener al menos 8 caracteres'],
            select: false,
        },
    },
    {
        collection: 'usuarios',
        timestamps: { createdAt: 'fechaCreacion', updatedAt: 'fechaActualizacion' },
    }
);

// Cifra la contraseña solo cuando es nueva o cambió
UsuarioSchema.pre('save', async function () {
    if (this.isModified('contrasena')) {
        this.contrasena = await bcrypt.hash(this.contrasena, RONDAS_BCRYPT);
    }
});

UsuarioSchema.methods.compararContrasena = function (contrasena) {
    return bcrypt.compare(contrasena, this.contrasena);
};

UsuarioSchema.methods.toJSON = function () {
    const { _id, __v, contrasena, versionCredenciales, ...datos } = this.toObject();
    return { id: ofuscarId(_id), ...datos, roles: (datos.roles ?? []).map(ofuscarId) };
};

export default mongoose.model('Usuario', UsuarioSchema);
