import { conDuplicado, noEncontrado, solicitudInvalida } from '../core/errores.js';
import { transaccion } from '../core/transaccion.js';

const MENSAJES_DUPLICADO = {
    componente: (valor) => `El componente ${valor} ya está asignado a otra ruta`,
    path: (valor) => `Ya existe una ruta con el path ${valor ?? ''}`.trim(),
};

// Rutas dinamicas del frontend. El orden es consecutivo (1, 2, 3...) y lo maneja el backend:
// una ruta nueva va al final, al eliminar se cierran los huecos y para reordenar se intercambia
// con la vecina. Cada cambio corre en una transaccion para que el orden nunca quede a medias.
export default class RutaService {
    constructor({ rutas, accessTypes }) {
        this.rutas = rutas;
        this.accessTypes = accessTypes;
    }

    listarActivas() {
        return this.rutas.listar({ soloActivas: true });
    }

    listarTodas() {
        return this.rutas.listar();
    }

    async #validarAccessType(id, session) {
        if (!(await this.accessTypes.existe(id, { session }))) {
            throw solicitudInvalida('El tipo de acceso no existe en el catalogo');
        }
    }

    // datos: { path, componente, titulo?, accessType, activo? }; queda al final del orden
    crear(datos) {
        return conDuplicado(transaccion(async (session) => {
            await this.#validarAccessType(datos.accessType, session);
            const orden = (await this.rutas.ultimoOrden({ session })) + 1;
            const ruta = await this.rutas.crear({ ...datos, orden }, { session });
            return this.rutas.buscarPorId(ruta._id, { session });
        }), MENSAJES_DUPLICADO);
    }

    // El orden no cambia
    actualizar(id, datos) {
        return conDuplicado(transaccion(async (session) => {
            await this.#validarAccessType(datos.accessType, session);
            const ruta = await this.rutas.actualizar(id, datos, { session });
            if (!ruta) throw noEncontrado('La ruta no existe');
            return this.rutas.buscarPorId(ruta._id, { session });
        }), MENSAJES_DUPLICADO);
    }

    eliminar(id) {
        return transaccion(async (session) => {
            const ruta = await this.rutas.eliminar(id, { session });
            if (!ruta) throw noEncontrado('La ruta no existe');
            await this.normalizarOrden({ session });
        });
    }

    // Intercambia la ruta con la anterior ('arriba') o la siguiente ('abajo'); devuelve todas las rutas
    async mover(id, direccion) {
        await transaccion(async (session) => {
            const ruta = await this.rutas.buscarPorId(id, { session });
            if (!ruta) throw noEncontrado('La ruta no existe');

            const vecina = await this.rutas.vecina(ruta.orden, direccion, { session });
            if (!vecina) {
                throw solicitudInvalida(`La ruta ya es la ${direccion === 'arriba' ? 'primera' : 'ultima'}`);
            }
            await this.rutas.asignarOrdenes([
                { id: ruta._id, orden: vecina.orden },
                { id: vecina._id, orden: ruta.orden },
            ], { session });
        });
        return this.listarTodas();
    }

    // Renumera 1..n respetando el orden actual; devuelve cuantas rutas cambiaron.
    // Se usa dentro de la transaccion de quien la llama.
    async normalizarOrden({ session }) {
        const ordenes = await this.rutas.ordenes({ session });
        const cambios = ordenes
            .map((r, i) => ({ id: r.id, actual: r.orden, orden: i + 1 }))
            .filter((r) => r.actual !== r.orden);
        await this.rutas.asignarOrdenes(cambios, { session });
        return cambios.length;
    }
}
