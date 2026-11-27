import { transaccion } from '../core/transaccion.js';

// Tipo de evento en New Relic. Ej. NRQL:
//   SELECT count(*) FROM SendgridRechazo FACET estado, codigoSmtp SINCE 7 days ago
export const TIPO_EVENTO = 'SendgridRechazo';
// Eventos por envio: la Event API acepta hasta 1 MB comprimido por peticion
const EVENTOS_POR_LOTE = 500;

// Rechazo guardado en Mongo -> evento de New Relic
const aEvento = (r) => ({
    eventType: TIPO_EVENTO,
    nit: r.nit,
    razonSocial: r.razonSocial,
    factura: r.factura,
    tipoDocumento: r.tipoDocumento,
    destinatario: r.toEmail,
    remitente: r.fromEmail,
    estado: r.estado,
    tipoFalla: r.tipoFalla,
    esFinal: r.esFinal,
    codigoSmtp: r.codigoSmtp,
    respuesta: r.reason,
    // Fecha del envio en SendGrid (epoch ms y texto UTC); el timestamp del evento es la hora de llegada
    fechaEnvio: r.fechaEnvio.getTime(),
    fechaEnvioUtc: r.fechaEnvio.toISOString(),
    estadoResolucion: r.estadoResolucion,
    baseDatos: r.baseDatos,
    sgMessageId: r.sgMessageId,
});

// Regla: un solo evento por destinatario y estado. El primer 'blocked' de un correo se envia;
// los siguientes 'blocked' de ese correo se marcan como omitidos (siguen en Mongo, no van a New Relic).
const clave = (r) => `${r.toEmail.trim().toLowerCase()}|${r.estado}`;

// Envia a New Relic los rechazos pendientes de MongoDB. Por lote: lecturas y envio HTTP fuera de la
// transaccion; las marcas (enviado/omitido) y la memoria de la regla dentro de una transaccion.
// Si New Relic falla no se marca nada del lote y se reintenta en el siguiente envio.
export default class NewRelicService {
    constructor({ rechazos, enviados, newRelic, config }) {
        this.rechazos = rechazos;
        this.enviados = enviados;
        this.newRelic = newRelic;
        this.config = config;
        // Los envios van en fila (watcher, sincronizacion manual y endpoint) para que la regla
        // "uno por destinatario y estado" no se rompa con dos envios simultaneos
        this.cola = Promise.resolve();
    }

    configurado() {
        return this.newRelic.problemaConfiguracion() === null;
    }

    // Hay APIKEY_NEW_RELIC (aunque falte algo): se intenta y el resultado muestra el problema
    tieneClave() {
        return Boolean(this.config.apiKey);
    }

    // Pares destinatario|estado del lote que ya tienen un evento enviado. La fuente es newrelicenviados
    // (sobrevive a la limpieza); los rechazos marcados como enviados cubren lo anterior a esa coleccion.
    async #yaEnviados(lote) {
        const correos = [...new Set(lote.flatMap((r) => [r.toEmail, r.toEmail.trim().toLowerCase()]))];
        const estados = [...new Set(lote.map((r) => r.estado))];
        const [memoria, enRechazos] = await Promise.all([
            this.enviados.buscarPares(correos, estados),
            this.rechazos.paresEnviadosNewRelic(correos, estados),
        ]);
        return new Set([...memoria, ...enRechazos].map(clave));
    }

    async #enviar(nit) {
        const problema = this.newRelic.problemaConfiguracion();
        if (problema) {
            return { enviados: 0, omitidos: 0, error: problema };
        }

        let enviados = 0;
        let omitidos = 0;
        try {
            for (;;) {
                // Del mas antiguo al mas reciente: el primer rechazo de cada destinatario y estado es el que se envia
                const lote = await this.rechazos.pendientesNewRelic(nit, EVENTOS_POR_LOTE);
                if (lote.length === 0) break;

                const vistos = await this.#yaEnviados(lote);
                const aEnviar = [];
                const aOmitir = [];
                lote.forEach((r) => {
                    if (vistos.has(clave(r))) {
                        aOmitir.push(r);
                    } else {
                        vistos.add(clave(r));
                        aEnviar.push(r);
                    }
                });

                if (aEnviar.length) {
                    await this.newRelic.enviarEventos(aEnviar.map(aEvento));
                }

                const ahora = new Date();
                await transaccion(async (session) => {
                    await this.rechazos.marcarNewRelic(aEnviar.map((r) => r._id), false, ahora, { session });
                    await this.rechazos.marcarNewRelic(aOmitir.map((r) => r._id), true, ahora, { session });
                    await this.enviados.recordar(aEnviar.map((r) => {
                        const [toEmail, estado] = clave(r).split('|');
                        return { toEmail, estado };
                    }), { session });
                });
                enviados += aEnviar.length;
                omitidos += aOmitir.length;
            }
            return { enviados, omitidos, pendientes: 0 };
        } catch (err) {
            console.error(`❌ New Relic${nit ? ` (${nit})` : ''}:`, err.message);
            const pendientes = await this.rechazos.contarPendientesNewRelic(nit).catch(() => null);
            return { enviados, omitidos, pendientes, error: err.message };
        }
    }

    // Lee de Mongo los rechazos pendientes (del NIT, o de todos), aplica la regla y los envia.
    // Nunca lanza error: devuelve { enviados, omitidos, pendientes, error? }.
    enviarPendientes(nit) {
        const envio = this.cola.then(() => this.#enviar(nit));
        this.cola = envio.catch(() => {});
        return envio;
    }

    async estado() {
        const { total, pendientes, omitidos, ultimoEnvio } = await this.rechazos.estadisticasNewRelic();
        const problema = this.newRelic.problemaConfiguracion();
        return {
            configurado: problema === null,
            problema,
            regla: 'Un evento por destinatario y estado',
            total,
            enviados: total - pendientes - omitidos,
            omitidos,
            pendientes,
            ultimoEnvio,
        };
    }
}
