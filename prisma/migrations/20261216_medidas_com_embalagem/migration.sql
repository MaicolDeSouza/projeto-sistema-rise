-- Peso e medidas do produto COM embalagem (pedido do dono em 09/12/2026), para o Estudo de importacao: o item que tem
-- essa medida entra na conta sem os % de embalagem e de acomodacao. Feita a mao (sem os DropIndex dos indices que vivem
-- fora do schema). Tudo nulo/falso: nenhum produto nem estudo gravado muda.

-- AlterTable
ALTER TABLE "Produto" ADD COLUMN "pesoEmbaladoKg" DECIMAL(10,3),
ADD COLUMN "alturaEmbaladaCm" DECIMAL(10,2),
ADD COLUMN "larguraEmbaladaCm" DECIMAL(10,2),
ADD COLUMN "comprimentoEmbaladoCm" DECIMAL(10,2);

-- AlterTable
ALTER TABLE "ItemEstudoImportacao" ADD COLUMN "pesoEmbalado" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "volumeEmbalado" BOOLEAN NOT NULL DEFAULT false;
