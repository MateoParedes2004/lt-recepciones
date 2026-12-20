import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// prisma/baseline/0_init.prisma es la copia congelada del esquema con el que se
// creó la migración 0_init: deploy-migrations.ts la usa para adoptar bases
// creadas con `db push`. Si alguien la edita (o edita 0_init), una base vieja
// se adoptaría como si tuviera una estructura que no tiene. Esta prueba
// comprueba que las dos siguen describiendo exactamente lo mismo.
const BACKEND = join(__dirname, '..', '..');
const normalize = (sql: string) => sql.replace(/\r/g, '').trim();

describe('prisma/baseline/0_init.prisma', () => {
  it('genera exactamente el SQL de la migración 0_init', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lt-baseline-'));
    const out = join(dir, 'baseline.sql');
    try {
      const result = spawnSync(
        process.execPath,
        [
          require.resolve('prisma/build/index.js'),
          'migrate',
          'diff',
          '--from-empty',
          '--to-schema',
          join(BACKEND, 'prisma', 'baseline', '0_init.prisma'),
          '--script',
          '-o',
          out,
        ],
        {
          cwd: BACKEND,
          encoding: 'utf8',
          // prisma.config.ts lee DATABASE_URL aunque este diff no se conecta a nada.
          env: {
            ...process.env,
            DATABASE_URL:
              process.env.DATABASE_URL ?? 'postgresql://x:x@localhost:5432/x',
          },
        },
      );
      expect(result.status).toBe(0);
      expect(normalize(readFileSync(out, 'utf8'))).toBe(
        normalize(
          readFileSync(
            join(BACKEND, 'prisma', 'migrations', '0_init', 'migration.sql'),
            'utf8',
          ),
        ),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
