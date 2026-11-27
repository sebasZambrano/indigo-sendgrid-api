import sql from 'mssql';
import { INDIGO_CONFIG } from '../env/env.js';

const { sqlServer } = INDIGO_CONFIG;

if (!sqlServer.server) {
    throw new Error('Falta SQL_SERVER en el .env');
}

// Autenticacion con Microsoft Entra ID
// - azure-active-directory-default: usa DefaultAzureCredential
//   (local: `az login` / VS Code; en Azure: Managed Identity)
// - azure-active-directory-service-principal-secret: App Registration con secreto
const autenticacion = () => {
    if (sqlServer.authType === 'azure-active-directory-service-principal-secret') {
        return {
            type: sqlServer.authType,
            options: {
                clientId: sqlServer.clientId,
                clientSecret: sqlServer.clientSecret,
                tenantId: sqlServer.tenantId,
            },
        };
    }

    return {
        type: 'azure-active-directory-default',
        // clientId solo se usa con una Managed Identity asignada por el usuario
        options: sqlServer.clientId ? { clientId: sqlServer.clientId } : {},
    };
};

const crearConfig = (database) => ({
    server: sqlServer.server,
    database,
    authentication: autenticacion(),
    options: {
        encrypt: true,
        trustServerCertificate: false,
    },
    pool: {
        max: sqlServer.poolMax,
        min: 0,
        idleTimeoutMillis: 30000,
    },
    connectionTimeout: 30000,
    // Tiempo maximo por consulta; sin SQL_REQUEST_TIMEOUT_MS se usa el de mssql (15000 ms)
    ...(sqlServer.requestTimeoutMs && { requestTimeout: sqlServer.requestTimeoutMs }),
});

// Un pool por base de datos, creado la primera vez que se pide
const pools = new Map();
const estadosPools = new Map();
export const estadoPoolsSql = () => [...estadosPools.entries()].map(([baseDatos, dato]) => ({
    baseDatos, estado: dato.pool ? (dato.pool.connected ? 'disponible' : 'desconectado') : dato.estado,
}));

// Devuelve el pool de la base indicada (las bases se configuran en Mongo: coleccion basesauditoria)
export const getPool = (database) => {
    if (!/^[A-Za-z0-9_-]+$/.test(database ?? '')) {
        return Promise.reject(new Error(`Nombre de base invalido: "${database ?? ''}"`));
    }

    if (!pools.has(database)) {
        estadosPools.set(database, { estado: 'conectando' });
        const pool = new sql.ConnectionPool(crearConfig(database)).connect().then(conexion => {
            estadosPools.set(database, { pool: conexion });
            return conexion;
        }).catch((err) => {
            estadosPools.set(database, { estado: 'error' });
            pools.delete(database);
            throw err;
        });
        pools.set(database, pool);
    }
    return pools.get(database);
};

export { sql };
