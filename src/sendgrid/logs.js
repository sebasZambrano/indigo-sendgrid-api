import { INDIGO_CONFIG } from '../env/env.js';

const SENDGRID_LOGS_URL = 'https://api.sendgrid.com/v3/logs';

// Cada consulta tarda ~1 s en SendGrid sin importar el limit; en paralelo se reduce el tiempo total
const CONSULTAS_SIMULTANEAS = 5;
// Reintentos cuando SendGrid responde 429 (demasiadas peticiones)
const MAX_REINTENTOS = 3;
// La razon social del asunto casi nunca cambia; se guarda para no consultarla en cada busqueda
const VIGENCIA_RAZON_SOCIAL_MS = 60 * 60 * 1000;
// SendGrid solo guarda 30 dias y rechaza (400) un limite inferior mas antiguo; 1 h de margen
const HISTORIAL_SENDGRID_MS = (30 * 24 - 1) * 3600 * 1000;
const DIA_MS = 24 * 3600 * 1000;
// Maximo de consultas por lote (dia) al paginar un rango de fechas (MAX_PAGINAS * limit envios por dia)
const MAX_PAGINAS = 20;
// Maximo de envios que devuelve una busqueda (los mas recientes) para no saturar el navegador
const MAX_MENSAJES = 100000;

const esperar = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

// Espera que pide SendGrid en Retry-After (segundos) o X-RateLimit-Reset (epoch en segundos)
const esperaPorLimite = (respuesta, intento) => {
    const retryAfter = Number(respuesta.headers.get('retry-after'));
    if (retryAfter > 0) {
        return retryAfter * 1000;
    }
    const reset = Number(respuesta.headers.get('x-ratelimit-reset'));
    if (reset > 0) {
        return Math.max(reset * 1000 - Date.now(), 250);
    }
    return 1000 * intento;
};

// Consulta los Email Logs de SendGrid (POST /v3/logs)
// query: filtro de SendGrid, ej: `to_email = "a@b.com" AND status IN ('delivered')`
// limit: cantidad maxima de mensajes (la API no soporta paginacion)
export const consultarLogs = async ({ query, limit = 10, signal }) => {
    if (!INDIGO_CONFIG.sendgridApiKey) {
        throw new Error('SENDGRID_API_KEY no esta configurada');
    }

    for (let intento = 1; ; intento++) {
        signal?.throwIfAborted();
        const respuesta = await fetch(SENDGRID_LOGS_URL, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${INDIGO_CONFIG.sendgridApiKey}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ query, limit }),
            signal,
        });

        if (respuesta.status === 429 && intento <= MAX_REINTENTOS) {
            await esperar(Math.min(esperaPorLimite(respuesta, intento), 10000));
            continue;
        }

        const datos = await respuesta.json().catch(() => null);

        if (!respuesta.ok) {
            // Incluye el motivo que da SendGrid, ej. 'lower bound must be within the last 30 days'
            const motivo = datos?.errors?.map((e) => e.message).filter(Boolean).join('; ');
            const error = new Error(`Error consultando logs de SendGrid${motivo ? `: ${motivo}` : ''}`);
            error.status = respuesta.status;
            error.detalle = datos;
            throw error;
        }

        return datos;
    }
};

