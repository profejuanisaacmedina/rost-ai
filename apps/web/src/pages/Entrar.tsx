import { ArrowLeft, CheckCircle2, Clock, Coffee, Loader2, LogIn, LogOut, MailCheck, ScanFace, Utensils } from 'lucide-react';
import { useEffect, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import type { Human } from '@vladmandic/human';
import CapturaFacial, { type Capturas } from '../components/CapturaFacial';
import { cn, PiePagina } from '../components/ui';
import { api, ErrorApi, ubicacion } from '../lib/api';
import { hora12 } from '../lib/formato';
import { cargarMotor, type Paso } from '../lib/rostro';
import { useSesion } from '../lib/sesion';

type Vista = 'clave' | 'rostro' | 'olvide' | 'asistencia';

/** Diseño de las pantallas de acceso: panel azul de bienvenida con el video del aplicativo de fondo + panel del formulario. */
export function DisenoAcceso({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-full bg-white">
      {/* Panel de bienvenida con video de fondo */}
      <aside className="relative hidden w-[60%] shrink-0 overflow-hidden bg-[#1d1fa6] text-white lg:flex lg:flex-col">
        <video className="absolute inset-0 h-full w-full object-cover" src="/login/rostai-demo.mp4" poster="/login/rostai-demo.jpg"
          autoPlay muted loop playsInline aria-hidden />
        {/* Capa azul: deja ver el aplicativo y mantiene legible el texto */}
        <div className="absolute inset-0 bg-gradient-to-b from-[#3b46f1]/80 via-[#2a2fd0]/78 to-[#1d1fa6]/92" />
        <svg className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.16]" viewBox="0 0 600 800" preserveAspectRatio="none" aria-hidden>
          {[0, 1, 2, 3, 4].map((i) => (
            <path key={i} d={`M ${-80 + i * 40} 820 C ${120 + i * 50} ${520 - i * 30}, ${260 + i * 40} ${260 - i * 20}, ${340 + i * 40} ${-20 + i * 50}`} fill="none" stroke="white" strokeWidth="1.2" />
          ))}
        </svg>
        <div className="relative flex flex-1 flex-col justify-center px-14 xl:px-24">
          <div className="mb-10 grid size-28 place-items-center rounded-full bg-white/95 shadow-xl ring-4 ring-white/25">
            <img src="/marca/rostai-icono.webp" alt="" className="size-24 object-contain" />
          </div>
          <h1 className="text-6xl font-bold leading-[1.1] tracking-tight drop-shadow-sm xl:text-7xl">Hola<br />Rost-AI!<span className="ml-2 inline-block origin-[70%_70%] animate-[saludo_2.5s_ease-in-out_infinite]">👋</span></h1>
          <p className="mt-8 max-w-lg text-lg leading-relaxed text-blue-50 drop-shadow-sm xl:text-xl">
            Controla la asistencia, las solicitudes y el talento de tu equipo en un solo lugar, con reconocimiento facial e inteligencia artificial.
          </p>
        </div>
        <p className="relative px-14 pb-10 text-sm text-blue-100/80 xl:px-24">© {new Date().getFullYear()} Rost-AI. Todos los derechos reservados.</p>
      </aside>

      {/* Panel del formulario */}
      <main className="relative flex min-w-0 flex-1 flex-col bg-white lg:w-[40%]">
        <div className="pointer-events-none absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-indigo-100/60 to-transparent" aria-hidden />
        <div className="relative flex flex-1 flex-col px-6 py-8 sm:px-12 lg:px-10 xl:px-14">
          <img src="/marca/rostai-banner.webp" alt="Rost-AI" className="h-20 w-auto self-start object-contain xl:h-24" />
          <div className="flex flex-1 items-center">
            <div className="w-full max-w-md">{children}</div>
          </div>
        </div>
        <PiePagina className="relative" />
      </main>
    </div>
  );
}

/** Campo con fondo gris claro y línea inferior, como en el diseño. */
export function CampoLinea({ etiqueta, ...p }: InputHTMLAttributes<HTMLInputElement> & { etiqueta: string }) {
  return (
    <label className="block">
      <span className="sr-only">{etiqueta}</span>
      <input {...p} placeholder={p.placeholder ?? etiqueta}
        className="w-full border-0 border-b-2 border-slate-300 bg-slate-50/90 px-3 py-3.5 text-[15px] text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none" />
    </label>
  );
}

