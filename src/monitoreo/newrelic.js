import { promisify } from 'node:util';
import { gzip as gzipCallback } from 'node:zlib';
import { INDIGO_CONFIG } from '../env/env.js';

const gzip = promisify(gzipCallback);

// Cliente minimo de la Event API de New Relic (eventos propios, consultables con NRQL).
// https://docs.newrelic.com/docs/data-apis/ingest-apis/event-api/introduction-event-api/
const URL_EVENTOS = {
    US: (cuenta) => `https://insights-collector.newrelic.com/v1/accounts/${cuenta}/events`,
    EU: (cuenta) => `https://insights-collector.eu01.nr-data.net/v1/accounts/${cuenta}/events`,
};

// Eventos por envio: la Event API acepta hasta 1 MB comprimido por peticion
export const EVENTOS_POR_LOTE = 500;
// Maximo de caracteres de un atributo de texto
const MAX_TEXTO = 4000;

const { newRelic } = INDIGO_CONFIG;
let ultimaComprobacion = null;
export const reiniciarEstadoNewRelic = () => { ultimaComprobacion = null; };

export const estadoServicioNewRelic = () => {
    if (!newRelic.enabled) return { estado: 'inactivo', detalle: 'Integracion desactivada mediante NEW_RELIC_ENABLED' };
    const problema = problemaConfiguracion();
    if (problema) return { estado: 'sin_configurar', detalle: problema };
    return ultimaComprobacion ?? {
        estado: 'configurado',
        detalle: `Configuracion validada para la region ${newRelic.region}. Pendiente del primer envio de eventos`,
    };
};

// null si esta listo para enviar; si no, el motivo
export const problemaConfiguracion = () => {
    if (!newRelic.enabled) return 'Integracion desactivada mediante NEW_RELIC_ENABLED';
    if (!newRelic.apiKey || !newRelic.account) {
        return 'Faltan APIKEY_NEW_RELIC y/o ACCOUNT en el .env';
    }
    if (newRelic.apiKey.startsWith('NRAK-')) {
        return 'APIKEY_NEW_RELIC es una User key (NRAK-); la Event API necesita la License key (INGEST - LICENSE) o una Insert key';
    }
    if (!/^\d+$/.test(newRelic.account)) {
        return 'ACCOUNT debe ser el Account ID numerico de New Relic';
    }
    if (!URL_EVENTOS[newRelic.region]) {
        return 'NEW_RELIC_REGION debe ser US o EU';
    }
    return null;
};

// Atributos validos para New Relic: sin null/undefined y textos recortados
const limpiar = (evento) => Object.fromEntries(
    Object.entries(evento)
        .filter(([, valor]) => valor !== null && valor !== undefined && valor !== '')
        .map(([clave, valor]) => [clave, typeof valor === 'string' ? valor.slice(0, MAX_TEXTO) : valor]),
);

// Envia un lote de eventos (cada uno con eventType). Lanza error si New Relic no los acepta.
export const enviarEventos = async (eventos) => {
    const problema = problemaConfiguracion();
    if (problema) {
        throw new Error(problema);
    }

    // Las Insert keys (NRII-) van en X-Insert-Key; las License keys en Api-Key
    const cabeceraClave = newRelic.apiKey.startsWith('NRII-') ? 'X-Insert-Key' : 'Api-Key';

    let respuesta;
    const inicio = Date.now();
    try {
        respuesta = await fetch(URL_EVENTOS[newRelic.region](newRelic.account), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Encoding': 'gzip',
                [cabeceraClave]: newRelic.apiKey,
            },
            // Comprimido en el pool de hilos de Node: no detiene las demas peticiones mientras comprime
            body: await gzip(JSON.stringify(eventos.map(limpiar))),
        });

    } catch (error) {
        ultimaComprobacion = { estado: 'sin_conexion', detalle: 'Fallo la conexion del ultimo envio a New Relic', comprobadoEn: new Date().toISOString(), latenciaMs: Date.now() - inicio };
        throw error;
    }
    ultimaComprobacion = {
        estado: respuesta.ok ? 'disponible' : 'error',
        detalle: respuesta.ok ? 'New Relic acepto el ultimo envio de eventos' : 'New Relic rechazo el ultimo envio de eventos',
        comprobadoEn: new Date().toISOString(), codigoHttp: respuesta.status, latenciaMs: Date.now() - inicio,
    };
    if (!respuesta.ok) {
        const detalle = await respuesta.text().catch(() => '');
        throw new Error(`New Relic rechazo los eventos (HTTP ${respuesta.status})${detalle ? `: ${detalle.slice(0, 300)}` : ''}`);
    }
};
