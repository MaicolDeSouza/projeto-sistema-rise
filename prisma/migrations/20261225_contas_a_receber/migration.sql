-- Contas a receber (spec 2026-12-25). So aditiva. Os DROP INDEX que o `migrate diff` propoe (indices que so existem no
-- SQL) foram tirados.

-- CreateEnum
CREATE TYPE "TipoDeConta" AS ENUM ('RECEBER', 'PAGAR');

-- CreateEnum
CREATE TYPE "OrigemDaConta" AS ENUM ('VENDA', 'MANUAL');

-- CreateEnum
CREATE TYPE "GrupoDaConta" AS ENUM ('A_PRAZO', 'MERCADO_LIVRE', 'LOJA_INTEGRADA', 'OUTRO');

-- CreateEnum
CREATE TYPE "StatusDaConta" AS ENUM ('ABERTA', 'PARCIAL', 'QUITADA', 'CANCELADA');

-- CreateEnum
CREATE TYPE "TipoDeAnexoDeConta" AS ENUM ('BOLETO', 'COMPROVANTE', 'OUTRO');

-- CreateTable
CREATE TABLE "ContaFinanceira" (
    "id" TEXT NOT NULL,
    "numero" SERIAL NOT NULL,
    "tipo" "TipoDeConta" NOT NULL,
    "origem" "OrigemDaConta" NOT NULL,
    "grupo" "GrupoDaConta" NOT NULL,
    "pedidoId" TEXT,
    "parcela" INTEGER NOT NULL DEFAULT 1,
    "parcelas" INTEGER NOT NULL DEFAULT 1,
    "clienteId" TEXT,
    "nomeDaPessoa" TEXT NOT NULL,
    "descricao" TEXT,
    "valor" DECIMAL(12,2) NOT NULL,
    "valorBaixado" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "vencimento" DATE NOT NULL,
    "vencimentoOriginal" DATE NOT NULL,
    "forma" TEXT,
    "status" "StatusDaConta" NOT NULL DEFAULT 'ABERTA',
    "quitadaEm" TIMESTAMP(3),
    "observacoes" TEXT,
    "documento" TEXT,
    "canceladaAMao" BOOLEAN NOT NULL DEFAULT false,
    "motivoDoCancelamento" TEXT,
    "editadaAMao" BOOLEAN NOT NULL DEFAULT false,
    "aviso" JSONB,
    "proximoContato" DATE,
    "criadoPor" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContaFinanceira_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BaixaDeConta" (
    "id" TEXT NOT NULL,
    "contaId" TEXT NOT NULL,
    "valor" DECIMAL(12,2) NOT NULL,
    "data" DATE NOT NULL,
    "forma" TEXT,
    "contaBancariaId" TEXT,
    "automatica" BOOLEAN NOT NULL DEFAULT false,
    "observacao" TEXT,
    "criadoPor" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "desfeitaEm" TIMESTAMP(3),
    "desfeitaPor" TEXT,

    CONSTRAINT "BaixaDeConta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnexoDeConta" (
    "id" TEXT NOT NULL,
    "contaId" TEXT NOT NULL,
    "tipo" "TipoDeAnexoDeConta" NOT NULL,
    "arquivo" TEXT NOT NULL,
    "nomeOriginal" TEXT NOT NULL,
    "enviadoPor" TEXT,
    "enviadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnexoDeConta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CobrancaDeConta" (
    "id" TEXT NOT NULL,
    "contaId" TEXT NOT NULL,
    "em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "quem" TEXT,
    "texto" TEXT NOT NULL,
    "proximoContato" DATE,

    CONSTRAINT "CobrancaDeConta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContaBancaria" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "ativa" BOOLEAN NOT NULL DEFAULT true,
    "ordem" INTEGER NOT NULL,

    CONSTRAINT "ContaBancaria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConfigFinanceira" (
    "id" TEXT NOT NULL DEFAULT 'financeiro',
    "repasseLI" JSONB NOT NULL DEFAULT '{}',
    "telegramHora" INTEGER NOT NULL DEFAULT 8,
    "desde" DATE,

    CONSTRAINT "ConfigFinanceira_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ContaFinanceira_numero_key" ON "ContaFinanceira"("numero");

-- CreateIndex
CREATE INDEX "ContaFinanceira_tipo_status_vencimento_idx" ON "ContaFinanceira"("tipo", "status", "vencimento");

-- CreateIndex
CREATE INDEX "ContaFinanceira_clienteId_idx" ON "ContaFinanceira"("clienteId");

-- CreateIndex
CREATE INDEX "ContaFinanceira_pedidoId_idx" ON "ContaFinanceira"("pedidoId");

-- CreateIndex
CREATE INDEX "BaixaDeConta_contaId_idx" ON "BaixaDeConta"("contaId");

-- CreateIndex
CREATE INDEX "BaixaDeConta_contaBancariaId_idx" ON "BaixaDeConta"("contaBancariaId");

-- CreateIndex
CREATE INDEX "AnexoDeConta_contaId_idx" ON "AnexoDeConta"("contaId");

-- CreateIndex
CREATE INDEX "CobrancaDeConta_contaId_idx" ON "CobrancaDeConta"("contaId");

-- CreateIndex
CREATE UNIQUE INDEX "ContaBancaria_nome_key" ON "ContaBancaria"("nome");

-- AddForeignKey
ALTER TABLE "ContaFinanceira" ADD CONSTRAINT "ContaFinanceira_pedidoId_fkey" FOREIGN KEY ("pedidoId") REFERENCES "PedidoDeVenda"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContaFinanceira" ADD CONSTRAINT "ContaFinanceira_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "Cliente"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BaixaDeConta" ADD CONSTRAINT "BaixaDeConta_contaId_fkey" FOREIGN KEY ("contaId") REFERENCES "ContaFinanceira"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BaixaDeConta" ADD CONSTRAINT "BaixaDeConta_contaBancariaId_fkey" FOREIGN KEY ("contaBancariaId") REFERENCES "ContaBancaria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnexoDeConta" ADD CONSTRAINT "AnexoDeConta_contaId_fkey" FOREIGN KEY ("contaId") REFERENCES "ContaFinanceira"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CobrancaDeConta" ADD CONSTRAINT "CobrancaDeConta_contaId_fkey" FOREIGN KEY ("contaId") REFERENCES "ContaFinanceira"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A mesma venda nunca gera a mesma parcela duas vezes. Parcial (so venda, so o que nao esta cancelado): o Prisma nao o
-- descreve, entao tirar o DROP INDEX dele de todo `migrate diff`.
CREATE UNIQUE INDEX "ContaFinanceira_venda_parcela" ON "ContaFinanceira"("pedidoId", "parcela") WHERE "origem" = 'VENDA' AND "status" <> 'CANCELADA';

-- Onde o dinheiro entra (editavel na tela). Ids fixos para o codigo nao depender de um cuid sorteado.
INSERT INTO "ContaBancaria" ("id", "nome", "ordem") VALUES ('banrisul', 'Banrisul', 1);
INSERT INTO "ContaBancaria" ("id", "nome", "ordem") VALUES ('nubank', 'Nubank', 2);
INSERT INTO "ContaBancaria" ("id", "nome", "ordem") VALUES ('mercado-pago', 'Mercado Pago', 3);
INSERT INTO "ContaBancaria" ("id", "nome", "ordem") VALUES ('caixa', 'Caixa', 4);

INSERT INTO "ConfigFinanceira" ("id") VALUES ('financeiro');
