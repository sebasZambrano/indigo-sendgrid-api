import { noEncontrado, solicitudInvalida } from '../core/errores.js';
import { transaccion } from '../core/transaccion.js';

export const MAX_LOGO_BYTES = 512 * 1024;

// Firmas (primeros bytes) de los formatos aceptados. No se acepta SVG: puede llevar scripts.
export const FIRMAS_LOGO = {
    'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
    'image/webp': (b) => b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP',
};

// Configuracion general del sitio: logo y pagina despues de iniciar sesion
export default class ConfiguracionService {
    constructor({ configuracion, rutas }) {
        this.configuracion = configuracion;
        this.rutas = rutas;
    }

    sitio() {
        return this.configuracion.obtenerSitio();
    }

    async logo() {
        const logo = await this.configuracion.obtenerLogo();
        if (!logo) throw noEncontrado('No hay logo configurado');
        return logo;
    }

    // Verifica que los bytes correspondan al tipo declarado
    async guardarLogo(tipo, datos) {
        if (!FIRMAS_LOGO[tipo] || !Buffer.isBuffer(datos) || datos.length === 0) {
            throw solicitudInvalida('El logo debe ser una imagen PNG, JPG o WebP');
        }
        if (!FIRMAS_LOGO[tipo](datos)) {
            throw solicitudInvalida(`El archivo no es una imagen ${tipo.replace('image/', '').toUpperCase()} valida`);
        }
        const actualizado = new Date();
        await transaccion((session) => this.configuracion.guardarLogo({ datos, tipo, actualizado }, { session }));
        return { tipo, actualizado };
    }

    quitarLogo() {
        return transaccion((session) => this.configuracion.quitarLogo({ session }));
    }

    // Pagina despues de iniciar sesion; debe ser una ruta PRIVADA. null = la primera privada por orden
    async guardarRutaInicio(idRuta) {
        await transaccion(async (session) => {
            if (idRuta) {
                const ruta = await this.rutas.buscarPorId(idRuta, { session });
                if (!ruta) throw noEncontrado('La ruta no existe');
                if (ruta.accessType?.codigo !== 'PRIVADA') {
                    throw solicitudInvalida('La página de inicio debe ser una ruta privada');
                }
            }
            await this.configuracion.guardarRutaInicio(idRuta ?? null, { session });
        });
        return idRuta ?? null;
    }
}
