# Estudo de importação — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> **Neste projeto o dono pediu execução INLINE (sem subagentes, desde 05/10/2026): superpowers:executing-plans.**

**Goal:** Simulador de custo de importação em Compras › Estudos de importação: itens em US$, 3 cenários (aéreo,
marítimo, courier) × 3 regimes (Simples, Presumido, Real), estudos salvos, PDF e Excel.

**Architecture:** A conta mora numa biblioteca pura (`src/lib/importacao/calculo.js`) provada contra a planilha da
CBW; o banco (`src/lib/importacao/banco.js`) só grava as entradas e a tela recalcula sempre. Telas no molde de
Compras › Estudos de viabilidade (lista paginada + detalhe com abas).

**Tech Stack:** Next 16 (App Router, server actions; ler `node_modules/next/dist/docs/` antes de rota nova), Prisma 7 +
Postgres, JavaScript sem TypeScript, `exceljs` e `pdfkit` (já no projeto), testes em `scripts/teste-*.js` com `conferir`.

**Spec:** `docs/superpowers/specs/2026-12-05-estudo-de-importacao-design.md`

## Global Constraints

- Interface e código em português; identificadores e comentários sem acento; texto de tela COM acento.
- Dinheiro sem espaço depois do símbolo: todo formato de moeda passa por `src/lib/dinheiro.js` (`R$61.487,53`, `US$12,50`).
- Padrão visual das telas (CLAUDE.md, 10 regras): uma ação principal, ajuda na `BolhaDeAjuda`, abas, lista paginada
  100 por página com `NavegacaoDoTopo` + `porPaginaDaUrl`, `CabecalhoOrdenavel`, `LembrarLista`/`SetaParaLista`.
- Janela nova: `role="dialog"`, `propsDoFundo`, "Sair sem salvar?" quando houver alteração.
- Toda ação destrutiva com popup listando os itens e **Desfazer** depois.
- O estudo **não mexe** em Produto, Fornecedor nem PedidoDeCompra (só lê).
- A conta corre sem arredondar; só tela/PDF/Excel arredondam a 2 casas (preço US$ unitário em 4 casas).
- Página nova chama `exigirAcessoNaPagina("tela.compras.importacao", "ver")` e exige `dado.custo` "ver" (senão
  `notFound()`), como `src/app/compras/estudos/page.jsx`; ação chama `negarSemAcesso`. O `teste:acessos` tem um guarda
  estático de `src/app` que falha sem isso.
- Migration aditiva, nome `20261206_estudo_de_importacao` (as últimas são `20261205*`).
- Commit só dos arquivos da tarefa: `git commit -m ... -- <caminhos>` (a pasta de trabalho tem alterações de outras
  sessões). Mensagem termina com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Sem push e sem deploy.

## Review Focus

1. **Item sem NCM / alíquota vazia:** a conta não pode dar `NaN`; vale 0 com o aviso `ITEM_SEM_ALIQUOTA` e a linha em
   vermelho na aba Itens. (Task 1)
2. **Estudo sem itens ou cenário sem frete (peso e m³ vazios):** total = mercadoria + despesas, multiplicador `null`
   quando a mercadoria é 0, nada de divisão por zero. (Task 1)
3. **Vírgula decimal digitada** ("8,5", "0,5548", "1.234,56"): os campos numéricos aceitam o formato brasileiro e gravam
   número; texto inválido é recusado com a mensagem no campo. (Task 4)
4. **Item do pedido de compra cujo fornecedor está em reais ou sem lista em US$:** a cópia ainda funciona (US$ = R$ ÷
   cotação ÷ fator de importação) e marca a linha "preço convertido do pedido". (Task 5)
5. **Courier acima de US$3.000 e rateio pelo peso com item sem peso:** aviso visível no cenário e no Comparativo; o
   rateio cai para o valor com o aviso `RATEIO_SEM_PESO`, nunca some item. (Task 2)

---

### Task 1: A conta do regime comum, provada contra a CBW

**Files:**
- Create: `scripts/fixtures/importacao/extrair-cbw.mjs`, `scripts/fixtures/importacao/cbw-pr126-26.json`,
  `scripts/fixtures/importacao/ncms-cbw.json`
