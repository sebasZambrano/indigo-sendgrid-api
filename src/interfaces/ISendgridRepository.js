import { definirInterfaz } from './interfaz.js';

/**
 * ISendgridRepository: Email Logs API de SendGrid (POST /v3/logs). Solo lectura
 *   consultarLogs({ query, limit }) -> { messages }
 */
export default definirInterfaz('ISendgridRepository', [
    'consultarLogs',
]);
