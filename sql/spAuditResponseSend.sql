/*
  Procedimiento que usa la auditoria de SendGrid para leer la empresa de la base.
  Ejecutar en CADA base de cliente configurada en el frontend (Eventos de rechazos > Bases).

  SQL Server solo aporta la empresa (NIT, DV y nombre de dbo.INEMPRESU). Los rechazos de
  SendGrid y la configuracion de bases se guardan en MongoDB (colecciones auditresponsesend
  y basesauditoria).

  Solo devuelve NIT, DV y nombre: INEMPRESU tambien guarda secretos (IHCE_ClientSecret,
  TOKENMIPRES) y logos.
*/

CREATE OR ALTER PROCEDURE dbo.spAuditResponseSendEmpresa
AS
BEGIN
    SET NOCOUNT ON;

    SELECT TOP 1
        RTRIM(INDNUMIDE) AS nit,
        INDDIGVER        AS digitoVerificacion,
        RTRIM(INDNOMEMP) AS nombre
    FROM dbo.INEMPRESU;
END
GO
