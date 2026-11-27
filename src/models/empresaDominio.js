import mongoose from 'mongoose';
const schema = new mongoose.Schema({
 nit: { type: String, required: true, unique: true },
 nombre: { type: String, required: true },
 dominios: { type: [String], required: true },
}, { timestamps: true, collection: 'empresasdominios' });
export default mongoose.model('EmpresaDominio', schema);
