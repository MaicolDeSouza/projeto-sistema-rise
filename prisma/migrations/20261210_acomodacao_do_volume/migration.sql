-- Estudo de importacao: % de acomodacao do volume (peca nua -> saquinho, caixa e folga), separado do % de embalagem,
-- que fica so para o peso. Nasce em 250% (3,5 vezes a medida das pecas) tambem nos estudos que ja existem.
-- Feita a mao (sem os DropIndex de indices que vivem fora do schema).
ALTER TABLE "EstudoImportacao" ADD COLUMN "percentualAcomodacao" DECIMAL(7,4) NOT NULL DEFAULT 2.5;
