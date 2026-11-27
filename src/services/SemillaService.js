import { transaccion } from '../core/transaccion.js';

// Catalogo de tipos de acceso. El frontend usa el codigo para decidir quien entra a la ruta.
const ACCESS_TYPES = [
    { codigo: 'PUBLICA', nombre: 'Pública', descripcion: 'Visible para todos, con o sin sesión' },
    { codigo: 'PRIVADA', nombre: 'Privada', descripcion: 'Requiere sesión iniciada' },
    { codigo: 'SOLO_INVITADO', nombre: 'Solo invitado', descripcion: 'Solo sin sesión (ej. login y registro); con sesión redirige al inicio' },
];

// Rutas iniciales: sin ellas no se podria entrar al login ni a la configuracion de rutas
const RUTAS_INICIALES = [
    { path: '/login', componente: 'Login', titulo: 'Iniciar sesión', accessType: 'SOLO_INVITADO', orden: 1 },
    // Privada: crear usuarios exige sesion (POST /api/auth/registro)
    { path: '/registro', componente: 'Registro', titulo: 'Crear cuenta', accessType: 'PRIVADA', orden: 2 },
    { path: '/facturas', componente: 'Facturas', titulo: 'Facturas', accessType: 'PRIVADA', orden: 3 },
    { path: '/configuracion/rutas', componente: 'ConfiguracionRutas', titulo: 'Rutas', accessType: 'PRIVADA', orden: 4 },
];

// Datos iniciales al arrancar. Idempotente: agrega los tipos de acceso que falten, crea las rutas
// solo si la coleccion esta vacia y deja el orden consecutivo (1..n). Todo en una transaccion.
export default class SemillaService {
    constructor({ accessTypes, rutas, rutaService }) {
        this.accessTypes = accessTypes;
        this.rutas = rutas;
        this.rutaService = rutaService;
    }

    async cargar() {
        const { creadas, renumeradas } = await transaccion(async (session) => {
            await this.accessTypes.asegurar(ACCESS_TYPES, { session });

            let nuevas = 0;
            if (await this.rutas.contar({ session }) === 0) {
                const tipos = await this.accessTypes.listar({ session });
                const idPorCodigo = Object.fromEntries(tipos.map((t) => [t.codigo, t._id]));
                await this.rutas.crearVarias(
                    RUTAS_INICIALES.map((r) => ({ ...r, accessType: idPorCodigo[r.accessType] })),
                    { session },
                );
                nuevas = RUTAS_INICIALES.length;
            }
            return { creadas: nuevas, renumeradas: await this.rutaService.normalizarOrden({ session }) };
        });

        if (creadas) {
            console.log(`✅ Rutas iniciales creadas en rutasseguridad: ${RUTAS_INICIALES.map((r) => r.path).join(', ')}`);
        }
        if (renumeradas) {
            console.log(`✅ Orden de rutas renumerado (1..n): ${renumeradas} ruta(s) ajustada(s)`);
        }
    }
}
