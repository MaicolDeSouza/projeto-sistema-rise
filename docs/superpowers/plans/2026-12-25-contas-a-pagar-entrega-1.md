# Contas a pagar, entrega 1 — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O Financeiro ganha "Contas a pagar": conta digitada, categoria de despesa, pagamento (total, parcial, lote, juros/multa e desconto, Desfazer), anexos, aviso diário no Telegram, acessos próprios, MCP, e a conta que nasce sozinha do pedido a fornecedor quando ele é marcado como enviado.

**Architecture:** Tabelas e telas PRÓPRIAS do a pagar (`ContaAPagar` e vizinhas), sem alterar nada do receber. Uma regra pura diz as contas que um pedido de compra deveria ter; `sincronizarContasDoPedidoDeCompra` aplica dentro da transação do Compras. Tela, ações e MCP chamam as mesmas funções de `src/lib/financeiro/pagar/`.

**Tech Stack:** Next.js 16 (ler `node_modules/next/dist/docs/` antes de escrever rota ou página), React 19, Tailwind v4, Prisma 7 + PostgreSQL, zod. JavaScript, sem TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-25-contas-a-pagar-design.md` (ler inteira antes de cada tarefa; "seção N" neste plano é a seção N dela). O molde do que já existe é o receber: `src/lib/financeiro/*.js`, `src/components/financeiro/*`, `src/lib/mcp/financeiro.js`, `scripts/teste-financeiro.js`.

**Fora desta entrega** (entregas 2 e 3, planos próprios): cartão e fatura, compras do AliExpress e do Mercado Livre, recarga do frete, modelos mensais, dólar, carga inicial e carga do Bling. A migration cria as tabelas e colunas deles, mas nenhum código da entrega 1 as usa.

## Global Constraints

- **Não alterar** `src/lib/financeiro/*.js`, `src/components/financeiro/*`, `src/app/financeiro/receber/*`, `src/lib/mcp/financeiro.js` nem as tabelas do receber. Exceção única: `src/app/financeiro/page.jsx`. Importar deles o que serve como está (`centavos`, `diaDe`, `parcelasManuais`, `colunaDate`, `recusa`, `listarContasBancarias`, `lerConfigFinanceira`); o que precisar mudar é **copiado** para `financeiro/pagar/`.
- Identificadores e comentários em português **sem acento**; texto de tela **com acento**. Comentário explica o porquê.
- Dinheiro por `emDinheiro` / `formatoDeMoeda` (`src/lib/dinheiro.js`): `R$1.260,00`, sem espaço. Contas em centavos inteiros.
- "Hoje", "atrasada" e "vence hoje" pelo dia de **São Paulo** (`hojeEmSaoPaulo` de `src/lib/propostas/regras.js`).
- Migration: nome **posterior a `20261225d_conta_pagali`** (`20261226_contas_a_pagar`; conferir `ls prisma/migrations` na hora). `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`; **tirar do SQL todo `DROP INDEX`** de índice que só existe no SQL; índices únicos parciais escritos à mão no SQL; `migrate deploy`; `npx prisma generate`; reiniciar o `next dev`.
- Arquivo `"use server"` só exporta função assíncrona. Toda ação confere o acesso na 1ª linha e toda ação que grava passa por `comAtividade` (`src/lib/atividades/banco.js`).
- Acesso: tudo exige `dado.financeiro`; ler = `tela.financeiro.pagar` (ver); criar/editar/anexar/configurar = (editar); cancelar conta = (excluir); pagar e desfazer = `acao.financeiro.pagar` (executar). Página sem acesso = 404; rota = 403 sem corpo.
- **O Rise só registra o pagamento.** Nada é escrito em Bling, Mercado Livre, Mercado Pago, Loja Integrada nem Pagali; esta entrega não chama nenhum deles.
- Nunca `.catch` numa consulta dentro de transação (25P02).
- Padrões de tela (CLAUDE.md, "Padrões do projeto" e as 10 regras): `propsDoFundo`, "Sair sem salvar?", `ConclusaoDoEnvio`, `CabecalhoOrdenavel`, `NavegacaoDoTopo` + `porPaginaDaUrl`, `LembrarLista`, `BolhaDeAjuda`, cabeçalho fixo, janela com `role="dialog"`, exclusão com janela listando os itens. Sem jargão na tela ("botão de filtro", nunca "chip").
- Testes só escrevem `ZZ-PAG-*` (credor "ZZ PAG *", fornecedor "ZZ Pag *", pedidos de compra de fornecedor ZZ Pag), apagados no começo e no fim; SEM rede.
- Trabalho num **worktree** (`superpowers:using-git-worktrees`) com **banco de teste próprio** (`createdb -T` da cópia local, `DATABASE_URL` do worktree apontando para ele). Antes de começar: `git status` e `git log` na main; não mexer em arquivo modificado por outra sessão.
- Commits por caminho (`git add -- <arquivos> && git commit -m ... -- <arquivos>`), com `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`. Deploy só com o "sobe" do dono.

## Review Focus

1. **Pedido que muda depois de um pagamento** (valor, parcelas, volta a rascunho, cancelado): o pagamento e o que o dono editou ficam; a conta ganha o `aviso`; conta encerrada nunca mostra falta. Teste na tarefa 4.
2. **Dois cliques em "Registrar pagamento"** (ou tela + MCP ao mesmo tempo): um pagamento só. Teste na tarefa 5.
3. **Desconto e juros nos centavos**: conta de R$1.000,00 com desconto de R$30,00 quita abatendo R$1.000,00 e saindo R$970,00; desconto maior que o valor recusado; juros não abatem a conta. Teste nas tarefas 2 e 5.
4. **Parcelas do pedido que não fecham** (R$100,00 em 3; valores digitados somando menos que o total; entrada maior que o total): somam exatamente o total com o resto na última, ou o Salvar recusa com a diferença. Testes nas tarefas 3 e 4.
5. **Corte vazio ou pedido de site**: com `desde` nulo, ou pedido de origem ALIEXPRESS/MERCADO_LIVRE, marcar como enviado não cria conta nem falha. Teste na tarefa 4.

---

## Mapa de arquivos

| Arquivo | Responsabilidade |
| --- | --- |
| `prisma/schema.prisma` + `prisma/migrations/20261226_contas_a_pagar/` | tabelas, enums, índices parciais, categorias semeadas, 3 colunas do Fornecedor |
| `src/lib/financeiro/pagar/regras.js` | puro: número "CP-0001", falta, status, situação, totais, validações da conta e do pagamento |
| `src/lib/financeiro/pagar/doPedidoDeCompra.js` | `contasEsperadasDoPedidoDeCompra` (pura), `parcelasDoPedido` (pura), `sincronizarContasDoPedidoDeCompra` (banco) |
| `src/lib/financeiro/pagar/banco.js` | listar, resumo, ler, criar manual, editar, cancelar, categorias, config |
| `src/lib/financeiro/pagar/pagamento.js` | pagar, pagar em lote, desfazer |
| `src/lib/financeiro/pagar/arquivos.js` | anexos |
| `src/lib/financeiro/pagar/avisos.js` | aviso diário do Telegram |
| `src/lib/financeiro/pagar/atividades.js`, `lista.js` | descritores do `comAtividade`; filtros e caminho da lista |
| `src/app/financeiro/pagar/{page.jsx,acoes.js}`, `src/app/api/financeiro/pagar/anexos/[id]/route.js` | lista, ações, download |
| `src/components/financeiro/pagar/*` | `TabelaDeContasAPagar`, `TopoDasContasAPagar`, `SituacaoDaContaAPagar`, `FiltrosDasContasAPagar`, `JanelaDePagamento`, `JanelaDaContaAPagar`, `JanelaNovaContaAPagar`, `JanelaDaConfiguracao` |
| `src/lib/compras/banco.js`, `src/components/compras/BlocosDoPedido.jsx`, `src/components/compras/ParcelasDoPedido.jsx` (novo) | parcelas no pedido e a ligação com as contas |
| `src/components/cadastros/FormularioParceiro.jsx`, `src/app/cadastros/acoes.js` | forma padrão, prazos e categoria do Fornecedor |
| `src/lib/mcp/contasAPagar.js`, `src/lib/mcp/compras.js`, `src/lib/mcp/servidor.js` | ferramentas |
| `src/lib/tour/contasAPagar.js` | passos do "?" |
| `scripts/teste-pagar.js` | `npm run teste:pagar` |

---

### Task 1: Banco e acessos

**Files:** Modify `prisma/schema.prisma`, `src/lib/acessos/recursos.js`, `src/lib/acessos/semeadura.js` (só se o Administrador não for derivado do catálogo), `package.json` (`"teste:pagar": "node scripts/teste-pagar.js"`); Create `prisma/migrations/20261226_contas_a_pagar/migration.sql`, `scripts/teste-pagar.js` (cabeça copiada do `teste-financeiro.js`: `conferir`, `limpar` de ZZ-PAG, `--manter`).

**Interfaces — Produces** (campos e tipos exatos na seção 5):
- Enums `OrigemDaContaAPagar (COMPRA|SITE|FRETE|MODELO|FATURA|AJUSTE|MANUAL|BLING)`, `StatusDaContaAPagar (ABERTA|PARCIAL|QUITADA|CANCELADA|NA_FATURA)`, `TipoDeAnexoDeContaAPagar (BOLETO|NOTA_FISCAL|COMPROVANTE|OUTRO)`, `StatusDoModeloMensal (ATIVO|PAUSADO|ENCERRADO)`.
- Modelos `ContaAPagar`, `PagamentoDeContaAPagar`, `AnexoDeContaAPagar`, `CategoriaDeDespesa`, `CartaoDeCredito`, `ModeloDeContaMensal`, `ParcelaDoPedidoDeCompra`, `ConfigDeContasAPagar` com os campos da seção 5. Relações novas em `ContaBancaria`, `Fornecedor` e `PedidoDeCompra` (sem coluna nova nelas além das três do Fornecedor: `formaDePagamentoPadrao`, `prazosDePagamento Int[] @default([])`, `categoriaDeDespesaId`).
- No SQL, à mão: os 5 únicos parciais (`WHERE "status" <> 'CANCELADA'`), as 11 categorias com id fixo e `ordem` 1 a 11, e a linha `ConfigDeContasAPagar` id `pagar` com `desde` nulo.
- Recursos `tela.financeiro.pagar` (sub de `tela.financeiro`, "Financeiro › Contas a pagar") e `acao.financeiro.pagar` ("Registrar e desfazer pagamento de contas").

- [ ] **Step 1:** Testes no bloco "Banco": as 11 categorias existem com os ids `mercadoria, insumos, frete, importacao, impostos, fixas, sistemas, servicos, taxas, retirada, outras`; `configDeContasAPagar.findUnique({ id: "pagar" }).desde === null`; criar duas `ContaAPagar` com o mesmo `(pedidoDeCompraId, parcela)` e origem COMPRA falha (P2002), e passa quando a primeira está CANCELADA; `RECURSOS` contém os dois ids novos. No `teste:acessos`, acrescentar os dois à lista esperada.
- [ ] **Step 2:** `npm run teste:pagar` → FALHA (modelo não existe).
- [ ] **Step 3:** Schema, migration, `migrate deploy` no banco do worktree, `prisma generate`, recursos.
- [ ] **Step 4:** `npm run teste:pagar` e `npm run teste:acessos` passam; `npm run teste:financeiro` continua passando.
- [ ] **Step 5:** Commit.

### Task 2: Regras puras

**Files:** Create `src/lib/financeiro/pagar/regras.js`; Test: bloco "Regras".

**Interfaces — Produces:**
- `numeroDaContaAPagar(numero) => "CP-0001"`.
- `faltaAPagar(conta) => number` (`valor − valorPago`, nunca negativo; **0 quando a conta tem `aviso.tipo` em `pedirDevolucao | parcelaSobrou`**, a conta encerrada).
- `statusPeloPago({ valor, valorPago, status }) => "ABERTA" | "PARCIAL" | "QUITADA"` (CANCELADA e NA_FATURA não passam por aqui).
- `situacaoDaContaAPagar(conta, hoje) => { chave, texto, tom, dias }`, `chave` em `CANCELADA | PAGA | NA_FATURA | PARCIAL | A_CONFIRMAR | ATRASADA | VENCE_HOJE | A_VENCER`. Ordem de decisão: cancelada, quitada, na fatura, depois vencimento (atrasada e vence hoje ganham de parcial e de a confirmar), depois `valorAConfirmar`, depois parcial. Textos: "Cancelada", "Paga", "Na fatura", "Parcial", "A confirmar", "Atrasada", "Vence hoje", "A vencer".
- `validarContaManual(dados) => { ok, erros }`: credor (fornecedorId ou nome) obrigatório, categoria obrigatória, valor > 0, vencimento válido, 1 a 60 parcelas, descrição até 200.
- `validarPagamento({ valor, juros = 0, desconto = 0, data }, conta, hoje) => { ok, erro }` com as frases: "A conta está cancelada.", "Esta conta é paga pela fatura do cartão.", "Informe um valor maior que zero.", "O valor passa do que falta (R$X).", "O desconto não pode passar do valor.", "Juros e desconto não podem ser negativos.", "A data não pode ser no futuro."
- `saiDoBanco({ valor, juros, desconto }) => number` (centavos: valor + juros − desconto).
- `totaisDoTopoAPagar(contas, hoje) => { atrasadas, hoje, seteDias, aPagar }`, cada um `{ valor, n }`, só ABERTA e PARCIAL, pela falta; "sete dias" = de amanhã a hoje+7.
- `contaAPagarParaTela(conta, hoje)` (o formato que a tabela e o MCP leem: número, credor, descrição, categoria, parcela "1/3", valor, falta, vencimento, situação, `temAnexo`, `aviso`).

- [ ] **Step 1:** Testes: `numeroDaContaAPagar(31) === "CP-0031"`; `saiDoBanco({ valor: 1000, juros: 0, desconto: 30 }) === 970` e `saiDoBanco({ valor: 100.1, juros: 0.2, desconto: 0 }) === 100.3`; `validarPagamento` com desconto 30.01 em valor 30 recusa com a frase; valor 100.01 sobre falta 100 recusa "O valor passa do que falta (R$100,00)."; data de amanhã recusa; conta NA_FATURA recusa; situação: vencida ontem e parcial → ATRASADA `dias: 1`; vence hoje às 23h de SP com o UTC já no dia seguinte → VENCE_HOJE; `valorAConfirmar` a vencer → A_CONFIRMAR; quitada vencida → PAGA; `faltaAPagar` de conta com `aviso.tipo "pedirDevolucao"`, valor 100 e pago 40 → 0; totais do topo com 1 atrasada de 240, 2 de hoje somando 1380 e uma NA_FATURA de 500 → a NA_FATURA fora.
- [ ] **Step 2:** FALHA. **Step 3:** Implementar. **Step 4:** passa. **Step 5:** Commit.

### Task 3: As contas que um pedido de compra deveria ter (pura)

**Files:** Create `src/lib/financeiro/pagar/doPedidoDeCompra.js` (só as funções puras); Test: bloco "Contas esperadas".

**Interfaces — Produces:**
- `parcelasDoPedido({ total, entrada, linhas, enviadoEm }) => { ok, erro?, parcelas: [{ parcela, valor, vencimento: "AAAA-MM-DD" }] }`. `linhas` = `[{ parcela, dias?, vencimento?, valor? }]`. Vencimento = o fixo, senão `enviadoEm` (dia de SP) + `dias`, senão o dia do envio. Valor = o digitado; as sem valor dividem por igual `total − entrada − digitados`, centavos na última sem valor. Erros: "A entrada passa do total do pedido.", "As parcelas somam R$X e o pedido, menos a entrada, é R$Y." (quando todas têm valor e não fecha, ou o resto fica negativo).
- `linhasPelosPrazos(prazos: number[]) => [{ parcela, dias }]` (pedido novo copia do fornecedor; `[]` → `[]`).
- `contasEsperadasDoPedidoDeCompra(pedido, { fornecedor, config }) => { gera: boolean, cancelar: boolean, encerrar: boolean, contas: [{ parcela, parcelas, valor, vencimento, forma, descricao, categoriaId, quitar: null | { data }, aviso: null | { tipo, texto } }] }`.

Regras fixadas (seções 4 e 6.1):
- `gera` só com `pedido.origem === "RISE"`, status ENVIADO, PARCIAL ou FINALIZADO, `config.desde` preenchido e `enviadoEm` (dia SP) ≥ `config.desde`. Fora disso `gera: false` e `contas: []`.
- `cancelar: true` com status RASCUNHO ou CANCELADO; `encerrar: true` só com CANCELADO.
- Total = `totaisDoPedido(pedido).total` (`src/lib/compras/regras.js`).
- Entrada > 0: conta `parcela: 0`, descrição "PC-0073 · Entrada", `quitar: { data: dia do envio }`.
- Sem linhas de parcela: uma conta `parcela: 1` com o resto, vencendo no dia do envio; `aviso { tipo: "semPrazo", texto: "Complete a forma e o vencimento." }` quando a forma é nula ou é BOLETO; PIX sem linhas não leva aviso.
- Forma CARTAO nesta entrega: contas comuns com `aviso { tipo: "cartaoSemFatura", texto: "Compra no cartão: confira o vencimento pela fatura." }`.
- Fornecedor com `moedaLista === "USD"` nesta entrega: contas em reais com `aviso { tipo: "dolarEstimado", texto: "Fornecedor em dólar: valor em reais estimado pelo pedido." }`.
- `descricao`: "PC-0073" (o número do pedido formatado como a tela de Compras formata); `forma`: PIX → "Pix", BOLETO → "Boleto", CARTAO → "Cartão".
- `categoriaId`: `fornecedor.categoriaDeDespesaId ?? "mercadoria"`.

- [ ] **Step 1:** Testes com objetos literais: total 100, 3 linhas sem valor com dias `[28, 35, 42]`, envio 2026-12-10 → valores `[33.33, 33.33, 33.34]`, vencimentos `["2027-01-07","2027-01-14","2027-01-21"]`; total 1000, entrada 100, 2 linhas (a 1ª com valor 500) → entrada 100 quitada + `[500, 400]`; duas linhas com valores 300 e 300 em total 1000 → `ok: false` com "As parcelas somam R$600,00 e o pedido, menos a entrada, é R$1.000,00."; entrada 1200 em total 1000 → erro da entrada; pedido BOLETO sem linhas → 1 conta com aviso `semPrazo`; PIX sem linhas → 1 conta sem aviso; RASCUNHO → `gera: false, cancelar: true`; CANCELADO → `encerrar: true`; origem ALIEXPRESS enviado → `gera: false, cancelar: false, contas: []`; `config.desde` nulo → `gera: false`; enviado em 2026-11-30 com `desde` 2026-12-01 → `gera: false`; fornecedor com categoria `insumos` → todas com ela.
- [ ] **Step 2-5:** falha, implementar, passa, commit.

### Task 4: Sincronizar com o pedido de compra, e as parcelas no pedido

**Files:** Modify `src/lib/financeiro/pagar/doPedidoDeCompra.js`, `src/lib/compras/banco.js` (`criarPedido`, `lerPedido`, `salvarPedido`, `mudarStatus`, `reabrirPedido`); Test: bloco "Sincronização"; `npm run teste:compras`.

**Interfaces:**
- Consumes: T1, T2, T3.
- Produces: `sincronizarContasDoPedidoDeCompra(pedidoId, tx = prisma, { agora = new Date() } = {}) => { criadas, atualizadas, canceladas, encerradas, avisos }`.
- `salvarPedido(id, entrada)` passa a aceitar `entrada.parcelas: [{ dias?, vencimento?, valor? }]` (substitui as linhas de `ParcelaDoPedidoDeCompra` do pedido; valida com `parcelasDoPedido` e devolve o erro dela). **No pedido FINALIZADO aceita só `formaPagamento`, `entrada` e `parcelas`** (qualquer outro campo presente → "Pedido finalizado: só o pagamento pode mudar."); CANCELADO continua recusando tudo.
- `criarPedido(fornecedorId)` grava `formaPagamento` e as linhas de `linhasPelosPrazos` do fornecedor. `lerPedido(id)` devolve `parcelas` (linhas) e `contas: [{ id, numero, parcela, valor, valorPago, vencimento, status, aviso }]`.

Regras fixadas (tabela da seção 6.1): casa pela `parcela` entre as contas origem COMPRA não canceladas do pedido; `canceladaAMao` da mesma parcela impede recriar. Conta ABERTA sem pagamento vivo e sem `editadaAMao` → atualiza valor, vencimento, `vencimentoOriginal`, forma, categoria, credor, `valorDaOrigem`, aviso. Com pagamento vivo ou `editadaAMao` e esperado diferente de `valorDaOrigem` → não mexe e grava `aviso { tipo: "pedidoMudou", texto: "O pedido mudou: parcela de R$X para R$Y." }`; `valorDaOrigem` nulo → só refaz a base, sem aviso. Parcela que sobrou ou `cancelar`: sem pagamento → CANCELADA; com pagamento → fica QUITADA com `aviso` `parcelaSobrou` ("O pedido não tem mais esta parcela.") ou, com `encerrar`, `pedirDevolucao` ("Pedido cancelado: pedir devolução ao fornecedor."). Volta a rascunho com pagamento: a conta fica como está (sem aviso) e no novo envio volta a acompanhar. A entrada (`quitar`) cria o pagamento `automatico: true`, sem conta bancária, uma vez só. Idempotente: a 2ª chamada devolve tudo zero e não sobe `atualizadoEm`. Chamada dentro da transação de `mudarStatus`, `salvarPedido` e `reabrirPedido`.

- [ ] **Step 1:** Testes (fornecedor "ZZ Pag Fornecedor", pedidos criados pelo `criarPedido`; `desde` gravado no começo do bloco e restaurado no fim): (a) fornecedor com `prazosDePagamento [28, 35, 42]` e forma BOLETO → pedido novo nasce com 3 linhas e BOLETO; (b) `mudarStatus(id, "ENVIADO")` cria 3 contas ABERTA somando o total; a 2ª sincronização devolve zeros e o `atualizadoEm` das 3 é o mesmo; (c) entrada 100 → conta parcela 0 QUITADA com 1 pagamento `automatico`, e a 2ª sincronização não cria outro; (d) `salvarPedido` mudando para 2 parcelas sem pagamento → 2 abertas e a 3ª CANCELADA; (e) com pagamento de 50 na parcela 1 e o pedido mudando de valor → valor da conta igual, `aviso.tipo "pedidoMudou"`; (f) conta com vencimento editado à mão (`editadaAMao`) → a releitura não muda o vencimento; (g) volta a RASCUNHO: sem pagamento CANCELADA, com pagamento intacta; novo envio recria só as que faltam; (h) CANCELADO com pagamento → QUITADA, `aviso.tipo "pedirDevolucao"`, `faltaAPagar === 0`; (i) FINALIZADO: `salvarPedido` com `parcelas` novas passa e as contas acompanham; com `observacoes` junto recusa com a frase; (j) `desde` nulo → enviar não cria conta e devolve `ok`; (k) parcelas somando menos que o total → `salvarPedido` recusa com a frase da T3 e nada é gravado; (l) `lerPedido` traz `parcelas` e `contas` na ordem da parcela.
- [ ] **Step 2:** FALHA. **Step 3:** Implementar e ligar nos quatro pontos do `banco.js`. **Step 4:** `npm run teste:pagar && npm run teste:compras` passam. **Step 5:** Commit.

### Task 5: Pagamento e o resto do banco

**Files:** Create `src/lib/financeiro/pagar/pagamento.js`, `src/lib/financeiro/pagar/banco.js`, `src/lib/financeiro/pagar/lista.js`; Test: blocos "Pagamento" e "Banco".

**Interfaces — Produces** (todas `{ ok: true, ... }` ou `{ ok: false, erro }`; `quem` = login):
- `comContaAPagarTravada(contaId, corpo)` (cópia do `comContaTravada`, `SELECT ... FOR UPDATE` em `"ContaAPagar"`).
- `pagarConta(contaId, { valor, juros, desconto, data, forma, contaBancariaId, observacao, faltaVista, valorConfirmado }, quem, { hoje }) => { ok, conta, pagamento }`. `faltaVista` diferente da falta real depois da trava → `{ ok: false, erro: "A conta mudou: falta R$X.", mudou: true }`. Conta `valorAConfirmar` exige `valorConfirmado` (vira o `valor` da conta e limpa a marca) senão "Confirme o valor da conta.". Grava `valorEmReais = saiDoBanco(...)`.
- `MAXIMO_DO_LOTE = 200`; `pagarContas(ids, { data, forma, contaBancariaId, observacao, faltasVistas }, quem) => { ok, pagas: [{ id, valor }], recusadas: [{ id, erro }], total }`: uma transação por conta; recusa no lote, com o motivo, conta `valorAConfirmar` ("Confirme o valor antes de pagar em lote.") e `moeda` USD.
- `desfazerPagamento(pagamentoId, quem) => { ok, conta }`: recusa `automatico` ("Pagamento automático não se desfaz à mão: mude a origem.") e já desfeito; conta encerrada cujo último pagamento vivo sai fica CANCELADA.
- `listarContasAPagar({ origem, situacao, busca, de, ate, categoriaId, fornecedorId, pedidoDeCompraId, ordenar, direcao, pagina, porPagina }, { hoje }) => { contas, total }`. `origem` (botões de filtro): `todas | fornecedores | sites | cartoes | fixas | outras` (mapa da seção 9, em `lista.js` como `ORIGENS_DA_LISTA`); `situacao`: `abertas | atrasadas | hoje | seteDias | aConfirmar | pagasNoMes | pagas | naFatura | canceladas | todas` (`SITUACOES_DA_LISTA`; padrão `abertas`). Busca por credor, descrição, documento, "CP-12"/"12" e "PC-73". Ordenação no banco; `falta` e `situacao` em memória antes de paginar.
- `resumoDasContasAPagar({ origem }, { hoje }) => { atrasadas, hoje, seteDias, aPagar, pagoNoMes }` (`pagoNoMes` = soma de `valorEmReais` dos pagamentos vivos com `data` no mês de SP).
- `lerContaAPagar(id)` (com pagamentos e o nome da conta bancária, anexos, categoria, fornecedor `{ id, nome }`, pedido de compra `{ id, numero }`).
- `criarContasAPagarManuais(dados, quem) => { ok, contas }` (`validarContaManual` + `parcelasManuais`; origem MANUAL; `fornecedorId` preenche `nomeDoCredor` com o nome do cadastro; aceita `pedidoDeCompraId`).
- `editarContaAPagar(id, { vencimento, valor, categoriaId, descricao, forma, documento, observacoes }, quem)`: mudar valor ou vencimento de conta COMPRA marca `editadaAMao` e zera `valorDaOrigem`; valor abaixo do já pago recusado; cancelada não edita; editar o valor limpa `valorAConfirmar`.
- `cancelarContaAPagar(id, motivo, quem)`: recusa com pagamento vivo ("Desfaça os pagamentos antes de cancelar.") e sem motivo; grava `canceladaAMao`.
- `listarCategorias({ soAtivas })`, `salvarCategoria({ id?, nome, ativa })` (nome único; `mercadoria`, `frete`, `taxas` e `outras` não desativam: "Esta categoria é usada pelas contas automáticas."), `lerConfigDoAPagar()`, `salvarConfigDoAPagar({ desde })` (data válida ou nulo).
- `CAMINHO_DA_LISTA_A_PAGAR = "/financeiro/pagar"`.

- [ ] **Step 1:** Testes: parcial 40 de 100 → PARCIAL, `valorPago 40`; mais 60 → QUITADA com `quitadaEm`; R$0,01; **conta 1000 com `valor 1000, desconto 30` → QUITADA, `valorEmReais 970`**; `valor 500, juros 12.5` → PARCIAL, `valorPago 500`, `valorEmReais 512.5`; acima do que falta recusada; **duas `pagarConta` do valor cheio em `Promise.all` → exatamente uma `ok`**; `faltaVista` errada → `mudou: true` e nada gravado; desfazer → volta a ABERTA, pagamento continua na tabela com `desfeitoEm` e `desfeitoPor`; desfazer o automático da entrada recusa; conta `valorAConfirmar` sem `valorConfirmado` recusa e com ele grava o valor novo; lote de 3 com uma já quitada → 2 pagas, 1 recusada com motivo, `total` certo; lote com conta a confirmar → recusada com a frase; lista: `origem: "fornecedores"` só traz COMPRA; `situacao: "abertas"` não traz NA_FATURA nem QUITADA; busca "CP-" + número e "PC-" + número do pedido acham; ordenar por valor desc; `pagoNoMes` soma 970 + 512,50 e ignora o desfeito; `criarContasAPagarManuais` com valor 100 em 3 → `[33.33, 33.33, 33.34]` mensais; sem categoria recusa; editar vencimento de conta COMPRA marca `editadaAMao`; cancelar com pagamento vivo recusa; `salvarCategoria` com nome repetido recusa e desativar `mercadoria` recusa; `salvarConfigDoAPagar({ desde: "2026-12-01" })` grava e `{ desde: null }` limpa.
- [ ] **Step 2-5:** falha, implementar, passa, commit.

### Task 6: Anexos

**Files:** Create `src/lib/financeiro/pagar/arquivos.js`, `src/app/api/financeiro/pagar/anexos/[id]/route.js`; Test: bloco "Anexos"; `teste:acessos` (guarda).

**Interfaces — Produces:** `RAIZ_A_PAGAR` (`dados/financeiro/pagar`), `anexarNaContaAPagar(contaId, { bytes, nomeOriginal, tipo }, quem) => { ok, anexo }`, `excluirAnexoDaContaAPagar(anexoId, quem) => { ok }`, `caminhoDoAnexoAPagar(anexo) => string`, `anexosDoPedidoDeCompra(pedidoDeCompraId) => [{ tipo: "COMPROVANTE" | "NOTA_FISCAL", nomeOriginal, url }]` (os `ComprovanteDePagamentoCompra` e `NotaFiscalCompra` do pedido, só leitura, pelas rotas que o Compras já tem). Reusa `prepararArquivo` de `src/lib/propostas/arquivos.js` (PDF/JPG/PNG pelos bytes, 20 MB); arquivo em `dados/financeiro/pagar/<contaId>/<32 hex>.<ext>`. Rota: 403 sem `dado.financeiro` + `tela.financeiro.pagar` (ver), `Cache-Control: no-store`.

- [ ] **Step 1:** Testes: PDF mínimo anexa em conta ABERTA, QUITADA e CANCELADA; os 4 tipos aceitos e um 5º recusado; `.pdf` com bytes de texto recusado; `nomeOriginal "../../.env"` não escapa da pasta; excluir apaga linha e arquivo; `lerContaAPagar` traz os anexos; `anexosDoPedidoDeCompra` de um pedido ZZ Pag com 1 comprovante devolve 1 item.
- [ ] **Step 2-5:** falha, implementar, passa (`teste:pagar`, `teste:acessos`), commit.

### Task 7: Ações, cartão do Financeiro e a lista

**Files:** Create `src/app/financeiro/pagar/{page.jsx,acoes.js}`, `src/lib/financeiro/pagar/atividades.js`, `src/components/financeiro/pagar/{TabelaDeContasAPagar,TopoDasContasAPagar,SituacaoDaContaAPagar,FiltrosDasContasAPagar}.jsx`; Modify `src/app/financeiro/page.jsx` (o cartão deixa de ser `emBreve`), `scripts/teste-atividades.js`.

**Interfaces — Produces (ações, todas com `comAtividade`):** `pagarContaAcao(id, dados)`, `pagarContasAcao(ids, dados)`, `desfazerPagamentoAcao(pagamentoId)`, `criarContasAPagarAcao(dados)`, `editarContaAPagarAcao(id, dados)`, `cancelarContaAPagarAcao(id, motivo)`, `anexarNaContaAPagarAcao(formData)`, `excluirAnexoDaContaAPagarAcao(anexoId)`, `salvarCategoriaAcao(dados)`, `salvarConfigDoAPagarAcao(dados)`, e `lerContaAPagarAcao(id)` (leitura, para a janela).

Tela (seção 9; o desenho em texto de lá é o contrato). Linha-guia: o operador vê primeiro **o que está atrasado e o que vence hoje**; a ação principal é **Pagar**. Cartão do Financeiro: "2 atrasadas · R$1.240,00" em vermelho / "3 vencem hoje" / "Tudo em dia"; sem acesso, some. Lista: URL `?origem=&situacao=&busca=&de=&ate=&ordenar=&direcao=&pagina=&por=`; cinco números do topo clicáveis; colunas Vencimento (com "(3 d)" na atrasada), A quem pagar, Descrição (link "PC-0073" para o pedido quando há), Categoria, Parc., Valor, Falta, Situação (ponto + texto, 📎 com anexo, "!" com o texto do aviso na bolha) e o botão **Pagar** por linha; quadradinho por linha e "Pagar marcadas (N)" no pé, apagado sem marcação. Valor com "~" na frente quando `valorAConfirmar`. No cabeçalho: "?", ⚙ e "+ Nova conta" (o botão "Contas fixas" entra na entrega 2). Sem `acao.financeiro.pagar` os botões Pagar ficam apagados com o motivo no `title`; só com `ver`, selo "Somente leitura".

- [ ] **Step 1:** Em `teste-atividades.js`, acrescentar as 10 ações que gravam a `ACOES_QUE_REGISTRAM` → `npm run teste:atividades` FALHA.
- [ ] **Step 2:** Implementar ações e descritores → `teste:atividades` e `teste:acessos` passam.
- [ ] **Step 3:** Implementar página e componentes. Chamar a skill `frontend-design` com as 10 regras como restrição e depois `ecc:make-interfaces-feel-better`.
- [ ] **Step 4:** Conferir no navegador a 1366 px, com o banco do worktree e `npm run teste:pagar -- --manter` (deixa ~12 contas ZZ PAG variadas: atrasada, hoje, a vencer, parcial, a confirmar, paga, cancelada, com anexo, com aviso, de pedido): os 5 números, cada botão de filtro, cada situação, ordenar por Valor, 100 por página, a busca, voltar de uma janela mantendo a lista, e a tela sem `dado.financeiro` (404). `npm run lint` e `npx eslint --rule '{"no-undef":"error"}' src/`.
- [ ] **Step 5:** Commit.

### Task 8: Janelas (pagamento, conta, nova conta, configuração) e o "?"

**Files:** Create `src/components/financeiro/pagar/{JanelaDePagamento,JanelaDaContaAPagar,JanelaNovaContaAPagar,JanelaDaConfiguracao}.jsx`, `src/lib/tour/contasAPagar.js`; Modify `TabelaDeContasAPagar.jsx`, `page.jsx`.

**Interfaces — Consumes:** as ações da T7; `JanelaContasBancarias` do receber, importada sem alterar.

Contrato (seção 9):
- **JanelaDePagamento:** Data (hoje), Conta de saída (as ativas), Forma (a da conta), Valor (o que falta), Juros/multa, Desconto (os três com "R$" fixo no campo, `ComSimbolo`), a linha "Sai do banco: R$X" recalculada a cada tecla, Observação e "Anexar comprovante" (enviado depois de o pagamento dar certo). Valor e Desconto dentro de uma faixa que os envolve. Conta a confirmar: o campo "Valor da conta" aparece primeiro e é obrigatório. No lote: sem Valor, Juros nem Desconto; lista das contas e o total; as que não entram aparecem riscadas com o motivo. "Registrar pagamento" apagado com o motivo no `title`. Resposta `mudou` relê a conta e mostra a falta nova. Sucesso: `ConclusaoDoEnvio`.
- **JanelaDaContaAPagar** (clique na linha), abas **Dados** (credor, pedido com link, categoria, valor, vencimento com "original: dd/mm" quando mudou, forma, documento, observações; mudar valor de conta de pedido pede confirmação), **Pagamentos** (data, valor, juros, desconto, saiu do banco, conta, quem; **Desfazer** em cada um, com pergunta; o automático sem botão) e **Anexos** (tipo, enviar, baixar, excluir com janela; abaixo, "Do pedido de compra", só leitura). Rodapé: "Cancelar conta" (pede o motivo; apagado com pagamento) e Salvar. "Sair sem salvar?" com alteração.
- **JanelaNovaContaAPagar:** A quem pagar (busca fornecedor do cadastro ou aceita o nome digitado), Descrição, Categoria, Valor, 1º vencimento, Parcelas (1 a 60, com a prévia das parcelas), Forma, Documento, Observações, e "Pedido de compra" opcional (busca pelo número).
- **JanelaDaConfiguracao** (⚙), abas **Categorias** (lista com renomear, ativar/desativar, "+ Categoria"; as quatro fixas sem o botão de desativar, com o motivo na bolha) e **Geral** ("Gerar contas das compras a partir de" [data], com a bolha explicando que vale dali em diante; atalho "Contas bancárias").
- **Tour** (só pelo "?"): topo, botões de filtro, situação, Pagar, Pagar marcadas, Nova conta, ⚙; `data-tour` nos elementos.

- [ ] **Step 1:** Implementar.
- [ ] **Step 2:** No navegador (mesmo banco da T7), clicando de verdade: pagar parcial e total, com juros, com desconto que quita, lote de 2, desfazer, confirmar valor de conta a confirmar, anexar PDF antes e depois do pagamento, excluir anexo, editar vencimento, cancelar com motivo, nova conta em 3 parcelas ligada a um pedido, criar e desativar categoria, gravar e limpar a data de corte, Esc e clique fora com e sem alteração, e o "?". Capturas a 1366 px.
- [ ] **Step 3:** `npm run lint`; Commit.

### Task 9: Pedido de compra e Fornecedor (tela)

**Files:** Create `src/components/compras/ParcelasDoPedido.jsx`; Modify `src/components/compras/BlocosDoPedido.jsx` (bloco Pagamento), a ação de salvar do pedido em `src/app/compras/pedidos/` (achar com `grep -rn "salvarPedido" src/app/compras`), `src/components/cadastros/FormularioParceiro.jsx`, `src/app/cadastros/acoes.js` (esquema e gravação do Fornecedor), `src/lib/mcp/cadastros.js` (o fornecedor lido traz os três campos).

**Interfaces — Consumes:** `salvarPedido` com `parcelas`, `lerPedido` com `parcelas` e `contas` (T4); `listarCategorias` (T5).

Contrato:
- **Bloco Pagamento do pedido:** abaixo de Forma/Parcelas/Entrada, a tabela das parcelas: nº, "Prazo (dias)" ou "Vencimento" (um botão troca entre os dois por linha), Valor (em branco = divide por igual, mostrado em cinza), "+ Adicionar parcela" e o X; pé com a soma e, quando não fecha, a diferença em vermelho e o Salvar apagado com o motivo. O campo "Parcelas" (número) passa a seguir a quantidade de linhas. Depois de enviado: ao lado de cada parcela, a situação da conta (`SituacaoDaContaAPagar`) e o link "CP-0031", **só com `dado.financeiro` e `tela.financeiro.pagar` em ver** (cortado no servidor). O pagamento não é registrado ali. No pedido FINALIZADO o bloco Pagamento continua editável, com o seu próprio Salvar; o resto segue travado.
- **Fornecedor:** "Forma de pagamento padrão" (Pix / Boleto / Cartão / nenhuma), "Prazos (dias após o envio)" como texto "28/35/42" (aceita `/`, `,` e espaço; grava `Int[]` crescente; cada um de 0 a 365; até 12) e "Categoria de despesa" (as ativas). O texto livre `condicoesPagamento` fica como está.

- [ ] **Step 1:** Testes no `teste:pagar`: a função pura que lê o texto dos prazos (`prazosDoTexto("28/35/42") → [28, 35, 42]`, `"42, 28" → [28, 42]`, `"abc" → erro "Prazos: use dias separados por barra, como 28/35/42."`, `"400"` → erro) em `src/lib/financeiro/pagar/regras.js`; salvar o fornecedor ZZ Pag pela ação grava os três campos; a projeção do pedido sem `dado.financeiro` não traz `contas`. **Step 2:** FALHA.
- [ ] **Step 3:** Implementar. **Step 4:** No navegador: fornecedor com prazos, pedido novo já com as 3 linhas, mudar um valor e ver a soma, enviar, ver as 3 contas com link, finalizar e trocar um vencimento. `teste:pagar`, `teste:compras`, `teste:cadastros`, `teste:acessos` passam. **Step 5:** Commit.

### Task 10: Telegram

**Files:** Create `src/lib/financeiro/pagar/avisos.js`; Modify `src/lib/telegram/avisosTipos.js` (tipo `contasAPagar`, rótulo "Contas a pagar: vence hoje, atrasadas e próximos 3 dias"), `src/lib/telegram/avisos.js` (mapa de tipos; destinatário filtrado por `destino.financeiro` **e** `tela.financeiro.pagar` em ver), `src/lib/telegram/texto.js`, `scripts/teste-telegram.js`.

**Interfaces — Produces:** `avisoDasContasAPagar({ agora }) => null | { chave: "contas-pagar:<AAAA-MM-DD>", hoje, atrasadas, proximas, contas, url: "/financeiro/pagar" }`. Sai a partir de `ConfigFinanceira.telegramHora` (lida, não alterada). Texto fixado: 1ª linha `Contas a pagar: 2 vencem hoje (R$1.380,00) · 1 atrasada (R$240,00) · 3 nos próximos 3 dias (R$2.150,00)` (só as partes que existem; singular "1 vence hoje"), depois até 5 linhas `• <credor> · R$X · hoje | há N dias | em N dias`, atrasadas primeiro, depois hoje, depois as próximas; conta a confirmar mostra "valor a confirmar" no lugar do valor. Entram ABERTA e PARCIAL pela falta; ficam fora NA_FATURA, quitadas e canceladas.

- [ ] **Step 1:** Testes no `teste:telegram` (Telegram falso): antes da hora não sai; na hora sai uma vez; segunda volta no mesmo dia não repete; sem nada devido não sai; só com conta em 3 dias sai; conta em 4 dias não entra; o texto exato para 2 hoje + 1 atrasada + 3 próximas; usuário com `dado.financeiro` mas sem `tela.financeiro.pagar` não recebe; o aviso do receber continua saindo igual.
- [ ] **Step 2-5:** falha, implementar, passa (`teste:telegram`, `teste:pagar`), commit.

### Task 11: MCP

**Files:** Create `src/lib/mcp/contasAPagar.js`; Modify `src/lib/mcp/servidor.js` (registrar como as do financeiro, linha 34; uma linha nas `INSTRUCOES`), `src/lib/mcp/compras.js` (`montarPedidoDeCompra` aceita `parcelas: [{ dias?, vencimento?, valor? }]`; `lerPedidoDeCompra` devolve `parcelas` e, com o acesso financeiro, `contas`), `scripts/teste-mcp.js`.

**Interfaces — Produces:** `FERRAMENTAS_DO_A_PAGAR_LEITURA = [resumoDasContasAPagar, listarContasAPagar, lerContaAPagar, lerConfiguracaoDoAPagar]`; `FERRAMENTAS_DO_A_PAGAR_ESCRITA = [criarContaAPagar, editarContaAPagar, pagarConta, pagarContas, desfazerPagamento, cancelarContaAPagar, configurarContasAPagar]`, no formato das de `src/lib/mcp/financeiro.js`, em dois passos (`doisPassos.js`: sem `confirmo` devolve `previa: true` e nada grava). `pagarConta` exige `faltaVista` e `pagarContas`, `faltasVistas`. `configurarContasAPagar` cobre categoria (criar, renomear, ativar/desativar) e a data de corte. `salvarContaFixa` e `ajustarFatura` entram na entrega 2. Do credor só o nome; texto livre passa pela mesma máscara do receber (telefone, e-mail, CPF/CNPJ) e texto com a máscara é recusado na gravação. Anexo: `lerContaAPagar` lista (tipo, nome, data), nunca os bytes. Cada escrita confirmada grava `mcp.<ferramenta>` nas atividades.

- [ ] **Step 1:** Testes no `teste:mcp`: as 11 na lista; sem `dado.financeiro` todas recusam; com `tela.financeiro.pagar` ver e sem `acao.financeiro.pagar`, `pagarConta` recusa e `listarContasAPagar` funciona; **com os acessos do receber e sem os do a pagar, todas recusam** (um não dá o outro); `pagarConta` sem `confirmo` → `previa: true` com "Sai do banco" na prévia e nada gravado; com `confirmo` e `faltaVista` certa grava e aparece `mcp.pagarConta` nas atividades; `faltaVista` errada recusa; `criarContaAPagar` em 2 parcelas; `configurarContasAPagar` grava o corte; `montarPedidoDeCompra` com `parcelas` grava as linhas; `lerPedidoDeCompra` sem o financeiro não traz `contas`; observação com telefone volta mascarada.
- [ ] **Step 2-5:** falha, implementar, passa (`teste:mcp`, `teste:pagar`), commit.

### Task 12: Fechamento

- [ ] **Step 1:** `npm run lint`, `npx eslint --rule '{"no-undef":"error"}' src/`, e, **um de cada vez no mesmo banco**: `teste:pagar`, `teste:financeiro`, `teste:compras`, `teste:aliexpress`, `teste:compras-ml`, `teste:cadastros`, `teste:telegram`, `teste:mcp`, `teste:acessos`, `teste:atividades`, `teste:navegacao`.
- [ ] **Step 2:** `git diff main --stat -- src/lib/financeiro/*.js src/components/financeiro/*.jsx src/app/financeiro/receber src/lib/mcp/financeiro.js` tem de sair **vazio** (nada do receber foi alterado).
- [ ] **Step 3:** CLAUDE.md, só o próprio trecho: a linha do bloco Financeiro na tabela "Estado", o `teste:pagar` em "Rodar" e uma seção curta "Contas a pagar, entrega 1 (data)" com o decidido, o que NÃO foi visto e o que fica para as entregas 2 e 3.
- [ ] **Step 4:** Revisão do ramo inteiro, feita pela própria sessão (preferência do dono: sem subagente, salvo pedido dele), com o Review Focus e as categorias: suposição × código, ambiguidade, contradição, lacuna; segurança: autorização, segredos, escalada, corrida. Corrigir o que for crítico.
- [ ] **Step 5:** Entregar ao dono "O que foi feito" + "Testes que você pode fazer" e o roteiro para depois do "sobe": (1) deploy com backup antes (há migration); (2) em Configurações › Acessos, dar `Contas a pagar` e `Registrar pagamento` a quem ele quiser; (3) preencher os prazos dos fornecedores; (4) no ⚙, gravar a data de corte para as contas dos pedidos começarem a nascer.

---

## Ordem e dependências

T1 → T2 → T3 → T4 → T5 → T6 → T7 → T8 → T9. T10 e T11 dependem de T5 (T11 também de T4 e T6). T12 por último. Nenhuma tarefa precisa de rede, de deploy nem do dono antes do fim.
