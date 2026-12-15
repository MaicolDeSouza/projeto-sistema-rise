# Etiqueta do ML impressa direto pelo Rise: plano de implementação (Entrega 1)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o botão Imprimir etiqueta da venda do Mercado Livre manda a etiqueta 10x15 direto para a impressora do ML pela fila de impressão, sem abrir o PDF.

**Architecture:** o Rise baixa o PDF do ML como hoje, converte cada página numa imagem de 800x1200 pontos, gera os bytes na linguagem da impressora e grava um trabalho `ETIQUETA_ML` em `TrabalhoDeImpressao` com o nome da fila do Windows. O programa do PC não muda. A conferência só é marcada "impressa" quando o programa devolve o resultado.

**Tech Stack:** Next.js (ações de servidor), Prisma/Postgres, `pdf-parse` v2 (`getScreenshot`), `sharp`, `pdfkit`; tudo já instalado e em `serverExternalPackages`.

**Spec:** `docs/superpowers/specs/2026-12-15-etiqueta-ml-impressao-direta-design.md` (seções 6, 9 e 11).

**Alcance deste plano:** só a Entrega 1. A Entrega 2 é o roteiro no fim (operação na VPS com o dono, sem código). A Entrega 3 (lote) ganha plano próprio depois da 1ª nota real, porque os tempos de espera dela dependem do que for medido.

## Global Constraints

- JavaScript sem TypeScript; identificadores e comentários em português sem acento; texto de tela com acento.
- Constantes da etiqueta: 800 x 1200 pontos, corte de preto 228, 100 x 150 mm, vão 3 mm, 1 coluna, margem 0, no máximo 4 páginas.
- Configuração nasce com impressora do ML vazia ("Nenhuma"), linguagem TSPL, contraste 12, velocidade 3.
- Etiqueta do ML (e teste 10x15) parada mais de 2 min na fila vira FALHOU com "O programa do PC não pegou a etiqueta em 2 minutos."
- O Rise nunca reimprime sozinho; uma venda nunca tem dois trabalhos do ML na fila ou imprimindo.
- A impressão direta não desconta insumo nenhum.
- Nada muda na `ConfigDeEtiquetas` de estoque (Elgin), no programa do PC nem na rota do PDF.
- Commits só dos caminhos desta entrega (`git commit -- <caminhos>`); o working tree tem arquivos de outras sessões.
- Sem deploy nem push sem o ok do dono.

## Review Focus

1. **Dois cliques ao mesmo tempo na mesma venda** → um trabalho só (índice único parcial; Task 3).
2. **PDF do ML em A4 ou deitado** → recusa com as medidas, nunca imprime encolhido (Task 2).
3. **Programa do PC cai depois do clique** → a etiqueta não sai quando ele voltar, e a venda pode imprimir de novo depois dos 2 min (Task 3).
4. **Programa responde depois de virar SEM_CONFIRMACAO** → a conferência é marcada mesmo assim (Task 3).
5. **Página que sai em branco** (PDF que o desenho não conseguiu ler) → recusa, não gasta etiqueta (Task 2).

---

### Task 1: Banco

**Files:**
- Create: `prisma/migrations/20261217_etiqueta_ml_direta/migration.sql`
- Modify: `prisma/schema.prisma` (`TipoDoTrabalho`, `TrabalhoDeImpressao`, `ConfigDeEtiquetas`)

**Interfaces:**
- Produces: enum `TipoDoTrabalho` com `ETIQUETA_ML` e `TESTE_ML`; `TrabalhoDeImpressao.conferenciaId String?`; `ConfigDeEtiquetas.impressoraML String?`, `linguagemML LinguagemDaImpressora @default(TSPL)`, `contrasteML Int? @default(12)`, `velocidadeML Int? @default(3)`.

- [ ] **Step 1: Escrever a migration à mão** (como as vizinhas, sem os DropIndex dos índices fora do schema):

