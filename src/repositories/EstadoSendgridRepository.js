// Lectura de disponibilidad autenticada. No envia correos ni consulta datos de facturas.
export default class EstadoSendgridRepository {
    constructor(obtenerApiKey, solicitar = fetch) {
        this.obtenerApiKey = obtenerApiKey;
        this.solicitar = solicitar;
    }
    async obtener() {
        const clave = this.obtenerApiKey();
        if (!clave) return { estado: 'sin_configurar', detalle: 'Falta configurar la clave de SendGrid' };
        const inicio = Date.now();
        const controller = new AbortController();
        const temporizador = setTimeout(() => controller.abort(), 5000);
        try {
            const respuesta = await this.solicitar('https://api.sendgrid.com/v3/scopes', {
                method: 'GET', headers: { Authorization: 'Bearer ' + clave },
                signal: controller.signal, redirect: 'error',
            });
            const codigoHttp = respuesta.status;
            await respuesta.body?.cancel();
            let estado = 'error';
            let detalle = 'SendGrid devolvio un error al verificar la conexion';
            if (codigoHttp === 200) { estado = 'disponible'; detalle = 'API accesible; autenticacion aceptada. No verifica el envio de correos ni los permisos de Email Activity'; }
            else if (codigoHttp === 401) { estado = 'no_autorizado'; detalle = 'SendGrid rechazo la clave API (HTTP 401)'; }
            else if (codigoHttp === 403) { estado = 'acceso_denegado'; detalle = 'SendGrid denego el acceso a la comprobacion (HTTP 403). Revise permisos y restricciones de acceso'; }
            else if (codigoHttp === 429) { estado = 'limitado'; detalle = 'SendGrid limito las peticiones (HTTP 429). Intente mas tarde'; }
            return { estado, detalle, codigoHttp, latenciaMs: Date.now() - inicio, comprobadoEn: new Date().toISOString() };
        } catch {
            return { estado: controller.signal.aborted ? 'tiempo_agotado' : 'sin_conexion',
                detalle: controller.signal.aborted ? 'SendGrid no respondio en 5 segundos' : 'No se pudo conectar con la API de SendGrid',
                comprobadoEn: new Date().toISOString() };
        } finally { clearTimeout(temporizador); }
    }
}
