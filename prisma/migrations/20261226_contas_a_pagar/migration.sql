-- Contas a pagar, entrega 1 (spec 2026-12-25-contas-a-pagar-design.md, secao 5). So aditiva. Os DROP INDEX que o
-- `migrate diff` propoe (indices que so existem no SQL) foram tirados.

-- CreateEnum
CREATE TYPE "OrigemDaContaAPagar" AS ENUM ('COMPRA', 'SITE', 'FRETE', 'MODELO', 'FATURA', 'AJUSTE', 'MANUAL', 'BLING');

-- CreateEnum
CREATE TYPE "StatusDaContaAPagar" AS ENUM ('ABERTA', 'PARCIAL', 'QUITADA', 'CANCELADA', 'NA_FATURA');

-- CreateEnum
CREATE TYPE "TipoDeAnexoDeContaAPagar" AS ENUM ('BOLETO', 'NOTA_FISCAL', 'COMPROVANTE', 'OUTRO');

-- CreateEnum
CREATE TYPE "StatusDoModeloMensal" AS ENUM ('ATIVO', 'PAUSADO', 'ENCERRADO');

-- AlterTable
ALTER TABLE "Fornecedor" ADD COLUMN     "categoriaDeDespesaId" TEXT,
ADD COLUMN     "formaDePagamentoPadrao" "FormaDePagamentoDaCompra",
ADD COLUMN     "prazosDePagamento" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

