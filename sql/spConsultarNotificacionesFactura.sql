/*
  Notificaciones por correo de los documentos electronicos de facturas.
  Ejecutar en CADA base de cliente configurada en el frontend (Eventos de rechazos > Bases).

  Billing.Invoice (A) -> Billing.ElectronicDocument (B, por EntityId) -> Billing.ElectronicDocumentNotification (C)

  Parametros (hay que indicar @Facturas o @Status):
    @Facturas  arreglo JSON con los numeros de factura, ej. '["CS307738","QC231168"]'; NULL o [] = cualquier factura
    @Status    NULL = todas, 0 = aun no enviada, 1 = enviada
    @Max       maximo de filas (las mas recientes)
    @Desde, @Hasta fechas obligatorias, inclusivas, maximo 365 dias (Colombia)

  Ejemplos:
    EXEC dbo.spConsultarNotificacionesFactura @Facturas = N'["CS307738"]', @Desde = '20261001', @Hasta = '20261022';
    EXEC dbo.spConsultarNotificacionesFactura @Status = 0, @Desde = '20261001', @Hasta = '20261022';
    EXEC dbo.spConsultarNotificacionesFactura @Facturas = N'[]', @Status = 0, @Desde = '20261001', @Hasta = '20261022';

  Rendimiento: aplicar los indices de sql/indicesNotificacionesFactura.sql tras revisar indices equivalentes.
  Diagnostico: sql/diagnosticoNotificaciones.sql. No se incrementa el timeout del backend.
*/

CREATE OR ALTER PROCEDURE dbo.spConsultarNotificacionesFactura
    @Facturas NVARCHAR(MAX) = NULL,
    @Status   BIT = NULL,
    @Max      INT = 500,
    @Desde    DATE = NULL,
    @Hasta    DATE = NULL,
    @Orden    VARCHAR(4) = 'DESC'