```sql
ALTER TYPE "TipoDoTrabalho" ADD VALUE 'ETIQUETA_ML';
ALTER TYPE "TipoDoTrabalho" ADD VALUE 'TESTE_ML';

ALTER TABLE "TrabalhoDeImpressao" ADD COLUMN "conferenciaId" TEXT;
CREATE INDEX "TrabalhoDeImpressao_conferenciaId_criadoEm_idx" ON "TrabalhoDeImpressao"("conferenciaId", "criadoEm");
-- Fora do schema: uma venda nunca tem dois trabalhos vivos (dois cliques ao mesmo tempo gravam um so).
CREATE UNIQUE INDEX "TrabalhoDeImpressao_conferencia_viva_key" ON "TrabalhoDeImpressao"("conferenciaId")
  WHERE "conferenciaId" IS NOT NULL AND "situacao" IN ('PENDENTE', 'IMPRIMINDO');

ALTER TABLE "ConfigDeEtiquetas" ADD COLUMN "impressoraML" TEXT,
ADD COLUMN "linguagemML" "LinguagemDaImpressora" NOT NULL DEFAULT 'TSPL',
ADD COLUMN "contrasteML" INTEGER DEFAULT 12,
ADD COLUMN "velocidadeML" INTEGER DEFAULT 3;
```

  Sem chave estrangeira em `conferenciaId` de propósito: o trabalho é registro de impressão e sobrevive à conferência.

- [ ] **Step 2: Espelhar no `schema.prisma`** (os campos e o `@@index([conferenciaId, criadoEm])`; o índice único parcial fica só no SQL, com um comentário `///` dizendo isso).
- [ ] **Step 3: Aplicar e gerar.** Run: `npx prisma migrate deploy && npx prisma generate`. Expected: a migration aplicada e o client gerado sem erro.
- [ ] **Step 4: Commit** dos dois caminhos.

### Task 2: Conversão do PDF em etiqueta 10x15

**Files:**
- Create: `src/lib/etiquetas/etiqueta10x15.js`
- Test: `scripts/teste-etiquetas.js` (bloco puro novo, antes do bloco com banco)

**Interfaces:**
- Produces:
  - `PONTOS_10X15 = { largura: 800, altura: 1200 }`, `CORTE_DE_PRETO = 228`, `MAXIMO_DE_PAGINAS = 4`, `MEDIDAS_10X15 = { larguraMm: 100, alturaMm: 150, colunas: 1, margemLateralMm: 0, espacoEntreColunasMm: 0, vaoMm: 3 }`
  - `linhaDaImagem(cinza: Buffer, largura: number, altura: number, corte = CORTE_DE_PRETO) → { largura, altura, bits: Buffer }` (1 = preto; um byte de `cinza` por ponto)
  - `linhasDoPdf(pdf: Buffer|Uint8Array) → Promise<{ ok: true, linhas: Array<{largura, altura, bits}> } | { ok: false, motivo: "ILEGIVEL" } | { ok: false, motivo: "PAGINAS", paginas: number } | { ok: false, motivo: "FORA_DE_10X15", larguraMm: number, alturaMm: number } | { ok: false, motivo: "EM_BRANCO" }>`
  - `bytesDaEtiqueta10x15(linhas, { linguagem, contraste = null, velocidade = null }) → Buffer`
  - `pdfDeTeste10x15() → Promise<Buffer>`

- [ ] **Step 1: Testes (falhando).** No bloco novo "Etiqueta 10x15 (pura)":

