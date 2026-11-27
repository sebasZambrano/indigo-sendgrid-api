// Rango inclusivo de hasta 365 dias; formato estricto, sin normalizar fechas imposibles.
export function validarFechas(desde, hasta) {
    const valida = valor => typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor)
        && valor >= '1753-01-01' && valor <= '9999-12-30'
        && Number.isFinite(Date.parse(valor + 'T00:00:00Z'))
        && new Date(valor + 'T00:00:00Z').toISOString().slice(0, 10) === valor;
    let mensaje;
    if (!valida(desde) || !valida(hasta)) mensaje = 'Desde y hasta son obligatorias y deben ser fechas validas (YYYY-MM-DD)';
    else if (desde > hasta) mensaje = 'Desde no puede ser posterior a hasta';
    else if (Date.parse(hasta) - Date.parse(desde) >= 365 * 86400000) mensaje = 'El rango no puede superar 365 dias incluyendo ambas fechas';
    if (mensaje) { const error = new Error(mensaje); error.status = 400; throw error; }
}
