# Conferência de vendas, entrega 2 (embalagem) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Com a venda conferida (tudo verde), a janela "Conferir vendas" sugere a embalagem pelo número grande e o peso do
pacote, deixa trocar e corrigir pela balança, grava na conferência, baixa o insumo uma vez por venda e a embalagem vira o
pacote da etiqueta do frete.

**Architecture:** `CaixaDeEnvio` ganha `numero` e `tipo` (Caixa ou Saquinho); `ConferenciaDeVenda` ganha a embalagem
escolhida, o peso e a chave do consumo do insumo. A sugestão reaproveita `pacoteSugerido` (frete) filtrando as embalagens
pelo canal. A baixa usa `consumirInsumo`/`devolverConsumo` com uma chave nova a cada escolha (a chave devolvida não pode
ser usada de novo), e a compra da etiqueta do frete pula a caixa quando a conferência da venda já baixou a embalagem.

**Tech Stack:** Next.js 16 (server actions), React 19, Prisma 7 + Postgres 17, scripts de teste em Node (`npm run teste:*`).

**Spec:** `docs/superpowers/specs/2026-12-05-conferencia-de-vendas-design.md` (seção "Entrega 2: a embalagem").

## Global Constraints

- Saquinho só em venda do Mercado Livre; Bling e Loja Integrada só caixa de papelão (decisão do dono).
- Sugestão = `sugerirCaixa` (a menor embalagem ativa em que cada peça cabe e o volume total ≤ 70% do interno); peso =
  `pesoDoPacote`. Sem saquinho cadastrado, o ML recebe sugestão de caixa (cai sozinho: as caixas também valem no ML).
- Saquinho = embalagem com altura máxima informada: as três medidas do cadastro; nenhuma regra nova de "cabe".
- Popup com tudo verde: "Embalagem: **Caixa 2** (16×11×6)", número grande, trocável por outra da lista.
- Sem medida: "Sem sugestão: falta peso ou medida de 100101" com o link do produto; escolha pela lista.
- Peso: o calculado, editável pela balança; é o peso que vai para a etiqueta (Bling e LI).
- Gravada na conferência, vira o pacote da etiqueta, baixa o insumo ligado uma vez por venda pelas chaves dos Insumos,
  sem somar com a baixa da caixa que a compra da etiqueta já faz.
- Toda ação com Desfazer (memória do dono); texto de tela com acento; 10 regras visuais; tela conferida em 1366 px.

## Review Focus

1. Trocar a embalagem duas vezes e voltar à primeira: o insumo da primeira volta a ser baixado (chave nova a cada escolha),
   e o total baixado da venda é sempre 1.
2. Desfazer uma linha ou Reabrir depois de escolher a embalagem: a embalagem sai e o insumo volta ao estoque.
3. Comprar a etiqueta do frete de uma venda com embalagem baixada: a caixa não é baixada de novo; sem conferência, baixa
   como antes.
4. Venda do Bling/LI com só saquinho cabendo: sugere caixa (ou "Não cabe"), nunca saquinho; escolher saquinho é recusado
   no servidor.
5. Venda só para leitura (enviada, cancelada) e conferência ABERTA: escolher embalagem é recusado.

---

### Task 1: Número e tipo da embalagem no cadastro

**Files:**
- Create: `prisma/migrations/20261209_embalagem_da_venda/migration.sql`
- Modify: `prisma/schema.prisma` (`CaixaDeEnvio`, enum `TipoDeEmbalagem`, `ConferenciaDeVenda`)
- Modify: `src/lib/frete/regras.js` (`nomeDaCaixa` com o tipo), `src/lib/frete/caixas.js` (`paraTela`, `salvarCaixa`)
- Modify: `src/components/frete/TabelaDeCaixas.jsx`, `src/app/cadastros/caixas-de-envio/page.jsx` (título "Embalagens de envio")
- Test: `scripts/teste-frete.js`

**Interfaces:**
- Produces: `CaixaDeEnvio.numero Int @unique`, `CaixaDeEnvio.tipo TipoDeEmbalagem @default(CAIXA)` (CAIXA | SAQUINHO);
  `ConferenciaDeVenda.embalagemId String?` (relação `embalagem`, `onDelete: SetNull`), `pesoKg Decimal(10,3)?`,
  `embalagemPor String?`, `embalagemEm DateTime?`, `chaveDoInsumo String?`. `paraTela(caixa)` ganha `numero` e `tipo`;
  `nomeDaCaixa({ ..., tipo })` devolve "SQ AxBxC" no saquinho e "CX AxBxC" na caixa.

- [ ] **Step 1: Testes que falham** (`teste:frete`): `salvarCaixa` sem número recusa (`erros.numero`), com número repetido
  recusa "Já existe a embalagem 7."; saquinho grava `tipo: "SAQUINHO"` e nome "SQ …" (mesmas medidas de uma caixa não
  colidem); `listarCaixas` traz `numero` e `tipo`; `nomeDaCaixa({ ..., tipo: "SAQUINHO" })` começa com "SQ ".
- [ ] **Step 2:** `npm run teste:frete` → FAIL nas novas.
- [ ] **Step 3:** schema + migration (o número das caixas que já existem sai pela ordem do volume externo, 1, 2, 3…, num
  `UPDATE ... FROM (SELECT id, row_number() OVER (ORDER BY volume, nome))`; depois `SET NOT NULL` e o índice único);
  `npx prisma migrate deploy` e `npx prisma generate` no PC; `salvarCaixa` lê `numero` (inteiro 1–999) e `tipo`; a tabela
  mostra a coluna "Nº" (número grande, ordenável) e "Tipo", a janela ganha Número (sugerido: o próximo livre) e Tipo.
