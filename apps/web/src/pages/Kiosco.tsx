import { CheckCircle2, Coffee, Delete, Loader2, LogIn, LogOut, Maximize, Utensils, XCircle } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Human } from '@vladmandic/human';
import CapturaFacial, { type Capturas } from '../components/CapturaFacial';
import { cn, PiePagina } from '../components/ui';
import { hora12 } from '../lib/formato';
import { cargarMotor, type Paso } from '../lib/rostro';

// Pantalla de kiosco: SOLO registra asistencia biométrica. No usa sesión de usuario; el equipo se
// identifica con el código de vinculación (guardado en este navegador).
const CLAVE = 'rostai.kiosco';
const TIPOS = [
  { t: 'entrada', texto: 'Entrada', I: LogIn, color: 'bg-emerald-600 hover:bg-emerald-700' },
  { t: 'inicio_almuerzo', texto: 'Inicio de almuerzo', I: Utensils, color: 'bg-amber-500 hover:bg-amber-600' },
  { t: 'fin_almuerzo', texto: 'Fin de almuerzo', I: Coffee, color: 'bg-sky-600 hover:bg-sky-700' },
  { t: 'salida', texto: 'Salida', I: LogOut, color: 'bg-slate-700 hover:bg-slate-800' },
] as const;
type Tipo = (typeof TIPOS)[number]['t'];

