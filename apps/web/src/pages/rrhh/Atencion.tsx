import { Headset, Send, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Boton, Cargando, cn, Encabezado, Insignia } from '../../components/ui';
import { api } from '../../lib/api';
import { fechaHora } from '../../lib/formato';
import { Hilo } from '../portal/Asistente';

const ESTADO: Record<string, ['ambar' | 'verde' | 'gris' | 'azul', string]> = {
  escalada: ['ambar', 'Sin atender'], atendida: ['verde', 'En atención'], cerrada: ['gris', 'Cerrada'], bot: ['azul', 'Con el asistente'],
};

/** Bandeja de atención humana: conversaciones que el asistente pasó a RRHH. */
export default function Atencion() {
  const [filtro, setFiltro] = useState<'abiertas' | 'bot' | 'cerradas'>('abiertas');
  const [lista, setLista] = useState<any[] | null>(null);
  const [actual, setActual] = useState<string | null>(null);
  const [datos, setDatos] = useState<any>(null);
  const [texto, setTexto] = useState('');
  const ultimo = useRef(0);

  const cargarLista = () => api.get(`/chat/atencion/lista?estado=${filtro}`).then(setLista);
  useEffect(() => { setLista(null); cargarLista(); const t = setInterval(cargarLista, 10000); return () => clearInterval(t); }, [filtro]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!actual) { setDatos(null); return; }
    let vivo = true;
    ultimo.current = 0;
    setDatos(null);
    const leer = async () => {
      const r = await api.get(`/chat/${actual}?desde=${ultimo.current}`).catch(() => null);
      if (!vivo || !r) return;
      setDatos((d: any) => ({ ...r, mensajes: [...(d?.mensajes ?? []), ...r.mensajes] }));
      if (r.mensajes.length) ultimo.current = r.mensajes.at(-1).id;
    };
    leer();
    const t = setInterval(leer, 4000);
    return () => { vivo = false; clearInterval(t); };
  }, [actual]);

  async function responder(e: FormEvent) {
    e.preventDefault();
    if (!texto.trim()) return;
    const t = texto; setTexto('');
    await api.post(`/chat/${actual}/mensajes`, { texto: t });
    const r = await api.get(`/chat/${actual}?desde=${ultimo.current}`);
    setDatos((d: any) => ({ ...r, mensajes: [...(d?.mensajes ?? []), ...r.mensajes] }));
    if (r.mensajes.length) ultimo.current = r.mensajes.at(-1).id;
    cargarLista(); window.dispatchEvent(new Event('rostai:bandeja'));
  }
  async function cerrar() {
    if (!confirm('¿Cerrar la conversación?')) return;
    await api.post(`/chat/${actual}/cerrar`);
    setActual(null); cargarLista(); window.dispatchEvent(new Event('rostai:bandeja'));
  }

  return (
    <>
      <Encabezado titulo="Atención de chat" descripcion="Conversaciones que el asistente transfirió a Recursos Humanos (o que el empleado pidió con una persona)." />
      <div className="grid h-[calc(100dvh-13rem)] min-h-[480px] gap-4 lg:grid-cols-[340px_1fr]">
        <aside className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex gap-1 border-b border-slate-100 p-2 text-sm">
            {([['abiertas', 'Abiertas'], ['bot', 'Con el asistente'], ['cerradas', 'Cerradas']] as const).map(([k, t]) => (
              <button key={k} onClick={() => setFiltro(k)} className={cn('flex-1 rounded-md px-2 py-1.5', filtro === k ? 'bg-blue-700 font-medium text-white' : 'text-slate-600 hover:bg-slate-100')}>{t}</button>
            ))}
          </div>
          <ul className="flex-1 overflow-y-auto">
            {!lista ? <Cargando /> : lista.map((c) => (
              <li key={c.id}>
                <button onClick={() => setActual(c.id)} className={cn('w-full border-b border-slate-100 px-3 py-2.5 text-left hover:bg-slate-50', actual === c.id && 'bg-blue-50')}>
                  <span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-medium">{c.empleado}</span><Insignia color={ESTADO[c.estado][0]}>{ESTADO[c.estado][1]}</Insignia></span>
                  <span className="block truncate text-xs text-slate-600">{c.asunto ?? 'Sin asunto'}</span>
                  <span className="block truncate text-xs text-slate-400">{c.ultimo_autor === 'empleado' ? '↳ ' : ''}{c.ultimo}</span>
                  <span className="block text-[11px] text-slate-400">{fechaHora(c.actualizado)}{c.agente ? ` · ${c.agente}` : ''}</span>
                </button>
              </li>
            ))}
            {lista && !lista.length && <li className="p-4 text-sm text-slate-500">No hay conversaciones.</li>}
          </ul>
        </aside>
        <section className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
          {!actual ? <div className="grid flex-1 place-items-center text-sm text-slate-500"><span className="flex items-center gap-2"><Headset className="size-5" />Elige una conversación</span></div>
            : !datos ? <Cargando /> : (
            <>
              <header className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3">
                <div>
                  <p className="text-sm font-semibold">{datos.empleado ? <Link className="hover:underline" to={`/rrhh/empleados/${datos.empleado.id}`}>{datos.empleado.nombres} {datos.empleado.apellidos}</Link> : '—'}</p>
                  <p className="text-xs text-slate-500">{[datos.empleado?.cedula, datos.empleado?.cargo, datos.empleado?.dependencia].filter(Boolean).join(' · ')} · {datos.conversacion.asunto ?? ''}</p>
                </div>
                {datos.conversacion.estado !== 'cerrada' && <Boton tam="sm" variante="secundario" onClick={cerrar}><X className="size-4" />Cerrar</Boton>}
              </header>
              <div className="flex-1 overflow-y-auto p-4"><Hilo mensajes={datos.mensajes} soyAgente /></div>
              <form onSubmit={responder} className="flex gap-2 border-t border-slate-200 bg-white p-3">
                <input value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={2000}
                  disabled={['bot', 'cerrada'].includes(datos.conversacion.estado)}
                  placeholder={datos.conversacion.estado === 'bot' ? 'La está atendiendo el asistente' : datos.conversacion.estado === 'cerrada' ? 'Conversación cerrada' : 'Responde al empleado…'}
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none disabled:bg-slate-100" />
                <Boton disabled={!texto.trim() || ['bot', 'cerrada'].includes(datos.conversacion.estado)}><Send className="size-4" /></Boton>
              </form>
            </>
          )}
        </section>
      </div>
    </>
  );
}
