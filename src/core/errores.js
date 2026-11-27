// Errores de la aplicacion: los servicios lanzan ErrorApp con el codigo HTTP y el manejador
// central (al final de index.js) responde { mensaje, detalle? }. Express 5 envia aqui los
// errores de los controladores async sin necesidad de try/catch.

export class ErrorApp extends Error {
    constructor(status, mensaje, detalle) {
        super(mensaje);
        this.status = status;
        if (detalle !== undefined) {
            this.detalle = detalle;
        }
    }
}

export const solicitudInvalida = (mensaje) => new ErrorApp(400, mensaje);
export const noEncontrado = (mensaje) => new ErrorApp(404, mensaje);
export const conflicto = (mensaje) => new ErrorApp(409, mensaje);

// Traduce un indice unico violado (E11000) a un 409 con un mensaje claro.
// mensajes: { campo: (valor) => 'texto' }; si ningun campo coincide se usa porDefecto.
export const conDuplicado = async (promesa, mensajes, porDefecto = 'El registro ya existe') => {
    try {
        return await promesa;
    } catch (err) {
        if (err.code !== 11000) throw err;
        const campo = Object.keys(err.keyPattern ?? {}).find((c) => mensajes[c]);
        throw conflicto(campo ? mensajes[campo](err.keyValue?.[campo]) : porDefecto);
    }
};

// Middleware de errores de Express (4 argumentos)
// eslint-disable-next-line no-unused-vars
export const manejadorErrores = (err, req, res, next) => {
    if (err.type === 'entity.too.large') {
        return res.status(413).json({ mensaje: `El contenido no puede pesar más de ${Math.round(err.limit / 1024)} KB` });
    }
    if (err.name === 'ValidationError') {
        return res.status(400).json({ mensaje: Object.values(err.errors).map((e) => e.message).join(', ') });
    }
    if (err.code === 11000) {
        return res.status(409).json({ mensaje: 'El registro ya existe' });
    }

    const status = err.status ?? 500;
    if (status >= 500) {
        console.error('❌', err.message, err.detalle ?? '');
    }
    res.status(status).json({ mensaje: err.message, ...(err.detalle !== undefined && { detalle: err.detalle }) });
};
