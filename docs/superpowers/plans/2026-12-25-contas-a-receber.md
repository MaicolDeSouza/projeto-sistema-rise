# Contas a receber — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O Financeiro do Rise ganha "Contas a receber": toda venda vira conta(s) sozinha, o dono dá baixa, anexa, anota cobrança, recebe aviso no Telegram e faz tudo também pelo MCP.

**Architecture:** Tabela própria `ContaFinanceira` (+ baixas, anexos, cobranças, contas bancárias, config). Uma regra pura diz as contas que cada venda deveria ter; `sincronizarContasDoPedido` aplica dentro da transação do `aplicarPedidoLido`. Tela, ações e MCP chamam as MESMAS funções de `src/lib/financeiro/`. Loja Integrada começa com baixa manual; a leitura do Mercado Pago (cartão) e do Pagali (Pix/boleto) entra depois de uma medição real com o dono (tarefas 13 a 15).

**Tech Stack:** Next.js 16 (ler `node_modules/next/dist/docs/` antes de escrever rota ou página), React 19, Tailwind v4, Prisma 7 + PostgreSQL, zod. JavaScript, sem TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-25-contas-a-receber-design.md` (ler inteira antes de cada tarefa).

## Global Constraints

- Identificadores e comentários em português **sem acento**; texto de tela **com acento**. Comentário explica o porquê.
- Dinheiro na tela e nas mensagens por `emDinheiro` / `formatoDeMoeda` (`src/lib/dinheiro.js`): `R$1.260,00`, sem espaço.
- Datas: "hoje", "atrasada" e "vence hoje" pelo dia de **São Paulo** (`hojeEmSaoPaulo`, como em `src/lib/propostas/regras.js`). Em SQL cru, `(NOW() AT TIME ZONE 'UTC')`.
- Migration: `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` para `prisma/migrations/<timestamp>_<nome>/migration.sql`; **tirar do SQL gerado todo `DROP INDEX`** de índice que só existe no SQL; `migrate deploy`; `npx prisma generate`. Só aditiva. Uma sessão mexe no schema por vez.
- `ALTER TYPE ... ADD VALUE` (valor novo de enum) vai em migration **própria** (o Postgres não deixa usar o valor na mesma transação).
- Arquivo `"use server"` só exporta função assíncrona. Toda ação confere o acesso na 1ª linha (o guarda do `teste:acessos` falha sem isso) e toda ação que grava passa por `comAtividade(acao, { ler, linha }, trabalho)` (`src/lib/atividades/banco.js`); cada ação nova entra em `ACOES_QUE_REGISTRAM` do `teste:atividades` e em `ROTULOS_DAS_ACOES`.
- Acesso: tudo exige `dado.financeiro`; ler `tela.financeiro.receber` (ver); criar/editar/anexar/cobrança (editar); cancelar conta manual (excluir); receber e desfazer `acao.financeiro.baixar` (executar). Página sem acesso = 404; rota = 403 sem corpo; ação = `{ ok: false, erro }`.
- Nada é escrito no Bling, no ML, no Mercado Pago, na LI nem no Pagali. Conectores novos: **só GET**.
- Padrões de tela (CLAUDE.md, "Padrões do projeto" e as 10 regras do padrão visual): `propsDoFundo`, "Sair sem salvar?", `ConclusaoDoEnvio` no sucesso, `CabecalhoOrdenavel`, `NavegacaoDoTopo` + `porPaginaDaUrl`, `LembrarLista`, `BolhaDeAjuda`, janela com `role="dialog"`, exclusão sempre com popup listando o item.
- Testes só escrevem dados `ZZ-FIN-*` (clientes "ZZ FIN *", pedidos `ZZ-FIN-*`), apagados no começo e no fim; SEM rede.
- Deploy só com o "sobe" do dono. Medição em API real: só GET, na VPS, com o ok do dono. Segredo nunca em comando, arquivo ou chat.
- Commits por caminho (`git add -- <arquivos> && git commit -m ... -- <arquivos>`), com as duas linhas de atribuição da sessão.

## Review Focus

1. **Releitura da venda depois de uma baixa** (o pedido muda de valor ou de parcelas com dinheiro já recebido): a baixa e o vencimento editado ficam; a conta ganha o `aviso`. Teste na tarefa 4.
2. **Dois cliques em "Receber" ao mesmo tempo** (ou tela + MCP): uma baixa só, a segunda é recusada com o que falta de verdade. Teste na tarefa 5.
3. **Centavos**: parcelas manuais que não dividem certo (R$100,00 em 3) somam exatamente o total, com o resto na última; baixa parcial de R$0,01 e do valor exato que falta. Testes nas tarefas 2 e 5.
4. **Virada do dia em São Paulo**: conta com vencimento hoje às 23h (SP) não é "Atrasada" mesmo com o UTC já no dia seguinte. Teste na tarefa 2.
5. **Venda cancelada com valor recebido e carrinho do ML juntado**: nenhuma conta some; a recebida fica com aviso vermelho; as contas das vendas absorvidas mudam de pedido sem duplicar. Teste na tarefa 4.

---

## Mapa de arquivos

| Arquivo | Responsabilidade |
| --- | --- |
| `prisma/schema.prisma` + `prisma/migrations/20261225_contas_a_receber/` | tabelas, enums, índice parcial, contas bancárias semeadas |
| `src/lib/financeiro/regras.js` | puro, sem imports de banco: situação, totais do topo, parcelas manuais, validações, número "CR-0001" |
| `src/lib/financeiro/doPedido.js` | `contasEsperadasDoPedido` (pura) e `sincronizarContasDoPedido` (banco) |
| `src/lib/financeiro/banco.js` | listar, resumo, ler, criar manual, editar, cancelar, cobrança, contas bancárias, config |
| `src/lib/financeiro/baixa.js` | receber, receber em lote, desfazer |
| `src/lib/financeiro/arquivos.js` | anexos (gravar, apagar, caminho) |
| `src/lib/financeiro/avisos.js` | texto e dados do aviso diário do Telegram |
| `src/lib/financeiro/atividades.js` | descritores do `comAtividade` |
| `src/app/financeiro/page.jsx`, `src/app/financeiro/receber/{page.jsx,acoes.js}` | cartões e a lista |
| `src/app/api/financeiro/anexos/[id]/route.js` | download do anexo |
| `src/components/financeiro/*` | `TabelaDeContas`, `TopoDasContas`, `JanelaDaConta`, `JanelaDeBaixa`, `JanelaNovaConta`, `JanelaContasBancarias`, `SituacaoDaConta` |
| `src/lib/mcp/financeiro.js` | as 9 ferramentas |
| `src/lib/tour/contasAReceber.js` | passos do tour |
| `scripts/teste-financeiro.js`, `scripts/financeiro-carga-inicial.js` | teste e carga |
| `src/lib/integracoes/pagali.js` + cartão em Integrações (tarefa 13) | conector só GET |

---

### Task 1: Banco e acessos

**Files:**
- Modify: `prisma/schema.prisma`, `src/lib/acessos/recursos.js`, `src/lib/acessos/semeadura.js` (só se a lista de recursos do Administrador não for derivada do catálogo), `package.json` (`"teste:financeiro": "node scripts/teste-financeiro.js"`)
- Create: `prisma/migrations/20261225_contas_a_receber/migration.sql`, `scripts/teste-financeiro.js`

**Interfaces — Produces** (nomes de modelo e campo que todas as tarefas usam; tipos exatos na seção 5 da spec):
- `ContaFinanceira { id, numero Int @unique autoincrement, tipo TipoDeConta(RECEBER|PAGAR), origem OrigemDaConta(VENDA|MANUAL), grupo GrupoDaConta(A_PRAZO|MERCADO_LIVRE|LOJA_INTEGRADA|OUTRO), pedidoId?, parcela Int default 1, parcelas Int default 1, clienteId?, nomeDaPessoa, descricao?, valor Decimal(12,2), valorBaixado Decimal(12,2) default 0, vencimento Date, vencimentoOriginal Date, forma?, status StatusDaConta(ABERTA|PARCIAL|QUITADA|CANCELADA), quitadaEm?, observacoes?, documento?, canceladaAMao Boolean, motivoDoCancelamento?, editadaAMao Boolean, aviso Json?, proximoContato Date?, criadoPor?, criadoEm, atualizadoEm }`
- `BaixaDeConta { id, contaId, valor, data Date, forma?, contaBancariaId?, automatica Boolean, observacao?, criadoPor?, criadoEm, desfeitaEm?, desfeitaPor? }`
- `AnexoDeConta { id, contaId, tipo TipoDeAnexoDeConta(BOLETO|COMPROVANTE|OUTRO), arquivo, nomeOriginal, enviadoPor?, enviadoEm }`
- `CobrancaDeConta { id, contaId, em, quem?, texto, proximoContato Date? }`
- `ContaBancaria { id, nome @unique, ativa Boolean default true, ordem Int }`
- `ConfigFinanceira { id String @id default("financeiro"), repasseLI Json default {}, telegramHora Int default 8, desde Date? }`
- Recursos: `tela("tela.financeiro.receber", "Financeiro › Contas a receber", "/financeiro/receber")` e `acao("acao.financeiro.baixar", "Receber e desfazer recebimento de contas", "tela.financeiro.receber")`.

- [ ] **Step 1:** Em `scripts/teste-financeiro.js` (cabeçalho e `conferir` copiados de `scripts/teste-insumos.js`), o primeiro bloco: `conferir("tabelas", await contarTabelas(), 6)` contando em `information_schema.tables` as seis tabelas; `conferir("contas bancarias semeadas", nomes, ["Banrisul","Nubank","Mercado Pago","Caixa"])` na ordem de `ordem`; `conferir("indice parcial", existeIndice("ContaFinanceira_venda_parcela"), true)`; `conferir("recursos", ["tela.financeiro.receber","acao.financeiro.baixar"].every(noCatalogo), true)`.
- [ ] **Step 2:** `npm run teste:financeiro` → FALHA (tabelas não existem).
- [ ] **Step 3:** Schema + migration. No SQL, à mão: `CREATE UNIQUE INDEX "ContaFinanceira_venda_parcela" ON "ContaFinanceira"("pedidoId","parcela") WHERE "origem" = 'VENDA' AND "status" <> 'CANCELADA';` e os quatro `INSERT` de `ContaBancaria` (ordem 1 a 4) e a linha de `ConfigFinanceira`. Relações: `pedidoId` e `clienteId` `onDelete: SetNull`; filhas `Cascade`. Índices `(tipo, status, vencimento)`, `clienteId`, `pedidoId`. Recursos no catálogo.
- [ ] **Step 4:** `npx prisma migrate deploy && npx prisma generate && npm run teste:financeiro && npm run teste:acessos` → passam.
- [ ] **Step 5:** Commit "Financeiro: tabelas e acessos de contas a receber".

### Task 2: Regras puras

**Files:** Create `src/lib/financeiro/regras.js`; Test: bloco "Regras puras" em `scripts/teste-financeiro.js`.

**Interfaces — Produces:**
- `numeroDaConta(numero: number, tipo = "RECEBER") => "CR-0001"` (PAGAR = "CP-").
- `falta(conta) => number` (centavos exatos: `valor − valorBaixado`, nunca negativo).
- `situacaoDaConta(conta, hoje: "AAAA-MM-DD") => { chave, texto, tom, dias }` com `chave` em `CANCELADA | RECEBIDA | PARCIAL | ATRASADA | VENCE_HOJE | A_VENCER | AGUARDANDO_LIBERACAO | AGUARDANDO_REPASSE`. Regra: só `grupo` A_PRAZO e OUTRO viram ATRASADA; MERCADO_LIVRE vencida = AGUARDANDO_LIBERACAO; LOJA_INTEGRADA vencida = AGUARDANDO_REPASSE; PARCIAL vencida de A_PRAZO continua `chave: "ATRASADA"` com texto "Atrasada (parcial)". `tom`: vermelho/âmbar/cinza/azul/verde.
- `parcelasManuais({ valor, parcelas, primeiroVencimento }) => [{ parcela, valor, vencimento }]` mensais (mesmo dia; dia 31 em mês curto = último dia), resto dos centavos na última.
- `validarContaManual(dados) => { ok, erros }` (nome ou cliente obrigatório, valor > 0, vencimento válido, 1 a 60 parcelas, descrição até 200).
- `validarBaixa({ valor, data }, conta, hoje) => { ok, erro }` com as frases: "A conta está cancelada.", "Informe um valor maior que zero.", "O valor passa do que falta (R$X).", "A data não pode ser no futuro."
- `totaisDoTopo(contas, hoje) => { atrasadas: {valor, n}, hoje: {...}, seteDias: {...}, aReceber: {...} }` (só contas abertas/parciais; "recebido no mês" vem do banco, não daqui).

- [ ] **Step 1:** Testes: `numeroDaConta(1) === "CR-0001"`; `parcelasManuais({valor:100, parcelas:3, primeiroVencimento:"2027-01-31"})` → valores `[33.33, 33.33, 33.34]` e vencimentos `["2027-01-31","2027-02-28","2027-03-31"]`; situação: A_PRAZO vencendo hoje com `hoje` igual → VENCE_HOJE; vencida ontem → ATRASADA `dias: 1`; MERCADO_LIVRE vencida → AGUARDANDO_LIBERACAO; LOJA_INTEGRADA vencida → AGUARDANDO_REPASSE; QUITADA → RECEBIDA; `falta({valor:10, valorBaixado:9.99}) === 0.01`; `validarBaixa` com valor 0, valor acima do que falta, data amanhã e conta cancelada → as quatro frases; valor igual ao que falta → ok; `totaisDoTopo` com 1 atrasada, 1 hoje, 1 em 5 dias, 1 em 30 dias e 1 ML vencida (ML fora de `atrasadas`, dentro de `aReceber`).
- [ ] **Step 2:** rodar → FALHA.
- [ ] **Step 3:** Implementar. Contas em centavos inteiros (`Math.round(v * 100)`), nunca soma de ponto flutuante.
- [ ] **Step 4:** rodar → passa. **Step 5:** Commit.

### Task 3: As contas que uma venda deveria ter (pura)

**Files:** Create `src/lib/financeiro/doPedido.js` (só a função pura nesta tarefa); Test: bloco "Contas esperadas".

**Interfaces — Produces:**
`contasEsperadasDoPedido(pedido, { taxasLI, config }) => { gera: boolean, cancelar: boolean, contas: [{ parcela, parcelas, grupo, valor, vencimento: "AAAA-MM-DD", forma, descricao, quitar: null | { data, contaBancaria: "Mercado Pago" }, estornada: boolean }] }`.
`pedido` = o que o `aplicarPedidoLido` tem em mãos (`origem, status, dataDaVenda, total, numeroDaVenda, pagamento, mercadoPago, lucroReal, lucroEstimado`, histórico da LI); ler `src/lib/pedidos/banco.js:308` e `src/lib/pedidos/bling.js:107-125`.

Regras (seções 4 e 6 da spec), fixadas:
- BLING: uma conta por entrada de `pagamento` (posição = parcela); `vencimento` nulo → dia da venda (SP); sem `pagamento` → uma conta com o total no dia da venda; `gera` em qualquer status ≠ CANCELADO/DEVOLVIDO.
- MERCADO_LIVRE: uma conta; valor = `mercadoPago.liquido` ou, sem ele, `total − comissão − tarifa − frete` das parcelas do lucro real (senão estimado; senão `total`); vencimento = `mercadoPago.liberacao` (dia SP) ou dia da venda; `quitar` quando `mercadoPago.liberado`; `estornada` quando `mercadoPago.estornado`; `gera` só de PAGO em diante e `dataDaVenda >= config.desde`.
- LOJA_INTEGRADA: uma conta; valor = total pago − `taxaDoPagamento` (`src/lib/pedidos/lucro.js`); vencimento = `pagoEmDaLI` (dia SP; sem ele, dia da venda) + `config.repasseLI[forma] ?? 0` dias; mesmo corte do `desde`; `quitar: null`.
- `cancelar: true` quando o status é CANCELADO ou DEVOLVIDO.
- `descricao`: "Venda N" (+ " · OC X" quando o pedido tem OC).

- [ ] **Step 1:** Testes com objetos literais: Bling 3 parcelas (uma com vencimento nulo) → 3 contas, a nula no dia da venda; Bling sem pagamento → 1 conta com o total; ML com `liquido: 41.3, liberacao: "2026-12-20T03:00:00Z", liberado: true` → 1 conta 41,30 com `quitar.data "2026-12-20"`; ML sem `mercadoPago` → valor pelo lucro; ML "aguardando pagamento" → `gera: false`; ML de 30/11 com `desde` 01/12 → `gera: false`; Bling de 05/11 com `desde` 01/12 → `gera: true`; LI Pix de R$100 com taxa 1% + repasse 2 dias → 99,00 e vencimento = pagamento + 2; cancelado → `cancelar: true`; venda às 23h30 de SP (02h30 UTC do dia seguinte) → vencimento no dia de SP.
- [ ] **Step 2-5:** falha, implementar, passa, commit.

### Task 4: Sincronizar com a venda

**Files:** Modify `src/lib/financeiro/doPedido.js`, `src/lib/pedidos/banco.js` (fim do `aplicarPedidoLido`, dentro da transação; `juntarCarrinhoNoBanco`; e os pontos que regravam `mercadoPago` fora do `aplicarPedidoLido`, achados com `grep -n "mercadoPago" src/lib/pedidos/*.js`); Test: bloco "Sincronização".

**Interfaces:**
- Consumes: `contasEsperadasDoPedido` (T3), modelos (T1).
- Produces: `sincronizarContasDoPedido(pedidoId, tx = prisma, { agora = new Date() } = {}) => { criadas, atualizadas, canceladas, quitadas, avisos }`; `moverContasDoCarrinho(tx, deIds: string[], paraId: string)`.

Regras fixadas (seção 6): casa pela `parcela` entre as contas `origem: VENDA` **não canceladas** do pedido; conta `canceladaAMao` da mesma parcela impede recriar; ABERTA sem baixa e sem `editadaAMao` → atualiza valor/vencimento/`vencimentoOriginal`/forma/cliente/nome; com baixa viva ou `editadaAMao` e esperado diferente → só `aviso { tipo: "vendaMudou", texto: "A venda mudou: parcela de R$X para R$Y", em }`; sobra sem baixa → CANCELADA; sobra com baixa → aviso; `cancelar` → sem baixa CANCELADA, com baixa `aviso { tipo: "vendaCancelada", texto: "Venda cancelada com valor recebido: devolver ao cliente" }`; `quitar` → cria UMA `BaixaDeConta { automatica: true, valor: falta, data, contaBancariaId: a de nome "Mercado Pago" }` e QUITADA; `estornada` com baixa automática viva → marca a baixa desfeita (`desfeitaPor: "sistema"`), conta CANCELADA com aviso "Estornado pelo Mercado Pago". **Compara antes de escrever**: sem diferença, nenhum `update` (o `atualizadoEm` não sobe). Dentro da transação do pedido o erro lança (consistência); chamada de fora da transação captura e loga, sem derrubar a leitura.

- [ ] **Step 1:** Testes (pedidos `ZZ-FIN-*` criados direto pelo Prisma, cliente "ZZ FIN Cliente"): (a) 1ª sincronização cria 3; a 2ª devolve tudo zero e o `atualizadoEm` das 3 é o mesmo; (b) parcela 2 muda de 100 para 120 sem baixa → atualizada; (c) com baixa de 50 na parcela 2 e a venda mudando para 150 → valor fica 100, `aviso.tipo === "vendaMudou"`; (d) `editadaAMao` com vencimento trocado → não volta; (e) venda passa de 3 para 2 parcelas → a 3ª CANCELADA; (f) venda cancelada: sem baixa CANCELADA, com baixa fica + aviso `vendaCancelada`; (g) cancelada à mão não renasce; (h) ML liberado → 1 baixa automática e QUITADA; rodar de novo → continua 1 baixa; (i) ML estornado depois → baixa com `desfeitaEm`, conta CANCELADA; (j) carrinho: `moverContasDoCarrinho` passa as contas e a sincronização da venda que fica não duplica (o índice parcial não estoura); (k) duas sincronizações do mesmo pedido em paralelo (`Promise.all`) → 3 contas, nenhuma exceção não tratada (P2002 relido).
- [ ] **Step 2:** FALHA. **Step 3:** implementar e ligar nos pontos do `banco.js`. **Step 4:** `npm run teste:financeiro && npm run teste:pedidos` passam. **Step 5:** Commit.

### Task 5: Baixa, e o resto do banco

**Files:** Create `src/lib/financeiro/baixa.js`, `src/lib/financeiro/banco.js`; Test: blocos "Baixa" e "Banco".

**Interfaces — Produces** (todas devolvem `{ ok: true, ... }` ou `{ ok: false, erro }`; `quem` = login):
- `receberConta(contaId, { valor, data, forma, contaBancariaId, observacao }, quem) => { ok, conta, baixa }` — transação, `SELECT ... FOR UPDATE` na conta, `validarBaixa` DEPOIS da trava.
- `receberContas(ids: string[], { data, forma, contaBancariaId, observacao }, quem) => { ok, recebidas: [{ id, valor }], recusadas: [{ id, erro }], total }` — o que falta de cada uma; uma falha não desfaz as outras; teto de 200.
- `desfazerBaixa(baixaId, quem) => { ok, conta }` — recusa baixa `automatica` ("Baixa automática do Mercado Pago não se desfaz à mão.") e baixa já desfeita.
- `listarContas({ tipo = "RECEBER", grupo, situacao, busca, de, ate, clienteId, pedidoId, ordenar, direcao, pagina, porPagina }, { hoje }) => { contas, total }` — `situacao` em `abertas | atrasadas | hoje | seteDias | recebidas | canceladas | todas`; busca por nome, descrição, documento, "CR-12"/"12" (número), "PV311"/número da venda; ordem padrão vencimento crescente; cada linha com `temAnexo` e `falta`.
- `resumoDasContas({ tipo, grupo }, { hoje }) => { atrasadas, hoje, seteDias, aReceber, recebidoNoMes }` (cada um `{ valor, n }`; `recebidoNoMes` = soma das baixas vivas com `data` no mês de SP).
- `lerConta(id) => conta com baixas (com o nome da conta bancária), anexos, cobrancas, pedido { id, numeroDaVenda }, cliente { id, nome }`.
- `criarContasManuais(dados, quem) => { ok, contas }` (usa `validarContaManual` + `parcelasManuais`; `grupo: "OUTRO"`, `origem: "MANUAL"`).
- `editarConta(id, { vencimento, valor, documento, observacoes, forma, descricao, proximoContato }, quem)` — mudar valor ou vencimento de conta de VENDA marca `editadaAMao`; valor abaixo do já baixado é recusado; cancelada não edita.
- `cancelarConta(id, motivo, quem)` — recusa com baixa viva ("Desfaça os recebimentos antes de cancelar.") e sem motivo; grava `canceladaAMao`.
- `anotarCobranca(contaId, { texto, proximoContato }, quem)` — grava a cobrança e copia `proximoContato` para a conta.
- `listarContasBancarias({ soAtivas })`, `salvarContaBancaria({ id?, nome, ativa })`, `lerConfigFinanceira()`, `salvarConfigFinanceira(parcial)`.

- [ ] **Step 1:** Testes: baixa parcial 40 de 100 → PARCIAL, `valorBaixado 40`; mais 60 → QUITADA com `quitadaEm`; R$0,01; acima do que falta recusada com a frase; **duas `receberConta` do valor cheio em `Promise.all` → exatamente uma `ok`**; desfazer → volta a PARCIAL/ABERTA, baixa continua na tabela com `desfeitaEm`; desfazer automática recusado; lote de 3 com uma cancelada → 2 recebidas, 1 recusada, total certo; `criarContasManuais` 100 em 3 → soma 100,00; editar valor de conta de venda → `editadaAMao`; cancelar com baixa recusado; cancelar sem motivo recusado; `listarContas` com cada `situacao` e a busca "CR-" + número; `resumoDasContas` contra os mesmos dados (ML vencida fora de `atrasadas`); `recebidoNoMes` ignora baixa desfeita.
- [ ] **Step 2-5:** falha, implementar, passa, commit.

### Task 6: Anexos

**Files:** Create `src/lib/financeiro/arquivos.js`, `src/app/api/financeiro/anexos/[id]/route.js`; Test: bloco "Anexos"; `teste:acessos` (guarda).

**Interfaces — Produces:** `anexarNaConta(contaId, { bytes, nomeOriginal, tipo }, quem) => { ok, anexo }`; `excluirAnexo(anexoId, quem) => { ok }`; `caminhoDoAnexo(anexo) => string`. Reusa `prepararArquivo` de `src/lib/propostas/arquivos.js` (PDF/JPG/PNG pelos BYTES, 20 MB); arquivo em `dados/financeiro/<contaId>/<32 hex>.<ext>`; molde em `src/lib/compras/arquivos.js`. Rota: `fluxoDeArquivo`, `no-store`, 403 sem `tela.financeiro.receber` ver + `dado.financeiro`, nome real no `Content-Disposition` por `cabecalhoDeArquivo`.

- [ ] **Step 1:** Testes: PDF mínimo válido anexa em conta ABERTA **e** em conta QUITADA e CANCELADA (vale em qualquer situação); arquivo `.pdf` com bytes de texto recusado; `nomeOriginal` `"../../.env"` não escapa da pasta (o arquivo gravado tem nome gerado); excluir apaga linha e arquivo; apagar a conta de teste apaga a pasta.
- [ ] **Step 2-5:** falha, implementar, passa (`teste:financeiro`, `teste:acessos`), commit.

### Task 7: Ações, página do Financeiro e a lista

**Files:** Create `src/app/financeiro/receber/page.jsx`, `src/app/financeiro/receber/acoes.js`, `src/lib/financeiro/atividades.js`, `src/components/financeiro/{TabelaDeContas,TopoDasContas,SituacaoDaConta}.jsx`; Modify `src/app/financeiro/page.jsx`, `src/lib/ordemDosCartoes/regras.js` (`PAGINAS_COM_CARTOES` + "financeiro"), `src/app/acoes-cartoes.js` (mapa de recursos), `src/lib/atividades/regras.js` (`ROTULOS_DAS_ACOES`, `TIPOS` + "conta"), `scripts/teste-atividades.js`.

**Interfaces — Produces (ações, uma por função da T5/T6, todas com `comAtividade`):** `receberContaAcao(id, dados)`, `receberContasAcao(ids, dados)`, `desfazerBaixaAcao(baixaId)`, `criarContasAcao(dados)`, `editarContaAcao(id, dados)`, `cancelarContaAcao(id, motivo)`, `anotarCobrancaAcao(id, dados)`, `anexarAcao(formData)` (arquivo em `FormData`), `excluirAnexoAcao(id)`, `lerContaAcao(id)`, `salvarContaBancariaAcao(dados)`, `salvarConfigFinanceiraAcao(dados)`. Nomes de atividade: `conta.receber`, `conta.receberLote`, `conta.desfazerBaixa`, `conta.criar`, `conta.editar`, `conta.cancelar`, `conta.cobranca`, `conta.anexar`, `conta.excluirAnexo`. Marca relacionada `conta:CR-0001` e, com venda, `pedidoDeVenda:<numeroDaVenda>`.

Tela (seção 7 da spec; o desenho em texto de lá é o contrato): Financeiro = `GradeDeCartoes pagina="financeiro"` com "Contas a receber" (detalhe vivo: "3 atrasadas · R$1.240,00" em vermelho / "2 vencem hoje" / "Tudo em dia"; sem acesso o cartão some) e "Contas a pagar" e "Fluxo de caixa" com `emBreve`. Lista: URL `?grupo=prazo|ml|li|todas` (padrão `prazo`), `?situacao=`, `?q=`, `?de=&ate=`, `?ordenar=&direcao=`, `?por=100`, `?pagina=`; os 5 números do topo são links que trocam `situacao`; quadradinho por linha e "Receber marcadas (N)" só para quem tem `acao.financeiro.baixar`; coluna Vencimento com "(7 d)" nas atrasadas; 📎 e "!" (`aviso.texto` no `title`, vermelho em `vendaCancelada`); linha de conta com venda leva o link da venda.

- [ ] **Step 1:** Em `teste-atividades.js`, acrescentar as 9 ações a `ACOES_QUE_REGISTRAM` → `npm run teste:atividades` FALHA.
- [ ] **Step 2:** Implementar ações e descritores → `teste:atividades` e `teste:acessos` passam.
- [ ] **Step 3:** Implementar as páginas e os componentes. Chamar a skill `frontend-design` com as 10 regras do padrão visual como restrição, e depois `ecc:make-interfaces-feel-better`.
- [ ] **Step 4:** Conferir no navegador (Playwright, 1366 px, banco de teste local com `teste:financeiro -- --manter`, que deixa ~12 contas ZZ-FIN variadas): os 5 números, cada chip de grupo, ordenar por Valor, 100 por página, a busca, e a tela sem `dado.financeiro` (404). `npm run lint` e `npx eslint --rule '{"no-undef":"error"}' src/app/financeiro src/components/financeiro`.
- [ ] **Step 5:** Commit.

### Task 8: Janelas (receber, conta, nova conta, contas bancárias)

**Files:** Create `src/components/financeiro/{JanelaDeBaixa,JanelaDaConta,JanelaNovaConta,JanelaContasBancarias}.jsx`; Modify `TabelaDeContas.jsx`, `page.jsx`.

**Interfaces — Consumes:** as ações da T7. Todas as janelas recebem `tipo` ("RECEBER") para o a pagar reusar.

Contrato (seção 7): **JanelaDeBaixa** — data (hoje), valor (o que falta, editável; no lote não aparece, mostra a lista e o total), forma (a da conta), conta bancária (select das ativas), observação, "Anexar comprovante" (opcional; envia depois da baixa dar certo); Receber desabilitado com o motivo no `title`; sucesso no `ConclusaoDoEnvio` ("Recebido R$X de <nome>"; no lote, "N contas, R$total" e as recusadas em âmbar). **JanelaDaConta** — abas montadas e escondidas (Dados, Recebimentos, Anexos, Cobranças), `?conta=<id>` na URL abre direto; Dados com "original: dd/mm" quando o vencimento mudou e confirmação ao mudar valor de conta de venda; Recebimentos com Desfazer (popup de confirmação; automática sem botão, com o motivo); Anexos grava na hora (tipo Boleto/Comprovante/Outro) e exclui com popup; Cobranças com histórico e "Anotar cobrança"; rodapé "Cancelar conta" (popup com motivo obrigatório; desabilitado com baixa viva) e Salvar; "Sair sem salvar?" só para a aba Dados. **JanelaNovaConta** — cliente pela busca do Rise (reusar `BuscaDoCliente` de `src/components/pedidos/` se servir sem o Bling; senão busca só no Rise) ou nome digitado; prévia das parcelas geradas (`parcelasManuais`) antes de salvar. **JanelaContasBancarias** (engrenagem) — lista, renomear, ativar/desativar, nova.

- [ ] **Step 1:** Implementar. **Step 2:** No navegador (mesmo banco da T7): receber parcial e total, lote de 2, desfazer, anexar um PDF antes da baixa e outro depois, excluir anexo, anotar cobrança, editar vencimento, cancelar com motivo, nova conta em 3 parcelas, Esc e clique fora com e sem alteração. Capturas em 1366 px. **Step 3:** lint + `no-undef`. **Step 4:** Commit.

### Task 9: Venda (aba Pagamento) e tour

**Files:** Modify o componente da aba Pagamento da venda (achar com `grep -rn "Pagamento" src/components/pedidos/PedidoDeVenda.jsx`), `src/lib/pedidos/banco.js` (`lerPedidoDeVenda` inclui `contas: [{ id, numero, parcela, valor, valorBaixado, vencimento, status, grupo }]`, só com `dado.financeiro` na projeção); Create `src/lib/tour/contasAReceber.js`; Modify `TabelaDeContas`/`page.jsx` (`data-tour` + `<TourGuiado>`).

- [ ] **Step 1:** Teste em `teste:financeiro`: `lerPedidoDeVenda` de um pedido ZZ-FIN traz as 3 contas na ordem da parcela; a projeção sem `dado.financeiro` não as traz (ver como `src/lib/acessos/projecoes.js` corta o custo). **Step 2:** FALHA. **Step 3:** Implementar: na aba, por parcela, `SituacaoDaConta` + link `/financeiro/receber?grupo=todas&conta=<id>`. Tour: passos para os 5 números, grupos, busca, Receber, marcadas, a linha (abre a conta), Nova conta, engrenagem; `pularSemAlvo` nos que dependem de acesso. **Step 4:** passa; conferir no navegador. **Step 5:** Commit.

### Task 10: Telegram

**Files:** Create `src/lib/financeiro/avisos.js`; Modify `src/lib/telegram/avisosTipos.js` (tipo `contasAReceber`, rótulo "Contas a receber: vence hoje e atrasadas", botão), `src/lib/telegram/avisos.js` (ligar no mapa de tipos; filtro de destinatário), `scripts/teste-telegram.js`.

**Interfaces — Produces:** `avisoDasContasAReceber({ agora }) => null | { chave: "contas-receber:<AAAA-MM-DD>", texto, url: "/financeiro/receber?situacao=atrasadas" }`. Texto fixado: 1ª linha `Contas a receber: 1 vence hoje (R$380,00) · 3 atrasadas (R$1.240,00)` (só a parte que existe), depois até 5 linhas `• <nome> · R$1.260,00 · 7 dias` (as mais atrasadas primeiro; vence hoje = "hoje"), e "e mais N" se sobrar. Só `grupo` A_PRAZO e OUTRO. Sai a partir de `ConfigFinanceira.telegramHora` (SP), uma vez por dia; nada a avisar = `null`. Destinatário: a regra de sempre **e** `dado.financeiro` (usar `permissoesDoLogin`).

- [ ] **Step 1:** Testes no `teste:telegram` (Telegram falso): às 07:59 SP não sai; às 08:00 sai uma vez; segunda volta no mesmo dia não repete; sem conta atrasada nem de hoje não sai; conta do ML vencida não entra; usuário vinculado sem `dado.financeiro` não recebe; o texto exato para 1 hoje + 3 atrasadas. **Step 2-5:** falha, implementar, passa (`teste:telegram`, `teste:financeiro`), commit.

### Task 11: MCP

**Files:** Create `src/lib/mcp/financeiro.js`; Modify `src/lib/mcp/servidor.js` (leituras em `SO_LEITURA_DO_MCP`, escritas em `PROPOSTAS`; uma linha nas `INSTRUCOES`), `scripts/teste-mcp.js`.

**Interfaces — Produces:** `FERRAMENTAS_DO_FINANCEIRO_LEITURA = [resumoDasContasAReceber, listarContasAReceber, lerContaAReceber]`, `FERRAMENTAS_DO_FINANCEIRO_ESCRITA = [criarContaAReceber, editarContaAReceber, receberConta, desfazerRecebimento, cancelarContaAReceber, anotarCobranca]`, no formato das de `src/lib/mcp/producao.js`, com `CONFIRMO`, `previa`, `exigir`, `exigirOk`, `acharCliente` de `doisPassos.js`. A conta é achada por "CR-0012", "12" ou id (`acharConta`). `receberConta` pede `faltaVista` no 2º passo: diferente do que falta agora → `ErroDeFerramenta("O valor que falta mudou (era R$X, agora R$Y). Peça a prévia de novo.")`. Saída: do cliente só o nome; valores numéricos + texto por `emDinheiro`; `anexos` só `{ tipo, nome, enviadoEm }`. Datas de entrada `AAAA-MM-DD`. Anexar fica fora (só na tela).

- [ ] **Step 1:** Testes no `teste:mcp`: as 9 na lista; sem `dado.financeiro` todas recusam; sem `acao.financeiro.baixar` `receberConta` recusa e `listarContasAReceber` funciona; `receberConta` sem `confirmo` devolve `previa: true` e nada grava; com `confirmo` e `faltaVista` certa grava e aparece uma linha `mcp.receberConta` em `Atividade`; `faltaVista` errada recusa; `criarContaAReceber` em 2 parcelas (prévia lista as 2; confirmada cria); `cancelarContaAReceber` sem motivo recusa; a saída de `lerContaAReceber` não tem documento, telefone nem e-mail do cliente (varrer as chaves). **Step 2-5:** falha, implementar, passa, commit.

### Task 12: Carga inicial

**Files:** Create `scripts/financeiro-carga-inicial.js`; Test: bloco "Carga" (chamando a função exportada, não o processo).

**Interfaces — Produces:** `cargaInicial({ confirmar, desde = "2026-12-01" }) => { pedidos, porGrupo: { A_PRAZO: { contas, total }, MERCADO_LIVRE: {...}, LOJA_INTEGRADA: {...} }, quitadas, falhas: [{ pedidoId, erro }] }`. `--simular` roda cada pedido numa transação que é **desfeita** (erro sentinela no fim) e soma o resultado; `--confirmo` grava `ConfigFinanceira.desde` (só se nulo) e sincroniza pedido a pedido (falha de um não para os outros). Sem flag: imprime o uso e sai com código 1. Idempotente.

- [ ] **Step 1:** Testes: simular não deixa conta nem muda `desde`; confirmar cria; rodar de novo cria zero; ML liberado nasce QUITADA; a prazo vencida nasce ABERTA. **Step 2-5:** falha, implementar, passa, commit.

### Task 13: Cartão "Pagali" em Integrações e conector só GET

**Files:** Modify `prisma/schema.prisma` (enum `Servico` + `PAGALI`) com migration própria `20261225b_servico_pagali`; Create `src/lib/integracoes/pagali.js`; Modify `src/lib/integracoes/registro.js` e os componentes de Integrações (ler como `lojaintegrada.js` — token colado, cifrado em `Conexao` — está registrado e desenhado, e seguir o mesmo caminho); Create `scripts/lib/pagaliFalso.js`; Test: bloco "Pagali" em `teste:financeiro`.

**Interfaces — Produces:** `clientePagali() => { get(caminho, query) }` (base fixa `https://api.pagali.com.br`, `Authorization: Bearer {apiKey}.{apiSecret}`, pelo `requisitar` do `httpClient.js` com auditoria em `LogIntegracao` serviço `PAGALI`, credencial mascarada; **o cliente não tem `post`/`put`/`delete`**); `testarPagali() => { ok, saldo }` (`GET /v1/balance`, centavos → reais); `lerTransacoesPagali({ externalId, de, ate, metodo, pagina })`; `lerRecebiveisPagali({ transactionId, de, ate, pagina })` (`/v1/payables`). A chave e o segredo chegam num `FormData` (o `next dev` imprime argumentos de Server Action) e nunca voltam à tela ("cadastrada em dd/mm"). `PAGALI_URL` no ambiente só troca a base nos testes.

- [ ] **Step 1:** Testes contra o falso (servidor `node:http` em 127.0.0.1): cabeçalho `Authorization` exato; `testarPagali` converte `amountAvailable: 12345` em `123.45`; 401 vira "Chave do Pagali recusada."; `Object.keys(clientePagali())` é `["get"]`; o `LogIntegracao` gravado não contém o segredo. **Step 2-4:** falha, implementar (cartão com colar chave + segredo, Testar, Desconectar), passa + `teste:acessos`. **Step 5:** Commit.

### Task 14: MEDIÇÃO com o dono (porta: a T15 não começa sem ela)

**Files:** Create `scripts/financeiro-medir-li.js` (só GET; sem flag imprime o uso); Modify a spec (seção 4.1) com o resultado.

Pré-condições, todas do dono: o "sobe" das tarefas 1 a 13; a chave do Pagali gerada e colada no cartão da VPS; o ok para medir.

- [ ] **Step 1:** Script, rodado na VPS pela entrada do `docker compose exec -T app node --input-type=module -` (UMA conexão SSH): para até 3 pedidos da LI pagos (`--pedidos=1420,1421,...`), imprimir **sem dado pessoal** (só chaves, tipos, valores e datas): (a) `pagamento[].tipo/forma` do pedido no Rise; (b) Mercado Pago `GET /v1/payments/search?external_reference=<numero>` → quantos resultados, `status`, `transaction_amount`, `net_received_amount`, `money_release_date`; se zero, a busca por data de ±1 dia e valor igual; (c) Pagali `GET /v1/transactions?externalId=<numero>` → quantos, `method`, `amount`, `paidAt`; se zero, por `createdAtGte/Lte` de ±1 dia e valor igual, e as chaves `externalId`/`externalSaleChannel` do que veio; (d) `GET /v1/payables?transactionId=` da achada → `amount`, `fee`, `paymentDate`, `status`.
- [ ] **Step 2:** Escrever na spec o que foi medido: como casar (campo exato), os códigos da LI que separam cartão/Pix/boleto, e se o líquido bate com as "Taxas de venda". Commit.
- [ ] **Step 3:** Mostrar o resultado ao dono em palavras simples. Se nada casar com segurança, a T15 não é feita e a LI segue manual (a spec já prevê).

### Task 15: Loja Integrada automática (só o que a medição provou)

**Files:** Create `src/lib/financeiro/repasseLI.js`; Modify `src/lib/financeiro/doPedido.js` (`contasEsperadasDoPedido` aceita `pedido.repasseLI`), `prisma/schema.prisma` (`PedidoDeVenda.repasseLI Json?`, migration `20261225c_repasse_li`), `scripts/worker-processo.js` (rotina `repasseLI` via `rodarRotina`, **sem `await` no laço**), `src/lib/saude/` (linha da rotina).

**Interfaces — Produces:** `lerRepasseDoPedidoLI(pedido, { mp, pagali }) => null | { origem: "MERCADO_PAGO" | "PAGALI", liquido, liberacao, liberado, estornado, lidoEm }` usando o casamento medido na T14; `rodarRepasseLI({ limite = 10 })` (pedidos LI pagos, com conta não quitada, lidos há mais de 6 h; até 60 dias; grava `repasseLI` só quando muda e chama `sincronizarContasDoPedido`). Na regra pura: LI com `repasseLI` → valor = `liquido`, vencimento = `liberacao`, `quitar` quando `liberado` (conta bancária "Mercado Pago" no cartão; no Pagali, **sem conta bancária**: o dinheiro fica no saldo do Pagali até o saque), `estornada` como no ML.

- [ ] **Step 1:** Testes contra `mlFalso` e `pagaliFalso` com as respostas no formato MEDIDO (fixtures anonimizadas em `scripts/fixtures/financeiro/`): cartão achado e liberado → conta quitada automática; Pix `payable` `waiting_funds` → vencimento = `paymentDate`, aberta; `paid` → quitada; não achado → conta fica manual, sem aviso; Pagali fora do ar → nada muda e a rotina fica vermelha na Saúde; rodar duas vezes não duplica baixa. **Step 2-5:** falha, implementar, passa, commit.

### Task 16: Fechamento

- [ ] **Step 1:** `npm run lint`, `npx eslint --rule '{"no-undef":"error"}' src/`, e `teste:financeiro`, `teste:pedidos`, `teste:telegram`, `teste:mcp`, `teste:acessos`, `teste:atividades`, `teste:rascunhos`, `teste:propostas` (os dois últimos criam pedidos do Bling: nenhum pode quebrar).
- [ ] **Step 2:** CLAUDE.md: linha do bloco Financeiro na tabela "Estado", o `teste:financeiro` e o script da carga em "Rodar", e uma seção curta "Contas a receber (25/12/2026)" com o que foi decidido, medido e o que NÃO foi visto. Só o próprio trecho.
- [ ] **Step 3:** Revisão do ramo inteiro por um revisor novo (`superpowers:requesting-code-review`), com o Review Focus na mão; corrigir o que for crítico.
- [ ] **Step 4:** Roteiro do dono para depois do "sobe": (1) deploy (backup antes: há migrations); (2) `financeiro-carga-inicial.js --simular`, mostrar os números, e `--confirmo` com o ok; (3) dar `tela.financeiro.receber` e `acao.financeiro.baixar` a quem ele quiser; (4) colar a chave do Pagali; (5) medição (T14).

---

## Ordem e dependências

T1 → T2 → T3 → T4 → T5 → T6 → T7 → T8 → T9; T10, T11 e T12 dependem só de T5 (T11 também de T6, para a lista de anexos); T13 é independente depois de T1; **T14 exige deploy e o dono**; T15 só depois de T14. Um primeiro "sobe" útil cabe depois de T13 (a LI fica manual até a T15).
