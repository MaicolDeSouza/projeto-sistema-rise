-- Conferencia de vendas, entrega 3a: quando a rotina do worker (ou o botao) leu a venda por ultimo a procura da nota emitida
-- fora do Rise. Serve para a fila girar: a venda lida ha mais tempo (ou nunca lida) vai primeiro.
-- Feita a mao (sem os DropIndex de indices que vivem fora do schema).
ALTER TABLE "ConferenciaDeVenda" ADD COLUMN "notaBuscadaEm" TIMESTAMP(3);
