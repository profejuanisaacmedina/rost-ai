// Portal del trabajador: sus evaluaciones del desempeño. Puede leerlas, dejar su comentario y acusar recibo.
import { CheckCircle2, ClipboardCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AreaTexto, Aviso, Boton, Cargando, cn, Encabezado, Insignia, Tarjeta } from '../../components/ui';
import { api } from '../../lib/api';
import { fechaCorta, fechaHora } from '../../lib/formato';
import { colorPuntaje, ESTADO_EVAL } from '../rrhh/Desempeno';

export default function MisEvaluaciones() {
  const [lista, setLista] = useState<any[] | null>(null);
  const cargar = () => api.get('/mis-evaluaciones').then(setLista).catch(() => setLista([]));
  useEffect(() => { cargar(); }, []);
  return (
    <>
      <Encabezado titulo="Mis evaluaciones del desempeño" descripcion="Revisa cómo te evaluaron en cada período, deja tu comentario y confirma que la leíste." />
      {!lista ? <Cargando /> : !lista.length ? (
        <Tarjeta><p className="py-8 text-center text-sm text-slate-500"><ClipboardCheck className="mx-auto mb-2 size-8 text-slate-300" />Aún no tienes evaluaciones del desempeño.</p></Tarjeta>
      ) : (
        <div className="space-y-5">{lista.map((e) => <Evaluacion key={e.id} e={e} alCambiar={cargar} />)}</div>
      )}
    </>
  );
}

function Evaluacion({ e, alCambiar }: { e: any; alCambiar: () => void }) {
  const [comentario, setComentario] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const etiqueta = (v: number) => (e.escala ?? []).find((s: any) => s.valor === v)?.etiqueta ?? '';
  const max = Math.max(...(e.escala ?? [{ valor: 5 }]).map((s: any) => s.valor));
  return (
    <Tarjeta titulo={<span className="inline-flex flex-wrap items-center gap-2">{e.periodo}<span className="text-sm font-normal text-slate-500">{fechaCorta(e.desde)} – {fechaCorta(e.hasta)}</span></span>}
      acciones={<Insignia color={ESTADO_EVAL[e.estado][1]}>{e.estado === 'enviada' ? 'Pendiente de acusar' : ESTADO_EVAL[e.estado][0]}</Insignia>}>
      <div className="grid gap-6 lg:grid-cols-[200px_1fr]">
        <div className="rounded-xl bg-slate-50 p-4 text-center">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Puntaje</p>
          <p className={cn('text-5xl font-semibold tabular-nums', colorPuntaje(e.puntaje))}>{e.puntaje?.toFixed(1) ?? '—'}</p>
          <p className="text-sm text-slate-500">de 100</p>
          <p className="mt-2 font-medium text-slate-800">{e.calificacion}</p>
          <p className="mt-3 text-xs text-slate-500">Evaluó {e.evaluador ?? '—'}</p>
        </div>
        <div className="space-y-4">
          <ul className="divide-y divide-slate-100 text-sm">
            {(e.criterios ?? []).map((k: any) => {
              const r = e.respuestas.find((x: any) => x.criterio_id === k.id);
              return (
                <li key={k.id} className="py-2">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-slate-700">{k.nombre} <span className="text-xs text-slate-400">· {k.peso} %</span></span>
                    <span className="shrink-0 text-slate-900"><b className="tabular-nums">{r?.valor ?? '—'}</b>{r ? <span className="text-slate-500"> · {etiqueta(r.valor)}</span> : null}</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-blue-600" style={{ width: `${r ? (r.valor / max) * 100 : 0}%` }} /></div>
                  {r?.comentario && <p className="mt-1 text-xs text-slate-500">{r.comentario}</p>}
                </li>
              );
            })}
          </ul>
          {([['fortalezas', 'Fortalezas'], ['mejoras', 'Áreas de mejora'], ['plan_accion', 'Objetivos y plan de acción'], ['comentario_evaluador', 'Comentario del evaluador']] as const)
            .filter(([c]) => e[c]).map(([c, t]) => (
              <div key={c}><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t}</p><p className="mt-0.5 whitespace-pre-wrap text-sm text-slate-800">{e[c]}</p></div>
            ))}
          {e.estado === 'acusada' ? (
            <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
              <p className="flex items-center gap-1.5 font-medium"><CheckCircle2 className="size-4" />Acusaste recibo el {fechaHora(e.acusada_en)}</p>
              {e.comentario_empleado && <p className="mt-1 whitespace-pre-wrap">Tu comentario: {e.comentario_empleado}</p>}
            </div>
          ) : (
            <div className="space-y-2 rounded-lg border border-blue-200 bg-blue-50/50 p-3">
              <p className="text-sm font-medium text-slate-800">Tu comentario (opcional)</p>
              <AreaTexto rows={3} maxLength={3000} value={comentario} onChange={(x) => setComentario(x.target.value)} placeholder="¿Estás de acuerdo? ¿Algo que quieras agregar?" />
              {error && <Aviso>{error}</Aviso>}
              <Boton cargando={enviando} onClick={async () => {
                setEnviando(true); setError('');
                try { await api.post(`/mis-evaluaciones/${e.id}/acusar`, { comentario: comentario.trim() || null }); alCambiar(); }
                catch (x) { setError((x as Error).message); setEnviando(false); }
              }}><CheckCircle2 className="size-4" />Acusar recibo</Boton>
              <p className="text-xs text-slate-500">Acusar recibo confirma que la leíste; no significa que estés de acuerdo.</p>
            </div>
          )}
        </div>
      </div>
    </Tarjeta>
  );
}
