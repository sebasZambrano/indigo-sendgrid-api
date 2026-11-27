import { getPool, sql } from '../conexion/sql.js';
import BaseAuditoria from '../models/baseAuditoria.js';
import { INDIGO_CONFIG } from '../env/env.js';
import { mapConLimite } from '../core/concurrencia.js';
import { validarFechas } from './fechas.js';
import { buscarPorDestinatario } from '../sendgrid/logs.js';

const PROCEDIMIENTO = 'dbo.spNotificacionesPorCorreo';
// Maximo de notificaciones por base (el SP admite hasta 20000)
const MAX_POR_BASE = 20000;
// Diferencia maxima entre el envio en facturacion y el registro en SendGrid para cruzar por hora
const TOLERANCIA_MS = 5 * 60 * 1000;
// Desfases que se prueban si no hay facturas para calcularlo (UTC, o la base guarda hora Colombia)
const DESFASES_CANDIDATOS_MS = [0, 5 * 3600 * 1000, -5 * 3600 * 1000];
const DIA_MS = 24 * 3600 * 1000;

const numerosError = (error) => [error, error?.originalError?.info, ...(error?.precedingErrors ?? [])]
    .map((dato) => dato?.number);

// Ejecuta sql/spNotificacionesPorCorreo.sql en una base
const ejecutar = async (baseDatos, { email, desde, hasta }) => {
    const pool = await getPool(baseDatos);
    try {
        const { recordset } = await pool.request()
            .input('Email', sql.NVarChar(254), email)
            .input('Desde', sql.Date, desde)
            .input('Hasta', sql.Date, hasta)
            .input('Max', sql.Int, MAX_POR_BASE)
            .execute(PROCEDIMIENTO);
        return recordset;
    } catch (error) {
        // 2812 = el procedimiento no existe en la base
        if (numerosError(error).includes(2812)) {
            throw new Error(`Falta instalar ${PROCEDIMIENTO}: ejecute backend/sql/spNotificacionesPorCorreo.sql en esta base`);
        }
        throw error;
    }
};

// El campo Email puede traer varios correos: solo cuenta si uno es exactamente el buscado
const tieneCorreo = (campo, email) => (campo ?? '').split(/[;,\s]+/).some((c) => c.trim().toLowerCase() === email);

const tiempo = (fecha) => (fecha ? new Date(fecha).getTime() : null);

const mediana = (valores) => {
    const orden = [...valores].sort((a, b) => a - b);
    return orden[Math.floor(orden.length / 2)];
};

// Indice del elemento con tiempo mas cercano a t, sin usar y dentro de la tolerancia (-1 si no hay)
const masCercano = (lista, usados, t) => {
    let bajo = 0;
    let alto = lista.length;
    while (bajo < alto) {
        const medio = (bajo + alto) >> 1;
        if (lista[medio].t < t) bajo = medio + 1; else alto = medio;
    }
    let mejor = -1;
    for (let i = bajo - 1; i >= 0 && t - lista[i].t <= TOLERANCIA_MS; i--) {
        if (!usados.has(i)) { mejor = i; break; }
    }
    for (let i = bajo; i < lista.length && lista[i].t - t <= TOLERANCIA_MS; i++) {
        if (!usados.has(i)) {
            if (mejor === -1 || lista[i].t - t < t - lista[mejor].t) mejor = i;
            break;
        }
    }
    return mejor;
};

// Cruza por hora las notificaciones con los envios sin asunto (dropped) de SendGrid, uno a uno.
// -> Map(indice de notificacion -> mensaje)
const cruzarPorHora = (pendientes, sinAsunto, desfase) => {
    const usados = new Set();
    const cruces = new Map();
    pendientes.forEach(({ indice, t }) => {
        const encontrado = masCercano(sinAsunto, usados, t + desfase);
        if (encontrado !== -1) {
            usados.add(encontrado);
            cruces.set(indice, sinAsunto[encontrado].m);
        }
    });
    return cruces;
};

