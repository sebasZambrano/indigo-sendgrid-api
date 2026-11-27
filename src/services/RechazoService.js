import { solicitudInvalida } from '../core/errores.js';
import { transaccion } from '../core/transaccion.js';

const POR_PAGINA = 5;
// Tope de filas por exportacion: el Excel/PDF se arma en el navegador
export const MAX_EXPORTAR = 50000;

// Consulta, exportacion y duplicados de los rechazos guardados en MongoDB
export default class RechazoService {
    constructor({ rechazos, bases, newRelicEnviados }) {
        this.rechazos = rechazos;
        this.bases = bases;
        this.newRelicEnviados = newRelicEnviados;
    }

    // Paginado. totales cuenta por estado sin el filtro de estado (si respeta empresa, facturas y
    // fechas), para que el frontend muestre todos los estados como filtros aunque haya uno elegido.
    // total si usa el filtro completo.
    async consultar({ pagina = 1, porPagina = POR_PAGINA, ...filtros }) {
        const sinEstado = { ...filtros, estados: [], pendientes: false };
        const [empresas, registros, total, porEstado, pendientes] = await Promise.all([
            filtros.nits?.length ? this.bases.buscarPorNits(filtros.nits) : [],
            this.rechazos.consultarPagina(filtros, { pagina, porPagina }),
            this.rechazos.contar(filtros),
            this.rechazos.totalesPorEstado(sinEstado),
            this.rechazos.contar({ ...sinEstado, pendientes: true }),
        ]);

        return {
            empresas: empresas.map(({ nit, nombre, baseDatos }) => ({ nit, nombre, baseDatos })),
            // Por estado, mas 'pendientes' (deferred sin resolver)
            totales: { ...porEstado, pendientes },
            total,
            pagina,
            porPagina,
            registros,
        };
    }

    // Todos los rechazos del filtro (sin paginacion), hasta MAX_EXPORTAR
    async exportar(filtros) {
        const registros = [];
        for await (const r of this.rechazos.recorrer(filtros)) {
            if (registros.length === MAX_EXPORTAR) {
                throw solicitudInvalida(`La busqueda tiene mas de ${MAX_EXPORTAR} rechazos; acote los filtros para exportar`);
            }
            registros.push(r);
        }
        return registros;
    }

    // Duplicados ya guardados (de antes de que la sincronizacion los filtrara): mismo NIT, factura,
    // destinatario y estado. Se conserva el primero (el envio mas antiguo) de cada grupo.
    async contarDuplicados() {
        const grupos = await this.rechazos.gruposDuplicados();
        return { grupos: grupos.length, duplicados: grupos.reduce((s, g) => s + g.total - 1, 0) };
    }

    async eliminarDuplicados() {
        // Lecturas antes de la transaccion
        const enviados = await this.rechazos.todosParesEnviadosNewRelic();

        const { grupos, eliminados } = await transaccion(async (session) => {
            // La memoria de la regla de New Relic guarda los destinatarios ya reportados antes de borrar
            await this.newRelicEnviados.recordar(enviados, { session });
            // Correos guardados antes de normalizar: a minusculas, igual que los nuevos
            await this.rechazos.correosAMinusculas({ session });

            const duplicados = await this.rechazos.gruposDuplicados({ session });
            const ids = duplicados.flatMap((g) => g.ids.slice(1));
            return { grupos: duplicados.length, eliminados: await this.rechazos.eliminarPorIds(ids, { session }) };
        });

        console.log(`🧹 Duplicados de auditoría: ${eliminados} eliminado(s) en ${grupos} grupo(s)`);
        return { grupos, eliminados };
    }
}
