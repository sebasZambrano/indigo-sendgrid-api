import { definirInterfaz } from './interfaz.js';

/**
 * INewRelicRepository: Event API de New Relic: eventos propios
 *   problemaConfiguracion() -> null si esta listo, o el motivo
 *   enviarEventos(eventos) -> lanza error si New Relic no los acepta
 */
export default definirInterfaz('INewRelicRepository', [
    'problemaConfiguracion',
    'enviarEventos',
]);