// Facturas notificadas a un correo y como terminaron en SendGrid.
// 1) Notificaciones del correo en cada base (spNotificacionesPorCorreo).
// 2) Envios de SendGrid al correo en el rango (cualquier estado).
// 3) Cruce: por numero de factura con los envios que traen asunto; los que no (dropped, sin asunto)
//    por hora de envio, con el desfase entre facturacion y SendGrid calculado de los cruces por factura.
export const facturasAfectadas = async ({ email, desde, hasta, nits = [] }) => {
    validarFechas(desde, hasta);
    if (Date.parse(hasta) - Date.parse(desde) >= 31 * DIA_MS) {
        throw Object.assign(new Error('El rango no puede superar 31 dias'), { status: 400 });
    }
    const correo = email.trim().toLowerCase();

    const bases = await BaseAuditoria.find(
        { activo: true, ...(nits.length && { nit: { $in: nits } }) }, 'nit nombre baseDatos',
    ).sort({ nombre: 1 }).lean();

    const [resultados, { messages: enviosSendgrid, incompleto }] = await Promise.all([
        mapConLimite(bases, INDIGO_CONFIG.concurrencia.notificaciones, (base) => ejecutar(base.baseDatos, { email: correo, desde, hasta })),
        buscarPorDestinatario({ email: correo, desde, hasta }),
    ]);

    const errores = [];
    const truncadas = [];
    const notificaciones = [];
    resultados.forEach((resultado, i) => {
        const base = bases[i];
        if (resultado.status === 'rejected') {
            console.error(`❌ Notificaciones por correo ${base.baseDatos}:`, resultado.reason?.message);
            errores.push({ nit: base.nit, baseDatos: base.baseDatos, error: resultado.reason?.message ?? 'Error desconocido' });
            return;
        }
        if (resultado.value.length >= MAX_POR_BASE) truncadas.push(base.nit);
        resultado.value.filter((r) => tieneCorreo(r.Email, correo)).forEach((r) => notificaciones.push({
            nit: base.nit,
            empresa: base.nombre ?? base.baseDatos,
            factura: r.Factura ?? null,
            id: r.Id,
            enviado: r.Status === true || r.Status === 1,
            fechaCreacion: r.CreationDate,
            fechaEnvio: r.ShippingDate,
        }));
    });

    const { facturas, desfase } = cruzarConSendgrid(notificaciones, enviosSendgrid);
    return {
        email: correo,
        facturas,
        desfaseMinutos: Math.round(desfase / 60000),
        errores,
        truncadas,
        incompletoSendgrid: incompleto,
        basesConsultadas: bases.length,
    };
};

// Cruce de notificaciones de facturacion con envios de SendGrid al mismo correo -> { facturas, desfase }
export const cruzarConSendgrid = (notificaciones, enviosSendgrid) => {
    // Envios con asunto, por NIT y factura; los sin asunto (dropped) ordenados por hora
    const porFactura = new Map();
    const sinAsunto = [];
    enviosSendgrid.forEach((m) => {
        const [nit, , factura] = (m.subject ?? '').split(';').map((p) => p.trim());
        if (nit && factura) {
            const clave = `${nit}|${factura.toUpperCase()}`;
            porFactura.set(clave, [...(porFactura.get(clave) ?? []), m]);
        } else {
            sinAsunto.push({ t: tiempo(m.sg_message_id_created_at), m });
        }
    });
    sinAsunto.sort((a, b) => a.t - b.t);

    // 1) Por numero de factura: el envio mas cercano a la hora de envio de la notificacion
    const cruces = new Map();
    const diferencias = [];
    notificaciones.forEach((n, indice) => {
        const candidatos = n.factura ? porFactura.get(`${n.nit}|${String(n.factura).toUpperCase()}`) : null;
        if (!candidatos?.length) return;
        const t = tiempo(n.fechaEnvio ?? n.fechaCreacion);
        const elegido = candidatos.reduce((mejor, m) =>
            (Math.abs(tiempo(m.sg_message_id_created_at) - t) < Math.abs(tiempo(mejor.sg_message_id_created_at) - t) ? m : mejor));
        cruces.set(indice, { m: elegido, por: 'factura' });
        if (n.fechaEnvio) diferencias.push(tiempo(elegido.sg_message_id_created_at) - t);
    });

    // 2) Por hora con los dropped (sin asunto). Solo notificaciones marcadas como enviadas.
    const pendientes = notificaciones
        .map((n, indice) => ({ indice, t: tiempo(n.fechaEnvio), n }))
        .filter(({ indice, t, n }) => n.enviado && t !== null && !cruces.has(indice))
        .sort((a, b) => a.t - b.t);

    let desfase = diferencias.length >= 3 ? mediana(diferencias) : null;
    let porHora;
    if (desfase === null) {
        // Sin cruces por factura (ej. todo el rango fue dropped): el desfase que mas cruces logre
        const intentos = DESFASES_CANDIDATOS_MS.map((d) => ({ d, cruces: cruzarPorHora(pendientes, sinAsunto, d) }));
        ({ d: desfase, cruces: porHora } = intentos.reduce((mejor, x) => (x.cruces.size > mejor.cruces.size ? x : mejor)));
    } else {
        porHora = cruzarPorHora(pendientes, sinAsunto, desfase);
    }
    porHora.forEach((m, indice) => cruces.set(indice, { m, por: 'hora' }));

    const facturas = notificaciones.map((n, indice) => {
        const cruce = cruces.get(indice);
        return {
            ...n,
            estadoSendgrid: cruce?.m.status ?? null,
            motivo: cruce?.m.reason ?? null,
            fechaSendgrid: cruce?.m.sg_message_id_created_at ?? null,
            sgMessageId: cruce?.m.sg_message_id ?? null,
            cruce: cruce?.por ?? null,
        };
    }).sort((a, b) => tiempo(b.fechaEnvio ?? b.fechaCreacion) - tiempo(a.fechaEnvio ?? a.fechaCreacion));

    return { facturas, desfase };
};
