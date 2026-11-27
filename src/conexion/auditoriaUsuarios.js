import AuditoriaUsuario from '../models/auditoriaUsuario.js';
import AuditoriaUsuarioRepository from '../repositories/AuditoriaUsuarioRepository.js';
import IAuditoriaUsuarioRepository from '../interfaces/IAuditoriaUsuarioRepository.js';
import { verificar } from '../interfaces/interfaz.js';
import AuditoriaUsuarioService from '../services/AuditoriaUsuarioService.js';
import { transaccion } from '../core/transaccion.js';
export const auditoriaUsuariosService = new AuditoriaUsuarioService(
    verificar(new AuditoriaUsuarioRepository(AuditoriaUsuario), IAuditoriaUsuarioRepository), transaccion,
);
