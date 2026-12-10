// ZaplazTV · Worker de cuentas vinculadas a Telegram
// Lo usan dos clientes:
//   - la app (pide código, espera vínculo, consulta estado, descarga listas de películas)
//   - tu bot de suscripciones (vincula códigos y envía fechas de vencimiento) → protegido con API_SECRET
// No conoce el token del bot: el bot es quien habla con Telegram.
//
// Planes:  basic = solo TV · premium = TV + grabar · vip = TV + grabar + películas + versiones nuevas
// Dispositivos por plan (variables LIMIT_BASIC / LIMIT_PREMIUM / LIMIT_VIP, por defecto 1 / 2 / 3).

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });
const rnd = (n, abc) => [...crypto.getRandomValues(new Uint8Array(n))].map(x => abc[x % abc.length]).join("");
const CODE_ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sin 0/O/1/I, se lee bien en la TV
const TOK_ABC = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const DEFAULT_LIMITS = { basic: 1, premium: 2, vip: 3 };
const PLAN_NAMES = { basic: "Basic", premium: "Premium", vip: "VIP" };

// Listas de películas: SOLO salen de aquí a cuentas VIP activas. Si tu repositorio es privado,
// define el secreto GITHUB_TOKEN (npx wrangler secret put GITHUB_TOKEN) y el Worker lo usará para leerlas.
const VOD_LISTS = {
  mis_pelis: "https://raw.githubusercontent.com/arkania-Studio240/Movies_and_series/refs/heads/main/1nf%40nt1l32.m3u",
  mis_pelis1: "https://raw.githubusercontent.com/arkania-Studio240/Movies_and_series/refs/heads/main/53riesD0cu3ntal3s.m3u",
  mis_pelis2: "https://raw.githubusercontent.com/arkania-Studio240/Movies_and_series/refs/heads/main/C0Lnavidad.m3u",
  mis_pelis3: "https://raw.githubusercontent.com/arkania-Studio240/Movies_and_series/refs/heads/main/sup3rh3r0es.m3u",
  mis_pelis4: "https://raw.githubusercontent.com/arkania-Studio240/Movies_and_series/refs/heads/main/k%26d_comedia.m3u",
  mis_pelis5: "https://raw.githubusercontent.com/arkania-Studio240/Movies_and_series/refs/heads/main/k%26d_accion.m3u",
  mis_pelis6: "https://raw.githubusercontent.com/arkania-Studio240/Movies_and_series/refs/heads/main/k%26d_terror.m3u",
  mis_pelis7: "https://raw.githubusercontent.com/arkania-Studio240/Movies_and_series/refs/heads/main/f1cc10n.m3u",
  mis_pelis8: "https://raw.githubusercontent.com/arkania-Studio240/Movies_and_series/refs/heads/main/pc.m3u",
};

const limitFor = (env, plan) => {
  const p = DEFAULT_LIMITS[plan] ? plan : "basic";
  return Number(env[`LIMIT_${p.toUpperCase()}`] || DEFAULT_LIMITS[p]);
};

async function getSub(env, uid) {
  const raw = await env.AUTH.get(`sub:${uid}`);
  return raw ? JSON.parse(raw) : { end: 0, plan: "" };
}
const isActive = s => s.end * 1000 > Date.now(); // vence solo aunque el bot esté apagado

async function saveSub(env, uid, end, plan) {
  await env.AUTH.put(`sub:${uid}`, JSON.stringify({ end: Number(end) || 0, plan: plan || "" }));
}

// ---------- Dispositivos ----------
async function deviceList(env, uid) {
  return JSON.parse((await env.AUTH.get(`user:${uid}`)) || "[]");
}

// Cierra las sesiones más antiguas que sobren según el plan.
async function trimDevices(env, uid, plan) {
  const list = await deviceList(env, uid);
  const max = limitFor(env, plan);
  let changed = false;
  while (list.length > max) { await env.AUTH.delete(`tok:${list.shift()}`); changed = true; }
  if (changed) await env.AUTH.put(`user:${uid}`, JSON.stringify(list));
}

// Crea una sesión para un dispositivo. strict=true: si ya está lleno, devuelve null en vez de cerrar la más antigua.
async function addDevice(env, uid, name, device, plan, strict) {
  const alive = [];
  for (const tk of await deviceList(env, uid)) {
    const raw = await env.AUTH.get(`tok:${tk}`);
    if (!raw) continue;                                                   // sesión ya caducada
    if (JSON.parse(raw).device === device) { await env.AUTH.delete(`tok:${tk}`); continue; }   // mismo aparato: no ocupa otro lugar
    alive.push(tk);
  }
  const max = limitFor(env, plan);
  if (strict && alive.length >= max) { await env.AUTH.put(`user:${uid}`, JSON.stringify(alive)); return null; }
  const token = rnd(40, TOK_ABC);
  await env.AUTH.put(`tok:${token}`, JSON.stringify({ uid, name, device }));
  alive.push(token);
  while (alive.length > max) await env.AUTH.delete(`tok:${alive.shift()}`);
  await env.AUTH.put(`user:${uid}`, JSON.stringify(alive));
  return token;
}

