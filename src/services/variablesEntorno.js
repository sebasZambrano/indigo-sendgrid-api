import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const archivo = new URL('../../.env', import.meta.url);
let cola = Promise.resolve();

// Serializa todos los cambios del .env y aplica la configuracion tras persistirla.
export const guardarVariablesEntorno = (valores, aplicar) => {
    const operacion = cola.then(async () => {
    let contenido;
    try { contenido = await readFile(archivo, 'utf8'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; contenido = ''; }
    for (const [clave, valor] of Object.entries(valores)) {
        const patron = new RegExp(`^(?:export\\s+)?${clave}\\s*=.*$`, 'gm');
        const linea = `${clave}=${JSON.stringify(valor)}`;
        if (patron.test(contenido)) contenido = contenido.replace(patron, () => linea);
        else contenido += `\n${linea}\n`;
    }
    const temporal = new URL(`../../.env.${randomUUID()}.tmp`, import.meta.url);
    try {
        await writeFile(temporal, contenido, { mode: 0o600, flag: 'wx' });
        await rename(temporal, archivo);
    } finally { await unlink(temporal).catch(() => {}); }
        Object.assign(process.env, valores);
        return aplicar();
    });
    cola = operacion.catch(() => {});
    return operacion;
};
