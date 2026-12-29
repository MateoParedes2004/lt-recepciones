# Notas para los agentes

## Ramas y publicación

El proyecto se trabaja desde dos equipos con este circuito:

`test` (trabajo diario) → PR → `develop` (terminado) → PR → `main` (producción)

- Los cambios se hacen en `test`, nunca directo en `develop` ni en `main`.
- **Los commits, push, pull requests y merges los hace Mateo.** Esta nota es para
  que estés al tanto: no los hagas por tu cuenta, solo si te lo pide.
- Antes de editar, fijate en qué rama estás y si faltan cambios del otro equipo
  (`git fetch` y `git status`). Si algo no coincide, avisale.
- Los datos no viajan por git: cada equipo puede tener su propia base local.

Guía completa: [docs/flujo-de-trabajo.md](docs/flujo-de-trabajo.md).