```js
conferir("10x15: corte 228", [...linhaDaImagem(Buffer.from([0, 200, 227, 228, 255, 255, 255, 255]), 8, 1).bits], [0b11100000]);
const teste = await pdfDeTeste10x15();
conferir("10x15: teste e PDF", teste.subarray(0, 4).toString("latin1"), "%PDF");
const lido = await linhasDoPdf(teste);
conferir("10x15: uma linha de 800x1200", [lido.ok, lido.linhas?.length, lido.linhas?.[0].largura, lido.linhas?.[0].altura, lido.linhas?.[0].bits.length], [true, 1, 800, 1200, 120000]);
conferir("10x15: tem preto e nao e tudo preto", pretos(lido.linhas[0].bits) > 20000 && pretos(lido.linhas[0].bits) < 480000, true);
conferir("10x15: A4 recusado com as medidas", await linhasDoPdf(await pdfDe([[595.28, 841.89]])), { ok: false, motivo: "FORA_DE_10X15", larguraMm: 210, alturaMm: 297 });
conferir("10x15: deitado recusado", (await linhasDoPdf(await pdfDe([[425.2, 283.46]]))).motivo, "FORA_DE_10X15");
conferir("10x15: 5 paginas recusadas", await linhasDoPdf(await pdfDe(Array(5).fill([283.46, 425.2]))), { ok: false, motivo: "PAGINAS", paginas: 5 });
conferir("10x15: 2 paginas, 2 linhas", (await linhasDoPdf(await pdfDe(Array(2).fill([283.46, 425.2])))).linhas?.length, 2);
conferir("10x15: pagina em branco recusada", (await linhasDoPdf(await pdfDe([[283.46, 425.2]], { emBranco: true }))).motivo, "EM_BRANCO");
conferir("10x15: lixo recusado", await linhasDoPdf(Buffer.from("nao e pdf")), { ok: false, motivo: "ILEGIVEL" });
const tspl = bytesDaEtiqueta10x15(lido.linhas, { linguagem: "TSPL", contraste: 12, velocidade: 3 });
conferir("10x15: cabecalho TSPL", tspl.subarray(0, 52).toString("latin1"), "SIZE 100 mm,150 mm\r\nGAP 3 mm,0 mm\r\nDENSITY 12\r\nSPEED 3\r\n");
conferir("10x15: um BITMAP por pagina", tspl.toString("latin1").split("BITMAP 0,0,100,1200,0,").length - 1, 1);
conferir("10x15: ZPL comeca em ^XA", bytesDaEtiqueta10x15(lido.linhas, { linguagem: "ZPL" }).toString("latin1").includes("^XA"), true);
```

  `pretos(bits)` conta os bits ligados; `pdfDe(paginas, { emBranco })` é um ajudante do teste com `pdfkit` (uma página por tamanho em pontos, com um retângulo preto de 20 mm e um texto, ou nada quando `emBranco`).

- [ ] **Step 2:** Run: `npm run teste:etiquetas`. Expected: FALHA nas linhas "10x15" (módulo não existe).
- [ ] **Step 3: Implementar.**
  - `linhasDoPdf`: `new PDFParse({ data })`, `getScreenshot({ desiredWidth: 800, imageDataUrl: false, imageBuffer: true })`, `destroy()` num `finally`; qualquer exceção ou zero páginas → `ILEGIVEL`. Mais de 4 páginas → `PAGINAS` (antes de converter). O tamanho da página em mm vem de `width / scale` e `height / scale` (pontos) × 25,4 ÷ 72, arredondado; proporção altura ÷ largura fora de 1,425 a 1,575 → `FORA_DE_10X15`. Cada página: `sharp(...).flatten({ background: "#ffffff" }).resize(800, 1200, { fit: "contain", background: "#ffffff" }).grayscale().raw()`, lendo o primeiro canal de cada ponto. Página sem nenhum ponto preto → `EM_BRANCO`.
  - `bytesDaEtiqueta10x15` = `bytesDaLinguagem(linguagem, linhas, MEDIDAS_10X15, { contraste, velocidade })` (sem `modo`).
  - `pdfDeTeste10x15`: página de 100 x 150 mm sem margem; moldura a 3 mm da borda; título "TESTE 10x15 - RISE"; um endereço de exemplo em 11, 10, 8, 7 e 6 pt dizendo o tamanho de cada linha; um bloco de barras verticais de larguras variadas; uma régua em mm na base.
- [ ] **Step 4:** Run: `npm run teste:etiquetas`. Expected: todas "ok", "0 falhas".
- [ ] **Step 5: Commit.**

### Task 3: Fila (enfileirar, vencer, marcar a conferência, cancelar)

**Files:**
- Modify: `src/lib/etiquetas/config.js`, `src/lib/etiquetas/fila.js`, `src/lib/insumos/gatilhos.js`
- Test: `scripts/teste-etiquetas.js` (bloco com banco)

**Interfaces:**
- Consumes: Task 1 (colunas) e Task 2 (`linhasDoPdf`, `bytesDaEtiqueta10x15`, `pdfDeTeste10x15`).
- Produces:
  - `config.js`: `impressaoMLDaConfig(config) → { impressora: string|null, linguagem: "TSPL"|"ZPL", contraste: number|null, velocidade: number|null }`; `salvarConfigDeEtiquetas(dados)` passa a aceitar `impressoraML`, `linguagemML`, `contrasteML`, `velocidadeML` (só grava os quatro quando `dados.linguagemML !== undefined`, para quem chama sem eles não apagar nada).
  - `fila.js`:
    - `MENSAGENS_DA_ETIQUETA_10X15 = { semImpressora: "Escolha a impressora da etiqueta do Mercado Livre em Configurações › Etiquetas.", venceu: "O programa do PC não pegou a etiqueta em 2 minutos.", cancelado: "Cancelado." }`
    - `enfileirarEtiqueta10x15({ tipo, linhas, conferenciaId = null, pedidoPor = null }, agora = new Date()) → Promise<{ ok: true, trabalhoId: string, jaNaFila: boolean } | { ok: false, erro: string }>`
    - `enfileirarTesteML({ pedidoPor = null }) → mesmo retorno`
    - `vencerEtiquetasParadas(agora) → Promise<number>`
    - `estadoDaEtiquetaDaConferencia(conferenciaId, agora = new Date()) → Promise<{ situacao, erro, criadoEm } | null>` (o último `ETIQUETA_ML` dela)
    - `cancelarEtiquetaDaConferencia(conferenciaId) → Promise<{ ok: true, cancelado: boolean }>`

