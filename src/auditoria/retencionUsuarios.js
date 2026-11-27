import AuditoriaUsuario from '../models/auditoriaUsuario.js';
import RetencionAuditoria from '../models/retencionAuditoria.js';
import { transaccion } from '../core/transaccion.js';

// Acciones que registra la auditoria (ver accionDe en services/AuditoriaUsuarioService.js)
export const ACCIONES_AUDITORIA = Object.freeze([
    'CONSULTAR', 'CREAR', 'GUARDAR', 'ACTUALIZAR', 'ELIMINAR', 'EXPORTAR', 'SINCRONIZAR', 'EJECUTAR',
    'INICIAR_SESION', 'CERRAR_SESION', 'REGISTRAR_USUARIO', 'PREFLIGHT',
]);

// Eliminacion de registros viejos de auditoria de usuarios segun la retencion de cada componente
// (y accion). Se revisa cada hora; los cambios de las reglas aplican en la siguiente revision
// o al pulsar "Eliminar ahora".

const DIA_MS = 24 * 3600 * 1000;
const CADA_MS = 3600 * 1000;
export const TODAS = '*';

const estado = { enCurso: false, ultimaEjecucion: null, proximaEjecucion: null, resultado: null };
let temporizador = null;

// Filtro de los registros que borra una regla. La regla '*' no toca las acciones que tienen
// su propia regla en el mismo componente (la especifica manda).
const filtroDe = (regla, reglas) => {
    const filtro = { formulario: regla.formulario, fecha: { $lt: new Date(Date.now() - regla.dias * DIA_MS) } };
    if (regla.accion !== TODAS) {
        filtro.accion = regla.accion;
    } else {
        const propias = reglas
            .filter((r) => r.formulario === regla.formulario && r.accion !== TODAS)
            .map((r) => r.accion);
        if (propias.length) filtro.accion = { $nin: propias };
    }
    return filtro;
};

const leerReglas = () => RetencionAuditoria.find().sort({ formulario: 1, accion: 1 }).lean();

const aDto = (r) => ({ formulario: r.formulario, accion: r.accion, dias: r.dias, activo: r.activo });

// Reglas con cuantos registros borraria cada una hoy (vista previa)
export const estadoRetencion = async () => {
    const reglas = await leerReglas();
    const conConteo = await Promise.all(reglas.map(async (r) => ({
        ...aDto(r),
        eliminables: r.activo ? await AuditoriaUsuario.countDocuments(filtroDe(r, reglas)) : 0,
    })));
    return { reglas: conConteo, ...estado };
};

// Reemplaza todas las reglas por las recibidas (la pantalla envia la lista completa)
export const guardarReglas = async (reglas) => {
    await transaccion(async (session) => {
        await RetencionAuditoria.deleteMany({}, { session });
        if (reglas.length) {
            await RetencionAuditoria.insertMany(reglas, { session });
        }
    });
    return estadoRetencion();
};

export const ejecutarRetencion = async () => {
    if (estado.enCurso) {
        const error = new Error('Ya hay una eliminación de auditoría en curso');
        error.status = 409;
        throw error;
    }
    estado.enCurso = true;
    const inicio = new Date();
    try {
        const reglas = await leerReglas();
        const detalle = [];
        for (const regla of reglas.filter((r) => r.activo)) {
            const { deletedCount } = await AuditoriaUsuario.deleteMany(filtroDe(regla, reglas));
            if (deletedCount) detalle.push({ ...aDto(regla), eliminados: deletedCount });
        }
        const eliminados = detalle.reduce((s, d) => s + d.eliminados, 0);
        estado.resultado = { eliminados, detalle };
        if (eliminados) console.log(`🧹 Auditoría de usuarios: ${eliminados} registro(s) eliminado(s) por retención`);
    } catch (err) {
        console.error('❌ Retención de auditoría:', err.message);
        estado.resultado = { error: err.message };
    } finally {
        estado.enCurso = false;
        estado.ultimaEjecucion = inicio;
    }
    return estadoRetencion();
};

const programar = () => {
    clearTimeout(temporizador);
    estado.proximaEjecucion = new Date(Date.now() + CADA_MS);
    temporizador = setTimeout(async () => {
        await ejecutarRetencion().catch(() => {});
        programar();
    }, CADA_MS);
    temporizador.unref?.();
};

export const iniciarRetencionAuditoria = async () => {
    programar();
    const activas = await RetencionAuditoria.countDocuments({ activo: true });
    if (activas) console.log(`🧹 Retención de auditoría de usuarios: ${activas} regla(s) activa(s), revisión cada hora`);
};
