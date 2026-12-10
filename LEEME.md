# ZaplazTV · Cuentas con Telegram

## Cómo funciona
1. La app muestra un código (ej. `K7M2QX`) y el botón «Abrir Telegram».
2. El usuario envía `/start K7M2QX` a **tu bot de suscripciones** → el bot avisa al Worker y la app entra.
3. Cuando apruebas un comprobante, el usuario cancela o vence el plan, el bot envía la nueva fecha al Worker.
4. La app consulta el Worker al abrirse y cada 15 min:
   - Plan vigente → entra. Vencido → pantalla de bloqueo con «Renovar» (abre tu bot).
   - La fecha de vencimiento se guarda en el Worker, así que **bloquea a tiempo aunque el bot esté apagado**.
   - Sin internet → deja entrar 24 h desde la última verificación correcta.

## Valores para Cloudflare (Settings → Variables and Secrets)
| Nombre | Tipo | Valor |
|---|---|---|
| BOT_USERNAME | Text | ZaplazTVbot |
| LIMIT_BASIC / LIMIT_PREMIUM / LIMIT_VIP | Text | 1 / 2 / 3 (dispositivos por plan) |
| API_SECRET | Secret | (inventa una clave de 40 letras/números; la misma va en Railway) |
| AUTH | Binding → KV namespace | el KV llamado AUTH |

## 1. Subir el Worker (Cloudflare, gratis)
Con Node.js instalado, en esta carpeta:
```
npx wrangler login
npx wrangler kv namespace create AUTH     # copia el id en wrangler.toml
npx wrangler secret put API_SECRET        # inventa una clave larga (40+ letras y números)
npx wrangler deploy                       # te da https://zaplaz-auth.xxx.workers.dev
```
`BOT_USERNAME` ya está puesto: `ZaplazTVbot`.

## 2. Bot
Añade al `.env` del bot:
```
APP_API_URL=https://zaplaz-auth.xxx.workers.dev
APP_API_SECRET=la_misma_clave_de_API_SECRET
```
Reinicia el bot. Al arrancar sincroniza solo las suscripciones activas que ya tenías.

## 3. App
En `Auth.kt` cambia `AUTH_URL` por la URL del Worker y compila.

## Películas solo para VIP (protegidas desde el servidor)
La app ya no trae las direcciones de las listas de películas: las pide a este Worker (`/lists/vod/<id>`),
que solo responde a cuentas VIP activas. Para que nadie pueda saltarse eso leyendo la lista directamente:
1. Si el repositorio `arkania-Studio240/Movies_and_series` es tuyo, ponlo en **privado**.
2. Crea en GitHub un token de solo lectura de ese repositorio (Fine-grained → Contents: Read) y guárdalo:
   `npx wrangler secret put GITHUB_TOKEN`
3. `npx wrangler deploy`
Las versiones anteriores de la app (3.7 o menos) leen GitHub directamente: dejarán de ver películas al hacerlo privado,
así que publica la 3.8 antes. Ojo: las direcciones de los videos dentro de las listas siguen siendo las originales.

## Páginas legales
`/terms` y `/privacy` se sirven desde este mismo Worker (la app y el bot enlazan a ellas). Revisa el texto en `src/index.js`
(función `termsHtml` y `privacyHtml`), sobre todo la política de reembolsos, antes de publicar.