- Create: `src/lib/importacao/calculo.js`
- Create: `scripts/teste-importacao.js`; Modify: `package.json` (script `"teste:importacao": "node scripts/teste-importacao.js"`)

**Interfaces:**
- Produces:
  ```
  calcularCenario({ taxa, embalagemUsd = 0, rateio = "VALOR", itens, cenario }) -> ResultadoDoCenario
    itens:   [{ id, descricao, quantidade, precoUsd, pesoKg?, ii, ipi, pis, cofins, icms, st = false, mva = 0 }]
             (alíquotas em fração: 0.108, não 10,8)
    cenario: { tipo: "AEREO"|"MARITIMO"|"COURIER", pesoBrutoKg, volumeM3, divisor, tarifaUsd, seguroUsd,
               iofPercentual, iofSobreMercadoria = false, icmsRemessa = 0.17,
               despesas: [{ nome, moeda: "USD"|"BRL", valor, entra: "FRETE"|"BASE_ICMS"|"OUTRAS" }] }
  ResultadoDoCenario = {
    tipo, cobrado: { quantidade, unidade: "kg"|"m3", porVolume: boolean, pesoBrutoKg }, freteUsd,
    totais: { mercadoria, freteSeguro, cif, ii, ipi, pis, cofins, icms, st, iof, afrmm, acessorias, outras,
              simples, presumido, real },
    multiplicador: { simples, presumido, real },          // total ÷ totais.mercadoria; null se mercadoria 0
    itens: [{ id, mercadoria, simples, presumido, real, unitario: { simples, presumido, real } }],
    avisos: [{ codigo, texto }]   // COBRADO_POR_VOLUME, ITEM_SEM_ALIQUOTA, RATEIO_SEM_PESO, PASSA_LIMITE_COURIER
  }
  DIVISOR_PADRAO = { AEREO: 167, COURIER: 200 }
  ```

- [ ] **Step 1: Extrair os dados da planilha da CBW para fixtures.** `extrair-cbw.mjs <caminho.xlsx>` lê com `exceljs`
  (valores, não fórmulas) a aba "Cálculo" linhas 14-163 (G quantidade, I preço US$, M..Q alíquotas, R ST, U MVA,
  B descrição) e a "Planilha2" linhas 2-51 (A NCM, B II, C observação, D IPI, E PIS, F COFINS), e grava os dois JSON.
  Rodar: `node scripts/fixtures/importacao/extrair-cbw.mjs "C:/Users/pesso/OneDrive/Área de Trabalho/Estudo de custos de importação - PR126-26.xlsx"`
  Esperado: 150 itens (soma US$ 2573,0505) e 50 NCMs.

- [ ] **Step 2: Escrever os testes que falham** em `scripts/teste-importacao.js` (cabeçalho e `conferir` como
  `scripts/teste-estudos.js`; comparar dinheiro com `Math.round(x*100)/100`). Cenário CBW aéreo:
  `taxa 5.6065`, `pesoBrutoKg 90`, `volumeM3 2`, `divisor 167`, `tarifaUsd 8.5`, `seguroUsd 35`, `iofPercentual 3.5`;
  despesas FRETE (USD) 35, 25, 30, 185, 25, 65, 40.08; OUTRAS (USD) Desconsolidação 30, BL Fee 30, Capatazia THC 50,
  TRS 15, DTA 136.8; OUTRAS (BRL) Armazenagem GRU 570, Armazenagem Bagergs 220, Transporte nacional 487, Ad valorem
  rodoviário 65, Despachante Clemar 1688, Despachante CBW 2310, Contrato de câmbio 25; BASE_ICMS (BRL) Siscomex 786.54.
  - `cbw: peso cobrado 334 kg por volume` → `cobrado` `{quantidade: 334, unidade: "kg", porVolume: true}` e aviso
    `COBRADO_POR_VOLUME`
  - `cbw: frete US$3244,08` ; `cbw: mercadoria R$14425,81`; `cbw: frete e seguro R$18384,16`
  - `cbw: impostos` → ii 4552.88, ipi 2830.52, pis 689.01, cofins 3166.16, icms 9183.09
  - `cbw: acessorias 786,54 e outras 7469,36` (o IOF US$113,5428 entra em outras)
  - `cbw: totais por regime` → simples 61487.53, presumido 49473.92, real 45618.75
  - `cbw: multiplicador simples` → 4.26 (2 casas)
  - `cbw: item 1 unitário` → simples 13.68, presumido 10.45, real 9.62
  - `cbw com 90 kg (volume 0,5)` → simples 42272.31 (IOF segue o frete), `porVolume` false, sem o aviso
  - `item sem aliquota nao da NaN` → item com `ii: null`: total finito e aviso `ITEM_SEM_ALIQUOTA`
  - `estudo vazio` → `itens: []`: simples = soma das despesas em R$, `multiplicador.simples` null

