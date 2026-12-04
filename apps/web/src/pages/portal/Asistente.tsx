import { Headset, Loader2, MessageSquarePlus, Send, User, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { NuevaSolicitud } from '../../components/Solicitudes';
import TextoIA from '../../components/TextoIA';
import { Aviso, Boton, cn, Encabezado, Insignia } from '../../components/ui';
import { api } from '../../lib/api';
import { fechaHora } from '../../lib/formato';

/** Ícono de Rost-AI como avatar del asistente. */
const LogoAsistente = ({ className }: { className?: string }) => <img src="/marca/rostai-icono.webp" alt="Rost-AI" className={cn('object-contain', className)} />;

const ESTADO: Record<string, ['azul' | 'ambar' | 'verde' | 'gris', string]> = {
  bot: ['azul', 'Asistente'], escalada: ['ambar', 'Esperando a RRHH'], atendida: ['verde', 'Con RRHH'], cerrada: ['gris', 'Cerrada'],
};
const SUGERENCIAS = ['¿Cuántos días de vacaciones tengo?', '¿Cómo justifico una tardanza?', 'Necesito una certificación de trabajo', '¿Cuál es el próximo feriado?'];

/** Hilo de mensajes reutilizable (empleado y agentes). */
export function Hilo({ mensajes, soyAgente, onAccion }: { mensajes: any[]; soyAgente?: boolean; onAccion?: (a: any) => void }) {
  const fin = useRef<HTMLDivElement>(null);
  useEffect(() => { fin.current?.scrollIntoView({ behavior: 'smooth' }); }, [mensajes.length]);
  return (
    <div className="space-y-3">
      {mensajes.map((m) => {
        if (m.autor === 'sistema') return <p key={m.id} className="text-center text-xs text-slate-500">{m.texto}</p>;
        const mio = soyAgente ? m.autor === 'agente' : m.autor === 'empleado';
        return (
          <div key={m.id} className={cn('flex gap-2', mio && 'flex-row-reverse')}>
            <div className={cn('grid size-8 shrink-0 place-items-center overflow-hidden rounded-full', m.autor === 'bot' ? 'bg-white ring-1 ring-blue-200' : m.autor === 'agente' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600')}>
              {m.autor === 'bot' ? <LogoAsistente className="size-8" /> : m.autor === 'agente' ? <Headset className="size-4" /> : <User className="size-4" />}
            </div>
            <div className={cn('max-w-[80%] rounded-2xl px-4 py-2.5 text-sm', mio ? 'rounded-tr-sm bg-blue-700 text-white' : 'rounded-tl-sm bg-white text-slate-800 shadow-sm ring-1 ring-slate-200')}>
              <p className={cn('mb-0.5 text-[11px] font-medium', mio ? 'text-blue-100' : 'text-slate-400')}>
                {m.autor === 'bot' ? 'Rost-AI · asistente' : m.usuario ?? (m.autor === 'agente' ? 'RRHH' : 'Empleado')} · {fechaHora(m.fecha)}
              </p>
              {m.autor === 'bot' ? <TextoIA texto={m.texto} /> : <p className="whitespace-pre-wrap">{m.texto}</p>}
              {m.datos?.tipo === 'nueva_solicitud' && onAccion && (
                <button onClick={() => onAccion(m.datos)} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100">
                  <MessageSquarePlus className="size-3.5" />Abrir la solicitud sugerida
                </button>
              )}
            </div>
          </div>
        );
      })}
      <div ref={fin} />
    </div>
  );
}

export default function Asistente() {
  const [lista, setLista] = useState<any[]>([]);
  const [actual, setActual] = useState<string | null>(null);
  const [conv, setConv] = useState<any>(null);
  const [mensajes, setMensajes] = useState<any[]>([]);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const [solicitud, setSolicitud] = useState<null | { codigo?: string; fecha?: string }>(null);
  const ultimo = useRef(0);

  const cargarLista = () => api.get('/chat/mias').then(setLista);
  useEffect(() => { cargarLista(); }, []);

  // Carga y sondeo (cada 4 s) de los mensajes nuevos de la conversación abierta
  useEffect(() => {
    if (!actual) { setConv(null); setMensajes([]); return; }
    let vivo = true;
    ultimo.current = 0;
    setMensajes([]);
    const leer = async () => {
      const r = await api.get(`/chat/${actual}?desde=${ultimo.current}`).catch(() => null);
      if (!vivo || !r) return;
      setConv(r.conversacion);
      if (r.mensajes.length) { ultimo.current = r.mensajes.at(-1).id; setMensajes((m) => [...m, ...r.mensajes]); }
    };
    leer();
    const t = setInterval(leer, 4000);
    return () => { vivo = false; clearInterval(t); };
  }, [actual]);

  async function enviar(e?: FormEvent, t = texto) {
    e?.preventDefault();
    if (!t.trim()) return;
    setEnviando(true); setError(''); setTexto('');
    try {
      if (!actual) { const r = await api.post('/chat', { texto: t }); setActual(r.id); }
      else {
        setMensajes((m) => [...m, { id: `tmp${Date.now()}`, autor: 'empleado', texto: t, fecha: new Date().toISOString() }]);
        await api.post(`/chat/${actual}/mensajes`, { texto: t });
        const r = await api.get(`/chat/${actual}?desde=0`);
        setConv(r.conversacion); setMensajes(r.mensajes); ultimo.current = r.mensajes.at(-1)?.id ?? 0;
      }
      cargarLista();
    } catch (err) { setError((err as Error).message); setTexto(t); }
    finally { setEnviando(false); }
  }
  async function accion(ruta: string) {
    await api.post(`/chat/${actual}/${ruta}`);
    const r = await api.get(`/chat/${actual}?desde=0`);
    setConv(r.conversacion); setMensajes(r.mensajes); ultimo.current = r.mensajes.at(-1)?.id ?? 0; cargarLista();
  }

  return (
    <>
      <Encabezado titulo="Rost-AI · tu asistente" descripcion="Pregunta por tus saldos, marcaciones, trámites y políticas. Si hace falta, te comunica con una persona de Recursos Humanos." />
      <div className="grid h-[calc(100dvh-13rem)] min-h-[480px] gap-4 lg:grid-cols-[280px_1fr]">
        <aside className="hidden flex-col overflow-hidden rounded-xl border border-slate-200 bg-white lg:flex">
          <div className="border-b border-slate-100 p-3"><Boton className="w-full" onClick={() => setActual(null)}><MessageSquarePlus className="size-4" />Nueva conversación</Boton></div>
          <ul className="flex-1 overflow-y-auto">
            {lista.map((c) => (
              <li key={c.id}>
                <button onClick={() => setActual(c.id)} className={cn('w-full border-b border-slate-100 px-3 py-2.5 text-left hover:bg-slate-50', actual === c.id && 'bg-blue-50')}>
                  <span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-medium">{c.asunto ?? 'Conversación'}</span><Insignia color={ESTADO[c.estado][0]}>{ESTADO[c.estado][1]}</Insignia></span>
                  <span className="block truncate text-xs text-slate-500">{c.ultimo}</span>
                </button>
              </li>
            ))}
            {!lista.length && <li className="p-4 text-sm text-slate-500">Aún no tienes conversaciones.</li>}
          </ul>
        </aside>

        <section className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
          <header className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3">
            <div className="flex items-center gap-2">
              <div className="grid size-10 place-items-center overflow-hidden rounded-full bg-white ring-1 ring-blue-200"><LogoAsistente className="size-10" /></div>
              <div>
                <p className="text-sm font-semibold">{conv?.asunto ?? 'Rost-AI, tu asistente de RRHH'}</p>
                <p className="text-xs text-slate-500">{conv ? (conv.estado === 'atendida' ? `Te atiende ${conv.agente}` : ESTADO[conv.estado][1]) : 'Responde al instante con tus datos'}</p>
              </div>
            </div>
            {conv && conv.estado !== 'cerrada' && (
              <div className="flex gap-1">
                {conv.estado === 'bot' && <Boton tam="sm" variante="secundario" onClick={() => accion('escalar')}><Headset className="size-4" />Hablar con una persona</Boton>}
                <Boton tam="sm" variante="fantasma" onClick={() => accion('cerrar')} title="Cerrar conversación"><X className="size-4" /></Boton>
              </div>
            )}
          </header>
          <div className="flex-1 overflow-y-auto p-4">
            {!actual ? (
              <div className="mx-auto mt-6 max-w-md text-center">
                <LogoAsistente className="mx-auto size-20" />
                <p className="mt-2 font-semibold text-slate-800">¡Hola! Soy Rost-AI.</p>
                <p className="text-sm text-slate-500">Puedo ayudarte con tus vacaciones, tardanzas, permisos, certificaciones y las políticas de la empresa.</p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {SUGERENCIAS.map((s) => <button key={s} onClick={() => enviar(undefined, s)} className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 hover:border-blue-400 hover:bg-blue-50">{s}</button>)}
                </div>
              </div>
            ) : (
              <Hilo mensajes={mensajes} onAccion={(a) => setSolicitud({ codigo: a.proceso, fecha: a.fecha ?? undefined })} />
            )}
            {enviando && <p className="mt-3 flex items-center gap-2 text-sm text-slate-500"><Loader2 className="size-4 animate-spin" />Rosti está escribiendo…</p>}
          </div>
          {error && <div className="px-4 pb-2"><Aviso>{error}</Aviso></div>}
          <form onSubmit={enviar} className="flex gap-2 border-t border-slate-200 bg-white p-3">
            <input value={texto} onChange={(e) => setTexto(e.target.value)} disabled={enviando || conv?.estado === 'cerrada'} maxLength={2000}
              placeholder={conv?.estado === 'cerrada' ? 'Conversación cerrada: inicia una nueva' : 'Escribe tu mensaje…'}
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100" />
            <Boton disabled={enviando || !texto.trim() || conv?.estado === 'cerrada'}><Send className="size-4" /></Boton>
          </form>
        </section>
      </div>
      <p className="mt-2 text-xs text-slate-500">Las respuestas del asistente las genera una IA con tus datos de RRHH (sin datos de salud). Verifica la información importante con Recursos Humanos.</p>
      {solicitud && <NuevaSolicitud preset={solicitud} alCerrar={() => setSolicitud(null)} />}
    </>
  );
}
