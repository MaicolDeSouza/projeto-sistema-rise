-- Pagamento da venda no molde da proposta, com parcelas a vista na tela (pedido do dono em 23/12/2026). So colunas novas e
-- opcionais; nada do que existe muda. Feita a mao (sem os DropIndex dos indices que vivem fora do schema).

-- "Personalizado": as parcelas digitadas a mao, [{ entrada, vencimento, valor }]. Nulo = pela condicao, como sempre.
ALTER TABLE "PropostaParaCliente" ADD COLUMN "parcelasManuais" JSONB;

-- A venda ganha a entrada (em % ou em R$, como a proposta) e as parcelas manuais.
ALTER TABLE "RascunhoDeVenda"
  ADD COLUMN "entradaTipo" TEXT NOT NULL DEFAULT 'PERCENTUAL',
  ADD COLUMN "entradaPercentual" DECIMAL(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN "entradaValor" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "parcelasManuais" JSONB;

-- Condicao "Entrada + parcelas": o operador informa a entrada e quantas parcelas (mensais, a partir de 30 dias). Nome unico:
-- rodar de novo nao duplica.
INSERT INTO "CondicaoPagamento" ("id", "nome", "observacoes", "ativo", "criadoEm", "atualizadoEm")
VALUES ('cond_entrada_mais_parcelas', 'Entrada + parcelas', 'Entrada no dia e as parcelas de 30 em 30 dias.', true, NOW(), NOW())
ON CONFLICT ("nome") DO NOTHING;