- [ ] **Step 3: Rodar e ver falhar.** `npm run teste:importacao` → FALHA (módulo não existe).

- [ ] **Step 4: Implementar `calcularCenario` (só o regime comum: AEREO e MARITIMO sem AFRMM ainda)** com as fórmulas da
  spec, seção "Aéreo e Marítimo". `freteUsd = cobrado × tarifaUsd + Σ despesas FRETE (convertidas para US$)`;
  IOF = `iofPercentual/100 × freteUsd` (+ mercadoria se `iofSobreMercadoria`), em R$, somado a `outras`; acessórias =
  Σ BASE_ICMS em R$; outras = Σ OUTRAS em R$ + IOF; rateio pelo valor US$ do item; presumido = simples − icms − ipi;
  real = simples − ipi − pis − cofins − icms (por item e nos totais).

- [ ] **Step 5: Rodar e ver passar.** `npm run teste:importacao` → todos `ok`, 0 falhas.

- [ ] **Step 6: Commit** — `feat(importacao): conta do estudo de importacao provada contra a planilha da CBW`
  (os 3 da fixture, `calculo.js`, `teste-importacao.js`, `package.json`).

### Task 2: Marítimo, courier e rateio pelo peso

**Files:** Modify: `src/lib/importacao/calculo.js`, `scripts/teste-importacao.js`

**Interfaces:**
- Consumes: `calcularCenario` (Task 1)
- Produces: o mesmo `calcularCenario` cobrindo MARITIMO e COURIER; `compararCenarios({ taxa, embalagemUsd, rateio, itens,
  cenarios }) -> ResultadoDoCenario[]` (só os `ativo !== false`, na ordem AEREO, MARITIMO, COURIER)

- [ ] **Step 1: Testes que falham:**
  - `maritimo cobra por m3 ou tonelada (W/M)` → `pesoBrutoKg 90, volumeM3 2, tarifaUsd 100` → `cobrado` `{quantidade: 2,
    unidade: "m3"}`, freteUsd 200 (+FRETE); com `pesoBrutoKg 3000, volumeM3 2` → quantidade 3
  - `maritimo AFRMM 8% do frete na base do ICMS` → `totais.afrmm` = `freteUsd × taxa × 0.08`; `acessorias` inclui o
    AFRMM; aéreo e courier têm `afrmm` 0
  - `courier exemplo da Receita` → um item `quantidade 1, precoUsd 100`, `taxa 5`, frete/seguro 0 com
    `tarifaUsd 2, pesoBrutoKg 1` (freteUsd 2): VA = 510, ii = 306.00, icms = ((510+306)/0.83)×0.17 = 167.13; ipi, pis,
    cofins 0; simples = presumido = real
  - `courier acima de 3000 avisa` → mercadoria US$2.573 + frete US$500 → aviso `PASSA_LIMITE_COURIER`; US$2.400 + 500 → sem
  - `courier: BASE_ICMS conta como outras` (linha Siscomex num cenário COURIER soma em `outras`, não muda o ICMS)
  - `rateio pelo peso` → dois itens de mesmo valor, pesos 1 e 3 kg: frete do 2º = 3× o do 1º
  - `rateio pelo peso sem peso volta ao valor` → um item sem `pesoKg`: rateio igual ao VALOR e aviso `RATEIO_SEM_PESO`
  - `compararCenarios pula o desligado`