// Identifica a la app por su token + device. Devuelve { t, s } o una Response de error.
async function appAuth(req, env, url) {
  const tok = (req.headers.get("authorization") || "").replace("Bearer ", "");
  const raw = tok && (await env.AUTH.get(`tok:${tok}`));
  if (!raw) return json({ error: "unauthorized" }, 401);
  const t = JSON.parse(raw);
  if (t.device !== url.searchParams.get("device")) return json({ error: "unauthorized" }, 401);
  return { t, s: await getSub(env, t.uid) };
}

// ---------- Páginas legales ----------
const page = (title, body) => new Response(`<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · ZaplazTV</title>
<style>body{font:16px/1.6 system-ui,sans-serif;max-width:760px;margin:0 auto;padding:24px 18px 60px;background:#0f0f11;color:#e8e8ea}
h1{font-size:26px}h2{font-size:18px;margin-top:28px;color:#fff}a{color:#c084fc}small,.mut{color:#9a9aa3}
li{margin:4px 0}</style></head><body>${body}</body></html>`, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=3600" } });

const SINCE = "10 de diciembre de 2026";

const termsHtml = env => `<h1>Términos de uso de ZaplazTV</h1><p class="mut">Última actualización: ${SINCE}</p>
<h2>1. Qué es ZaplazTV</h2>
<p>ZaplazTV es una aplicación para reproducir televisión en vivo y otros contenidos a partir de listas y señales que están disponibles en internet. La suscripción desbloquea funciones de la app según el plan elegido. Al iniciar sesión o usar la app aceptas estos términos.</p>
<h2>2. Contenido</h2>
<p>ZaplazTV <b>no produce ni almacena</b> los canales, películas o series que se reproducen: la app solo se conecta a listas y señales de terceros. No controlamos esas fuentes, por lo que no garantizamos que estén siempre disponibles, que sean exactas o que se mantengan en el tiempo. Tu suscripción es por las funciones de la app, no por el derecho a ver contenido de terceros.</p>
<p>Eres responsable de comprobar que acceder a un contenido es legal en tu país. Si eres titular de derechos y crees que algún enlace o lista vulnera tus derechos, escríbenos por Telegram (@${env.BOT_USERNAME}) indicando el contenido y lo revisaremos para retirarlo.</p>
<h2>3. Cuenta y planes</h2>
<ul><li><b>Basic:</b> TV en vivo. ${limitFor(env, "basic")} dispositivo.</li>
<li><b>Premium:</b> TV en vivo y grabación. ${limitFor(env, "premium")} dispositivos.</li>
<li><b>VIP:</b> TV en vivo, grabación, películas y series, y aviso de versiones nuevas de la app. ${limitFor(env, "vip")} dispositivos.</li></ul>
<p>Tu cuenta es tu cuenta de Telegram. El plan dura el tiempo pagado y no se renueva solo: al vencer debes renovarlo en el bot. El pago se hace por transferencia y se activa cuando un administrador aprueba el comprobante. El precio promocional del primer mes se aplica una sola vez por usuario. Las solicitudes de reembolso se evalúan caso por caso escribiendo a soporte.</p>
<h2>4. Uso permitido</h2>
<ul><li>Usa tu cuenta solo en el número de dispositivos de tu plan. No la vendas, alquiles ni la compartas fuera de ese límite.</li>
<li>No intentes saltarte los planes, las verificaciones ni modificar la app o el servicio.</li>
<li>Las grabaciones son para tu uso personal y privado. No las redistribuyas ni las publiques.</li>
<li>No uses la app para infringir derechos de autor ni otras leyes.</li></ul>
<h2>5. Suspensión</h2>
<p>Podemos suspender o cerrar una cuenta que incumpla estos términos o abuse del servicio.</p>
<h2>6. Sin garantías y responsabilidad</h2>
<p>El servicio se ofrece «tal cual». Pueden producirse cortes, cambios o caídas de canales y listas. En la medida permitida por la ley, no respondemos por daños derivados del uso de la app o de la falta de disponibilidad de contenidos de terceros.</p>
<h2>7. Cambios</h2>
<p>Podemos actualizar estos términos; la fecha de arriba indica la última versión. Seguir usando la app después de un cambio implica aceptarlo.</p>
<h2>8. Contacto</h2>
<p>Telegram: <a href="https://t.me/${env.BOT_USERNAME}">@${env.BOT_USERNAME}</a> · <a href="/privacy">Política de privacidad</a></p>`;

const privacyHtml = env => `<h1>Política de privacidad de ZaplazTV</h1><p class="mut">Última actualización: ${SINCE}</p>
<h2>1. Qué datos tratamos</h2>
<ul><li><b>Cuenta:</b> tu ID de Telegram, tu nombre en Telegram y, en el bot, tu nombre de usuario. Se usan para identificar tu suscripción.</li>
<li><b>Suscripción:</b> plan, fechas de inicio y vencimiento, y los pagos aprobados (plan, duración y monto).</li>
<li><b>Comprobantes de pago:</b> la foto o el PDF que envías al bot. Lo guarda Telegram y lo revisa un administrador; el bot conserva una referencia a ese archivo.</li>
<li><b>Dispositivos:</b> un identificador aleatorio de cada dispositivo que vinculas y una clave de sesión, para aplicar el límite de dispositivos de tu plan.</li></ul>
<h2>2. Qué se queda solo en tu dispositivo</h2>
<p>Favoritos, historial, minutos por los que vas en una película, perfiles, listas personalizadas, ajustes y grabaciones se guardan <b>únicamente en tu dispositivo</b> y no se envían a nuestros servidores.</p>
<h2>3. Lo que no hacemos</h2>
<p>No mostramos publicidad, no usamos analíticas ni rastreadores propios y no vendemos tus datos.</p>
<h2>4. Servicios de terceros</h2>
<p>Para funcionar, tu dispositivo se conecta directamente a servicios de terceros, que pueden ver tu dirección IP y los datos de la petición: los servidores de listas y canales, la guía de programación (EPG), ESPN y TheSportsDB (deportes), OMDb e iTunes (sinopsis y carátulas: se envía el título consultado) e Internet Archive. Nuestro servicio de cuentas funciona sobre Cloudflare y las suscripciones y pagos se gestionan con un bot de Telegram. Cada uno tiene su propia política de privacidad.</p>
<h2>5. Conservación</h2>
<p>Guardamos los datos mientras tu cuenta exista. Los códigos de vinculación caducan a los 10 minutos y las sesiones se eliminan al cerrar sesión o al superar el límite de dispositivos. Puedes pedir que borremos tus datos escribiendo al contacto de abajo.</p>
<h2>6. Tus derechos</h2>
<p>Puedes pedir acceso, corrección o eliminación de tus datos. Toma en cuenta que si eliminamos tu cuenta perderás tu suscripción activa.</p>
<h2>7. Seguridad</h2>
<p>Las comunicaciones de la app con el servicio usan HTTPS y el acceso del bot al servicio está protegido con una clave. Ningún sistema es 100 % seguro.</p>
<h2>8. Menores</h2>
<p>La app no está dirigida a menores de edad sin la supervisión de un adulto.</p>
<h2>9. Cambios y contacto</h2>
<p>Si cambiamos esta política, actualizaremos la fecha de arriba. Contacto: <a href="https://t.me/${env.BOT_USERNAME}">@${env.BOT_USERNAME}</a> · <a href="/terms">Términos de uso</a></p>`;

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};

    // ---------- Páginas legales (públicas) ----------
    if (p === "/terms") return page("Términos de uso", termsHtml(env));
    if (p === "/privacy") return page("Política de privacidad", privacyHtml(env));

    // ---------- Llamadas del BOT ----------
    if (p.startsWith("/bot/")) {
      if (!env.API_SECRET || req.headers.get("x-api-secret") !== env.API_SECRET) return json({ ok: false }, 403);

      if (p === "/bot/link") {
        const code = String(body.code || "").toUpperCase();
        const raw = await env.AUTH.get(`code:${code}`);
        if (!raw) return json({ ok: false, reason: "expired" });
        const c = JSON.parse(raw);
        if (c.token) return json({ ok: false, reason: "expired" }); // ya usado
        const uid = String(body.uid), name = String(body.name || "usuario");
        await saveSub(env, uid, body.end, body.plan);

        // Al vincular desde Telegram se cierra la sesión más antigua si el plan ya está lleno
        const token = await addDevice(env, uid, name, c.device, body.plan, false);
        await env.AUTH.put(`code:${code}`, JSON.stringify({ ...c, token, name }), { expirationTtl: 600 });
        return json({ ok: true, active: isActive(await getSub(env, uid)) });
      }

      if (p === "/bot/sub") {
        const uid = String(body.uid);
        await saveSub(env, uid, body.end, body.plan);
        if (body.plan) await trimDevices(env, uid, body.plan);   // si bajó de plan, sobran dispositivos
        return json({ ok: true });
      }

      if (p === "/bot/sync") {
        for (const it of (body.items || []).slice(0, 50)) await saveSub(env, String(it.uid), it.end, it.plan);
        return json({ ok: true });
      }
      return json({ ok: false }, 404);
    }

    // ---------- Llamadas de la APP ----------
    if (p === "/link/new" && req.method === "POST") {
      const device = String(body.device || "");
      if (!device) return json({ error: "device" }, 400);
      const code = rnd(6, CODE_ABC);
      await env.AUTH.put(`code:${code}`, JSON.stringify({ device }), { expirationTtl: 600 });
      return json({ code, bot: env.BOT_USERNAME });
    }

    if (p === "/link/poll") {
      const code = (url.searchParams.get("code") || "").toUpperCase();
      const raw = await env.AUTH.get(`code:${code}`);
      if (!raw) return json({ error: "expired" }, 404);
      const c = JSON.parse(raw);
      if (!c.token) return json({ pending: true });
      await env.AUTH.delete(`code:${code}`); // se entrega una sola vez
      return json({ token: c.token, name: c.name });
    }

    if (p === "/status") {
      const a = await appAuth(req, env, url); if (a instanceof Response) return a;
      const { t, s } = a;
      const used = (await deviceList(env, t.uid)).length;
      return json({ active: isActive(s), end: s.end, plan: s.plan, name: t.name, renew: `https://t.me/${env.BOT_USERNAME}`,
        devices: { used, max: limitFor(env, s.plan) } });
    }

    // Compartir cuenta: un código de un solo uso para vincular otro dispositivo (cuenta para el límite del plan)
    if (p === "/share/new" && req.method === "POST") {
      const a = await appAuth(req, env, new URL(`${url.origin}/?device=${encodeURIComponent(body.device || "")}`)); if (a instanceof Response) return a;
      const { t, s } = a;
      if (!isActive(s)) return json({ error: "Tu suscripción venció" }, 403);
      const max = limitFor(env, s.plan), used = (await deviceList(env, t.uid)).length;
      if (used >= max) return json({ error: `Tu plan ${PLAN_NAMES[s.plan] || "Basic"} permite ${max} dispositivo${max === 1 ? "" : "s"} y ya los usas` }, 409);
      const code = rnd(6, CODE_ABC);
      await env.AUTH.put(`share:${code}`, JSON.stringify({ uid: t.uid, name: t.name }), { expirationTtl: 600 });
      return json({ code });
    }

    if (p === "/share/redeem" && req.method === "POST") {
      const code = String(body.code || "").toUpperCase(), device = String(body.device || "");
      if (!device) return json({ error: "device" }, 400);
      const raw = await env.AUTH.get(`share:${code}`);
      if (!raw) return json({ error: "expired" }, 404);
      await env.AUTH.delete(`share:${code}`);                 // un solo uso
      const c = JSON.parse(raw), s = await getSub(env, c.uid);
      if (!isActive(s)) return json({ error: "La cuenta no tiene suscripción activa" }, 403);
      const token = await addDevice(env, c.uid, c.name, device, s.plan, true);
      if (!token) return json({ error: "La cuenta ya usa todos los dispositivos de su plan" }, 409);
      return json({ token, name: c.name });
    }

    // Versión más reciente de la app: SOLO para plan VIP (los demás reciben 403).
    if (p === "/app/latest") {
      const a = await appAuth(req, env, url); if (a instanceof Response) return a;
      if (!isActive(a.s) || a.s.plan !== "vip") return json({ error: "vip_only" }, 403);
      return json({ code: Number(env.LATEST_CODE || 0), name: env.LATEST_NAME || "", url: env.LATEST_URL || "", notes: env.LATEST_NOTES || "" });
    }

    // Listas de películas: SOLO plan VIP activo. La app ya no conoce las direcciones originales.
    if (p.startsWith("/lists/vod/")) {
      const a = await appAuth(req, env, url); if (a instanceof Response) return a;
      if (!isActive(a.s) || a.s.plan !== "vip") return json({ error: "vip_only" }, 403);
      const id = p.slice("/lists/vod/".length), upstream = VOD_LISTS[id];
      if (!upstream) return json({ error: "not_found" }, 404);
      const cache = caches.default, key = new Request(`https://cache.zaplaz.invalid/vod/${id}`);
      let text = await (await cache.match(key))?.text();
      if (text === undefined) {
        const h = { "user-agent": "ZaplazTV-Worker/1.0" };
        if (env.GITHUB_TOKEN) h.authorization = `token ${env.GITHUB_TOKEN}`;
        const r = await fetch(upstream, { headers: h });
        if (!r.ok) return json({ error: "upstream", status: r.status }, 502);
        text = await r.text();
        ctx.waitUntil(cache.put(key, new Response(text, { headers: { "cache-control": "public, max-age=600" } })));
      }
      return new Response(text, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "private, no-store" } });
    }

    return json({ ok: true, service: "zaplaz-auth" });
  },
};
