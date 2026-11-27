export function responderError(res, err) {
    if (err.code === 11000) return res.status(409).json({ mensaje: 'Ya existe un registro con ese identificador' });
    if (err.name === 'ValidationError') return res.status(400).json({ mensaje: Object.values(err.errors).map(e => e.message).join(', ') });
    if (err.status) return res.status(err.status).json({ mensaje: err.message });
    console.error('Error de aplicacion:', err.message);
    return res.status(500).json({ mensaje: 'Error interno del servidor' });
}
export const manejar = handler => async (req, res, next) => {
    try { await handler(req, res, next); } catch (err) { responderError(res, err); }
};
