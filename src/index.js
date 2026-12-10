// ZaplazTV · Worker de cuentas vinculadas a Telegram
// Lo usan dos clientes:
//   - la app (pide código, espera vínculo, consulta estado)
//   - tu bot de suscripciones (vincula códigos y envía fechas de vencimiento) → protegido con API_SECRET
// No conoce el token del bot: el bot es quien habla con Telegram.

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });
const rnd = (n, abc) => [...crypto.getRandomValues(new Uint8Array(n))].map(x => abc[x % abc.length]).join("");
const CODE_ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sin 0/O/1/I, se lee bien en la TV
const TOK_ABC = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

async function getSub(env, uid) {
  const raw = await env.AUTH.get(`sub:${uid}`);
  return raw ? JSON.parse(raw) : { end: 0, plan: "" };
}
const isActive = s => s.end * 1000 > Date.now(); // vence solo aunque el bot esté apagado

async function saveSub(env, uid, end, plan) {
  await env.AUTH.put(`sub:${uid}`, JSON.stringify({ end: Number(end) || 0, plan: plan || "" }));
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};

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

        const token = rnd(40, TOK_ABC);
        await env.AUTH.put(`tok:${token}`, JSON.stringify({ uid, name, device: c.device }));
        // Límite de dispositivos: se cierra la sesión más antigua
        const list = JSON.parse((await env.AUTH.get(`user:${uid}`)) || "[]");
        list.push(token);
        while (list.length > Number(env.MAX_DEVICES || 2)) await env.AUTH.delete(`tok:${list.shift()}`);
        await env.AUTH.put(`user:${uid}`, JSON.stringify(list));

        await env.AUTH.put(`code:${code}`, JSON.stringify({ ...c, token, name }), { expirationTtl: 600 });
        return json({ ok: true, active: isActive(await getSub(env, uid)) });
      }

      if (p === "/bot/sub") {
        await saveSub(env, String(body.uid), body.end, body.plan);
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
      const tok = (req.headers.get("authorization") || "").replace("Bearer ", "");
      const raw = tok && (await env.AUTH.get(`tok:${tok}`));
      if (!raw) return json({ error: "unauthorized" }, 401);
      const t = JSON.parse(raw);
      if (t.device !== url.searchParams.get("device")) return json({ error: "unauthorized" }, 401);
      const s = await getSub(env, t.uid);
      return json({ active: isActive(s), end: s.end, plan: s.plan, name: t.name, renew: `https://t.me/${env.BOT_USERNAME}` });
    }

    // Versión más reciente de la app: SOLO para plan VIP (los demás reciben 403).
    if (p === "/app/latest") {
      const tok = (req.headers.get("authorization") || "").replace("Bearer ", "");
      const raw = tok && (await env.AUTH.get(`tok:${tok}`));
      if (!raw) return json({ error: "unauthorized" }, 401);
      const t = JSON.parse(raw);
      if (t.device !== url.searchParams.get("device")) return json({ error: "unauthorized" }, 401);
      const s = await getSub(env, t.uid);
      if (!isActive(s) || s.plan !== "vip") return json({ error: "vip_only" }, 403);
      return json({ code: Number(env.LATEST_CODE || 0), name: env.LATEST_NAME || "", url: env.LATEST_URL || "", notes: env.LATEST_NOTES || "" });
    }

    return json({ ok: true, service: "zaplaz-auth" });
  },
};