- [ ] **Step 1: Testes (falhando)**, com uma conferência ZZ-ETQ de apoio (pedido e conferência mínimos, apagados no `limparEtiquetas`) e a `ConfigDeEtiquetas` devolvida no fim:
  - sem `impressoraML` → `{ ok: false, erro: MENSAGENS.semImpressora }` e nenhum trabalho criado;
  - com `impressoraML: "ZZ-ETQ ML"` → trabalho `ETIQUETA_ML`, `impressora: "ZZ-ETQ ML"`, `linguagem: "TSPL"`, `conferenciaId` e `pedidoPor: "ana"` gravados, bytes começando por `SIZE 100 mm,150 mm`;
  - segundo `enfileirar` da mesma conferência → mesmo `trabalhoId`, `jaNaFila: true`, 1 linha no banco; **dois ao mesmo tempo** (`Promise.all`) → 1 linha no banco e os dois com `ok: true`;
  - `registrarResultado(id, { ok: true })` → conferência com `etiquetaImpressaPor: "ana"` e `etiquetaImpressaEm` preenchido; o gatilho injetado (`aoImprimir` de verdade com `consumir` espião) não consome nada; repetir a impressão não troca quem nem quando;
  - `registrarResultado` de um trabalho já SEM_CONFIRMACAO com `ok: true` → marca a conferência;
  - `registrarResultado` com `conferenciaId` de uma conferência que não existe → `{ ok: true }`, sem lançar;
  - `{ ok: false, erro: "sem papel" }` → FALHOU, conferência sem marca, e um novo `enfileirar` cria outro trabalho;
  - trabalho `ETIQUETA_ML` PENDENTE criado há 3 min → `pegarProximoTrabalho(agora)` devolve `null` e ele fica FALHOU com `MENSAGENS.venceu` e sem bytes; um SAQUINHOS de 3 min continua sendo pego;
  - o vencido não segura a venda: `enfileirar` depois dele cria um trabalho novo;
  - `cancelarEtiquetaDaConferencia` com PENDENTE → `cancelado: true`, FALHOU "Cancelado."; com IMPRIMINDO → `cancelado: false` e nada muda;
  - `estadoDaEtiquetaDaConferencia` devolve o mais novo; sem trabalho, `null`;
  - `enfileirarTesteML` → tipo `TESTE_ML`, sem `conferenciaId`, e o resultado ok não consome insumo;
  - `salvarConfigDeEtiquetas`: grava os quatro campos; contraste 16 em TSPL e velocidade 7 recusados no campo certo; `impressoraML` igual a `impressora` → `erros.impressoraML = "Escolha impressoras diferentes para o estoque e para o Mercado Livre."`; chamada sem os campos do ML não os altera.
- [ ] **Step 2:** Run: `npm run teste:etiquetas`. Expected: FALHA nas linhas novas.
- [ ] **Step 3: Implementar.** `enfileirar` chama `vencerEtiquetasParadas` antes; cria o trabalho e, no erro de chave única (`P2002`), devolve o trabalho vivo da conferência com `jaNaFila: true`. `pegarProximoTrabalho` e `estadoDaEtiquetaDaConferencia` chamam `vencerEtiquetasParadas` antes. `registrarResultado` lê também `conferenciaId` e `pedidoPor` e marca com `updateMany({ where: { id, etiquetaImpressaEm: null } })`. `aoImprimir` sai logo no começo para `ETIQUETA_ML` e `TESTE_ML`.
- [ ] **Step 4:** Run: `npm run teste:etiquetas` e `npm run teste:insumos`. Expected: "0 falhas" nos dois.
- [ ] **Step 5: Commit.**

