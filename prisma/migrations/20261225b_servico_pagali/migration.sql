-- Pagali (Pix e boleto da Loja Integrada): servico novo na Conexao e no LogIntegracao.
-- Sozinho nesta migration: o Postgres nao deixa usar um valor de enum na mesma transacao que o criou.
ALTER TYPE "Servico" ADD VALUE 'PAGALI';
