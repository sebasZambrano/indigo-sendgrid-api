/** Contrato de persistencia de roles. Las escrituras exigen ClientSession. */
export class IRolesRepository {
    listar() { throw new Error('Implementar listar'); }
    buscarPorIds(ids, session) { throw new Error('Implementar buscarPorIds'); }
    crearSemilla(datos, session) { throw new Error("Implementar crearSemilla"); }
    guardar(id, datos, session) { throw new Error('Implementar guardar'); }
}
