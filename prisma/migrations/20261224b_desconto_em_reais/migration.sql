-- Desconto em R$ ou em % (pedido do dono em 24/12/2026: "marcar a opcao de R$ ou % assim como tem na entrada").
-- Item da proposta: o tipo e o valor em reais tirado da linha (em % o valor fica 0). Rascunho de venda: o desconto geral
-- em % (o item dele mora no JSON). So colunas novas com padrao: o que ja esta gravado continua em % / em reais. Feita a mao.
ALTER TABLE "ItemDaPropostaParaCliente"
  ADD COLUMN "descontoTipo" "TipoDeDesconto" NOT NULL DEFAULT 'PERCENTUAL',
  ADD COLUMN "descontoValor" DECIMAL(12,2) NOT NULL DEFAULT 0;

ALTER TABLE "RascunhoDeVenda"
  ADD COLUMN "descontoGeralTipo" TEXT NOT NULL DEFAULT 'VALOR',
  ADD COLUMN "descontoGeralPercentual" DECIMAL(5,2) NOT NULL DEFAULT 0;
