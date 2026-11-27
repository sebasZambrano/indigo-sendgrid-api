import IEstadoServiciosRepository from '../interfaces/IEstadoServiciosRepository.js';
// Las fuentes se inyectan para evitar consultas y facilitar pruebas sin bases de datos.
export default class EstadoServiciosRepository extends IEstadoServiciosRepository {
    constructor(fuentes) { super(); this.fuentes = fuentes; }
    async obtener() {
        const f = this.fuentes;
        return {
            newrelic: f.newrelic(), mongo: f.mongo(), sql: f.sql(), watcher: f.watcher(), limpieza: f.limpieza(),
            configuracion: f.configuracion(), uptime: f.uptime(), sendgrid: await f.sendgrid(),
        };
    }
}
