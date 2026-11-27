/*
  Notificaciones por correo enviadas a un destinatario (para cruzar con los dropped de SendGrid).
  Ejecutar en CADA base de cliente configurada en el frontend (Eventos de rechazos > Bases).
  Lo usa POST /api/dropped/facturas-afectadas (backend/src/notificaciones/porCorreo.js).

  Billing.ElectronicDocumentNotification (C) -> Billing.ElectronicDocument (B) -> Billing.Invoice (A, opcional)

  Parametros:
    @Email   correo del destinatario (obligatorio). Email puede guardar varios correos separados
             por ; o , asi que se busca "contiene"; el backend descarta los que no coinciden exacto.
    @Desde, @Hasta  fechas obligatorias, inclusivas, maximo 31 dias (Colombia). CreationDate en UTC,
             igual que dbo.spConsultarNotificacionesFactura.
    @Max     maximo de filas (las mas recientes), 1 a 20000

  Ejemplo:
    EXEC dbo.spNotificacionesPorCorreo @Email = N'recepcionfecm@fe.epssanitas.com', @Desde = '20260930', @Hasta = '20261015';

  Rendimiento: el filtro por fecha usa IX_EDN_Status_CreationDate_Id (sql/indicesNotificacionesFactura.sql)
  con dos busquedas (Status 0 y 1); el LIKE sobre Email se evalua solo dentro del rango.
*/

CREATE OR ALTER PROCEDURE dbo.spNotificacionesPorCorreo
    @Email NVARCHAR(254),
    @Desde DATE,
    @Hasta DATE,
    @Max   INT = 5000
AS
BEGIN
    SET NOCOUNT ON;

    SET @Email = LTRIM(RTRIM(@Email));
    IF @Email IS NULL OR @Email = N'' OR CHARINDEX(N'@', @Email) = 0
        THROW 50020, 'Email es obligatorio y debe ser un correo', 1;
    IF @Desde IS NULL OR @Hasta IS NULL
        THROW 50021, 'Desde y hasta son obligatorias', 1;
    IF @Desde > @Hasta OR DATEDIFF(DAY, @Desde, @Hasta) >= 31
        THROW 50022, 'Indique un rango ordenado de maximo 31 dias incluyendo ambas fechas', 1;
    IF @Max IS NULL OR @Max < 1 OR @Max > 20000
        THROW 50023, '@Max debe estar entre 1 y 20000', 1;

    -- Dias de Colombia inclusivos, igual que spConsultarNotificacionesFactura
    DECLARE @Inicio DATETIME2 = DATEADD(HOUR, 5, CAST(@Desde AS DATETIME2));
    DECLARE @FinExclusivo DATETIME2 = DATEADD(HOUR, 5, DATEADD(DAY, 1, CAST(@Hasta AS DATETIME2)));

    -- Los comodines de LIKE en el correo se buscan como texto ([ primero para no escapar el escape)
    DECLARE @Patron NVARCHAR(400) = N'%' + REPLACE(REPLACE(REPLACE(@Email, N'[', N'[[]'), N'%', N'[%]'), N'_', N'[_]') + N'%';

    SELECT TOP (@Max)
        A.InvoiceNumber AS Factura,     -- NULL si el documento no es una factura
        C.Id,
        C.ElectronicDocumentId,
        C.Email,
        C.Status,                       -- 0 = aun no enviado, 1 = enviado
        C.CreationDate,
        C.ShippingDate
    FROM Billing.ElectronicDocumentNotification AS C
    INNER JOIN Billing.ElectronicDocument AS B ON B.Id = C.ElectronicDocumentId
    LEFT JOIN Billing.Invoice AS A ON A.Id = B.EntityId
    WHERE C.Status IN (0, 1)
      AND C.CreationDate >= @Inicio
      AND C.CreationDate < @FinExclusivo
      AND C.Email LIKE @Patron
    ORDER BY C.CreationDate DESC, C.Id DESC
    OPTION (RECOMPILE);
END
GO
