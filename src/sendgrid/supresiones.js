import { INDIGO_CONFIG } from '../env/env.js';

const SENDGRID_API = 'https://api.sendgrid.com/v3';

// Listas de supresion que se pueden limpiar desde la app, por motivo del dropped.
// No se tocan Unsubscribed ni Spam Reporting Address: el destinatario pidio no recibir correos.
export const LISTAS_SUPRESION = Object.freeze({
    'Bounced Address': 'bounces',
    Invalid: 'invalid_emails',
});

export const LISTAS_ELIMINABLES = Object.freeze(['bounces', 'blocks', 'invalid_emails']);

// Correos por peticion de borrado en lote
const LOTE = 500;

const enLotes = (lista, tamano) =>
    Array.from({ length: Math.ceil(lista.length / tamano) }, (_, i) => lista.slice(i * tamano, (i + 1) * tamano));

// DELETE /v3/suppression/{lista} con { emails } (SendGrid responde 204; los que no estan se ignoran)
const borrarDeLista = async (lista, emails) => {
    const respuesta = await fetch(`${SENDGRID_API}/suppression/${lista}`, {
        method: 'DELETE',
        headers: {
            Authorization: `Bearer ${INDIGO_CONFIG.sendgridApiKey}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ emails }),
    });
    if (!respuesta.ok) {
        const datos = await respuesta.json().catch(() => null);
        const motivo = datos?.errors?.map((e) => e.message).filter(Boolean).join('; ');
        const error = new Error(`SendGrid no quito los correos de ${lista}${motivo ? `: ${motivo}` : ''}`
            + (respuesta.status === 403 ? ' (la API key necesita el permiso Suppressions con escritura)' : ''));
        error.status = respuesta.status === 403 ? 403 : 502;
        error.detalle = datos;
        throw error;
    }
};

// Listas que se revisan para saber si un correo esta suprimido hoy
const LISTAS_CONSULTA = ['bounces', 'invalid_emails', 'blocks', 'spam_reports'];

// GET /v3/suppression/{lista}/{email} -> { lista, presente, fecha, motivo, error }
// SendGrid responde [] (o 404) si no esta. Un 403 (sin permiso de lectura) no tumba las demas listas.
const consultarLista = async (lista, email) => {
    const respuesta = await fetch(`${SENDGRID_API}/suppression/${lista}/${encodeURIComponent(email)}`, {
        headers: { Authorization: `Bearer ${INDIGO_CONFIG.sendgridApiKey}` },
    });
    if (respuesta.status === 404) {
        return { lista, presente: false };
    }
    const datos = await respuesta.json().catch(() => null);
    if (!respuesta.ok) {
        const motivo = datos?.errors?.map((e) => e.message).filter(Boolean).join('; ');
        return {
            lista, presente: null,
            error: respuesta.status === 403
                ? 'La API key no tiene permiso de lectura de Suppressions'
                : `SendGrid respondio ${respuesta.status}${motivo ? `: ${motivo}` : ''}`,
        };
    }
    const [registro] = Array.isArray(datos) ? datos : [];
    return registro
        ? { lista, presente: true, fecha: registro.created ? new Date(registro.created * 1000).toISOString() : null, motivo: registro.reason ?? null }
        : { lista, presente: false };
};

// Estado actual del correo en las listas de supresion de SendGrid (solo lectura)
export const estadoSupresion = async (email) => {
    if (!INDIGO_CONFIG.sendgridApiKey) {
        throw new Error('SENDGRID_API_KEY no esta configurada');
    }
    const listas = await Promise.all(LISTAS_CONSULTA.map((lista) => consultarLista(lista, email)));
    return { suprimido: listas.some((l) => l.presente), listas };
};

// Quita los correos de las listas de supresion de sus motivos (bounces, invalid_emails).
// destinatarios: [{ email, motivos: string[] }]. -> { quitados: [{ email, listas }], omitidos: [{ email, motivo }] }
export const quitarDeSupresion = async (destinatarios) => {
    if (!INDIGO_CONFIG.sendgridApiKey) {
        throw new Error('SENDGRID_API_KEY no esta configurada');
    }

    const porLista = new Map();
    const quitados = [];
    const omitidos = [];
    destinatarios.forEach(({ email, motivos }) => {
        const listas = [...new Set(motivos.map((m) => LISTAS_SUPRESION[m]).filter(Boolean))];
        if (!listas.length) {
            omitidos.push({ email, motivo: `Motivo no permitido: ${motivos.join(', ')}` });
            return;
        }
        listas.forEach((lista) => porLista.set(lista, [...(porLista.get(lista) ?? []), email]));
        quitados.push({ email, listas });
    });

    // Secuencial: pocas peticiones (una por lista y lote de 500)
    for (const [lista, emails] of porLista) {
        for (const lote of enLotes(emails, LOTE)) {
            await borrarDeLista(lista, lote);
        }
    }
    return { quitados, omitidos };
};

// Eliminacion explicita por lista, compartiendo el borrado en lotes con el flujo por motivos.
export const quitarDeListaSupresion = async (lista, emails) => {
    if (!LISTAS_ELIMINABLES.includes(lista)) {
        const error = new Error('Lista invalida. Use bounces, blocks o invalid_emails');
        error.status = 400;
        throw error;
    }
    if (!INDIGO_CONFIG.sendgridApiKey) {
        throw new Error('SENDGRID_API_KEY no esta configurada');
    }
    const unicos = [...new Set(emails)];
    for (const lote of enLotes(unicos, LOTE)) {
        await borrarDeLista(lista, lote);
    }
    return { quitados: unicos.map((email) => ({ email, listas: [lista] })), omitidos: [] };
};
