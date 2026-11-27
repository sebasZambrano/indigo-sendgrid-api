import { publicarCambio } from '../core/eventosTiempoReal.js';
import { guardarConAuditoria } from '../core/cambiosAuditoria.js';
import { INDIGO_CONFIG } from '../env/env.js';
import ConfiguracionSitio from '../models/configuracionSitio.js';
import { sincronizarAuditoria } from './sincronizar.js';
import { enviarRechazosANewRelic, estadoNewRelic } from './newrelic.js';

// Watcher de rechazos. Cada vuelta:
//   1. Sincroniza SendGrid -> Mongo en todas las bases activas (incluye el envio a New Relic por NIT)
//   2. Valida la coleccion de Mongo: envia a New Relic lo que siga pendiente (ej. de bases ya quitadas
//      o de un envio que fallo), con la regla de un evento por destinatario y estado
// La programacion (activo, cada cuantos minutos) es un parametro en Mongo (configuracionsitio.watcher)
// que se cambia desde el frontend; aplica de inmediato. La siguiente vuelta se programa al terminar
// la anterior, asi nunca se solapan.

const POR_DEFECTO = { activo: true, cadaMinutos: 5 };
const CLAVE = { clave: 'sitio' };

const estado = {
    enCurso: false,
    ultimaEjecucion: null,
    duracionMs: null,
    proximaEjecucion: null,
    resultado: null,
};
let temporizador = null;
export const estadoWatcherEnMemoria = () => ({
    enCurso: estado.enCurso,
    ultimaEjecucion: estado.ultimaEjecucion,
    proximaEjecucion: estado.proximaEjecucion,
    conError: Boolean(estado.resultado?.error),
});

export const leerProgramacion = async () => {
    const config = await ConfiguracionSitio.findOne(CLAVE, 'watcher').lean();
    return { ...POR_DEFECTO, ...config?.watcher };
};

const resumir = (resultados, newRelic) => ({
    bases: resultados.length,
    basesConError: resultados.filter((r) => r.error).map((r) => ({ baseDatos: r.baseDatos, error: r.error })),
    insertados: resultados.reduce((s, r) => s + (r.insertados ?? 0), 0),
    duplicadosOmitidos: resultados.reduce((s, r) => s + (r.duplicadosOmitidos ?? 0), 0),
    actualizados: resultados.reduce((s, r) => s + (r.actualizados ?? 0), 0),
    deferredResueltos: resultados.reduce((s, r) => s + (r.deferredResueltos ?? 0), 0),
    newRelic: {
        enviados: resultados.reduce((s, r) => s + (r.newRelic?.enviados ?? 0), 0) + (newRelic?.enviados ?? 0),
        omitidos: resultados.reduce((s, r) => s + (r.newRelic?.omitidos ?? 0), 0) + (newRelic?.omitidos ?? 0),
        pendientes: newRelic?.pendientes ?? null,
        error: newRelic?.error,
    },
});

// Programa la siguiente vuelta segun el parametro guardado (o la cancela si esta pausado)
const programar = async () => {
    clearTimeout(temporizador);
    temporizador = null;
    estado.proximaEjecucion = null;

    const { activo, cadaMinutos } = await leerProgramacion();
    if (!activo || estado.enCurso) {
        return;
    }
    const espera = cadaMinutos * 60 * 1000;
    estado.proximaEjecucion = new Date(Date.now() + espera);
    temporizador = setTimeout(ejecutar, espera);
};

const ejecutar = async () => {
    clearTimeout(temporizador);
    estado.enCurso = true;
    publicarCambio('datos');
    estado.proximaEjecucion = null;
    const inicio = Date.now();
    try {
        // Si un usuario esta sincronizando alguna base, el watcher espera esa misma ejecucion
        // (no la repite ni la bloquea) y sigue con las demas en paralelo
        const resultados = await sincronizarAuditoria();

        const newRelic = INDIGO_CONFIG.newRelic.apiKey ? await enviarRechazosANewRelic() : null;
        estado.resultado = resumir(resultados, newRelic);

        const r = estado.resultado;
        console.log(`🔄 Watcher: ${r.bases} base(s), ${r.insertados} rechazo(s) nuevo(s) (${r.duplicadosOmitidos} duplicado(s) omitido(s)), `
            + `New Relic ${r.newRelic.enviados} enviado(s) / ${r.newRelic.omitidos} omitido(s)`
            + `${r.basesConError.length ? ` · ${r.basesConError.length} base(s) con error` : ''}`
            + `${r.newRelic.error ? ` · New Relic: ${r.newRelic.error}` : ''}`);
    } catch (err) {
        console.error('❌ Watcher:', err.message);
        estado.resultado = { error: err.message };
    } finally {
        estado.enCurso = false;
        publicarCambio('datos');
        estado.ultimaEjecucion = new Date(inicio);
        estado.duracionMs = Date.now() - inicio;
        await programar().catch((err) => console.error('❌ Watcher: no se pudo programar la siguiente vuelta:', err.message));
    }
};

// Al arrancar el servidor: primera vuelta de inmediato si esta activo
export const iniciarWatcher = async () => {
    const { activo, cadaMinutos } = await leerProgramacion();
    if (!activo) {
        console.log('⏸️  Watcher de rechazos pausado (se activa desde Eventos de rechazos > Bases)');
        return;
    }
    console.log(`👀 Watcher de rechazos cada ${cadaMinutos} min (SendGrid → Mongo → New Relic)`);
    ejecutar();
};

// Guarda la programacion y la aplica sin reiniciar el servidor
export const guardarProgramacion = async ({ activo, cadaMinutos }) => {
    await guardarConAuditoria(ConfiguracionSitio,
        CLAVE,
        { $set: { 'watcher.activo': activo, 'watcher.cadaMinutos': cadaMinutos } },
        { upsert: true, runValidators: true },
    );
    console.log(activo ? `👀 Watcher reprogramado: cada ${cadaMinutos} min` : '⏸️  Watcher pausado');
    await programar();
};

// Ejecuta una vuelta ya, sin esperar el temporizador
export const ejecutarAhora = () => {
    if (estado.enCurso) {
        const error = new Error('El watcher ya está ejecutando una vuelta');
        error.status = 409;
        throw error;
    }
    ejecutar();
};

// Para GET /api/sendgrid/auditoria/watcher
export const estadoWatcher = async () => ({
    programacion: await leerProgramacion(),
    ...estado,
    newRelic: await estadoNewRelic(),
});
