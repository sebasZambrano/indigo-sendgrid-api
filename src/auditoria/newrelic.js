import RechazoSendgrid from '../models/rechazoSendgrid.js';
import NewRelicEnviado from '../models/newRelicEnviado.js';
import { EVENTOS_POR_LOTE, enviarEventos, problemaConfiguracion } from '../monitoreo/newrelic.js';

// Tipo de evento en New Relic. Ej. NRQL:
//   SELECT count(*) FROM SendgridRechazo FACET estado, codigoSmtp SINCE 7 days ago
export const TIPO_EVENTO = 'SendgridRechazo';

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

// Pendientes de enviar en la coleccion de Mongo (null tambien cubre los guardados antes de la integracion)
const filtroPendientes = (nit) => ({ ...(nit && { nit }), enviadoNewRelic: null });

// Pares destinatario|estado del lote que ya tienen un evento enviado a New Relic.
// La fuente es newrelicenviados (sobrevive a la limpieza); los rechazos marcados como enviados
// cubren lo enviado antes de que existiera esa coleccion.
const yaEnviados = async (lote) => {
    const correos = [...new Set(lote.flatMap((r) => [r.toEmail, r.toEmail.trim().toLowerCase()]))];
    const estados = [...new Set(lote.map((r) => r.estado))];
    const [memoria, enRechazos] = await Promise.all([
        NewRelicEnviado.find({ toEmail: { $in: correos }, estado: { $in: estados } }, 'toEmail estado').lean(),
        RechazoSendgrid.aggregate([
            {
                $match: {
                    toEmail: { $in: correos },
                    estado: { $in: estados },
                    enviadoNewRelic: { $ne: null },
                    omitidoNewRelic: { $ne: true },
                },
            },
            { $group: { _id: { toEmail: '$toEmail', estado: '$estado' } } },
        ]),
    ]);
    return new Set([...memoria.map(clave), ...enRechazos.map(({ _id }) => clave(_id))]);
};

// Guarda en la memoria de la regla los pares que se acaban de enviar
const recordarEnviados = (rechazos) => (rechazos.length
    ? NewRelicEnviado.bulkWrite(rechazos.map((r) => {
        const [toEmail, estado] = clave(r).split('|');
        return { updateOne: { filter: { toEmail, estado }, update: { $setOnInsert: { toEmail, estado } }, upsert: true } };
    }), { ordered: false })
    : null);

const marcar = (ids, omitido, fecha) => (ids.length
    ? RechazoSendgrid.updateMany({ _id: { $in: ids } }, { $set: { enviadoNewRelic: fecha, omitidoNewRelic: omitido } })
    : null);

// Estado de la coleccion auditresponsesend respecto a New Relic
export const estadoNewRelic = async () => {
    const [total, pendientes, omitidos, ultimo] = await Promise.all([
        RechazoSendgrid.estimatedDocumentCount(),
        RechazoSendgrid.countDocuments(filtroPendientes()),
        RechazoSendgrid.countDocuments({ omitidoNewRelic: true }),
        RechazoSendgrid.findOne({ enviadoNewRelic: { $ne: null } }, 'enviadoNewRelic').sort({ enviadoNewRelic: -1 }).lean(),
    ]);
    return {
        configurado: problemaConfiguracion() === null,
        problema: problemaConfiguracion(),
        regla: 'Un evento por destinatario y estado',
        total,
        enviados: total - pendientes - omitidos,
        omitidos,
        pendientes,
        ultimoEnvio: ultimo?.enviadoNewRelic ?? null,
    };
};

const enviarPendientes = async (nit) => {
    const problema = problemaConfiguracion();
    if (problema) {
        return { enviados: 0, omitidos: 0, error: problema };
    }

    let enviados = 0;
    let omitidos = 0;
    try {
        for (;;) {
            // Del mas antiguo al mas reciente: el primer rechazo de cada destinatario y estado es el que se envia
            const lote = await RechazoSendgrid
                .find(filtroPendientes(nit))
                .sort({ fechaEnvio: 1, _id: 1 })
                .limit(EVENTOS_POR_LOTE)
                .lean();
            if (lote.length === 0) {
                break;
            }

            const vistos = await yaEnviados(lote);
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

            // Si New Relic falla no se marca nada del lote: se reintenta completo en el siguiente envio
            if (aEnviar.length) {
                await enviarEventos(aEnviar.map(aEvento));
            }
            const ahora = new Date();
            await Promise.all([
                marcar(aEnviar.map((r) => r._id), false, ahora),
                marcar(aOmitir.map((r) => r._id), true, ahora),
                recordarEnviados(aEnviar),
            ]);
            enviados += aEnviar.length;
            omitidos += aOmitir.length;
        }
        return { enviados, omitidos, pendientes: 0 };
    } catch (err) {
        console.error(`❌ New Relic${nit ? ` (${nit})` : ''}:`, err.message);
        const pendientes = await RechazoSendgrid.countDocuments(filtroPendientes(nit)).catch(() => null);
        return { enviados, omitidos, pendientes, error: err.message };
    }
};

// Los envios van en fila (watcher, sincronizacion manual y endpoint) para que la regla
// "uno por destinatario y estado" no se rompa con dos envios simultaneos
let cola = Promise.resolve();

// Lee de Mongo los rechazos pendientes (del NIT, o de todos), aplica la regla y los envia a New Relic.
// Nunca lanza error: devuelve { enviados, omitidos, pendientes, error? }.
export const enviarRechazosANewRelic = (nit) => {
    const envio = cola.then(() => enviarPendientes(nit));
    cola = envio.catch(() => {});
    return envio;
};
