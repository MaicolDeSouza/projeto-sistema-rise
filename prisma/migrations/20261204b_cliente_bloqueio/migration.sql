-- Pos-venda (04/12/2026): o id do comprador no Mercado Livre e o bloqueio do cliente.
-- AlterTable
ALTER TABLE "Cliente" ADD COLUMN     "bloqueadoEm" TIMESTAMP(3),
ADD COLUMN     "bloqueadoPor" TEXT,
ADD COLUMN     "bloqueioMl" TEXT,
ADD COLUMN     "mlCompradorId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Cliente_mlCompradorId_key" ON "Cliente"("mlCompradorId");
