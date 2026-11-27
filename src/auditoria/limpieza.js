import { publicarCambio } from '../core/eventosTiempoReal.js';
import { guardarConAuditoria } from '../core/cambiosAuditoria.js';
import ConfiguracionSitio from '../models/configuracionSitio.js';
import RechazoSendgrid from '../models/rechazoSendgrid.js';
import NewRelicEnviado from '../models/newRelicEnviado.js';
import { problemaConfiguracion } from '../monitoreo/newrelic.js';

// Eliminacion programada de rechazos antiguos de la coleccion auditresponsesend.
// La programacion (activo, dias de retencion, frecuencia y hora) es un parametro en Mongo
// (configuracionsitio.limpieza) que se cambia desde el frontend y aplica de inmediato.
// Frecuencia: cada N horas, o cada N dias a la hora indicada (Colombia).
// - Borra los rechazos con fechaEnvio anterior a hoy - diasRetencion.
// - Si New Relic esta configurado, no borra los que aun estan pendientes de enviar.
// - La memoria de la regla de New Relic (newrelicenviados) no se toca.

const POR_DEFECTO = { activo: false, diasRetencion: 90, unidad: 'dias', cada: 1, hora: 2, ultimaEjecucion: null };
const CLAVE = { clave: 'sitio' };
const HORA_MS = 3600 * 1000;
const DIA_MS = 24 * HORA_MS;
// Limites de la frecuencia segun la unidad
export const LIMITES_FRECUENCIA = { horas: { min: 1, max: 168 }, dias: { min: 1, max: 365 } };
// setTimeout no admite esperas de mas de ~24,8 dias: las largas se reprograman por tramos
const MAX_ESPERA_MS = 2 ** 31 - 1;
const COLOMBIA_UTC = -5; // Colombia no tiene horario de verano

const estado = {
    enCurso: false,
    ultimaEjecucion: null,
    proximaEjecucion: null,
    resultado: null,
};
let temporizador = null;
export const estadoLimpiezaEnMemoria = () => ({
    enCurso: estado.enCurso,
    ultimaEjecucion: estado.ultimaEjecucion,
    proximaEjecucion: estado.proximaEjecucion,
    conError: Boolean(estado.resultado?.error),
});

export const leerProgramacion = async () => {
    const config = await ConfiguracionSitio.findOne(CLAVE, 'limpieza').lean();
    return { ...POR_DEFECTO, ...config?.limpieza };
};

// Primera vez, en o despues de `desde`, que en Colombia sean las <hora>:00
const proximaHora = (hora, desde) => {
    const colombia = new Date(desde.getTime() + COLOMBIA_UTC * HORA_MS);
    const objetivo = new Date(Date.UTC(
        colombia.getUTCFullYear(), colombia.getUTCMonth(), colombia.getUTCDate(), hora - COLOMBIA_UTC,
    ));
    return objetivo >= desde ? objetivo : new Date(objetivo.getTime() + DIA_MS);
};

// Siguiente ejecucion segun la frecuencia y la ultima ejecucion guardada
export const siguienteEjecucion = ({ unidad, cada, hora, ultimaEjecucion }, ahora = new Date()) => {
    const ultima = ultimaEjecucion ? new Date(ultimaEjecucion) : null;

    if (unidad === 'horas') {
        const siguiente = ultima ? new Date(ultima.getTime() + cada * HORA_MS) : new Date(ahora.getTime() + cada * HORA_MS);
        // Si ya se vencio (ej. el backend estuvo apagado), se ejecuta en un minuto
        return siguiente > ahora ? siguiente : new Date(ahora.getTime() + 60 * 1000);
    }

    // Dias: a la hora indicada, cuando hayan pasado <cada> dias desde la ultima (con 1 h de margen
    // para que "cada 1 dia a las 23:00" no se salte un dia si la ejecucion anterior termino a las 23:00:30)
    const desde = ultima && ultima.getTime() + cada * DIA_MS - HORA_MS > ahora.getTime()
        ? new Date(ultima.getTime() + cada * DIA_MS - HORA_MS)
        : ahora;
    return proximaHora(hora, desde);
};

export const describirFrecuencia = ({ unidad, cada, hora }) => (unidad === 'horas'
    ? `cada ${cada} hora(s)`
    : `${cada === 1 ? 'todos los días' : `cada ${cada} días`} a las ${String(hora).padStart(2, '0')}:00`);

const filtroEliminables = (diasRetencion) => ({
    fechaEnvio: { $lt: new Date(Date.now() - diasRetencion * DIA_MS) },
    // Lo pendiente de New Relic se conserva hasta enviarse
    ...(problemaConfiguracion() === null && { enviadoNewRelic: { $ne: null } }),
});

// Cuantos rechazos se borrarian hoy con esa retencion (para la vista previa del frontend)
export const contarEliminables = async (diasRetencion) => ({
    diasRetencion,
    fechaLimite: new Date(Date.now() - diasRetencion * DIA_MS),
    eliminables: await RechazoSendgrid.countDocuments(filtroEliminables(diasRetencion)),
});

