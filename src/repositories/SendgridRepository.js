import { INDIGO_CONFIG } from '../env/env.js';
import ISendgridRepository from '../interfaces/ISendgridRepository.js';

const SENDGRID_LOGS_URL = 'https://api.sendgrid.com/v3/logs';
// Reintentos cuando SendGrid responde 429 (demasiadas peticiones)
const MAX_REINTENTOS = 3;

const esperar = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

// Espera que pide SendGrid en Retry-After (segundos) o X-RateLimit-Reset (epoch en segundos)
const esperaPorLimite = (respuesta, intento) => {
    const retryAfter = Number(respuesta.headers.get('retry-after'));
    if (retryAfter > 0) {
        return retryAfter * 1000;
    }
    const reset = Number(respuesta.headers.get('x-ratelimit-reset'));
    if (reset > 0) {
        return Math.max(reset * 1000 - Date.now(), 250);
    }
    return 1000 * intento;
};

// Email Logs API de SendGrid (POST /v3/logs). Solo lectura.
export default class SendgridRepository extends ISendgridRepository {
    // query: filtro de SendGrid, ej: `to_email = "a@b.com" AND status IN ('delivered')`
    // limit: cantidad maxima de mensajes (la API no soporta paginacion)
    async consultarLogs({ query, limit = 10 }) {
        if (!INDIGO_CONFIG.sendgridApiKey) {
            throw new Error('SENDGRID_API_KEY no esta configurada');
        }

        for (let intento = 1; ; intento++) {
            const respuesta = await fetch(SENDGRID_LOGS_URL, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${INDIGO_CONFIG.sendgridApiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ query, limit }),
            });

            if (respuesta.status === 429 && intento <= MAX_REINTENTOS) {
                await esperar(Math.min(esperaPorLimite(respuesta, intento), 10000));
                continue;
            }

            const datos = await respuesta.json().catch(() => null);

            if (!respuesta.ok) {
                // Incluye el motivo que da SendGrid, ej. 'lower bound must be within the last 30 days'
                const motivo = datos?.errors?.map((e) => e.message).filter(Boolean).join('; ');
                const error = new Error(`Error consultando logs de SendGrid${motivo ? `: ${motivo}` : ''}`);
                error.status = respuesta.status;
                error.detalle = datos;
                throw error;
            }

            return datos;
        }
    }
}
