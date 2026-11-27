import dotenv from "dotenv";
dotenv.config();

// Configuración de Wompi (usa tus llaves del panel)
export const INDIGO_CONFIG = {
  // Archivo de entrada con el que arranca el backend (ej. index.js)
  arranque: process.env.INICIALIZACION_DEL_BACKEND,
  UrlProduction: process.env.PUBLIC_BASE_URL,
  Colas: process.env.COLA,
  magicaSecret: process.env.PRIMARYKEY,
  Port: process.env.PORT,
  sendgridApiKey: process.env.SENDGRID_API_KEY,
  auth: {
    // Secreto para cifrar el JWT (JWE); minimo 32 caracteres
    jwtSecret: process.env.JWT_SECRET,
    // Vigencia del token, ej. '8h', '30m'
    jwtExpira: process.env.VIGENCIA,
  },
  mongo: {
    uri: process.env.MONGOURI,
    dbName: process.env.BDNAME,
    // Opcional. Servidores DNS para resolver mongodb+srv:// (separados por comas, ej. 8.8.8.8,1.1.1.1)
    dns: (process.env.MONGO_DNS || '')
      .split(',')
      .map((servidor) => servidor.trim())
      .filter(Boolean),
  },
  sqlServer: {
    server: process.env.SQL_SERVER,
    authType: process.env.SQL_AUTH_TYPE || 'azure-active-directory-default',
    clientId: process.env.AZURE_CLIENT_ID,
    clientSecret: process.env.AZURE_CLIENT_SECRET,
    tenantId: process.env.AZURE_TENANT_ID,
    // Opcional. Tiempo maximo por consulta SQL en ms (por defecto el de mssql: 15000)
    requestTimeoutMs: Number(process.env.SQL_REQUEST_TIMEOUT_MS) || undefined,
    // Opcional. Conexiones simultaneas por base (por defecto 10)
    poolMax: Number(process.env.SQL_POOL_MAX) || 10,
  },
  // Procesos en paralelo (opcionales): cuantas bases se atienden a la vez
  concurrencia: {
    // Sincronizacion SendGrid -> Mongo (cada base consulta la API de SendGrid; mas alto puede dar 429)
    sincronizacion: Number(process.env.SYNC_CONCURRENCIA) || 3,
    // Consulta de notificaciones (dbo.spConsultarNotificacionesFactura en cada base)
    notificaciones: Number(process.env.NOTIFICACIONES_CONCURRENCIA) || 5,
  },
  // Watcher de reenvios de notificaciones (opcionales): cada cuanto revisa y cuanto espera antes de
  // dar por no confirmado un reenvio
  reenvios: {
    cadaMinutos: Number(process.env.REENVIOS_CADA_MINUTOS) || 5,
    horasMaximas: Number(process.env.REENVIOS_HORAS_MAXIMAS) || 24,
  },
  // Las bases a auditar, su fecha inicial y la programacion del watcher se configuran en Mongo
  // desde el frontend (colecciones basesauditoria y configuracionsitio)
  // New Relic: solo recibe los rechazos de SendGrid como eventos (Event API); sin APM
  newRelic: {
    enabled: (process.env.NEW_RELIC_ENABLED || 'true').toLowerCase() !== 'false',
    // License key (INGEST - LICENSE) o Insert key; una User key (NRAK-) no sirve para enviar eventos
    apiKey: process.env.APIKEY_NEW_RELIC,
    // Id de la key en el panel de New Relic (solo referencia; la Event API no lo usa)
    keyId: process.env.KEY_ID,
    // Account ID de New Relic
    account: process.env.ACCOUNT,
    // Opcional: 'EU' si la cuenta esta en la region de Europa (por defecto US)
    region: (process.env.NEW_RELIC_REGION || 'US').toUpperCase(),
  },

};