AS
BEGIN
    SET NOCOUNT ON;
    SET @Orden = UPPER(LTRIM(RTRIM(@Orden)));
    IF @Orden IS NULL OR @Orden NOT IN ('ASC', 'DESC')
        THROW 50016, 'Orden debe ser ASC o DESC', 1;

    IF @Desde IS NULL OR @Hasta IS NULL
        THROW 50013, 'Desde y hasta son obligatorias', 1;
    IF @Desde > @Hasta OR DATEDIFF(DAY, @Desde, @Hasta) >= 365
        THROW 50014, 'Indique un rango ordenado de maximo 365 dias incluyendo ambas fechas', 1;
    IF @Desde < '17530101' OR @Hasta >= '99991231'
        THROW 50015, 'Fechas fuera del rango permitido', 1;

    -- Dias de Colombia inclusivos. CreationDate se interpreta almacenada en UTC.
    -- Limites calculados una vez; no aplicar funciones sobre la columna indexada.
    DECLARE @Inicio DATETIME2 = DATEADD(HOUR, 5, CAST(@Desde AS DATETIME2));
    DECLARE @FinExclusivo DATETIME2 = DATEADD(HOUR, 5, DATEADD(DAY, 1, CAST(@Hasta AS DATETIME2)));

    -- NULL, texto vacio y arreglo vacio representan ausencia de filtro.
    SET @Facturas = NULLIF(LTRIM(RTRIM(@Facturas)), N'');

    IF @Facturas IS NOT NULL
    BEGIN
        IF ISJSON(@Facturas) <> 1 OR LEFT(@Facturas, 1) <> N'['
            THROW 50010, '@Facturas debe ser un arreglo JSON, ej. ["CS307738"]', 1;

        -- No aceptar objetos, numeros, booleanos ni elementos vacios como facturas.
        IF EXISTS (
            SELECT 1 FROM OPENJSON(@Facturas)
            WHERE [type] <> 1 OR NULLIF(LTRIM(RTRIM([value])), N'') IS NULL
                OR LEN([value]) > 50
        )
            THROW 50010, '@Facturas debe contener numeros de factura como cadenas de texto no vacias', 1;

        IF NOT EXISTS (SELECT 1 FROM OPENJSON(@Facturas))
            SET @Facturas = NULL;
    END;

    IF @Facturas IS NULL AND @Status IS NULL
        THROW 50011, 'Indique @Facturas o @Status para no recorrer todas las notificaciones', 1;

    IF @Max IS NULL OR @Max < 1 OR @Max > 5000
        THROW 50012, '@Max debe estar entre 1 y 5000', 1;

    IF @Facturas IS NOT NULL
    BEGIN
        -- Tabla temporal (no variable): tiene estadisticas. VARCHAR para no convertir InvoiceNumber;
        -- COLLATE DATABASE_DEFAULT evita conflictos de colacion entre tempdb y la base.
        CREATE TABLE #Facturas (Factura VARCHAR(50) COLLATE DATABASE_DEFAULT NOT NULL PRIMARY KEY);

        INSERT INTO #Facturas (Factura)
        SELECT DISTINCT LTRIM(RTRIM(f.Factura))
        FROM OPENJSON(@Facturas) WITH (Factura VARCHAR(50) '$') AS f
        WHERE NULLIF(LTRIM(RTRIM(f.Factura)), '') IS NOT NULL;

        -- Por facturas: se parte de las facturas pedidas
        SELECT TOP (@Max)
            A.InvoiceNumber AS Factura,
            C.Id,
            C.ElectronicDocumentId,
            C.Email,
            C.Status,           -- 0 = aun no enviado, 1 = enviado
            C.CreationDate,
            C.ShippingDate
        FROM #Facturas AS L
        INNER JOIN Billing.Invoice AS A
            ON A.InvoiceNumber = L.Factura
        INNER JOIN Billing.ElectronicDocument AS B
            ON B.EntityId = A.Id
        INNER JOIN Billing.ElectronicDocumentNotification AS C
            ON C.ElectronicDocumentId = B.Id
        WHERE (@Status IS NULL OR C.Status = @Status)
          AND C.CreationDate >= @Inicio
          AND C.CreationDate < @FinExclusivo
        ORDER BY
            CASE WHEN @Orden = 'ASC' THEN C.CreationDate END ASC,
            CASE WHEN @Orden = 'DESC' THEN C.CreationDate END DESC,
            CASE WHEN @Orden = 'ASC' THEN C.Id END ASC,
            CASE WHEN @Orden = 'DESC' THEN C.Id END DESC
        OPTION (RECOMPILE);
    END
    ELSE
    BEGIN
        -- Primero materializar solo las claves de las notificaciones elegibles.
        -- EXISTS conserva la exclusion de notificaciones sin factura y evita
        -- seleccionar TOP antes de verificar la relacion con Billing.Invoice.
        -- El indice (Status, CreationDate DESC, Id DESC) permite leer en orden.
        SELECT TOP (@Max)
            C.Id,
            C.CreationDate
        INTO #NotificacionesRecientes
        FROM Billing.ElectronicDocumentNotification AS C
        WHERE C.Status = @Status
          AND C.CreationDate >= @Inicio
          AND C.CreationDate < @FinExclusivo
          AND EXISTS (
              SELECT 1
              FROM Billing.ElectronicDocument AS B
              INNER JOIN Billing.Invoice AS A ON A.Id = B.EntityId
              WHERE B.Id = C.ElectronicDocumentId
          )
        ORDER BY
            CASE WHEN @Orden = 'ASC' THEN C.CreationDate END ASC,
            CASE WHEN @Orden = 'DESC' THEN C.CreationDate END DESC,
            CASE WHEN @Orden = 'ASC' THEN C.Id END ASC,
            CASE WHEN @Orden = 'DESC' THEN C.Id END DESC
        OPTION (RECOMPILE);

        -- Leer correos y demas detalles unicamente para las claves seleccionadas.
        SELECT
            A.InvoiceNumber AS Factura,
            C.Id,
            C.ElectronicDocumentId,
            C.Email,
            C.Status,
            C.CreationDate,
            C.ShippingDate
        FROM #NotificacionesRecientes AS R
        INNER JOIN Billing.ElectronicDocumentNotification AS C ON C.Id = R.Id
        INNER JOIN Billing.ElectronicDocument AS B ON B.Id = C.ElectronicDocumentId
        INNER JOIN Billing.Invoice AS A ON A.Id = B.EntityId
        ORDER BY
            CASE WHEN @Orden = 'ASC' THEN R.CreationDate END ASC,
            CASE WHEN @Orden = 'DESC' THEN R.CreationDate END DESC,
            CASE WHEN @Orden = 'ASC' THEN R.Id END ASC,
            CASE WHEN @Orden = 'DESC' THEN R.Id END DESC
        OPTION (RECOMPILE);
    END
END
GO
