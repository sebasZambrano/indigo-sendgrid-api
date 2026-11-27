// Reglas de SendGrid por estado auditado
export const REGLAS = {
    // Rechazo temporal; SendGrid reintenta hasta 72 h y termina en delivered, bounced o dropped
    deferred: { tipoFalla: 'TEMPORAL', esFinal: false },
    // Rechazo permanente (5xx); la direccion pasa a supresion y los siguientes envios quedan dropped
    bounced: { tipoFalla: 'PERMANENTE', esFinal: true },
    // Rechazado por el destino (buzon lleno, politicas, spam); no se reintenta ni se suprime la direccion
    blocked: { tipoFalla: 'BLOQUEO', esFinal: true },
    // SendGrid no lo envio: la direccion esta en una lista de supresion
    dropped: { tipoFalla: 'SUPRIMIDO', esFinal: true },
};

// Estados de SendGrid que se auditan
export const ESTADOS_AUDITADOS = Object.keys(REGLAS);

// Estados en que puede terminar un deferred
export const ESTADOS_RESOLUCION = ['delivered', 'bounced', 'blocked', 'dropped'];
