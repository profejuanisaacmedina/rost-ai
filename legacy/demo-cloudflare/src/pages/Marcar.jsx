import { useState } from 'react';
import CapturaFacial from '../components/CapturaFacial';
import { cargarMotor } from '../lib/face';
import { api, ubicacion } from '../lib/api';

const MAX_INTENTOS = 3;

export default function Marcar() {
  const [cedula, setCedula] = useState(() => { try { return localStorage.getItem('rostai.cedula') || ''; } catch { return ''; } });
  const [fase, setFase] = useState('inicio'); // inicio | cargando | camara | enviando | exito | error
  const [mensaje, setMensaje] = useState('');
  const [reto, setReto] = useState(null);
  const [human, setHuman] = useState(null);
  const [resultado, setResultado] = useState(null);
  const [intentos, setIntentos] = useState(0);
  const [posicion, setPosicion] = useState(null);

  async function empezar(e) {
    e?.preventDefault();
    if (!cedula.trim()) return;
    try { localStorage.setItem('rostai.cedula', cedula.trim()); } catch { /* ignorar */ }
    setFase('cargando');
    setMensaje('Verificando…');
    try {
      const [r, h, pos] = await Promise.all([api.reto(cedula.trim()), cargarMotor(setMensaje), ubicacion()]);
      setReto(r); setHuman(h); setPosicion(pos);
      setFase('camara');
    } catch (err) {
      setMensaje(err.message || 'No se pudo iniciar'); setFase('error');
    }
  }

  async function completado({ frontal, frontalFinal, pasos, real, vivo, foto }) {
    setFase('enviando');
    try {
      const r = await api.marcar({ nonce: reto.nonce, frontal, frontalFinal, pasos, real, vivo, foto, ...(posicion || {}) });
      setResultado(r); setIntentos(0); setFase('exito');
    } catch (err) {
      fallo(err.message);
    }
  }

  function fallo(msg) {
    setIntentos((n) => n + 1);
    setMensaje(msg); setFase('error');
  }

  if (fase === 'inicio') return (
    <form className="tarjeta" onSubmit={empezar}>
      <h2>Registrar asistencia</h2>
      <label>Número de cédula
        <input value={cedula} onChange={(e) => setCedula(e.target.value)} placeholder="8-123-4567" inputMode="text" autoComplete="off" />
      </label>
      <button className="primario" disabled={!cedula.trim()}>Marcar con mi rostro</button>
      <p className="nota">Se te pedirá mirar de frente, mover la cabeza en 3 direcciones al azar y volver a mirar de frente.</p>
    </form>
  );

  if (fase === 'cargando' || fase === 'enviando') return (
    <div className="tarjeta centro"><div className="spinner" /><p>{fase === 'enviando' ? 'Validando tu rostro…' : mensaje}</p></div>
  );

  if (fase === 'camara') return (
    <div className="tarjeta">
      <h2>Hola, {reto.nombre}</h2>
      <p className="nota">Registrarás tu <b>{reto.siguiente}</b></p>
      <CapturaFacial human={human} pasos={reto.pasos} onCompleto={completado} onError={fallo} />
      <button className="secundario" onClick={() => setFase('inicio')}>Cancelar</button>
    </div>
  );

  if (fase === 'exito') return (
    <div className="tarjeta centro exito">
      <div className="icono">✓</div>
      <h2>{resultado.tipo === 'entrada' ? 'Entrada registrada' : 'Salida registrada'}</h2>
      <p className="grande">{resultado.fechaHora.slice(11, 16)}</p>
      <p>{resultado.nombre}</p>
      <button className="primario" onClick={() => setFase('inicio')}>Listo</button>
    </div>
  );

  return (
    <div className="tarjeta centro error">
      <div className="icono">!</div>
      <h2>No se pudo registrar</h2>
      <p>{mensaje}</p>
      {intentos >= MAX_INTENTOS
        ? <p className="nota">Has fallado {intentos} veces. Si el problema continúa, avisa a tu supervisor o a Recursos Humanos para que registre tu marcación manualmente.</p>
        : null}
      <button className="primario" onClick={empezar}>Intentar de nuevo</button>
      <button className="secundario" onClick={() => setFase('inicio')}>Volver</button>
    </div>
  );
}
