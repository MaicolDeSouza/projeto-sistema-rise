-- Rascunho de venda (pedido do dono em 23/12/2026: Nova venda e Clonar venda). Tabela nova, so no Rise; nada do que
-- existe muda. Feita a mao (sem os DropIndex dos indices que vivem fora do schema).

-- CreateTable
CREATE TABLE "RascunhoDeVenda" (
    "id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "clienteId" TEXT,
    "clonadoDoPedidoId" TEXT,
    "clonadoDaVenda" INTEGER,
    "itens" JSONB NOT NULL DEFAULT '[]',
    "descontoGeral" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "frete" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "fretePorConta" TEXT NOT NULL DEFAULT 'A_COMBINAR',
    "formaPagamento" TEXT,
    "condicaoNome" TEXT,
    "parcelas" INTEGER NOT NULL DEFAULT 1,
    "ocCliente" TEXT,
    "observacoesNf" TEXT,
    "observacoesInternas" TEXT,
    "confirmandoEm" TIMESTAMP(3),
    "blingPedidoId" TEXT,
    "pedidoId" TEXT,
    "criadoPor" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RascunhoDeVenda_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RascunhoDeVenda_numero_key" ON "RascunhoDeVenda"("numero");

-- CreateIndex
CREATE INDEX "RascunhoDeVenda_blingPedidoId_idx" ON "RascunhoDeVenda"("blingPedidoId");

-- AddForeignKey
ALTER TABLE "RascunhoDeVenda" ADD CONSTRAINT "RascunhoDeVenda_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "Cliente"("id") ON DELETE SET NULL ON UPDATE CASCADE;