### Task 4: Configurações › Etiquetas (bloco do ML e teste 10x15)

**Files:**
- Modify: `src/app/configuracoes/etiquetas/acoes.js`, `src/app/configuracoes/etiquetas/page.jsx`, `src/components/etiquetas/FormularioDeEtiquetas.jsx`, `src/components/etiquetas/BotaoImprimirTeste.jsx`

**Interfaces:**
- Consumes: Task 3 (`enfileirarTesteML`, `salvarConfigDeEtiquetas`).
- Produces: `imprimirTesteMLAcao() → { ok, trabalhoId?, erro?, conectada }`; `BotaoImprimirTeste` com as propriedades `acao` (padrão `imprimirTesteAcao`), `rotulo` (padrão "Imprimir teste"), `dica` e `peso` ("principal" | "secundario").

- [ ] **Step 1:** Ação `imprimirTesteMLAcao` (acesso `tela.configuracoes.etiquetas`, `editar`), no molde da `imprimirTesteAcao`.
- [ ] **Step 2:** Bloco **"Etiqueta do Mercado Livre (10x15)"** no formulário, abaixo do bloco da impressora de estoque, com os mesmos componentes (`Campo`, select das impressoras do programa): Impressora do Windows (primeira opção "Nenhuma (abrir o PDF)"), Linguagem, Contraste, Velocidade, cada um com a bolha "i"; o botão "Imprimir teste 10x15" em peso secundário (a ação principal da tela continua uma só), desabilitado com o motivo no `title` sem impressora salva. Erros do servidor nos campos novos aparecem neles.
- [ ] **Step 3:** Run: `npx eslint src/app/configuracoes/etiquetas src/components/etiquetas`. Expected: sem erros.
- [ ] **Step 4: Commit.** (A tela é conferida no navegador na Task 7.)

### Task 5: Conferência, lado do servidor

**Files:**
- Create: `src/lib/conferencia/etiquetaDireta.js`
- Modify: `src/lib/conferencia/paraImprimir.js`, `src/lib/conferencia/banco.js` (`retrato`), `src/app/pedidos/conferencia/acoes.js`
- Test: `scripts/teste-conferencia.js` (junto do bloco "ML etiqueta")

**Interfaces:**
- Consumes: Task 2 (`linhasDoPdf`), Task 3 (`enfileirarEtiqueta10x15`, `estadoDaEtiquetaDaConferencia`, `cancelarEtiquetaDaConferencia`, `impressaoMLDaConfig`), `estadoDaImpressora` de `fila.js`.
- Produces:
  - `paraImprimir.js`: `baixarEtiquetaDoML(conferenciaId, { buscar, obterToken, passos }) → Promise<{ ok: true, bytes, conferencia } | { ok: false, erro }>` (as conferências e o download de hoje, **sem** marcar); `etiquetaDoMLParaImprimir` passa a ser `baixarEtiquetaDoML` + a marca, com o mesmo retorno de hoje.
  - `etiquetaDireta.js`:
    - `MENSAGENS_DA_ETIQUETA_DIRETA` com `semPrograma: "O programa de impressão do PC não está respondendo."`, `foraDe10x15(l, a)`: "A etiqueta do Mercado Livre não veio em 10x15 (veio L x A mm).", `paginas(n)`: "A etiqueta do Mercado Livre veio com N páginas.", `ilegivel`: "Não consegui ler o PDF da etiqueta do Mercado Livre." (vale também para a página em branco)
    - `modoDaEtiquetaDoML(agora = new Date()) → Promise<"DIRETO" | "PDF">` (impressora do ML escolhida **e** programa com sinal há menos de 30 s)
    - `imprimirEtiquetaDoMLDireto(conferenciaId, { login = null, buscar, obterToken, agora }) → Promise<{ ok: true, trabalhoId, jaNaFila } | { ok: false, erro, abrirPdf?: true }>`
  - `banco.js`: o retrato da venda do ML ganha `etiquetaDoML: { modo: "DIRETO" | "PDF", trabalho: { situacao, erro, criadoEm } | null }` (nas outras origens, ausente).
  - `acoes.js`: `imprimirEtiquetaDiretoAcao(conferenciaId)`, `estadoDaEtiquetaAcao(conferenciaId)`, `cancelarEtiquetaAcao(conferenciaId)`, todas com `negarSemAcessoAEtiqueta` e pelo `protegendo` (devolvem o retrato).