- [ ] **Step 4:** `npm run teste:frete` → PASS; conferir a tela de embalagens em 1366 px.
- [ ] **Step 5: Commit** `git commit -m "Embalagens de envio: numero e tipo (caixa ou saquinho)" -- <arquivos>`

### Task 2: Sugestão pelo canal e a escolha gravada na conferência

**Files:**
- Modify: `src/lib/frete/cotacao.js` (`pacoteSugerido(itens, { tipos })`, devolve também `semMedida`)
- Create: `src/lib/conferencia/embalagem.js` (regras puras)
- Modify: `src/lib/conferencia/banco.js` (retrato, `escolherEmbalagem`, `tirarEmbalagem`, Desfazer/Reabrir soltam)
- Modify: `src/lib/insumos/gatilhos.js` (`aoComprarEtiqueta` pula a caixa da venda já embalada)
- Modify: o arquivo de ações da janela (duas ações novas)
- Test: `scripts/teste-conferencia.js`, `scripts/teste-insumos.js`

**Interfaces:**
- Produces: `tiposDoCanal(canal) -> ["CAIXA","SAQUINHO"] | ["CAIXA"]` (só MERCADO_LIVRE leva saquinho);
  `pacoteSugerido(itens, { tipos }) -> { caixaId, motivo, pesoKg, incompletos, valorDeclarado, semMedida: { produtoId, sku }[] }`;
  `escolherEmbalagem(conferenciaId, { embalagemId, pesoKg }, { login })` e `tirarEmbalagem(conferenciaId, { login })`
  com a resposta da janela (`{ ok, conferencia }` / `{ ok: false, erro, conferencia }`); o retrato ganha
  `embalagem: { id, numero, tipo, nome, comprimentoCm, larguraCm, alturaCm, pesoKg, por, em } | null`,
  `sugestao: { embalagemId, pesoKg, motivo, semMedida } | null` (só concluída) e `embalagens` (as ativas do canal).
- Chave do consumo: `conferencia:<conferenciaId>:embalagem:<Date.now()>`, guardada em `chaveDoInsumo`.

- [ ] **Step 1: Testes que falham** (`teste:conferencia`), com embalagens ZZ ligadas a insumos ZZ-CONF:
  - ML conferida: sugestão traz o id da menor que cabe e `pesoKg` igual ao `pesoDoPacote`; Bling com um saquinho menor
    cadastrado: a sugestão é caixa e `embalagens` não traz saquinho; escolher saquinho no Bling → erro "Venda do Bling vai
    em caixa de papelão."
  - Produto sem peso: `sugestao.embalagemId` nulo e `semMedida` com o SKU.
  - Escolher A: estoque do insumo −1, `chaveDoInsumo` gravada; trocar para B: A +1, B −1; voltar para A: A −1 de novo;
    peso 0 ou acima de 30 recusa; ABERTA recusa "Confira todos os itens antes."; Desfazer de uma linha e Reabrir tiram a
    embalagem e devolvem o insumo; `tirarEmbalagem` devolve.
  - `teste:insumos`: `aoComprarEtiqueta` de um envio da venda com embalagem baixada não cria `envio:<id>:caixa`; sem
    conferência continua criando.
- [ ] **Step 2:** `npm run teste:conferencia` e `npm run teste:insumos` → FAIL nas novas.
- [ ] **Step 3:** implementar. A escrita na conferência é transação com `travar`; a devolução e a baixa do insumo rodam
  depois da transação (as duas abrem a sua). `acertarSituacao` que tira a CONCLUIDA limpa a embalagem e devolve a chave.
- [ ] **Step 4:** `npm run teste:conferencia`, `npm run teste:insumos` e `npm run teste:frete` → PASS.
- [ ] **Step 5: Commit** `git commit -m "Conferencia de vendas: embalagem sugerida pelo canal, gravada e com baixa do insumo" -- <arquivos>`

### Task 3: A embalagem na janela, na venda, no frete e no MCP

**Files:**
- Modify: `src/components/pedidos/JanelaConferencia.jsx` (bloco Embalagem na faixa verde)
- Modify: `src/lib/pedidos/banco.js` (`lerPedidoDeVenda`: embalagem e peso da conferência), `src/lib/mcp/pedidosDeVenda.js`
- Modify: `src/app/pedidos/[id]/page.jsx` ("Conferida · Caixa 2"), `src/components/frete/EnvioDoPedido.jsx` (abre com a
  embalagem e o peso da conferência quando não há envio)
- Test: `scripts/teste-pedidos.js`, `scripts/teste-mcp.js`

- [ ] **Step 1: Testes que falham:** `lerPedidoDeVenda` e o MCP trazem `conferencia.embalagem = { numero, nome, pesoKg }`.
- [ ] **Step 2:** `npm run teste:pedidos` e `npm run teste:mcp` → FAIL.
- [ ] **Step 3:** a janela: concluída e sem embalagem, "Embalagem:" com o número grande, o nome e as medidas, o select
  das do canal, o peso (kg, 3 casas) e o botão "Confirmar embalagem"; sem sugestão, linha âmbar "Sem sugestão: falta peso
  ou medida de X" com link do produto (nova aba). Escolhida: "Caixa 2 · 16×11×6 · 0,350 kg", por quem e quando, "Trocar"
  e "Desfazer". O foco volta ao campo do bipe, menos quando está no bloco da embalagem. A venda mostra a embalagem ao lado
  de "Conferida"; o envio do pedido abre a cotação com a caixa e o peso da conferência.
- [ ] **Step 4:** testes → PASS; conferir na tela (worktree, porta 3007) em 1366 px com os dados `--manter`.
- [ ] **Step 5: Commit**, CLAUDE.md (seção da entrega 2 + linha de Pedidos) e o ritual de fim (lint + suítes).
