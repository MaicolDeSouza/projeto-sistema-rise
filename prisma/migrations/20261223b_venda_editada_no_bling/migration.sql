-- Editar a venda do Bling pelo Rise (entrega 2 da venda editavel, 23/12/2026). So colunas novas e opcionais no rascunho de
-- venda; nada do que existe muda. Feita a mao (sem os DropIndex dos indices que vivem fora do schema).

ALTER TABLE "RascunhoDeVenda"
  ADD COLUMN "editaPedidoId" TEXT,
  ADD COLUMN "editaDaVenda" INTEGER,
  ADD COLUMN "editaBlingId" TEXT,
  ADD COLUMN "corpoAntes" JSONB,
  ADD COLUMN "desfeitoEm" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "RascunhoDeVenda_editaPedidoId_idx" ON "RascunhoDeVenda"("editaPedidoId");
