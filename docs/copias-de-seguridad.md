# Copias de seguridad de la base y verificación automática

Hay dos tareas automáticas en GitHub (pestaña **Actions** del repositorio):

| Tarea | Cuándo corre | Qué hace |
|---|---|---|
| **Verificación** (`.github/workflows/ci.yml`) | En cada push a `main` | Chequeo de tipos, las pruebas del backend y el build del backend y del frontend. Si algo falla, GitHub manda un mail y el commit queda con una ✗ roja. |
| **Copia de seguridad de la base** (`.github/workflows/backup-db.yml`) | Todos los días a las 04:17 (hora de Paraguay), o a mano | Copia la base de Aiven, **prueba restaurarla** en una base vacía (mismas tablas y mismas filas), la cifra y la guarda 90 días. |

## Por qué la copia va cifrada

El repositorio es **público**: cualquiera con cuenta de GitHub puede ver los
registros de las tareas y bajar lo que guardan. Por eso la copia se cifra con
AES-256 y una clave que solo tenés vos (`BACKUP_PASSPHRASE`). Sin esa clave, el
archivo es ilegible. Los registros tampoco muestran datos ni cantidades del negocio.

> **Importante:** si se pierde la clave, las copias no sirven para nada (nadie,
> ni GitHub ni Aiven, puede abrirlas). Guardala en dos lugares, por ejemplo en
> el gestor de contraseñas del celular y en un papel en casa.

---

## Configuración (una sola vez)

En GitHub: repositorio → **Settings** → **Secrets and variables** → **Actions**
→ **New repository secret**. Se cargan tres secretos:

| Nombre | Qué poner |
|---|---|
| `BACKUP_DATABASE_URL` | La **Service URI** de Aiven (la misma `DATABASE_URL` que tiene Render): `postgres://avnadmin:…@…aivencloud.com:17261/defaultdb?sslmode=require` |
| `BACKUP_DATABASE_CA_CERT` | El contenido completo de `ca.pem` (el mismo que se usó en DBeaver), desde `-----BEGIN CERTIFICATE-----` hasta `-----END CERTIFICATE-----`. Con él la conexión verifica que del otro lado está Aiven de verdad. |
| `BACKUP_PASSPHRASE` | Una clave larga y al azar (mínimo 24 caracteres). Se genera en una terminal con: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` |

GitHub guarda los secretos cifrados. No aparecen en los registros, y las copias
del repositorio (forks) no pueden usarlos.

### Primera prueba

**Actions** → **Copia de seguridad de la base** → **Run workflow**. Tarda 1 o 2
minutos. Si termina en verde, al final de la página aparece el archivo
`lt-recepciones-db-AAAA-MM-DD` en **Artifacts**.

### Render: publicar solo si la verificación pasó (recomendado)

Render → servicio del backend → **Settings** → **Build & Deploy** →
**Auto-Deploy** → **After CI Checks Pass**. Así un commit con pruebas rotas no
llega a producción. Vercel sigue publicando solo: su build es el mismo que
verifica la tarea, así que si falla, Vercel tampoco publica.

---

## Bajar y abrir una copia

1. **Actions** → **Copia de seguridad de la base** → elegir el día → abajo, en
   **Artifacts**, descargar `lt-recepciones-db-AAAA-MM-DD` (baja un `.zip`).
2. Descomprimir el `.zip`. Adentro está `lt-recepciones-db-AAAA-MM-DD.sql.gpg`.
3. Abrir **Git Bash** en esa carpeta y descifrar (pide la clave `BACKUP_PASSPHRASE`):

   ```bash
   gpg --pinentry-mode loopback -o copia.sql -d lt-recepciones-db-AAAA-MM-DD.sql.gpg
   ```

   `copia.sql` es la base completa en texto (SQL). **Tratala como confidencial**
   (tiene clientes, teléfonos y facturas) y borrala cuando termines.

## Restaurar para mirar o comparar (sin tocar producción)

Con Docker Desktop abierto, en una terminal dentro de la carpeta de `copia.sql`:

```bash
docker run -d --name lt-restore -e POSTGRES_PASSWORD=restore -p 55432:5432 postgres:18
docker cp copia.sql lt-restore:/copia.sql
docker exec lt-restore psql -U postgres -v ON_ERROR_STOP=1 -q -f /copia.sql
```

Después se mira con DBeaver: host `localhost`, puerto `55432`, base `postgres`,
usuario `postgres`, contraseña `restore`. Al terminar:

```bash
docker rm -f lt-restore
```

> Usar `postgres:18` (la versión de Aiven), no el Postgres 15 del
> `docker-compose.yml`: la copia viene de Postgres 18 y un Postgres más viejo
> puede rechazarla.

## Si se pierde la base de producción (desastre)

1. Crear un servicio Postgres nuevo (Aiven u otro) y **no** conectar Render
   todavía: al arrancar, el backend escribe filas y la base tiene que estar vacía
   para restaurar.
2. Levantar el contenedor `lt-restore` con la copia adentro (los dos primeros
   comandos de la sección anterior) y restaurar desde ahí a la base nueva
   (reemplazar `URI_NUEVA` por su URI, entre comillas):

   ```bash
   docker exec lt-restore psql "URI_NUEVA" -v ON_ERROR_STOP=1 -q -f /copia.sql
   ```

3. Recién entonces cambiar `DATABASE_URL` (y `DATABASE_CA_CERT` si cambia el
   certificado) en Render, y actualizar el secreto `BACKUP_DATABASE_URL` en GitHub.

## Si la tarea de copia falla

GitHub manda un mail. Causas típicas:

- **Un secreto mal cargado.** El registro lo dice con un mensaje claro.
- **"La tabla … está VACÍA en producción".** Se frena a propósito: si se
  guardaran copias de una base vacía, a los 90 días ya no quedaría ninguna
  buena. Revisar la base enseguida; las copias anteriores siguen disponibles.
- **Aiven caído o sin conexión.** Se reintenta solo al día siguiente; también se
  puede correr a mano.
- **Aiven pasó a una versión nueva de Postgres** (por ejemplo 19). Cambiar
  `postgres:18` por la versión nueva en `backup-db.yml` (dos lugares).
- **GitHub pausó la tarea.** En repos públicos, GitHub pausa las tareas
  programadas si el repositorio pasa 60 días sin commits. Se reactiva desde
  Actions → la tarea → **Enable workflow**.

## Si el repositorio pasa a privado

Todo sigue funcionando igual. Lo único que cambia es el espacio: el plan gratis
de GitHub da 500 MB para guardar archivos de tareas en repos privados. Hoy cada
copia pesa poco, pero si la base crece y GitHub avisa que se llenó, bajar
`retention-days: 90` a `30` en `backup-db.yml`.

## Copias de largo plazo (opcional)

GitHub guarda cada copia 90 días. Para tener historia más larga, alcanza con
bajar una copia por mes (el `.zip`, sin descifrar) y guardarla en Google Drive
o en un disco: sigue cifrada, así que no importa dónde se guarde.
