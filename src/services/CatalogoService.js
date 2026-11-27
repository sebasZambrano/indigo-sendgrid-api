// Catalogos de solo lectura
export default class CatalogoService {
    constructor({ accessTypes }) {
        this.accessTypes = accessTypes;
    }

    listarAccessTypes() {
        return this.accessTypes.listar();
    }
}
