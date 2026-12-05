-- Conferencia de vendas, entrega 2 (embalagem): numero e tipo das embalagens de envio e a embalagem escolhida na
-- conferencia. Feita a mao a partir do `migrate diff` (sem os DropIndex de indices que vivem fora do schema).

-- CreateEnum
CREATE TYPE "TipoDeEmbalagem" AS ENUM ('CAIXA', 'SAQUINHO');

-- AlterTable: o numero nasce pela ordem do volume externo (a menor caixa e a 1), o mesmo criterio da lista.
ALTER TABLE "CaixaDeEnvio" ADD COLUMN "numero" INTEGER,
ADD COLUMN "tipo" "TipoDeEmbalagem" NOT NULL DEFAULT 'CAIXA';

UPDATE "CaixaDeEnvio" AS c
SET "numero" = ordem.n
FROM (
  SELECT "id", row_number() OVER (ORDER BY "comprimentoCm" * "larguraCm" * "alturaCm", "nome") AS n
  FROM "CaixaDeEnvio"
) AS ordem
WHERE c."id" = ordem."id";

ALTER TABLE "CaixaDeEnvio" ALTER COLUMN "numero" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "CaixaDeEnvio_numero_key" ON "CaixaDeEnvio"("numero");

-- AlterTable
ALTER TABLE "ConferenciaDeVenda" ADD COLUMN "chaveDoInsumo" TEXT,
ADD COLUMN "embalagemEm" TIMESTAMP(3),
ADD COLUMN "embalagemId" TEXT,
ADD COLUMN "embalagemPor" TEXT,
ADD COLUMN "pesoKg" DECIMAL(10,3);

-- AddForeignKey
ALTER TABLE "ConferenciaDeVenda" ADD CONSTRAINT "ConferenciaDeVenda_embalagemId_fkey" FOREIGN KEY ("embalagemId") REFERENCES "CaixaDeEnvio"("id") ON DELETE SET NULL ON UPDATE CASCADE;