- [ ] **Step 2: Rodar e ver falhar.** `npm run teste:importacao`
- [ ] **Step 3: Implementar.** MARITIMO: `cobrado = max(volumeM3, pesoBrutoKg/1000)` em m3; AFRMM conforme a spec
  (ajustada em 05/12/2026: só o frete). COURIER: fórmula RTS da spec (II 60% sobre VA, ICMS por dentro com
  `icmsRemessa`), sem IPI/PIS/COFINS; os três regimes iguais; divisor padrão 200. Embalagem sempre rateada pelo valor.
- [ ] **Step 4: Rodar e ver passar** (as asserções da Task 1 continuam passando).
- [ ] **Step 5: Commit** — `feat(importacao): maritimo (W/M e AFRMM), courier (RTS) e rateio pelo peso`

### Task 3: Banco, acesso e o cartão em Compras

**Files:**
- Modify: `prisma/schema.prisma`; Create: `prisma/migrations/20261206_estudo_de_importacao/migration.sql`
- Modify: `src/lib/acessos/recursos.js` (depois de `tela.compras.estudos`:
  `sub("tela.compras.importacao", "Compras › Estudos de importação", "tela.compras")`)
- Modify: `src/lib/compras/catalogo.js` (cartão `/compras/importacao`, ícone `Ship` do lucide, rótulo "Estudos de
  importação", resumo "Quanto custa trazer da China: aéreo, marítimo e courier, nos três regimes.")

**Interfaces:**
- Produces (Prisma), campos exatamente como a spec, seção "Dados": `EstudoImportacao` (numero Int @unique, mostrado
  `EI-0001`; `excluidoEm DateTime?`), `ItemEstudoImportacao` (onDelete Cascade do estudo; `produtoId`/
  `produtoColetadoId` **sem relação**, só referência, para apagar produto não levar o estudo),
  `CenarioEstudoImportacao` (`@@unique([estudoId, tipo])`), `ModeloDespesasImportacao`, `AliquotaNcm` (`ncm @unique`).
  Enums `TipoCenarioImportacao { AEREO MARITIMO COURIER }`, `RateioImportacao { VALOR PESO }`. Alíquotas `Decimal(7,4)`
  em fração; `fornecedorId`/`pedidoDeCompraOrigemId` com relação `onDelete: SetNull`.

- [ ] **Step 1:** escrever o schema e gerar o SQL com `npx prisma migrate diff` (conferir a forma usada nas migrations
  recentes); **tirar do SQL** qualquer linha que apague índices feitos à mão (`busca_ampla`, `Job_fonte_aberta`,
  trigramas). A migration insere os 50 NCMs de `ncms-cbw.json` com `icms 0.17` e `observacao` = coluna C da Planilha2
  (INSERT gerado do JSON, `ON CONFLICT DO NOTHING`).
- [ ] **Step 2:** `npm run backup`, `npx prisma migrate deploy` no PC e `npx prisma generate`.
- [ ] **Step 3: Testes** em `teste-importacao.js` (parte com banco, depois das puras): `tabela de NCM semeada` → 50
  linhas e `8473.30.49` com ii 0.108 e ipi 0.15; `recurso de acesso existe` (importar `recursos.js` e achar o id).
  Rodar `npm run teste:importacao` e `npm run teste:acessos` → passam.
- [ ] **Step 4: Commit** — `feat(importacao): tabelas do estudo de importacao, NCMs da CBW e o acesso`

### Task 4: Gravar e ler estudos (banco)

**Files:** Create: `src/lib/importacao/banco.js`, `src/lib/importacao/numeros.js`; Modify: `scripts/teste-importacao.js`

**Interfaces:**
- Consumes: modelos da Task 3, `calcularCenario`/`compararCenarios`
- Produces (todas em `banco.js`):
  ```
  criarEstudo({ titulo, fornecedorId?, usuario }) -> { id, numero }        // cotação = garantirCotacaoDoDia(), 3 cenários vazios, divisores padrão, IOF 3.5
  lerEstudo(id) -> { estudo, itens, cenarios, resultados: ResultadoDoCenario[] } | null   // excluído = null
  salvarEstudo(id, { cabecalho, itens, cenarios })   // um Salvar para tudo, numa transação
     cabecalho: { titulo, cotacao, cotacaoData, embalagemUsd, rateio, observacao }
     itens: lista inteira na ordem dada; alíquota vazia = copia da AliquotaNcm do NCM (origemAliquotas "TABELA"),
            editada = "EDITADA", NCM sem linha na tabela = "SEM_NCM"
  listarEstudos({ busca, ordenar, direcao, pagina, porPagina }) -> { linhas, total }   // linha: id, numero, titulo, fornecedor, criadoEm, mercadoriaUsd, melhor: { tipo, multiplicador }
  excluirEstudo(id) / restaurarEstudo(id)        // excluidoEm
  listarModelos(tipo?) / salvarModelo({ nome, tipo, despesas }) / excluirModelo(id)
  listarAliquotas({ busca }) / salvarAliquota({ ncm, ii, ipi, pis, cofins, icms, observacao }) / excluirAliquota(ncm)
  COLUNAS_DOS_ESTUDOS_DE_IMPORTACAO = ["numero", "titulo", "fornecedor", "criadoEm", "mercadoriaUsd"]
  ```
- `numeros.js` (puro): `lerNumeroBrasileiro(texto) -> number | null` ("8,5" → 8.5; "1.234,56" → 1234.56; "0,5548" →
  0.5548; "abc" → null) e `percentualParaFracao(10.8) -> 0.108`.

- [ ] **Step 1: Testes que falham** (dados `ZZ-IMP *`, apagados no fim):
  - `numero brasileiro` (os 4 casos acima)
  - `criar estudo numera EI em sequencia` (dois `criarEstudo` seguidos → números consecutivos; dois em paralelo com
    `Promise.all` → números diferentes; numerar sob trava do Postgres como o `PedidoDeCompra.numero` em `compras/banco.js`)
  - `itens herdam a aliquota do NCM` (item `8473.30.49` sem alíquota → 0.108/0.15 e origem "TABELA"; NCM
    inexistente → origem "SEM_NCM")
  - `cbw gravada e lida da o mesmo total` → grava os 150 itens + cenário AEREO da Task 1 e `lerEstudo` devolve
    simples 61487.53
  - `excluir e desfazer` → some de `listarEstudos` e volta com `restaurarEstudo`
  - `lista ordena pelo numero desc e pagina`
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar e ver passar.**
- [ ] **Step 5: Commit** — `feat(importacao): gravar, listar e excluir estudos de importacao`

### Task 5: Itens a partir da lista do fornecedor e do pedido de compra

**Files:** Modify: `src/lib/importacao/banco.js`, `scripts/teste-importacao.js`

**Interfaces:**
- Produces:
  ```
  buscarNaListaDoFornecedor({ fornecedorId, busca, limite = 30 }) -> [{ produtoColetadoId, nome, codigo, precoUsd, ncm, produtoId?, pesoKg? }]
     // ProdutoColetado da Fornecedor.fonteId; precoUsd = prices.original.valor quando moeda "USD" (senão normal ÷ cotação);
     // produtoId/pesoKg/ncm do Produto ligado pelo ProdutoFornecedor desse fornecedor (descricao = nome, ou codigo)
  criarEstudoDoPedido(pedidoDeCompraId, { usuario }) -> { id, numero }
     // título "Pedido PC-0027", fornecedorId do pedido, pedidoDeCompraOrigemId, itens na ordem do pedido:
     // quantidade = item.quantidade (unidade do fornecedor), precoUsd = prices.original.valor do coletado do vínculo
     // quando há, senão item.precoUnitario ÷ cotação ÷ (fornecedor.fatorImportacao ?? 1) com origem do preço
     // "PEDIDO_CONVERTIDO"; ncm e pesoKg do Produto
  ```
  (o `precoUnitario` do pedido da NexMind já tem o fator 2,2 dentro; por isso a divisão pelo fator)
- [ ] **Step 1: Testes que falham** (fornecedor "ZZ IMP Fornecedor" USD com fonte e 2 coletados com `prices.original`;
  um pedido ZZ com 2 itens, um sem coletado):
  - `busca na lista acha pelo nome e traz US$`
  - `pedido vira estudo com US$ da lista` e `item sem lista usa o preço do pedido convertido` (R$22,00 com cotação 5 e
    fator 2,2 → US$2,00 e origem `PEDIDO_CONVERTIDO`)
  - `copiar nao altera o pedido` (`atualizadoEm` e itens do pedido iguais antes e depois)
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar e ver passar.**
- [ ] **Step 5: Commit** — `feat(importacao): itens pela lista do fornecedor e a partir do pedido de compra`

### Task 6: Lista de estudos e tabela de NCM (telas)

**Files:**
- Create: `src/app/compras/importacao/page.jsx`, `src/app/compras/importacao/acoes.js`,
  `src/app/compras/importacao/ncm/page.jsx`
- Create: `src/components/compras/importacao/TabelaEstudosDeImportacao.jsx`,
  `src/components/compras/importacao/TabelaDeAliquotas.jsx`

**Interfaces:**
- Consumes: Task 4 (`listarEstudos`, `criarEstudo`, `excluirEstudo`, `restaurarEstudo`, `listarAliquotas`,
  `salvarAliquota`, `excluirAliquota`)
- Produces (ações, `"use server"`): `novoEstudoAcao({ titulo, fornecedorId })`, `excluirEstudoAcao(id)`,
  `restaurarEstudoAcao(id)`, `salvarAliquotaAcao(dados)`, `excluirAliquotaAcao(ncm)`; cada uma `negarSemAcesso`
  ("editar"/"excluir") e `revalidatePath("/compras", "layout")`.

- [ ] **Step 1:** página da lista no molde de `src/app/compras/estudos/page.jsx` (PageHeader "Estudos de importação",
  `LembrarLista`, `CampoBusca`, `NavegacaoDoTopo`, `Paginacao`, `CabecalhoOrdenavel`); colunas Nº (`EI-0001`), Título,
  Fornecedor, Data, Mercadoria (US$), Melhor cenário ("Marítimo ×2,41"). Ação principal "Novo estudo" (janela com
  título e fornecedor). Lixeira → popup com nº e título → depois faixa "EI-0003 excluído" com **Desfazer**. Link
  "Alíquotas por NCM" no cabeçalho.
- [ ] **Step 2:** tabela de NCM: lista com busca, edição na linha (percentuais digitados como "10,8" e gravados em
  fração por `percentualParaFracao`), "Novo NCM", excluir com popup.
- [ ] **Step 3:** conferir no navegador (`preview_start` com o dev server; largura 1366): lista vazia, criar estudo, a
  lista mostra EI-0001, excluir e Desfazer, editar um NCM. `npm run teste:acessos` passa (guarda de `src/app`).
- [ ] **Step 4: Commit** — `feat(importacao): lista de estudos e tabela de aliquotas por NCM`

### Task 7: O estudo — abas Itens e cenários

**Files:**
- Create: `src/app/compras/importacao/[id]/page.jsx` e, em `src/components/compras/importacao/`: `EditorDoEstudo.jsx`,
  `AbaItens.jsx`, `AbaCenario.jsx`, `JanelaBuscaNaLista.jsx`
- Modify: `src/app/compras/importacao/acoes.js`

**Interfaces:**
- Consumes: `lerEstudo`, `salvarEstudo`, `buscarNaListaDoFornecedor`, `listarModelos`, `salvarModelo`,
  `calcularCenario` (a tela recalcula ao digitar, sem ir ao servidor)
- Produces (ações): `salvarEstudoAcao(id, { cabecalho, itens, cenarios })`, `buscarNaListaAcao(fornecedorId, busca)`,
  `salvarModeloAcao(dados)`, `excluirModeloAcao(id)`

- [ ] **Step 1:** cabeçalho: `SetaParaLista`, "EI-0001 · título", fornecedor, dólar (PTAX com a data, editável),
  Salvar/Cancelar ("Sair sem salvar?"). Abas `Itens | Aéreo | Marítimo | Courier | Comparativo`.
- [ ] **Step 2: Itens:** tabela (descrição, NCM, qtd, US$ unit. 4 casas, total US$, peso, II/IPI/PIS/COFINS/ICMS em %,
  ST, MVA) com origem da alíquota por cor (tabela = normal, editada = âmbar, sem NCM = vermelho com `title`); "Buscar
  na lista do fornecedor" (janela), "Adicionar linha"; totais US$, R$ e kg no rodapé; chave "ratear pelo peso".
- [ ] **Step 3: Cenário (um componente para os três):** chave Ligado; peso bruto, m³, divisor (escondido no marítimo),
  tarifa (US$/kg ou US$/m³), seguro, IOF %, ICMS da remessa (só courier); linhas de despesa (nome, moeda, valor, onde
  entra); "Aplicar modelo" e "Salvar como modelo"; ao lado, o peso cobrado com o aviso âmbar "Cobrado por volume:
  334 kg; a carga pesa 90 kg" e o resultado Simples/Presumido/Real (total e ×). Avisos do resultado em âmbar.
- [ ] **Step 4:** conferir no navegador com o estudo CBW (gravar pelo `teste-importacao.js -- --manter` ou digitar):
  aba Aéreo mostra R$61.487,53 e ×4,26; trocar m³ para 0,5 → R$42.272,31 sem salvar; Salvar e recarregar mantém.
- [ ] **Step 5: Commit** — `feat(importacao): editor do estudo com itens e os tres cenarios`

### Task 8: Comparativo, PDF e Excel

**Files:**
- Create: `src/components/compras/importacao/AbaComparativo.jsx`, `src/lib/importacao/exportar.js`,
  `src/app/compras/importacao/[id]/pdf/route.js`, `src/app/compras/importacao/[id]/excel/route.js`
- Modify: `scripts/teste-importacao.js`

**Interfaces:**
- Consumes: `lerEstudo`, `compararCenarios`
- Produces: `pdfDoEstudo(estudoLido) -> Promise<Buffer>` (pdfkit, como `src/lib/compras/pdf.js`),
  `excelDoEstudo(estudoLido) -> Promise<Buffer>` (exceljs: aba "Comparativo", aba "Itens" com o custo por peça de cada
  cenário × regime, uma aba por cenário com as despesas); rotas GET com o mesmo acesso da página,
  `Content-Disposition` `EI-0001.pdf` / `EI-0001.xlsx`.

- [ ] **Step 1: Testes que falham:** `excel do estudo cbw` (abrir o Buffer com exceljs: aba "Comparativo" tem o total
  Simples do Aéreo 61487.53 como número, formato `R$#,##0.00`); `pdf do estudo cbw` (Buffer começa com `%PDF`).
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar** (tela: tabela cenário × regime com total e ×, o menor total de cada regime em verde;
  seletor de regime para o custo por peça; botões PDF e Excel).
- [ ] **Step 4: Rodar e ver passar**; abrir o PDF e o Excel gerados do estudo CBW e conferir os números.
- [ ] **Step 5: Commit** — `feat(importacao): comparativo, PDF e Excel do estudo`

### Task 9: "Iniciar estudo de importação" no pedido de compra, documentação e fechamento

**Files:**
- Modify: o editor do pedido de compra (`src/app/compras/pedidos/[id]/page.jsx` e o componente do cabeçalho dele; achar
  o menu de ações do pedido) + `src/app/compras/importacao/acoes.js` (`iniciarEstudoDoPedidoAcao(pedidoId)` →
  `criarEstudoDoPedido`, devolve o id para `router.push`)
- Modify: `CLAUDE.md` (seção "Estudo de importação (05/12/2026)" com o que é, a conta, os testes e a linha do
  `teste:importacao` no bloco "Rodar"; linha Compras da tabela Estado)

- [ ] **Step 1:** botão (ícone `Ship`, rótulo "Iniciar estudo de importação", só com acesso `tela.compras.importacao`
  "editar") no menu de ações do pedido; abre o estudo novo.
- [ ] **Step 2:** conferir no navegador num pedido do PC: o estudo abre com os itens e o pedido continua igual.
- [ ] **Step 3:** ritual de fim: `npm run lint`, `teste:importacao`, `teste:compras`, `teste:acessos`,
  `teste:extracao`, `teste:coleta`, `teste:cadastros`; tela revisada pela `ecc:make-interfaces-feel-better`.
- [ ] **Step 4: Commit** — `feat(importacao): iniciar estudo a partir do pedido de compra e documentacao`

---

## Fora deste plano (pedir ao dono depois)

Deploy na VPS (só com o "sobe"), ferramentas no MCP, alíquotas buscadas no Portal Único, CBS/IBS de 2027.
