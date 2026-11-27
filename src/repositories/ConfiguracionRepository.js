import ConfiguracionSitio from '../models/configuracionSitio.js';
import IConfiguracionRepository from '../interfaces/IConfiguracionRepository.js';

// Un solo documento con clave 'sitio'
const CLAVE = { clave: 'sitio' };
const PROGRAMACIONES = ['watcher', 'limpieza'];

export default class ConfiguracionRepository extends IConfiguracionRepository {
    async obtenerSitio() {
        const config = await ConfiguracionSitio.findOne(CLAVE, 'logo.tipo logo.actualizado rutaInicio').lean();
        return {
            logo: config?.logo?.tipo ? { tipo: config.logo.tipo, actualizado: config.logo.actualizado } : null,
            rutaInicio: config?.rutaInicio ?? null,
        };
    }

    async obtenerLogo() {
        const config = await ConfiguracionSitio.findOne(CLAVE, 'logo').lean();
        if (!config?.logo?.datos) return null;
        // Con .lean() el campo llega como Binary de MongoDB (bytes en .buffer), no como Buffer
        const { datos, tipo } = config.logo;
        return { tipo, datos: Buffer.isBuffer(datos) ? datos : Buffer.from(datos.buffer) };
    }

    guardarLogo(logo, { session } = {}) {
        return ConfiguracionSitio.updateOne(CLAVE, { $set: { logo } }, { upsert: true, session });
    }

    quitarLogo({ session } = {}) {
        return ConfiguracionSitio.updateOne(CLAVE, { $unset: { logo: 1 } }, { session });
    }

    guardarRutaInicio(rutaInicio, { session } = {}) {
        return ConfiguracionSitio.updateOne(CLAVE, { $set: { rutaInicio } }, { upsert: true, session });
    }

    async obtenerProgramacion(nombre) {
        if (!PROGRAMACIONES.includes(nombre)) throw new Error(`Programacion desconocida: ${nombre}`);
        const config = await ConfiguracionSitio.findOne(CLAVE, nombre).lean();
        return config?.[nombre] ?? {};
    }

    guardarProgramacion(nombre, valores, { session } = {}) {
        if (!PROGRAMACIONES.includes(nombre)) throw new Error(`Programacion desconocida: ${nombre}`);
        const cambios = Object.fromEntries(Object.entries(valores).map(([campo, valor]) => [`${nombre}.${campo}`, valor]));
        return ConfiguracionSitio.updateOne(CLAVE, { $set: cambios }, { upsert: true, runValidators: true, session });
    }
}