// Escapa un texto para usarlo dentro de un LIKE '...' de SendGrid
// (% y _ son comodines; \ y ' rompen el literal)
export const escaparLike = (texto) => texto.replace(/[\\%_']/g, (c) => `\\${c}`);

// Formato que acepta SendGrid en TIMESTAMP '...'
const aTimestamp = (fecha) => fecha.toISOString().replace(/\.\d{3}Z$/, 'Z');

const errorFechas = (mensaje) => Object.assign(new Error(mensaje), { status: 400 });

// Dias de Colombia (YYYY-MM-DD, inclusivos) -> { inicio, fin } como TIMESTAMP de SendGrid (null = sin limite).
// Un desde anterior a los 30 dias de SendGrid (o sin desde) se sube al minimo permitido, asi la
// consulta siempre lleva al menos una condicion aunque no se indique ningun otro filtro.
export const rangoFechas = ({ desde, hasta } = {}) => {
    if (desde && hasta && desde > hasta) {
        throw errorFechas('Desde no puede ser posterior a hasta');
    }
    const minimo = Date.now() - HISTORIAL_SENDGRID_MS;
    // Medianoche Colombia (UTC-5) del dia, en milisegundos UTC
    const inicioDia = (dia) => Date.parse(`${dia}T05:00:00Z`);
    const rango = { inicio: aTimestamp(new Date(desde ? Math.max(inicioDia(desde), minimo) : minimo)), fin: null };

    if (hasta) {
        // Fin del dia de Colombia: un segundo antes de la medianoche siguiente
        const fin = inicioDia(hasta) + DIA_MS - 1000;
        if (fin < minimo) {
            throw errorFechas('Hasta debe estar dentro de los ultimos 30 dias (SendGrid no guarda envios mas antiguos)');
        }
        // SendGrid rechaza un limite superior en el futuro; si hasta incluye el momento actual se omite
        if (fin < Date.now()) {
            rango.fin = aTimestamp(new Date(fin));
        }
    }
    return rango;
};

const condicionesFechas = ({ inicio, fin }) => [
    inicio && `sg_message_id_created_at >= TIMESTAMP '${inicio}'`,
    fin && `sg_message_id_created_at <= TIMESTAMP '${fin}'`,
];

const esCorreo = (texto) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(texto);
const literal = (texto) => `'${texto.replace(/[\\']/g, (c) => `\\${c}`)}'`;

// Estados opcionales que SendGrid aplica en la consulta (IN si se permite con status)
export const condicionesExtra = ({ estados = [] } = {}) =>
    (estados.length > 0 ? [`status IN (${estados.map((e) => `'${e}'`).join(', ')})`] : []);

// Destinatarios que se envian a SendGrid: una condicion to_email = '...' por correo, porque SendGrid
// solo permite IN con sg_message_id, categories, status o event. Si alguno es parcial no se envia
// ninguno (LIKE solo con % al final y no hay OR) y el frontend filtra por "contiene".
// -> [null] = sin filtro de destinatario
const condicionesDestinatarios = (destinatarios = []) =>
    (destinatarios.length > 0 && destinatarios.every(esCorreo)
        ? destinatarios.map((d) => `to_email = ${literal(d)}`)
        : [null]);

// Maximo de combinaciones NIT x factura x destinatario (cada una es al menos una consulta a SendGrid)
const MAX_BUSQUEDAS = 200;

// Limita las consultas simultaneas a SendGrid de una busqueda aunque los lotes corran en paralelo
const crearLimite = (simultaneas) => {
    let activas = 0;
    const cola = [];
    const liberar = () => {
        activas--;
        cola.shift()?.();
    };
    return async (tarea) => {
        if (activas >= simultaneas) {
            await new Promise((resolver) => cola.push(resolver));
        }
        activas++;
        try {
            return await tarea();
        } finally {
            liberar();
        }
    };
};

// Envio mas antiguo de una respuesta de SendGrid (vienen del mas reciente al mas antiguo)
const masAntiguo = (messages) => messages.reduce(
    (min, m) => (m.sg_message_id_created_at < min ? m.sg_message_id_created_at : min),
    messages[0].sg_message_id_created_at,
);

// SendGrid no pagina: dentro de un lote se pide de nuevo con el limite superior en el envio mas
// antiguo recibido hasta traer menos de limit. -> { messages, incompleto }
const paginarLote = async ({ condiciones, rango, limit, limite, signal }) => {
    const mensajes = [];
    let fin = rango.fin;

    for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
        const query = [...condiciones, ...condicionesFechas({ inicio: rango.inicio, fin })].filter(Boolean).join(' AND ');
        const { messages = [] } = await limite(() => consultarLogs({ query, limit, signal }));
        mensajes.push(...messages);

        if (messages.length < limit) {
            return { messages: mensajes, incompleto: false };
        }
        const masAntigua = masAntiguo(messages);
        if (masAntigua === fin) {
            // Mas de limit envios en el mismo segundo: no se puede avanzar
            return { messages: mensajes, incompleto: true };
        }
        fin = masAntigua;
    }
    return { messages: mensajes, incompleto: true };
};

// Lotes de un dia de Colombia (medianoche = 05:00 UTC) entre inicio y fin (null = ahora).
// Los limites se tocan en el mismo segundo; los repetidos se deduplican al unir.
const lotesDiarios = ({ inicio, fin }) => {
    const desde = Date.parse(inicio);
    const hasta = fin ? Date.parse(fin) : Date.now();
    const lotes = [];
    let corte = Math.floor((desde - 5 * 3600 * 1000) / DIA_MS) * DIA_MS + 5 * 3600 * 1000 + DIA_MS;
    let actual = desde;
    while (corte < hasta) {
        lotes.push({ inicio: aTimestamp(new Date(actual)), fin: aTimestamp(new Date(corte)) });
        actual = corte;
        corte += DIA_MS;
    }
    lotes.push({ inicio: aTimestamp(new Date(actual)), fin });
    return lotes;
};

// Trae todos los envios del rango. Primero una consulta por el rango completo; si trae limit
// (hay mas), el resto del rango se parte en lotes diarios que se consultan en paralelo.
// condiciones: filtros de SendGrid que se unen con AND. -> { messages, incompleto }
const consultarTodo = async ({ condiciones, rango, limit, limite, signal }) => {
    const query = [...condiciones, ...condicionesFechas(rango)].filter(Boolean).join(' AND ');
    const { messages = [] } = await limite(() => consultarLogs({ query, limit, signal }));
    if (messages.length < limit) {
        return { messages, incompleto: false };
    }

    // Lo recibido cubre desde el envio mas antiguo hasta fin; los lotes cubren el resto
    const lotes = lotesDiarios({ inicio: rango.inicio, fin: masAntiguo(messages) });
    const respuestas = await Promise.all(lotes.map((lote) => paginarLote({ condiciones, rango: lote, limit, limite, signal })));
    return {
        messages: [messages, ...respuestas.map((r) => r.messages)].flat(),
        incompleto: respuestas.some((r) => r.incompleto),
    };
};

// Ejecuta las tareas con un maximo de N a la vez y devuelve sus resultados en orden
const enParalelo = async (tareas, simultaneas = CONSULTAS_SIMULTANEAS) => {
    const resultados = new Array(tareas.length);
    let siguiente = 0;
    const trabajador = async () => {
        while (siguiente < tareas.length) {
            const indice = siguiente++;
            resultados[indice] = await tareas[indice]();
        }
    };
    await Promise.all(Array.from({ length: Math.min(simultaneas, tareas.length) }, trabajador));
    return resultados;
};

// NIT -> { valor, expira }. Guarda la promesa para que consultas simultaneas del mismo NIT
// compartan una sola llamada a SendGrid
const razonesSociales = new Map();

// Razon social exacta como aparece en el asunto de los correos del NIT (null si no hay correos)
const razonSocialDe = (nit) => {
    const guardada = razonesSociales.get(nit);
    if (guardada && guardada.expira > Date.now()) {
        return guardada.valor;
    }

    const valor = consultarLogs({ query: `subject LIKE '${escaparLike(nit)};%'`, limit: 1 })
        .then(({ messages: [muestra] = [] }) => muestra?.subject.split(';')[1] ?? null);
    razonesSociales.set(nit, { valor, expira: Date.now() + VIGENCIA_RAZON_SOCIAL_MS });

    // Si falla o el NIT aun no tiene correos, no se guarda para reintentar en la proxima busqueda
    valor.then((razon) => razon ?? razonesSociales.delete(nit), () => razonesSociales.delete(nit));
    return valor;
};

// Busca envios de facturas electronicas por NIT emisor y, opcionalmente, numero de factura.
// Asunto DIAN: NIT;RazonSocial;NumeroFactura;TipoDocumento;NombreComercial
// SendGrid solo permite LIKE con % al final, por eso se arma el prefijo completo:
// se usa la razon social exacta del NIT y luego se filtra por la factura.
// rango: de rangoFechas; extra: de condicionesExtra. Sin nit busca en todos los envios de la cuenta.
// Trae todos los envios del rango (paginando), no solo los primeros limit.
export const buscarFacturas = async ({
    nit, factura, limit = 100, rango = rangoFechas(), extra = [], limite = crearLimite(CONSULTAS_SIMULTANEAS),
}) => {
    if (!nit) {
        return consultarTodo({ condiciones: extra, rango, limit, limite });
    }
    const prefijoNit = `${escaparLike(nit)};`;

    if (!factura) {
        return consultarTodo({ condiciones: [`subject LIKE '${prefijoNit}%'`, ...extra], rango, limit, limite });
    }

    const razonSocial = await razonSocialDe(nit);
    if (razonSocial === null) {
        return { messages: [], incompleto: false };
    }

    return consultarTodo({
        condiciones: [`subject LIKE '${prefijoNit}${escaparLike(razonSocial)};${escaparLike(factura)};%'`, ...extra],
        rango,
        limit,
        limite,
    });
};

// Varios NIT y, opcionalmente, varias facturas: una consulta por combinacion, porque SendGrid
// no permite LIKE con % en medio ni OR ('binary operator not allowed'). Se hacen de a
// CONSULTAS_SIMULTANEAS a la vez; la razon social de cada NIT se consulta una sola vez.
// Todos los filtros son opcionales: desde/hasta (dias de Colombia YYYY-MM-DD, dentro de los 30 dias
// de SendGrid), destinatarios y estados. Sin nits se busca en toda la cuenta (sin facturas).
export const buscarFacturasVarias = async ({ nits = [], facturas = [], limit = 100, desde, hasta, destinatarios, estados }) => {
    const rango = rangoFechas({ desde, hasta });
    const extra = condicionesExtra({ estados });
    const porEmpresa = nits.length
        ? nits.flatMap((nit) => (facturas.length ? facturas.map((factura) => ({ nit, factura })) : [{ nit }]))
        : [{}];
    const busquedas = condicionesDestinatarios(destinatarios).flatMap((destinatario) =>
        porEmpresa.map((b) => ({ ...b, extra: destinatario ? [destinatario, ...extra] : extra })));
    if (busquedas.length > MAX_BUSQUEDAS) {
        throw Object.assign(new Error(`Demasiadas combinaciones de empresa, factura y destinatario (${busquedas.length}); `
            + `maximo ${MAX_BUSQUEDAS}. Reduzca alguno de los filtros`), { status: 400 });
    }

    // Un solo limite para toda la busqueda: combinaciones y lotes diarios comparten las consultas simultaneas
    const limite = crearLimite(CONSULTAS_SIMULTANEAS);
    const respuestas = await enParalelo(
        busquedas.map((b) => () => buscarFacturas({ ...b, limit, rango, limite })),
        CONSULTAS_SIMULTANEAS,
    );
    return unirRespuestas(respuestas);
};

// Une las respuestas sin repetidos, del mas reciente al mas antiguo, con maximo MAX_MENSAJES
const unirRespuestas = (respuestas) => {
    const mensajes = new Map();
    respuestas.forEach(({ messages = [] }) =>
        messages.forEach((m) => mensajes.set(`${m.sg_message_id}|${m.status}`, m)));

    const todos = [...mensajes.values()]
        .sort((a, b) => b.sg_message_id_created_at.localeCompare(a.sg_message_id_created_at));
    return {
        messages: todos.slice(0, MAX_MENSAJES),
        incompleto: todos.length > MAX_MENSAJES || respuestas.some((r) => r.incompleto),
    };
};

// Todos los envios a un correo con cualquier estado (trazabilidad del destinatario).
// Mismos lotes diarios y paginacion que buscarFacturasVarias.
export const buscarPorDestinatario = async ({ email, limit = 1000, desde, hasta }) => {
    const rango = rangoFechas({ desde, hasta });
    const limite = crearLimite(CONSULTAS_SIMULTANEAS);
    const [condicion] = condicionesDestinatarios([email]);
    if (!condicion) {
        throw Object.assign(new Error('Indique un correo completo'), { status: 400 });
    }
    return unirRespuestas([await consultarTodo({ condiciones: [condicion], rango, limit, limite })]);
};

// Envios dropped (SendGrid no los envio por la lista de supresion). SendGrid los guarda sin asunto,
// por eso no se pueden buscar por empresa ni factura: solo por fechas y destinatarios.
// Mismos lotes diarios y paginacion que buscarFacturasVarias.
export const buscarDropped = async ({ limit = 1000, desde, hasta, destinatarios, signal } = {}) => {
    const rango = rangoFechas({ desde, hasta });
    const limite = crearLimite(CONSULTAS_SIMULTANEAS);
    const busquedas = condicionesDestinatarios(destinatarios)
        .map((destinatario) => [destinatario, "status IN ('dropped')"].filter(Boolean));

    const respuestas = await enParalelo(
        busquedas.map((condiciones) => () => consultarTodo({ condiciones, rango, limit, limite, signal })),
        CONSULTAS_SIMULTANEAS,
    );
    return unirRespuestas(respuestas);
};
