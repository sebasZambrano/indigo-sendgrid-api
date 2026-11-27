import test from 'node:test';
import assert from 'node:assert/strict';
import { UsuariosService } from '../src/service/usuariosService.js';
import { RolesService } from '../src/service/rolesService.js';

const ROL_ID = '6ada752b143719cece5995c3';
const administrador = { _id: ROL_ID, codigo: 'ADMINISTRADOR', acciones: ['usuarios.administrar', 'facturas.consultar'] };
const sesion = { ejecutar: trabajo => trabajo({ transaccion: true }) };
function preparar(verificado, valores = [ROL_ID]) {
    const usuario = { _id: 'usuario', correo: 'usuario@example.com', roles: valores,
        verificado, compararContrasena: async clave => clave === 'correcta' };
    const repositorio = { buscarPorCorreo: async () => usuario, buscarPorId: async () => usuario,
        listar: async () => [usuario], contar: async () => 2,
        crear: async datos => datos, asignarRoles: async (id, roles, session, verificado) => ({ id, roles, verificado }) };
    const catalogo = { buscarPorIds: async valores => valores.some(v => String(v) === ROL_ID) ? [administrador] : [] };
    const roles = new RolesService(catalogo, repositorio, sesion, administrador.acciones);
    let tokens = 0;
    const usuarios = new UsuariosService(repositorio, roles, sesion, async () => { tokens++; return { token: 'sesion' }; });
    return { usuarios, roles, repositorio, tokens: () => tokens };
}

test('cuenta pendiente no obtiene token aunque la clave sea correcta', async () => {
    const caso = preparar(false);
    await assert.rejects(caso.usuarios.iniciarSesion({ contrasena: 'correcta' }), { status: 403 });
    assert.equal(caso.tokens(), 0);
});
test('verificacion revocada impide recuperar una sesion activa', async () => {
    await assert.rejects(preparar(false).usuarios.obtenerSesion('usuario'), { status: 401 });
});
test('cuenta verificada o anterior al campo conserva acceso y permisos', async () => {
    for (const estado of [true, undefined]) {
        const caso = preparar(estado);
        const resultado = await caso.usuarios.iniciarSesion({ contrasena: 'correcta' });
        assert.deepEqual(resultado.acciones, administrador.acciones);
        assert.equal(caso.tokens(), 1);
    }
});
test('clave incorrecta no permite entrar', async () => {
    await assert.rejects(preparar(true).usuarios.iniciarSesion({ contrasena: 'incorrecta' }), { status: 401 });
});
test('solo IDs existentes conceden roles y los codigos no conceden permisos', async () => {
    const caso = preparar(true, [ROL_ID, ROL_ID]);
    assert.deepEqual((await caso.roles.listarUsuarios())[0].roles, [ROL_ID]);
    assert.deepEqual((await caso.usuarios.obtenerSesion('usuario')).roles, [ROL_ID]);
    assert.deepEqual((await caso.usuarios.iniciarSesion({ contrasena: 'correcta' })).acciones, administrador.acciones);
    assert.deepEqual((await preparar(true, ['ADMINISTRADOR']).usuarios.obtenerSesion('usuario')).acciones, []);
});
test('sin roles no se conceden acciones', async () => {
    const resultado = await preparar(true, []).usuarios.obtenerSesion('usuario');
    assert.deepEqual(resultado.acciones, []);
});
test('registro normal queda pendiente y primer registro queda habilitado', async () => {
    const caso = preparar(true);
    assert.equal((await caso.usuarios.registrar({ correo: 'nuevo@example.com', contrasena: 'password' })).verificado, false);
    caso.repositorio.contar = async () => 0;
    assert.equal((await caso.usuarios.registrar({ correo: 'primero@example.com', contrasena: 'password' })).verificado, true);
});
test('administrador puede verificar y asignar roles de otro usuario', async () => {
    const resultado = await preparar(true).roles.asignarRoles('otro', [ROL_ID, ROL_ID], true, 'actor');
    assert.deepEqual(resultado.roles, [ROL_ID]);
    assert.equal(resultado.verificado, true);
});
test('rechaza rol inexistente y estado de verificacion invalido', async () => {
    const { roles } = preparar(true);
    await assert.rejects(roles.asignarRoles('otro', ['INEXISTENTE'], true, 'actor'), { status: 400 });
    await assert.rejects(roles.asignarRoles('otro', [], 'false', 'actor'), { status: 400 });
});
test('administrador no puede quitar su propia verificacion ni permiso de usuarios', async () => {
    const { roles } = preparar(true);
    await assert.rejects(roles.asignarRoles('actor', [ROL_ID], false, 'actor'), { status: 400 });
    await assert.rejects(roles.asignarRoles('actor', [], true, 'actor'), { status: 400 });
});
test('actualizacion de usuario inexistente devuelve 404', async () => {
    const caso = preparar(true);
    caso.repositorio.asignarRoles = async () => null;
    await assert.rejects(caso.roles.asignarRoles('otro', [], true, 'actor'), { status: 404 });
});