- [ ] **Step 1: Testes (falhando)**, com o ML falso que o bloco já usa (`buscar`, `obterToken`) servindo o `pdfDeTeste10x15()`:
  - os testes de hoje da `etiquetaDoMLParaImprimir` continuam passando sem mudança;
  - `baixarEtiquetaDoML` com o passo aberto → `ok`, bytes `%PDF`, conferência **sem** marca;
  - `modoDaEtiquetaDoML`: sem impressora → "PDF"; com impressora e sinal de 10 s → "DIRETO"; com sinal de 40 s → "PDF";
  - `imprimirEtiquetaDoMLDireto` em "PDF" → `{ ok: false, erro: semPrograma, abrirPdf: true }` **sem chamar o ML** (contador do `buscar` em 0);
  - em "DIRETO" → `ok`, um trabalho `ETIQUETA_ML` da conferência com `pedidoPor` = o login, conferência ainda sem marca; depois do `registrarResultado ok` → marcada com o login;
  - segundo clique com o trabalho vivo → mesmo `trabalhoId`, `jaNaFila: true`, **sem** baixar de novo (contador igual);
  - passo fechado → o `motivo` do passo, sem `abrirPdf`, sem trabalho;
  - ML devolvendo A4 → `foraDe10x15(210, 297)` com `abrirPdf: true`, sem trabalho;
  - retrato: `etiquetaDoML.modo` e `etiquetaDoML.trabalho` acompanham (nenhum → PENDENTE → IMPRESSO); venda do Bling sem a chave;
  - o retrato cortado pelo acesso (`retratoPeloAcesso`) mantém `etiquetaDoML` para quem pode imprimir etiqueta.
- [ ] **Step 2:** Run: `npm run teste:conferencia`. Expected: FALHA nas linhas novas.
- [ ] **Step 3: Implementar.** Ordem dentro de `imprimirEtiquetaDoMLDireto`: modo → trabalho vivo da conferência (devolve) → `baixarEtiquetaDoML` → `linhasDoPdf` → `enfileirarEtiqueta10x15`. `marcarEtiquetaImpressa` (o caminho do PDF) não muda.
- [ ] **Step 4:** Run: `npm run teste:conferencia`. Expected: "0 falhas".
- [ ] **Step 5: Commit.**

### Task 6: Conferência, tela

**Files:**
- Modify: `src/lib/conferencia/telaDosPassos.js`, `src/components/pedidos/PassosDaVenda.jsx`
- Test: `scripts/teste-conferencia.js` (regras puras da tela)

**Interfaces:**
- Consumes: Task 5 (as três ações e `conferencia.etiquetaDoML`).
- Produces: `telaDosPassos.js`: `estadoDaImpressaoDireta(trabalho, segundosDesdeOClique) → null | { texto: string, tom: "neutro" | "erro" | "aviso", acoes: Array<"imprimirDeNovo" | "cancelar" | "abrirPdf"> }` e `ESPERA_DO_PROGRAMA_S = 30`.

- [ ] **Step 1: Testes (falhando)** da regra pura:

```js
conferir("direta: sem trabalho", estadoDaImpressaoDireta(null, 0), null);
conferir("direta: na fila", estadoDaImpressaoDireta({ situacao: "PENDENTE" }, 5), { texto: "Imprimindo…", tom: "neutro", acoes: [] });
conferir("direta: ninguem pegou", estadoDaImpressaoDireta({ situacao: "PENDENTE" }, 31), { texto: "O programa de impressão do PC não pegou a etiqueta.", tom: "aviso", acoes: ["cancelar", "abrirPdf"] });
conferir("direta: imprimindo", estadoDaImpressaoDireta({ situacao: "IMPRIMINDO" }, 40), { texto: "Imprimindo…", tom: "neutro", acoes: [] });
conferir("direta: impresso some", estadoDaImpressaoDireta({ situacao: "IMPRESSO" }, 3), null);
conferir("direta: falhou", estadoDaImpressaoDireta({ situacao: "FALHOU", erro: "sem papel" }, 3), { texto: "A etiqueta não saiu: sem papel", tom: "erro", acoes: ["imprimirDeNovo", "abrirPdf"] });
conferir("direta: cancelado nao e erro", estadoDaImpressaoDireta({ situacao: "FALHOU", erro: "Cancelado." }, 3), null);
conferir("direta: sem confirmacao", estadoDaImpressaoDireta({ situacao: "SEM_CONFIRMACAO" }, 130), { texto: "Não sei se a etiqueta saiu. Olhe a impressora.", tom: "aviso", acoes: ["imprimirDeNovo", "abrirPdf"] });
```

