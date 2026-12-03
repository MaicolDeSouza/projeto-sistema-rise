-- CreateEnum
CREATE TYPE "OrigemDoLote" AS ENUM ('INICIAL', 'COMPRA', 'PRODUCAO', 'MANUAL');

-- CreateEnum
CREATE TYPE "SituacaoDoTrabalho" AS ENUM ('PENDENTE', 'IMPRIMINDO', 'IMPRESSO', 'FALHOU', 'SEM_CONFIRMACAO');

-- CreateEnum
CREATE TYPE "TipoDoTrabalho" AS ENUM ('SAQUINHOS', 'TESTE');

-- CreateEnum
CREATE TYPE "LinguagemDaImpressora" AS ENUM ('TSPL', 'ZPL');

-- CreateTable
CREATE TABLE "LoteDeEstoque" (
    "id" TEXT NOT NULL,
    "produtoId" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "origem" "OrigemDoLote" NOT NULL,
    "quantidade" INTEGER NOT NULL,
    "lancamentoId" TEXT,
    "ordemDeProducaoId" TEXT,
    "observacao" TEXT,
    "criadoPor" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "desfeitoEm" TIMESTAMP(3),

    CONSTRAINT "LoteDeEstoque_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Saquinho" (
    "id" TEXT NOT NULL,
    "sequencial" SERIAL NOT NULL,
    "loteId" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "unidades" INTEGER NOT NULL,
    "codigo" TEXT NOT NULL,
    "codigoDeBarras" TEXT NOT NULL DEFAULT '',
    "criadoPor" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "impressoEm" TIMESTAMP(3),
    "reimpressoes" INTEGER NOT NULL DEFAULT 0,
    "canceladoEm" TIMESTAMP(3),

    CONSTRAINT "Saquinho_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrabalhoDeImpressao" (
    "id" TEXT NOT NULL,
    "tipo" "TipoDoTrabalho" NOT NULL,
    "saquinhoIds" TEXT[],
    "bytes" BYTEA,
    "linguagem" "LinguagemDaImpressora" NOT NULL,
    "impressora" TEXT,
    "situacao" "SituacaoDoTrabalho" NOT NULL DEFAULT 'PENDENTE',
    "erro" TEXT,
    "pedidoPor" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "pegoEm" TIMESTAMP(3),
    "terminadoEm" TIMESTAMP(3),

    CONSTRAINT "TrabalhoDeImpressao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConfigDeEtiquetas" (
    "id" TEXT NOT NULL DEFAULT 'etiquetas',
    "larguraMm" DOUBLE PRECISION NOT NULL DEFAULT 50,
    "alturaMm" DOUBLE PRECISION NOT NULL DEFAULT 30,
    "colunas" INTEGER NOT NULL DEFAULT 2,
    "margemLateralMm" DOUBLE PRECISION NOT NULL DEFAULT 1.5,
    "espacoEntreColunasMm" DOUBLE PRECISION NOT NULL DEFAULT 2,
    "vaoMm" DOUBLE PRECISION NOT NULL DEFAULT 3,
    "dpi" INTEGER NOT NULL DEFAULT 203,
    "linguagem" "LinguagemDaImpressora" NOT NULL DEFAULT 'TSPL',
    "impressora" TEXT,
    "destinoQr" TEXT NOT NULL DEFAULT 'loja',
    "destinoFixo" TEXT,
    "chaveHash" TEXT,
    "programaSinalEm" TIMESTAMP(3),
    "programaVersao" TEXT,
    "programaImpressoras" JSONB,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConfigDeEtiquetas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LoteDeEstoque_lancamentoId_key" ON "LoteDeEstoque"("lancamentoId");

-- CreateIndex
CREATE UNIQUE INDEX "LoteDeEstoque_ordemDeProducaoId_key" ON "LoteDeEstoque"("ordemDeProducaoId");

-- CreateIndex
CREATE UNIQUE INDEX "LoteDeEstoque_produtoId_numero_key" ON "LoteDeEstoque"("produtoId", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "Saquinho_sequencial_key" ON "Saquinho"("sequencial");

-- CreateIndex
CREATE UNIQUE INDEX "Saquinho_codigo_key" ON "Saquinho"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "Saquinho_loteId_numero_key" ON "Saquinho"("loteId", "numero");

-- CreateIndex
CREATE INDEX "TrabalhoDeImpressao_situacao_criadoEm_idx" ON "TrabalhoDeImpressao"("situacao", "criadoEm");

-- AddForeignKey
ALTER TABLE "LoteDeEstoque" ADD CONSTRAINT "LoteDeEstoque_produtoId_fkey" FOREIGN KEY ("produtoId") REFERENCES "Produto"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Saquinho" ADD CONSTRAINT "Saquinho_loteId_fkey" FOREIGN KEY ("loteId") REFERENCES "LoteDeEstoque"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A configuracao das etiquetas e uma linha so, com as medidas padrao (50x30 mm em 2 colunas, TSPL).
INSERT INTO "ConfigDeEtiquetas" ("id", "atualizadoEm") VALUES ('etiquetas', CURRENT_TIMESTAMP) ON CONFLICT ("id") DO NOTHING;
