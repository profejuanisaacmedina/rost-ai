import { useEffect, useState } from 'react';
import CapturaFacial from '../components/CapturaFacial';
import { cargarMotor } from '../lib/face';
import { api, hoyPanama } from '../lib/api';

export default function Admin() {
  const [pin, setPin] = useState(() => { try { return sessionStorage.getItem('rostai.pin') || ''; } catch { return ''; } });
  const [autenticado, setAutenticado] = useState(false);
  const [error, setError] = useState('');
  const [vista, setVista] = useState('marcaciones');

  useEffect(() => { if (pin) api.login(pin).then(() => setAutenticado(true)).catch(() => {}); }, []); // eslint-disable-line

  async function entrar(e) {
    e.preventDefault();
    try { await api.login(pin); sessionStorage.setItem('rostai.pin', pin); setAutenticado(true); setError(''); }
    catch (err) { setError(err.message); }
  }

  if (!autenticado) return (
    <form className="tarjeta" onSubmit={entrar}>
      <h2>Recursos Humanos</h2>
      <label>PIN de administración
        <input type="password" value={pin} onChange={(e) => setPin(e.target.value)} inputMode="numeric" />
      </label>
      {error && <p className="texto-error">{error}</p>}
      <button className="primario">Entrar</button>
    </form>
  );

  return (
    <div>
      <div className="subtabs">
        {[['marcaciones', 'Marcaciones'], ['empleados', 'Empleados'], ['registrar', 'Registrar empleado'], ['intentos', 'Intentos fallidos']].map(([k, t]) => (
          <button key={k} className={vista === k ? 'activo' : ''} onClick={() => setVista(k)}>{t}</button>
        ))}
      </div>
      {vista === 'marcaciones' && <Marcaciones pin={pin} />}
      {vista === 'empleados' && <Empleados pin={pin} />}
      {vista === 'registrar' && <FormEmpleado pin={pin} onListo={() => setVista('empleados')} onCancelar={() => setVista('empleados')} />}
      {vista === 'intentos' && <Intentos pin={pin} />}
    </div>
  );
}

function Marcaciones({ pin }) {
  const [desde, setDesde] = useState(hoyPanama());
  const [hasta, setHasta] = useState(hoyPanama());
  const [filas, setFilas] = useState([]);
  const [detalle, setDetalle] = useState(null);
  const cargar = () => api.marcaciones(pin, desde, hasta).then(setFilas).catch((e) => alertar(e));
  useEffect(() => { cargar(); }, [desde, hasta]); // eslint-disable-line

  function exportar() {
    const enc = ['Cédula', 'Nombre', 'Departamento', 'Tipo', 'Fecha y hora', 'Similitud', 'Latitud', 'Longitud'];
    const csv = [enc, ...filas.map((f) => [f.cedula, f.nombre, f.departamento || '', f.tipo, f.fecha_hora, f.similitud?.toFixed(2), f.lat ?? '', f.lng ?? ''])]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `marcaciones_${desde}_${hasta}.csv`;
    a.click();
  }

  return (
    <div className="tarjeta ancha">
      <div className="filtros">
        <label>Desde <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
        <label>Hasta <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
        <button className="secundario" onClick={cargar}>Actualizar</button>
        <button className="primario" onClick={exportar} disabled={!filas.length}>Exportar CSV</button>
      </div>
      <Tabla
        columnas={['Hora', 'Cédula', 'Nombre', 'Depto.', 'Tipo', 'Similitud', '']}
        filas={filas.map((f) => [f.fecha_hora, f.cedula, f.nombre, f.departamento || '—',
          <span key="t" className={`chip ${f.tipo}`}>{f.tipo}</span>, f.similitud?.toFixed(2),
          (f.tiene_foto || f.lat != null)
            ? <button key="v" className="enlace neutro" onClick={() => setDetalle(f)}>Ver foto y ubicación</button> : ''])}
        vacio="No hay marcaciones en este rango."
      />
      {detalle && <DetalleMarcacion pin={pin} m={detalle} onCerrar={() => setDetalle(null)} />}
    </div>
  );
}

