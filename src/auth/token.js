import { createHash } from 'node:crypto';
import { EncryptJWT, jwtDecrypt } from 'jose';
import { INDIGO_CONFIG } from '../env/env.js';

// JWT cifrado (JWE): 'dir' + A256GCM. El contenido no se puede leer sin la clave
// y cualquier alteracion del token hace que el descifrado falle.
const ALGORITMOS = { alg: 'dir', enc: 'A256GCM' };

// Clave de 256 bits derivada de JWT_SECRET
const obtenerClave = () => {
    const { jwtSecret } = INDIGO_CONFIG.auth;
    if (!jwtSecret || jwtSecret.length < 32) {
        throw new Error('JWT_SECRET debe tener al menos 32 caracteres en el .env');
    }
    return createHash('sha256').update(jwtSecret).digest();
};

const obtenerExpiracion = () => {
    const { jwtExpira } = INDIGO_CONFIG.auth;
    if (!jwtExpira) {
        throw new Error('Falta VIGENCIA en el .env (ej. 8h)');
    }
    return jwtExpira;
};

// Devuelve el token (JWE compacto, codificado en base64url) y la fecha en que vence
export const generarToken = async (usuario) => {
    const token = await new EncryptJWT({ correo: usuario.correo, versionCredenciales: usuario.versionCredenciales ?? 0 })
        .setProtectedHeader(ALGORITMOS)
        .setSubject(String(usuario._id))
        .setIssuedAt()
        .setExpirationTime(obtenerExpiracion())
        .encrypt(obtenerClave());

    const { expiraEn } = await verificarToken(token);
    return { token, expiraEn };
};

// Devuelve { id, correo, expiraEn } o lanza error si el token es invalido o vencio
export const verificarToken = async (token) => {
    const { payload } = await jwtDecrypt(token, obtenerClave(), {
        keyManagementAlgorithms: [ALGORITMOS.alg],
        contentEncryptionAlgorithms: [ALGORITMOS.enc],
    });
    return { id: payload.sub, correo: payload.correo, versionCredenciales: payload.versionCredenciales ?? 0, expiraEn: new Date(payload.exp * 1000) };
};
