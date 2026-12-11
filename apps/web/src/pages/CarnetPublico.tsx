import { CheckCircle2, Loader2, Star } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { cn, PiePagina } from '../components/ui';

// Página pública del QR del carné: datos generales del empleado y formulario para calificar la atención.
// No requiere sesión ni muestra datos sensibles.
export default function CarnetPublico() {
  const token = window.location.pathname.split('/')[2] ?? '';
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState('');
  const [puntos, setPuntos] = useState(0);
  const [hover, setHover] = useState(0);
  const [form, setForm] = useState({ comentario: '', nombre: '', contacto: '' });
  const [estado, setEstado] = useState<'form' | 'enviando' | 'listo'>('form');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    fetch(`/api/publico/carnet/${token}`).then(async (r) => {
      const j = await r.json();
      if (!r.ok) throw new Error(j.error); setD(j);
    }).catch((e) => setError(e.message));
  }, [token]);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!puntos) return setMsg('Elige de 1 a 5 estrellas.');
    setEstado('enviando'); setMsg('');
    const r = await fetch(`/api/publico/carnet/${token}/evaluar`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ puntuacion: puntos, comentario: form.comentario || null, nombre: form.nombre || null, contacto: form.contacto || null }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setMsg(j.error || 'No se pudo enviar.'); setEstado('form'); return; }
    setEstado('listo');
  }

  const etiqueta = ['', 'Muy mala', 'Mala', 'Regular', 'Buena', 'Excelente'];
  return (
    <div className="flex min-h-full flex-col bg-gradient-to-b from-[#3b46f1] to-[#1d1fa6] px-4 pt-8">
      <div className="mx-auto max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl">
        {error ? <p className="p-8 text-center text-slate-700">{error}</p> : !d ? <div className="grid h-60 place-items-center"><Loader2 className="size-7 animate-spin text-blue-700" /></div> : (
          <>
            <header className="flex items-center justify-between gap-3 bg-gradient-to-r from-blue-900 to-blue-700 px-5 py-4 text-white">
              <p className="text-lg font-bold">{d.empresa}</p>
              {d.tiene_logo && <img src={`/api/publico/carnet/${token}/logo`} alt="" className="h-10 max-w-28 rounded bg-white object-contain p-1" />}
            </header>
            <div className="flex flex-col items-center px-6 pt-6 text-center">
              {d.tiene_foto && <img src={`/api/publico/carnet/${token}/foto`} alt={`Foto de ${d.nombres}`} className="size-28 rounded-2xl object-cover ring-4 ring-blue-100" />}
              <h1 className="mt-3 text-xl font-bold text-slate-900">{d.nombres} {d.apellidos}</h1>
              <p className="text-sm font-medium text-blue-800">{d.cargo ?? 'Colaborador'}</p>
              <p className="text-sm text-slate-500">{[d.unidad, d.dependencia].filter(Boolean).join(' · ')}</p>
              {d.codigo && <p className="mt-1 text-xs text-slate-400">Código {d.codigo}</p>}
            </div>
            {estado === 'listo' ? (
              <div className="flex flex-col items-center gap-2 p-8 text-center">
                <CheckCircle2 className="size-14 text-emerald-600" />
                <p className="text-lg font-semibold">¡Gracias por tu evaluación!</p>
                <p className="text-sm text-slate-500">Nos ayuda a mejorar la atención.</p>
              </div>
            ) : (
              <form onSubmit={enviar} className="space-y-4 p-6">
                <p className="text-center font-semibold text-slate-800">¿Cómo te atendió {d.nombres.split(' ')[0]}?</p>
                <div className="flex justify-center gap-1" onMouseLeave={() => setHover(0)}>
                  {[1, 2, 3, 4, 5].map((i) => (
                    <button type="button" key={i} onClick={() => setPuntos(i)} onMouseEnter={() => setHover(i)} aria-label={`${i} estrellas`}>
                      <Star className={cn('size-10 transition', i <= (hover || puntos) ? 'fill-amber-400 text-amber-400' : 'text-slate-300')} />
                    </button>
                  ))}
                </div>
                <p className="h-5 text-center text-sm text-slate-600">{etiqueta[hover || puntos]}</p>
                <textarea value={form.comentario} onChange={(e) => setForm({ ...form, comentario: e.target.value })} maxLength={1000} rows={3}
                  placeholder="Comentario (opcional)" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none" />
                <div className="grid grid-cols-2 gap-2">
                  <input value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} maxLength={120} placeholder="Tu nombre (opcional)" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                  <input value={form.contacto} onChange={(e) => setForm({ ...form, contacto: e.target.value })} maxLength={120} placeholder="Teléfono o correo (opcional)" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                {msg && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{msg}</p>}
                <button disabled={estado === 'enviando'} className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-3.5 font-semibold text-white hover:bg-black disabled:opacity-60">
                  {estado === 'enviando' && <Loader2 className="size-4 animate-spin" />}Enviar evaluación
                </button>
                <p className="text-center text-[11px] text-slate-400">Tu nombre y contacto son opcionales y solo los ve Recursos Humanos.</p>
              </form>
            )}
          </>
        )}
      </div>
      <p className="mt-4 text-center text-xs text-blue-100">Rost-AI · Recursos Humanos</p>
      <PiePagina tono="oscuro" className="mt-auto pt-6" />
    </div>
  );
}
