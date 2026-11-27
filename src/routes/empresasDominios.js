import { Router } from 'express';
import { body, param, validationResult } from 'express-validator';
import EmpresaDominio from '../models/empresaDominio.js';
import { permitir } from '../auth/permisos.js';
import { exigirRolDeVista } from '../middlewares/exigirRolDeVista.js';
import BaseAuditoria from '../models/baseAuditoria.js';
const router = Router();
router.use((req, res, next) => req.method === 'GET' ? next() : exigirRolDeVista('EmpresasDominios')(req, res, next));
const salida = ({ nit, nombre, dominios }) => ({ nit, nombre, dominios });
const validar = (req, res, next) => {
 if (!validationResult(req).isEmpty()) return res.status(400).json({ mensaje: 'Revise el NIT, nombre y dominios (sin @, espacios ni dominios de correo compartidos).' });
 next();
};
const empresaParametrizada = async (req, res, next) => {
 try {
  const base = await BaseAuditoria.findOne({ nit: req.params.nit || req.body.nit }).lean();
  if (!base) return res.status(400).json({ mensaje: 'Seleccione una empresa del catalogo de contenedores parametrizados.' });
  req.body.nombre = base.nombre || base.baseDatos;
  next();
 } catch (err) { fallo(res, err); }
};
const campos = [
 body('nombre').isString().bail().trim().isLength({ min: 1, max: 160 }),
 body('dominios').isArray({ min: 1, max: 50 }),
 body('dominios.*').isString().bail().trim().toLowerCase().isFQDN().bail()
 .custom(d => !['gmail.com','hotmail.com','outlook.com','yahoo.com','live.com','icloud.com'].includes(d)),
];
const fallo = (res, err) => res.status(err.code === 11000 ? 409 : 500).json({ mensaje: err.code === 11000 ? 'Ya existe una empresa con ese NIT.' : 'No se pudo completar la operacion.' });
router.get('/', async (_req, res) => {
 try {
 const [bases, relaciones] = await Promise.all([BaseAuditoria.find().sort({ nombre: 1 }).lean(), EmpresaDominio.find().lean()]);
 res.json({ empresas: bases.map(base => ({ nit: base.nit, nombre: base.nombre || base.baseDatos, baseDatos: base.baseDatos, dominios: relaciones.find(r => r.nit === base.nit)?.dominios ?? [] })) });
 } catch (err) { fallo(res, err); }
});
router.post('/', permitir('empresas.dominios.administrar'), body('nit').isString().bail().matches(/^\d{1,15}$/), ...campos, validar, empresaParametrizada, async (req, res) => {
 try { res.status(201).json(salida(await EmpresaDominio.create({ nit: req.body.nit, nombre: req.body.nombre, dominios: [...new Set(req.body.dominios)] }))); } catch (err) { fallo(res, err); }
});
router.put('/:nit', permitir('empresas.dominios.administrar'), param('nit').matches(/^\d{1,15}$/), ...campos, validar, empresaParametrizada, async (req, res) => {
 try {
  const empresa = await EmpresaDominio.findOneAndUpdate({ nit: req.params.nit }, { $set: { nombre: req.body.nombre, dominios: [...new Set(req.body.dominios)] } }, { new: true, runValidators: true, upsert: true });
  if (!empresa) return res.status(404).json({ mensaje: 'Empresa no encontrada.' });
  res.json(salida(empresa));
 } catch (err) { fallo(res, err); }
});
router.delete('/:nit', permitir('empresas.dominios.administrar'), param('nit').matches(/^\d{1,15}$/), validar, async (req, res) => {
 try {
  const resultado = await EmpresaDominio.deleteOne({ nit: req.params.nit });
  if (!resultado.deletedCount) return res.status(404).json({ mensaje: 'Empresa no encontrada.' });
  res.sendStatus(204);
 } catch (err) { fallo(res, err); }
});
export default router;
