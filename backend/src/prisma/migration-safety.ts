/**
 * Reglas de seguridad para aplicar migraciones de la base (las usa
 * prisma/deploy-migrations.ts, que corre en el build de Render).
 *
 * Antes se usaba `prisma db push --accept-data-loss`: si un cambio en
 * schema.prisma implicaba borrar algo (por ejemplo, renombrar un campo, que
 * Prisma traduce como "borrar la columna vieja y crear una nueva"), se borraba
 * en producción sin preguntar. Ahora cada cambio es un archivo SQL revisable
 * en prisma/migrations/, y uno que pueda perder datos NO se aplica salvo que
 * lo autorice a propósito una línea como esta dentro del archivo:
 *
 *   -- permitir-perdida-de-datos: la columna "foo" quedó sin uso desde marzo
 */

export const ALLOW_DATA_LOSS_MARKER = 'permitir-perdida-de-datos:';

const DATA_LOSS_PATTERNS: { pattern: RegExp; description: string }[] = [
  { pattern: /\bDROP\s+TABLE\b/i, description: 'borra una tabla (DROP TABLE)' },
  {
    pattern: /\bDROP\s+COLUMN\b/i,
    description: 'borra una columna (DROP COLUMN)',
  },
  {
    pattern: /\bDROP\s+SCHEMA\b/i,
    description: 'borra un esquema entero (DROP SCHEMA)',
  },
  { pattern: /\bTRUNCATE\b/i, description: 'vacía una tabla (TRUNCATE)' },
  { pattern: /\bDELETE\s+FROM\b/i, description: 'borra filas (DELETE FROM)' },
  {
    pattern: /\bALTER\s+COLUMN\s+(?:"[^"]+"|\w+)\s+(?:SET\s+DATA\s+)?TYPE\b/i,
    description:
      'cambia el tipo de una columna (puede recortar o perder valores)',
  },
];

/** Quita los comentarios SQL (`-- …` y `/* … *\/`) para no confundir texto explicativo con instrucciones. */
function stripSqlComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
}

/** true si el archivo trae la autorización explícita, con un motivo escrito. */
export function allowsDataLoss(sql: string): boolean {
  return sql.split(/\r?\n/).some((line) => {
    const match = line.match(/^\s*--\s*permitir-perdida-de-datos:\s*(.*)$/i);
    return !!match && match[1].trim().length > 0;
  });
}

/**
 * Qué instrucciones de esta migración pueden perder datos. Lista vacía = es
 * segura, o está autorizada a propósito (ver ALLOW_DATA_LOSS_MARKER).
 */
export function findDataLossRisks(sql: string): string[] {
  if (allowsDataLoss(sql)) return [];
  const code = stripSqlComments(sql);
  return DATA_LOSS_PATTERNS.filter(({ pattern }) => pattern.test(code)).map(
    ({ description }) => description,
  );
}

/**
 * Migraciones que todavía no se aplicaron, en el orden en que hay que
 * aplicarlas (Prisma las ordena por nombre de carpeta).
 */
export function pendingMigrations(
  localMigrations: string[],
  appliedMigrations: string[],
): string[] {
  const applied = new Set(appliedMigrations);
  return [...localMigrations].sort().filter((name) => !applied.has(name));
}
