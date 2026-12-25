-- Pago por parcela, comprovante da parcela e "Sem NF" (pedidos do dono em 25/12/2026).
ALTER TABLE "AnexoDaVenda" ADD COLUMN "parcela" INTEGER;
ALTER TABLE "RascunhoDeVenda" ADD COLUMN "parcelasPagas" JSONB;
ALTER TABLE "RascunhoDeVenda" ADD COLUMN "semNf" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "RascunhoDeVenda" DROP COLUMN "pago";
