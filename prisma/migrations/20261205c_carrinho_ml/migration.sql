-- Carrinho do ML = uma venda (04/12/2026): os ids dos pedidos do ML do carrinho e a situacao de cada um.
ALTER TABLE "PedidoDeVenda" ADD COLUMN "pedidosDoCarrinho" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "PedidoDeVenda" ADD COLUMN "carrinho" JSONB;