import { convertirReferenciasRoles } from '../src/core/referenciasRoles.js';
import { rolPermite } from '../src/rutas/accesoRoles.js';
import { RolesRepository } from '../src/repository/rolesRepository.js';

test('migracion convierte codigos e IDs mixtos y elimina duplicados', () => {
    assert.deepEqual(convertirReferenciasRoles(['ADMINISTRADOR', ROL_ID, { toString: () => ROL_ID }], [administrador]), [ROL_ID]);
    assert.deepEqual(convertirReferenciasRoles([ROL_ID], [administrador]), [ROL_ID]);
});
test('migracion no elimina restricciones con un codigo inexistente', () => {
    assert.throws(() => convertirReferenciasRoles(['NO_EXISTE'], [administrador]), /sin correspondencia/);
    assert.throws(() => convertirReferenciasRoles(null, [administrador]), /no es valida/);
});
test('acceso de vista compara referencias de rol por ID', () => {
    const ruta = { accessType: { codigo: 'PRIVADA' }, roles: [{ toString: () => ROL_ID }] };
    assert.equal(rolPermite({ roles: [ROL_ID] }, ruta), true);
    assert.equal(rolPermite({ roles: ['ADMINISTRADOR'] }, ruta), false);
    assert.equal(rolPermite({ roles: [] }, ruta), false);
});
test('repositorio consulta solo _id y no busca codigos de rol', async () => {
    let filtro;
    const consulta = { session: () => consulta, lean: async () => [] };
    const repositorio = new RolesRepository({ find: valor => { filtro = valor; return consulta; } });
    await repositorio.buscarPorIds([ROL_ID, 'ADMINISTRADOR']);
    assert.deepEqual(filtro, { _id: { $in: [ROL_ID] } });
});

import bcrypt from 'bcryptjs';
import { UsuariosRepository } from '../src/repository/usuariosRepository.js';

test('cambiar contrasena requiere permiso especifico del rol', async () => {
    const caso = preparar(true);
    let escrituras = 0;
    caso.repositorio.asignarRoles = async () => { escrituras++; };
    await assert.rejects(caso.roles.asignarRoles('otro', [ROL_ID], true, 'actor', 'ClaveNueva123', []), { status: 403 });
    assert.equal(escrituras, 0);
});
test('rechaza claves invalidas antes de guardar estado y roles', async () => {
    const caso = preparar(true);
    let escrituras = 0;
    caso.repositorio.asignarRoles = async () => { escrituras++; };
    for (const clave of ['', 'corta', null, 12345678, 'a'.repeat(73), '\u00e1'.repeat(37)]) {
        await assert.rejects(caso.roles.asignarRoles('otro', [ROL_ID], true, 'actor', clave, ['usuarios.contrasenas']), { status: 400 });
    }
    assert.equal(escrituras, 0);
});
test('permiso de contrasenas permite guardar clave junto con estado y roles', async () => {
    const caso = preparar(true);
    let recibido;
    caso.repositorio.asignarRoles = async (id, roles, session, verificado, contrasena) => {
        recibido = { id, roles, session, verificado, contrasena };
        return { _id: id, roles, verificado };
    };
    await caso.roles.asignarRoles('otro', [ROL_ID], true, 'actor', 'ClaveNueva123', ['usuarios.contrasenas']);
    assert.equal(recibido.contrasena, 'ClaveNueva123');
    assert.equal(recibido.session.transaccion, true);
    assert.deepEqual(recibido.roles, [ROL_ID]);
});
test('sesiones anteriores a un cambio de clave se rechazan', async () => {
    const caso = preparar(true);
    caso.repositorio.buscarPorId = async () => ({ correo: 'usuario@example.com', roles: [ROL_ID], versionCredenciales: 1 });
    await assert.rejects(caso.usuarios.obtenerSesion('usuario', 0), { status: 401 });
    assert.equal((await caso.usuarios.obtenerSesion('usuario', 1)).correo, 'usuario@example.com');
});
test('sesiones existentes sin version siguen funcionando antes de cambiar la clave', async () => {
    assert.equal((await preparar(true).usuarios.obtenerSesion('usuario', 0)).correo, 'usuario@example.com');
});
function repositorioConCaptura() {
    let cambios;
    const consulta = { session: () => consulta, lean: async () => ({ _id: 'usuario', roles: [] }) };
    const modelo = {
        findOne: () => consulta,
        findOneAndUpdate: async (filtro, actualizacion) => { cambios = actualizacion; return { _id: 'usuario', roles: [] }; },
    };
    return { repositorio: new UsuariosRepository(modelo), cambios: () => cambios };
}
test('persistencia cifra la nueva clave una vez e incrementa la version', async () => {
    const caso = repositorioConCaptura();
    await caso.repositorio.asignarRoles('usuario', [ROL_ID], { hasEnded: false }, true, 'ClaveNueva123');
    const hash = caso.cambios().$set.contrasena;
    assert.notEqual(hash, 'ClaveNueva123');
    assert.equal(await bcrypt.compare('ClaveNueva123', hash), true);
    assert.equal(await bcrypt.compare('ClaveAnterior123', hash), false);
    assert.deepEqual(caso.cambios().$inc, { versionCredenciales: 1 });
});
test('persistencia conserva clave y sesiones cuando no se pide cambio de clave', async () => {
    const caso = repositorioConCaptura();
    await caso.repositorio.asignarRoles('usuario', [ROL_ID], { hasEnded: false }, true);
    assert.equal(Object.hasOwn(caso.cambios().$set, 'contrasena'), false);
    assert.equal(Object.hasOwn(caso.cambios(), '$inc'), false);
});


