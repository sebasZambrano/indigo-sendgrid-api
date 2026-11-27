const LISTAS = ['bounces', 'blocks', 'invalid_emails', 'spam_reports'];
export const coincideDestino = (email, filtros) => {
 const correo = String(email ?? '').trim().toLowerCase();
 const dominio = correo.split('@')[1];
 return filtros.length === 0 || filtros.some(filtro => filtro.includes('@') && !filtro.startsWith('@')
  ? correo === filtro.toLowerCase() : dominio === filtro.replace(/^@/, '').toLowerCase());
};
export default class SupresionesActualesService {
 constructor(obtenerClave, solicitar = fetch) { this.obtenerClave = obtenerClave; this.solicitar = solicitar; }
 async consultar(lista, sufijo, clave, signal, puntual = false) {
  signal?.throwIfAborted();
  const tiempo = AbortSignal.timeout(30000);
  try {
   const respuesta = await this.solicitar('https://api.sendgrid.com/v3/suppression/' + lista + sufijo, {
    headers: { Authorization: 'Bearer ' + clave },
    signal: signal ? AbortSignal.any([signal, tiempo]) : tiempo,
   });
   if (puntual && respuesta.status === 404) return [];
   if (!respuesta.ok) {
    const motivo = respuesta.status === 401 || respuesta.status === 403
     ? 'Revise la API key, los permisos de lectura de Suppressions y el acceso IP de SendGrid.'
     : respuesta.status === 429 ? 'Se alcanzo el limite de consultas de SendGrid. Intente mas tarde.'
     : 'Intente nuevamente mas tarde.';
    throw Object.assign(new Error(`SendGrid respondio HTTP ${respuesta.status} al consultar ${lista}. ${motivo}`), { status: 502 });
   }
   const datos = await respuesta.json();
   if (!Array.isArray(datos)) throw Object.assign(new Error('Respuesta inesperada de SendGrid al consultar ' + lista + '.'), { status: 502 });
   return datos;
  } catch (err) {
   signal?.throwIfAborted();
   if (err.status) throw err;
   if (tiempo.aborted || err.name === 'TimeoutError' || err.cause?.code === 'UND_ERR_CONNECT_TIMEOUT') {
    throw Object.assign(new Error('Se agoto el tiempo de espera al consultar ' + lista + ' en SendGrid. Intente nuevamente y revise la conectividad del servidor con api.sendgrid.com.'), { status: 504 });
   }
   throw Object.assign(new Error('No se pudo obtener la lista ' + lista + ' de SendGrid. Revise la conectividad del servidor con api.sendgrid.com.'), { status: 502 });
  }
 }
 async listar({ filtros = [], signal }) {
  const clave = this.obtenerClave();
  if (!clave) throw Object.assign(new Error('Configure la API key de SendGrid.'), { status: 503 });
  const registros = [];
  let incompleto = false;
  const unicos = [...new Set(filtros.map(filtro => filtro.trim().toLowerCase()))];
  const soloCorreos = unicos.length > 0 && unicos.every(filtro => filtro.includes('@') && !filtro.startsWith('@'));
  const agregar = (datos, lista) => {
   for (const registro of datos) {
    if (coincideDestino(registro.email, unicos)) registros.push({
     email: registro.email.toLowerCase(), lista, motivo: registro.reason || registro.status || '',
     fecha: registro.created ? new Date(registro.created * 1000).toISOString() : null,
    });
   }
  };
  for (const lista of LISTAS) {
   if (soloCorreos) {
    // Un correo tiene un endpoint propio: no descargar toda la cuenta para buscarlo.
    for (const correo of unicos) {
     agregar(await this.consultar(lista, '/' + encodeURIComponent(correo), clave, signal, true), lista);
    }
    continue;
   }
   // Los dominios y la consulta sin filtro requieren recorrer las listas completas.
   for (let pagina = 0; pagina < 200; pagina++) {
    const datos = await this.consultar(lista, '?limit=500&offset=' + pagina * 500, clave, signal);
    agregar(datos, lista);
    if (datos.length < 500) break;
    if (pagina === 199) incompleto = true;
   }
  }
  return { registros, incompleto, consultadoEn: new Date().toISOString(), listas: LISTAS };
 }
}
