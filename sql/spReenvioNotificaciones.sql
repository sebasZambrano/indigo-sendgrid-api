/*
  Reenvio de notificaciones por correo de facturas.
  Ejecutar en CADA base de cliente configurada en el frontend (Eventos de rechazos > Bases).
  Lo usan POST /api/dropped/reenviar y el watcher de reenvios (backend/src/reenvios/).

  Flujo:
    1. dbo.spMarcarReenvioNotificaciones deja Status = 0 (pendiente) en las notificaciones elegidas,
       aunque ya esten en 1 (enviadas). El servicio de facturacion las vuelve a enviar al verlas en 0.
    2. dbo.spEstadoNotificaciones lee su estado: cuando vuelven a Status = 1 facturacion ya las reenvio.
  ShippingDate no se modifica.

  Parametros:
    @Ids  arreglo JSON con los Id de Billing.ElectronicDocumentNotification, ej. '[266891,266886]'
          (maximo 500 por llamada)

  Ejemplos:
    EXEC dbo.spEstadoNotificaciones @Ids = N'[266891]';
    EXEC dbo.spMarcarReenvioNotificaciones @Ids = N'[266891]';   -- ESCRIBE: Status = 0
*/

CREATE OR ALTER PROCEDURE dbo.spMarcarReenvioNotificaciones
    @Ids NVARCHAR(MAX)
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF @Ids IS NULL OR ISJSON(@Ids) <> 1 OR LEFT(LTRIM(@Ids), 1) <> N'['
        THROW 50030, '@Ids debe ser un arreglo JSON de numeros, ej. [266891]', 1;

    DECLARE @Lista TABLE (Id BIGINT NOT NULL PRIMARY KEY);
    INSERT INTO @Lista (Id)
    SELECT DISTINCT TRY_CAST([value] AS BIGINT)
    FROM OPENJSON(@Ids)
    WHERE [type] = 2 AND TRY_CAST([value] AS BIGINT) IS NOT NULL;

    IF NOT EXISTS (SELECT 1 FROM @Lista)
        THROW 50031, '@Ids no contiene identificadores validos', 1;
    IF (SELECT COUNT(*) FROM @Lista) > 500
        THROW 50032, 'Maximo 500 notificaciones por llamada', 1;

    BEGIN TRANSACTION;

    -- Devuelve las que cambiaron y su estado anterior (las que no existen no aparecen)
    UPDATE C
    SET C.Status = 0
    OUTPUT inserted.Id, deleted.Status AS StatusAnterior, inserted.Email, inserted.ShippingDate
    FROM Billing.ElectronicDocumentNotification AS C
    INNER JOIN @Lista AS L ON L.Id = C.Id;

    COMMIT TRANSACTION;
END
GO

CREATE OR ALTER PROCEDURE dbo.spEstadoNotificaciones
    @Ids NVARCHAR(MAX)
AS
BEGIN
    SET NOCOUNT ON;

    IF @Ids IS NULL OR ISJSON(@Ids) <> 1 OR LEFT(LTRIM(@Ids), 1) <> N'['
        THROW 50030, '@Ids debe ser un arreglo JSON de numeros, ej. [266891]', 1;

    SELECT C.Id, C.Status, C.Email, C.CreationDate, C.ShippingDate
    FROM Billing.ElectronicDocumentNotification AS C
    WHERE C.Id IN (
        SELECT TRY_CAST([value] AS BIGINT) FROM OPENJSON(@Ids) WHERE [type] = 2
    );
END
GO
