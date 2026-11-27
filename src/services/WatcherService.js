import { conflicto } from '../core/errores.js';
import { transaccion } from '../core/transaccion.js';

const POR_DEFECTO = { activo: true, cadaMinutos: 5 };

// Watcher de rechazos. Cada vuelta:
//   1. Sincroniza SendGrid -> Mongo en todas las bases activas (incluye el envio a New Relic por NIT)
//   2. Valida la coleccion de Mongo: envia a New Relic lo que siga pendiente (ej. de bases ya quitadas
//      o de un envio que fallo), con la regla de un evento por destinatario y estado
// La programacion (activo, cada cuantos minutos) es un parametro en Mongo (configuracionsitio.watcher)
// que se cambia desde el frontend; aplica de inmediato. La siguiente vuelta se programa al terminar
// la anterior, asi nunca se solapan.
export default class WatcherService {
    constructor({ configuracion, sincronizacionService, newRelicService }) {
        this.configuracion = configuracion;
        this.sincronizacionService = sincronizacionService;
        this.newRelicService = newRelicService;
        this.estado = {
            enCurso: false,
            ultimaEjecucion: null,
            duracionMs: null,
            proximaEjecucion: null,
            resultado: null,
        };
        this.temporizador = null;
    }

    async leerProgramacion() {
        return { ...POR_DEFECTO, ...(await this.configuracion.obtenerProgramacion('watcher')) };
    }

    #resumir(resultados, newRelic) {
        const sumar = (obtener) => resultados.reduce((s, r) => s + (obtener(r) ?? 0), 0);
        return {
            bases: resultados.length,
            basesConError: resultados.filter((r) => r.error).map((r) => ({ baseDatos: r.baseDatos, error: r.error })),
            insertados: sumar((r) => r.insertados),
            duplicadosOmitidos: sumar((r) => r.duplicadosOmitidos),
            actualizados: sumar((r) => r.actualizados),
            deferredResueltos: sumar((r) => r.deferredResueltos),
            newRelic: {
                enviados: sumar((r) => r.newRelic?.enviados) + (newRelic?.enviados ?? 0),
                omitidos: sumar((r) => r.newRelic?.omitidos) + (newRelic?.omitidos ?? 0),
                pendientes: newRelic?.pendientes ?? null,
                error: newRelic?.error,
            },
        };
    }

    // Programa la siguiente vuelta segun el parametro guardado (o la cancela si esta pausado)
    async #programar() {
        clearTimeout(this.temporizador);
        this.temporizador = null;
        this.estado.proximaEjecucion = null;

        const { activo, cadaMinutos } = await this.leerProgramacion();
        if (!activo || this.estado.enCurso) return;

        const espera = cadaMinutos * 60 * 1000;
        this.estado.proximaEjecucion = new Date(Date.now() + espera);
        this.temporizador = setTimeout(() => this.#ejecutar(), espera);
    }

    async #ejecutar() {
        clearTimeout(this.temporizador);
        this.estado.enCurso = true;
        this.estado.proximaEjecucion = null;
        const inicio = Date.now();
        try {
            let resultados = [];
            try {
                resultados = await this.sincronizacionService.sincronizar();
            } catch (err) {
                // 409: una sincronizacion manual esta corriendo; esta vuelta solo valida New Relic
                if (err.status !== 409) throw err;
                console.log('⏭️  Watcher: hay una sincronización manual en curso; solo se valida New Relic');
            }

            const newRelic = this.newRelicService.tieneClave() ? await this.newRelicService.enviarPendientes() : null;
            this.estado.resultado = this.#resumir(resultados, newRelic);

            const r = this.estado.resultado;
            console.log(`🔄 Watcher: ${r.bases} base(s), ${r.insertados} rechazo(s) nuevo(s) (${r.duplicadosOmitidos} duplicado(s) omitido(s)), `
                + `New Relic ${r.newRelic.enviados} enviado(s) / ${r.newRelic.omitidos} omitido(s)`
                + `${r.basesConError.length ? ` · ${r.basesConError.length} base(s) con error` : ''}`
                + `${r.newRelic.error ? ` · New Relic: ${r.newRelic.error}` : ''}`);
        } catch (err) {
            console.error('❌ Watcher:', err.message);
            this.estado.resultado = { error: err.message };
        } finally {
            this.estado.enCurso = false;
            this.estado.ultimaEjecucion = new Date(inicio);
            this.estado.duracionMs = Date.now() - inicio;
            await this.#programar()
                .catch((err) => console.error('❌ Watcher: no se pudo programar la siguiente vuelta:', err.message));
        }
    }

    // Al arrancar el servidor: primera vuelta de inmediato si esta activo
    async iniciar() {
        const { activo, cadaMinutos } = await this.leerProgramacion();
        if (!activo) {
            console.log('⏸️  Watcher de rechazos pausado (se activa desde Eventos de rechazos > Programación)');
            return;
        }
        console.log(`👀 Watcher de rechazos cada ${cadaMinutos} min (SendGrid → Mongo → New Relic)`);
        this.#ejecutar();
    }

    // Guarda la programacion (en transaccion) y la aplica sin reiniciar el servidor
    async guardarProgramacion({ activo, cadaMinutos }) {
        await transaccion((session) => this.configuracion.guardarProgramacion('watcher', { activo, cadaMinutos }, { session }));
        console.log(activo ? `👀 Watcher reprogramado: cada ${cadaMinutos} min` : '⏸️  Watcher pausado');
        await this.#programar();
    }

    // Ejecuta una vuelta ya, sin esperar el temporizador
    ejecutarAhora() {
        if (this.estado.enCurso) {
            throw conflicto('El watcher ya está ejecutando una vuelta');
        }
        this.#ejecutar();
    }

    async consultarEstado() {
        return {
            programacion: await this.leerProgramacion(),
            ...this.estado,
            newRelic: await this.newRelicService.estado(),
        };
    }
}
