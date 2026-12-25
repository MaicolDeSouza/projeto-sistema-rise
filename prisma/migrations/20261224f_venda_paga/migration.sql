-- Chave "Pago" da venda nova (pedido do dono em 24/12/2026): ligada, o Confirmar venda cria o pedido no Bling e ja o
-- passa para "Em andamento" (o Rise mostra "Pago"). Na venda que ja existe a chave vem da situacao lida no Bling e vai
-- com o Salvar. Coluna nova, falsa por padrao. Feita a mao.
ALTER TABLE "RascunhoDeVenda" ADD COLUMN "pago" BOOLEAN NOT NULL DEFAULT false;
