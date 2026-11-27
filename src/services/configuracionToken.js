import { INDIGO_CONFIG } from '../env/env.js';
import { guardarVariablesEntorno } from './variablesEntorno.js';

export const obtenerVigenciaToken = () => ({ vigencia: INDIGO_CONFIG.auth.jwtExpira ?? '' });

export const vigenciaValida = (valor) => {
    if (typeof valor !== 'string') return false;
    const partes = /^([1-9][0-9]*)(s|m|h|d)$/.exec(valor);
    if (!partes) return false;
    const segundos = Number(partes[1]) * ({ s: 1, m: 60, h: 3600, d: 86400 })[partes[2]];
    return Number.isSafeInteger(segundos) && Number.isFinite(new Date(Date.now() + segundos * 1000).getTime());
};

export const guardarVigenciaToken = (vigencia) => {
    if (!vigenciaValida(vigencia)) {
        const error = new Error('Indique una duracion positiva seguida de s, m, h o d. Ejemplos: 30m, 8h, 1d');
        error.status = 400;
        throw error;
    }
    return guardarVariablesEntorno({ VIGENCIA: vigencia }, () => {
        INDIGO_CONFIG.auth.jwtExpira = vigencia;
        return obtenerVigenciaToken();
    });
};
