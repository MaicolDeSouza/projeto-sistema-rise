-- Folha de separacao (05/12/2026): o numero da venda do Rise (PV311), unico entre os canais, e as duas observacoes
-- (a do cliente, lida da origem; a do Rise, digitada na tela da venda).
ALTER TABLE "PedidoDeVenda" ADD COLUMN "numeroDaVenda" INTEGER, ADD COLUMN "observacaoDoCliente" TEXT, ADD COLUMN "observacoes" TEXT;

-- As vendas que ja existem: de 1 em diante pela data da venda (empate: criadoEm, depois id).
UPDATE "PedidoDeVenda" p SET "numeroDaVenda" = o.n
FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY "dataDaVenda", "criadoEm", id) AS n FROM "PedidoDeVenda") o
WHERE o.id = p.id;

CREATE SEQUENCE "PedidoDeVenda_numeroDaVenda_seq" AS INTEGER OWNED BY "PedidoDeVenda"."numeroDaVenda";
SELECT setval('"PedidoDeVenda_numeroDaVenda_seq"', COALESCE((SELECT MAX("numeroDaVenda") FROM "PedidoDeVenda"), 0) + 1, false);
ALTER TABLE "PedidoDeVenda" ALTER COLUMN "numeroDaVenda" SET DEFAULT nextval('"PedidoDeVenda_numeroDaVenda_seq"'), ALTER COLUMN "numeroDaVenda" SET NOT NULL;
CREATE UNIQUE INDEX "PedidoDeVenda_numeroDaVenda_key" ON "PedidoDeVenda"("numeroDaVenda");
