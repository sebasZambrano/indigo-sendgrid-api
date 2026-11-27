export default class EstadoServiciosService {
    constructor(repository) { this.repository = repository; }
    async obtener() {
        const datos = await this.repository.obtener();
        const proceso = (id, nombre, dato) => ({
            id, nombre,
            estado: dato.enCurso ? 'ejecutando' : dato.conError ? 'error' : dato.proximaEjecucion ? 'programado' : 'inactivo',
            detalle: dato.enCurso ? 'Proceso en curso' : dato.conError ? 'La ultima ejecucion termino con error' : dato.proximaEjecucion ? 'Tiene una proxima ejecucion programada' : 'Sin ejecucion programada en este proceso',
            ultimaEjecucion: dato.ultimaEjecucion, proximaEjecucion: dato.proximaEjecucion,
        });
        return {
            actualizadoEn: new Date().toISOString(), uptimeSegundos: Math.floor(datos.uptime),
            servicios: [
                { id: 'api', nombre: 'API backend', estado: 'disponible', detalle: 'El servidor esta respondiendo' },
                { id: 'mongo', nombre: 'MongoDB', estado: ({ 0: 'desconectado', 1: 'disponible', 2: 'conectando', 3: 'desconectando' })[datos.mongo] ?? 'desconocido', detalle: 'Estado observado por el controlador de MongoDB; sin consulta de prueba' },
                { id: 'sql', nombre: 'SQL Server', estado: !datos.sql.length ? 'sin_conexiones' : datos.sql.every(p => p.estado === 'disponible') ? 'disponible' : datos.sql.some(p => p.estado === 'error' || p.estado === 'desconectado') ? 'error' : 'conectando', detalle: 'Estado de los pools abiertos; sin consultas de prueba', conexiones: datos.sql },
                { id: 'sendgrid', nombre: 'SendGrid', ...datos.sendgrid },
                { id: 'newrelic', nombre: 'New Relic', ...datos.newrelic },
                proceso('watcher', 'Sincronizacion de rechazos', datos.watcher),
                proceso('limpieza', 'Limpieza de auditoria', datos.limpieza),
            ],
        };
    }
}
