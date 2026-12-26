-- A nota de retorno (devolucao) de uma venda, em qualquer canal (pedido do dono em 26/12/2026). Uma por venda.
-- Sem "emitidaEm" = o cliente devolveu e a nota ainda falta.
CREATE TABLE "NotaDeRetorno" (
    "pedidoId" TEXT NOT NULL,
    "numero" TEXT,
    "emitidaEm" DATE,
    "valor" DECIMAL(12,2),
    "chave" TEXT,
    "xml" TEXT,
    "nomeDoXml" TEXT,
    "registradaPor" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "NotaDeRetorno_pkey" PRIMARY KEY ("pedidoId")
);
CREATE INDEX "NotaDeRetorno_emitidaEm_idx" ON "NotaDeRetorno"("emitidaEm");
ALTER TABLE "NotaDeRetorno" ADD CONSTRAINT "NotaDeRetorno_pedidoId_fkey" FOREIGN KEY ("pedidoId") REFERENCES "PedidoDeVenda"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- As ja marcadas em Vendas > Reclamacoes: o dia da marcacao (em Sao Paulo) e o total da venda, que e o que se sabe delas.
INSERT INTO "NotaDeRetorno" ("pedidoId", "numero", "emitidaEm", "valor", "registradaPor", "atualizadoEm")
SELECT DISTINCT ON (r."pedidoId") r."pedidoId", r."notaDevolucaoNumero",
       (r."notaDevolucaoEm" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo')::date, p."total", r."notaDevolucaoPor", CURRENT_TIMESTAMP
FROM "ReclamacaoML" r JOIN "PedidoDeVenda" p ON p."id" = r."pedidoId"
WHERE r."notaDevolucaoEm" IS NOT NULL AND p."notaDeDevolucao" = 'EMITIDA'
ORDER BY r."pedidoId", r."notaDevolucaoEm" DESC;
