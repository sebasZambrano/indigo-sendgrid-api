import test from 'node:test';
import assert from 'node:assert/strict';
import { dominioDeCorreo, perteneceAEmpresa } from '../src/services/dominiosEmpresa.js';
test('normaliza el correo y compara dominios completos', () => {
 const empresa = { dominios: ['empresa.com'] };
 assert.equal(dominioDeCorreo(' Usuario@EMPRESA.COM '), 'empresa.com');
 assert.equal(perteneceAEmpresa('usuario@EMPRESA.COM', empresa), true);
 for (const correo of ['usuario@otraempresa.com', 'usuario@empresa.com.evil.org', 'usuario@sub.empresa.com', 'invalido']) {
  assert.equal(perteneceAEmpresa(correo, empresa), false);
 }
});
test('una empresa puede tener varios dominios y un dominio puede estar asociado a varias empresas', () => {
 assert.equal(perteneceAEmpresa('a@sub.empresa.com', { dominios: ['empresa.com', 'sub.empresa.com'] }), true);
 assert.equal(perteneceAEmpresa('a@empresa.com', { nit: '1', dominios: ['empresa.com'] }), true);
 assert.equal(perteneceAEmpresa('a@empresa.com', { nit: '2', dominios: ['empresa.com'] }), true);
});
