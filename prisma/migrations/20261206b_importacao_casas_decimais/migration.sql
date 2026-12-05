-- Mais casas decimais no estudo de importacao: peso de peca pequena (0,0004 kg) e tarifa por kg (US$ 8,4567) nao cabiam.
ALTER TABLE "ItemEstudoImportacao" ALTER COLUMN "pesoKg" TYPE DECIMAL(12,6);
ALTER TABLE "CenarioEstudoImportacao" ALTER COLUMN "tarifaUsd" TYPE DECIMAL(14,4);
