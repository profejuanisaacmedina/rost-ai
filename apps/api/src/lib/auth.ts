import { hash, verify } from '@node-rs/argon2';
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { config } from './config.js';
import { comoSistema, pool, una, type Tx } from './db.js';
import { sha256, tokenAleatorio } from './cifrado.js';

export type Rol = 'superadmin' | 'admin' | 'jefe_rrhh' | 'rrhh' | 'planilla' | 'supervisor' | 'recepcion' | 'empleado';

export type Permiso =
  | 'plataforma'            // empresas y API keys de IA (superadministrador)
  | 'usuarios.gestionar'
  | 'empresa.config'
  | 'estructura.gestionar'  // dependencias, unidades, jornadas
  | 'empleados.ver'
  | 'empleados.gestionar'
  | 'rostros.gestionar'
  | 'marcaciones.ver'
  | 'marcaciones.manual'
  | 'auditoria.ver'
  | 'salud.ver'             // datos de salud del expediente (sensibles)
  | 'procesos.gestionar'    // configurar procesos y flujos de aprobación
  | 'solicitudes.ver'       // ver solicitudes de otros (dentro del alcance)
  | 'saldos.ajustar'
  | 'ia.consultar'          // Consulta con IA sobre los datos (dentro del alcance)
  | 'chat.atender'          // atender conversaciones escaladas desde el chatbot
  | 'visitas.registrar'     // recepción: registrar visitas
  | 'evaluaciones.ver'      // ver evaluaciones de atención de los empleados
  | 'planilla.ver'          // ver planillas y salarios
  | 'planilla.gestionar'    // datos de pago, catálogos, calcular planillas
  | 'planilla.aprobar'      // aprobar, pagar, generar ACH y cheques
  | 'documentos.gestionar'  // modelos de documentos y generarlos para los empleados
  | 'documentos.firmar'     // firmar resoluciones y certificaciones (firma manuscrita o digital con QR)
  | 'visitas.administrar'   // panel, exportación, eliminación y configuración de visitas
  | 'desempeno.gestionar'   // evaluación del desempeño: plantillas, períodos y evaluar a cualquiera
  | 'desempeno.evaluar'     // evaluar al propio equipo (jefes)
  | 'portal';               // marcar, solicitar y ver lo propio

const PERMISOS: Record<Rol, Permiso[]> = {
  superadmin: ['plataforma'],
  admin: ['usuarios.gestionar', 'empresa.config', 'estructura.gestionar', 'empleados.ver', 'empleados.gestionar',
    'rostros.gestionar', 'marcaciones.ver', 'marcaciones.manual', 'auditoria.ver', 'salud.ver', 'procesos.gestionar',
    'solicitudes.ver', 'saldos.ajustar', 'ia.consultar', 'chat.atender', 'visitas.registrar', 'evaluaciones.ver',
    'planilla.ver', 'planilla.gestionar', 'planilla.aprobar', 'documentos.gestionar', 'documentos.firmar', 'visitas.administrar', 'desempeno.gestionar', 'portal'],
  // Jefe de Recursos Humanos: lo mismo que RRHH y, además, es quien firma los documentos
  jefe_rrhh: ['estructura.gestionar', 'empleados.ver', 'empleados.gestionar', 'rostros.gestionar', 'marcaciones.ver',
    'marcaciones.manual', 'auditoria.ver', 'salud.ver', 'procesos.gestionar', 'solicitudes.ver', 'saldos.ajustar', 'ia.consultar', 'chat.atender',
    'visitas.registrar', 'evaluaciones.ver', 'documentos.gestionar', 'documentos.firmar', 'visitas.administrar', 'desempeno.gestionar', 'portal'],
  rrhh: ['estructura.gestionar', 'empleados.ver', 'empleados.gestionar', 'rostros.gestionar', 'marcaciones.ver',
    'marcaciones.manual', 'salud.ver', 'procesos.gestionar', 'solicitudes.ver', 'saldos.ajustar', 'ia.consultar', 'chat.atender',
    'visitas.registrar', 'evaluaciones.ver', 'documentos.gestionar', 'visitas.administrar', 'desempeno.gestionar', 'portal'],
  // Analista de planilla: salarios, descuentos, pagos y contratos
  planilla: ['empleados.ver', 'planilla.ver', 'planilla.gestionar', 'planilla.aprobar', 'documentos.gestionar', 'portal'],
  supervisor: ['empleados.ver', 'marcaciones.ver', 'solicitudes.ver', 'ia.consultar', 'evaluaciones.ver', 'desempeno.evaluar', 'portal'],
  recepcion: ['visitas.registrar', 'portal'],
  empleado: ['portal'],
};

