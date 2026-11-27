import dns from 'node:dns';
import mongoose from 'mongoose';
import { INDIGO_CONFIG } from '../env/env.js';
import { cargarSemillas } from './semillas.js';
// Registra los modelos para que sus colecciones se creen al conectar
import '../models/usuario.js';
import '../models/auditoriaUsuario.js';
import '../models/rol.js';
import '../models/accessType.js';
import '../models/rutaSeguridad.js';
import '../models/baseAuditoria.js';
import '../models/rechazoSendgrid.js';
import '../models/configuracionSitio.js';
import '../models/newRelicEnviado.js';
import '../models/retencionAuditoria.js';

const { mongo } = INDIGO_CONFIG;

// Crea las colecciones (y sus indices) de todos los modelos si no existen
const crearColecciones = async () => {
    const modelos = Object.values(mongoose.models);
    await Promise.all(modelos.map((modelo) => modelo.init()));
    return modelos.map((modelo) => modelo.collection.collectionName);
};

// Conexion a MongoDB (usuarios, rutas y catalogos)
export const conectarMongo = async () => {
    if (!mongo.uri || !mongo.dbName) {
        throw new Error('Faltan MONGOURI y/o BDNAME en el .env');
    }

    // mongodb+srv:// resuelve el cluster con consultas DNS SRV/TXT. En algunos equipos Windows
    // (VPN, antivirus) Node queda con DNS 127.0.0.1 y falla con 'querySrv ECONNREFUSED'.
    // dns.setServers solo afecta dns.resolve* (SRV/TXT), no las conexiones a SQL ni SendGrid.
    if (mongo.dns.length) {
        dns.setServers(mongo.dns);
    }

    await mongoose.connect(mongo.uri, {
        dbName: mongo.dbName,
        serverSelectionTimeoutMS: 20000,
    });

    const colecciones = await crearColecciones();
    console.log(`✅ Colecciones de MongoDB listas: ${colecciones.join(', ')}`);

    await cargarSemillas();
};
