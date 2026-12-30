-- Meta de ingresos por año y mes (ver MonthlyGoal en schema.prisma).
-- Solo agrega una tabla: no toca datos existentes.

-- CreateTable
CREATE TABLE "MonthlyGoal" (
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,

    CONSTRAINT "MonthlyGoal_pkey" PRIMARY KEY ("year","month")
);

-- Hasta ahora había una sola meta para todos los meses (AppMeta, "monthly_goal"):
-- queda como la de diciembre de 2026. Las de 2027 se cargan mes por mes en Metas.
-- La fila vieja no se borra: la sigue leyendo el backend anterior durante el deploy.
INSERT INTO "MonthlyGoal" ("year", "month", "amount")
SELECT 2026, 12, "value"::INTEGER
FROM "AppMeta"
WHERE "key" = 'monthly_goal' AND "value" ~ '^[1-9][0-9]{0,8}$';