test('administrador de usuarios puede cambiar la clave sin permiso adicional', async () => {
    const caso = preparar(true);
    const resultado = await caso.roles.asignarRoles('otro', [ROL_ID], true, 'actor', 'ClaveNueva123', ['usuarios.administrar']);
    assert.deepEqual(resultado.roles, [ROL_ID]);
});
test('sin roles de alcance solo actualiza la cuenta elegida', async () => {
    const caso = preparar(true);
    caso.repositorio.cambiarContrasenasPorRoles = async () => { assert.fail('No debe cambiar otras cuentas'); };
    await caso.roles.asignarRoles('otro', [ROL_ID], true, 'actor', 'ClaveNueva123', ['usuarios.administrar'], []);
});
test('roles marcados aplican cambio general dentro de la misma transaccion', async () => {
    const caso = preparar(true);
    const orden = [];
    let sesionUsuario;
    caso.repositorio.asignarRoles = async (id, roles, session) => { orden.push('usuario'); sesionUsuario = session; return { id, roles }; };
    caso.repositorio.cambiarContrasenasPorRoles = async (roles, excluirId, clave, session) => {
        orden.push('grupo');
        assert.deepEqual(roles, [ROL_ID]);
        assert.equal(excluirId, 'otro');
        assert.equal(clave, 'ClaveNueva123');
        assert.equal(session, sesionUsuario);
    };
    await caso.roles.asignarRoles('otro', [ROL_ID], true, 'actor', 'ClaveNueva123', ['usuarios.administrar'], [ROL_ID, ROL_ID]);
    assert.deepEqual(orden, ['usuario', 'grupo']);
});
test('rechaza alcance invalido o sin clave y no guarda cambios', async () => {
    const caso = preparar(true);
    caso.repositorio.asignarRoles = async () => { assert.fail('No debe guardar'); };
    for (const alcance of [null, ['ADMINISTRADOR'], ['6ada752b143719cece5995ff']]) {
        await assert.rejects(caso.roles.asignarRoles('otro', [ROL_ID], true, 'actor', 'ClaveNueva123', ['usuarios.administrar'], alcance), { status: 400 });
    }
    await assert.rejects(caso.roles.asignarRoles('otro', [ROL_ID], true, 'actor', undefined, ['usuarios.administrar'], [ROL_ID]), { status: 400 });
});


test('cambio por rol cifra por cuenta y conserva roles y estado de las otras cuentas', async () => {
    const guardados = [];
    const session = { hasEnded: false };
    const consulta = { select: () => consulta, session: valor => { assert.equal(valor, session); return consulta; }, lean: async () => [{ _id: 'uno' }, { _id: 'dos' }] };
    const antes = { session: () => antes, lean: async () => ({ _id: 'usuario', roles: [ROL_ID], verificado: false }) };
    const modelo = {
        find: filtro => { assert.deepEqual(filtro, { roles: { $in: [ROL_ID] }, _id: { $ne: 'editado' } }); return consulta; },
        findOne: () => antes,
        findOneAndUpdate: async (filtro, cambios, opciones) => {
            assert.equal(opciones.session, session);
            guardados.push({ filtro, cambios });
            return { _id: filtro._id };
        },
    };
    const repositorio = new UsuariosRepository(modelo);
    assert.equal(await repositorio.cambiarContrasenasPorRoles([ROL_ID], 'editado', 'ClaveGeneral123', session), 2);
    assert.equal(guardados.length, 2);
    assert.notEqual(guardados[0].cambios.$set.contrasena, guardados[1].cambios.$set.contrasena);
    for (const { cambios } of guardados) {
        assert.equal(await bcrypt.compare('ClaveGeneral123', cambios.$set.contrasena), true);
        assert.deepEqual(Object.keys(cambios.$set), ['contrasena']);
        assert.deepEqual(cambios.$inc, { versionCredenciales: 1 });
    }
});
