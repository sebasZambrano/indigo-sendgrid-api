export const CAMPOS_TEMA = Object.freeze(["fondo","superficie","texto","textoTitulo","borde","boton","textoBoton","botonSecundario","textoSecundario","formulario","textoFormulario","campo","textoCampo","exito","advertencia","error","fondoError","textoError","fondoInfo","textoInfo"]);
export default class TemaService {
    constructor(repository) { this.repository = repository; }
    obtener() { return this.repository.obtener(); }
    guardar(tema) {
        if (!tema || typeof tema !== 'object' || Object.keys(tema).some(k => !CAMPOS_TEMA.includes(k)) || CAMPOS_TEMA.some(k => !/^#[0-9A-Fa-f]{6}$/.test(tema[k] ?? ''))) {
            const error = new Error('Seleccione todos los colores en formato #RRGGBB'); error.status = 400; throw error;
        }
        return this.repository.guardar(Object.fromEntries(CAMPOS_TEMA.map(k => [k, tema[k]])));
    }
}
