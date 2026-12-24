-- Observacao e prazo de cada item e a garantia, guardados NA VENDA (pedido do dono em 24/12/2026: editar em qualquer
-- canal e tambem depois da nota fiscal). So no Rise: nada disto vai ao Bling, ao ML ou a LI. Coluna nova, nula em
-- tudo o que ja existe (a venda antiga continua lendo do registro de trabalho ou da proposta). Feita a mao.
ALTER TABLE "PedidoDeVenda" ADD COLUMN "extrasDoRise" JSONB;
