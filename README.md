# server-bus · backend

API en Node.js + Express para consultar el estado de entrega de los correos de facturación electrónica enviados por **SendGrid**, con conexión a **Azure SQL** autenticada por **Microsoft Entra ID**.

## Información general

- **Desarrollado por:** IndiGO Tech
- **Autores:**
  - Juan Diego Sánchez R. — [dsanchez@indigo.tech](mailto:dsanchez@indigo.tech)
- **Fecha:** 22 de octubre de 2026

## Funcionamiento

```
Cliente (Postman / frontend)
        │  POST /api/sendgrid/...
        ▼
  Backend Express ──────► SendGrid Email Logs API (POST https://api.sendgrid.com/v3/logs)
        │
        └── Pool de conexión ──► Azure SQL (Entra ID)
```

1. Al arrancar, el backend se conecta a **MongoDB**, que es obligatoria: guarda los usuarios, las rutas, la configuración de bases y los rechazos de la auditoría. Si Mongo falla, el proceso termina. Después abre una conexión a **cada base SQL activa** de la configuración (una base por cliente, cada una con su empresa en `dbo.INEMPRESU`); si alguna falla, lo informa y sigue.
2. Con al menos una conexión lista, levanta el servidor HTTP (Express + Socket.io) en el `PORT` configurado.
3. Las rutas `/facturas` y `/logs` consultan SendGrid en tiempo real y no guardan nada.
4. La **auditoría** guarda en MongoDB los correos no entregados de cada empresa. De SQL solo lee la empresa, con `dbo.spAuditResponseSendEmpresa`. Se dispara manualmente desde el frontend o con un endpoint, y el **watcher** la ejecuta según la programación configurada en el frontend (*Eventos de rechazos > Programación*), enviando además los rechazos a New Relic.

### Facturas en SendGrid

Los correos de factura usan el asunto estándar DIAN, separado por `;`:

```
801000713;ONCOLOGOS  DEL OCCIDENTE SAS;CS310692;01;ONCOLOGOS  DEL OCCIDENTE SAS
   NIT    │       Razón social        │ Factura │Tipo│     Nombre comercial
```

SendGrid solo permite `LIKE` con `%` **al final** del patrón: no acepta `%` al inicio, `%` en medio, `_` ni `CONTAINS`. Por eso, para buscar una factura, el endpoint `/facturas`:

1. Busca un correo del NIT (`subject LIKE 'NIT;%'`) para obtener la razón social exacta.
2. Filtra por el prefijo completo: `subject LIKE 'NIT;RAZON SOCIAL;FACTURA;%'`.

> La razón social se toma del correo más reciente del NIT. Si un cliente la cambió, las facturas que usaban el nombre anterior no aparecerán.

## Requisitos

- **Node.js 22+**: se usa el `fetch` nativo.
- **Azure CLI** (`az`), para autenticarse en Azure SQL en local.
- Un usuario de Microsoft Entra con acceso a la base de datos.
- Una API key de SendGrid con permiso de lectura de Email Activity.

## Instalación

```bash
cd backend
npm install
cp .env.example .env   # luego llena los valores
```

## Configuración (`.env`)