async function llamar(metodo: 'GET' | 'POST', ruta: string, datos?: unknown) {
  const r = await fetch(`/api/kiosco${ruta}`, {
    method: metodo,
    headers: { 'X-Kiosco': localStorage.getItem(CLAVE) ?? '', ...(metodo === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
    body: metodo === 'POST' ? JSON.stringify(datos ?? {}) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `Error ${r.status}`), { status: r.status });
  return j;
}

function Reloj() {
  const [ahora, setAhora] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setAhora(new Date()), 1000); return () => clearInterval(t); }, []);
  return (
    <div className="text-center">
      <p className="text-6xl font-bold tabular-nums tracking-tight text-white sm:text-7xl">{ahora.toLocaleTimeString('es-PA', { hour: 'numeric', minute: '2-digit', hour12: true })}</p>
      <p className="mt-1 text-lg text-blue-100 first-letter:uppercase">{ahora.toLocaleDateString('es-PA', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
    </div>
  );
}

export default function Kiosco() {
  const [info, setInfo] = useState<any>(null);
  const [vinculado, setVinculado] = useState(!!localStorage.getItem(CLAVE));
  const [error, setError] = useState('');

  useEffect(() => {
    if (!vinculado) return;
    const leer = () => llamar('GET', '/estado').then(setInfo).catch((e) => { if (e.status === 401) { setError(e.message); setInfo(null); } });
    leer();
    const t = setInterval(leer, 5 * 60_000);
    return () => clearInterval(t);
  }, [vinculado]);

  if (!vinculado || (error && !info)) return <Vincular error={error} alListo={() => { setError(''); setVinculado(true); }} />;
  if (!info) return <div className="grid min-h-full place-items-center bg-blue-950 text-white"><Loader2 className="size-8 animate-spin" /></div>;
  return <Marcacion info={info} />;
}

function Vincular({ error, alListo }: { error: string; alListo: () => void }) {
  const [codigo, setCodigo] = useState('');
  const [msg, setMsg] = useState(error);
  async function enviar(e: FormEvent) {
    e.preventDefault();
    localStorage.setItem(CLAVE, codigo.trim());
    try { await llamar('GET', '/estado'); alListo(); }
    catch (err) { localStorage.removeItem(CLAVE); setMsg((err as Error).message); }
  }
  return (
    <div className="flex min-h-full flex-col items-center justify-center bg-gradient-to-b from-[#3b46f1] to-[#1d1fa6] p-4">
      <form onSubmit={enviar} className="w-full max-w-md rounded-2xl bg-white p-8 shadow-2xl">
        <img src="/marca/rostai-banner.webp" alt="Rost-AI" className="h-16 w-auto object-contain" />
        <p className="mt-4 text-2xl font-bold text-slate-900">Kiosco de marcación</p>
        <p className="mt-2 text-sm text-slate-600">Escribe el código de vinculación que generó Recursos Humanos en <b>Administración → Kioscos</b>. Se pide una sola vez en este equipo.</p>
        <input value={codigo} onChange={(e) => setCodigo(e.target.value)} required autoFocus placeholder="Código de vinculación"
          className="mt-6 w-full border-0 border-b-2 border-slate-300 bg-slate-50 px-3 py-3.5 font-mono text-[15px] focus:border-slate-900 focus:outline-none" />
        {msg && <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{msg}</p>}
        <button className="mt-6 w-full rounded-lg bg-slate-900 py-3.5 text-sm font-semibold text-white hover:bg-black">Vincular este equipo</button>
      </form>
      <PiePagina tono="oscuro" className="mt-4" />
    </div>
  );
}

function Marcacion({ info }: { info: any }) {
  const [fase, setFase] = useState<'inicio' | 'cedula' | 'preparando' | 'camara' | 'verificando' | 'resultado'>('inicio');
  const [tipo, setTipo] = useState<Tipo>('entrada');
  const [cedula, setCedula] = useState('');
  const [reto, setReto] = useState<{ nonce: string; pasos: Paso[] } | null>(null);
  const [human, setHuman] = useState<Human | null>(null);
  const [resultado, setResultado] = useState<{ ok: boolean; texto: string; detalle?: string; reintento?: boolean } | null>(null);
  const [intento, setIntento] = useState(1);
  const [cuenta, setCuenta] = useState(0);
  const regreso = useRef<number | undefined>(undefined);
  const MAX_INTENTOS = 3;

  // Precarga el motor facial para que la cámara abra rápido
  useEffect(() => { cargarMotor().then(setHuman).catch(() => {}); }, []);
  const reiniciar = () => { clearTimeout(regreso.current); clearInterval(regreso.current); setFase('inicio'); setCedula(''); setReto(null); setResultado(null); setIntento(1); };
  const mostrar = (r: { ok: boolean; texto: string; detalle?: string }) => {
    setResultado(r); setFase('resultado');
    regreso.current = window.setTimeout(reiniciar, r.ok ? 5000 : 7000);
  };
  /** Falla de la validación del rostro: se vuelve a intentar sola (hasta 3 veces) con el mismo tipo y cédula. */
  const fallar = (texto: string) => {
    if (intento >= MAX_INTENTOS) { mostrar({ ok: false, texto, detalle: 'Se agotaron los intentos. Si el problema sigue, avisa a Recursos Humanos.' }); return; }
    setResultado({ ok: false, texto, reintento: true }); setFase('resultado');
    let n = 4; setCuenta(n);
    clearInterval(regreso.current);
    regreso.current = window.setInterval(() => {
      n -= 1; setCuenta(n);
      if (n <= 0) { clearInterval(regreso.current); reintentar(); }
    }, 1000);
  };
  const reintentar = () => { clearInterval(regreso.current); setIntento((i) => i + 1); empezar(tipo, cedula || undefined, true); };

  async function empezar(t: Tipo, ced?: string, esReintento = false) {
    setTipo(t);
    if (!esReintento) setIntento(1);
    if (info.modo === 'cedula_rostro' && !ced) { setFase('cedula'); return; }
    setFase('preparando');
    try {
      const [r, h] = await Promise.all([llamar('POST', '/reto', { tipo: t, cedula: ced }), human ?? cargarMotor()]);
      setReto(r); setHuman(h); setFase('camara');
    } catch (e) { mostrar({ ok: false, texto: (e as Error).message }); }
  }
  async function completo(capturas: Capturas) {
    setFase('verificando');
    try {
      const r = await llamar('POST', '/marcar', { nonce: reto!.nonce, capturas });
      mostrar({ ok: true, texto: `${TIPOS.find((x) => x.t === r.tipo)?.texto} registrada`, detalle: `${r.nombre} · ${hora12(r.hora)}` });
    } catch (e) {
      const m = (e as Error).message;
      // El orden de las marcaciones no se arregla reintentando
      if (/corresponde marcar/.test(m)) mostrar({ ok: false, texto: m }); else fallar(m);
    }
  }

  return (
    <div className="relative flex min-h-full flex-col overflow-hidden bg-[#1d1fa6]">
      <Fondo />
      <header className="relative flex items-center justify-between px-6 py-4 text-blue-100">
        <div className="flex items-center gap-3"><LogoKiosco /><div><p className="text-lg font-bold text-white">{info.empresa}</p><p className="text-sm">{info.nombre}{info.dependencia ? ` · ${info.dependencia}` : ''}</p></div></div>
        <button onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})} className="rounded-lg p-2 hover:bg-white/10" title="Pantalla completa"><Maximize className="size-5" /></button>
      </header>
      <main className="relative flex flex-1 flex-col items-center justify-center gap-8 px-4 pb-10">
        {fase === 'inicio' && (
          <>
            <Reloj />
            <div className="grid w-full max-w-3xl grid-cols-2 gap-4">
              {TIPOS.map(({ t, texto, I, color }) => (
                <button key={t} onClick={() => empezar(t)} className={cn('flex flex-col items-center gap-3 rounded-2xl py-8 text-xl font-semibold text-white shadow-lg transition active:scale-[0.98]', color)}>
                  <I className="size-10" />{texto}
                </button>
              ))}
            </div>
            <p className="text-sm text-blue-100">Elige qué vas a marcar. {info.modo === 'rostro' ? 'Te reconoceremos por tu rostro.' : 'Luego escribe tu cédula y mira a la cámara.'}</p>
          </>
        )}

        {fase === 'cedula' && <Teclado tipo={TIPOS.find((x) => x.t === tipo)!.texto} valor={cedula} onChange={setCedula} onCancelar={reiniciar} onListo={() => empezar(tipo, cedula)} />}

        {(fase === 'preparando' || fase === 'verificando') && (
          <p className="flex items-center gap-3 text-xl text-white"><Loader2 className="size-7 animate-spin" />{fase === 'verificando' ? 'Verificando tu identidad…' : 'Preparando la cámara…'}</p>
        )}

        {fase === 'camara' && human && reto && (
          <div className="w-full max-w-md rounded-2xl bg-white p-4 shadow-2xl">
            <p className="mb-2 text-center font-semibold text-slate-800">Marcar {TIPOS.find((x) => x.t === tipo)!.texto.toLowerCase()}</p>
            {intento > 1 && <p className="mb-2 text-center text-sm font-medium text-amber-700">Intento {intento} de {MAX_INTENTOS}: haz los movimientos más amplios y despacio</p>}
            <CapturaFacial human={human} pasos={reto.pasos} tiempoMax={45} onCompleto={completo} onError={fallar} />
            <button onClick={reiniciar} className="mt-2 w-full py-2 text-sm text-slate-500 hover:text-slate-800">Cancelar</button>
          </div>
        )}

        {fase === 'resultado' && resultado && (resultado.reintento ? (
          <div className="flex w-full max-w-md flex-col items-center gap-3 rounded-2xl bg-white p-8 text-center shadow-2xl">
            <XCircle className="size-16 text-amber-500" />
            <p className="text-xl font-bold text-slate-900">{resultado.texto}</p>
            <p className="text-slate-600">Volvemos a intentarlo en <b>{cuenta}</b> s…</p>
            <div className="mt-2 flex w-full gap-2">
              <button onClick={reintentar} className="flex-1 rounded-xl bg-blue-700 py-3 font-semibold text-white hover:bg-blue-800">Reintentar ahora</button>
              <button onClick={reiniciar} className="flex-1 rounded-xl bg-slate-100 py-3 font-semibold text-slate-700 hover:bg-slate-200">Cancelar</button>
            </div>
          </div>
        ) : (
          <button onClick={reiniciar} className="flex w-full max-w-md flex-col items-center gap-3 rounded-2xl bg-white p-10 text-center shadow-2xl">
            {resultado.ok ? <CheckCircle2 className="size-20 text-emerald-600" /> : <XCircle className="size-20 text-rose-600" />}
            <p className={cn('text-2xl font-bold', resultado.ok ? 'text-slate-900' : 'text-rose-700')}>{resultado.texto}</p>
            {resultado.detalle && <p className="text-lg text-slate-600">{resultado.detalle}</p>}
            <p className="mt-2 text-xs text-slate-400">Toca para continuar</p>
          </button>
        ))}
      </main>
      <PiePagina tono="oscuro" className="relative" />
    </div>
  );
}

