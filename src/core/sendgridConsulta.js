// Utilidades para armar consultas de la Email Logs API de SendGrid

// Escapa un texto para usarlo dentro de un LIKE '...' de SendGrid
// (% y _ son comodines; \ y ' rompen el literal)
export const escaparLike = (texto) => texto.replace(/[\\%_']/g, (c) => `\\${c}`);

// Formato que acepta SendGrid en TIMESTAMP '...'
export const aTimestamp = (fecha) => fecha.toISOString().replace(/\.\d{3}Z$/, 'Z');

// Ejecuta las tareas con un maximo de N a la vez y devuelve sus resultados en orden
export const enParalelo = async (tareas, simultaneas) => {
    const resultados = new Array(tareas.length);
    let siguiente = 0;
    const trabajador = async () => {
        while (siguiente < tareas.length) {
            const indice = siguiente++;
            resultados[indice] = await tareas[indice]();
        }
    };
    await Promise.all(Array.from({ length: Math.min(simultaneas, tareas.length) }, trabajador));
    return resultados;
};
