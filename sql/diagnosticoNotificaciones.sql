/*
  Diagnostico de rendimiento de dbo.spConsultarNotificacionesFactura.
  Solo lectura (SELECT): ejecutar en la base del cliente (ej. INDIGO545) para ver por que la consulta es lenta.
*/

-- 1. Tipo y colacion de las columnas del JOIN (InvoiceNumber deberia ser varchar/nvarchar)
SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH, COLLATION_NAME
FROM INFORMATION_SCHEMA.COLUMNS
WHERE TABLE_SCHEMA = 'Billing'
  AND (
       (TABLE_NAME = 'Invoice' AND COLUMN_NAME IN ('Id', 'InvoiceNumber'))
    OR (TABLE_NAME = 'ElectronicDocument' AND COLUMN_NAME IN ('Id', 'EntityId'))
    OR (TABLE_NAME = 'ElectronicDocumentNotification' AND COLUMN_NAME IN ('ElectronicDocumentId', 'Status'))
  )
ORDER BY TABLE_NAME, COLUMN_NAME;

-- 2. Indices existentes en las tres tablas (buscar InvoiceNumber, EntityId y ElectronicDocumentId como PRIMERA columna)
SELECT
    t.name AS Tabla,
    i.name AS Indice,
    i.type_desc AS Tipo,
    STRING_AGG(CASE WHEN ic.is_included_column = 0 THEN c.name END, ', ')
        WITHIN GROUP (ORDER BY ic.key_ordinal) AS Columnas,
    STRING_AGG(CASE WHEN ic.is_included_column = 1 THEN c.name END, ', ') AS Incluidas
FROM sys.indexes AS i
JOIN sys.tables AS t ON t.object_id = i.object_id
JOIN sys.schemas AS s ON s.schema_id = t.schema_id
JOIN sys.index_columns AS ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
JOIN sys.columns AS c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
WHERE s.name = 'Billing'
  AND t.name IN ('Invoice', 'ElectronicDocument', 'ElectronicDocumentNotification')
GROUP BY t.name, i.name, i.type_desc
ORDER BY t.name, i.name;

-- 3. Tamano de las tablas
SELECT t.name AS Tabla, SUM(p.rows) AS Filas
FROM sys.tables AS t
JOIN sys.schemas AS s ON s.schema_id = t.schema_id
JOIN sys.partitions AS p ON p.object_id = t.object_id AND p.index_id IN (0, 1)
WHERE s.name = 'Billing'
  AND t.name IN ('Invoice', 'ElectronicDocument', 'ElectronicDocumentNotification')
GROUP BY t.name;

-- 4. Tiempo real del procedimiento (ver la pestaña Messages)
SET STATISTICS TIME, IO ON;
EXEC dbo.spConsultarNotificacionesFactura @Facturas = N'["CS307738"]', @Status = NULL, @Max = 500, @Desde = '20261001', @Hasta = '20261022';
-- Medir tambien la consulta por estado que produjo el timeout:
EXEC dbo.spConsultarNotificacionesFactura @Facturas = NULL, @Status = 0, @Max = 500, @Desde = '20261001', @Hasta = '20261022';
SET STATISTICS TIME, IO OFF;

/*
  Si en el punto 2 falta alguno de estos indices, estos son los recomendados.
  NO se ejecutan solos: revisalos con quien administre la base (crean estructuras en tablas de produccion).
  ONLINE = ON permite crearlos sin bloquear las tablas en Azure SQL.

  CREATE INDEX IX_Invoice_InvoiceNumber
      ON Billing.Invoice (InvoiceNumber) WITH (ONLINE = ON);

  CREATE INDEX IX_ElectronicDocument_EntityId
      ON Billing.ElectronicDocument (EntityId) WITH (ONLINE = ON);

  CREATE INDEX IX_ElectronicDocumentNotification_ElectronicDocumentId
      ON Billing.ElectronicDocumentNotification (ElectronicDocumentId)
      INCLUDE (Email, Status, CreationDate, ShippingDate) WITH (ONLINE = ON);

  -- Para consultar solo por estado, sin facturas
  CREATE INDEX IX_ElectronicDocumentNotification_Status_CreationDate
      ON Billing.ElectronicDocumentNotification (Status, CreationDate DESC)
      INCLUDE (ElectronicDocumentId, Email, ShippingDate) WITH (ONLINE = ON);
*/

/*
  5. Concurrencia: con READ_COMMITTED_SNAPSHOT = 1 (por defecto en Azure SQL Database) las lecturas
     del procedimiento no bloquean ni esperan a las escrituras del sistema de facturacion,
     y varias consultas pueden correr al mismo tiempo.
*/
SELECT name, is_read_committed_snapshot_on AS ReadCommittedSnapshot, snapshot_isolation_state_desc
FROM sys.databases
WHERE name = DB_NAME();
