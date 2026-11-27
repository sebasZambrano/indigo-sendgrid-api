import { createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { INDIGO_CONFIG } from '../env/env.js';

// Ids ofuscados: los ObjectId de Mongo nunca salen tal cual en las respuestas de la API.
// Cada id (12 bytes) + una marca de 4 bytes forman un bloque de 16 bytes que se cifra con
// AES-256 (clave derivada de JWT_SECRET) y se envia en base64url (22 caracteres).
// - Determinista: el mismo id siempre da el mismo texto (el frontend puede compararlos).
// - Al recibirlo se descifra y se verifica la marca: un id alterado o un ObjectId real se rechaza.
const MARCA = Buffer.from('IDGO', 'ascii');
const FORMATO = /^[A-Za-z0-9_-]{22}$/;

let clave;
const obtenerClave = () => {
    if (!clave) {
        const { jwtSecret } = INDIGO_CONFIG.auth;
        if (!jwtSecret || jwtSecret.length < 32) {
            throw new Error('JWT_SECRET debe tener al menos 32 caracteres en el .env');
        }
        // Distinta de la clave del token de sesion (src/auth/token.js)
        clave = createHash('sha256').update(`ids-ofuscados:${jwtSecret}`).digest();
    }
    return clave;
};

// Un solo bloque AES sin relleno: ECB equivale a cifrar el bloque directamente
const procesar = (crear, datos) => {
    const cifrador = crear('aes-256-ecb', obtenerClave(), null).setAutoPadding(false);
    return Buffer.concat([cifrador.update(datos), cifrador.final()]);
};

// ObjectId (o su texto hex) -> texto opaco. null/undefined -> null
export const ofuscarId = (id) => {
    if (id === null || id === undefined) {
        return null;
    }
    const hex = String(id);
    if (!/^[a-f0-9]{24}$/i.test(hex)) {
        throw new Error(`Id invalido para ofuscar: ${hex}`);
    }
    return procesar(createCipheriv, Buffer.concat([Buffer.from(hex, 'hex'), MARCA])).toString('base64url');
};

// Texto opaco -> ObjectId en hex, o null si no es un id ofuscado valido
export const revelarId = (texto) => {
    if (typeof texto !== 'string' || !FORMATO.test(texto)) {
        return null;
    }
    const bloque = procesar(createDecipheriv, Buffer.from(texto, 'base64url'));
    return bloque.subarray(12).equals(MARCA) ? bloque.subarray(0, 12).toString('hex') : null;
};

// Para express-validator: param('id') / body('campo') -> valida y reemplaza por el ObjectId real
export const idOfuscado = (cadena, mensaje = 'Id invalido') => cadena
    .custom((valor) => revelarId(valor) !== null).withMessage(mensaje)
    .customSanitizer(revelarId);
