-- Estudo de importacao, 2a leva (05/12/2026): peso e volume do sistema por item, % de embalagem, peso bruto e volume
-- automaticos nos cenarios, despesas fixas comuns aos 3 cenarios e anexos do estudo.
ALTER TABLE "EstudoImportacao" ADD COLUMN "percentualEmbalagem" DECIMAL(7,4) NOT NULL DEFAULT 0.15;
ALTER TABLE "EstudoImportacao" ADD COLUMN "despesasFixas" JSONB NOT NULL DEFAULT '[]';

ALTER TABLE "ItemEstudoImportacao" ADD COLUMN "pesoSistemaKg" DECIMAL(12,6);
ALTER TABLE "ItemEstudoImportacao" ADD COLUMN "volumeM3" DECIMAL(12,6);
ALTER TABLE "ItemEstudoImportacao" ADD COLUMN "volumeSistemaM3" DECIMAL(16,10);

ALTER TABLE "CenarioEstudoImportacao" ADD COLUMN "pesoBrutoManual" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CenarioEstudoImportacao" ADD COLUMN "volumeManual" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CenarioEstudoImportacao" ADD COLUMN "fixas" JSONB NOT NULL DEFAULT '[]';

-- Os itens gravados ate aqui vieram do sistema (cadastro ou lista): o peso deles e o do sistema.
UPDATE "ItemEstudoImportacao" SET "pesoSistemaKg" = "pesoKg";

-- Volume do sistema pelas medidas do cadastro, na unidade do fornecedor (x fator do item do pedido de origem, senao 1).
UPDATE "ItemEstudoImportacao" i
SET "volumeSistemaM3" = p."alturaCm" * p."larguraCm" * p."comprimentoCm" / 1000000.0 * COALESCE((
  SELECT ip."fator" FROM "ItemDoPedidoDeCompra" ip
  JOIN "EstudoImportacao" e ON e."pedidoDeCompraOrigemId" = ip."pedidoId"
  WHERE e."id" = i."estudoId" AND ip."produtoId" = i."produtoId" LIMIT 1), 1)
FROM "Produto" p
WHERE p."id" = i."produtoId" AND p."alturaCm" > 0 AND p."larguraCm" > 0 AND p."comprimentoCm" > 0;

-- Peso bruto e volume digitados antes desta leva ficam como estao (manuais).
UPDATE "CenarioEstudoImportacao" SET "pesoBrutoManual" = true WHERE "pesoBrutoKg" > 0;
UPDATE "CenarioEstudoImportacao" SET "volumeManual" = true WHERE "volumeM3" IS NOT NULL;

CREATE TABLE "PadraoDespesasFixasImportacao" (
    "id" TEXT NOT NULL DEFAULT 'padrao',
    "despesas" JSONB NOT NULL DEFAULT '[]',
    "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PadraoDespesasFixasImportacao_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AnexoEstudoImportacao" (
    "id" TEXT NOT NULL,
    "estudoId" TEXT NOT NULL,
    "arquivo" TEXT NOT NULL,
    "nomeOriginal" TEXT NOT NULL,
    "tamanho" INTEGER NOT NULL,
    "enviadoPor" TEXT,
    "enviadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AnexoEstudoImportacao_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AnexoEstudoImportacao_estudoId_idx" ON "AnexoEstudoImportacao"("estudoId");
ALTER TABLE "AnexoEstudoImportacao" ADD CONSTRAINT "AnexoEstudoImportacao_estudoId_fkey" FOREIGN KEY ("estudoId") REFERENCES "EstudoImportacao"("id") ON DELETE CASCADE ON UPDATE CASCADE;
