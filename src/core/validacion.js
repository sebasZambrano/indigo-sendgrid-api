import { body, matchedData, validationResult } from 'express-validator';

// Va despues de las cadenas de express-validator: si algo no cumple responde 400 { errores }
export const validar = (req, res, next) => {
    const errores = validationResult(req);
    if (!errores.isEmpty()) {
        return res.status(400).json({ errores: errores.array() });
    }
    next();
};

// Valores ya validados y convertidos de la query (Express 5: req.query es de solo lectura)
export const datosQuery = (req) => matchedData(req, { locations: ['query'] });

// Lista opcional de valores; cada uno debe cumplir la expresion
export const validarLista = (campo, patron, max = 100) => [
    body(campo).optional().isArray({ max }).withMessage(`${campo} debe ser una lista de maximo ${max}`),
    body(`${campo}.*`).isString().trim().matches(patron),
];

export const validarFecha = (campo) => body(campo).matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Use YYYY-MM-DD')
    .custom((valor) => !Number.isNaN(new Date(`${valor}T00:00:00Z`).getTime())).withMessage('Fecha invalida');