function DetalleMarcacion({ pin, m, onCerrar }) {
  const [foto, setFoto] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let url = null;
    if (m.tiene_foto) api.fotoMarcacion(pin, m.id).then((u) => { url = u; setFoto(u); }).catch((e) => setError(e.message));
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [m.id]); // eslint-disable-line
  const d = 0.004; // ~400 m alrededor del punto
  const mapa = m.lat != null
    ? `https://www.openstreetmap.org/export/embed.html?bbox=${m.lng - d},${m.lat - d},${m.lng + d},${m.lat + d}&layer=mapnik&marker=${m.lat},${m.lng}`
    : null;
  return (
    <div className="modal" onClick={onCerrar}>
      <div className="tarjeta ancha" onClick={(e) => e.stopPropagation()}>
        <h2>{m.nombre} · <span className={`chip ${m.tipo}`}>{m.tipo}</span> {m.fecha_hora}</h2>
        <div className="detalle-marcacion">
          <div>{foto ? <img src={foto} alt={`Foto de ${m.nombre}`} /> : <p className="nota">{error || (m.tiene_foto ? 'Cargando foto…' : 'Marcación sin foto (anterior a esta versión).')}</p>}</div>
          <div>{mapa
            ? <><iframe title="Ubicación" src={mapa} loading="lazy" />
                <p className="nota">{m.lat.toFixed(5)}, {m.lng.toFixed(5)}</p></>
            : <p className="nota">Sin ubicación (el empleado no la permitió).</p>}</div>
        </div>
        <button className="secundario" onClick={onCerrar}>Cerrar</button>
      </div>
    </div>
  );
}

function estadoRostro(f) {
  if (!f.muestras) return <span className="chip alerta">Sin rostro</span>;
  if (f.rostro_v !== 2) return <span className="chip alerta" title="Registro antiguo con perfiles. Recaptura para mayor precisión.">Recapturar</span>;
  return <span className="chip entrada">OK</span>;
}

function Empleados({ pin }) {
  const [filas, setFilas] = useState([]);
  const [editando, setEditando] = useState(null);
  const cargar = () => api.empleados(pin).then(setFilas).catch(alertar);
  useEffect(() => { cargar(); }, []); // eslint-disable-line
  async function desactivar(f) {
    if (!confirm(`¿Desactivar a ${f.nombre}? Se borrarán sus datos faciales.`)) return;
    await api.eliminarEmpleado(pin, f.id).catch(alertar);
    cargar();
  }
  if (editando) return (
    <FormEmpleado pin={pin} empleado={editando}
      onListo={() => { setEditando(null); cargar(); }} onCancelar={() => setEditando(null)} />
  );
  return (
    <div className="tarjeta ancha">
      <Tabla
        columnas={['Cédula', 'Nombre', 'Departamento', 'Rostro', 'Estado', '']}
        filas={filas.map((f) => [f.cedula, f.nombre, f.departamento || '—', estadoRostro(f), f.activo ? 'Activo' : 'Inactivo',
          <span key="b" className="acciones">
            <button className="enlace neutro" onClick={() => setEditando(f)}>Editar</button>
            {f.activo ? <button className="enlace" onClick={() => desactivar(f)}>Desactivar</button> : null}
          </span>])}
        vacio="Aún no hay empleados registrados."
      />
    </div>
  );
}

