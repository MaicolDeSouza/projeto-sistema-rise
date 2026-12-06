-- CreateEnum
CREATE TYPE "ComoVaiAVenda" AS ENUM ('TRANSPORTADORA', 'MOTOBOY', 'RETIRADA');



-- AlterTable
ALTER TABLE "ConferenciaDeVenda" ADD COLUMN     "chaveDaEtiquetaRise" TEXT,
ADD COLUMN     "comoVai" "ComoVaiAVenda",
ADD COLUMN     "comoVaiPor" TEXT,
ADD COLUMN     "emailDaNotaEm" TIMESTAMP(3),
ADD COLUMN     "emailDaNotaProximaEm" TIMESTAMP(3),
ADD COLUMN     "emailDaNotaResultado" TEXT,
ADD COLUMN     "emailDaNotaTentativas" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "etiquetaImpressaEm" TIMESTAMP(3),
ADD COLUMN     "etiquetaImpressaPor" TEXT,
ADD COLUMN     "etiquetaManual" JSONB,
ADD COLUMN     "notaArquivos" JSONB,
ADD COLUMN     "notaEm" TIMESTAMP(3),
ADD COLUMN     "notaEmissaoEm" TIMESTAMP(3),
ADD COLUMN     "notaErro" TEXT,
ADD COLUMN     "notaImpressaEm" TIMESTAMP(3),
ADD COLUMN     "notaImpressaPor" TEXT,
ADD COLUMN     "notaIncerta" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "notaOrigem" TEXT,
ADD COLUMN     "notaPor" TEXT;

