import { BookOpen, Download, Loader2, Send, Sparkles, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import TextoIA from '../components/TextoIA';
import { Aviso, Boton, Encabezado, Tabla, Tarjeta, Td } from '../components/ui';
import { api } from '../lib/api';

const SUGERENCIAS = [
  '¿Cuántas tardanzas hubo este mes por dependencia?',
  '¿Qué empleados llegaron tarde más veces en los últimos 30 días?',
  '¿Cuántas solicitudes de vacaciones están pendientes y cuánto llevan esperando?',
  'Distribución de empleados activos por departamento y sexo',
  '¿Cuál es el tiempo promedio de respuesta de las solicitudes por tipo?',
  '¿Qué dice el reglamento sobre las tardanzas y cómo se justifican?',
];

interface Respuesta { pregunta: string; respuesta: string; bloques: any[]; resultados: any[]; fuentes?: string[] }
const etiqueta = (c: string) => c.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());

function Bloque({ b, r }: { b: any; r: any }) {
  if (!r?.filas?.length) return null;
  if (b.tipo === 'cifra') {
    const y = b.y && b.y in r.filas[0] ? b.y : Object.keys(r.filas[0]).find((k) => typeof r.filas[0][k] === 'number') ?? r.columnas[0];
    return (
      <div className="rounded-xl bg-blue-50 p-4">
        <p className="text-xs font-medium uppercase tracking-wide text-blue-800/70">{b.titulo || etiqueta(y)}</p>
        <p className="text-3xl font-semibold text-blue-900">{Number(r.filas[0][y]).toLocaleString('es-PA')}</p>
      </div>
    );
  }
  if (b.tipo === 'barras') {
    const x = b.x && r.columnas.includes(b.x) ? b.x : r.columnas[0];
    const y = b.y && r.columnas.includes(b.y) ? b.y : r.columnas.find((c: string) => typeof r.filas[0][c] === 'number') ?? r.columnas[1];
    const filas = r.filas.slice(0, 20);
    const max = Math.max(1, ...filas.map((f: any) => Number(f[y]) || 0));
    return (
      <div>
        {b.titulo && <p className="mb-2 text-sm font-semibold text-slate-700">{b.titulo}</p>}
        <div className="space-y-1.5">
          {filas.map((f: any, i: number) => (
            <div key={i} className="grid grid-cols-[minmax(0,10rem)_1fr_4rem] items-center gap-2 text-sm">
              <span className="truncate text-slate-600" title={String(f[x])}>{String(f[x] ?? '—')}</span>
              <div className="h-5 rounded bg-slate-100"><div className="h-5 rounded bg-blue-600" style={{ width: `${((Number(f[y]) || 0) / max) * 100}%` }} /></div>
              <span className="text-right font-medium tabular-nums">{Number(f[y] ?? 0).toLocaleString('es-PA')}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div>
      {b.titulo && <p className="mb-2 text-sm font-semibold text-slate-700">{b.titulo}</p>}
      <div className="px-5"><Tabla columnas={r.columnas.map(etiqueta)}>
        {r.filas.slice(0, 100).map((f: any, i: number) => <tr key={i}>{r.columnas.map((c: string) => <Td key={c}>{f[c] == null ? '—' : String(f[c])}</Td>)}</tr>)}
      </Tabla></div>
      {r.filas.length > 100 && <p className="mt-1 text-xs text-slate-500">Mostrando 100 de {r.filas.length} filas.</p>}
    </div>
  );
}

function aCsv(r: any) {
  const lin = [r.columnas.join(','), ...r.filas.map((f: any) => r.columnas.map((c: string) => `"${String(f[c] ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`﻿${lin}`], { type: 'text/csv;charset=utf-8' }));
  a.download = `consulta_${r.id}.csv`;
  a.click();
}

export default function ConsultaIA() {
  const [pregunta, setPregunta] = useState('');
  const [historial, setHistorial] = useState<Respuesta[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');

  async function preguntar(e?: FormEvent, p = pregunta) {
    e?.preventDefault();
    if (!p.trim()) return;
    setCargando(true); setError('');
    try {
      const r = await api.post('/ia/consulta', { pregunta: p, historial: historial.slice(0, 3).map((h) => ({ p: h.pregunta, r: h.respuesta.slice(0, 1500) })) });
      setHistorial([{ pregunta: p, ...r }, ...historial]);
      setPregunta('');
    } catch (err) { setError((err as Error).message); }
    finally { setCargando(false); }
  }

  return (
    <>
      <Encabezado titulo="Consulta con IA" descripcion="Pregunta en lenguaje natural sobre empleados, marcaciones y solicitudes, o sobre las políticas de la base de conocimiento. Solo verás datos de tu alcance."
        acciones={historial.length > 0 && <Boton variante="secundario" onClick={() => setHistorial([])}><Trash2 className="size-4" />Limpiar</Boton>} />
      <Tarjeta>
        <form onSubmit={preguntar} className="flex gap-2">
          <div className="relative flex-1">
            <Sparkles className="absolute left-3 top-3 size-4 text-blue-600" />
            <input value={pregunta} onChange={(e) => setPregunta(e.target.value)} maxLength={1000} disabled={cargando}
              placeholder="Ej.: ¿Cuántas ausencias hubo la semana pasada en la Sede principal?"
              className="w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20" />
          </div>
          <Boton cargando={cargando} disabled={!pregunta.trim()}><Send className="size-4" />Preguntar</Boton>
        </form>
        {!historial.length && (
          <div className="mt-4 flex flex-wrap gap-2">
            {SUGERENCIAS.map((s) => <button key={s} onClick={() => preguntar(undefined, s)} disabled={cargando} className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 hover:border-blue-400 hover:bg-blue-50">{s}</button>)}
          </div>
        )}
        {cargando && <p className="mt-4 flex items-center gap-2 text-sm text-slate-500"><Loader2 className="size-4 animate-spin" />Analizando los datos y las políticas…</p>}
        {error && <div className="mt-4"><Aviso>{error}</Aviso></div>}
      </Tarjeta>
      <div className="mt-6 space-y-6">
        {historial.map((h, i) => (
          <Tarjeta key={historial.length - i} titulo={<span className="font-medium text-slate-700">{h.pregunta}</span>}
            acciones={h.resultados.some((r) => r.filas.length) && h.resultados.map((r) => r.filas.length > 0 && (
              <Boton key={r.id} tam="sm" variante="fantasma" onClick={() => aCsv(r)}><Download className="size-3.5" />CSV {h.resultados.length > 1 ? r.id : ''}</Boton>))}>
            <div className="space-y-5 text-sm text-slate-800">
              <TextoIA texto={h.respuesta} />
              {!!h.fuentes?.length && (
                <p className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                  <BookOpen className="size-3.5" />Según la base de conocimiento:
                  {h.fuentes.map((f) => <span key={f} className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700">{f}</span>)}
                </p>
              )}
              <div className="grid gap-4 md:grid-cols-2">
                {h.bloques.map((b, j) => (
                  <div key={j} className={b.tipo === 'tabla' ? 'md:col-span-2' : ''}><Bloque b={b} r={h.resultados.find((r) => r.id === b.consulta)} /></div>
                ))}
              </div>
            </div>
          </Tarjeta>
        ))}
      </div>
      <p className="mt-4 text-xs text-slate-500">La IA no ve nombres ni cédulas: recibe códigos y los resultados ya calculados. Las consultas solo leen datos y quedan en la auditoría.</p>
    </>
  );
}
