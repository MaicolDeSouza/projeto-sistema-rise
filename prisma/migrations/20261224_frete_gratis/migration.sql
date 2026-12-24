-- Frete gratis na proposta (pedido do dono em 24/12/2026): a loja despacha e paga, o cliente nao e cobrado. So um valor
-- novo no enum (o rascunho de venda guarda o tipo como texto). Sozinha neste arquivo: o Postgres nao deixa usar um valor
-- de enum na mesma transacao em que ele e criado. Feita a mao.
ALTER TYPE "FreteDaProposta" ADD VALUE IF NOT EXISTS 'GRATIS';
