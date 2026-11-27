import mongoose from 'mongoose';
import { ACCIONES } from '../auth/permisos.js';
const schema = new mongoose.Schema({
    codigo: { type: String, required: true, unique: true, trim: true, match: /^[A-Z][A-Z0-9_]{1,39}$/ },
    nombre: { type: String, required: true, trim: true, maxlength: 80 },
    acciones: { type: [{ type: String, enum: ACCIONES }], default: undefined },
}, { collection: 'roles', timestamps: true });
export default mongoose.model('Rol', schema);
