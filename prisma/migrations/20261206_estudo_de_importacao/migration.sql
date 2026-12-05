-- CreateEnum
CREATE TYPE "TipoCenarioImportacao" AS ENUM ('AEREO', 'MARITIMO', 'COURIER');

-- CreateEnum
CREATE TYPE "RateioImportacao" AS ENUM ('VALOR', 'PESO');

-- CreateTable
CREATE TABLE "EstudoImportacao" (
    "id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "titulo" TEXT NOT NULL,
    "fornecedorId" TEXT,
    "pedidoDeCompraOrigemId" TEXT,
    "cotacao" DECIMAL(12,6) NOT NULL,
    "cotacaoData" TIMESTAMP(3),
    "cotacaoOrigem" TEXT,
    "embalagemUsd" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "rateio" "RateioImportacao" NOT NULL DEFAULT 'VALOR',
    "regimeDaVisao" TEXT NOT NULL DEFAULT 'SIMPLES',
    "observacao" TEXT,
    "excluidoEm" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EstudoImportacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ItemEstudoImportacao" (
    "id" TEXT NOT NULL,
    "estudoId" TEXT NOT NULL,
    "ordem" INTEGER NOT NULL,
    "descricao" TEXT NOT NULL,
    "nomeNoFornecedor" TEXT,
    "produtoId" TEXT,
    "produtoColetadoId" TEXT,
    "ncm" TEXT,
    "quantidade" INTEGER NOT NULL,
    "precoUsd" DECIMAL(12,4) NOT NULL,
    "pesoKg" DECIMAL(10,3),
    "ii" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "ipi" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "pis" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "cofins" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "icms" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "origemAliquotas" TEXT,
    "st" BOOLEAN NOT NULL DEFAULT false,
    "mva" DECIMAL(7,4) NOT NULL DEFAULT 0,

    CONSTRAINT "ItemEstudoImportacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CenarioEstudoImportacao" (
    "id" TEXT NOT NULL,
    "estudoId" TEXT NOT NULL,
    "tipo" "TipoCenarioImportacao" NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "pesoBrutoKg" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "volumeM3" DECIMAL(12,4),
    "divisor" INTEGER,
    "tarifaUsd" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "seguroUsd" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "iofPercentual" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "iofSobreMercadoria" BOOLEAN NOT NULL DEFAULT false,
    "icmsRemessa" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "despesas" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "CenarioEstudoImportacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ModeloDespesasImportacao" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "tipo" "TipoCenarioImportacao" NOT NULL,
    "despesas" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "ModeloDespesasImportacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AliquotaNcm" (
    "id" TEXT NOT NULL,
    "ncm" TEXT NOT NULL,
    "ii" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "ipi" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "pis" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "cofins" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "icms" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "observacao" TEXT,
    "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AliquotaNcm_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EstudoImportacao_numero_key" ON "EstudoImportacao"("numero");

-- CreateIndex
CREATE INDEX "ItemEstudoImportacao_estudoId_ordem_idx" ON "ItemEstudoImportacao"("estudoId", "ordem");

-- CreateIndex
CREATE UNIQUE INDEX "CenarioEstudoImportacao_estudoId_tipo_key" ON "CenarioEstudoImportacao"("estudoId", "tipo");

-- CreateIndex
CREATE UNIQUE INDEX "AliquotaNcm_ncm_key" ON "AliquotaNcm"("ncm");

-- AddForeignKey
ALTER TABLE "EstudoImportacao" ADD CONSTRAINT "EstudoImportacao_fornecedorId_fkey" FOREIGN KEY ("fornecedorId") REFERENCES "Fornecedor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstudoImportacao" ADD CONSTRAINT "EstudoImportacao_pedidoDeCompraOrigemId_fkey" FOREIGN KEY ("pedidoDeCompraOrigemId") REFERENCES "PedidoDeCompra"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemEstudoImportacao" ADD CONSTRAINT "ItemEstudoImportacao_estudoId_fkey" FOREIGN KEY ("estudoId") REFERENCES "EstudoImportacao"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CenarioEstudoImportacao" ADD CONSTRAINT "CenarioEstudoImportacao_estudoId_fkey" FOREIGN KEY ("estudoId") REFERENCES "EstudoImportacao"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- NCMs da planilha da CBW (50), ICMS 17%: ponto de partida editavel na tela.
INSERT INTO "AliquotaNcm" ("id", "ncm", "ii", "ipi", "pis", "cofins", "icms", "observacao") VALUES
  ('ncm39173290', '3917.32.90', 0.16, 0.0325, 0.021, 0.0965, 0.17, 'TEC'),
  ('ncm39269090', '3926.90.90', 0.18, 0.0975, 0.021, 0.0965, 0.17, 'TEC'),
  ('ncm83022000', '8302.20.00', 0.144, 0.065, 0.021, 0.0965, 0.17, 'Alíquota aplicada (Anexo II)'),
  ('ncm84716052', '8471.60.52', 0.108, 0.0975, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm84719019', '8471.90.19', 0.126, 0.0975, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm84733049', '8473.30.49', 0.108, 0.15, 0.021, 0.0965, 0.17, 'TEC (10,8BIT)'),
  ('ncm84859000', '8485.90.00', 0.2, 0.0325, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm85011019', '8501.10.19', 0.18, 0.065, 0.021, 0.0965, 0.17, 'TEC'),
  ('ncm85044010', '8504.40.10', 0.18, 0.05, 0.021, 0.0965, 0.17, 'TEC'),
  ('ncm85044030', '8504.40.30', 0.07, 0.15, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm85177900', '8517.79.00', 0.07200000000000001, 0.15, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm85184000', '8518.40.00', 0.2, 0.15, 0.021, 0.0965, 0.17, 'TEC'),
  ('ncm85198190', '8519.81.90', 0.18, 0.1625, 0.021, 0.0965, 0.17, 'Alíquota aplicada (Anexo II)'),
  ('ncm85249100', '8524.91.00', 0.07200000000000001, 0.1, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm85249200', '8524.92.00', 0.07200000000000001, 0.1, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm85312000', '8531.20.00', 0.126, 0.0975, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm85318000', '8531.80.00', 0.162, 0.0975, 0.021, 0.0965, 0.17, 'Alíquota aplicada (Anexo II)'),
  ('ncm85332190', '8533.21.90', 0.16, 0.065, 0.021, 0.0965, 0.17, 'TEC'),
  ('ncm85334092', '8533.40.92', 0.16, 0.065, 0.021, 0.0965, 0.17, 'TEC'),
  ('ncm85340011', '8534.00.11', 0.096, 0.065, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm85363090', '8536.30.90', 0.144, 0.0975, 0.021, 0.0965, 0.17, 'Alíquota aplicada (Anexo II)'),
  ('ncm85364900', '8536.49.00', 0.16, 0.0325, 0.021, 0.0965, 0.17, 'TEC'),
  ('ncm85365090', '8536.50.90', 0.16, 0.0975, 0.021, 0.0965, 0.17, 'TEC (BIT)'),
  ('ncm85369090', '8536.90.90', 0.16, 0.0975, 0.021, 0.0965, 0.17, 'TEC'),
  ('ncm85371090', '8537.10.90', 0.18, 0.0975, 0.021, 0.0965, 0.17, 'TEC'),
  ('ncm85395100', '8539.51.00', 0.108, 0.0975, 0.021, 0.0965, 0.17, 'TEC (10,8BIT)'),
  ('ncm85412199', '8541.21.99', 0, 0.013, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm85412920', '8541.29.20', 0.07200000000000001, 0.013, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm85414121', '8541.41.21', 0.07200000000000001, 0.013, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm85414122', '8541.41.22', 0, 0.013, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm85414900', '8541.49.00', 0, 0.013, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm85423221', '8542.32.21', 0.07200000000000001, 0.0325, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm85423999', '8542.39.99', 0, 0.0325, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm85432000', '8543.20.00', 0.126, 0.0325, 0.021, 0.0965, 0.17, 'TEC (12,6BK)'),
  ('ncm85437099', '8543.70.99', 0.108, 0.065, 0.021, 0.0965, 0.17, 'TEC (10,8BIT)'),
  ('ncm85444200', '8544.42.00', 0.08, 0.05, 0.021, 0.0965, 0.17, 'LETEC (Anexo da Res. Gecex 272/2021)'),
  ('ncm85444900', '8544.49.00', 0.16, 0.0325, 0.021, 0.0965, 0.17, 'TEC'),
  ('ncm90151000', '9015.10.00', 0.2, 0.0325, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm90251990', '9025.19.90', 0.18, 0.0975, 0.021, 0.0965, 0.17, 'TEC'),
  ('ncm90258000', '9025.80.00', 0.162, 0.0975, 0.021, 0.0965, 0.17, 'Alíquota aplicada (Anexo II)'),
  ('ncm90261029', '9026.10.29', 0.18, 0, 0.021, 0.0965, 0.17, 'TEC'),
  ('ncm90271000', '9027.10.00', 0.126, 0, 0.021, 0.0965, 0.17, 'TEC (12,6BK)'),
  ('ncm90275020', '9027.50.20', 0.2, 0, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm90303100', '9030.31.00', 0.2, 0.0325, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm90303311', '9030.33.11', 0.126, 0.0325, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm90303329', '9030.33.29', 0.2, 0.0325, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm90318060', '9031.80.60', 0.2, 0.0325, 0.021, 0.0965, 0.17, 'LEBIT/BK (Anexo da Res. Gecex 272/2021)'),
  ('ncm90318099', '9031.80.99', 0.126, 0.0325, 0.021, 0.0965, 0.17, 'TEC (12,6BK)'),
  ('ncm90321090', '9032.10.90', 0.18, 0.0975, 0.021, 0.0965, 0.17, 'TEC'),
  ('ncm90328983', '9032.89.83', 0.126, 0.0975, 0.021, 0.0965, 0.17, 'TEC (12,6BIT)')
ON CONFLICT ("ncm") DO NOTHING;
