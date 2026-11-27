// Composicion de dependencias: solo este modulo conoce los modelos concretos.
import mongoose from 'mongoose';
import Rol from '../models/rol.js';
import Usuario from '../models/usuario.js';
import { RolesRepository } from '../repository/rolesRepository.js';
import { UsuariosRepository } from '../repository/usuariosRepository.js';
import { SesionEscritura } from '../repository/sesionEscritura.js';
import { RolesService } from '../service/rolesService.js';
import { UsuariosService } from '../service/usuariosService.js';
import { ACCIONES } from '../auth/permisos.js';
import { generarToken } from '../auth/token.js';
const rolesRepository = new RolesRepository(Rol);
const usuariosRepository = new UsuariosRepository(Usuario);
const sesionEscritura = new SesionEscritura(mongoose.connection);
export const rolesService = new RolesService(rolesRepository, usuariosRepository, sesionEscritura, ACCIONES);
export const usuariosService = new UsuariosService(usuariosRepository, rolesService, sesionEscritura, generarToken);
