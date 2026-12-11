import {
  Bell, BookOpen, Bot, Building2, CalendarDays, ClipboardList, Clock, ContactRound, DoorOpen, FileClock, Fingerprint, FolderOpen, Headset, Inbox,
  FileText, HandCoins, Landmark, LayoutDashboard, ListChecks, LogOut, Mail, Menu, MonitorSmartphone, Network, Receipt, Send, Settings2, ShieldCheck,
  SlidersHorizontal, Sparkles, Undo2, UserCircle, Wallet, ClipboardCheck, BarChart3, Trash2, Award, ChevronDown,
  UserCog, Users, Workflow, X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ComponentType } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api, blobUrl } from '../lib/api';
import { fechaHora } from '../lib/formato';
import { NOMBRE_ROL, useSesion, type Permiso } from '../lib/sesion';
import { cn, PiePagina } from './ui';

type Modulo = 'kiosco' | 'solicitudes' | 'asistente' | 'consulta_ia' | 'visitas' | 'carnet' | 'planilla' | 'documentos' | 'desempeno';
interface Item { a: string; texto: string; icono: ComponentType<{ className?: string }>; permiso: Permiso; modulo?: Modulo }
const SECCIONES: { titulo: string; items: Item[] }[] = [
  {
    titulo: 'Mi espacio',
    items: [
      { a: '/portal/marcar', texto: 'Marcar asistencia', icono: Fingerprint, permiso: 'portal' },
      { a: '/portal/agenda', texto: 'Mi agenda', icono: CalendarDays, permiso: 'portal' },
      { a: '/portal/solicitudes', texto: 'Mis solicitudes', icono: Send, permiso: 'portal', modulo: 'solicitudes' },
      { a: '/portal/expediente', texto: 'Mis saldos y expediente', icono: FolderOpen, permiso: 'portal' },
      { a: '/portal/carnet', texto: 'Mi carné digital', icono: ContactRound, permiso: 'portal', modulo: 'carnet' },
      { a: '/portal/pagos', texto: 'Mis pagos', icono: Receipt, permiso: 'portal', modulo: 'planilla' },
      { a: '/portal/evaluaciones', texto: 'Mis evaluaciones', icono: Award, permiso: 'portal', modulo: 'desempeno' },
      { a: '/portal/asistente', texto: 'Asistente Rost-AI', icono: Bot, permiso: 'portal', modulo: 'asistente' },
    ],
  },
  {
    titulo: 'Recepción',
    items: [
      { a: '/recepcion/visitas', texto: 'Visitas', icono: DoorOpen, permiso: 'visitas.registrar', modulo: 'visitas' },
      { a: '/recepcion/panel', texto: 'Panel de visitas', icono: BarChart3, permiso: 'visitas.administrar', modulo: 'visitas' },
      { a: '/recepcion/eliminar', texto: 'Eliminar visitas', icono: Trash2, permiso: 'visitas.administrar', modulo: 'visitas' },
    ],
  },
  {
    // Recursos Humanos, agrupado por función
    titulo: 'Personal',
    items: [
      { a: '/rrhh', texto: 'Inicio', icono: LayoutDashboard, permiso: 'empleados.ver' },
      { a: '/rrhh/empleados', texto: 'Empleados', icono: Users, permiso: 'empleados.ver' },
      { a: '/rrhh/marcaciones', texto: 'Marcaciones', icono: Clock, permiso: 'marcaciones.ver' },
    ],
  },
  {
    titulo: 'Gestión del talento',
    items: [
      { a: '/rrhh/solicitudes', texto: 'Solicitudes', icono: ClipboardList, permiso: 'solicitudes.ver', modulo: 'solicitudes' },
      { a: '/rrhh/procesos', texto: 'Procesos y flujos', icono: Workflow, permiso: 'procesos.gestionar', modulo: 'solicitudes' },
      { a: '/rrhh/desempeno', texto: 'Evaluación del desempeño', icono: ClipboardCheck, permiso: 'desempeno.gestionar', modulo: 'desempeno' },
      { a: '/rrhh/desempeno', texto: 'Evaluar a mi equipo', icono: ClipboardCheck, permiso: 'desempeno.evaluar', modulo: 'desempeno' },
      { a: '/documentos/modelos', texto: 'Modelos de documentos', icono: FileText, permiso: 'documentos.gestionar', modulo: 'documentos' },
    ],
  },
  {
    titulo: 'Organización',
    items: [
      { a: '/rrhh/dependencias', texto: 'Dependencias', icono: Building2, permiso: 'empleados.ver' },
      { a: '/rrhh/estructura', texto: 'Organigrama', icono: Network, permiso: 'estructura.gestionar' },
      { a: '/rrhh/catalogos', texto: 'Catálogos', icono: ListChecks, permiso: 'estructura.gestionar' },
    ],
  },
  {
    titulo: 'Asistente e IA',
    items: [
      { a: '/rrhh/atencion', texto: 'Atención de chat', icono: Headset, permiso: 'chat.atender', modulo: 'asistente' },
      { a: '/rrhh/conocimiento', texto: 'Base de conocimiento', icono: BookOpen, permiso: 'procesos.gestionar', modulo: 'asistente' },
      { a: '/rrhh/consulta', texto: 'Consulta con IA', icono: Sparkles, permiso: 'ia.consultar', modulo: 'consulta_ia' },
    ],
  },
  {
    titulo: 'Planilla',
    items: [
      { a: '/planilla/planillas', texto: 'Planillas', icono: Wallet, permiso: 'planilla.ver', modulo: 'planilla' },
      { a: '/planilla/pagos', texto: 'Pagos pendientes', icono: Undo2, permiso: 'planilla.ver', modulo: 'planilla' },
      { a: '/planilla/descuentos', texto: 'Descuentos automáticos', icono: HandCoins, permiso: 'planilla.ver', modulo: 'planilla' },
      { a: '/planilla/entidades', texto: 'Bancos y entidades', icono: Landmark, permiso: 'planilla.ver', modulo: 'planilla' },
      { a: '/planilla/configuracion', texto: 'Configuración', icono: Settings2, permiso: 'planilla.ver', modulo: 'planilla' },
    ],
  },
  {
    titulo: 'Administración',
    items: [
      { a: '/admin/usuarios', texto: 'Usuarios y roles', icono: ShieldCheck, permiso: 'usuarios.gestionar' },
      { a: '/admin/parametros', texto: 'Parámetros laborales', icono: SlidersHorizontal, permiso: 'empresa.config' },
      { a: '/admin/kioscos', texto: 'Kioscos de marcación', icono: MonitorSmartphone, permiso: 'estructura.gestionar', modulo: 'kiosco' },
      { a: '/admin/auditoria', texto: 'Auditoría', icono: FileClock, permiso: 'auditoria.ver' },
    ],
  },
  {
    titulo: 'Plataforma',
    items: [
      { a: '/plataforma/empresas', texto: 'Empresas', icono: Building2, permiso: 'plataforma' },
      { a: '/plataforma/usuarios', texto: 'Superusuarios', icono: UserCog, permiso: 'plataforma' },
      { a: '/plataforma/ia', texto: 'IA y API keys', icono: Bot, permiso: 'plataforma' },
      { a: '/plataforma/correo', texto: 'Correo saliente', icono: Mail, permiso: 'plataforma' },
    ],
  },
];

