import { ISesionEscritura } from '../interfaces/sesionEscritura.js';
export function exigirSesion(session) {
    if (!session || session.hasEnded) throw new Error('La escritura requiere una ClientSession activa');
}
export class SesionEscritura extends ISesionEscritura {
    constructor(conexion) { super(); this.conexion = conexion; }
    async ejecutar(operacion) {
        const session = await this.conexion.startSession();
        try {
            return await session.withTransaction(() => operacion(session));
        } finally {
            await session.endSession();
        }
    }
}
