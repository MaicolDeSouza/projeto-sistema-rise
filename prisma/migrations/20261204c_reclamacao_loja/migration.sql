-- CreateEnum
CREATE TYPE "StatusReclamacaoLoja" AS ENUM ('ABERTA', 'ENCERRADA');

-- CreateEnum
CREATE TYPE "AutorDaNota" AS ENUM ('CLIENTE', 'LOJA');

-- CreateTable
CREATE TABLE "ReclamacaoLoja" (
    "id" TEXT NOT NULL,
    "numero" SERIAL NOT NULL,
    "pedidoId" TEXT NOT NULL,
    "motivo" TEXT NOT NULL,
    "descricao" TEXT NOT NULL,
    "status" "StatusReclamacaoLoja" NOT NULL DEFAULT 'ABERTA',
    "resolucao" TEXT,
    "abertaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "abertaPor" TEXT NOT NULL,
    "encerradaEm" TIMESTAMP(3),
    "encerradaPor" TEXT,

    CONSTRAINT "ReclamacaoLoja_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReclamacaoLojaNota" (
    "id" TEXT NOT NULL,
    "reclamacaoId" TEXT NOT NULL,
    "texto" TEXT NOT NULL,
    "de" "AutorDaNota" NOT NULL,
    "autor" TEXT NOT NULL,
    "em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReclamacaoLojaNota_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReclamacaoLoja_numero_key" ON "ReclamacaoLoja"("numero");

-- CreateIndex
CREATE INDEX "ReclamacaoLoja_pedidoId_idx" ON "ReclamacaoLoja"("pedidoId");

-- CreateIndex
CREATE INDEX "ReclamacaoLoja_status_abertaEm_idx" ON "ReclamacaoLoja"("status", "abertaEm");

-- CreateIndex
CREATE INDEX "ReclamacaoLojaNota_reclamacaoId_em_idx" ON "ReclamacaoLojaNota"("reclamacaoId", "em");

-- AddForeignKey
ALTER TABLE "ReclamacaoLoja" ADD CONSTRAINT "ReclamacaoLoja_pedidoId_fkey" FOREIGN KEY ("pedidoId") REFERENCES "PedidoDeVenda"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReclamacaoLojaNota" ADD CONSTRAINT "ReclamacaoLojaNota_reclamacaoId_fkey" FOREIGN KEY ("reclamacaoId") REFERENCES "ReclamacaoLoja"("id") ON DELETE CASCADE ON UPDATE CASCADE;

