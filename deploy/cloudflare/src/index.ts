// Worker de Rost-AI en rost.mytics-ai.com: sirve la web (apps/web/dist) y reenvía /api/* a la API.
// La API corre en el equipo propio (deploy/local) y se alcanza por el túnel "rost-local" con el servicio VPC API;
// sin ese enlace se usa API_ORIGEN (una URL pública).
// Web y API quedan en el mismo dominio: la cookie de sesión y la protección CSRF funcionan igual que en local.
interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
  API?: { fetch(input: string | URL, init?: RequestInit): Promise<Response> };  // servicio VPC (túnel)
  API_ORIGEN: string;
  PROXY_SECRETO: string;   // wrangler secret put PROXY_SECRETO (el mismo que en deploy/local/.env)
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);

    const h = new Headers(req.headers);
    // Lo que el cliente envíe en estos encabezados se descarta: los pone solo el Worker
    for (const k of ['x-rostai-proxy', 'x-rostai-ip', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-real-ip']) h.delete(k);
    h.set('x-rostai-proxy', env.PROXY_SECRETO);
    h.set('x-rostai-ip', req.headers.get('cf-connecting-ip') ?? '');
    h.set('x-forwarded-host', url.host);
    h.set('x-forwarded-proto', 'https');
    const init: RequestInit = { method: req.method, headers: h, body: ['GET', 'HEAD'].includes(req.method) ? undefined : req.body, redirect: 'manual' };
    try {
      if (env.API) return await env.API.fetch(`http://api:8080${url.pathname}${url.search}`, init);
      return await fetch(new URL(url.pathname + url.search, env.API_ORIGEN), init);
    } catch {
      return Response.json({ error: 'El servidor no está disponible en este momento. Intenta de nuevo en unos segundos.' }, { status: 502 });
    }
  },
};
