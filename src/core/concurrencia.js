// Ejecuta fn sobre cada elemento con como maximo `limite` en paralelo.
// Devuelve los resultados en el mismo orden, como Promise.allSettled.
export const mapConLimite = async (elementos, limite, fn) => {
    const resultados = new Array(elementos.length);
    let siguiente = 0;

    const trabajador = async () => {
        while (siguiente < elementos.length) {
            const i = siguiente++;
            try {
                resultados[i] = { status: 'fulfilled', value: await fn(elementos[i], i) };
            } catch (reason) {
                resultados[i] = { status: 'rejected', reason };
            }
        }
    };

    const cantidad = Math.max(1, Math.min(limite, elementos.length));
    await Promise.all(Array.from({ length: cantidad }, trabajador));
    return resultados;
};

// Una sola ejecucion por clave: si ya hay una en curso para esa clave, se espera la misma
// en vez de lanzar otra (ej. dos sincronizaciones de la misma base).
export const crearEjecucionUnica = () => {
    const enCurso = new Map();

    const ejecutar = (clave, fn) => {
        if (!enCurso.has(clave)) {
            const promesa = Promise.resolve()
                .then(fn)
                .finally(() => enCurso.delete(clave));
            enCurso.set(clave, promesa);
        }
        return enCurso.get(clave);
    };

    ejecutar.enCurso = () => [...enCurso.keys()];
    return ejecutar;
};
