// Solo para migracion: los codigos antiguos se convierten una vez a referencias.
// La autenticacion y las asignaciones no usan este mapa.
export function convertirReferenciasRoles(valores, catalogo) {
    if (!Array.isArray(valores)) throw new Error('La lista de roles no es valida');
    const porCodigo = new Map(catalogo.map(rol => [rol.codigo, String(rol._id)]));
    return [...new Set(valores.map(valor => {
        const texto = String(valor);
        if (/^[a-f0-9]{24}$/i.test(texto)) return texto.toLowerCase();
        const id = porCodigo.get(texto);
        if (!id) throw new Error(`Referencia de rol sin correspondencia: ${texto}`);
        return id;
    }))];
}
