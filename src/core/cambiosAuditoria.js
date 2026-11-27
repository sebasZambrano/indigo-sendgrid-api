import { AsyncLocalStorage } from 'node:async_hooks';
import { isDeepStrictEqual } from 'node:util';
import { transaccion } from './transaccion.js';
export const contextoCambios = new AsyncLocalStorage();
const TECNICOS = new Set(['_id', '__v', 'updatedAt', 'createdAt', 'fechaCreacion', 'fechaActualizacion', 'actualizado']);
export function normalizarDatos(valor, campo = '') {
    if (valor == null) return null;
    if (valor instanceof Date) return valor.toISOString();
    if (Buffer.isBuffer(valor)) return valor.toString('base64');
    if (valor._bsontype === 'Binary') return Buffer.from(valor.buffer).toString('base64');
    if (valor._bsontype === 'ObjectId') return String(valor);
    if (Array.isArray(valor)) {
        const lista = valor.map(v => normalizarDatos(v));
        return ['roles', 'acciones'].includes(campo) ? [...new Set(lista)].sort() : lista;
    }
    if (typeof valor === 'object') return Object.fromEntries(Object.entries(valor).filter(([k]) => !TECNICOS.has(k)).sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => [k, normalizarDatos(v,k)]));
    return valor;
}
export function compararGuardado(antes, despues) {
    if (!despues) return 'NO_DETERMINADO';
    if (!antes) return 'CREADO';
    return isDeepStrictEqual(normalizarDatos(antes), normalizarDatos(despues)) ? 'SIN_CAMBIOS' : 'MODIFICADO';
}
// Lee y escribe en la misma transaccion. Solo publica el resultado tras terminarla.
export async function guardarConAuditoria(modelo, filtro, cambios, opciones = {}) {
    const trabajo = async session => {
        const antes = await modelo.findOne(filtro).session(session).lean();
        const documento = await modelo.findOneAndUpdate(filtro, cambios, { ...opciones, session, returnDocument: 'after' });
        const despues = documento?.toObject ? documento.toObject() : documento;
        return { documento, cambio: compararGuardado(antes, despues) };
    };
    const resultado = opciones.session ? await trabajo(opciones.session) : await transaccion(trabajo);
    const contexto = contextoCambios.getStore();
    if (contexto) contexto.resultados.push(resultado.cambio);
    return resultado.documento;
}
export function resumirCambios(resultados, metodo, codigoHttp, interrumpido) {
    if (interrumpido || codigoHttp >= 400) return 'NO_CONFIRMADO';
    if (resultados.includes('MODIFICADO')) return 'MODIFICADO';
    if (resultados.includes('CREADO')) return 'CREADO';
    if (resultados.length && resultados.every(r => r === 'SIN_CAMBIOS')) return 'SIN_CAMBIOS';
    return ['GET', 'HEAD', 'OPTIONS'].includes(metodo) ? 'NO_APLICA' : 'NO_DETERMINADO';
}
