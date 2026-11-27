export const dominioDeCorreo = correo => String(correo ?? '').trim().toLowerCase().split('@')[1] ?? '';
export const perteneceAEmpresa = (correo, empresa) => empresa.dominios.includes(dominioDeCorreo(correo));
