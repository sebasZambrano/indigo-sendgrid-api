// Interfaces en JavaScript: cada interfaz es una clase base que declara los metodos del contrato.
// Un repositorio la extiende e implementa todos sus metodos; si falta alguno, verificar() falla
// al armar el contenedor (al arrancar), no en medio de una peticion.
//
// Convencion de los repositorios de MongoDB: los metodos de escritura reciben { session } como
// ultimo argumento y los servicios los llaman dentro de transaccion() (src/core/transaccion.js).

export const definirInterfaz = (nombre, metodos) => {
    const Interfaz = class {};
    Object.defineProperty(Interfaz, 'name', { value: nombre });
    Interfaz.metodos = Object.freeze([...metodos]);
    for (const metodo of metodos) {
        Interfaz.prototype[metodo] = function noImplementado() {
            throw new Error(`${this.constructor.name} no implementa ${nombre}.${metodo}()`);
        };
    }
    return Interfaz;
};

// Comprueba que la instancia implementa (sobrescribe) todos los metodos de la interfaz
export const verificar = (instancia, Interfaz) => {
    const faltan = Interfaz.metodos.filter((m) => typeof instancia[m] !== 'function' || instancia[m] === Interfaz.prototype[m]);
    if (!(instancia instanceof Interfaz) || faltan.length) {
        throw new Error(`${instancia.constructor.name} no cumple ${Interfaz.name}${faltan.length ? `: falta ${faltan.join(', ')}` : ''}`);
    }
    return instancia;
};
