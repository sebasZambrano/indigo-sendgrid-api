const URL_IPS = 'https://api.sendgrid.com/v3/access_settings/whitelist';
export default class SendgridIpsService {
 constructor(obtenerClave, solicitar = fetch) { this.obtenerClave = obtenerClave; this.solicitar = solicitar; }
 async consultar(opciones = {}, sufijo = '') {
  const clave = this.obtenerClave();
  if (!clave) throw Object.assign(new Error('Configure la API key de SendGrid en Estado de servicios.'), { status: 503 });
  let respuesta;
  try { respuesta = await this.solicitar(URL_IPS + sufijo, { ...opciones, headers: { Authorization: `Bearer ${clave}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000) }); }
  catch { throw Object.assign(new Error('No se pudo conectar con SendGrid.'), { status: 502 }); }
  if (respuesta.status === 204 && opciones.method === 'DELETE') return;
  const datos = await respuesta.json().catch(() => null);
  if (!respuesta.ok) {
   const motivo = datos?.errors?.map(e => e.message).join('; ') ?? '';
   const mensaje = /not whitelisted|not.*allow.?list/i.test(motivo)
    ? 'SendGrid bloquea la IP del backend. Un administrador debe autorizarla primero desde un acceso permitido.'
    : respuesta.status === 404 ? 'La IP autorizada no existe.'
    : 'SendGrid rechazo la operacion. Revise la IP, la API key y sus permisos de IP Access Management.';
   throw Object.assign(new Error(mensaje), { status: respuesta.status === 404 ? 404 : 502 });
  }
  if (!Array.isArray(datos?.result)) throw Object.assign(new Error('Respuesta inesperada de SendGrid.'), { status: 502 });
  return { ips: datos.result.map(({ id, ip, created_at }) => ({ id, ip, created_at })) };
 }
 listar() { return this.consultar(); }
 agregar(ip) { return this.consultar({ method: 'POST', body: JSON.stringify({ ips: [{ ip }] }) }); }
 async obtener(id) {
  const { ips } = await this.listar();
  const ip = ips.find(item => String(item.id) === String(id));
  if (!ip) throw Object.assign(new Error('La IP autorizada no existe.'), { status: 404 });
  return ip;
 }
 eliminar(id) { return this.consultar({ method: 'DELETE' }, '/' + encodeURIComponent(id)); }
 async actualizar(id, ip) {
  const anterior = await this.obtener(id);
  if (anterior.ip === ip) return { ips: [anterior] };
  const nueva = await this.agregar(ip);
  try { await this.eliminar(id); }
  catch { throw Object.assign(new Error('La nueva IP fue autorizada, pero no se pudo retirar la anterior. Actualice la lista y revise ambas direcciones.'), { status: 409 }); }
  return nueva;
 }
}
