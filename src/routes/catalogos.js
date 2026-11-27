import { Router } from 'express';
import AccessType from '../models/accessType.js';
import { ofuscarId } from '../auth/ids.js';

const router = Router();

// GET /api/catalogos/accesstype -> catalogo de tipos de acceso
router.get('/accesstype', async (req, res) => {
    try {
        const tipos = await AccessType.find().sort({ codigo: 1 }).lean();
        res.json({
            accessTypes: tipos.map((t) => ({ id: ofuscarId(t._id), codigo: t.codigo, nombre: t.nombre, descripcion: t.descripcion ?? null })),
        });
    } catch (err) {
        console.error('❌', err.message);
        res.status(500).json({ mensaje: err.message });
    }
});

export default router;
