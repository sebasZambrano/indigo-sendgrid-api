import { manejar } from './errorHttp.js';
export const crearEstadoServiciosController = service => manejar(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await service.obtener());
});
