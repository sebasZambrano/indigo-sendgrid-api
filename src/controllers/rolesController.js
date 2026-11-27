import { manejar } from './errorHttp.js';
export function crearRolesController(service, { revelarId, ofuscarId }) {
    const rolDto = r => ({ id: ofuscarId(r._id), codigo: r.codigo, nombre: r.nombre, acciones: r.acciones ?? [] });
    const usuarioDto = u => ({ id: ofuscarId(u._id), correo: u.correo, roles: (u.roles ?? []).map(ofuscarId), verificado: u.verificado !== false, fechaCreacion: u.fechaCreacion });
    return {
        catalogo: manejar(async (req, res) => res.json({ roles: (await service.listar()).map(rolDto) })),
        acciones: manejar(async (req, res) => res.json({ acciones: service.listarAcciones() })),
        listar: manejar(async (req, res) => res.json({ roles: (await service.listar()).map(rolDto) })),
        guardar: manejar(async (req, res) => res.json({ rol: rolDto(await service.guardar(req.params.id ? revelarId(req.params.id) : null, req.body)) })),
        usuarios: manejar(async (req, res) => res.json({ usuarios: (await service.listarUsuarios()).map(usuarioDto) })),
        asignar: manejar(async (req, res) => res.json({ usuario: usuarioDto(await service.asignarRoles(revelarId(req.params.id), Array.isArray(req.body?.roles) ? req.body.roles.map(revelarId) : req.body?.roles, req.body?.verificado, req.usuario?.id, req.body?.contrasena, req.usuario?.acciones, Array.isArray(req.body?.rolesContrasena) ? req.body.rolesContrasena.map(revelarId) : req.body?.rolesContrasena)) })),
    };
}