const ejecutar = async () => {
    if (estado.enCurso) {
        const error = new Error('Ya hay una limpieza en curso');
        error.status = 409;
        throw error;
    }
    estado.enCurso = true;
    publicarCambio('datos');
    const inicio = new Date();
    try {
        const { diasRetencion } = await leerProgramacion();
        const { deletedCount } = await RechazoSendgrid.deleteMany(filtroEliminables(diasRetencion));
        estado.resultado = { eliminados: deletedCount, diasRetencion };
        console.log(`🧹 Limpieza de auditoría: ${deletedCount} rechazo(s) con más de ${diasRetencion} días eliminado(s)`);
    } catch (err) {
        console.error('❌ Limpieza de auditoría:', err.message);
        estado.resultado = { error: err.message };
    } finally {
        estado.enCurso = false;
        publicarCambio('datos');
        estado.ultimaEjecucion = inicio;
        // Persistida: la frecuencia (ej. cada 7 dias) se respeta aunque se reinicie el backend
        await ConfiguracionSitio.updateOne(CLAVE, { $set: { 'limpieza.ultimaEjecucion': inicio } }, { upsert: true })
            .catch((err) => console.error('❌ Limpieza: no se pudo guardar la ultima ejecucion:', err.message));
    }
    return estado.resultado;
};

// Programa la siguiente ejecucion segun el parametro guardado (o la cancela si esta pausada)
const programar = async () => {
    clearTimeout(temporizador);
    temporizador = null;
    estado.proximaEjecucion = null;

    const programacion = await leerProgramacion();
    if (!programacion.activo) {
        return;
    }
    estado.proximaEjecucion = siguienteEjecucion(programacion);
    esperarHasta(estado.proximaEjecucion);
};

// Espera hasta la fecha; si es mas lejana que lo que admite setTimeout, espera por tramos
const esperarHasta = (fecha) => {
    const espera = fecha.getTime() - Date.now();
    temporizador = setTimeout(async () => {
        if (Date.now() < fecha.getTime()) {
            esperarHasta(fecha);
            return;
        }
        await ejecutar().catch(() => {});
        await programar().catch((err) => console.error('❌ Limpieza: no se pudo programar:', err.message));
    }, Math.max(0, Math.min(espera, MAX_ESPERA_MS)));
};

export const iniciarLimpieza = async () => {
    await programar();
    if (estado.proximaEjecucion) {
        const programacion = await leerProgramacion();
        console.log(`🧹 Limpieza de auditoría programada ${describirFrecuencia(programacion)}: `
            + `retención ${programacion.diasRetencion} días, próxima ${estado.proximaEjecucion.toISOString()}`);
    }
};

// Guarda la programacion y la aplica sin reiniciar el servidor
export const guardarProgramacion = async ({ activo, diasRetencion, unidad, cada, hora }) => {
    await guardarConAuditoria(ConfiguracionSitio,
        CLAVE,
        {
            $set: {
                'limpieza.activo': activo,
                'limpieza.diasRetencion': diasRetencion,
                'limpieza.unidad': unidad,
                'limpieza.cada': cada,
                'limpieza.hora': hora,
            },
        },
        { upsert: true, runValidators: true },
    );
    await programar();
};

// Ejecuta la limpieza ya, con la retencion guardada
export const ejecutarLimpiezaAhora = ejecutar;

export const estadoLimpieza = async () => {
    const { ultimaEjecucion, ...programacion } = await leerProgramacion();
    return {
        programacion,
        ...estado,
        // Despues de reiniciar, la ultima ejecucion sale de Mongo
        ultimaEjecucion: estado.ultimaEjecucion ?? ultimaEjecucion,
        frecuencia: describirFrecuencia(programacion),
        ...(await contarEliminables(programacion.diasRetencion)),
        conservaPendientesNewRelic: problemaConfiguracion() === null,
    };
};

// Duplicados ya guardados (de antes de que la sincronizacion los filtrara): mismo NIT, factura,
// destinatario y estado. Se conserva el primero (el envio mas antiguo) de cada grupo.
const gruposDuplicados = () => RechazoSendgrid.aggregate([
    { $match: { factura: { $ne: null } } },
    { $sort: { fechaEnvio: 1, _id: 1 } },
    {
        $group: {
            _id: { nit: '$nit', factura: '$factura', toEmail: { $toLower: '$toEmail' }, estado: '$estado' },
            ids: { $push: '$_id' },
            total: { $sum: 1 },
        },
    },
    { $match: { total: { $gt: 1 } } },
], { allowDiskUse: true });

export const contarDuplicados = async () => {
    const grupos = await gruposDuplicados();
    return { grupos: grupos.length, duplicados: grupos.reduce((s, g) => s + g.total - 1, 0) };
};

export const eliminarDuplicados = async () => {
    // Antes de borrar, la memoria de la regla de New Relic guarda los destinatarios ya reportados
    const enviados = await RechazoSendgrid.aggregate([
        { $match: { enviadoNewRelic: { $ne: null }, omitidoNewRelic: { $ne: true } } },
        { $group: { _id: { toEmail: { $toLower: '$toEmail' }, estado: '$estado' } } },
    ]);
    if (enviados.length) {
        await NewRelicEnviado.bulkWrite(enviados.map(({ _id }) => ({
            updateOne: { filter: _id, update: { $setOnInsert: _id }, upsert: true },
        })), { ordered: false });
    }

    // Correos guardados antes de normalizar: a minusculas, igual que los nuevos
    await RechazoSendgrid.updateMany({ toEmail: /[A-Z]/ }, [{ $set: { toEmail: { $toLower: '$toEmail' } } }], { updatePipeline: true });

    const grupos = await gruposDuplicados();
    const ids = grupos.flatMap((g) => g.ids.slice(1));
    let eliminados = 0;
    for (let i = 0; i < ids.length; i += 1000) {
        eliminados += (await RechazoSendgrid.deleteMany({ _id: { $in: ids.slice(i, i + 1000) } })).deletedCount;
    }
    console.log(`🧹 Duplicados de auditoría: ${eliminados} eliminado(s) en ${grupos.length} grupo(s)`);
    return { grupos: grupos.length, eliminados };
};