/** Registro (sin `empleado`) o edición (con `empleado`) de un empleado. */
function FormEmpleado({ pin, empleado, onListo, onCancelar }) {
  const editar = Boolean(empleado);
  const [form, setForm] = useState({
    cedula: empleado?.cedula || '', nombre: empleado?.nombre || '', departamento: empleado?.departamento || '',
    activo: empleado ? Boolean(empleado.activo) : true,
  });
  const [fase, setFase] = useState('datos'); // datos | cargando | camara | guardando | listo | error
  const [human, setHuman] = useState(null);
  const [msg, setMsg] = useState('');
  const tieneRostro = editar && empleado.muestras > 0;

  async function guardar(embeddings) {
    setFase('guardando');
    try {
      const datos = { cedula: form.cedula, nombre: form.nombre, departamento: form.departamento, ...(embeddings ? { embeddings } : {}) };
      if (editar) await api.editarEmpleado(pin, empleado.id, { ...datos, activo: form.activo });
      else await api.crearEmpleado(pin, datos);
      setMsg(editar ? 'Cambios guardados.' : `${form.nombre} quedó registrado.`);
      setFase('listo');
    } catch (err) { setMsg(err.message); setFase('error'); }
  }

  async function capturar() {
    setFase('cargando');
    try { setHuman(await cargarMotor(setMsg)); setFase('camara'); }
    catch { setMsg('No se pudo cargar el motor facial'); setFase('error'); }
  }

  function enviar(e) {
    e.preventDefault();
    const accion = e.nativeEvent.submitter?.value;
    // Registrar, recapturar o reactivar a alguien sin rostro requiere la cámara
    if (!editar || accion === 'recapturar' || (form.activo && !tieneRostro)) capturar();
    else guardar();
  }

  const campo = (k) => ({ value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }) });

  if (fase === 'datos') return (
    <form className="tarjeta" onSubmit={enviar}>
      <h2>{editar ? `Editar a ${empleado.nombre}` : 'Registrar empleado'}</h2>
      <label>Cédula <input required {...campo('cedula')} placeholder="8-123-4567" /></label>
      <label>Nombre completo <input required {...campo('nombre')} /></label>
      <label>Departamento <input {...campo('departamento')} /></label>
      {editar && (
        <label className="check">
          <input type="checkbox" checked={form.activo} onChange={(e) => setForm({ ...form, activo: e.target.checked })} /> Activo
        </label>
      )}
      {editar ? (
        <>
          {form.activo && !tieneRostro
            ? <p className="nota">Este empleado no tiene rostro registrado: al guardar se abrirá la cámara.</p>
            : <button className="primario" value="guardar">Guardar cambios</button>}
          {form.activo && <button className="secundario" value="recapturar">{tieneRostro ? 'Guardar y recapturar rostro' : 'Guardar y capturar rostro'}</button>}
          <button type="button" className="secundario" onClick={onCancelar}>Cancelar</button>
        </>
      ) : (
        <button className="primario">Continuar a captura facial</button>
      )}
      <p className="nota">Para la captura, el empleado debe estar presente y solo: mira de frente, gira a la izquierda,
        a la derecha y vuelve al frente. No se guardan fotos, solo vectores faciales de frente.</p>
    </form>
  );
  if (fase === 'camara') return (
    <div className="tarjeta">
      <h2>Captura de {form.nombre}</h2>
      <CapturaFacial human={human} pasos={['izquierda', 'derecha']} factor={0.6} tiempoMax={90}
        onCompleto={({ muestrasFrontales }) => guardar(muestrasFrontales)} onError={(m) => { setMsg(m); setFase('error'); }} />
      <button className="secundario" onClick={() => setFase('datos')}>Cancelar</button>
    </div>
  );
  if (fase === 'listo') return (
    <div className="tarjeta centro exito"><div className="icono">✓</div><p>{msg}</p><button className="primario" onClick={onListo}>Listo</button></div>
  );
  if (fase === 'error') return (
    <div className="tarjeta centro error"><div className="icono">!</div><p>{msg}</p><button className="primario" onClick={() => setFase('datos')}>Volver</button></div>
  );
  return <div className="tarjeta centro"><div className="spinner" /><p>{fase === 'guardando' ? 'Guardando…' : msg}</p></div>;
}

function Intentos({ pin }) {
  const [filas, setFilas] = useState([]);
  useEffect(() => { api.intentos(pin).then(setFilas).catch(alertar); }, []); // eslint-disable-line
  return (
    <div className="tarjeta ancha">
      <Tabla columnas={['Fecha y hora', 'Cédula', 'Nombre', 'Motivo', 'Similitud', 'Detalle']}
        filas={filas.map((f) => [f.fecha_hora, f.cedula, f.nombre || '—', f.motivo, f.similitud?.toFixed(2) ?? '—', f.detalle || ''])}
        vacio="Sin intentos fallidos." />
    </div>
  );
}

function Tabla({ columnas, filas, vacio }) {
  if (!filas.length) return <p className="nota">{vacio}</p>;
  return (
    <div className="tabla-scroll">
      <table>
        <thead><tr>{columnas.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{filas.map((f, i) => <tr key={i}>{f.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function alertar(e) { alert(e.message || e); }