const botonNegro = 'flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 py-3.5 text-sm font-semibold text-white transition hover:bg-black disabled:opacity-60';
const botonBorde = 'flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white py-3.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50';
const ErrorTexto = ({ children }: { children: ReactNode }) => <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{children}</p>;

export default function Entrar() {
  const [vista, setVista] = useState<Vista>('clave');
  return (
    <DisenoAcceso>
      {vista === 'clave' && <ConClave ir={setVista} />}
      {vista === 'rostro' && <ConRostro volver={() => setVista('clave')} />}
      {vista === 'olvide' && <Olvide volver={() => setVista('clave')} />}
      {vista === 'asistencia' && <SoloAsistencia volver={() => setVista('clave')} />}
    </DisenoAcceso>
  );
}

function ConClave({ ir }: { ir: (v: Vista) => void }) {
  const { recargar } = useSesion();
  const [email, setEmail] = useState('');
  const [clave, setClave] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [desafio, setDesafio] = useState<Desafio | null>(null);
  async function enviar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true); setError('');
    try {
      const r = await api.post('/auth/entrar', { email, clave });
      if (r.doble_factor) { setDesafio(r); setClave(''); } else await recargar();
    }
    catch (err) { setError((err as Error).message); }
    finally { setEnviando(false); }
  }
  if (desafio) return <CodigoCorreo desafio={desafio} volver={(m) => { setDesafio(null); setError(m ?? ''); }} />;
  return (
    <form onSubmit={enviar}>
      <h2 className="text-4xl font-bold tracking-tight text-slate-900">¡Bienvenido de nuevo!</h2>
      <p className="mt-3 text-[15px] text-slate-500">Entra con tu correo y contraseña, o usa tu rostro.<br />¿No tienes cuenta? Pídela a Recursos Humanos.</p>
      <div className="mt-10 space-y-5">
        <CampoLinea etiqueta="Correo" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <CampoLinea etiqueta="Contraseña" type="password" autoComplete="current-password" required value={clave} onChange={(e) => setClave(e.target.value)} />
      </div>
      <div className="mt-8 space-y-3">
        {error && <ErrorTexto>{error}</ErrorTexto>}
        <button className={botonNegro} disabled={enviando}>{enviando && <Loader2 className="size-4 animate-spin" />}Entrar</button>
        <button type="button" className={botonBorde} onClick={() => ir('rostro')}><ScanFace className="size-5 text-blue-700" />Entrar con mi rostro</button>
        <button type="button" onClick={() => ir('asistencia')}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 py-3.5 text-sm font-semibold text-blue-900 transition hover:border-blue-400 hover:bg-blue-100">
          <Clock className="size-5 text-blue-700" />Solo registrar asistencia
        </button>
      </div>
      <p className="mt-6 text-center text-sm text-slate-500">
        ¿Olvidaste tu contraseña? <button type="button" onClick={() => ir('olvide')} className="font-semibold text-slate-900 underline underline-offset-2">Clic aquí</button>
      </p>
    </form>
  );
}

type Desafio = { desafio: string; correo: string; minutos: number };