/** Teclado numérico grande para escribir la cédula (incluye el guion y letras de cédulas especiales). */
function Teclado({ tipo, valor, onChange, onCancelar, onListo }: { tipo: string; valor: string; onChange: (v: string) => void; onCancelar: () => void; onListo: () => void }) {
  const teclas = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '-', '0', 'borrar'];
  return (
    <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
      <p className="text-center text-sm text-slate-500">Marcar {tipo.toLowerCase()}</p>
      <input value={valor} onChange={(e) => onChange(e.target.value.toUpperCase())} autoFocus placeholder="Tu cédula"
        className="mt-2 w-full rounded-lg border-2 border-slate-200 px-4 py-3 text-center text-2xl font-semibold tracking-wider focus:border-blue-600 focus:outline-none" />
      <div className="mt-4 grid grid-cols-3 gap-2">
        {teclas.map((t) => (
          <button key={t} type="button" onClick={() => onChange(t === 'borrar' ? valor.slice(0, -1) : valor + t)}
            className="grid h-14 place-items-center rounded-xl bg-slate-100 text-2xl font-semibold text-slate-800 hover:bg-slate-200 active:bg-slate-300">
            {t === 'borrar' ? <Delete className="size-6" /> : t}
          </button>
        ))}
      </div>
      <div className="mt-2 flex gap-2 text-sm">
        {['PE', 'E', 'N'].map((l) => <button key={l} type="button" onClick={() => onChange(valor + l)} className="flex-1 rounded-lg bg-slate-50 py-2 font-medium text-slate-600 hover:bg-slate-100">{l}</button>)}
      </div>
      <button onClick={onListo} disabled={valor.length < 3} className="mt-4 w-full rounded-xl bg-blue-700 py-4 text-lg font-semibold text-white hover:bg-blue-800 disabled:opacity-40">Continuar</button>
      <button onClick={onCancelar} className="mt-2 w-full py-2 text-sm text-slate-500 hover:text-slate-800">Cancelar</button>
    </div>
  );
}

