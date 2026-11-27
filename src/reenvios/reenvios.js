import { getPool, sql } from '../conexion/sql.js';
import BaseAuditoria from '../models/baseAuditoria.js';
import ReenvioNotificacion from '../models/reenvioNotificacion.js';
import { INDIGO_CONFIG } from '../env/env.js';
import { mapConLimite } from '../core/concurrencia.js';
import { aTimestamp } from '../core/sendgridConsulta.js';
import { buscarFacturas, consultarLogs } from '../sendgrid/logs.js';
import { estadoSupresion } from '../sendgrid/supresiones.js';

// Procedimientos de sql/spReenvioNotificaciones.sql (se instalan en cada base)
const MARCAR = 'dbo.spMarcarReenvioNotificaciones';
const ESTADO = 'dbo.spEstadoNotificaciones';
const LOTE = 500;
// Margen hacia atras al buscar el reenvio en SendGrid (relojes de facturacion y SendGrid)
const MARGEN_MS = 10 * 60 * 1000;
const ENTREGADO = ['delivered'];
const NO_ENTREGADO = ['dropped', 'bounced', 'blocked'];

const enLotes = (lista, tamano) =>
    Array.from({ length: Math.ceil(lista.length / tamano) }, (_, i) => lista.slice(i * tamano, (i + 1) * tamano));

const numerosError = (error) => [error, error?.originalError?.info, ...(error?.precedingErrors ?? [])]
    .map((dato) => dato?.number);

const ejecutarSp = async (baseDatos, procedimiento, ids) => {
    const pool = await getPool(baseDatos);
    try {
        const { recordset } = await pool.request()
            .input('Ids', sql.NVarChar(sql.MAX), JSON.stringify(ids))
            .execute(procedimiento);
        return recordset;
    } catch (error) {
        if (numerosError(error).includes(2812)) {
            throw new Error(`Falta instalar ${procedimiento} en ${baseDatos}: ejecute backend/sql/spReenvioNotificaciones.sql`);
        }
        throw error;
    }
};

const errorSolicitud = (mensaje, status = 400) => Object.assign(new Error(mensaje), { status });

// Marca para reenvio (Status = 0) las notificaciones elegidas y deja su seguimiento en Mongo.
// facturas: [{ nit, id, factura }] notificadas a email. Se niega si el correo sigue suprimido en
// SendGrid: el reenvio saldria dropped otra vez.
export const marcarReenvio = async ({ email, facturas, usuario }) => {
    const correo = email.trim().toLowerCase();
    const supresion = await estadoSupresion(correo);
    if (supresion.suprimido) {
        const listas = supresion.listas.filter((l) => l.presente).map((l) => l.lista).join(', ');
        throw errorSolicitud(`El correo sigue en la lista de supresión de SendGrid (${listas}); quítelo primero o el reenvío saldrá dropped`, 409);
    }

    const nits = [...new Set(facturas.map((f) => f.nit))];
    const bases = await BaseAuditoria.find({ nit: { $in: nits } }, 'nit nombre baseDatos').lean();
    const faltantes = nits.filter((nit) => !bases.some((b) => b.nit === nit));
    if (faltantes.length) {
        throw errorSolicitud(`NIT no configurados en las bases: ${faltantes.join(', ')}`, 404);
    }

    const resultados = await mapConLimite(bases, INDIGO_CONFIG.concurrencia.notificaciones, async (base) => {
        const deLaBase = facturas.filter((f) => f.nit === base.nit);
        const marcadas = [];
        for (const lote of enLotes(deLaBase, LOTE)) {
            const filas = await ejecutarSp(base.baseDatos, MARCAR, lote.map((f) => Number(f.id)));
            filas.forEach((fila) => {
                const elegida = lote.find((f) => Number(f.id) === Number(fila.Id));
                marcadas.push({
                    nit: base.nit,
                    baseDatos: base.baseDatos,
                    empresa: base.nombre ?? base.baseDatos,
                    notificacionId: Number(fila.Id),
                    factura: elegida?.factura ?? null,
                    email: correo,
                    estadoAnterior: fila.StatusAnterior === true || fila.StatusAnterior === 1 ? 1 : 0,
                    usuario,
                });
            });
        }
        return marcadas;
    });

    const marcadas = [];
    const errores = [];
    resultados.forEach((r, i) => {
        if (r.status === 'rejected') {
            errores.push({ nit: bases[i].nit, baseDatos: bases[i].baseDatos, error: r.reason?.message ?? 'Error desconocido' });
        } else {
            marcadas.push(...r.value);
        }
    });
    if (marcadas.length) {
        await ReenvioNotificacion.insertMany(marcadas);
    }
    const noEncontradas = facturas.filter((f) => !marcadas.some((m) => m.nit === f.nit && m.notificacionId === Number(f.id)));
    console.log(`📨 Reenvio marcado por ${usuario ?? 'usuario'}: ${marcadas.length} notificacion(es) de ${correo}`);
    return { marcadas: marcadas.length, noEncontradas, errores };
};

// Seguimiento de reenvios de un correo (los mas recientes primero)
export const listarReenvios = (email) => ReenvioNotificacion
    .find({ email: email.trim().toLowerCase() })
    .sort({ marcadoEn: -1 })
    .limit(1000)
    .lean();

