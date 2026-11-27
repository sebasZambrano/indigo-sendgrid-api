/*
  Preparado para aplicar manualmente en cada base afectada, por ejemplo INDIGO551.
  Este archivo NO se ejecuta desde el backend.
  Revisar indices equivalentes antes de crear: se verifica el nombre, no equivalencia.
  Requiere permisos CREATE INDEX; la creacion consume recursos y puede bloquear.
  No incluye datos de correos como columnas de cobertura para no ensanchar el indice
  que selecciona las primeras @Max claves. Se presupone PK/indice unico sobre Id
  en Invoice, ElectronicDocument y ElectronicDocumentNotification.
*/

-- Consulta por estado: igualdad y lectura en el orden de TOP, sin ordenar todo.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'Billing.ElectronicDocumentNotification') AND name = N'IX_EDN_Status_CreationDate_Id')
    CREATE INDEX IX_EDN_Status_CreationDate_Id
        ON Billing.ElectronicDocumentNotification (Status, CreationDate DESC, Id DESC)
        INCLUDE (ElectronicDocumentId);
GO

-- Consulta por numero de factura.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'Billing.Invoice') AND name = N'IX_Invoice_InvoiceNumber_Notificaciones')
    CREATE INDEX IX_Invoice_InvoiceNumber_Notificaciones
        ON Billing.Invoice (InvoiceNumber) INCLUDE (Id);
GO

-- Cruce desde factura hacia documento electronico.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'Billing.ElectronicDocument') AND name = N'IX_ED_EntityId_Notificaciones')
    CREATE INDEX IX_ED_EntityId_Notificaciones
        ON Billing.ElectronicDocument (EntityId) INCLUDE (Id);
GO

-- Cruce desde documento hacia sus notificaciones; lecturas de detalle acotadas.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'Billing.ElectronicDocumentNotification') AND name = N'IX_EDN_Document_Status_CreationDate')
    CREATE INDEX IX_EDN_Document_Status_CreationDate
        ON Billing.ElectronicDocumentNotification (ElectronicDocumentId, Status, CreationDate DESC, Id DESC);
GO