export const permisosDe = (rol: Rol) => PERMISOS[rol];

export interface Usuario {
  id: string;
  empresa_id: string | null;
  email: string;
  nombre: string;
  rol: Rol;
  empleado_id: string | null;
  debe_cambiar: boolean;
  sesion_id: string;
  metodo: 'clave' | 'rostro' | 'directorio';
  /** Dependencias y unidades a las que está limitado (vacío = toda la empresa). */
  alcance: { dependencias: string[]; unidades: string[] };
  /** Módulos contratados por la empresa (vacío para el superadministrador). */
  modulos: string[];
}

export type Vars = { Variables: { usuario: Usuario } };

const COOKIE = 'rostai_sesion';

// ------------------------------------------------------------------ Contraseñas
const OPC = { memoryCost: 19456, timeCost: 2, parallelism: 1 }; // Argon2id, parámetros recomendados por OWASP
export const hashClave = (clave: string) => hash(clave, OPC);
export const verificarClave = (h: string, clave: string) => verify(h, clave).catch(() => false);

export function validarClaveNueva(clave: string): string | null {
  if (clave.length < 10) return 'La contraseña debe tener al menos 10 caracteres.';
  if (!/[a-zA-ZÀ-ÿ]/.test(clave) || !/\d/.test(clave)) return 'La contraseña debe tener letras y números.';
  return null;
}

export function claveTemporal(): string {
  // 12 caracteres fáciles de dictar (sin 0/O, 1/l)
  const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = Buffer.from(tokenAleatorio(24), 'base64url');
  let s = '';
  for (let i = 0; i < 12; i++) s += abc[bytes[i] % abc.length];
  return /\d/.test(s) ? s : s.slice(0, 11) + '7';
}

// ------------------------------------------------------------------ Sesiones
export function ipDe(c: Context): string {
  // Detrás de Cloudflare la IP real la pone el Worker (el cliente no puede falsificarla: el Worker la reemplaza)
  if (config.proxySecreto) return c.req.header('x-rostai-ip') || '';
  return c.req.header('x-forwarded-for')?.split(',')[0].trim() || (c.env as { incoming?: { socket?: { remoteAddress?: string } } })?.incoming?.socket?.remoteAddress || '';
}

export async function crearSesion(c: Context, tx: Tx, usuarioId: string, metodo: Usuario['metodo']) {
  const token = tokenAleatorio();
  const expira = new Date(Date.now() + config.sesionHoras * 3600_000);
  await tx.query('insert into sesiones (usuario_id, token_hash, metodo, expira, ip, agente) values ($1, $2, $3, $4, $5, $6)', [
    usuarioId, sha256(token), metodo, expira, ipDe(c), (c.req.header('user-agent') || '').slice(0, 300),
  ]);
  await tx.query('update usuarios set ultimo_acceso = now(), intentos_fallidos = 0, bloqueado_hasta = null where id = $1', [usuarioId]);
  setCookie(c, COOKIE, token, {
    httpOnly: true, sameSite: 'Lax', secure: config.produccion, path: '/', expires: expira,
  });
}

export async function cerrarSesion(c: Context) {
  const token = getCookie(c, COOKIE);
  olvidarSesiones();
  if (token) await comoSistema((tx) => tx.query('delete from sesiones where token_hash = $1', [sha256(token)]));
  deleteCookie(c, COOKIE, { path: '/' });
}

// Sesiones verificadas hace poco (clave: hash del token). La base puede estar a ~100 ms por viaje, así que
// no se consulta en cada clic. Cualquier petición que modifique algo (no GET) vacía esta memoria
// (ver olvidarSesiones en index.ts): un cambio de rol, una desactivación o un cierre de sesión aplica al instante.
const SESION_TTL_MS = 15_000;
const sesionesRecientes = new Map<string, { u: Usuario; hasta: number }>();
export const olvidarSesiones = () => sesionesRecientes.clear();

