import { conflicto } from '../core/errores.js';
import { transaccion } from '../core/transaccion.js';

const POR_DEFECTO = { activo: false, diasRetencion: 90, hora: 2 };
const DIA_MS = 24 * 3600 * 1000;
const COLOMBIA_UTC = -5; // Colombia no tiene horario de verano

// Siguiente vez que en Colombia sean las <hora>:00
export const siguienteEjecucion = (hora, ahora = new Date()) => {
    const colombia = new Date(ahora.getTime() + COLOMBIA_UTC * 3600 * 1000);
    const objetivo = new Date(Date.UTC(
        colombia.getUTCFullYear(), colombia.getUTCMonth(), colombia.getUTCDate(), hora - COLOMBIA_UTC,
    ));
    return objetivo > ahora ? objetivo : new Date(objetivo.getTime() + DIA_MS);
};

// Eliminacion programada de rechazos antiguos de la coleccion auditresponsesend.
// La programacion (activo, dias de retencion, hora) es un parametro en Mongo (configuracionsitio.limpieza)
// que se cambia desde el frontend y aplica de inmediato. Se ejecuta una vez al dia a la hora indicada.
// - Borra los rechazos con fechaEnvio anterior a hoy - diasRetencion, dentro de una transaccion.
// - Si New Relic esta configurado, no borra los que aun estan pendientes de enviar.
// - La memoria de la regla de New Relic (newrelicenviados) no se toca.
export default class LimpiezaService {
    constructor({ configuracion, rechazos, newRelicService }) {
        this.configuracion = configuracion;
        this.rechazos = rechazos;
        this.newRelicService = newRelicService;
        this.estado = {
            enCurso: false,
            ultimaEjecucion: null,
            proximaEjecucion: null,
            resultado: null,
        };
        this.temporizador = null;
    }

    async leerProgramacion() {
        return { ...POR_DEFECTO, ...(await this.configuracion.obtenerProgramacion('limpieza')) };
    }

    #opciones() {
        // Lo pendiente de New Relic se conserva hasta enviarse
        return { soloProcesadosNewRelic: this.newRelicService.configurado() };
    }

    // Cuantos rechazos se borrarian hoy con esa retencion (vista previa del frontend)
    async contarEliminables(diasRetencion) {
        const fechaLimite = new Date(Date.now() - diasRetencion * DIA_MS);
        return {
            diasRetencion,
            fechaLimite,
            eliminables: await this.rechazos.contarAnterioresA(fechaLimite, this.#opciones()),
        };
    }

    async #ejecutar() {
        if (this.estado.enCurso) {
            throw conflicto('Ya hay una limpieza en curso');
        }
        this.estado.enCurso = true;
        const inicio = new Date();
        try {
            const { diasRetencion } = await this.leerProgramacion();
            const fechaLimite = new Date(Date.now() - diasRetencion * DIA_MS);
            const eliminados = await transaccion((session) =>
                this.rechazos.eliminarAnterioresA(fechaLimite, this.#opciones(), { session }));
            this.estado.resultado = { eliminados, diasRetencion };
            console.log(`🧹 Limpieza de auditoría: ${eliminados} rechazo(s) con más de ${diasRetencion} días eliminado(s)`);
        } catch (err) {
            console.error('❌ Limpieza de auditoría:', err.message);
            this.estado.resultado = { error: err.message };
        } finally {
            this.estado.enCurso = false;
            this.estado.ultimaEjecucion = inicio;
        }
        return this.estado.resultado;
    }

    // Programa la siguiente ejecucion segun el parametro guardado (o la cancela si esta pausada)
    async #programar() {
        clearTimeout(this.temporizador);
        this.temporizador = null;
        this.estado.proximaEjecucion = null;

        const { activo, hora } = await this.leerProgramacion();
        if (!activo) return;

        this.estado.proximaEjecucion = siguienteEjecucion(hora);
        this.temporizador = setTimeout(async () => {
            await this.#ejecutar().catch(() => {});
            await this.#programar().catch((err) => console.error('❌ Limpieza: no se pudo programar:', err.message));
        }, this.estado.proximaEjecucion.getTime() - Date.now());
    }

    async iniciar() {
        await this.#programar();
        if (this.estado.proximaEjecucion) {
            const { diasRetencion } = await this.leerProgramacion();
            console.log(`🧹 Limpieza de auditoría programada: retención ${diasRetencion} días, próxima ${this.estado.proximaEjecucion.toISOString()}`);
        }
    }

    // Guarda la programacion (en transaccion) y la aplica sin reiniciar el servidor
    async guardarProgramacion({ activo, diasRetencion, hora }) {
        await transaccion((session) =>
            this.configuracion.guardarProgramacion('limpieza', { activo, diasRetencion, hora }, { session }));
        await this.#programar();
    }

    // Ejecuta la limpieza ya, con la retencion guardada
    ejecutarAhora() {
        return this.#ejecutar();
    }

    async consultarEstado() {
        const programacion = await this.leerProgramacion();
        return {
            programacion,
            ...this.estado,
            ...(await this.contarEliminables(programacion.diasRetencion)),
            conservaPendientesNewRelic: this.newRelicService.configurado(),
        };
    }
}