/** Fondo del kiosco: el video o la foto que cargó la empresa, o el video del aplicativo. Se repite sin fin. */
/** Logo de la empresa (si la empresa cargó uno); si no, el ícono de Rost-AI. */
function LogoKiosco() {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let u: string | null = null;
    fetch('/api/kiosco/logo', { headers: { 'X-Kiosco': localStorage.getItem(CLAVE) ?? '' } })
      .then(async (r) => { if (r.ok) { u = URL.createObjectURL(await r.blob()); setUrl(u); } }).catch(() => {});
    return () => { if (u) URL.revokeObjectURL(u); };
  }, []);
  return url
    ? <img src={url} alt="Logo de la empresa" className="h-14 max-w-48 rounded-xl bg-white object-contain p-1.5 shadow" />
    : <img src="/marca/rostai-icono.webp" alt="" className="size-12 rounded-xl bg-white object-contain p-0.5 shadow" />;
}

function Fondo() {
  const [fondo, setFondo] = useState<{ url: string; video: boolean }>({ url: '/login/rostai-demo.mp4', video: true });
  useEffect(() => {
    let url: string | null = null;
    fetch('/api/kiosco/fondo', { headers: { 'X-Kiosco': localStorage.getItem(CLAVE) ?? '' } })
      .then(async (r) => {
        if (!r.ok) return;
        const tipo = r.headers.get('content-type') ?? '';
        url = URL.createObjectURL(await r.blob());
        setFondo({ url, video: tipo.startsWith('video/') });
      }).catch(() => {});
    return () => { if (url) URL.revokeObjectURL(url); };
  }, []);
  return (
    <>
      {fondo.video
        ? <video key={fondo.url} className="absolute inset-0 h-full w-full object-cover" src={fondo.url} autoPlay muted loop playsInline aria-hidden />
        : <img className="absolute inset-0 h-full w-full object-cover" src={fondo.url} alt="" aria-hidden />}
      {/* Capa azul para que el reloj y los botones se lean bien sobre cualquier fondo */}
      <div className="absolute inset-0 bg-gradient-to-b from-[#3b46f1]/75 via-[#2a2fd0]/70 to-[#1d1fa6]/90" />
    </>
  );
}
