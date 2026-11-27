import { definirInterfaz } from './interfaz.js';

/**
 * IConfiguracionRepository: Configuracion general del sitio (coleccion configuracionsitio, documento unico)
 *   obtenerSitio() -> { logo: { tipo, actualizado } | null, rutaInicio }
 *   obtenerLogo() -> { datos: Buffer, tipo } | null
 *   guardarLogo({ datos, tipo, actualizado }, { session })
 *   quitarLogo({ session })
 *   guardarRutaInicio(id | null, { session })
 *   obtenerProgramacion(nombre: watcher | limpieza) -> valores guardados (sin defaults)
 *   guardarProgramacion(nombre, valores, { session })
 */
export default definirInterfaz('IConfiguracionRepository', [
    'obtenerSitio',
    'obtenerLogo',
    'guardarLogo',
    'quitarLogo',
    'guardarRutaInicio',
    'obtenerProgramacion',
    'guardarProgramacion',
]);
