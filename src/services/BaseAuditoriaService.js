import { conDuplicado, noEncontrado, solicitudInvalida } from '../core/errores.js';
import { transaccion } from '../core/transaccion.js';

const MENSAJES_DUPLICADO = {
    nit: (valor) => `El NIT ${valor} ya esta configurado en otra base`,
    baseDatos: (valor) => `La base ${valor ?? ''} ya esta configurada`,
};

// Bases de Azure SQL a auditar. Al guardar se conecta a la base y lee su empresa de INEMPRESU
// (fuera de la transaccion: es otra base de datos); luego guarda en MongoDB dentro de una transaccion.
export default class BaseAuditoriaService {
    constructor({ bases, empresas }) {
        this.bases = bases;
        this.empresas = empresas;
    }

    listar() {
        return this.bases.listar();
    }

    async #datosConEmpresa({ baseDatos, fechaInicial, activo }) {
        const nombreBase = baseDatos.trim().toUpperCase();
        let empresa;
        try {
            empresa = await this.empresas.leerDeBase(nombreBase);
        } catch (err) {
            throw solicitudInvalida(`No se pudo leer dbo.INEMPRESU de ${nombreBase}: ${err.message}`);
        }
        return { baseDatos: nombreBase, fechaInicial, activo, ...empresa };
    }

    async crear(datos) {
        const completos = await this.#datosConEmpresa(datos);
        return conDuplicado(transaccion((session) => this.bases.crear(completos, { session })), MENSAJES_DUPLICADO);
    }

    async actualizar(id, datos) {
        const completos = await this.#datosConEmpresa(datos);
        return conDuplicado(transaccion(async (session) => {
            const base = await this.bases.actualizar(id, completos, { session });
            if (!base) throw noEncontrado('La base no existe');
            return base;
        }), MENSAJES_DUPLICADO);
    }

    // Los rechazos ya guardados de la base no se borran
    eliminar(id) {
        return transaccion(async (session) => {
            if (!(await this.bases.eliminar(id, { session }))) throw noEncontrado('La base no existe');
        });
    }
}
