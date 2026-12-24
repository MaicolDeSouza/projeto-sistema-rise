-- Vendedor da venda nova (pedido do dono em 24/12/2026: "campo Vendedor na venda igual ao da proposta"). So no Rise:
-- sai no PDF e no link da venda, nao vai ao Bling. Na venda pronta ele mora em `PedidoDeVenda.extrasDoRise`
-- (chave `vendedor`), junto dos e-mails da nota digitados na venda (`emailsNf`). Coluna nova e nula. Feita a mao.
ALTER TABLE "RascunhoDeVenda" ADD COLUMN "vendedor" TEXT;
