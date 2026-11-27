import { manejar } from './errorHttp.js';
export const crearTemaController = service => ({
    obtener: manejar(async (req,res) => { res.set('Cache-Control', 'no-store'); res.json({ tema: await service.obtener() }); }),
    guardar: manejar(async (req,res) => res.json({ tema: await service.guardar(req.body?.tema) })),
});