| Variable | Descripción |
|---|---|
| `INICIALIZACION_DEL_BACKEND` | **Obligatoria.** Archivo de entrada con el que arranca el backend (ej. `index.js`) |
| `PUBLIC_BASE_URL` | URL base que se muestra en consola al arrancar (ej. `http://localhost:`) |
| `PORT` | Puerto HTTP (ej. `8080`) |
| `SENDGRID_API_KEY` | API key de SendGrid |
| `JWT_SECRET` | Clave para cifrar el token de sesión (JWE). Mínimo 32 caracteres; genérala con `node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"` |
| `VIGENCIA` | Vigencia del token y de la cookie de sesión, ej. `8h` o `30m` |
| `MONGOURI` | Cadena de conexión de MongoDB (usuarios / inicio de sesión) |
| `BDNAME` | Nombre de la base de MongoDB |
| `MONGO_DNS` | Opcional. Servidores DNS separados por comas (ej. `8.8.8.8,1.1.1.1`) para resolver `mongodb+srv://`. Úsalo si aparece `querySrv ECONNREFUSED` |
| `SYNC_CONCURRENCIA` | Opcional. Bases que se sincronizan con SendGrid a la vez (por defecto `3`). Más alto puede dar 429 de SendGrid |
| `NOTIFICACIONES_CONCURRENCIA` | Opcional. Bases en las que se ejecuta el SP de notificaciones a la vez (por defecto `5`) |
| `SQL_POOL_MAX` | Opcional. Conexiones simultáneas por base de Azure SQL (por defecto `10`) |
| `SQL_REQUEST_TIMEOUT_MS` | Opcional. Tiempo máximo por consulta SQL en ms (por defecto `15000`) |
| `SQL_SERVER` | Servidor Azure SQL (`xxx.database.windows.net`). Las bases de clientes y su fecha inicial de auditoría ya no van en el `.env`: se configuran en el frontend (ver [Auditoría de rechazos](#auditoría-de-rechazos)) |
| `SQL_AUTH_TYPE` | Opcional. `azure-active-directory-default` (por defecto) o `azure-active-directory-service-principal-secret` |
| `AZURE_CLIENT_ID` | Opcional. Managed Identity asignada por el usuario, o Service Principal |
| `AZURE_CLIENT_SECRET` | Solo con Service Principal |
| `AZURE_TENANT_ID` | Solo con Service Principal |
| `APIKEY_NEW_RELIC` | Opcional. License key (INGEST - LICENSE) o Insert key de New Relic para enviar los rechazos. Una User key (`NRAK-`) no sirve |
| `KEY_ID` | Opcional. Id de esa key en New Relic (solo referencia) |
| `ACCOUNT` | Account ID numérico de New Relic |
| `NEW_RELIC_REGION` | Opcional. `US` (por defecto) o `EU` |
| `PRIMARYKEY` / `COLA` | Solo si se usan los ejemplos de Azure Service Bus |

> ⚠️ El `.env` contiene secretos y está en `.gitignore`. Nunca lo subas al repositorio; comparte solo el `.env.example`.

### Autenticación con Entra ID

Con `SQL_AUTH_TYPE=azure-active-directory-default` se usa `DefaultAzureCredential`:

- **En local:** usa la sesión de Azure CLI. Ejecuta antes `az login`.
- **En Azure** (App Service, VM, Container Apps): usa la **Managed Identity** del recurso. No hace falta guardar contraseñas.

Para que funcione, en Azure deben cumplirse estas condiciones:

1. El servidor SQL tiene un **administrador de Microsoft Entra** configurado.
2. El usuario o la identidad existe en la base de datos. Lo crea el admin de Entra:
   ```sql
   CREATE USER [usuario@dominio.com] FROM EXTERNAL PROVIDER;  -- o el nombre de la Managed Identity
   ALTER ROLE db_datareader ADD MEMBER [usuario@dominio.com];
   ALTER ROLE db_datawriter ADD MEMBER [usuario@dominio.com];
   ```
3. La IP desde la que te conectas está permitida en el **firewall** del servidor SQL.

## Arranque

```bash
az login          # solo en local, una vez
npm run dev       # desarrollo: node --watch, reinicia al cambiar código o .env
npm start         # producción: node
```

Salida esperada:

```
✅ Conectado a MongoDB: <BDNAME>
✅ Conectado a SQL Server: INDIGO545
🚀 Servidor en http://localhost:8080
```

Los dos comandos ejecutan `arranque.js`, que carga el archivo indicado en `INICIALIZACION_DEL_BACKEND`. Si la variable está vacía o el archivo no existe, se detiene con un mensaje claro.

El auto-reinicio de `npm run dev` lo hace Node.js (`node --watch`), sin dependencias extra. Vigila `arranque.js`, `index.js`, `src/` y `.env`. Para forzar un reinicio, detén el proceso con Ctrl+C y vuelve a ejecutar `npm run dev`. En PowerShell usa `npm.cmd run dev`.

## Endpoints

### Autenticación

La sesión viaja en la cookie **`sesion`**. Todas las rutas `/api/sendgrid/*` la exigen; sin cookie, o con un token inválido o vencido, responden **401**.

- **Token:** es un **JWT cifrado (JWE, `dir` + `A256GCM`)**, codificado en base64url. Su contenido no se puede leer sin `JWT_SECRET`, y cualquier alteración hace que se rechace.
- **Cookie:** es `HttpOnly`, así que JavaScript no la puede leer y un XSS no puede robarla. También es `SameSite=Strict`, por lo que no se envía desde otros sitios (protección CSRF), y tiene `Path=/api`. En producción (`NODE_ENV=production`) además es `Secure`, solo HTTPS. Vence al mismo tiempo que el token (`VIGENCIA`).
- **Postman:** guarda la cookie automáticamente después del login; no hace falta copiar ningún token.

Los usuarios están en la colección `usuarios` de MongoDB (`correo` y `contrasena`). La contraseña se guarda con hash bcrypt y nunca se devuelve en las respuestas.

Los usuarios los crea un usuario con sesión iniciada, de dos formas: desde la pantalla **Crear cuenta** del frontend o con [`POST /api/auth/registro`](#post-apiauthregistro).

> No insertes usuarios a mano en Compass: la contraseña quedaría en texto plano y el login no funcionaría.

#### `POST /api/auth/login`

```json
{ "correo": "correo@indigo.tech", "contrasena": "ClaveSegura123" }
```

Si las credenciales son correctas, guarda la cookie `sesion` y responde (el token **no** va en el body):

```json
{ "usuario": { "id": "...", "correo": "correo@indigo.tech" }, "expiraEn": "2026-10-22T22:00:00.000Z" }
```

Si el correo no existe o la contraseña no coincide, responde **401** `Correo o contraseña incorrectos`.

#### `POST /api/auth/registro`

Crea un usuario. **Requiere sesión** (cookie `sesion` con el token): solo un usuario autenticado puede crear otros. No cambia la sesión de quien lo crea.

Única excepción: si la colección `usuarios` está vacía, el primer usuario se puede crear sin sesión, para no dejar el sistema sin acceso.

```json
{ "correo": "correo@indigo.tech", "contrasena": "ClaveSegura123" }
```

| Código | Causa |
|---|---|
| `201` | Usuario creado: `{ "usuario": { "id": "...", "correo": "..." } }` |
| `400` | Correo inválido, o contraseña de menos de 8 caracteres |
| `401` | No hay sesión, o la sesión venció o es inválida |
| `409` | Ya existe un usuario con ese correo |

En el frontend, la ruta `/registro` (pantalla **Crear cuenta**) debe ser `PRIVADA`. El login solo muestra el enlace "Regístrate" si esa ruta no es privada.

#### `GET /api/auth/sesion`

Devuelve `{ "usuario": { ... } }` si la cookie es válida, o **401** si no lo es. El frontend lo usa al cargar para saber si ya hay una sesión.

#### `POST /api/auth/logout`

Borra la cookie `sesion` y responde **204**.

### Ids ofuscados

Los ids de MongoDB (`ObjectId`) **nunca** salen tal cual en las respuestas: rutas, tipos de acceso, bases de auditoría, rechazos, usuario y página de inicio. Cada id se cifra con AES-256 y se envía como un texto opaco de 22 caracteres, ej. `34VwvySYjYxMbU6lfwS0fg` ([src/auth/ids.js](src/auth/ids.js)).

- **Determinista:** el mismo id siempre da el mismo texto, así que el frontend lo usa igual que antes, ej. en `PUT /api/rutas/:id`.
- **Al recibirlo** (`:id` en la URL, `accessType`, `rutaInicio`) el backend lo descifra y verifica una marca interna. Un id alterado o un `ObjectId` real enviado directamente responde **400** `Id invalido`.
- **La clave** se deriva de `JWT_SECRET`. Si cambias `JWT_SECRET`, cambian todos los ids ofuscados y se cierran las sesiones; basta con recargar el frontend.
- `sgMessageId` no se ofusca: es el id de SendGrid y sirve para rastrear el correo en su panel.

### Rutas dinámicas del frontend

Las rutas del frontend se configuran en MongoDB, en dos colecciones. Al arrancar, el backend las crea con datos iniciales si no existen.

**`accesstype`**: catálogo de tipos de acceso.

| `codigo` | Quién entra |
|---|---|
| `PUBLICA` | Todos, con o sin sesión |
| `PRIVADA` | Solo con sesión; sin sesión redirige al login |
| `SOLO_INVITADO` | Solo sin sesión (login, registro); con sesión redirige al inicio |

**`rutasseguridad`**: una fila por ruta, con estos campos:

| Campo | Descripción |
|---|---|
| `path` | Ruta del frontend, ej. `/facturas`. **Único**; se guarda en minúsculas y sin `/` final, así `/Facturas/` cuenta igual que `/facturas` |
| `componente` | Nombre del componente registrado en `frontend/app-sendgrid/src/rutas/componentes.ts`. **Único**: un componente por ruta |
| `titulo` | Texto del menú. Las rutas privadas con título aparecen en la barra superior |
| `accessType` | Referencia al catálogo `accesstype` |
| `orden` | **Automático y consecutivo (1, 2, 3…)**. Una ruta nueva va al final; se reordena con `PATCH /api/rutas/:id/orden`; al eliminar se cierran los huecos |
| `activo` | Las rutas inactivas no se publican |
| `roles` | Códigos de rol que pueden ver **y ejecutar** la vista (casilla *Restringir por roles*). Vacío significa sin restricción de rol. Aplica a rutas **públicas y privadas**, no a las de solo invitado. Quien tiene la acción `rutas.administrar` pasa siempre, para no quedar sin acceso a la configuración |

**Quién puede ver y ejecutar cada vista** (regla en `src/rutas/accesoRoles.js`):

| Tipo de acceso | Sin roles | Con roles |
|---|---|---|
| Pública | La ve cualquiera. Ejecutar exige sesión y la **acción** del rol | Pide sesión. La ven y ejecutan solo usuarios con uno de esos roles **y** la acción |
| Privada | La ve cualquier usuario con sesión. Ejecutar exige la **acción** | La ven y ejecutan solo usuarios con uno de esos roles **y** la acción |
| Solo invitado | Los roles no aplican | Los roles no aplican |

Al ejecutar, el backend valida el rol de la vista con `exigirRolDeVista` (en `src/middlewares/exigirRolDeVista.js`), además de la acción. Por eso una vista oculta tampoco se puede usar llamando la API directamente. Si el rol no corresponde, responde **403** `Tu rol no tiene acceso a la vista "…"`.

| API | Vista que valida |
|---|---|
| `/api/sendgrid/*` | `Facturas` |
| `/api/sendgrid/auditoria/*` | `Auditoria` |
| `/api/notificaciones/*` | `NotificacionesFactura` |
| `/api/servicios` | `EstadoServicios` |

Rutas iniciales: `/login` (Login), `/registro` (Registro), `/facturas` (Facturas) y `/configuracion/rutas` (ConfiguracionRutas).

| Endpoint | Sesión | Descripción |
|---|---|---|
| `GET /api/rutas` | No | Rutas activas. El frontend las pide al cargar y otra vez al iniciar o cerrar sesión. **Con sesión**, oculta las rutas privadas cuyos `roles` no incluyen ninguno del usuario. **Sin sesión**, devuelve todas, para que una ruta privada redirija al login |
| `GET /api/rutas/todas` | Sí | Todas las rutas, incluidas las inactivas |
| `GET /api/rutas/roles` | Sí (`rutas.administrar`) | Roles que se pueden asignar a una ruta: `{ roles: [{ codigo, nombre }] }` |
| `POST /api/rutas` | Sí | Crea una ruta al final del orden: `{ path, componente, titulo?, accessType, activo? }`. **409** si el path o el componente ya existen |
| `PUT /api/rutas/:id` | Sí | Edita una ruta; el orden no cambia |
| `PATCH /api/rutas/:id/orden` | Sí | `{ "direccion": "arriba" \| "abajo" }`: intercambia la ruta con la vecina |
| `DELETE /api/rutas/:id` | Sí | Elimina una ruta y renumera el orden |
| `GET /api/catalogos/accesstype` | Sí | Catálogo de tipos de acceso |

> El tipo de acceso controla solo la **navegación** del frontend. Los datos los protege el backend: aunque una ruta se configure como `PUBLICA`, `/api/sendgrid/*` sigue exigiendo sesión.

### Logo y página de inicio

Se configura en el frontend, en la pantalla **Rutas**, y se guarda en MongoDB (colección `configuracionsitio`). Se muestra en la barra superior, en el inicio de sesión y como ícono de la pestaña del navegador.

| Endpoint | Sesión | Descripción |
|---|---|---|
| `GET /api/configuracion/sitio` | No | `{ logo: { tipo, actualizado } | null, rutaInicio: id | null }` |
| `GET /api/configuracion/logo` | No | La imagen; con caché de 1 día (el frontend agrega `?v=<actualizado>` para refrescarla) |
| `PUT /api/configuracion/logo` | Sí | Body: la imagen en binario con `Content-Type` `image/png`, `image/jpeg` o `image/webp`. Máximo 512 KB. Se verifica la firma del archivo. No se acepta SVG porque puede llevar scripts |
| `DELETE /api/configuracion/logo` | Sí | Quita el logo |
| `PUT /api/configuracion/inicio` | Sí | `{ "rutaInicio": "<id de ruta>" | null }`: página a la que se va después de iniciar sesión. Debe ser una ruta `PRIVADA`. Con `null` (o si la ruta se borra o desactiva) se usa la primera ruta privada por orden |

Si alguien abrió una página protegida sin sesión, después del login vuelve a esa página y no a la de inicio.

### `POST /api/sendgrid/facturas`

Busca los envíos de facturas de uno o varios NIT y, opcionalmente, de una o varias facturas. Hace una consulta a SendGrid por cada combinación NIT/factura, en serie, y junta los resultados del más reciente al más antiguo.

| Campo | Obligatorio | Descripción |
|---|---|---|
| `nits` | Sí | Lista de NIT (máximo 20). También acepta `nit` con un solo valor |
| `facturas` | No | Lista de facturas (máximo 50; letras, números, `-`). También acepta `factura`. Sin ellas, devuelve todo lo de cada NIT |
| `limit` | No | 1–1000 por consulta a SendGrid, por defecto 100 |

```json
{ "nits": ["801000713"], "facturas": ["CS310692", "QC231168"] }
```

Respuesta:

```json
{
  "messages": [
    {
      "from_email": "facturacionelectronica@indigo.tech",
      "sg_message_id": "okFTBaykR9-OFz2mab3cZw.recvd-...",
      "subject": "801000713;ONCOLOGOS  DEL OCCIDENTE SAS;CS310692;01;ONCOLOGOS  DEL OCCIDENTE SAS",
      "to_email": "recepcionfecm@fe.keralty.com",
      "reason": "250 2.0.0 Ok: queued as 4j91Bd2x5qz7c4Vl",
      "status": "delivered",
      "sg_message_id_created_at": "2026-10-21T20:30:48Z"
    }
  ]
}
```

Si no hay resultados, devuelve `{ "messages": [] }`. `sg_message_id_created_at` está en UTC; para la hora de Colombia, resta 5 horas.

Antes de consultar SendGrid, el endpoint verifica que cada NIT sea de alguna base configurada en la auditoría (colección `basesauditoria`). Si alguno no lo es, responde **404** con los faltantes. La respuesta incluye las empresas:

```json
{ "empresas": [{ "nit": "801000713", "digitoVerificacion": "1", "nombre": "...", "baseDatos": "INDIGO545" }], "messages": [ ... ] }
```

### `POST /api/sendgrid/logs`

Consulta libre con la sintaxis de SendGrid.

| Campo | Obligatorio | Descripción |
|---|---|---|
| `query` | Sí | Filtro de SendGrid; distingue mayúsculas y minúsculas |
| `limit` | No | 1–1000, por defecto 10 |

```json
{ "query": "to_email = \"alguien@dominio.com\" AND status IN ('bounced', 'blocked')", "limit": 50 }
```

Otros ejemplos:

```text
subject LIKE '801000713;%'                         -- todo lo de un NIT
status IN ('bounced', 'blocked', 'dropped')        -- correos no entregados
from_email = "facturacionelectronica@indigo.tech"
```

> `status` solo acepta `IN (...)`; el operador `=` devuelve error.

### Códigos de respuesta

| Código | Causa |
|---|---|
| `200` | OK |
| `400` | Body inválido: falta `query` o `nit`, o `limit` está fuera de rango |
| `401` / `403` | SendGrid rechazó la API key o le falta permiso |
| `500` | `SENDGRID_API_KEY` no está configurada, o hubo un error inesperado |

## Estados de SendGrid

| Status | Significado | ¿Entregado? |
|---|---|---|
| `processed` | SendGrid lo recibió y lo está procesando | En curso |
| `delivered` | El servidor del destinatario lo aceptó | ✅ |
| `deferred` | Rechazo **temporal** del destinatario. SendGrid reintenta hasta 72 h | ⏳ |
| `bounced` | Rechazo **permanente**, por ejemplo una cuenta que no existe (`550 5.1.1`) | ❌ |
| `blocked` | Bloqueado por el destinatario: buzón lleno, políticas, spam | ❌ |
| `dropped` | SendGrid no lo envió porque la dirección está en su lista de supresión | ❌ |

## Auditoría de rechazos

Se reparte entre dos bases de datos:

- **Azure SQL:** solo aporta la empresa de cada base (NIT, DV y nombre de `dbo.INEMPRESU`), mediante el procedimiento `dbo.spAuditResponseSendEmpresa`.
- **MongoDB:** guarda la configuración de bases (`basesauditoria`) y los rechazos (`auditresponsesend`).

### Instalación

En **cada** base de cliente, ejecuta [`sql/spAuditResponseSend.sql`](sql/spAuditResponseSend.sql). Crea o actualiza (`CREATE OR ALTER`) `dbo.spAuditResponseSendEmpresa`, que devuelve solo `nit`, `digitoVerificacion` y `nombre`, porque `INEMPRESU` también guarda secretos y logos.

Después, agrega la base desde el frontend: **Eventos de rechazos > Bases**.

### Configuración de bases (`basesauditoria`)

Reemplaza a `SQL_DATABASES` y `FECHAINITIAL`. Hay un documento por base:

| Campo | Descripción |
|---|---|
| `baseDatos` | Nombre de la base en `SQL_SERVER` (único, en mayúsculas) |
| `nit`, `digitoVerificacion`, `nombre` | Empresa leída con `spAuditResponseSendEmpresa`. Se lee al guardar y se refresca en cada sincronización. El NIT es único |
| `fechaInicial` | Desde qué día se auditan los envíos (`YYYY-MM-DD`, hora Colombia). El frontend permite hasta 29 días atrás, porque SendGrid solo guarda 30; si una fecha guardada queda más antigua, la sincronización busca desde hace 30 días |
| `activo` | Las inactivas no entran cuando se sincronizan todas las bases |
| `ultimaSincronizacion`, `ultimoError` | Resultado de la última corrida |

Al guardar, el backend se conecta a la base y ejecuta el procedimiento. Si no puede, responde **400** y no guarda. Si quitas una base, los rechazos ya guardados se conservan.

| Endpoint | Descripción |
|---|---|
| `GET /api/sendgrid/auditoria/bases` | Lista las bases |
| `POST /api/sendgrid/auditoria/bases` | `{ baseDatos, fechaInicial, activo? }`. **409** si la base o el NIT ya están configurados |
| `PUT /api/sendgrid/auditoria/bases/:id` | Edita una base |
| `DELETE /api/sendgrid/auditoria/bases/:id` | Quita una base |

Al arrancar, el backend abre los pools de las bases activas. Si alguna falla, lo informa y sigue.

### `POST /api/sendgrid/auditoria`

Consulta los rechazos guardados en Mongo, paginados. Las listas vacías no filtran.

| Campo | Descripción |
|---|---|
| `nits` | Lista de NIT. Vacía = todas las empresas |
| `facturas` | Lista de facturas |
| `estados` | Lista con `deferred`, `bounced`, `blocked` y/o `dropped` |
| `pendientes` | `true`: incluye los `deferred` que aún no se sabe en qué terminaron (se suma a `estados` con OR) |
| `desde`, `hasta` | `YYYY-MM-DD`, hora Colombia, inclusive |
| `pagina` | Desde 1, por defecto 1 |
| `porPagina` | 1–100, por defecto 5 |

Responde `{ empresas, totales: { deferred: n, ... }, total, pagina, porPagina, registros: [...] }`. Los registros van del más reciente al más antiguo; `total` y `totales` cuentan todo lo filtrado.

### `POST /api/sendgrid/auditoria/exportar`

Mismos filtros, sin paginación. Devuelve `{ registros: [...] }` con **todos** los rechazos de la búsqueda (máximo 50 000; si hay más, responde **400** para que se acoten los filtros). El frontend arma con ellos el **Excel (.xlsx)** o el **PDF**.

### `POST /api/sendgrid/auditoria/sincronizar`

Trae de SendGrid los correos en estado `deferred`, `bounced`, `blocked` o `dropped` y los guarda en Mongo.

```json
{ "nits": ["801000713"] }
```

Sin `nits`, sincroniza todas las bases activas. Respuesta por base:

```json
{
  "resultados": [
    {
      "baseDatos": "INDIGO545", "nit": "801000713", "desde": "2026-10-21T05:00:00.000Z",
      "leidosSendGrid": 1500, "insertados": 1500, "actualizados": 0,
      "deferredResueltos": 0, "deferredPendientes": 0
    }
  ]
}
```

Si una base falla, su resultado trae `error` (también queda en `ultimoError`) y las demás bases continúan. El watcher también la ejecuta según su programación.

**Concurrencia:** las sincronizaciones no se bloquean entre sí.
- Las bases se sincronizan en paralelo, hasta `SYNC_CONCURRENCIA` a la vez.
- Varias sincronizaciones de **empresas distintas** corren al mismo tiempo.
- Si se pide una base que **ya se está sincronizando** (por ejemplo, por el watcher y por un usuario), la segunda petición espera esa misma ejecución y recibe su resultado. No hay **409** ni trabajo repetido.
- Mientras se sincroniza, las consultas, filtros y exportaciones siguen funcionando.

### Qué guarda (`auditresponsesend`)

Hay un documento por **(mensaje, estado)**: el índice único es `sgMessageId + estado`. El asunto DIAN se separa en `nit`, `razonSocial`, `factura` y `tipoDocumento`. Además se guardan `baseDatos`, el `reason`, el `codigoSmtp` extraído de él (ej. `550 5.1.1`) y la `fechaEnvio`. Todas las fechas están en UTC.

### Sin duplicados

Una misma **empresa (NIT) + factura + destinatario + estado** se guarda **una sola vez**: el primer envío. Si la factura se reenvió varias veces al mismo correo y se bloqueó cada vez, queda un solo `blocked`. Otro estado del mismo correo y factura, por ejemplo un `bounced`, sí se guarda. Los correos sin factura en el asunto cuentan por mensaje. El resultado de la sincronización trae `duplicadosOmitidos`.

Los duplicados guardados antes de esta regla se ven y se eliminan en *Eventos de rechazos > Programación*:

| Endpoint | Descripción |
|---|---|
| `GET /api/sendgrid/auditoria/duplicados` | `{ grupos, duplicados }` |
| `POST /api/sendgrid/auditoria/duplicados/eliminar` | Deja el primer envío de cada grupo y pasa los correos a minúsculas. Antes guarda en `newrelicenviados` los destinatarios ya reportados, para no reenviarlos. No se puede deshacer |

### Reglas de SendGrid aplicadas

| Estado | `tipoFalla` | `esFinal` | Regla |
|---|---|---|---|
| `deferred` | `TEMPORAL` | `false` | SendGrid reintenta hasta 72 h. Puede terminar en `delivered`, `bounced` o `dropped` |
| `bounced` | `PERMANENTE` | `true` | No se reintenta. La dirección pasa a supresión, así que los siguientes envíos quedarán `dropped` |
| `blocked` | `BLOQUEO` | `true` | No se reintenta, pero la dirección **no** queda suprimida: los siguientes envíos se intentan |
| `dropped` | `SUPRIMIDO` | `true` | SendGrid no lo envió porque la dirección está en una lista de supresión |

### Cómo sincroniza cada base

1. Ejecuta `spAuditResponseSendEmpresa` en la base para obtener el NIT.
2. Calcula desde cuándo buscar: `fechaInicial` la primera vez, y después **72 h antes** del último envío guardado del NIT. Así recoge los mensajes que cambiaron de estado después de la última corrida.
3. Consulta SendGrid con `subject LIKE 'NIT;%' AND status IN (...)`. Como SendGrid devuelve máximo 1000 resultados por consulta, **pagina hacia atrás por fecha**.
4. Consulta en SendGrid el estado actual de los `deferred` pendientes, por `sg_message_id`.
5. Inserta las fallas nuevas y, si cambió el `reason`, lo actualiza.
6. Marca en `estadoResolucion` y `fechaResolucion` en qué terminó cada `deferred`, por ejemplo cuando pasó a `delivered`.

Límites de la API de SendGrid:

- Guarda **30 días** de historial.
- No tiene paginación; solo `limit`.

## Notificaciones de facturas (SQL)

Consulta en Azure SQL las notificaciones por correo de los documentos electrónicos de una o varias facturas. La consulta une `Billing.Invoice` → `Billing.ElectronicDocument` (por `EntityId`) → `Billing.ElectronicDocumentNotification`.

**Instalación:** ejecuta [`sql/spConsultarNotificacionesFactura.sql`](sql/spConsultarNotificacionesFactura.sql) en **cada** base configurada. Crea `dbo.spConsultarNotificacionesFactura @Facturas, @Status`:
- `@Facturas` es un arreglo JSON, ej. `'["CS307738"]'`, o `NULL` para cualquier factura.
- `@Status` vale `NULL` para todas, `0` para las aún no enviadas y `1` para las enviadas.
- `@Max` es el máximo de filas, las más recientes primero (500 desde el backend).
- Hay que indicar `@Facturas` o `@Status`. Solo por estado trae las notificaciones más recientes de ese estado.

| Endpoint | Descripción |
|---|---|
| `GET /api/notificaciones/empresas` | Empresas consultables: las bases activas de `basesauditoria` |
| `POST /api/notificaciones/facturas` | `{ nits: [], facturas?: [], status?: 0 \| 1 \| null }`. Hasta 20 empresas y 200 facturas; hay que indicar `facturas` o `status`. Ejecuta el procedimiento en la base de cada NIT |

Respuesta: `{ empresas, facturas, notificaciones: [{ nit, empresa, factura, id, documentoElectronicoId, correo, enviado, fechaCreacion, fechaEnvio }], errores: [{ nit, baseDatos, error }], maxPorBase, truncadas: [nit] }`. `truncadas` lista las empresas que llegaron al máximo de 500, en las que puede haber más notificaciones. Si el procedimiento falla en una base, por ejemplo porque aún no se creó, el error aparece en `errores` y las demás bases siguen.

Exige sesión y el permiso `facturas.consultar`. En el frontend corresponde al componente `NotificacionesFactura`.

## New Relic

Solo se envían a New Relic los **rechazos de SendGrid**, como eventos propios `SendgridRechazo` mediante la [Event API](https://docs.newrelic.com/docs/data-apis/ingest-apis/event-api/introduction-event-api/). No se instala el agente APM: no se instrumentan los endpoints ni SQL Server.

**Regla: un evento por destinatario y estado.** El primer `blocked` de un correo se envía; los siguientes `blocked` de ese mismo correo, de cualquier empresa, se guardan en Mongo pero no se envían (`omitidoNewRelic: true`). Un `bounced` de ese correo sí se envía, una vez. El destinatario se compara en minúsculas.

**De dónde salen:** de la colección de MongoDB `auditresponsesend`. Cada rechazo tiene `enviadoNewRelic` (fecha en que se procesó, o `null` si está pendiente) y `omitidoNewRelic` (`true` si no se envió por la regla).

1. Después de sincronizar cada base, se envían los rechazos pendientes de ese NIT, en lotes de 500 y comprimidos.
2. Cada lote aceptado se marca en Mongo. Si New Relic falla, lo pendiente sale en el siguiente envío y no se pierde ni se duplica nada.
3. Los rechazos guardados antes de la integración también están pendientes y se envían en el primer envío.

| Endpoint | Descripción |
|---|---|
| `GET /api/sendgrid/auditoria/watcher` | Estado del watcher: `{ activo, cadaMinutos, enCurso, ultimaEjecucion, duracionMs, proximaEjecucion, resultado, newRelic }` |
| `GET /api/sendgrid/auditoria/newrelic` | Valida la colección: `{ configurado, problema, regla, total, enviados, omitidos, pendientes, ultimoEnvio }` |
| `POST /api/sendgrid/auditoria/newrelic/enviar` | `{ nits?: [] }`: envía lo pendiente sin sincronizar con SendGrid. Sin `nits`, de todas las empresas |

El resultado de `/auditoria/sincronizar` incluye `newRelic: { enviados, omitidos, pendientes, error? }` por base.

### Watcher

Su programación **no está en el `.env`**: es un parámetro en MongoDB (`configuracionsitio.watcher`: `activo`, `cadaMinutos` de 1 a 1440; por defecto activo cada 5 minutos). Se cambia desde *Eventos de rechazos > Programación* y aplica de inmediato, sin reiniciar. Arranca con el servidor si está activo. En cada vuelta:

1. **Sincroniza** SendGrid → Mongo en todas las bases activas. Por cada base, envía a New Relic lo nuevo de ese NIT.
2. **Valida la colección de Mongo:** envía a New Relic todo lo que siga pendiente, por ejemplo de un envío que falló o de una base ya quitada.
3. Escribe un resumen en consola: bases, rechazos nuevos, eventos enviados y omitidos, errores.

La siguiente vuelta se programa cuando termina la anterior, así nunca se solapan. Si un usuario está sincronizando alguna base, el watcher espera esa misma ejecución y sigue con las demás. Los envíos a New Relic (watcher, sincronización manual y endpoint) van en fila, para que la regla de destinatario y estado no se rompa.

**Atributos del evento:** `nit`, `razonSocial`, `factura`, `tipoDocumento`, `destinatario`, `remitente`, `estado`, `tipoFalla`, `esFinal`, `codigoSmtp`, `respuesta`, `fechaEnvio` (epoch ms), `fechaEnvioUtc`, `estadoResolucion`, `baseDatos`, `sgMessageId`. El `timestamp` del evento es la hora de llegada a New Relic; la fecha real del correo está en `fechaEnvio`.

Consultas NRQL de ejemplo:

```sql
SELECT count(*) FROM SendgridRechazo FACET estado SINCE 7 days ago
SELECT count(*) FROM SendgridRechazo FACET codigoSmtp, destinatario SINCE 1 day ago LIMIT 20
SELECT * FROM SendgridRechazo WHERE factura = 'CS310692'
```

> Un `deferred` se envía una sola vez. Si después se resuelve (por ejemplo, pasa a `bounced`), el `bounced` llega como un evento nuevo, pero el `estadoResolucion` del evento `deferred` ya enviado no se actualiza.

| Endpoint | Descripción |
|---|---|
| `PUT /api/sendgrid/auditoria/watcher` | `{ activo, cadaMinutos }`: guarda la programación y reprograma de inmediato |
| `POST /api/sendgrid/auditoria/watcher/ejecutar` | Lanza una vuelta ya (**409** si hay una en curso) |

## Eliminación programada de registros

Borra de `auditresponsesend` los rechazos con `fechaEnvio` más antigua que la retención. Es un parámetro en MongoDB y se configura en *Eventos de rechazos > Programación*.

- **Campos** (`configuracionsitio.limpieza`): `activo`, `diasRetencion`, `unidad`, `cada` y `hora`.
- **Por defecto:** **pausada**, 90 días, cada 1 día a las 02:00.
- **Frecuencia:** cada 1 a 168 **horas**, o cada 1 a 365 **días** a la hora indicada (hora Colombia).
- **Última ejecución:** se guarda en `limpieza.ultimaEjecucion`, así la frecuencia se respeta aunque se reinicie el backend. Si la ejecución quedó vencida mientras el backend estaba apagado, corre al minuto de arrancar.

- **Retención mínima de 31 días:** SendGrid guarda 30. Con menos, la sincronización volvería a traer lo borrado y lo reenviaría a New Relic.
- Si New Relic está configurado, **no se borran los rechazos pendientes de enviar**.
- La regla de New Relic (un evento por destinatario y estado) se guarda en la colección `newrelicenviados`, que la limpieza no toca. Borrar rechazos viejos no hace que se reenvíen eventos de destinatarios ya reportados.

| Endpoint | Descripción |
|---|---|
| `GET /api/sendgrid/auditoria/limpieza[?diasRetencion=N]` | Programación, última y próxima ejecución, y cuántos se borrarían hoy. Con `diasRetencion` calcula la vista previa sin guardar |
| `PUT /api/sendgrid/auditoria/limpieza` | `{ activo, diasRetencion: 31..3650, unidad: 'horas' \| 'dias', cada, hora: 0..23 }`. `cada` va de 1 a 168 horas o de 1 a 365 días. Sin `unidad` ni `cada` queda cada 1 día |
| `POST /api/sendgrid/auditoria/limpieza/ejecutar` | Elimina ya con la retención guardada. No se puede deshacer |

## Estructura

```
backend/
├── index.js                     # Express, Socket.io, middlewares y rutas
├── arranque.js                  # Arranca el archivo de INICIALIZACION_DEL_BACKEND (npm start / npm run dev)
├── .env.example                 # Plantilla de variables de entorno
├── sql/
│   └── spAuditResponseSend.sql  # spAuditResponseSendEmpresa: empresa de INEMPRESU (ejecutar en cada base)
└── src/
    ├── auditoria/
    │   ├── bases.js             # CRUD de basesauditoria (valida la base con el SP de empresa)
    │   ├── consultar.js         # Consulta de rechazos en Mongo (filtros y totales por estado)
    │   ├── estados.js           # Estados de SendGrid auditados y sus reglas
    │   └── sincronizar.js       # SendGrid -> Mongo, por cada base activa de basesauditoria
    ├── auth/
    │   ├── cookie.js            # Cookie de sesión (HttpOnly, SameSite=Strict)
    │   └── token.js             # JWT cifrado (JWE): generarToken(), verificarToken()
    ├── conexion/
    │   ├── bd.js                # Conecta a Mongo y a las bases SQL, luego levanta el servidor
    │   ├── mongo.js             # Conexión a MongoDB (mongoose); crea colecciones
    │   ├── semillas.js          # Datos iniciales: catálogo accesstype y rutas
    │   └── sql.js               # Un pool por base (Entra ID): getPool(baseDatos), sql
    ├── empresas/empresas.js     # leerEmpresaDeBase() (SP en SQL), buscarEmpresaPorNit() (Mongo)
    ├── env/env.js               # Lectura centralizada de variables de entorno
    ├── middlewares/autenticar.js # Exige la cookie de sesión en /api/sendgrid
    ├── models/
    │   ├── usuario.js           # Colección 'usuarios' (correo, contrasena con bcrypt)
    │   ├── accessType.js        # Colección 'accesstype' (catálogo de tipos de acceso)
    │   ├── rutaSeguridad.js     # Colección 'rutasseguridad' (rutas dinámicas del frontend)
    │   ├── baseAuditoria.js     # Colección 'basesauditoria' (bases SQL a auditar y fecha inicial)
    │   └── rechazoSendgrid.js   # Colección 'auditresponsesend' (rechazos de SendGrid)
    ├── routes/auth.js           # /api/auth: registro, login, sesion, logout
    ├── routes/rutas.js          # /api/rutas: CRUD de rutas dinámicas
    ├── routes/notificaciones.js # /api/notificaciones: notificaciones de facturas (SP en SQL)
    ├── notificaciones/consultar.js # Ejecuta dbo.spConsultarNotificacionesFactura por base
    ├── rutas/orden.js           # Orden consecutivo de rutas: siguiente, mover, normalizar
    ├── routes/catalogos.js      # /api/catalogos/accesstype
    ├── routes/sendgrid.js       # /api/sendgrid: facturas y logs (validación con express-validator)
    ├── routes/auditoria.js      # /api/sendgrid/auditoria: consulta, sincronización y bases
    ├── sendgrid/logs.js         # Cliente de SendGrid: consultarLogs(), buscarFacturas()
    └── service-bus-send/        # Ejemplos de Azure Service Bus (no conectados al servidor)
```

### Usar la base de datos desde código

```js
import { getPool, sql } from './src/conexion/sql.js'

const pool = await getPool('INDIGO545')
const { recordset } = await pool.request()
    .input('id', sql.Int, 5)
    .query('SELECT * FROM Usuarios WHERE Id = @id')
```

Usa siempre `.input()` para los parámetros y nunca concatenes valores en el SQL.

## Problemas comunes

| Error | Solución |
|---|---|
| `getaddrinfo ENOTFOUND xxx.database.windows.net` | `SQL_SERVER` está mal o sigue con el valor de ejemplo |
| `Client with IP address ... is not allowed` | Agrega tu IP al firewall del servidor SQL |
| `Login failed for user '<token-identified principal>'` | Falta el `CREATE USER ... FROM EXTERNAL PROVIDER` en la base |
| `DefaultAzureCredential failed to retrieve a token` | Ejecuta `az login` |
| `querySrv ECONNREFUSED _mongodb._tcp...` | Node está usando un DNS que no responde, por ejemplo `127.0.0.1` por una VPN o un antivirus. Define `MONGO_DNS=8.8.8.8,1.1.1.1` |
| `listen EADDRINUSE :::8080` | Ya hay otro proceso usando el puerto; ciérralo o cambia `PORT` |
| `404` en `/api/sendgrid/...` | Las rutas son **POST**, no GET |
| `401` `No hay sesión iniciada` | Primero haz `POST /api/auth/login`; la cookie `sesion` se envía sola en las siguientes peticiones |
| El servidor tarda mucho en arrancar la primera vez | El proyecto está en OneDrive y descarga `node_modules` bajo demanda; muévelo fuera de OneDrive |


## Roles y acciones

La coleccion roles almacena codigo, nombre y acciones. Los usuarios y las rutas guardan roles como referencias ObjectId; la API los envia como IDs ofuscados. Al arrancar se crea el rol ADMINISTRADOR con todas las acciones si no existe y se asocia al unico usuario registrado cuando no hay administrador. No se crean usuarios ni se asignan roles a todos los usuarios. Si hay varios usuarios y ninguno es administrador, la semilla requiere identificar el destinatario y detiene la inicializacion. Si no hay usuarios, la asignacion queda pendiente hasta un arranque con un usuario registrado.

Endpoints con sesion y permiso:

- GET /api/roles/acciones: catalogo de acciones (roles.administrar).
- GET /api/roles: lista roles (roles.administrar).
- PUT /api/roles/:codigo: crea o actualiza { nombre, acciones: [] } (roles.administrar).
- GET /api/roles/usuarios: lista usuarios y roles (usuarios.administrar).
- PUT /api/roles/usuarios/:id: asigna { roles: [] }, usando el ID ofuscado (usuarios.administrar).

Los permisos son la union de las acciones de los roles del usuario. Login y sesion incluyen roles y acciones. Se verifican en cada peticion. La administracion se expone por API, sin pantalla adicional.


### Arquitectura de roles, usuarios y permisos

Las rutas delegan en controllers; los controllers manejan HTTP y DTO; service valida reglas y coordina operaciones; interfaces define los contratos de persistencia; repository implementa el acceso a models. La composicion de dependencias esta en src/conexion/seguridad.js. Los servicios admiten repositorios y unidad de trabajo inyectados.

Todas las escrituras de este modulo (crear usuario, guardar rol y asignar roles) reciben una ClientSession obligatoria desde SesionEscritura. Se ejecutan con withTransaction y la sesion se cierra en finally, incluso ante errores. La validacion de roles durante una asignacion comparte la misma sesion. MongoDB debe soportar transacciones (replica set o cluster fragmentado); no hay alternativa de escritura sin sesion. La sesion de base de datos es independiente de la cookie de autenticacion.

La semilla de ADMINISTRADOR y su asignacion al unico usuario registrado se ejecutan en una misma transaccion con ClientSession. Es idempotente: conserva los roles existentes del usuario mediante $addToSet y no sobrescribe un rol ADMINISTRADOR ya configurado. No hay otras asignaciones por defecto. Esta estructura se aplica al modulo de roles, usuarios y permisos; los otros modulos mantienen su estructura actual.


## Estado de servicios

GET /api/servicios requiere sesion y configuracion.administrar. Muestra instantaneas en memoria de API, MongoDB, pools SQL, watcher y limpieza, ademas de configuracion de SendGrid, New Relic y Service Bus (ejemplo no integrado). SendGrid se verifica con GET https://api.sendgrid.com/v3/scopes usando la clave configurada y un tiempo limite de 5 segundos. No envia correos. Muestra respuesta HTTP, latencia y fecha de comprobacion; diferencia HTTP 401, 403, 429, errores de red y tiempo agotado. Una respuesta 200 verifica acceso autenticado a ese endpoint, no entregabilidad ni permisos de Email Activity. Las otras integraciones conservan su estado de configuracion; no se ejecutan consultas SQL o MongoDB de diagnostico. No enumera bases que nunca hayan abierto un pool. La ruta privada /estado-servicios y el componente EstadoServicios se registran al arrancar mediante la semilla; su escritura usa transaccion y ClientSession. El panel permite actualizar manualmente la lectura.




### Instalacion requerida del procedimiento de notificaciones

El backend requiere la firma @Facturas, @Status y @Max del archivo sql/spConsultarNotificacionesFactura.sql. Cuando no se indican facturas, envia NULL y conserva @Status=0 o @Status=1. No reintenta con firmas antiguas. Aplique el script en cada base afectada (por ejemplo INDIGO544); guardar el archivo local no modifica SQL Server. Si no esta instalado, se informa un error de version en lugar de interpretar una firma anterior como compatible. El script tambien acepta [] y lo normaliza a NULL.


### Optimizacion de notificaciones por estado

El procedimiento materializa TOP (@Max) claves ordenadas por CreationDate DESC, Id DESC, valida la existencia de la factura antes de TOP y recupera los detalles para esas claves. No cambia los filtros ni incrementa el timeout. Para INDIGO551 y otras bases afectadas, revisar y aplicar manualmente sql/indicesNotificacionesFactura.sql (evitando indices equivalentes existentes) y actualizar sql/spConsultarNotificacionesFactura.sql. El indice principal es (Status, CreationDate DESC, Id DESC) INCLUDE (ElectronicDocumentId). La mejora debe medirse con plan real y STATISTICS IO/TIME; no se ejecutaron consultas de validacion contra las bases durante el desarrollo.


### Fechas obligatorias para notificaciones

POST /api/notificaciones/facturas exige desde y hasta (YYYY-MM-DD), incluso con filtro de factura. Rango inclusivo de hasta 365 dias: 365 dias son validos y 366 no. La pantalla inicia las fechas vacias y exige seleccionarlas. El backend y el SP validan el limite. El procedimiento recibe @Desde y @Hasta, calcula limites UTC correspondientes a los dias de Colombia (CreationDate se interpreta en UTC) y filtra la columna sin envolverla en funciones. Debe actualizarse sql/spConsultarNotificacionesFactura.sql en cada base para usar la nueva firma. No se aplica automaticamente desde el backend.


### Tiempo de espera de consultas SQL

Configure SQL_REQUEST_TIMEOUT_MS=60000 en backend/.env para esperar hasta 60 segundos por consulta. El valor se expresa en milisegundos y debe ser positivo (por ejemplo 120000 para 2 minutos). Aplica a las consultas SQL del backend, incluida spConsultarNotificacionesFactura, no al tiempo de conexion ni al total de una peticion con varias bases. Reinicie el backend para aplicar el cambio. Sin esta variable se usa el valor predeterminado de mssql: 15000 ms.


## Auditoria de usuarios y formularios

Todas las peticiones bajo /api generan un registro en auditoriausuarios, incluidas consultas, escrituras, errores de validacion, accesos denegados, 404 y preflight. El registro inicial se persiste antes de ejecutar el endpoint; si no puede escribirse, se responde 503 sin ejecutar la accion. Cada solicitud tiene X-Solicitud-Id, formulario, accion, metodo, endpoint sin query, usuario autenticado (si existe), fecha, codigo HTTP, duracion y estado. Login exitoso atribuye el evento al usuario que ingreso; logout conserva el actor del token. Los intentos anonimos o con token invalido no se atribuyen a un correo declarado por el cliente.

La persistencia usa models, interfaces, repository, service y controllers. Crear/finalizar el evento usa session mediante transaccion(). Cada formulario tiene historial independiente por el campo formulario y su indice: Login, Registro, Sesion, RegistroRoles, AsignacionRoles, ConfiguracionRutas, ConfiguracionLogo, ConfiguracionInicio, ConfiguracionSitio, EstadoServicios, ConsultaNotificaciones, EventosRechazos, BasesAuditoria, Watcher, LimpiezaAuditoria, DuplicadosExistentes, NewRelic y AuditoriaUsuarios. Los endpoints futuros sin clasificar quedan en OtrosEndpoints y conservan su ruta.

GET /api/auditoria-usuarios/:formulario?pagina=1&limite=50&usuario=ID_OFUSCADO consulta exclusivamente ese formulario, con sesion y permiso configuracion.administrar. Limite 100; usuario es opcional. No se guardan cuerpos de peticion/respuesta, querystrings, contrasenas, cookies, claves API ni archivos.

La finalizacion se escribe al terminar la respuesta; finish y close solo generan una actualizacion. Si esa escritura falla o el proceso se detiene, el registro inicial permanece PENDIENTE y el fallo se informa en consola con su solicitudId. La auditoria HTTP no forma una transaccion atomica con las operaciones del endpoint. EXITO significa resultado HTTP menor a 400; los errores parciales contenidos en respuestas 200 no se interpretan como fallos HTTP. No audita cambios manuales en las bases, trabajos programados ni eventos Socket.io. No se ejecutaron consultas a bases de datos durante el desarrollo.


Notificaciones admite orden ASC o DESC (predeterminado DESC), por CreationDate con desempate Id. La pantalla ofrece ambas opciones; SQL ordena antes de TOP y el backend combina las empresas en el mismo orden. Ascendente selecciona las primeras 500 mas antiguas por base dentro del rango; descendente las mas recientes. Requiere actualizar el procedimiento para recibir @Orden VARCHAR(4). La exportacion conserva el orden de los resultados.


### Cambios visibles en auditoria

**Tiempo de eliminación de la auditoría de usuarios.** Se configura en *Configuración de rutas → Ver auditoría → Tiempo de eliminación*. Las reglas se guardan en la colección `retencionauditoria`, con una regla por componente y acción (`*` = todas las acciones).

- En pantalla, una fila puede aplicar a **varios componentes**, y al guardar se crea una regla por cada uno.
- La regla de una acción concreta tiene prioridad sobre la de `*` del mismo componente.
- Sin regla, la auditoría de ese componente no se elimina.
- Se revisa cada hora. También se puede aplicar ya con **Eliminar ahora**.

| Endpoint | Descripción |
|---|---|
| `GET /api/auditoria-usuarios/retencion` | Reglas, cuántos registros borraría cada una, última y próxima revisión, componentes y acciones disponibles |
| `PUT /api/auditoria-usuarios/retencion` | `{ reglas: [{ formulario, accion: '*' \| ACCION, dias: 1..3650, activo }] }`. Reemplaza todas las reglas. **400** si hay componente o acción inválidos, o reglas repetidas |
| `POST /api/auditoria-usuarios/retencion/ejecutar` | Aplica ya las reglas activas. No se puede deshacer |

La columna Cambio en datos distingue Modificado, Sin cambios y Creado en guardados de roles, asignacion de roles, rutas, configuracion de inicio/logo, programacion de watcher/limpieza y edicion de bases. Se comparan documentos antes/despues con session; no se almacenan valores. Se ignoran metadatos de timestamps y el orden de roles/acciones. Consultas muestran No aplica; acciones sin comparacion muestran Sin verificar; peticiones fallidas o interrumpidas muestran No confirmado; registros historicos muestran Sin informacion. No se deduce que hubo cambios solo por responder HTTP 200. Los endpoints sin comparacion explicita conservan la auditoria HTTP existente.


## Tiempo real y apariencia

Socket.io comparte el servidor HTTP. En produccion el proxy debe reenviar /socket.io con soporte WebSocket al backend; Vite ya incluye el proxy de desarrollo. La cookie de sesion autentica la conexion privada; al vencer se desconecta. Las conexiones sin sesion solo pueden recibir avisos de apariencia. No se aceptan mensajes del navegador para retransmitirlos a otros usuarios.

Las escrituras HTTP exitosas emiten invalidaciones; las consultas POST no las generan. El watcher y la limpieza avisan al terminar. Las pantallas suscritas repiten su ultima consulta exitosa para recuperar datos con sus permisos vigentes, filtros y paginacion; no se retransmiten documentos ni credenciales. Al reconectar se actualizan los datos. No es CDC de SQL/Mongo: cambios externos a la aplicacion no generan eventos. Los procesos que no publiquen una invalidacion deben integrarse al emisor eventosTiempoReal. El transporte actual es para una instancia; varias replicas necesitan un adaptador compartido de Socket.io para propagar eventos entre instancias.

ConfiguracionApariencia es un componente independiente integrado en Configuracion de rutas. GET /api/configuracion/tema devuelve el tema publico, PUT requiere configuracion.administrar, validacion de todos los colores #RRGGBB y escritura con session. El tema queda en configuracionsitio.tema, sin valores ni paletas sembradas. Hasta configurarlo se usan colores nativos del navegador para permitir el acceso; no se persiste una paleta predeterminada. Cambios se aplican al guardar y se notifican a otras pantallas conectadas. Se audita como ConfiguracionApariencia.

La carga inicial espera configuracion de logo/tema y muestra una animacion del logo existente; no inventa un logo si no esta configurado y respeta movimiento reducido. No se ejecutaron consultas a bases de datos durante el desarrollo.


## Verificacion y roles de usuarios

En **Configuracion de rutas > Administrar usuarios** se puede buscar por correo,
editar los roles y marcar o desmarcar **Usuario verificado**. Requiere la accion
`usuarios.administrar`; el catalogo de roles de este modal no requiere permisos
para modificar las definiciones de los roles.

Los registros nuevos quedan pendientes de verificacion, salvo el primer usuario
(instalacion inicial). Las cuentas anteriores que no tienen el campo `verificado`
conservan su acceso; guardar su estado desde el modal lo deja explicito.
Una cuenta con `verificado: false` no puede iniciar sesion y pierde su sesion
activa en la siguiente solicitud autenticada. No se permite que un administrador
se quite a si mismo la verificacion o el permiso de administrar usuarios.

Crear un rol no lo asigna a una cuenta. Asigne el rol desde el modal y compruebe
que tenga las acciones necesarias, por ejemplo `facturas.consultar`.
Tambien deben coincidir los roles exigidos por la ruta de la pantalla.
Los roles se asignan, consultan y validan exclusivamente por ID. Los codigos son
metadatos del catalogo, no identificadores de autorizacion. La API usa IDs
ofuscados; MongoDB guarda ObjectId con referencia a Rol.
Al arrancar, una migracion idempotente convierte los codigos antiguos y los IDs
en texto de usuarios y rutas a ObjectId. Valida todas las referencias antes de
escribir y detiene el arranque si un codigo no tiene correspondencia, sin quitar
restricciones. La semilla identifica su definicion inicial por codigo, pero
asigna y comprueba el administrador por el ID resultante.

POST /api/roles crea una definicion; PUT /api/roles/:id la actualiza por ID
ofuscado. Las listas de roles de usuarios y rutas tambien usan IDs ofuscados.

Pruebas del flujo de acceso (sin conectar a MongoDB):

```bash
node --test test/usuarios-acceso.test.js
```


### Cambio opcional de contrasena

En Administrar usuarios > Editar siempre se muestran Nueva contrasena y
Confirmar contrasena. El permiso `usuarios.administrar` permite realizar el
cambio; tambien se reconoce `usuarios.contrasenas` en la validacion del servicio.
La ruta de administracion sigue requiriendo `usuarios.administrar`.

El boton **Ayuda: usuario o rol** explica el alcance. Sin marcar roles en la
seccion de contrasena, solo cambia la cuenta editada. Al marcar uno o varios
roles de esa seccion, la misma clave se aplica a la cuenta editada y a todos
los usuarios que tengan cualquiera de esos roles. Las casillas de asignacion
de roles son independientes del alcance de la contrasena.

La interfaz muestra el alcance y solicita confirmacion para el cambio general.
La operacion guarda estado, roles y claves en una sola transaccion, usa un hash
bcrypt independiente para cada cuenta e invalida las sesiones anteriores.
Los usuarios del grupo conservan sus roles y su estado de verificacion.
No se cambian usuarios futuros ni se almacena una clave en la definicion del rol.

Sin escribir clave se conserva la actual; marcar un alcance por rol requiere
escribir y confirmar la clave. Se exigen al menos 8 caracteres y hasta 72 bytes
UTF-8. Las claves nunca se incluyen en respuestas ni en la auditoria de peticiones.
