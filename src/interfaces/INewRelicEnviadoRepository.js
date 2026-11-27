import { definirInterfaz } from './interfaz.js';

/**
 * INewRelicEnviadoRepository: Memoria de la regla de New Relic: destinatario + estado ya reportado (coleccion newrelicenviados)
 *   buscarPares(correos, estados) -> [{ toEmail, estado }]
 *   recordar([{ toEmail, estado }], { session })
 */
export default definirInterfaz('INewRelicEnviadoRepository', [
    'buscarPares',
    'recordar',
]);
