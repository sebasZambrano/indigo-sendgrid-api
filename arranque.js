// Arranca el backend con el archivo indicado en INICIALIZACION_DEL_BACKEND (ej. index.js)
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { INDIGO_CONFIG } from './src/env/env.js';

const entrada = INDIGO_CONFIG.arranque?.trim();

if (!entrada) {
    console.error('❌ Falta INICIALIZACION_DEL_BACKEND en el .env (ej. index.js)');
    process.exit(1);
}

const ruta = path.resolve(entrada);

if (!existsSync(ruta)) {
    console.error(`❌ INICIALIZACION_DEL_BACKEND apunta a un archivo que no existe: ${ruta}`);
    process.exit(1);
}

await import(pathToFileURL(ruta).href);
