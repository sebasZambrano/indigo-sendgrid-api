import { EventEmitter } from 'node:events';
export const eventosTiempoReal = new EventEmitter();
export const publicarCambio = recurso => eventosTiempoReal.emit('cambio', { recurso, fecha: new Date().toISOString() });
