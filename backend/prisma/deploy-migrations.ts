import { Client } from 'pg';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as dotenv from 'dotenv';
import { poolConfigFor } from '../src/prisma/database-ssl';
import {
  ALLOW_DATA_LOSS_MARKER,
  findDataLossRisks,
  pendingMigrations,
} from '../src/prisma/migration-safety';

dotenv.config();

// Aplica a la base (DATABASE_URL) las migraciones de prisma/migrations que
// falten. Lo corre el build de Render en cada deploy, y se usa igual en local:
//
//   npm run db:deploy
//
// Reemplaza a `prisma db push --accept-data-loss`, que podía borrar datos sin
// preguntar. Pasos:
//   1. Si la base se creó con `db push` (tiene tablas pero ninguna migración
//      registrada), la ADOPTA: comprueba que coincide exactamente con la
//      migración inicial (prisma/baseline/0_init.prisma) y la marca como
//      aplicada, sin tocar ninguna tabla. Las migraciones posteriores se
//      aplican después, como en cualquier otra base.
//   2. Revisa las migraciones pendientes: si alguna puede perder datos
//      (borrar tablas/columnas/filas o cambiar tipos), se frena salvo que el
//      archivo lo autorice a propósito (ver src/prisma/migration-safety.ts).
//   3. Aplica las pendientes (`prisma migrate deploy`).
//   4. Comprueba que la base quedó IGUAL a schema.prisma: si alguien cambió
//      schema.prisma sin crear su migración, se frena antes de publicar un
//      backend que espera columnas que no existen.
// Si cualquier paso falla, termina con error: en Render eso corta el build y
// sigue funcionando la versión anterior.

const ROOT = join(__dirname, '..');
const MIGRATIONS_DIR = join(__dirname, 'migrations');
const SCHEMA = join(__dirname, 'schema.prisma');
// El esquema tal como era en 0_init: contra él se compara una base creada con db push.
const BASELINE_SCHEMA = join(__dirname, 'baseline', '0_init.prisma');
const BASELINE = '0_init';
const PRISMA_CLI = require.resolve('prisma/build/index.js');

class DeployError extends Error {}

/** Corre la CLI de Prisma con el mismo Node (funciona igual en Windows y en Linux). */
function prisma(args: string[], { quiet = false } = {}): number {
  const result = spawnSync(process.execPath, [PRISMA_CLI, ...args], {
    cwd: ROOT,
    stdio: quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    env: process.env,
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

/**
 * ¿La base es igual a ese esquema? Si no, muestra en qué difiere (solo la
 * estructura: nombres de tablas y columnas, nunca datos).
 */
function databaseMatches(schemaPath: string): boolean {
  const diffArgs = [
    'migrate',
    'diff',
    '--from-config-datasource',
    '--to-schema',
    schemaPath,
  ];
  const code = prisma([...diffArgs, '--exit-code'], { quiet: true });
  if (code === 0) return true;
  if (code === 2) {
    console.error(
      `Diferencias entre la base y ${schemaPath === SCHEMA ? 'schema.prisma' : 'la estructura de 0_init'}:`,
    );
    prisma(diffArgs);
    return false;
  }
  throw new DeployError(
    'No se pudo comparar la base con el esquema (prisma migrate diff falló).',
  );
}

function localMigrations(): string[] {
  if (!existsSync(MIGRATIONS_DIR)) return [];
  return readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        existsSync(join(MIGRATIONS_DIR, entry.name, 'migration.sql')),
    )
    .map((entry) => entry.name)
    .sort();
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new DeployError('Falta DATABASE_URL.');
  }
  const migrations = localMigrations();
  if (!migrations.includes(BASELINE)) {
    throw new DeployError(
      `No está la migración inicial prisma/migrations/${BASELINE}.`,
    );
  }

  const client = new Client({
    ...poolConfigFor(process.env.DATABASE_URL, process.env.DATABASE_CA_CERT),
    connectionTimeoutMillis: 15_000,
    application_name: 'lt-migraciones',
  });
  await client.connect();
  try {
    const tracked = await client.query<{ exists: boolean }>(
      `select to_regclass('public._prisma_migrations') is not null as "exists"`,
    );
    const tables = await client.query<{ count: string }>(
      `select count(*) from information_schema.tables
       where table_schema = 'public' and table_type = 'BASE TABLE'
         and table_name <> '_prisma_migrations'`,
    );
    const hasTracking = tracked.rows[0].exists;
    const tableCount = Number(tables.rows[0].count);

    // 1. Base creada con `db push`: se adopta sin tocar ninguna tabla.
    if (!hasTracking && tableCount > 0) {
      console.log(
        `La base tiene ${tableCount} tablas pero ninguna migración registrada (se creó con "db push"): se intenta adoptar.`,
      );
      if (!databaseMatches(BASELINE_SCHEMA)) {
        throw new DeployError(
          `La base NO coincide con la estructura de ${BASELINE}, así que no se adopta (no se tocó nada). Revisá las diferencias de arriba y docs/migraciones.md.`,
        );
      }
      if (prisma(['migrate', 'resolve', '--applied', BASELINE]) !== 0) {
        throw new DeployError(`No se pudo marcar ${BASELINE} como aplicada.`);
      }
      console.log(
        `✅ Base adoptada: ${BASELINE} quedó registrada como aplicada (no se modificó ninguna tabla).`,
      );
    }

    // 2. Ninguna migración pendiente puede perder datos sin autorización.
    let applied: string[] = [];
    if (hasTracking || tableCount > 0) {
      const rows = await client.query<{ migration_name: string }>(
        `select migration_name from _prisma_migrations
         where finished_at is not null and rolled_back_at is null`,
      );
      applied = rows.rows.map((row) => row.migration_name);
    }
    const pending = pendingMigrations(migrations, applied);
    const risky = pending
      .map((name) => ({
        name,
        risks: findDataLossRisks(
          readFileSync(join(MIGRATIONS_DIR, name, 'migration.sql'), 'utf8'),
        ),
      }))
      .filter(({ risks }) => risks.length > 0);
    if (risky.length > 0) {
      for (const { name, risks } of risky) {
        console.error(`❌ ${name}: ${risks.join('; ')}.`);
      }
      throw new DeployError(
        'Hay migraciones que pueden PERDER DATOS y no se aplicó ninguna. Si es a propósito, agregá en ese migration.sql una línea ' +
          `"-- ${ALLOW_DATA_LOSS_MARKER} <motivo>" (y antes asegurate de tener una copia de seguridad reciente).`,
      );
    }

    // 3. Aplicar las pendientes.
    if (pending.length === 0) {
      console.log('No hay migraciones pendientes.');
    } else {
      console.log(`Migraciones a aplicar: ${pending.join(', ')}`);
      if (prisma(['migrate', 'deploy']) !== 0) {
        throw new DeployError('prisma migrate deploy falló.');
      }
    }

    // 4. La base tiene que quedar exactamente como dice schema.prisma.
    if (!databaseMatches(SCHEMA)) {
      throw new DeployError(
        'schema.prisma tiene cambios que no están en ninguna migración. Creala con "npx prisma migrate dev --name <descripcion>" (ver docs/migraciones.md).',
      );
    }
    console.log('✅ La base está al día con schema.prisma.');
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`❌ Migraciones: ${message}`);
  process.exit(1);
});
