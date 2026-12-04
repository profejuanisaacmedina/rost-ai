import { CheckCircle2, Coffee, LogIn, LogOut, MapPin, Utensils } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Human } from '@vladmandic/human';
import CapturaFacial, { type Capturas } from '../../components/CapturaFacial';
import { Aviso, Boton, Cargando, cn, Encabezado, Tarjeta } from '../../components/ui';
import { api, ubicacion } from '../../lib/api';
import { fechaLarga, TIPO_MARCACION, hora12 } from '../../lib/formato';
import { cargarMotor, type Paso } from '../../lib/rostro';

const TIPOS = ['entrada', 'inicio_almuerzo', 'fin_almuerzo', 'salida'] as const;
type Tipo = (typeof TIPOS)[number];
const ICONO = { entrada: LogIn, inicio_almuerzo: Utensils, fin_almuerzo: Coffee, salida: LogOut };

export default function Marcar() {
  const [estado, setEstado] = useState<any>(null);
  const [fase, setFase] = useState<'inicio' | 'preparando' | 'camara' | 'enviando' | 'exito' | 'error'>('inicio');
  const [msg, setMsg] = useState('');
  const [tipo, setTipo] = useState<Tipo>('entrada');
  const [reto, setReto] = useState<{ nonce: string; pasos: Paso[] } | null>(null);
  const [human, setHuman] = useState<Human | null>(null);
  const [pos, setPos] = useState<{ lat: number; lng: number; precision: number } | null>(null);
  const [resultado, setResultado] = useState<any>(null);

  const cargar = () => api.get('/portal/estado').then(setEstado).catch((e) => { setMsg(e.message); setFase('error'); });
  useEffect(() => { cargar(); }, []);

  async function empezar(t: Tipo) {
    setTipo(t); setFase('preparando'); setMsg('Preparando…');
    try {
      const [r, h, p] = await Promise.all([api.post('/portal/reto', { tipo: t }), cargarMotor(setMsg), ubicacion()]);
      setReto(r); setHuman(h); setPos(p); setFase('camara');
    } catch (e) { setMsg((e as Error).message); setFase('error'); }
  }

  async function completo(capturas: Capturas) {
    setFase('enviando');
    try {
      const r = await api.post('/portal/marcar', { nonce: reto!.nonce, capturas, lat: pos?.lat, lng: pos?.lng, precision: pos?.precision });
      setResultado(r); setFase('exito'); cargar();
    } catch (e) { setMsg((e as Error).message); setFase('error'); }
  }

  if (!estado && fase !== 'error') return <Cargando />;
  const e = estado?.empleado;
  const hechas: Record<string, string> = Object.fromEntries((estado?.hoy ?? []).map((m: any) => [m.tipo, hora12(m.hora)]));

  return (
    <>
      <Encabezado titulo={e ? `Hola, ${e.nombres.split(' ')[0]}` : 'Marcar asistencia'} descripcion={estado ? fechaLarga(estado.fecha) : undefined} />
      <div className="mx-auto max-w-xl space-y-5">
        {fase === 'inicio' && estado && (
          <>
            {e.vip && <Aviso tipo="info">Eres empleado VIP: no necesitas registrar tu asistencia. Si lo deseas, igual puedes marcar.</Aviso>}
            {!e.tiene_rostro && !e.vip && <Aviso>Tu rostro aún no está registrado. Pide a Recursos Humanos que lo registre para poder marcar.</Aviso>}
            <Tarjeta titulo="Marcaciones de hoy">
              <ol className="grid grid-cols-4 gap-2">
                {TIPOS.map((t) => {
                  const I = ICONO[t];
                  return (
                    <li key={t} className={cn('flex flex-col items-center gap-1 rounded-lg p-3 text-center', hechas[t] ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-50 text-slate-400')}>
                      <I className="size-5" />
                      <span className="text-[11px] font-medium leading-tight">{TIPO_MARCACION[t]}</span>
                      <span className="text-sm font-semibold">{hechas[t] ?? '—'}</span>
                    </li>
                  );
                })}
              </ol>
              {e.jornada && <p className="mt-3 text-xs text-slate-500">Jornada: {e.jornada} ({hora12(e.hora_entrada)} a {hora12(e.hora_salida)}) · {e.dependencia ?? 'Sin dependencia'}</p>}
            </Tarjeta>
            <div className="grid gap-3 sm:grid-cols-2">
              {ordenarPermitidos(estado).map((t: Tipo, i: number) => {
                const I = ICONO[t];
                return (
                  <Boton key={t} tam="lg" variante={i === 0 ? 'primario' : 'secundario'} disabled={!e.tiene_rostro} onClick={() => empezar(t)} className="py-5 text-base">
                    <I className="size-5" />Marcar {TIPO_MARCACION[t].toLowerCase()}
                  </Boton>
                );
              })}
            </div>
            <p className="flex items-center gap-1.5 text-xs text-slate-500"><MapPin className="size-3.5" />Se guardan tu foto y tu ubicación con cada marcación.</p>
          </>
        )}

        {fase === 'preparando' && <Cargando texto={msg} />}
        {fase === 'enviando' && <Cargando texto="Validando tu identidad…" />}
        {fase === 'camara' && human && reto && (
          <Tarjeta titulo={`Marcar ${TIPO_MARCACION[tipo].toLowerCase()}`}>
            <CapturaFacial human={human} pasos={reto.pasos} onCompleto={completo} onError={(m) => { setMsg(m); setFase('error'); }} />
            <Boton variante="fantasma" className="mt-3 w-full" onClick={() => setFase('inicio')}>Cancelar</Boton>
          </Tarjeta>
        )}
        {fase === 'exito' && resultado && (
          <Tarjeta>
            <div className="flex flex-col items-center gap-2 py-4 text-center">
              <CheckCircle2 className="size-16 text-emerald-600" />
              <h2 className="text-xl font-semibold">{TIPO_MARCACION[resultado.tipo]} registrada</h2>
              <p className="text-4xl font-bold text-blue-900">{hora12(resultado.hora)}</p>
              <Boton className="mt-3" onClick={() => setFase('inicio')}>Listo</Boton>
            </div>
          </Tarjeta>
        )}
        {fase === 'error' && (
          <Tarjeta>
            <Aviso>{msg}</Aviso>
            <div className="mt-4 flex gap-2">
              <Boton onClick={() => (estado ? empezar(tipo) : cargar())}>Intentar de nuevo</Boton>
              <Boton variante="secundario" onClick={() => { setFase('inicio'); cargar(); }}>Volver</Boton>
            </div>
          </Tarjeta>
        )}
      </div>
    </>
  );
}

/** Después de la hora de fin de almuerzo (o si el turno no marca almuerzo), la salida va primero. */
function ordenarPermitidos(estado: any): Tipo[] {
  const p: Tipo[] = estado.permitidos;
  const e = estado.empleado;
  const tarde = !e?.marcar_almuerzo || !e?.hora_almuerzo_fin || estado.hora >= e.hora_almuerzo_fin;
  return tarde && p.includes('salida') ? ['salida', ...p.filter((t) => t !== 'salida')] : p;
}