/** Logo de la empresa (si lo cargó la plataforma). */
export function LogoEmpresa({ className }: { className?: string }) {
  const { yo } = useSesion();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!yo?.empresa?.tiene_logo) { setUrl(null); return; }
    let u: string | null = null;
    blobUrl('/empresa/logo').then((x) => { u = x; setUrl(x); }).catch(() => {});
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [yo?.empresa?.id, yo?.empresa?.tiene_logo]);
  return url ? <img src={url} alt={yo?.empresa?.nombre ?? ''} className={className} /> : null;
}

function Campana() {
  const { yo } = useSesion();
  const nav = useNavigate();
  const loc = useLocation();
  const [d, setD] = useState<{ no_leidas: number; lista: any[] }>({ no_leidas: 0, lista: [] });
  const [abierta, setAbierta] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const leer = () => api.get('/notificaciones').then(setD).catch(() => {});
  useEffect(() => {
    if (!yo?.empresa) return;
    leer();
    const t = setInterval(leer, 30000);
    return () => clearInterval(t);
  }, [yo?.empresa, loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!abierta) return;
    const fuera = (e: MouseEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierta(false); };
    document.addEventListener('mousedown', fuera);
    return () => document.removeEventListener('mousedown', fuera);
  }, [abierta]);
  if (!yo?.empresa) return null;
  async function abrir(n: any) {
    if (!n.leida) await api.post('/notificaciones/leer', { ids: [n.id] });
    setAbierta(false); leer();
    if (n.enlace && n.enlace !== '/notificaciones') nav(n.enlace);
  }
  return (
    <div ref={caja} className="relative">
      <button onClick={() => setAbierta(!abierta)} className="relative rounded-full p-2 text-slate-600 hover:bg-slate-100" aria-label="Notificaciones">
        <Bell className="size-5" />
        {d.no_leidas > 0 && <span className="absolute -right-0.5 -top-0.5 grid min-w-5 place-items-center rounded-full bg-rose-600 px-1 text-[11px] font-bold text-white">{d.no_leidas}</span>}
      </button>
      {abierta && (
        <div className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
            <p className="text-sm font-semibold">Notificaciones</p>
            {d.no_leidas > 0 && <button className="text-xs text-blue-700 hover:underline" onClick={async () => { await api.post('/notificaciones/leer'); leer(); }}>Marcar todas como leídas</button>}
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {d.lista.map((n) => (
              <li key={n.id}>
                <button onClick={() => abrir(n)} className={cn('w-full border-b border-slate-50 px-4 py-2.5 text-left hover:bg-slate-50', !n.leida && 'bg-blue-50/60')}>
                  <p className={cn('text-sm', !n.leida && 'font-semibold')}>{n.titulo}</p>
                  {n.texto && <p className="text-xs text-slate-600">{n.texto}</p>}
                  <p className="mt-0.5 text-[11px] text-slate-400">{fechaHora(n.fecha)}</p>
                </button>
              </li>
            ))}
            {!d.lista.length && <li className="px-4 py-6 text-center text-sm text-slate-500">Sin notificaciones.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function Layout() {
  const { yo, salir, puede } = useSesion();
  const [abierto, setAbierto] = useState(false);
  const loc = useLocation();
  const modulos = yo?.empresa?.modulos ?? [];
  const tiene = (m?: Modulo) => !m || !yo?.empresa || modulos.includes(m);
  const secciones = SECCIONES.map((s) => ({ ...s, items: s.items.filter((i) => puede(i.permiso) && tiene(i.modulo)) })).filter((s) => s.items.length);
  // Secciones plegadas por el usuario (se recuerdan en este navegador); la de la página actual siempre se ve
  const [plegadas, setPlegadas] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('rostai.menu.plegadas') || '[]'); } catch { return []; } });
  const plegar = (titulo: string) => setPlegadas((p) => {
    const n = p.includes(titulo) ? p.filter((x) => x !== titulo) : [...p, titulo];
    localStorage.setItem('rostai.menu.plegadas', JSON.stringify(n));
    return n;
  });
  // Bandeja de aprobaciones: visible para jefes, RRHH y administradores (o cualquiera con algo pendiente)
  const [bandeja, setBandeja] = useState({ pendientes: 0, vencidas: 0 });
  useEffect(() => {
    if (!yo?.empresa || !tiene('solicitudes')) return;
    const leer = () => api.get('/solicitudes/bandeja/cuenta').then(setBandeja).catch(() => {});
    leer();
    window.addEventListener('rostai:bandeja', leer);
    return () => window.removeEventListener('rostai:bandeja', leer);
  }, [yo?.empresa, loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  const verBandeja = !!yo?.empresa && tiene('solicitudes') && (!['empleado', 'recepcion'].includes(yo.rol) || bandeja.pendientes > 0);
  const [chats, setChats] = useState(0);
  useEffect(() => {
    if (!yo?.empresa || !puede('chat.atender') || !tiene('asistente')) return;
    const leer = () => api.get('/chat/atencion/cuenta').then((r) => setChats(r.sin_atender)).catch(() => {});
    leer();
    const t = setInterval(leer, 30000);
    window.addEventListener('rostai:bandeja', leer);
    return () => { clearInterval(t); window.removeEventListener('rostai:bandeja', leer); };
  }, [yo?.empresa, loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  const menu = (
    <nav className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-5 py-5">
        <img src="/marca/rostai-icono.webp" alt="" className="size-11 rounded-xl bg-white object-contain p-0.5" />
        <div className="min-w-0">
          <p className="text-lg font-bold leading-tight text-white">Rost-AI</p>
          <p className="truncate text-xs text-blue-200">{yo?.empresa?.nombre ?? 'Plataforma'}</p>
        </div>
      </div>
      {yo?.empresa?.tiene_logo && <div className="mx-5 mb-4 rounded-lg bg-white p-2"><LogoEmpresa className="mx-auto max-h-12 object-contain" /></div>}
      <div className="flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        {verBandeja && (
          <NavLink to="/aprobaciones" onClick={() => setAbierto(false)}
            className={({ isActive }) => cn('flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition',
              isActive ? 'bg-white/15 font-medium text-white' : 'text-blue-100 hover:bg-white/10 hover:text-white')}>
            <Inbox className="size-4.5 shrink-0" />Por atender
            {bandeja.pendientes > 0 && (
              <span className={cn('ml-auto rounded-full px-2 py-0.5 text-xs font-semibold', bandeja.vencidas ? 'bg-rose-500 text-white' : 'bg-amber-400 text-blue-950')}>{bandeja.pendientes}</span>
            )}
          </NavLink>
        )}
        {secciones.map((s) => {
          const activa = s.items.some((i) => i.a === '/rrhh' ? loc.pathname === '/rrhh' : loc.pathname.startsWith(i.a));
          const plegada = !activa && plegadas.includes(s.titulo);
          return (
          <div key={s.titulo}>
            <button type="button" onClick={() => plegar(s.titulo)} aria-expanded={!plegada} disabled={activa}
              className="group flex w-full items-center px-3 pb-1.5 text-left text-[11px] font-semibold uppercase tracking-wider text-blue-300/80 hover:text-blue-100 disabled:hover:text-blue-300/80">
              {s.titulo}
              {!activa && <ChevronDown className={cn('ml-auto size-3.5 opacity-0 transition group-hover:opacity-100', plegada && '-rotate-90 opacity-100')} />}
            </button>
            {!plegada && s.items.map((i) => (
              <NavLink key={i.a + i.permiso} to={i.a} end={i.a === '/rrhh'} onClick={() => setAbierto(false)}
                className={({ isActive }) => cn('flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition',
                  isActive ? 'bg-white/15 font-medium text-white' : 'text-blue-100 hover:bg-white/10 hover:text-white')}>
                <i.icono className="size-4.5 shrink-0" />{i.texto}
                {i.a === '/rrhh/atencion' && chats > 0 && <span className="ml-auto rounded-full bg-amber-400 px-2 py-0.5 text-xs font-semibold text-blue-950">{chats}</span>}
              </NavLink>
            ))}
          </div>
          );
        })}
      </div>
    </nav>
  );

  return (
    <div className="flex min-h-full">
      <aside className="no-imprimir fixed inset-y-0 left-0 hidden w-64 bg-gradient-to-b from-blue-950 to-blue-900 lg:block">{menu}</aside>
      {abierto && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setAbierto(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-gradient-to-b from-blue-950 to-blue-900">
            <button className="absolute right-3 top-5 text-blue-100" onClick={() => setAbierto(false)} aria-label="Cerrar menú"><X className="size-6" /></button>
            {menu}
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="no-imprimir sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-2 backdrop-blur">
          <button onClick={() => setAbierto(true)} aria-label="Abrir menú" className="text-slate-700 lg:hidden"><Menu className="size-6" /></button>
          <Link to="/" className="flex items-center gap-2 lg:hidden"><img src="/marca/rostai-icono.webp" alt="" className="size-8 object-contain" /><span className="font-semibold text-blue-950">Rost-AI</span></Link>
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <Campana />
            {/* Perfil y salir, a la derecha de la campana */}
            <NavLink to="/perfil" title="Mi perfil"
              className={({ isActive }) => cn('flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm', isActive ? 'bg-blue-50 text-blue-900' : 'text-slate-700 hover:bg-slate-100')}>
              <UserCircle className="size-6 shrink-0 text-blue-800" />
              <span className="hidden min-w-0 text-left leading-tight sm:block">
                <span className="block max-w-44 truncate font-medium">{yo?.nombre}</span>
                <span className="block text-xs text-slate-500">{yo && NOMBRE_ROL[yo.rol]}</span>
              </span>
            </NavLink>
            <button onClick={salir} title="Salir" className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-slate-600 hover:bg-rose-50 hover:text-rose-700">
              <LogOut className="size-5" /><span className="hidden md:inline">Salir</span>
            </button>
          </div>
        </header>
        <main key={loc.pathname} className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8"><Outlet /></main>
        <PiePagina className="border-t border-slate-200" />
      </div>
    </div>
  );
}
