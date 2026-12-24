-- Vendas sem rascunho, anexos e link publico (pedidos do dono em 24/12/2026). So colunas novas com padrao e uma tabela
-- nova: o que ja esta gravado nao muda (os rascunhos antigos ficam com "temporario" falso e so saem com o ok do dono).
-- Feita a mao.
ALTER TABLE "RascunhoDeVenda"
  ADD COLUMN "garantia" TEXT,
  ADD COLUMN "temporario" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "PedidoDeVenda" ADD COLUMN "linkPublico" TEXT;
CREATE UNIQUE INDEX "PedidoDeVenda_linkPublico_key" ON "PedidoDeVenda"("linkPublico");

CREATE TABLE "AnexoDaVenda" (
  "id" TEXT NOT NULL,
  "rascunhoId" TEXT,
  "pedidoId" TEXT,
  "grupo" TEXT NOT NULL DEFAULT 'DIVERSOS',
  "arquivo" TEXT NOT NULL,
  "nomeOriginal" TEXT NOT NULL,
  "tamanho" INTEGER NOT NULL,
  "criadoPor" TEXT,
  "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AnexoDaVenda_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AnexoDaVenda_rascunhoId_idx" ON "AnexoDaVenda"("rascunhoId");
CREATE INDEX "AnexoDaVenda_pedidoId_idx" ON "AnexoDaVenda"("pedidoId");
ALTER TABLE "AnexoDaVenda" ADD CONSTRAINT "AnexoDaVenda_rascunhoId_fkey" FOREIGN KEY ("rascunhoId") REFERENCES "RascunhoDeVenda"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AnexoDaVenda" ADD CONSTRAINT "AnexoDaVenda_pedidoId_fkey" FOREIGN KEY ("pedidoId") REFERENCES "PedidoDeVenda"("id") ON DELETE CASCADE ON UPDATE CASCADE;
