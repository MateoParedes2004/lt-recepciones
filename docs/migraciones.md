# Migraciones de la base (cambios de estructura)

Desde diciembre de 2026, la estructura de la base (tablas y columnas) se cambia
con **migraciones**: cada cambio es una carpeta en `backend/prisma/migrations/`
con un archivo `migration.sql` que dice exactamente qué se va a hacer.

**Antes** se usaba `prisma db push --accept-data-loss` en el build de Render. Si
un cambio en `schema.prisma` implicaba borrar algo (por ejemplo, renombrar un
campo, que Prisma traduce como "borrar la columna vieja y crear una nueva"), se
borraba en producción sin preguntar.

**Ahora:**

- Cada cambio queda escrito en SQL, se ve en el commit y se puede revisar.
- `npm run db:deploy` (lo corre Render en cada deploy) **frena** cualquier
  migración que pueda perder datos (borrar tablas, columnas o filas, o cambiar
  el tipo de una columna), salvo que se autorice a propósito.
- También frena si `schema.prisma` cambió pero nadie creó su migración.
- La verificación automática de GitHub prueba todas las migraciones desde cero
  en cada push.
- Si algo falla en Render, el build se corta y sigue funcionando la versión
  anterior. (Si la migración ya se aplicó y lo que falla es el build que viene
  después, la base queda con el cambio nuevo y el backend anterior sigue
  andando: por eso los cambios tienen que ser compatibles, ver abajo.)

---

## Configuración (una sola vez)

### Render

Render → servicio del backend → **Settings** → **Build & Deploy** →
**Build Command**. Reemplazar el comando actual
(`… npx prisma db push --accept-data-loss …`) por:

```
npm install && npx prisma generate && npm run db:deploy && npm run build
```

En el primer deploy con este comando, el registro de Render tiene que decir:

```
La base tiene 19 tablas pero ninguna migración registrada (se creó con "db push"): se adopta.
✅ Base adoptada: 0_init quedó registrada como aplicada (no se modificó ninguna tabla).
No hay migraciones pendientes.
✅ La base está al día con schema.prisma.
```

"Adoptar" solo anota en la tabla `_prisma_migrations` que la estructura actual
corresponde a la migración inicial. No modifica ninguna tabla ni ningún dato.
Antes de hacerlo, comprueba que la base coincide **exactamente** con
`schema.prisma`; si no coincide, no toca nada y muestra las diferencias.

### Tu base local (Docker)

Con Docker Desktop abierto:

```
cd backend
npm run db:deploy
```

Tiene que decir lo mismo que en Render ("Base adoptada…"). Si dice que la base
**no coincide**, tu base de prueba quedó desactualizada. Como es solo de prueba,
se iguala con `npx prisma db push` (únicamente en la local, nunca en producción)
y se vuelve a correr `npm run db:deploy`.

> Desde ahora, **no usar más `npx prisma db push`**. Después de bajar cambios
> que traen migraciones nuevas, alcanza con `npm run db:deploy`.

---

## Cómo se hace un cambio de estructura

1. Cambiar `backend/prisma/schema.prisma`.
2. Con Docker abierto, crear la migración:

   ```
   cd backend
   npx prisma migrate dev --name descripcion_corta
   ```

   Crea `prisma/migrations/AAAAMMDDHHMMSS_descripcion_corta/migration.sql` y la
   aplica en la base local.

   Si en vez de eso pregunta si querés **resetear** la base ("All data will be
   lost"), respondé **que no** (`N`): significa que tu base local no coincide
   con las migraciones. Corré primero `npm run db:deploy` y leé lo que dice.
3. **Leer el `migration.sql`.** Lo normal es que solo agregue cosas
   (`ADD COLUMN`, `CREATE TABLE`, `CREATE INDEX`).

   Render aplica la migración **antes** de reemplazar el backend: durante uno o
   dos minutos la base nueva convive con el backend anterior. Por eso una
   columna nueva tiene que ser opcional (`String?`) o tener valor por defecto
   (`@default(...)`); si fuera obligatoria y sin valor, el backend anterior no
   podría guardar pedidos en ese rato.
4. Subir en el mismo commit el `schema.prisma` y la carpeta nueva. GitHub prueba
   la migración y, si pasa, Render la aplica en el próximo deploy.

### Renombrar un campo sin perder datos

Prisma traduce un renombre como "borrar la columna y crear otra", y eso
perdería los datos. `db:deploy` lo frena. Lo correcto es editar el
`migration.sql` generado y reemplazar el par `DROP COLUMN` / `ADD COLUMN` por:

```sql
ALTER TABLE "Rental" RENAME COLUMN "nombreViejo" TO "nombreNuevo";
```

Mientras Render termina el deploy (uno o dos minutos), el backend anterior
todavía busca el nombre viejo y lo que use esa columna puede fallar. Conviene
hacerlo en un horario sin pedidos.

### Cuando sí hay que borrar algo

Si es a propósito (por ejemplo, una columna que ya no se usa):

1. Confirmar que hay una copia de seguridad reciente (Actions → Copia de
   seguridad de la base, ver `docs/copias-de-seguridad.md`).
2. Agregar al principio del `migration.sql` una línea con el motivo:

   ```sql
   -- permitir-perdida-de-datos: la columna "foo" quedó sin uso desde marzo
   ```

Sin esa línea, o sin motivo escrito, la migración no se aplica.

Borrar una columna que el código todavía usa rompe al backend anterior durante
el deploy: primero se sube el código que deja de usarla y, en un deploy
posterior, la migración que la borra.

---

## Si una migración falla a mitad de camino

El build de Render se corta y sigue funcionando la versión anterior. Prisma
anota la migración como fallida y **no aplica ninguna otra** hasta resolverla:

1. Ver el error en el registro del build de Render.
2. Ver el estado: `npx prisma migrate status` (con `DATABASE_URL` apuntando a
   esa base).
3. Corregir el problema y marcar la migración como revertida para que se
   vuelva a intentar:
   `npx prisma migrate resolve --rolled-back NOMBRE_DE_LA_MIGRACION`
4. Si se perdió algo, restaurar la última copia (ver
   `docs/copias-de-seguridad.md`).

## Archivos

| Archivo | Qué es |
|---|---|
| `backend/prisma/migrations/` | Una carpeta por cambio. `0_init` es la estructura completa al momento de pasar a migraciones. |
| `backend/prisma/deploy-migrations.ts` | Lo que corre `npm run db:deploy`: adoptar, revisar, aplicar y comprobar. |
| `backend/src/prisma/migration-safety.ts` | Las reglas de qué cuenta como "puede perder datos" (con sus pruebas en `migration-safety.spec.ts`). |
