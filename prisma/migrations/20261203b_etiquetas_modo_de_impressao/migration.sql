-- Etiquetas: modo de impressao (ribbon ou termica direta), contraste e velocidade (03/12/2026, pedido do dono ao trocar
-- para uma impressora de ribbon). Aditiva: tres colunas novas na linha unica de ConfigDeEtiquetas.
ALTER TABLE "ConfigDeEtiquetas" ADD COLUMN "modoDeImpressao" TEXT NOT NULL DEFAULT 'RIBBON';
ALTER TABLE "ConfigDeEtiquetas" ADD COLUMN "contraste" INTEGER;
ALTER TABLE "ConfigDeEtiquetas" ADD COLUMN "velocidade" INTEGER;
