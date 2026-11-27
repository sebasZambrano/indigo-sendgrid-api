import { definirInterfaz } from './interfaz.js';

/**
 * IRechazoRepository: Rechazos de SendGrid guardados (coleccion auditresponsesend). filtros = { nits, facturas, estados, pendientes, desde, hasta }
 *   consultarPagina(filtros, { pagina, porPagina }) -> rechazos
 *   contar(filtros) -> numero
 *   totalesPorEstado(filtros) -> { estado: total }
 *   recorrer(filtros) -> cursor asincrono
 *   ultimoEnvioDeNit(nit) -> fecha | null
 *   idsDeferredPendientes(nit, { session }) -> [sgMessageId]
 *   estadosNoDeferredDe(sgMessageIds, { session }) -> [{ sgMessageId, estado }]
 *   guardarSinDuplicados(rechazos, claveDuplicado, { session }) -> { insertados, actualizados }
 *   resolverDeferred([[sgMessageId, estado]], { session }) -> numero resueltos
 *   pendientesNewRelic(nit, limite) -> rechazos sin procesar, del mas antiguo
 *   contarPendientesNewRelic(nit) -> numero
 *   estadisticasNewRelic() -> { total, pendientes, omitidos, ultimoEnvio }
 *   paresEnviadosNewRelic(correos, estados) -> [{ toEmail, estado }]
 *   todosParesEnviadosNewRelic() -> [{ toEmail, estado }]
 *   marcarNewRelic(ids, omitido, fecha, { session })
 *   contarAnterioresA(fecha, { soloProcesadosNewRelic }) -> numero
 *   eliminarAnterioresA(fecha, { soloProcesadosNewRelic }, { session }) -> numero eliminados
 *   gruposDuplicados({ session }) -> [{ ids, total }] con mas de un rechazo
 *   correosAMinusculas({ session })
 *   eliminarPorIds(ids, { session }) -> numero eliminados
 */
export default definirInterfaz('IRechazoRepository', [
    'consultarPagina',
    'contar',
    'totalesPorEstado',
    'recorrer',
    'ultimoEnvioDeNit',
    'idsDeferredPendientes',
    'estadosNoDeferredDe',
    'guardarSinDuplicados',
    'resolverDeferred',
    'pendientesNewRelic',
    'contarPendientesNewRelic',
    'estadisticasNewRelic',
    'paresEnviadosNewRelic',
    'todosParesEnviadosNewRelic',
    'marcarNewRelic',
    'contarAnterioresA',
    'eliminarAnterioresA',
    'gruposDuplicados',
    'correosAMinusculas',
    'eliminarPorIds',
]);