async function cargarUsuario(token: string): Promise<Usuario | null> {
  const hash = sha256(token).toString('hex');
  const ya = sesionesRecientes.get(hash);
  if (ya && ya.hasta > Date.now()) return ya.u;
  // Un solo viaje: transacción del sistema + consulta (el hash es hexadecimal, seguro como texto)
  const r = (await pool.query(`begin; select set_config('app.bypass', 'on', true);
    select u.id, u.empresa_id, u.email, u.nombre, u.rol, u.empleado_id, u.debe_cambiar, s.id as sesion_id, s.metodo,
           coalesce(e.modulos, '{}') as modulos,
           coalesce((select array_agg(a.dependencia_id) from usuario_alcances a where a.usuario_id = u.id and a.dependencia_id is not null), '{}') as dependencias,
           coalesce((select array_agg(a.unidad_id) from usuario_alcances a where a.usuario_id = u.id and a.unidad_id is not null), '{}') as unidades
      from sesiones s join usuarios u on u.id = s.usuario_id
      left join empresas e on e.id = u.empresa_id
     where s.token_hash = decode('${hash}', 'hex') and s.expira > now() and u.activo and (u.empresa_id is null or e.activo);
    commit;`)) as unknown as { rows: Record<string, any>[] }[];
  const fila = r[2]?.rows[0];
  if (!fila) { sesionesRecientes.delete(hash); return null; }
  const { dependencias, unidades, ...resto } = fila;
  const u = { ...resto, alcance: { dependencias, unidades } } as Usuario;
  if (sesionesRecientes.size > 5000) sesionesRecientes.clear();
  sesionesRecientes.set(hash, { u, hasta: Date.now() + SESION_TTL_MS });
  return u;
}

/** Exige sesión válida. Rechaza también cuentas que deben cambiar su contraseña (salvo las rutas de cuenta). */
export const requiereSesion: MiddlewareHandler<Vars> = async (c, next) => {
  const token = getCookie(c, COOKIE);
  const u = token ? await cargarUsuario(token) : null;
  if (!u) throw new HTTPException(401, { message: 'Tu sesión terminó. Vuelve a entrar.' });
  if (u.debe_cambiar && !c.req.path.startsWith('/api/cuenta') && !c.req.path.startsWith('/api/auth')) {
    throw new HTTPException(403, { message: 'Debes cambiar tu contraseña antes de continuar.' });
  }
  c.set('usuario', u);
  await next();
};

export function requierePermiso(...permisos: Permiso[]): MiddlewareHandler<Vars> {
  return async (c, next) => {
    const u = c.get('usuario');
    if (!permisos.every((p) => PERMISOS[u.rol].includes(p))) {
      throw new HTTPException(403, { message: 'No tienes permiso para esta acción.' });
    }
    await next();
  };
}

export const puede = (u: Usuario, p: Permiso) => PERMISOS[u.rol].includes(p);

/** Módulos opcionales que la plataforma puede activar por empresa. Los demás (asistencia, empleados, estructura) siempre están. */
export const MODULOS = ['kiosco', 'solicitudes', 'asistente', 'consulta_ia', 'visitas', 'carnet', 'planilla', 'documentos', 'desempeno'] as const;
export type Modulo = (typeof MODULOS)[number];

export function requiereModulo(m: Modulo): MiddlewareHandler<Vars> {
  return async (c, next) => {
    const u = c.get('usuario');
    if (!u.modulos.includes(m)) throw new HTTPException(403, { message: 'Este módulo no está habilitado para tu empresa.' });
    await next();
  };
}

/** Empresa del usuario (los superadministradores no tienen). */
export function empresaDe(u: Usuario): string {
  if (!u.empresa_id) throw new HTTPException(400, { message: 'Esta acción es para usuarios de una empresa.' });
  return u.empresa_id;
}

/**
 * Filtro SQL de alcance sobre una tabla de empleados con alias `e`.
 * Supervisor sin alcance asignado: solo su equipo directo.
 */
export function filtroAlcance(u: Usuario, params: unknown[], alias = 'e'): string {
  const { dependencias, unidades } = u.alcance;
  if (dependencias.length || unidades.length) {
    params.push(dependencias, unidades);
    return ` and (${alias}.dependencia_id = any($${params.length - 1}::uuid[]) or ${alias}.unidad_id = any($${params.length}::uuid[]))`;
  }
  if (u.rol === 'supervisor') {
    params.push(u.empleado_id);
    return ` and ${alias}.jefe_id = $${params.length}`;
  }
  return '';
}

// ------------------------------------------------------------------ Auditoría
export async function auditar(tx: Tx, c: Context, u: Pick<Usuario, 'id' | 'empresa_id'> | null, accion: string, entidad: string,
  entidadId?: string | null, detalle?: unknown) {
  await tx.query('insert into auditoria (empresa_id, usuario_id, accion, entidad, entidad_id, detalle, ip) values ($1, $2, $3, $4, $5, $6, $7)', [
    u?.empresa_id ?? null, u?.id ?? null, accion, entidad, entidadId ?? null, detalle === undefined ? null : JSON.stringify(detalle), ipDe(c),
  ]);
}
