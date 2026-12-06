-- Registro de atividades (06/12/2026). Gerada pelo migrate diff; tiradas as linhas que apagavam os indices
-- feitos a mao (ProdutoColetado_buscaTexto_trgm e ProdutoColetado_coletadoEm_idx), ver CLAUDE.md "BUSCA AMPLA".
-- CreateTable
CREATE TABLE "Atividade" (
    "id" TEXT NOT NULL,
    "quando" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "login" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "origem" TEXT NOT NULL,
    "acao" TEXT NOT NULL,
    "resultado" TEXT NOT NULL,
    "mensagem" TEXT,
    "alvoTipo" TEXT,
    "alvoId" TEXT,
    "alvoCodigo" TEXT,
    "relacionados" TEXT[],
    "resumo" TEXT NOT NULL,
    "antes" JSONB,
    "depois" JSONB,

    CONSTRAINT "Atividade_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Atividade_relacionados_idx" ON "Atividade" USING GIN ("relacionados");

-- CreateIndex
CREATE INDEX "Atividade_login_quando_idx" ON "Atividade"("login", "quando");

-- CreateIndex
CREATE INDEX "Atividade_quando_idx" ON "Atividade"("quando");

