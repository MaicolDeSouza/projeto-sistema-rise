-- Conferencia de vendas, entrega 1 (spec 2026-12-05-conferencia-de-vendas-design.md). Feita a mao: o proximo
-- `migrate diff` vai propor apagar os indices de trigrama da busca ampla; tirar essas linhas.

-- CreateEnum
CREATE TYPE "SituacaoDaConferencia" AS ENUM ('ABERTA', 'CONCLUIDA');

-- CreateTable
CREATE TABLE "ConferenciaDeVenda" (
    "id" TEXT NOT NULL,
    "pedidoId" TEXT NOT NULL,
    "situacao" "SituacaoDaConferencia" NOT NULL DEFAULT 'ABERTA',
    "iniciadaPor" TEXT,
    "iniciadaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "concluidaPor" TEXT,
    "concluidaEm" TIMESTAMP(3),
    "atualizadaEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConferenciaDeVenda_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LinhaDaConferencia" (
    "id" TEXT NOT NULL,
    "conferenciaId" TEXT NOT NULL,
    "chave" TEXT NOT NULL,
    "produtoId" TEXT,
    "codigo" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "pedida" INTEGER NOT NULL,
    "bipada" INTEGER NOT NULL DEFAULT 0,
    "aceita" INTEGER NOT NULL DEFAULT 0,
    "aceitaPor" TEXT,
    "aceitaEm" TIMESTAMP(3),
    "servico" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "LinhaDaConferencia_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "Saquinho" ADD COLUMN "linhaDaConferenciaId" TEXT,
ADD COLUMN "saiuEm" TIMESTAMP(3),
ADD COLUMN "saiuPor" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "ConferenciaDeVenda_pedidoId_key" ON "ConferenciaDeVenda"("pedidoId");

-- CreateIndex
CREATE UNIQUE INDEX "LinhaDaConferencia_conferenciaId_chave_key" ON "LinhaDaConferencia"("conferenciaId", "chave");

-- CreateIndex
CREATE INDEX "Saquinho_linhaDaConferenciaId_idx" ON "Saquinho"("linhaDaConferenciaId");

-- AddForeignKey
ALTER TABLE "ConferenciaDeVenda" ADD CONSTRAINT "ConferenciaDeVenda_pedidoId_fkey" FOREIGN KEY ("pedidoId") REFERENCES "PedidoDeVenda"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LinhaDaConferencia" ADD CONSTRAINT "LinhaDaConferencia_conferenciaId_fkey" FOREIGN KEY ("conferenciaId") REFERENCES "ConferenciaDeVenda"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Saquinho" ADD CONSTRAINT "Saquinho_linhaDaConferenciaId_fkey" FOREIGN KEY ("linhaDaConferenciaId") REFERENCES "LinhaDaConferencia"("id") ON DELETE SET NULL ON UPDATE CASCADE;
