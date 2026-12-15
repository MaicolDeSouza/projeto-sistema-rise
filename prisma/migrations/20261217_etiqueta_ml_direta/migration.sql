-- Etiqueta do Mercado Livre impressa direto pelo Rise (pedido do dono em 15/12/2026): a fila de impressao ganha os
-- trabalhos da etiqueta 10x15 do ML e a configuracao ganha a impressora dela (a de estoque continua a mesma).
-- Feita a mao (sem os DropIndex dos indices que vivem fora do schema). Nada do que existe muda: a impressora do ML
-- nasce vazia, e sem ela o Imprimir etiqueta continua abrindo o PDF.

-- AlterEnum
ALTER TYPE "TipoDoTrabalho" ADD VALUE 'ETIQUETA_ML';
ALTER TYPE "TipoDoTrabalho" ADD VALUE 'TESTE_ML';

-- AlterTable
-- Sem chave estrangeira de proposito: o trabalho e registro de impressao e sobrevive a conferencia.
ALTER TABLE "TrabalhoDeImpressao" ADD COLUMN "conferenciaId" TEXT;

-- CreateIndex
CREATE INDEX "TrabalhoDeImpressao_conferenciaId_criadoEm_idx" ON "TrabalhoDeImpressao"("conferenciaId", "criadoEm");

-- Fora do schema (o Prisma nao descreve indice parcial): uma venda nunca tem dois trabalhos vivos, entao dois
-- cliques ao mesmo tempo no Imprimir etiqueta gravam um so e a etiqueta nao sai em dobro.
CREATE UNIQUE INDEX "TrabalhoDeImpressao_conferencia_viva_key" ON "TrabalhoDeImpressao"("conferenciaId")
  WHERE "conferenciaId" IS NOT NULL AND "situacao" IN ('PENDENTE', 'IMPRIMINDO');

-- AlterTable
ALTER TABLE "ConfigDeEtiquetas" ADD COLUMN "impressoraML" TEXT,
ADD COLUMN "linguagemML" "LinguagemDaImpressora" NOT NULL DEFAULT 'TSPL',
ADD COLUMN "contrasteML" INTEGER DEFAULT 12,
ADD COLUMN "velocidadeML" INTEGER DEFAULT 3;
