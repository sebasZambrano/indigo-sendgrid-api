// Cookie de sesion con el JWT cifrado
export const COOKIE_SESION = 'sesion';

const opciones = () => ({
    httpOnly: true,                                   // JavaScript del navegador no la puede leer
    secure: process.env.NODE_ENV === 'production',    // solo HTTPS en produccion
    sameSite: 'strict',                               // no se envia desde otros sitios (protege de CSRF)
    path: '/api',
});

export const guardarCookieSesion = (res, token, expiraEn) =>
    res.cookie(COOKIE_SESION, token, { ...opciones(), expires: expiraEn });

export const borrarCookieSesion = (res) =>
    res.clearCookie(COOKIE_SESION, opciones());