/** Segundo paso de los administradores: el código de 6 dígitos que llegó al correo. */
function CodigoCorreo({ desafio, volver }: { desafio: Desafio; volver: (mensaje?: string) => void }) {
  const { recargar } = useSesion();
  const [codigo, setCodigo] = useState('');
  const [recordar, setRecordar] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [reenviando, setReenviando] = useState(false);
  async function enviar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true); setError(''); setAviso('');
    try { await api.post('/auth/codigo', { desafio: desafio.desafio, codigo, recordar }); await recargar(); }
    catch (err) {
      // Código vencido, usado o con demasiados intentos: se vuelve a la contraseña
      if (err instanceof ErrorApi && err.datos?.reiniciar) return volver(err.message);
      setError((err as Error).message); setCodigo('');
    }
    finally { setEnviando(false); }
  }
  async function reenviar() {
    setReenviando(true); setError(''); setAviso('');
    try { await api.post('/auth/codigo/reenviar', { desafio: desafio.desafio }); setAviso(`Te enviamos un código nuevo. Vence en ${desafio.minutos} minutos.`); }
    catch (err) { setError((err as Error).message); }
    finally { setReenviando(false); }
  }
  return (
    <form onSubmit={enviar}>
      <button type="button" onClick={() => volver()} className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft className="size-4" />Volver</button>
      <MailCheck className="size-10 text-blue-700" />
      <h2 className="mt-3 text-4xl font-bold tracking-tight text-slate-900">Revisa tu correo</h2>
      <p className="mt-3 text-[15px] text-slate-500">
        Enviamos un código de 6 dígitos a <b className="text-slate-800">{desafio.correo}</b>. Vence en {desafio.minutos} minutos.
        Si no lo ves, revisa la carpeta de spam.
      </p>
      <div className="mt-10">
        <label className="block">
          <span className="sr-only">Código</span>
          <input value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))} required autoFocus
            inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" placeholder="000000" aria-label="Código de 6 dígitos"
            className="w-full border-0 border-b-2 border-slate-300 bg-slate-50/90 px-3 py-3.5 text-center font-mono text-3xl tracking-[0.5em] text-slate-900 placeholder:text-slate-300 focus:border-slate-900 focus:bg-white focus:outline-none" />
        </label>
        <label className="mt-5 flex cursor-pointer items-start gap-2.5 text-sm text-slate-600">
          <input type="checkbox" checked={recordar} onChange={(e) => setRecordar(e.target.checked)} className="mt-0.5 size-4 rounded border-slate-300" />
          <span>Recordar este equipo por 30 días<span className="block text-xs text-slate-400">No lo marques en computadoras compartidas.</span></span>
        </label>
      </div>
      <div className="mt-8 space-y-3">
        {error && <ErrorTexto>{error}</ErrorTexto>}
        {aviso && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{aviso}</p>}
        <button className={botonNegro} disabled={enviando || codigo.length !== 6}>{enviando && <Loader2 className="size-4 animate-spin" />}Verificar y entrar</button>
      </div>
      <p className="mt-6 text-center text-sm text-slate-500">
        ¿No te llegó? <button type="button" onClick={reenviar} disabled={reenviando} className="font-semibold text-slate-900 underline underline-offset-2 disabled:opacity-60">Enviar otro código</button>
      </p>
    </form>
  );
}

function ConRostro({ volver }: { volver: () => void }) {
  const { recargar } = useSesion();
  const [empresa, setEmpresa] = useState(() => localStorage.getItem('rostai.empresa') || '');
  const [cedula, setCedula] = useState(() => localStorage.getItem('rostai.cedula') || '');
  const [fase, setFase] = useState<'datos' | 'cargando' | 'camara' | 'verificando'>('datos');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [reto, setReto] = useState<{ nonce: string; pasos: Paso[]; empresa_id: string } | null>(null);
  const [human, setHuman] = useState<Human | null>(null);

  async function empezar(e?: FormEvent) {
    e?.preventDefault();
    localStorage.setItem('rostai.empresa', empresa.trim());
    localStorage.setItem('rostai.cedula', cedula.trim());
    setFase('cargando'); setMsg('Preparando…'); setError('');
    try {
      const [r, h] = await Promise.all([api.post('/auth/rostro/reto', { empresa: empresa.trim(), cedula: cedula.trim() }), cargarMotor(setMsg)]);
      setReto(r); setHuman(h); setFase('camara');
    } catch (err) { setError((err as Error).message); setFase('datos'); }
  }
  async function completo(capturas: Capturas) {
    setFase('verificando');
    try { await api.post('/auth/rostro', { empresa_id: reto!.empresa_id, nonce: reto!.nonce, capturas }); await recargar(); }
    catch (err) { setError((err as Error).message); setFase('datos'); }
  }

  return (
    <div>
      <button onClick={volver} className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft className="size-4" />Volver</button>
      {fase === 'camara' && human && reto ? (
        <div className="rounded-2xl bg-white p-4 shadow-xl"><CapturaFacial human={human} pasos={reto.pasos} onCompleto={completo} onError={(m) => { setError(m); setFase('datos'); }} /></div>
      ) : fase === 'cargando' || fase === 'verificando' ? (
        <p className="flex items-center gap-2 text-slate-600"><Loader2 className="size-5 animate-spin" />{fase === 'verificando' ? 'Verificando tu identidad…' : msg}</p>
      ) : (
        <form onSubmit={empezar}>
          <h2 className="text-4xl font-bold tracking-tight text-slate-900">Entra con tu rostro</h2>
          <p className="mt-3 text-[15px] text-slate-500">Mirarás de frente, moverás la cabeza dos veces y volverás al frente.</p>
          <div className="mt-10 space-y-5">
            <CampoLinea etiqueta="Código de la empresa" required value={empresa} onChange={(e) => setEmpresa(e.target.value)} autoCapitalize="none" />
            <CampoLinea etiqueta="Cédula" required value={cedula} onChange={(e) => setCedula(e.target.value)} placeholder="Cédula (8-123-4567)" />
          </div>
          <div className="mt-8 space-y-3">
            {error && <ErrorTexto>{error}</ErrorTexto>}
            <button className={botonNegro}><ScanFace className="size-5" />Abrir la cámara</button>
          </div>
        </form>
      )}
    </div>
  );
}

