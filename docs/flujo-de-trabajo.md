# Flujo de trabajo (ramas y publicación)

Desde fines de diciembre de 2026 no se trabaja directo sobre `main`: cada cambio
pasa por ramas y pull requests (PR).

```
test  ──PR──▶  develop  ──PR──▶  main
```

| Rama | Para qué |
|---|---|
| `test` | Donde se trabaja, en los dos equipos |
| `develop` | Cambios terminados, esperando publicarse |
| `main` | Producción: lo que ven los clientes. No se toca directo |

No hay rama `testing` porque no existe un servidor de pruebas aparte. Si algún
día se monta uno, va entre `develop` y `main`.

## Al empezar (en cualquiera de los dos equipos)

```bash
git switch test
git pull
git pull origin develop
```

## Al terminar

Aunque el cambio esté a medias, para poder seguirlo en el otro equipo:

```bash
git status                       # revisar qué se va a subir
git add .
git commit -m "Qué cambió"
git push
```

`npm run dev` y `npm run build` pueden modificar `frontend/next-env.d.ts`, y
`npm run dev` crea `frontend/AGENTS.md`. Los genera Next: no hace falta subirlos.

## Pasar un cambio terminado a `develop`

En GitHub: **Pull requests → New pull request**, base `develop`, compare `test`.
Esperar la verificación automática (tipos, pruebas, build y migraciones) y unir.

## Publicar

Otro PR, base `main`, compare `develop`. Al unirlo se despliega a producción. Si
incluye una migración, leer antes [migraciones.md](migraciones.md).

## Cómo unir los PR

Siempre con **"Create a merge commit"**. "Squash" y "Rebase" reescriben los
commits, y como `test` y `develop` se reutilizan, después aparecen conflictos.
No borrar `test` ni `develop` al terminar un PR.

## Protección de las ramas en GitHub

**Settings → Rules → Rulesets → New branch ruleset**, para `main` y `develop`:

- **Require a pull request before merging**, con 0 aprobaciones (nadie puede
  aprobar sus propios PR).
- **Require status checks to pass**: "Backend (tipos, pruebas y build)" y
  "Frontend (tipos, lint y build)".
