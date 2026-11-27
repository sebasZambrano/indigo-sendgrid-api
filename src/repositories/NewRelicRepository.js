import { gzipSync } from 'node:zlib';
import { INDIGO_CONFIG } from '../env/env.js';
import INewRelicRepository from '../interfaces/INewRelicRepository.js';

// Event API de New Relic (eventos propios, consultables con NRQL).
// https://docs.newrelic.com/docs/data-apis/ingest-apis/event-api/introduction-event-api/
const URL_EVENTOS = {
    US: (cuenta) => `https://insights-collector.newrelic.com/v1/accounts/${cuenta}/events`,
    EU: (cuenta) => `https://insights-collector.eu01.nr-data.net/v1/accounts/${cuenta}/events`,
};

// Maximo de caracteres de un atributo de texto
const MAX_TEXTO = 4000;

// Atributos validos para New Relic: sin null/undefined y textos recortados
const limpiar = (evento) => Object.fromEntries(
    Object.entries(evento)
        .filter(([, valor]) => valor !== null && valor !== undefined && valor !== '')
        .map(([clave, valor]) => [clave, typeof valor === 'string' ? valor.slice(0, MAX_TEXTO) : valor]),
);

export default class NewRelicRepository extends INewRelicRepository {
    constructor(config = INDIGO_CONFIG.newRelic) {
        super();
        this.config = config;
    }

    // null si esta listo para enviar; si no, el motivo
    problemaConfiguracion() {
        const { apiKey, account, region } = this.config;
        if (!apiKey || !account) {
            return 'Faltan APIKEY_NEW_RELIC y/o ACCOUNT en el .env';
        }
        if (apiKey.startsWith('NRAK-')) {
            return 'APIKEY_NEW_RELIC es una User key (NRAK-); la Event API necesita la License key (INGEST - LICENSE) o una Insert key';
        }
        if (!/^\d+$/.test(account)) {
            return 'ACCOUNT debe ser el Account ID numerico de New Relic';
        }
        if (!URL_EVENTOS[region]) {
            return 'NEW_RELIC_REGION debe ser US o EU';
        }
        return null;
    }

    // Envia un lote de eventos (cada uno con eventType). Lanza error si New Relic no los acepta.
    async enviarEventos(eventos) {
        const problema = this.problemaConfiguracion();
        if (problema) {
            throw new Error(problema);
        }

        const { apiKey, account, region } = this.config;
        // Las Insert keys (NRII-) van en X-Insert-Key; las License keys en Api-Key
        const cabeceraClave = apiKey.startsWith('NRII-') ? 'X-Insert-Key' : 'Api-Key';

        const respuesta = await fetch(URL_EVENTOS[region](account), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Encoding': 'gzip',
                [cabeceraClave]: apiKey,
            },
            body: gzipSync(JSON.stringify(eventos.map(limpiar))),
        });

        if (!respuesta.ok) {
            const detalle = await respuesta.text().catch(() => '');
            throw new Error(`New Relic rechazo los eventos (HTTP ${respuesta.status})${detalle ? `: ${detalle.slice(0, 300)}` : ''}`);
        }
    }
}
