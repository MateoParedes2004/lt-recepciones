import { defineConfig, env } from '@prisma/config';
import * as dotenv from 'dotenv';

dotenv.config();

export default defineConfig({
    datasource: {
        url: env('DATABASE_URL'),
    },
  // AQUÍ es donde Prisma 7 busca la orden de sembrado
    migrations: {
        // Cada cambio de estructura es una carpeta con su migration.sql. Se
        // aplican con "npm run db:deploy" (nunca con "prisma db push"): ver
        // docs/migraciones.md.
        path: 'prisma/migrations',
        seed: 'ts-node prisma/seed.ts',
    },
});