// Busca en SendGrid como termino el reenvio de una factura -> { status, reason, sg_message_id } o null
const resultadoSendgrid = async (reenvio) => {
    const inicio = aTimestamp(new Date(reenvio.marcadoEn.getTime() - MARGEN_MS));
    const destinatario = `to_email = '${reenvio.email.replace(/[\\']/g, (c) => `\\${c}`)}'`;

    if (reenvio.factura) {
        const { messages = [] } = await buscarFacturas({
            nit: reenvio.nit,
            factura: reenvio.factura,
            limit: 100,
            rango: { inicio, fin: null },
            extra: [destinatario],
        });
        const [ultimo] = [...messages].sort((a, b) => b.sg_message_id_created_at.localeCompare(a.sg_message_id_created_at));
        if (ultimo) return ultimo;
    }

    // Los dropped vienen sin asunto: si el correo volvio a la supresion despues de marcar, el reenvio salio dropped
    const { messages: [dropped] = [] } = await consultarLogs({
        query: `${destinatario} AND status IN ('dropped') AND sg_message_id_created_at >= TIMESTAMP '${inicio}'`,
        limit: 1,
    });
    return dropped ?? null;
};

// Una revision de todos los reenvios abiertos (PENDIENTE y REENVIADA). La usa el watcher.
export const revisarReenvios = async () => {
    const abiertos = await ReenvioNotificacion.find({ estado: { $in: ['PENDIENTE', 'REENVIADA'] } }).lean();
    if (!abiertos.length) return { revisados: 0 };

    const vencimiento = Date.now() - INDIGO_CONFIG.reenvios.horasMaximas * 3600 * 1000;
    const cambios = { reenviadas: 0, entregadas: 0, noEntregadas: 0, sinConfirmar: 0, errores: [] };
    const actualizar = (id, datos) => ReenvioNotificacion.updateOne(
        { _id: id }, { $set: { ...datos, ultimaRevision: new Date(), fechaActualizacion: new Date() } },
    );

    // 1) PENDIENTE: leer Status en la base; si volvio a 1, facturacion ya la reenvio
    const pendientes = abiertos.filter((r) => r.estado === 'PENDIENTE');
    const porBase = Map.groupBy(pendientes, (r) => r.baseDatos);
    await mapConLimite([...porBase.entries()], INDIGO_CONFIG.concurrencia.notificaciones, async ([baseDatos, lista]) => {
        try {
            for (const lote of enLotes(lista, LOTE)) {
                const filas = await ejecutarSp(baseDatos, ESTADO, lote.map((r) => r.notificacionId));
                for (const r of lote) {
                    const fila = filas.find((f) => Number(f.Id) === r.notificacionId);
                    if (fila && (fila.Status === true || fila.Status === 1)) {
                        await actualizar(r._id, { estado: 'REENVIADA', fechaReenvio: fila.ShippingDate ?? new Date() });
                        r.estado = 'REENVIADA';
                        cambios.reenviadas++;
                    } else if (r.marcadoEn.getTime() < vencimiento) {
                        await actualizar(r._id, { estado: 'SIN_CONFIRMAR', motivo: 'Facturación no la reenvió (sigue en Status 0)' });
                        cambios.sinConfirmar++;
                    } else {
                        await actualizar(r._id, {});
                    }
                }
            }
        } catch (err) {
            console.error(`❌ Reenvios ${baseDatos}:`, err.message);
            cambios.errores.push({ baseDatos, error: err.message });
        }
    });

    // 2) REENVIADA: buscar el resultado en SendGrid
    const reenviadas = abiertos.filter((r) => r.estado === 'REENVIADA');
    await mapConLimite(reenviadas, 3, async (r) => {
        try {
            const mensaje = await resultadoSendgrid(r);
            if (mensaje && ENTREGADO.includes(mensaje.status)) {
                await actualizar(r._id, { estado: 'ENTREGADA', estadoSendgrid: mensaje.status, motivo: mensaje.reason ?? null, sgMessageId: mensaje.sg_message_id });
                cambios.entregadas++;
            } else if (mensaje && NO_ENTREGADO.includes(mensaje.status)) {
                await actualizar(r._id, { estado: 'NO_ENTREGADA', estadoSendgrid: mensaje.status, motivo: mensaje.reason ?? null, sgMessageId: mensaje.sg_message_id });
                cambios.noEntregadas++;
            } else if (r.marcadoEn.getTime() < vencimiento) {
                await actualizar(r._id, {
                    estado: 'SIN_CONFIRMAR',
                    estadoSendgrid: mensaje?.status ?? null,
                    motivo: mensaje ? `Sigue ${mensaje.status} en SendGrid` : 'Sin registro del reenvío en SendGrid',
                });
                cambios.sinConfirmar++;
            } else {
                // processed / deferred o aun sin registro: se revisa en la siguiente vuelta
                await actualizar(r._id, { estadoSendgrid: mensaje?.status ?? null, motivo: mensaje?.reason ?? null });
            }
        } catch (err) {
            cambios.errores.push({ baseDatos: r.baseDatos, error: err.message });
        }
    });

    return { revisados: abiertos.length, ...cambios };
};
