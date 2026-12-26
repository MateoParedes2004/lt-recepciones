# Aviso de errores (Sentry)

Cuando algo falla en el sistema (el backend tira un error inesperado, la base
no responde, una página del sitio o del panel se rompe en el celular de un
cliente), Sentry lo registra y manda un correo. Así uno se entera antes de
que el cliente avise por WhatsApp, y con el detalle de dónde falló.

Es **opcional**: sin configurarlo todo funciona igual que antes (los errores
del backend quedan solo en el registro de Render).

## Qué se envía y qué no

| Se envía | No se envía nunca |
|---|---|
| El error y en qué parte del código ocurrió | Nombres, teléfonos, direcciones ni nada de lo que se escribe en formularios |
| Backend: método y ruta (ej. `POST /rentals`), sin la parte `?…` | Cookies, encabezados, contraseñas, tokens y la clave de los links secretos (calendario, presupuesto) |
| Navegador: la página y las líneas del error (todo sin `?…`), si fue en el **panel** o en el **sitio**, y el navegador | La dirección IP o datos del usuario |
| Entorno (`production`, `preview`, `development`) y versión (commit) | Datos de la base |

Además:

- **Backend:** avisa los errores no controlados (500) y los 5xx a propósito
  (ej. "la base no responde", "no se pudo comunicar con la DNIT"). Los 4xx
  (datos mal cargados, algo que no existe) no son fallas y no se avisan.
  También avisa si el backend no puede arrancar o si se cae por un error sin
  capturar; en ese caso se cierra y Render lo reinicia, igual que sin Sentry.
- **Navegador:** solo errores de los scripts propios del sitio. Los de
  extensiones del navegador, del navegador interno de Instagram/Facebook, los
  "Failed to fetch" por mala señal y los robots (Google, etc.) se ignoran.
  La librería de Sentry se descarga recién cuando ocurre un error, así que el
  sitio no pesa más mientras todo anda bien.
- **Tope:** máximo 20 avisos por minuto desde el backend y 10 por minuto por
  pestaña del navegador. Un error que se repite en bucle no agota el plan.

## Cómo activarlo (una sola vez, ~10 minutos)

1. Crear una cuenta gratis en <https://sentry.io> (plan **Developer**: gratis,
   1 usuario, alcanza de sobra para este volumen).
2. Crear **dos proyectos** (Projects → Create Project):
   - Plataforma **Node.js** (o NestJS), nombre `lt-backend`.
   - Plataforma **Browser JavaScript**, nombre `lt-web`.

   Al crearlos, dejar la alerta "Alert me on every new issue": es la que manda
   el correo.
3. De cada proyecto copiar el **DSN** (Settings → Projects → el proyecto →
   Client Keys (DSN)). Tiene esta forma:
   `https://<letras-y-números>@o<números>.ingest.<región>.sentry.io/<números>`
4. **Render** (servicio del backend) → Environment → agregar
   `SENTRY_DSN` = el DSN de `lt-backend`. Render redespliega solo.
5. **Vercel** (proyecto del frontend) → Settings → Environment Variables →
   agregar `NEXT_PUBLIC_SENTRY_DSN` = el DSN de `lt-web`, para Production (y
   Preview si se quiere). Después: Deployments → el último → **Redeploy**
   (Next guarda el valor al compilar; sin redeploy no lo toma).

El DSN no es una contraseña: Sentry lo diseñó para ir dentro de la página
que descarga cualquier visitante. Solo sirve para **enviar** errores, no para
leerlos.

## Cómo saber que quedó andando

- **Backend:** en el registro de Render, al arrancar, debe decir
  `Aviso de errores a Sentry activado.` Si dice `SENTRY_DSN no es válida…`,
  el DSN se copió mal (falta un pedazo o tiene espacios): copiarlo de nuevo.
  Si dice `SENTRY_DSN no configurada…`, falta la variable.
- **Navegador:** si el DSN de Vercel está mal, la consola del navegador muestra
  `NEXT_PUBLIC_SENTRY_DSN no es válida…` la primera vez que ocurre un error.

## Archivos

| Archivo | Qué hace |
|---|---|
| `backend/src/monitoring/error-reporting.ts` | Arranca Sentry en el backend, filtra datos personales y aplica el tope |
| `backend/src/common/filters/all-exceptions.filter.ts` | Avisa los errores 5xx de cada pedido |
| `backend/src/main.ts` | Arranca Sentry primero y avisa si el backend no puede iniciar |
| `frontend/src/lib/error-reporting.ts` | Lo mismo para el navegador (carga Sentry solo cuando hace falta) |
| `frontend/src/components/ErrorReporter.tsx` | Escucha los errores que se escapan de React |
| `frontend/src/app/error.tsx` | Avisa cuando se muestra la página "Algo salió mal" |

## Límite conocido

Los errores del navegador muestran el código ya compilado (nombres cortos,
una sola línea). El mensaje, la página y el navegador suelen alcanzar para
encontrar el problema. Ver el código original exigiría subir los "source
maps" a Sentry en cada deploy con una clave secreta en Vercel; se dejó fuera a
propósito para no sumar otra clave ni otro paso que pueda romper el deploy.