- [ ] **Step 2:** Run: `npm run teste:conferencia`. Expected: FALHA nas linhas "direta".
- [ ] **Step 3: Implementar a regra e a tela.** Em `PassosDaVenda.jsx`, na venda do ML com `etiquetaDoML.modo === "DIRETO"`: o clique chama `imprimirEtiquetaDiretoAcao` **sem** abrir aba; resposta com `abrirPdf` mostra o erro com o link "Abrir o PDF"; com o trabalho vivo, um relógio de 1 s chama `estadoDaEtiquetaAcao` até um estado final (cancelado ao desmontar e ao trocar de venda, e o retrato de outra venda é descartado, como a `releituraDaEtiqueta` de hoje); o estado do passo vem de `estadoDaImpressaoDireta`; "Abrir o PDF" entra no menu ⋮ do passo e usa o caminho de hoje (`imprimir` com a aba). No modo "PDF" nada muda. Venda aberta com um trabalho já vivo retoma o acompanhamento.
- [ ] **Step 4:** Run: `npm run teste:conferencia` e `npx eslint src/components/pedidos src/lib/conferencia`. Expected: "0 falhas" e sem erros.
- [ ] **Step 5: Commit.**

### Task 7: Conferir na tela e imprimir de verdade (PC)

- [ ] **Step 1:** Subir o Rise do PC pelo `preview_start` (porta livre; se a 3000 estiver com outra sessão, worktree em outra porta) e rodar `npm run teste:conferencia -- --manter` para ter uma venda do ML conferida com a etiqueta aberta.
- [ ] **Step 2:** Em Configurações › Etiquetas: o bloco novo em 1366 px, "Nenhuma" por padrão, o Salvar com impressoras iguais recusado, o teste desabilitado sem impressora. Passar a tela pela `ecc:make-interfaces-feel-better`.
- [ ] **Step 3: Impressão real do teste 10x15** pelo Rise do PC: um segundo `impressao:pc` apontado para o Rise local só durante o teste (variáveis de ambiente na linha de comando, sem mexer no `.env` nem na tarefa do Agendador), impressora "ZIJIANG LABEL", e conferir com o dono que saiu.
- [ ] **Step 4:** Na venda de teste: modo direto (Imprimindo… → Impressa com o programa local ligado), "ninguém pegou" com ele desligado (Cancelar e Abrir o PDF), Falhou (impressora inexistente) com Imprimir de novo, e o modo PDF sem impressora escolhida.
- [ ] **Step 5:** Apagar os dados de teste e encerrar o programa e o servidor que este passo subiu.

### Task 8: Fechamento

- [ ] **Step 1:** `CLAUDE.md`: seção "Etiqueta do ML impressa direto (15/12/2026)" (o que entrou, o que foi visto e o que não foi) e as linhas dos testes em "Rodar"; a memória da impressora.
- [ ] **Step 2:** Ritual de fim de sessão: lint e os testes (`teste:etiquetas`, `teste:conferencia`, `teste:insumos`, `teste:extracao`, `teste:coleta`, `teste:cadastros`).
- [ ] **Step 3:** Commit dos documentos e a mensagem de entrega ao dono ("O que foi feito" + "Testes que faltam"), pedindo o ok para o deploy.
- [ ] **Step 4 (com o ok):** deploy (backup antes, uma migration), escolher "ZIJIANG LABEL" na VPS, "Imprimir teste 10x15" pela VPS (prova a conversão no contêiner) e a 1ª etiqueta real com a nota emitida no site do ML, conferida com o leitor.

---

## Entrega 2 (roteiro, sem código, com o dono olhando)

1. Cópia `.env.bak-*` na VPS; `NFE_EMISSAO=true` e `NFE_EMISSAO_CANAIS=MERCADO_LIVRE`; recriar `app` e `worker`.
2. Numa venda do ML conferida que o dono escolher: Gerar NF, e anotar a resposta do emissor, a mensagem se o acesso não puder emitir, o tempo até a etiqueta abrir e a etiqueta real na POS-9250.
3. Registrar as medidas no `CLAUDE.md`; elas definem as esperas do plano da Entrega 3.
