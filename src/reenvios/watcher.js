import { publicarCambio } from '../core/eventosTiempoReal.js';
import { INDIGO_CONFIG } from '../env/env.js';
import { revisarReenvios } from './reenvios.js';

// Watcher de reenvios: cada INDIGO_CONFIG.reenvios.cadaMinutos revisa los reenvios abiertos
// (src/reenvios/reenvios.js). Si no hay ninguno abierto solo hace una consulta a Mongo.
// La siguiente vuelta se programa al terminar la anterior, asi nunca se solapan.
let temporizador = null;
let enCurso = false;

const ejecutar = async () => {
    clearTimeout(temporizador);
    enCurso = true;
    try {
        const r = await revisarReenvios();
        if (r.revisados) {
            console.log(`📨 Reenvios: ${r.revisados} revisado(s) · ${r.reenviadas} reenviada(s) por facturación, `
                + `${r.entregadas} entregada(s), ${r.noEntregadas} no entregada(s), ${r.sinConfirmar} sin confirmar`
                + `${r.errores.length ? ` · ${r.errores.length} error(es)` : ''}`);
            publicarCambio('datos');
        }
    } catch (err) {
        console.error('❌ Watcher de reenvios:', err.message);
    } finally {
        enCurso = false;
        temporizador = setTimeout(ejecutar, INDIGO_CONFIG.reenvios.cadaMinutos * 60 * 1000);
    }
};

export const iniciarWatcherReenvios = () => {
    console.log(`📨 Watcher de reenvios cada ${INDIGO_CONFIG.reenvios.cadaMinutos} min`);
    ejecutar();
};

// Revision inmediata (ej. justo despues de marcar); no se solapa con una en curso
export const revisarReenviosAhora = () => {
    if (!enCurso) ejecutar();
};
