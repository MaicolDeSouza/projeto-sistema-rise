-- Insumos (spec 2026-12-03-insumos-design.md): o material da operacao (saquinho zip, etiqueta, ribbon, caixa de envio) vira
-- um Produto com a chave `insumo`, e cada baixa automatica fica em ConsumoDeInsumo com chave unica. Aditiva.
-- O `migrate diff` propos apagar dois indices da busca (ProdutoColetado_buscaTexto_trgm e _coletadoEm_idx), feitos a mao
-- em migrations anteriores: essas linhas foram tiradas.

-- CreateEnum
CREATE TYPE "TipoDeInsumo" AS ENUM ('SAQUINHO_ZIP', 'ETIQUETA_DE_ESTOQUE', 'RIBBON', 'ETIQUETA_DE_ENVIO', 'CAIXA_DE_ENVIO', 'OUTRO');

-- AlterTable
ALTER TABLE "CaixaDeEnvio" ADD COLUMN     "insumoId" TEXT;

-- AlterTable
ALTER TABLE "Produto" ADD COLUMN     "insumo" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "insumoAlturaCm" DECIMAL(10,2),
ADD COLUMN     "insumoDesde" TIMESTAMP(3),
ADD COLUMN     "insumoLarguraCm" DECIMAL(10,2),
ADD COLUMN     "insumoRendimento" INTEGER,
ADD COLUMN     "insumoTipo" "TipoDeInsumo",
ADD COLUMN     "insumoUsado" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "saquinhoId" TEXT;

-- AlterTable
ALTER TABLE "Saquinho" ADD COLUMN     "insumoId" TEXT;

-- CreateTable
CREATE TABLE "ConsumoDeInsumo" (
    "id" TEXT NOT NULL,
    "chave" TEXT NOT NULL,
    "produtoId" TEXT,
    "sku" TEXT NOT NULL,
    "origem" TEXT NOT NULL,
    "pedido" INTEGER NOT NULL,
    "baixado" INTEGER NOT NULL,
    "usadoAntes" INTEGER,
    "movimentoId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "devolvidoEm" TIMESTAMP(3),

    CONSTRAINT "ConsumoDeInsumo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ConsumoDeInsumo_chave_key" ON "ConsumoDeInsumo"("chave");

-- CreateIndex
CREATE INDEX "ConsumoDeInsumo_produtoId_criadoEm_idx" ON "ConsumoDeInsumo"("produtoId", "criadoEm");

-- CreateIndex
CREATE UNIQUE INDEX "CaixaDeEnvio_insumoId_key" ON "CaixaDeEnvio"("insumoId");

-- AddForeignKey
ALTER TABLE "Produto" ADD CONSTRAINT "Produto_saquinhoId_fkey" FOREIGN KEY ("saquinhoId") REFERENCES "Produto"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaixaDeEnvio" ADD CONSTRAINT "CaixaDeEnvio_insumoId_fkey" FOREIGN KEY ("insumoId") REFERENCES "Produto"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Saquinho" ADD CONSTRAINT "Saquinho_insumoId_fkey" FOREIGN KEY ("insumoId") REFERENCES "Produto"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsumoDeInsumo" ADD CONSTRAINT "ConsumoDeInsumo_produtoId_fkey" FOREIGN KEY ("produtoId") REFERENCES "Produto"("id") ON DELETE SET NULL ON UPDATE CASCADE;
