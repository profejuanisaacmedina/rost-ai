export class ErrorApi extends Error {
  constructor(public status: number, mensaje: string, public datos?: Record<string, unknown>) { super(mensaje); }
}

async function llamar<T>(metodo: string, ruta: string, datos?: unknown): Promise<T> {
  const r = await fetch(`/api${ruta}`, {
    method: metodo,
    credentials: 'same-origin',
    // Siempre JSON: el servidor rechaza escrituras sin JSON (protección CSRF)
    headers: metodo === 'GET' ? {} : { 'Content-Type': 'application/json' },
    body: metodo === 'GET' ? undefined : JSON.stringify(datos ?? {}),
  });
  let j: unknown = null;
  try { j = await r.json(); } catch { /* sin cuerpo */ }
  if (!r.ok) {
    const msg = (j as { error?: string })?.error || `Error ${r.status}`;
    if (r.status === 401 && !ruta.startsWith('/auth/')) window.dispatchEvent(new CustomEvent('rostai:sesion-terminada'));
    throw new ErrorApi(r.status, msg, (j ?? undefined) as Record<string, unknown> | undefined);
  }
  return j as T;
}

export const api = {
  get: <T = any>(ruta: string) => llamar<T>('GET', ruta),
  post: <T = any>(ruta: string, datos?: unknown) => llamar<T>('POST', ruta, datos),
  put: <T = any>(ruta: string, datos?: unknown) => llamar<T>('PUT', ruta, datos),
  del: <T = any>(ruta: string) => llamar<T>('DELETE', ruta),
};

/** Descarga un archivo (GET o POST con JSON) y lo guarda con el nombre que indica el servidor. */
export async function descargar(ruta: string, datos?: unknown, nombre = 'archivo'): Promise<Headers> {
  const r = await fetch(`/api${ruta}`, {
    method: datos === undefined ? 'GET' : 'POST', credentials: 'same-origin',
    headers: datos === undefined ? {} : { 'Content-Type': 'application/json' },
    body: datos === undefined ? undefined : JSON.stringify(datos),
  });
  if (!r.ok) {
    const j = await r.json().catch(() => null);
    throw new ErrorApi(r.status, j?.error || `Error ${r.status}`);
  }
  const disp = r.headers.get('content-disposition') ?? '';
  const m = /filename="([^"]+)"/.exec(disp);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await r.blob());
  a.download = m ? decodeURIComponent(m[1]) : nombre;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
  return r.headers;
}

/** Descarga un archivo binario (foto) y devuelve un object URL. */
export async function blobUrl(ruta: string): Promise<string> {
  const r = await fetch(`/api${ruta}`, { credentials: 'same-origin' });
  if (!r.ok) throw new ErrorApi(r.status, 'No disponible');
  return URL.createObjectURL(await r.blob());
}

/** Lee un archivo de imagen como data URL, reduciéndolo a `max` px de lado. */
export function imagenComoDataUrl(archivo: File, max = 1200): Promise<string> {
  return new Promise((ok, mal) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      ok(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => mal(new Error('No se pudo leer la imagen'));
    img.src = URL.createObjectURL(archivo);
  });
}

export const TIPOS_DOCUMENTO = 'application/pdf,image/jpeg,image/png,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Lee un documento (PDF, JPG, PNG, DOCX; máx. 10 MB) como data URL para enviarlo a la API. */
export function archivoComoDataUrl(archivo: File): Promise<{ nombre: string; archivo: string }> {
  return new Promise((ok, mal) => {
    if (archivo.size > 10 * 1024 * 1024) return mal(new Error(`"${archivo.name}" pesa más de 10 MB.`));
    if (!TIPOS_DOCUMENTO.split(',').includes(archivo.type)) return mal(new Error(`"${archivo.name}": solo PDF, JPG, PNG o Word (.docx).`));
    const r = new FileReader();
    r.onload = () => ok({ nombre: archivo.name, archivo: String(r.result) });
    r.onerror = () => mal(new Error('No se pudo leer el archivo'));
    r.readAsDataURL(archivo);
  });
}

/** Abre un documento protegido en una pestaña nueva. */
export async function abrirDocumento(id: string) {
  // La pestaña se abre antes de descargar (si no, el navegador la bloquea como ventana emergente)
  const pestana = window.open('', '_blank');
  try {
    const url = await blobUrl(`/expediente/documentos/${id}`);
    if (pestana) pestana.location.href = url; else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) {
    pestana?.close();
    alert((e as Error).message);
  }
}

export function ubicacion(): Promise<{ lat: number; lng: number; precision: number } | null> {
  return new Promise((ok) => {
    if (!navigator.geolocation) return ok(null);
    navigator.geolocation.getCurrentPosition(
      (p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude, precision: p.coords.accuracy }),
      () => ok(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 },
    );
  });
}
