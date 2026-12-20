import {
  allowsDataLoss,
  findDataLossRisks,
  pendingMigrations,
} from './migration-safety';

describe('findDataLossRisks', () => {
  it('una migración que solo agrega cosas es segura', () => {
    const sql = `-- AlterTable
ALTER TABLE "Rental" ADD COLUMN "notes" TEXT;
-- CreateIndex
CREATE INDEX "Rental_status_idx" ON "Rental"("status");
-- AddForeignKey
ALTER TABLE "RentalItem" ADD CONSTRAINT "RentalItem_rentalId_fkey" FOREIGN KEY ("rentalId") REFERENCES "Rental"("id") ON DELETE CASCADE ON UPDATE CASCADE;`;
    expect(findDataLossRisks(sql)).toEqual([]);
  });

  it('"ON DELETE CASCADE" de una relación no cuenta como borrar filas', () => {
    expect(
      findDataLossRisks(
        'ALTER TABLE "A" ADD CONSTRAINT "x" FOREIGN KEY ("b") REFERENCES "B"("id") ON DELETE SET NULL;',
      ),
    ).toEqual([]);
  });

  it('detecta borrar una columna (lo que genera Prisma al renombrar un campo)', () => {
    const sql = `ALTER TABLE "Rental" DROP COLUMN "clientName",
ADD COLUMN     "customerName" TEXT NOT NULL;`;
    expect(findDataLossRisks(sql)).toEqual(['borra una columna (DROP COLUMN)']);
  });

  it('detecta borrar tablas, esquemas, vaciar tablas y borrar filas', () => {
    expect(findDataLossRisks('DROP TABLE "SiteVisit";')).toEqual([
      'borra una tabla (DROP TABLE)',
    ]);
    expect(findDataLossRisks('drop schema public cascade;')).toEqual([
      'borra un esquema entero (DROP SCHEMA)',
    ]);
    expect(findDataLossRisks('TRUNCATE "Rental";')).toEqual([
      'vacía una tabla (TRUNCATE)',
    ]);
    expect(findDataLossRisks('DELETE FROM "Rental" WHERE id = 1;')).toEqual([
      'borra filas (DELETE FROM)',
    ]);
  });

  it('detecta cambiar el tipo de una columna, con o sin comillas y con SET DATA TYPE', () => {
    expect(
      findDataLossRisks(
        'ALTER TABLE "Rental" ALTER COLUMN "totalPrice" SET DATA TYPE INTEGER;',
      ),
    ).toHaveLength(1);
    expect(
      findDataLossRisks(
        'ALTER TABLE rental ALTER COLUMN total TYPE integer USING total::integer;',
      ),
    ).toHaveLength(1);
  });

  it('no se confunde con el texto de los comentarios', () => {
    const sql = `-- Esta migración NO hace DROP COLUMN ni DELETE FROM
/* tampoco TRUNCATE */
ALTER TABLE "Rental" ADD COLUMN "notes" TEXT;`;
    expect(findDataLossRisks(sql)).toEqual([]);
  });

  it('informa todos los riesgos que encuentra, no solo el primero', () => {
    expect(
      findDataLossRisks('ALTER TABLE "A" DROP COLUMN "b";\nDROP TABLE "C";'),
    ).toHaveLength(2);
  });

  it('se permite si el archivo lo autoriza a propósito con un motivo', () => {
    const sql = `-- permitir-perdida-de-datos: la columna quedó sin uso desde marzo, ya se migró a otra
ALTER TABLE "Rental" DROP COLUMN "legacy";`;
    expect(allowsDataLoss(sql)).toBe(true);
    expect(findDataLossRisks(sql)).toEqual([]);
  });

  it('la autorización sin motivo escrito no vale', () => {
    const sql = `-- permitir-perdida-de-datos:
ALTER TABLE "Rental" DROP COLUMN "legacy";`;
    expect(allowsDataLoss(sql)).toBe(false);
    expect(findDataLossRisks(sql)).toHaveLength(1);
  });

  it('la autorización tiene que estar en su propia línea de comentario', () => {
    const sql = `ALTER TABLE "Rental" DROP COLUMN "legacy"; -- permitir-perdida-de-datos: no`;
    expect(allowsDataLoss(sql)).toBe(false);
  });

  it('acepta archivos con saltos de línea de Windows', () => {
    const sql =
      '-- permitir-perdida-de-datos: motivo\r\nALTER TABLE "A" DROP COLUMN "b";\r\n';
    expect(findDataLossRisks(sql)).toEqual([]);
  });
});

describe('pendingMigrations', () => {
  it('devuelve las que faltan, en orden de nombre (el orden en que Prisma las aplica)', () => {
    expect(
      pendingMigrations(
        ['20270110000000_b', '0_init', '20270105000000_a'],
        ['0_init'],
      ),
    ).toEqual(['20270105000000_a', '20270110000000_b']);
  });

  it('nada pendiente si ya se aplicaron todas', () => {
    expect(pendingMigrations(['0_init'], ['0_init'])).toEqual([]);
  });

  it('"0_init" va antes que cualquier migración con fecha', () => {
    expect(pendingMigrations(['20261220000000_x', '0_init'], [])).toEqual([
      '0_init',
      '20261220000000_x',
    ]);
  });
});