-- CreateTable
CREATE TABLE "ContaAPagar" (
    "id" TEXT NOT NULL,
    "numero" SERIAL NOT NULL,
    "origem" "OrigemDaContaAPagar" NOT NULL,
    "fornecedorId" TEXT,
    "nomeDoCredor" TEXT NOT NULL,
    "pedidoDeCompraId" TEXT,
    "parcela" INTEGER NOT NULL DEFAULT 1,
    "parcelas" INTEGER NOT NULL DEFAULT 1,
    "categoriaId" TEXT NOT NULL,
    "descricao" TEXT,
    "moeda" TEXT NOT NULL DEFAULT 'BRL',
    "valor" DECIMAL(12,2) NOT NULL,
    "valorPago" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "valorDaOrigem" DECIMAL(12,2),
    "vencimento" DATE NOT NULL,
    "vencimentoOriginal" DATE NOT NULL,
    "forma" TEXT,
    "valorAConfirmar" BOOLEAN NOT NULL DEFAULT false,
    "status" "StatusDaContaAPagar" NOT NULL DEFAULT 'ABERTA',
    "quitadaEm" TIMESTAMP(3),
    "cartaoId" TEXT,
    "faturaId" TEXT,
    "mesDaFatura" TEXT,
    "modeloId" TEXT,
    "mesDoModelo" TEXT,
    "recargaId" TEXT,
    "blingId" TEXT,
    "documento" TEXT,
    "observacoes" TEXT,
    "editadaAMao" BOOLEAN NOT NULL DEFAULT false,
    "canceladaAMao" BOOLEAN NOT NULL DEFAULT false,
    "motivoDoCancelamento" TEXT,
    "aviso" JSONB,
    "criadoPor" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContaAPagar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PagamentoDeContaAPagar" (
    "id" TEXT NOT NULL,
    "contaId" TEXT NOT NULL,
    "valor" DECIMAL(12,2) NOT NULL,
    "juros" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "desconto" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "valorEmReais" DECIMAL(12,2) NOT NULL,
    "data" DATE NOT NULL,
    "forma" TEXT,
    "contaBancariaId" TEXT,
    "automatico" BOOLEAN NOT NULL DEFAULT false,
    "observacao" TEXT,
    "criadoPor" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "desfeitoEm" TIMESTAMP(3),
    "desfeitoPor" TEXT,

    CONSTRAINT "PagamentoDeContaAPagar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnexoDeContaAPagar" (
    "id" TEXT NOT NULL,
    "contaId" TEXT NOT NULL,
    "tipo" "TipoDeAnexoDeContaAPagar" NOT NULL,
    "arquivo" TEXT NOT NULL,
    "nomeOriginal" TEXT NOT NULL,
    "enviadoPor" TEXT,
    "enviadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnexoDeContaAPagar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CategoriaDeDespesa" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "ativa" BOOLEAN NOT NULL DEFAULT true,
    "ordem" INTEGER NOT NULL,

    CONSTRAINT "CategoriaDeDespesa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CartaoDeCredito" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "diaDoFechamento" INTEGER NOT NULL,
    "diaDoVencimento" INTEGER NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "ordem" INTEGER NOT NULL,

    CONSTRAINT "CartaoDeCredito_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ModeloDeContaMensal" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "fornecedorId" TEXT,
    "nomeDoCredor" TEXT NOT NULL,
    "categoriaId" TEXT NOT NULL,
    "dia" INTEGER NOT NULL,
    "valor" DECIMAL(12,2) NOT NULL,
    "valorFixo" BOOLEAN NOT NULL DEFAULT true,
    "forma" TEXT,
    "cartaoId" TEXT,
    "status" "StatusDoModeloMensal" NOT NULL DEFAULT 'ATIVO',
    "criadoPor" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ModeloDeContaMensal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ParcelaDoPedidoDeCompra" (
    "id" TEXT NOT NULL,
    "pedidoId" TEXT NOT NULL,
    "parcela" INTEGER NOT NULL,
    "dias" INTEGER,
    "vencimento" DATE,
    "valor" DECIMAL(12,2),
    "cartaoId" TEXT,
    "contaBancariaId" TEXT,
    "formaDoSite" TEXT,

    CONSTRAINT "ParcelaDoPedidoDeCompra_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConfigDeContasAPagar" (
    "id" TEXT NOT NULL DEFAULT 'pagar',
    "desde" DATE,
    "padraoAliExpress" JSONB,
    "padraoMercadoLivre" JSONB,

    CONSTRAINT "ConfigDeContasAPagar_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ContaAPagar_numero_key" ON "ContaAPagar"("numero");

-- CreateIndex
CREATE INDEX "ContaAPagar_status_vencimento_idx" ON "ContaAPagar"("status", "vencimento");

-- CreateIndex
CREATE INDEX "ContaAPagar_fornecedorId_idx" ON "ContaAPagar"("fornecedorId");

-- CreateIndex
CREATE INDEX "ContaAPagar_pedidoDeCompraId_idx" ON "ContaAPagar"("pedidoDeCompraId");

-- CreateIndex
CREATE INDEX "ContaAPagar_faturaId_idx" ON "ContaAPagar"("faturaId");

-- CreateIndex
CREATE INDEX "ContaAPagar_categoriaId_idx" ON "ContaAPagar"("categoriaId");

-- CreateIndex
CREATE INDEX "PagamentoDeContaAPagar_contaId_idx" ON "PagamentoDeContaAPagar"("contaId");

-- CreateIndex
CREATE INDEX "PagamentoDeContaAPagar_contaBancariaId_idx" ON "PagamentoDeContaAPagar"("contaBancariaId");

-- CreateIndex
CREATE INDEX "AnexoDeContaAPagar_contaId_idx" ON "AnexoDeContaAPagar"("contaId");

-- CreateIndex
CREATE UNIQUE INDEX "CategoriaDeDespesa_nome_key" ON "CategoriaDeDespesa"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "CartaoDeCredito_nome_key" ON "CartaoDeCredito"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "ParcelaDoPedidoDeCompra_pedidoId_parcela_key" ON "ParcelaDoPedidoDeCompra"("pedidoId", "parcela");

-- AddForeignKey
ALTER TABLE "Fornecedor" ADD CONSTRAINT "Fornecedor_categoriaDeDespesaId_fkey" FOREIGN KEY ("categoriaDeDespesaId") REFERENCES "CategoriaDeDespesa"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContaAPagar" ADD CONSTRAINT "ContaAPagar_fornecedorId_fkey" FOREIGN KEY ("fornecedorId") REFERENCES "Fornecedor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContaAPagar" ADD CONSTRAINT "ContaAPagar_pedidoDeCompraId_fkey" FOREIGN KEY ("pedidoDeCompraId") REFERENCES "PedidoDeCompra"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContaAPagar" ADD CONSTRAINT "ContaAPagar_categoriaId_fkey" FOREIGN KEY ("categoriaId") REFERENCES "CategoriaDeDespesa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContaAPagar" ADD CONSTRAINT "ContaAPagar_cartaoId_fkey" FOREIGN KEY ("cartaoId") REFERENCES "CartaoDeCredito"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContaAPagar" ADD CONSTRAINT "ContaAPagar_faturaId_fkey" FOREIGN KEY ("faturaId") REFERENCES "ContaAPagar"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContaAPagar" ADD CONSTRAINT "ContaAPagar_modeloId_fkey" FOREIGN KEY ("modeloId") REFERENCES "ModeloDeContaMensal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PagamentoDeContaAPagar" ADD CONSTRAINT "PagamentoDeContaAPagar_contaId_fkey" FOREIGN KEY ("contaId") REFERENCES "ContaAPagar"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PagamentoDeContaAPagar" ADD CONSTRAINT "PagamentoDeContaAPagar_contaBancariaId_fkey" FOREIGN KEY ("contaBancariaId") REFERENCES "ContaBancaria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnexoDeContaAPagar" ADD CONSTRAINT "AnexoDeContaAPagar_contaId_fkey" FOREIGN KEY ("contaId") REFERENCES "ContaAPagar"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModeloDeContaMensal" ADD CONSTRAINT "ModeloDeContaMensal_fornecedorId_fkey" FOREIGN KEY ("fornecedorId") REFERENCES "Fornecedor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModeloDeContaMensal" ADD CONSTRAINT "ModeloDeContaMensal_categoriaId_fkey" FOREIGN KEY ("categoriaId") REFERENCES "CategoriaDeDespesa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModeloDeContaMensal" ADD CONSTRAINT "ModeloDeContaMensal_cartaoId_fkey" FOREIGN KEY ("cartaoId") REFERENCES "CartaoDeCredito"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParcelaDoPedidoDeCompra" ADD CONSTRAINT "ParcelaDoPedidoDeCompra_pedidoId_fkey" FOREIGN KEY ("pedidoId") REFERENCES "PedidoDeCompra"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParcelaDoPedidoDeCompra" ADD CONSTRAINT "ParcelaDoPedidoDeCompra_cartaoId_fkey" FOREIGN KEY ("cartaoId") REFERENCES "CartaoDeCredito"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParcelaDoPedidoDeCompra" ADD CONSTRAINT "ParcelaDoPedidoDeCompra_contaBancariaId_fkey" FOREIGN KEY ("contaBancariaId") REFERENCES "ContaBancaria"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- A origem nunca gera a mesma conta duas vezes. Parciais (so o que nao esta cancelado): o Prisma nao os descreve, entao
-- tirar o DROP INDEX deles de todo `migrate diff`.
CREATE UNIQUE INDEX "ContaAPagar_pedido_parcela" ON "ContaAPagar"("pedidoDeCompraId", "parcela") WHERE "origem" IN ('COMPRA', 'SITE') AND "status" <> 'CANCELADA';
CREATE UNIQUE INDEX "ContaAPagar_fatura_do_mes" ON "ContaAPagar"("cartaoId", "mesDaFatura") WHERE "origem" = 'FATURA' AND "status" <> 'CANCELADA';
CREATE UNIQUE INDEX "ContaAPagar_modelo_do_mes" ON "ContaAPagar"("modeloId", "mesDoModelo") WHERE "status" <> 'CANCELADA';
CREATE UNIQUE INDEX "ContaAPagar_recarga" ON "ContaAPagar"("recargaId") WHERE "status" <> 'CANCELADA';
CREATE UNIQUE INDEX "ContaAPagar_bling" ON "ContaAPagar"("blingId") WHERE "status" <> 'CANCELADA';

-- Categorias com id fixo: a conta automatica acha pela id, nao pelo nome, que o dono pode trocar.
INSERT INTO "CategoriaDeDespesa" ("id", "nome", "ordem") VALUES ('mercadoria', 'Mercadoria para revenda', 1);
INSERT INTO "CategoriaDeDespesa" ("id", "nome", "ordem") VALUES ('insumos', 'Insumos e embalagens', 2);
INSERT INTO "CategoriaDeDespesa" ("id", "nome", "ordem") VALUES ('frete', 'Frete de envio', 3);
INSERT INTO "CategoriaDeDespesa" ("id", "nome", "ordem") VALUES ('importacao', 'Importação (frete, despachante, impostos)', 4);
INSERT INTO "CategoriaDeDespesa" ("id", "nome", "ordem") VALUES ('impostos', 'Impostos', 5);
INSERT INTO "CategoriaDeDespesa" ("id", "nome", "ordem") VALUES ('fixas', 'Despesas fixas (aluguel, internet, luz)', 6);
INSERT INTO "CategoriaDeDespesa" ("id", "nome", "ordem") VALUES ('sistemas', 'Sistemas e assinaturas', 7);
INSERT INTO "CategoriaDeDespesa" ("id", "nome", "ordem") VALUES ('servicos', 'Serviços (contador, terceiros)', 8);
INSERT INTO "CategoriaDeDespesa" ("id", "nome", "ordem") VALUES ('taxas', 'Taxas bancárias e do cartão', 9);
INSERT INTO "CategoriaDeDespesa" ("id", "nome", "ordem") VALUES ('retirada', 'Retirada dos sócios', 10);
INSERT INTO "CategoriaDeDespesa" ("id", "nome", "ordem") VALUES ('outras', 'Outras', 11);

INSERT INTO "ConfigDeContasAPagar" ("id") VALUES ('pagar');
