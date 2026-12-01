-- Condicao "28 dias após o recebimento" (pedido do dono em 30/11/2026): a OC 2822 do SENAI conta os 28 dias do
-- recebimento e aceite da mercadoria, nao da emissao da NF. O pedido de venda conta da entrega estimada
-- (src/lib/propostas/pedidoDeVenda.js, inicioDosPrazos). Nome unico: rodar de novo nao duplica.
INSERT INTO "CondicaoPagamento" ("id", "nome", "observacoes", "ativo", "criadoEm", "atualizadoEm")
VALUES ('cond_28_dias_recebimento', '28 dias após o recebimento', 'Conta do recebimento e aceite da mercadoria (SENAI/FIESC).', true, NOW(), NOW())
ON CONFLICT ("nome") DO NOTHING;
