import test from 'node:test';
import assert from 'node:assert/strict';
import SendgridIpsService from '../src/services/SendgridIpsService.js';

test('agrega la IP con el contrato de SendGrid y mantiene la clave en el backend', async () => {
    const servicio = new SendgridIpsService(() => 'clave-prueba', async (url, opciones) => {
        assert.equal(url, 'https://api.sendgrid.com/v3/access_settings/whitelist');
        assert.equal(opciones.method, 'POST');
        assert.equal(opciones.headers.Authorization, 'Bearer clave-prueba');
        assert.deepEqual(JSON.parse(opciones.body), { ips: [{ ip: '203.0.113.10' }] });
        return Response.json({ result: [{ id: 1, ip: '203.0.113.10', otro: 'privado' }] }, { status: 201 });
    });
    assert.deepEqual(await servicio.agregar('203.0.113.10'), { ips: [{ id: 1, ip: '203.0.113.10', created_at: undefined }] });
});

test('consulta sin modificar las IP permitidas', async () => {
    const servicio = new SendgridIpsService(() => 'clave', async (_url, opciones) => {
        assert.equal(opciones.method, undefined);
        assert.equal(opciones.body, undefined);
        return Response.json({ result: [] });
    });
    assert.deepEqual(await servicio.listar(), { ips: [] });
});

test('explica el bloqueo sin devolver 401 de sesion local', async () => {
    const servicio = new SendgridIpsService(() => 'clave', async () =>
        Response.json({ errors: [{ message: 'The requestor\'s IP Address is not whitelisted' }] }, { status: 401 }));
    await assert.rejects(servicio.listar(), err => err.status === 502 && /autorizarla primero/.test(err.message));
});

test('no consulta sin clave y controla respuestas invalidas y fallos de red', async () => {
    await assert.rejects(new SendgridIpsService(() => '').listar(), err => err.status === 503);
    await assert.rejects(new SendgridIpsService(() => 'clave', async () => Response.json({})).listar(), err => err.status === 502);
    await assert.rejects(new SendgridIpsService(() => 'clave', async () => { throw new Error('red'); }).listar(), err => err.status === 502);
});
test('actualiza agregando primero y eliminando despues', async () => {
 const llamadas = [];
 const servicio = new SendgridIpsService(() => 'clave', async (url, opciones) => {
  llamadas.push(opciones.method ?? 'GET');
  if (opciones.method === 'DELETE') { assert.ok(url.endsWith('/1')); return new Response(null, { status: 204 }); }
  return Response.json({ result: [{ id: opciones.method ? 2 : 1, ip: opciones.method ? '203.0.113.11' : '203.0.113.10' }] });
 });
 await servicio.actualizar('1', '203.0.113.11');
 assert.deepEqual(llamadas, ['GET', 'POST', 'DELETE']);
});
test('informa un cambio parcial si falla retirar la anterior', async () => {
 const servicio = new SendgridIpsService(() => 'clave', async (_url, opciones) =>
  opciones.method === 'DELETE' ? Response.json({}, { status: 403 }) : Response.json({ result: [{ id: 1, ip: '203.0.113.10' }] }));
 await assert.rejects(servicio.actualizar('1', '203.0.113.11'), err => err.status === 409);
});
test('no elimina si agregar la nueva IP falla', async () => {
 const llamadas = [];
 const servicio = new SendgridIpsService(() => 'clave', async (_url, opciones) => {
  llamadas.push(opciones.method ?? 'GET');
  return opciones.method ? Response.json({}, { status: 403 }) : Response.json({ result: [{ id: 1, ip: '203.0.113.10' }] });
 });
 await assert.rejects(servicio.actualizar('1', '203.0.113.11'));
 assert.deepEqual(llamadas, ['GET', 'POST']);
});
test('devuelve 404 si la IP no existe', async () => {
 const servicio = new SendgridIpsService(() => 'clave', async () => Response.json({ result: [] }));
 await assert.rejects(servicio.obtener('99'), err => err.status === 404);
});
