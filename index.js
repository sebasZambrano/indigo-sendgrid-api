import express from 'express'
import morgan from 'morgan'
import {Server as Socketserver } from 'socket.io'
import http from 'http'
import cors from 'cors'
import bodyParser from 'body-parser'
import cookieParser from 'cookie-parser'
import conexion from './src/conexion/bd.js'
import sendgridRouter from './src/routes/sendgrid.js'
import sendgridIpsRouter from './src/routes/sendgridIps.js'
import auditoriaRouter from './src/routes/auditoria.js'
import configuracionRouter from './src/routes/configuracion.js'
import rolesRouter from './src/routes/roles.js'
import { permitir } from './src/auth/permisos.js'
import authRouter from './src/routes/auth.js'
import rutasRouter from './src/routes/rutas.js'
import catalogosRouter from './src/routes/catalogos.js'
import serviciosRouter from './src/routes/servicios.js'
import notificacionesRouter from './src/routes/notificaciones.js'
import droppedRouter from './src/routes/dropped.js'
import empresasDominiosRouter from './src/routes/empresasDominios.js'
import { eventosTiempoReal } from './src/core/eventosTiempoReal.js'
import { usuariosService } from './src/conexion/seguridad.js'
import autenticar from './src/middlewares/autenticar.js'
// Ademas de la accion, ejecutar exige el rol configurado en la vista (rutasseguridad.roles)
import { exigirRolDeVista } from './src/middlewares/exigirRolDeVista.js'
import auditoriaUsuariosRouter from './src/routes/auditoriaUsuarios.js'
import { auditoriaUsuariosService } from './src/conexion/auditoriaUsuarios.js'
import { crearAuditarPeticion } from './src/middlewares/auditarPeticion.js'
import { verificarToken } from './src/auth/token.js'
import { COOKIE_SESION } from './src/auth/cookie.js'
//import router from './routes/apis.js'
//import login from './routes/auth.js'

import dot from 'dotenv'
//import db from './database/db.js'


const app = express()



//Creamos el servidor con el modulo http
const server = http.createServer(app)
const io = new Socketserver(server)

//conexion de middlewares
app.use(cookieParser())
// Antes de CORS y los parsers: incluye preflight, JSON invalido, 404 y errores HTTP.
app.use('/api', crearAuditarPeticion(auditoriaUsuariosService, async req => {
    const token = req.cookies?.[COOKIE_SESION];
    return token ? verificarToken(token) : null;
}))
app.use(cors())
app.use(morgan('dev'))
app.use(bodyParser.urlencoded({ extended: false}))
app.use(bodyParser.json())

//rutas
app.use('/api/auth', authRouter)
app.use('/api/auditoria-usuarios', autenticar, permitir('configuracion.administrar'), auditoriaUsuariosRouter)
app.use('/api/servicios', autenticar, permitir('configuracion.administrar'), exigirRolDeVista('EstadoServicios'), serviciosRouter)
app.use('/api/roles', autenticar, rolesRouter)
app.use('/api/rutas', rutasRouter)
app.use('/api/catalogos', autenticar, catalogosRouter)
// Logo publico (GET); cambiarlo o quitarlo exige sesion (ver el router)
app.use('/api/configuracion', configuracionRouter)
app.use('/api/sendgrid/auditoria', autenticar, exigirRolDeVista('Auditoria'), auditoriaRouter)
app.use('/api/sendgrid-ips', autenticar, permitir('sendgrid.ips.administrar'), exigirRolDeVista('AccesoIpSendgrid'), sendgridIpsRouter)
app.use('/api/sendgrid', autenticar, permitir('facturas.consultar'), exigirRolDeVista('Facturas'), sendgridRouter)
// Notificaciones de facturas en SQL (dbo.spConsultarNotificacionesFactura); mismo permiso que facturas
app.use('/api/notificaciones', autenticar, permitir('facturas.consultar'), exigirRolDeVista('NotificacionesFactura'), notificacionesRouter)
// Envios dropped de SendGrid en vivo (sin asunto: no se pueden asociar a empresa); mismo permiso que facturas
app.use('/api/empresas-dominios', autenticar, empresasDominiosRouter)
app.use('/api/dropped', autenticar, permitir('facturas.consultar'), exigirRolDeVista('Dropped'), droppedRouter)



// Conexiones publicas solo reciben cambios de apariencia; datos requiere sesion valida.
io.use(async (socket, next) => {
    try {
        const cookies = Object.fromEntries((socket.request.headers.cookie ?? '').split(';').map(c => c.trim().split(/=(.*)/s).slice(0,2)));
        const token = cookies[COOKIE_SESION];
        if (token) {
            const identidad = await verificarToken(decodeURIComponent(token));
            await usuariosService.obtenerSesion(identidad.id);
            socket.data.expiraEn = identidad.expiraEn;
            socket.data.autenticado = true;
        }
        next();
    } catch { next(new Error('Sesion de socket invalida')); }
});
io.on('connection', socket => {
    socket.join('sitio');
    if (socket.data.autenticado) {
        socket.join('privados');
        const tiempo = Math.max(0, new Date(socket.data.expiraEn).getTime() - Date.now());
        const timer = setTimeout(() => socket.disconnect(true), Math.min(tiempo, 2147483647));
        socket.once('disconnect', () => clearTimeout(timer));
    }
});
eventosTiempoReal.on('cambio', evento => {
    io.to(evento.recurso === 'sitio' ? 'sitio' : 'privados').emit('datos:cambiados', evento);
});

conexion(server)