-- CreateEnum
CREATE TYPE "GrupoDaPromocao" AS ENUM ('LOJA_BALCAO', 'ML');

-- CreateEnum
CREATE TYPE "SituacaoDaPromocao" AS ENUM ('AGENDADA', 'APLICANDO', 'ATIVA', 'DEVOLVENDO', 'ENCERRADA', 'FALHOU', 'CANCELADA');

-- CreateEnum
CREATE TYPE "OrigemDaPromocao" AS ENUM ('RISE', 'ML_PAINEL');

-- AlterTable
ALTER TABLE "Produto" ADD COLUMN     "ultimaVendaCanal" "Canal",
ADD COLUMN     "ultimaVendaEm" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Promocao" (
    "id" TEXT NOT NULL,
    "produtoId" TEXT NOT NULL,
    "grupo" "GrupoDaPromocao" NOT NULL,
    "anuncioId" TEXT,
    "mlb" TEXT,
    "precoPromocional" DECIMAL(12,2) NOT NULL,
    "precoAntes" JSONB NOT NULL,
    "inicio" TIMESTAMP(3) NOT NULL,
    "fim" TIMESTAMP(3) NOT NULL,
    "situacao" "SituacaoDaPromocao" NOT NULL,
    "origem" "OrigemDaPromocao" NOT NULL,
    "tipoML" TEXT,
    "campanhaId" TEXT,
    "mlBancaPercentual" DECIMAL(5,2),
    "passos" JSONB NOT NULL DEFAULT '{}',
    "tentativas" INTEGER NOT NULL DEFAULT 0,
    "proximaTentativaEm" TIMESTAMP(3),
    "erro" TEXT,
    "criadoPor" TEXT,
    "encerradoPor" TEXT,
    "conferidaEm" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Promocao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampanhaML" (
    "id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "inicio" TIMESTAMP(3),
    "fim" TIMESTAMP(3),
    "situacao" TEXT NOT NULL,
    "candidatos" JSONB NOT NULL DEFAULT '[]',
    "lidoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CampanhaML_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Promocao_situacao_inicio_idx" ON "Promocao"("situacao", "inicio");

-- CreateIndex
CREATE INDEX "Promocao_produtoId_idx" ON "Promocao"("produtoId");

-- AddForeignKey
ALTER TABLE "Promocao" ADD CONSTRAINT "Promocao_produtoId_fkey" FOREIGN KEY ("produtoId") REFERENCES "Produto"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Promocao" ADD CONSTRAINT "Promocao_anuncioId_fkey" FOREIGN KEY ("anuncioId") REFERENCES "Anuncio"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Indices unicos PARCIAIS (so uma promocao aberta). O Prisma nao descreve indice parcial, entao moram so aqui,
-- como o Job_fonte_aberta: o banco recusa a segunda promocao aberta mesmo com dois cliques ou duas voltas do worker.
CREATE UNIQUE INDEX "Promocao_loja_aberta" ON "Promocao"("produtoId")
  WHERE "grupo" = 'LOJA_BALCAO' AND "situacao" IN ('AGENDADA', 'APLICANDO', 'ATIVA', 'DEVOLVENDO');

CREATE UNIQUE INDEX "Promocao_anuncio_aberta" ON "Promocao"("anuncioId")
  WHERE "grupo" = 'ML' AND "situacao" IN ('AGENDADA', 'APLICANDO', 'ATIVA', 'DEVOLVENDO');