const TIPOS_MARCA = {
  entrada: { texto: 'Entrada', I: LogIn, color: 'bg-emerald-600 hover:bg-emerald-700' },
  inicio_almuerzo: { texto: 'Inicio de almuerzo', I: Utensils, color: 'bg-amber-500 hover:bg-amber-600' },
  fin_almuerzo: { texto: 'Fin de almuerzo', I: Coffee, color: 'bg-sky-600 hover:bg-sky-700' },
  salida: { texto: 'Salida', I: LogOut, color: 'bg-slate-700 hover:bg-slate-800' },
} as const;
type TipoMarca = keyof typeof TIPOS_MARCA;
type Ubicacion = { lat: number; lng: number; precision: number } | null;

/** Marcación rápida: cédula -> (tipo si hay más de uno) -> rostro. No abre sesión en el portal. */
function SoloAsistencia({ volver }: { volver: () => void }) {
  const [cedula, setCedula] = useState('');
  const [opciones, setOpciones] = useState<{ codigo: string; nombre: string }[]>([]);
  const [fase, setFase] = useState<'datos' | 'cargando' | 'tipo' | 'camara' | 'verificando' | 'listo'>('datos');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [reto, setReto] = useState<{ nonce: string; pasos: Paso[]; empresa_id: string; permitidos: TipoMarca[] } | null>(null);
  const [tipo, setTipo] = useState<TipoMarca | null>(null);
  const [human, setHuman] = useState<Human | null>(null);
  const [lugar, setLugar] = useState<Promise<Ubicacion> | null>(null);
  const [hecho, setHecho] = useState<{ nombre: string; tipo: TipoMarca; hora: string } | null>(null);

  async function empezar(e?: FormEvent, empresa?: string) {
    e?.preventDefault();
    setFase('cargando'); setMsg('Preparando…'); setError(''); setOpciones([]);
    setLugar(ubicacion()); // se pide en paralelo; la geocerca la valida el servidor
    try {
      const pedirReto = async () => {
        const res = await fetch('/api/asistencia/reto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cedula: cedula.trim(), empresa: empresa ?? null }) });
        const j = await res.json().catch(() => ({}));
        if (res.status === 409 && j.empresas) { setOpciones(j.empresas); throw new Error(j.error); }
        if (!res.ok) throw new Error(j.error || `Error ${res.status}`);
        return j;
      };
      const [r, h] = await Promise.all([pedirReto(), cargarMotor(setMsg)]);
      setReto(r); setHuman(h);
      if (r.permitidos.length === 1) { setTipo(r.permitidos[0]); setFase('camara'); } else setFase('tipo');
    } catch (err) { setError((err as Error).message); setFase('datos'); }
  }
  async function completo(capturas: Capturas) {
    setFase('verificando');
    try {
      const u = await lugar;
      const r = await api.post('/asistencia/marcar', { empresa_id: reto!.empresa_id, nonce: reto!.nonce, tipo, capturas, lat: u?.lat, lng: u?.lng, precision: u?.precision });
      setHecho({ nombre: r.nombre, tipo: r.tipo, hora: r.hora }); setFase('listo'); setCedula('');
    } catch (err) { setError((err as Error).message); setFase('datos'); }
  }
  // Tras marcar, vuelve solo al inicio de sesión (equipos compartidos)
  useEffect(() => {
    if (fase !== 'listo') return;
    const t = setTimeout(volver, 8000);
    return () => clearTimeout(t);
  }, [fase]); // eslint-disable-line react-hooks/exhaustive-deps

  if (fase === 'listo' && hecho) {
    return (
      <div className="flex flex-col items-center text-center">
        <CheckCircle2 className="size-20 text-emerald-600" />
        <h2 className="mt-4 text-3xl font-bold tracking-tight text-slate-900">{TIPOS_MARCA[hecho.tipo].texto} registrada</h2>
        <p className="mt-2 text-lg text-slate-700">{hecho.nombre}</p>
        <p className="text-4xl font-semibold text-blue-800">{hora12(hecho.hora.slice(0, 5))}</p>
        <div className="mt-8 w-full space-y-3">
          <button className={botonNegro} onClick={() => { setHecho(null); setReto(null); setTipo(null); setFase('datos'); }}>Registrar otra persona</button>
          <button className={botonBorde} onClick={volver}>Volver al inicio de sesión</button>
        </div>
      </div>
    );
  }
  return (
    <div>
      <button onClick={volver} className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft className="size-4" />Volver</button>
      {fase === 'camara' && human && reto && tipo ? (
        <div>
          <p className="mb-3 text-center text-sm font-medium text-slate-600">Registrando: <b className="text-slate-900">{TIPOS_MARCA[tipo].texto}</b></p>
          <div className="rounded-2xl bg-white p-4 shadow-xl"><CapturaFacial human={human} pasos={reto.pasos} onCompleto={completo} onError={(m) => { setError(m); setFase('datos'); }} /></div>
        </div>
      ) : fase === 'tipo' && reto ? (
        <div>
          <h2 className="text-3xl font-bold tracking-tight text-slate-900">¿Qué vas a marcar?</h2>
          <p className="mt-2 text-[15px] text-slate-500">Elige y luego valida tu rostro.</p>
          <div className="mt-8 grid gap-3">
            {reto.permitidos.map((t) => {
              const x = TIPOS_MARCA[t];
              return (
                <button key={t} onClick={() => { setTipo(t); setFase('camara'); }}
                  className={cn('flex items-center justify-center gap-3 rounded-xl py-4 text-lg font-semibold text-white shadow-sm transition', x.color)}>
                  <x.I className="size-6" />{x.texto}
                </button>
              );
            })}
          </div>
        </div>
      ) : fase === 'cargando' || fase === 'verificando' ? (
        <p className="flex items-center gap-2 text-slate-600"><Loader2 className="size-5 animate-spin" />{fase === 'verificando' ? 'Verificando tu identidad y registrando…' : msg}</p>
      ) : (
        <form onSubmit={empezar}>
          <h2 className="text-4xl font-bold tracking-tight text-slate-900">Registrar asistencia</h2>
          <p className="mt-3 text-[15px] text-slate-500">Escribe tu cédula y valida tu rostro: mirarás de frente, moverás la cabeza dos veces y volverás al frente.</p>
          <div className="mt-10 space-y-5">
            <CampoLinea etiqueta="Cédula" required value={cedula} onChange={(e) => setCedula(e.target.value)} placeholder="Cédula (8-123-4567)" autoFocus autoComplete="off" />
          </div>
          <div className="mt-8 space-y-3">
            {error && <ErrorTexto>{error}</ErrorTexto>}
            {opciones.length > 0 && (
              <div className="grid gap-2">
                {opciones.map((o) => (
                  <button key={o.codigo} type="button" className={botonBorde} onClick={() => empezar(undefined, o.codigo)}>{o.nombre}</button>
                ))}
              </div>
            )}
            <button className={botonNegro}><ScanFace className="size-5" />Continuar y validar mi rostro</button>
          </div>
        </form>
      )}
    </div>
  );
}

function Olvide({ volver }: { volver: () => void }) {
  const [email, setEmail] = useState('');
  const [estado, setEstado] = useState<'form' | 'enviando' | 'listo'>('form');
  const [sinCorreo, setSinCorreo] = useState(false);
  const [error, setError] = useState('');
  async function enviar(e: FormEvent) {
    e.preventDefault();
    setEstado('enviando'); setError('');
    try { const r = await api.post('/auth/olvide', { email }); setSinCorreo(!r.correo); setEstado('listo'); }
    catch (err) { setError((err as Error).message); setEstado('form'); }
  }
  return (
    <div>
      <button onClick={volver} className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft className="size-4" />Volver</button>
      <h2 className="text-4xl font-bold tracking-tight text-slate-900">Recupera tu acceso</h2>
      {estado === 'listo' ? (
        <div className="mt-6 space-y-3 text-[15px] text-slate-600">
          <p>Si el correo <b>{email}</b> tiene una cuenta, te enviamos un enlace para crear una nueva contraseña. El enlace vale por 1 hora.</p>
          {sinCorreo && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">El envío de correos aún no está configurado en la plataforma. Pide a Recursos Humanos que restablezca tu contraseña.</p>}
        </div>
      ) : (
        <form onSubmit={enviar}>
          <p className="mt-3 text-[15px] text-slate-500">Escribe tu correo y te enviaremos un enlace para crear una nueva contraseña.</p>
          <div className="mt-10"><CampoLinea etiqueta="Correo" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div className="mt-8 space-y-3">
            {error && <ErrorTexto>{error}</ErrorTexto>}
            <button className={botonNegro} disabled={estado === 'enviando'}>{estado === 'enviando' && <Loader2 className="size-4 animate-spin" />}Enviar enlace</button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Página pública /restablecer?token=... (enlace del correo). */
export function Restablecer() {
  const token = new URLSearchParams(window.location.search).get('token') ?? '';
  const [nueva, setNueva] = useState('');
  const [repetir, setRepetir] = useState('');
  const [estado, setEstado] = useState<'form' | 'enviando' | 'listo'>('form');
  const [error, setError] = useState('');
  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (nueva !== repetir) return setError('Las contraseñas no coinciden.');
    setEstado('enviando'); setError('');
    try { await api.post('/auth/restablecer', { token, nueva }); setEstado('listo'); }
    catch (err) { setError((err as Error).message); setEstado('form'); }
  }
  return (
    <DisenoAcceso>
      <h2 className="text-4xl font-bold tracking-tight text-slate-900">Nueva contraseña</h2>
      {estado === 'listo' ? (
        <div className="mt-6 space-y-6">
          <p className="text-[15px] text-slate-600">Listo: tu contraseña cambió y se cerraron tus sesiones abiertas.</p>
          <a href="/" className={cn(botonNegro, 'no-underline')}>Ir a entrar</a>
        </div>
      ) : (
        <form onSubmit={enviar}>
          <p className="mt-3 text-[15px] text-slate-500">Al menos 10 caracteres, con letras y números.</p>
          <div className="mt-10 space-y-5">
            <CampoLinea etiqueta="Nueva contraseña" type="password" autoComplete="new-password" required value={nueva} onChange={(e) => setNueva(e.target.value)} />
            <CampoLinea etiqueta="Repite la contraseña" type="password" autoComplete="new-password" required value={repetir} onChange={(e) => setRepetir(e.target.value)} />
          </div>
          <div className="mt-8 space-y-3">
            {(error || !token) && <ErrorTexto>{error || 'El enlace no es válido.'}</ErrorTexto>}
            <button className={botonNegro} disabled={estado === 'enviando' || !token}>{estado === 'enviando' && <Loader2 className="size-4 animate-spin" />}Guardar contraseña</button>
          </div>
        </form>
      )}
    </DisenoAcceso>
  );
}
