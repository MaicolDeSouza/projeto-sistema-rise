-- Ferias da loja (06/12/2026): a configuracao (datas e o que cada canal faz) e o que foi aplicado em cada anuncio do
-- Mercado Livre e em cada produto da Loja Integrada, para a volta devolver exatamente o que havia antes.
ALTER TABLE "ConfigCanal" ADD COLUMN "ferias" JSONB;

CREATE TABLE "FeriasDoAnuncioML" (
    "itemId" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "sku" TEXT,
    "prazoOriginal" INTEGER,
    "prazoAplicado" INTEGER,
    "conferidoEm" TIMESTAMP(3),
    "erro" TEXT,
    "tentativas" INTEGER NOT NULL DEFAULT 0,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeriasDoAnuncioML_pkey" PRIMARY KEY ("itemId")
);

CREATE TABLE "FeriasDoProdutoLI" (
    "idExterno" TEXT NOT NULL,
    "sku" TEXT,
    "nome" TEXT NOT NULL,
    "sobConsultaOriginal" BOOLEAN NOT NULL,
    "bloqueado" BOOLEAN NOT NULL DEFAULT false,
    "conferidoEm" TIMESTAMP(3),
    "erro" TEXT,
    "tentativas" INTEGER NOT NULL DEFAULT 0,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeriasDoProdutoLI_pkey" PRIMARY KEY ("idExterno")
);
