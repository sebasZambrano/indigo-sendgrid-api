/** Contrato de persistencia de usuarios. Las escrituras exigen ClientSession. */
export class IUsuariosRepository {
    existeConRol(codigo, session) { throw new Error("Implementar existeConRol"); }
    candidatosSemilla(session) { throw new Error("Implementar candidatosSemilla"); }
    agregarRol(id, codigo, session) { throw new Error("Implementar agregarRol"); }
    listar() { throw new Error('Implementar listar'); }
    buscarPorId(id, session) { throw new Error('Implementar buscarPorId'); }
    buscarPorCorreo(correo) { throw new Error('Implementar buscarPorCorreo'); }
    contar() { throw new Error('Implementar contar'); }
    crear(datos, session) { throw new Error('Implementar crear'); }
    cambiarContrasenasPorRoles(roles, excluirId, contrasena, session) { throw new Error('Implementar cambiarContrasenasPorRoles'); }
    asignarRoles(id, roles, session, verificado, contrasena) { throw new Error('Implementar asignarRoles'); }
}
