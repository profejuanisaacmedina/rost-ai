async function llamar(ruta, { metodo = 'GET', datos, pin } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (pin) headers['X-Admin-Pin'] = pin;
  const r = await fetch(ruta, { method: metodo, headers, body: datos ? JSON.stringify(datos) : undefined });
  let j = null;
  try { j = await r.json(); } catch { /* sin cuerpo */ }
  if (!r.ok) throw new Error(j?.error || `Error ${r.status}`);
  return j;
}

export const api = {
  reto: (cedula) => llamar('/api/reto', { metodo: 'POST', datos: { cedula } }),
  marcar: (datos) => llamar('/api/marcar', { metodo: 'POST', datos }),
  login: (pin) => llamar('/api/admin/login', { pin }),
  empleados: (pin) => llamar('/api/admin/empleados', { pin }),
  crearEmpleado: (pin, datos) => llamar('/api/admin/empleados', { metodo: 'POST', datos, pin }),
  editarEmpleado: (pin, id, datos) => llamar(`/api/admin/empleados/${id}`, { metodo: 'PUT', datos, pin }),
  eliminarEmpleado: (pin, id) => llamar(`/api/admin/empleados/${id}`, { metodo: 'DELETE', pin }),
  marcaciones: (pin, desde, hasta) => llamar(`/api/admin/marcaciones?desde=${desde}&hasta=${hasta}`, { pin }),
  intentos: (pin) => llamar('/api/admin/intentos', { pin }),
  fotoMarcacion: async (pin, id) => {
    const r = await fetch(`/api/admin/marcaciones/${id}/foto`, { headers: { 'X-Admin-Pin': pin } });
    if (!r.ok) throw new Error('Foto no disponible');
    return URL.createObjectURL(await r.blob());
  },
};

export function ubicacion() {
  return new Promise((ok) => {
    if (!navigator.geolocation) return ok(null);
    navigator.geolocation.getCurrentPosition(
      (p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => ok(null),
      { timeout: 4000, maximumAge: 60000 },
    );
  });
}

export function hoyPanama() {
  return new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
}
