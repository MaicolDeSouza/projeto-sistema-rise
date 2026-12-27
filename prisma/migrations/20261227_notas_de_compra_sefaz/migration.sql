-- Notas de compra pela SEFAZ (spec 2026-12-26-notas-de-compra-pela-sefaz-design.md): so tabelas novas.
-- CreateEnum
CREATE TYPE "SituacaoDaNotaRecebida" AS ENUM ('PENDENTE', 'LIGADA', 'SEM_PEDIDO');

-- CreateTable
CREATE TABLE "NotaRecebida" (
    "id" TEXT NOT NULL,
    "chave" TEXT NOT NULL,
    "nsu" TEXT NOT NULL,
    "numero" TEXT,
    "serie" TEXT,
    "emitenteCnpj" TEXT,
    "emitenteNome" TEXT,
    "emitidaEm" TIMESTAMP(3),
    "valorTotal" DECIMAL(12,2),
    "xml" TEXT,
    "itens" JSONB NOT NULL DEFAULT '[]',
    "numerosDoML" TEXT[],
    "canceladaEm" TIMESTAMP(3),
    "situacao" "SituacaoDaNotaRecebida" NOT NULL DEFAULT 'PENDENTE',
    "pedidoId" TEXT,
    "notaFiscalId" TEXT,
    "criouOAnexo" BOOLEAN NOT NULL DEFAULT false,
    "ligadaPor" TEXT,
    "ligadaEm" TIMESTAMP(3),
    "ligadaQuem" TEXT,
    "naoLigarSozinha" BOOLEAN NOT NULL DEFAULT false,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotaRecebida_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeituraDaSefaz" (
    "id" TEXT NOT NULL DEFAULT 'sefaz',
    "ultNSU" TEXT NOT NULL,
    "maxNSU" TEXT,
    "lidaEm" TIMESTAMP(3),
    "proximaPermitidaEm" TIMESTAMP(3),
    "ultimoErro" TEXT,
    "bloqueios" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "LeituraDaSefaz_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CnpjDeFaturamento" (
    "id" TEXT NOT NULL,
    "fornecedorId" TEXT NOT NULL,
    "cnpj" TEXT NOT NULL,
    "notaRecebidaId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CnpjDeFaturamento_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "NotaRecebida_chave_key" ON "NotaRecebida"("chave");

-- CreateIndex
CREATE UNIQUE INDEX "NotaRecebida_notaFiscalId_key" ON "NotaRecebida"("notaFiscalId");

-- CreateIndex
CREATE INDEX "NotaRecebida_situacao_emitidaEm_idx" ON "NotaRecebida"("situacao", "emitidaEm");

-- CreateIndex
CREATE INDEX "NotaRecebida_pedidoId_idx" ON "NotaRecebida"("pedidoId");

-- CreateIndex
CREATE UNIQUE INDEX "CnpjDeFaturamento_fornecedorId_cnpj_key" ON "CnpjDeFaturamento"("fornecedorId", "cnpj");

-- AddForeignKey
ALTER TABLE "NotaRecebida" ADD CONSTRAINT "NotaRecebida_pedidoId_fkey" FOREIGN KEY ("pedidoId") REFERENCES "PedidoDeCompra"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotaRecebida" ADD CONSTRAINT "NotaRecebida_notaFiscalId_fkey" FOREIGN KEY ("notaFiscalId") REFERENCES "NotaFiscalCompra"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CnpjDeFaturamento" ADD CONSTRAINT "CnpjDeFaturamento_fornecedorId_fkey" FOREIGN KEY ("fornecedorId") REFERENCES "Fornecedor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CnpjDeFaturamento" ADD CONSTRAINT "CnpjDeFaturamento_notaRecebidaId_fkey" FOREIGN KEY ("notaRecebidaId") REFERENCES "NotaRecebida"("id") ON DELETE SET NULL ON UPDATE CASCADE;

