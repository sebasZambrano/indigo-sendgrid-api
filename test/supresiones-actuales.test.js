import test from 'node:test';
import assert from 'node:assert/strict';
import Service, { coincideDestino } from '../src/services/SupresionesActualesService.js';
test('acepta cualquier dominio exacto y correos completos', () => {
 assert.equal(coincideDestino('A@GMAIL.COM', ['gmail.com']), true);
 assert.equal(coincideDestino('a@otro.com', ['@otro.com']), true);
 assert.equal(coincideDestino('a@otro.com', ['b@otro.com']), false);
 assert.equal(coincideDestino('a@falsootro.com', ['otro.com']), false);
});
test('consulta listas actuales sin logs ni filtros de fecha', async () => {
 const urls = [];
 const s = new Service(() => 'prueba', async url => {
  urls.push(url);
  return Response.json([{ email: 'a@empresa.com', reason: 'rechazado', created: 1 }, { email: 'b@otro.com', created: 1 }]);
 });
 const r = await s.listar({ filtros: ['empresa.com'] });
 assert.equal(r.registros.length, 4);
 assert.ok(r.registros.every(x => x.email === 'a@empresa.com'));
 assert.ok(urls.every(url => url.includes('/suppression/') && !url.includes('start_time')));
 assert.equal(r.incompleto, false);
});
test('no devuelve una lista parcial como completa si falla una lista', async () => {
 const s = new Service(() => 'prueba', async () => Response.json({}, { status: 403 }));
 await assert.rejects(s.listar({ filtros: ['empresa.com'] }), e => e.status === 502);
});
test('cancela sin emitir mas peticiones', async () => {
 const control = new AbortController(); control.abort();
 let llamadas = 0;
 const s = new Service(() => 'prueba', async () => { llamadas++; return Response.json([]); });
 await assert.rejects(s.listar({ filtros: ['empresa.com'], signal: control.signal }), { name: 'AbortError' });
 assert.equal(llamadas, 0);
});
test('recorre mas de una pagina antes de terminar', async () => {
 let llamadas = 0;
 const s = new Service(() => 'prueba', async url => {
  llamadas++;
  if (url.includes('/bounces?') && url.endsWith('offset=0')) return Response.json(Array.from({ length: 500 }, () => ({ email: 'b@otro.com', created: 1 })));
  return Response.json(url.includes('/bounces?') ? [{ email: 'a@empresa.com', created: 1 }] : []);
 });
 const r = await s.listar({ filtros: ['empresa.com'] });
 assert.equal(r.registros.length, 1);
 assert.equal(llamadas, 5);
});

test('sin filtro devuelve los registros de SendGrid de cualquier dominio', () => {
 assert.equal(coincideDestino('a@empresa.com', []), true);
 assert.equal(coincideDestino('b@otro.com', []), true);
});

test('busca correos exactos por endpoint sin descargar listas completas y sin duplicar consultas', async () => {
 const urls = [];
 const correo = 'a+facturas@empresa.com';
 const s = new Service(() => 'prueba', async url => {
  urls.push(url);
  return Response.json([{ email: correo, created: 1 }]);
 });
 const r = await s.listar({ filtros: [correo, correo.toUpperCase()] });
 assert.equal(urls.length, 4);
 assert.ok(urls.every(url => url.endsWith('/' + encodeURIComponent(correo)) && !url.includes('?')));
 assert.equal(r.registros.length, 4);
 assert.equal(r.incompleto, false);
});

test('404 en consulta puntual significa que el correo no esta suprimido', async () => {
 const s = new Service(() => 'prueba', async () => new Response(null, { status: 404 }));
 const r = await s.listar({ filtros: ['a@empresa.com'] });
 assert.deepEqual(r.registros, []);
 assert.equal(r.incompleto, false);
});

test('timeout devuelve 504 con la lista que no respondio', async () => {
 const s = new Service(() => 'prueba', async () => { throw new DOMException('timeout', 'TimeoutError'); });
 await assert.rejects(s.listar({ filtros: ['a@empresa.com'] }), e => e.status === 504 && e.message.includes('bounces'));
});

test('fallo de red devuelve un mensaje de conectividad sin revelar credenciales', async () => {
 const s = new Service(() => 'clave-secreta', async () => { throw new TypeError('fetch failed'); });
 await assert.rejects(s.listar({ filtros: ['a@empresa.com'] }), e => e.status === 502 && e.message.includes('conectividad') && !e.message.includes('clave-secreta'));
});

test('filtros mixtos conservan coincidencias por dominio y correo', async () => {
 const s = new Service(() => 'prueba', async url => {
  assert.ok(url.includes('?limit=500'));
  return Response.json([{ email: 'a@empresa.com' }, { email: 'b@otro.com' }, { email: 'c@otro.com' }]);
 });
 const r = await s.listar({ filtros: ['empresa.com', 'b@otro.com'] });
 assert.equal(r.registros.length, 8);
 assert.ok(r.registros.every(r => r.email !== 'c@otro.com'));
});
