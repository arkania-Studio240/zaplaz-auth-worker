# ZaplazTV · Cuentas con Telegram

## Cómo funciona
1. La app muestra un código (ej. `K7M2QX`) y el botón «Abrir Telegram».
2. El usuario envía `/start K7M2QX` a **tu bot de suscripciones** → el bot avisa al Worker y la app entra.
3. Cuando apruebas un comprobante, el usuario cancela o vence el plan, el bot envía la nueva fecha al Worker.
4. La app consulta el Worker al abrirse y cada 15 min:
   - Plan vigente → entra. Vencido → pantalla de bloqueo con «Renovar» (abre tu bot).
   - La fecha de vencimiento se guarda en el Worker, así que **bloquea a tiempo aunque el bot esté apagado**.
   - Sin internet → deja entrar 24 h desde la última verificación correcta.

## 1. Subir el Worker (Cloudflare, gratis)
Con Node.js instalado, en esta carpeta:
```
npx wrangler login
npx wrangler kv namespace create AUTH     # copia el id en wrangler.toml
npx wrangler secret put API_SECRET        # inventa una clave larga (40+ letras y números)
npx wrangler deploy                       # te da https://zaplaz-auth.xxx.workers.dev
```
En `wrangler.toml` pon en `BOT_USERNAME` el @ de tu bot (sin @).

## 2. Bot
Añade al `.env` del bot:
```
APP_API_URL=https://zaplaz-auth.xxx.workers.dev
APP_API_SECRET=la_misma_clave_de_API_SECRET
```
Reinicia el bot. Al arrancar sincroniza solo las suscripciones activas que ya tenías.

## 3. App
En `Auth.kt` cambia `AUTH_URL` por la URL del Worker y compila.
