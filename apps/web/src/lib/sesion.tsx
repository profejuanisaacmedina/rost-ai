import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from './api';

export type Rol = 'superadmin' | 'admin' | 'jefe_rrhh' | 'rrhh' | 'planilla' | 'supervisor' | 'recepcion' | 'empleado';
export type Permiso = 'plataforma' | 'usuarios.gestionar' | 'empresa.config' | 'estructura.gestionar' | 'empleados.ver'
  | 'empleados.gestionar' | 'rostros.gestionar' | 'marcaciones.ver' | 'marcaciones.manual' | 'auditoria.ver' | 'portal'
  | 'salud.ver' | 'procesos.gestionar' | 'solicitudes.ver' | 'saldos.ajustar' | 'ia.consultar' | 'chat.atender' | 'visitas.registrar' | 'evaluaciones.ver'
  | 'planilla.ver' | 'planilla.gestionar' | 'planilla.aprobar' | 'documentos.gestionar' | 'documentos.firmar' | 'visitas.administrar' | 'desempeno.gestionar' | 'desempeno.evaluar';

export interface Yo {
  id: string;
  email: string;
  nombre: string;
  rol: Rol;
  empleado_id: string | null;
  debe_cambiar: boolean;
  metodo: 'clave' | 'rostro' | 'directorio';
  permisos: Permiso[];
  empresa: { id: string; codigo: string; nombre: string; zona_horaria: string; pais: string; sector: 'privado' | 'publico'; tipo_estatal: 'centralizada' | 'descentralizada' | null; modulos: string[]; tiene_logo: boolean } | null;
}

interface Ctx {
  yo: Yo | null;
  cargando: boolean;
  recargar: () => Promise<void>;
  salir: () => Promise<void>;
  puede: (p: Permiso) => boolean;
}

const SesionCtx = createContext<Ctx>(null!);

export function SesionProvider({ children }: { children: ReactNode }) {
  const [yo, setYo] = useState<Yo | null>(null);
  const [cargando, setCargando] = useState(true);

  const recargar = useCallback(async () => {
    try { setYo(await api.get<Yo>('/auth/yo')); } catch { setYo(null); } finally { setCargando(false); }
  }, []);

  useEffect(() => {
    recargar();
    const fin = () => setYo(null);
    window.addEventListener('rostai:sesion-terminada', fin);
    return () => window.removeEventListener('rostai:sesion-terminada', fin);
  }, [recargar]);

  const salir = useCallback(async () => {
    await api.post('/auth/salir').catch(() => {});
    setYo(null);
  }, []);

  const puede = useCallback((p: Permiso) => !!yo?.permisos.includes(p), [yo]);

  return <SesionCtx.Provider value={{ yo, cargando, recargar, salir, puede }}>{children}</SesionCtx.Provider>;
}

export const useSesion = () => useContext(SesionCtx);

export const NOMBRE_ROL: Record<Rol, string> = {
  superadmin: 'Superadministrador', admin: 'Administrador', jefe_rrhh: 'Jefe de Recursos Humanos', rrhh: 'Recursos Humanos', planilla: 'Analista de planilla', supervisor: 'Supervisor', recepcion: 'Recepción', empleado: 'Empleado',
};
