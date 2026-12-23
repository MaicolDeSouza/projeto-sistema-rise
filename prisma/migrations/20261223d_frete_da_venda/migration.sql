-- Frete da venda no molde da proposta (pedido do dono em 23/12/2026): a transportadora (nome, cadastrada ou digitada)
-- e a simulacao de frete que o operador escolheu, guardada para ser reaberta. So colunas novas e opcionais. Feita a mao.
ALTER TABLE "RascunhoDeVenda"
  ADD COLUMN "transportadoraNome" TEXT,
  ADD COLUMN "cotacaoDoFrete" JSONB;
