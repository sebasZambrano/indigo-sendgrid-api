import { guardarConAuditoria } from '../core/cambiosAuditoria.js';
import BaseAuditoria from '../models/baseAuditoria.js';
import { leerEmpresaDeBase } from '../empresas/empresas.js';
import { ofuscarId } from '../auth/ids.js';

export const aDto = (b) => ({
    id: ofuscarId(b._id),
    baseDatos: b.baseDatos,
    nit: b.nit,
    nombre: b.nombre ?? null,
    fechaInicial: b.fechaInicial,
    activo: b.activo,
    ultimaSincronizacion: b.ultimaSincronizacion ?? null,
    ultimoError: b.ultimoError ?? null,
});

export const listarBases = async () =>
    (await BaseAuditoria.find().sort({ baseDatos: 1 }).lean()).map(aDto);

// Conecta a la base y lee su empresa de INEMPRESU; si no se puede, no se guarda la configuracion
const datosConEmpresa = async ({ baseDatos, fechaInicial, activo }) => {
    const nombreBase = baseDatos.trim().toUpperCase();
    let empresa;
    try {
        empresa = await leerEmpresaDeBase(nombreBase);
    } catch (err) {
        const error = new Error(`No se pudo leer dbo.INEMPRESU de ${nombreBase}: ${err.message}`);
        error.status = 400;
        throw error;
    }
    return { baseDatos: nombreBase, fechaInicial, activo, ...empresa };
};

export const crearBase = async (datos) =>
    aDto(await BaseAuditoria.create(await datosConEmpresa(datos)));

export const actualizarBase = async (id, datos) => {
    const base = await guardarConAuditoria(BaseAuditoria, { _id: id }, await datosConEmpresa(datos), {
        returnDocument: 'after',
        runValidators: true,
    });
    return base && aDto(base);
};

// Los rechazos ya guardados de la base no se borran
export const eliminarBase = (id) => BaseAuditoria.findByIdAndDelete(id);
