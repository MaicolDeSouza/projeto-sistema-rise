# Contas a pagar, entrega 2: plano de implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: `superpowers:executing-plans` (inline, a preferência do dono) ou
> `superpowers:subagent-driven-development`, tarefa a tarefa. Os passos usam caixas (`- [ ]`).

**Goal:** cartões de crédito com fatura mensal, contas das compras do AliExpress e do Mercado Livre, conta da recarga do
Melhor Envio e contas fixas (modelos mensais), tudo dentro do Contas a pagar que já está no ar.

**Architecture:** nada de tabela nova: a migration `20261226_contas_a_pagar` já criou `CartaoDeCredito`,
`ModeloDeContaMensal`, as colunas de fatura/modelo/recarga em `ContaAPagar` e os índices únicos parciais. Regras puras em
arquivos sem Prisma (`faturaRegras.js`, `modelosRegras.js`, `doSiteRegras.js`), usados também pela tela; a escrita em
arquivos de banco ao lado (`fatura.js`, `modelos.js`, `doSite.js`, `doFrete.js`, `cartoes.js`). Toda entrada e saída de
fatura passa por UMA função (`porNaFatura` / `tirarDaFatura`), que refaz o valor da fatura na mesma transação.

**Tech Stack:** Next.js 16.4.2, React 19, Tailwind v4, Prisma 7, PostgreSQL, JavaScript sem TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-25-contas-a-pagar-design.md` (seções 4, 5, 6.2 a 6.5, 9, 10, 11 e 15). Estado
da entrega 1: seção "Contas a pagar (25/12/2026, entrega 1...)" do `CLAUDE.md`.

## Global Constraints

- **O Rise só registra o pagamento. Nunca paga nem transfere dinheiro.** `CartaoDeCredito` nunca guarda número, validade
  nem código: só nome, dia do fechamento e dia do vencimento.
- Bling, Mercado Livre, Mercado Pago, Loja Integrada e Pagali: **só leitura (GET)**. Esta entrega não chama nenhum deles.
- **Não alterar** `src/lib/financeiro/*.js` (raiz), `src/components/financeiro/*` (raiz), `src/app/financeiro/receber/*`
  nem `src/lib/mcp/financeiro.js`: o a pagar é separado do receber.
- Não tocar na pasta `rise-baixa-li` nem no ramo dela, nem nos arquivos não rastreados de outras sessões.
- Trabalho num **worktree novo a partir da `main` atual**, com banco de teste próprio (`createdb -T sistema_rise`).
  **Sem migration**; se alguma tarefa provar que falta coluna, a migration tem nome posterior a
  `20261227_notas_de_compra_sefaz` e é aditiva.
- **Teste antes do código**, em `scripts/teste-pagar.js` (`npm run teste:pagar`), só com dados `ZZ-PAG-*` / "ZZ PAG *".
- **Deploy só com o "sobe" do dono.** Commit só dos meus arquivos, por caminho.
- Nunca mostrar chaves nem dados de clientes e fornecedores em log, teste ou mensagem.
- Funcionalidade nova nasce com **MCP** (mesmas funções da tela, mesmo acesso, dois passos, linha no registro de
  atividades), com **Desfazer**, com **filtro no cabeçalho** de toda tabela, cabeçalho fixo e **foto** nas listas de itens.
- Tela: texto com acento, identificador sem; dinheiro por `src/lib/dinheiro.js` (R$1.526,61, sem espaço); link para outro
  registro em nova janela; botões por `estilosDeBotao.js` (azul = ação, preto = filtro, cinza = não ativo com o motivo no
  `title`); janela com `role="dialog"` e `propsDoFundo`; ajuda só em `BolhaDeAjuda`; palavra "botão de filtro", nunca "chip".
- Acessos: `tela.financeiro.pagar` (ver, editar, excluir) e `acao.financeiro.pagar` (pagar e desfazer), sempre com
  `dado.financeiro`. Nenhum acesso novo.
- O corte `ConfigDeContasAPagar.desde` vale para sites, recargas e modelos: vazio, **nada nasce sozinho**.
- Rotina do worker que possa demorar entra **sem `await` no laço, uma por vez** (deploy 168).
- Ordem das travas: pedido de compra, depois a fatura, depois a conta. Sempre nessa ordem.

## Review Focus

1. **Despesa em dobro (compra × fatura):** a conta `NA_FATURA` nunca pode somar no topo, no Telegram, em "Em aberto" nem
   no lote; quem soma é a fatura. Teste na tarefa 2 (resumo e aviso com uma fatura de 3 compras: 1 conta, valor da soma).
2. **Fatura já paga recebendo compra:** compra que chega depois vai para a próxima fatura aberta com o aviso
   `faturaJaPaga`; a paga não muda de valor. Teste na tarefa 2.
3. **Datas do cartão:** virada de ano, fechamento no dia 31 em mês de 28/30 dias, vencimento antes do fechamento
   (cai no mês seguinte), compra no próprio dia do fechamento. Testes na tarefa 1.
4. **Releitura do site sobre conta que já tem dinheiro:** a importação roda a cada 30 min; não pode recriar conta cancelada
   à mão, nem mexer na conta paga, nem duplicar pagamento automático. Teste na tarefa 5 (sincronizar 3 vezes = 0 escritas).
5. **Modelo pausado, reativado e editado:** não renasce a conta cancelada à mão, não mexe na paga nem na `editadaAMao`,
   e dia 31 em fevereiro vira o último dia. Testes na tarefa 7.

## Mapa de arquivos

| Arquivo | Papel |
| --- | --- |
| `src/lib/financeiro/pagar/faturaRegras.js` (novo) | Puro: em que fatura a data cai, vencimento, texto, erros de tirar/ajustar |
| `src/lib/financeiro/pagar/fatura.js` (novo) | Banco: pôr e tirar da fatura, refazer o valor, ajuste, efeito do pagamento |
| `src/lib/financeiro/pagar/cartoes.js` (novo) | Banco: cartões e padrão dos sites |
| `src/lib/financeiro/pagar/doSiteRegras.js` (novo) | Puro: a conta esperada de uma compra de site |
| `src/lib/financeiro/pagar/doSite.js` (novo) | Banco: sincroniza a conta da compra de site |
| `src/lib/financeiro/pagar/doFrete.js` (novo) | Banco: conta da recarga |
| `src/lib/financeiro/pagar/modelosRegras.js` (novo) | Puro: meses, dia do vencimento, validação |
| `src/lib/financeiro/pagar/modelos.js` (novo) | Banco: salvar, pausar, reativar, garantir contas |
| `src/lib/financeiro/pagar/{regras,banco,pagamento,parcelasDoPedido,doPedidoDeCompra,avisos,lista}.js` | Mudanças pontuais |
| `src/lib/compras/aliexpress/importacao.js`, `mercadoLivre/compras.js`, `compras/banco.js` | Chamam a sincronização do site |
| `src/lib/frete/saldo.js` | `gerarRecarga` chama a conta da recarga |
| `src/lib/saude/regras.js`, `scripts/worker-processo.js` | Rotina `contasFixas` |
| `src/components/financeiro/pagar/` | `JanelaDaConfiguracao` (abas Cartões e Sites), `JanelaDasContasFixas` (novo), `AbaComprasDaFatura` (novo), `JanelaDoAjuste` (novo), mudanças na janela da conta, tabela e Nova conta |
| `src/components/compras/ParcelasDoPedido.jsx`, `ComoFoiPaga.jsx` (novo) | Cartão por parcela; "Como foi paga" no pedido de site |
| `src/app/financeiro/pagar/acoes.js`, ações do pedido de compra | Ações novas |
| `src/lib/mcp/contasAPagar.js`, `src/lib/tour/contasAPagar.js`, `CLAUDE.md` | MCP, tour e documentação |

---

### Task 1: Regras puras da fatura

**Files:** Create `src/lib/financeiro/pagar/faturaRegras.js`; Test `scripts/teste-pagar.js` (bloco "Fatura: regras").

**Interfaces (produz):**
- `faturaDaData(dia, { diaDoFechamento, diaDoVencimento }, mesesAFrente = 0)` → `{ mesDaFatura: "AAAA-MM", vencimento: "AAAA-MM-DD", fechamento: "AAAA-MM-DD" }`. `dia` é "AAAA-MM-DD".
- `mesSeguinte(mes)`, `ultimoDiaDoMes(ano, mes)`, `diaNoMes(ano, mes, dia)` (dia 31 em mês curto = último dia).
- `descricaoDaFatura(mesDaFatura, quantas)` → `"Fatura jan/2027 · 6 compras"` ("1 compra" no singular).
- `validarCartao({ nome, diaDoFechamento, diaDoVencimento })` → `{ ok, erros }` (nome obrigatório até 40; dias inteiros de 1 a 31).
- `validarAjuste({ descricao, valor, categoriaId })` → `{ ok, erros }` (valor diferente de zero, negativo permitido; descrição obrigatória).
- `porQueNaoSaiDaFatura(conta, fatura)` → texto ou null ("A fatura já está paga."; ajuste não sai: exclui-se).

- [ ] **Passo 1: testes que falham.** Casos, com fechamento 25 e vencimento 5: compra em 2026-12-10 → fecha 2026-12-25,
  vence 2027-01-05, mês "2027-01"; compra em 2026-12-25 (no dia) → mesma; compra em 2026-12-26 → fecha 2027-01-25, vence
  2027-02-05. Fechamento 3 e vencimento 10: compra em 2027-01-02 → vence 2027-01-10, mês "2027-01"; em 2027-01-04 → vence
  2027-02-10. Fechamento 31: compra em 2027-02-15 → fecha 2027-02-28. Vencimento 31 com fechamento 20: compra em
  2027-02-10 → vence 2027-02-28. `mesesAFrente = 2` sobre a 1ª → mês "2027-03", vence 2027-03-05. Ano bissexto 2028-02 → 29.
- [ ] **Passo 2:** `npm run teste:pagar` falha por "faturaDaData is not a function".
- [ ] **Passo 3: implementar.** Só aritmética de ano/mês/dia em texto (sem `Date` local); vencimento no mês do fechamento
  se `diaDoVencimento > diaDoFechamento`, senão no seguinte; `mesDaFatura` = mês do vencimento.
- [ ] **Passo 4:** `npm run teste:pagar` passa. **Passo 5:** commit `pagar: regras puras da fatura do cartão`.

### Task 2: A fatura no banco

**Files:** Create `fatura.js`; Modify `regras.js`, `banco.js`, `pagamento.js`, `avisos.js`; Test bloco "Fatura: banco".

**Interfaces (produz), todas recebem `tx`:**
- `porNaFatura(tx, contaId, { cartaoId, dia, mesesAFrente = 0, agora })` → `{ faturaId, mesDaFatura, aviso }`. Trava o
  cartão (`SELECT ... FOR UPDATE` em `CartaoDeCredito`), acha ou cria a fatura (`origem: "FATURA"`, credor = nome do
  cartão, categoria `outras`, `cartaoId`, `mesDaFatura`, vencimento). Fatura `QUITADA` naquele mês → tenta o mês seguinte,
  até 12, e devolve `aviso: { tipo: "faturaJaPaga", texto: "A fatura de <mês> já estava paga: entrou na de <mês>." }`.
  A conta fica `NA_FATURA`, com `faturaId`, `cartaoId`, `mesDaFatura`. Depois chama `refazerFatura`.
- `tirarDaFatura(tx, contaId, { cancelar = false })` → a conta volta a `ABERTA` (vencimento = o dela) ou vai a
  `CANCELADA`; `faturaId` e `mesDaFatura` nulos; `refazerFatura`. Recusa com `porQueNaoSaiDaFatura`.
- `refazerFatura(tx, faturaId)` → soma das contas com `faturaId` e status `NA_FATURA`/`QUITADA`; grava `valor`,
  `descricao` e o status pelo pago (`gravarComStatus`). Sem conta dentro e sem pagamento → `CANCELADA` (não é
  `canceladaAMao`). Sem conta dentro e com pagamento → fica, com o aviso `faturaVazia` ("Fatura sem compras e com
  pagamento: desfaça o pagamento.").
- `aoMudarOStatusDaFatura(tx, fatura)` → fatura `QUITADA`: as de dentro viram `QUITADA` com o `quitadaEm` dela; saiu de
  `QUITADA`: voltam a `NA_FATURA` com `quitadaEm` nulo. Chamada por `refazerASoma` do `pagamento.js` quando
  `conta.origem === "FATURA"`.
- `criarAjuste(tx, faturaId, { descricao, valor, categoriaId = "taxas" }, quem)` e `excluirAjuste(tx, contaId)` (o
  Desfazer do ajuste; só `origem: "AJUSTE"`).
- Fachadas com transação própria para a tela e o MCP: `tirarContaDaFatura(contaId, quem)`,
  `devolverContaAFatura(contaId, quem)` (o Desfazer do "Tirar": volta à mesma `faturaId` se ela não estiver quitada),
  `ajustarFatura(faturaId, dados, quem)`, `excluirAjusteDaFatura(contaId, quem)`, `comprasDaFatura(faturaId)` (lista
  para a tela: conta, descrição, categoria, valor, pedido e a foto do 1º produto do pedido).

**Mudanças nos existentes:** `validarPagamento` já recusa `NA_FATURA`; `cancelarContaAPagar` recusa fatura com conta
dentro ("Esvazie a fatura antes de cancelar."); `mudancasDaEdicaoAPagar` recusa valor de `FATURA` ("O valor da fatura é a
soma das compras.") e, na conta `NA_FATURA` que muda de valor, chama `refazerFatura`; `erroDoDesfazerAPagar` não muda;
`contaAPagarParaTela` ganha `cartaoId`, `faturaId`, `mesDaFatura`, `fatura: { id, codigo }` e, na fatura, `compras: n`;
`porQueNaoEntraNoLote` não muda (a fatura entra no lote; a de dentro é recusada pelo `validarPagamento`).

- [ ] **Passo 1: testes que falham.** (a) 3 contas ZZ entram na fatura de um cartão ZZ: uma fatura só, valor = soma,
  descrição "… · 3 compras"; (b) `resumoDasContasAPagar` e `avisoDasContasAPagar` contam 1 conta com o valor da soma
  (Review Focus 1); (c) pagar a fatura inteira → as 3 `QUITADA` com o mesmo `quitadaEm`; desfazer → as 3 `NA_FATURA`;
  (d) pagamento parcial → fatura `PARCIAL`, de dentro `NA_FATURA`, e uma 4ª conta ainda entra; (e) fatura `QUITADA` → a
  conta nova vai para a do mês seguinte com `faturaJaPaga`, e a paga continua com o valor antigo (Review Focus 2);
  (f) tirar da fatura → conta `ABERTA`, fatura com a soma nova; tirar a última → fatura `CANCELADA`; pôr de novo no mesmo
  mês cria fatura nova (o índice único ignora a cancelada); (g) ajuste de −R$10,00 baixa a soma e o excluir devolve;
  (h) cancelar fatura com conta dentro recusa; (i) duas `porNaFatura` ao mesmo tempo no mesmo cartão e mês
  (`Promise.all`) → uma fatura, valor certo; (j) pagar uma conta `NA_FATURA` recusa com "paga pela fatura do cartão".
- [ ] **Passo 2:** falha por função inexistente. **Passo 3:** implementar. **Passo 4:** passa, e o resto do
  `teste:pagar` continua passando. **Passo 5:** commit `pagar: fatura do cartão no banco`.

### Task 3: Cartões e padrão dos sites (banco, ações e ⚙)

**Files:** Create `cartoes.js`; Modify `banco.js` (`lerConfigDoAPagar`, `salvarConfigDoAPagar`), `acoes.js`,
`JanelaDaConfiguracao.jsx`; Test bloco "Cartões".

**Interfaces (produz):**
- `listarCartoes({ soAtivos = false })` → `[{ id, nome, diaDoFechamento, diaDoVencimento, ativo, ordem }]`.
- `salvarCartao({ id, nome, diaDoFechamento, diaDoVencimento, ativo }, quem)` → `{ ok, cartao }` ou `{ ok: false, erro, erros }`.
  Nome repetido recusa. Mudar os dias **não mexe nas faturas que já existem** (só nas próximas). Desativar com fatura
  aberta é permitido (some das escolhas); com padrão de site apontando para ele recusa, com o nome do site.
- `salvarPadraoDoSite(site, { forma, cartaoId, contaBancariaId })` → `site` é `"aliexpress"` ou `"mercadoLivre"`; `forma`
  `"CARTAO"` exige cartão ativo, `"PIX_OU_SALDO"` exige conta bancária ativa; `null` apaga o padrão.
- `lerConfigDoAPagar()` passa a devolver `{ desde, cartoes, padraoAliExpress, padraoMercadoLivre }`.
- Ações: `salvarCartaoAcao`, `salvarPadraoDoSiteAcao` (acesso `tela.financeiro.pagar` em editar).

**Tela:** a janela ⚙ ganha as abas **Cartões** (tabela com cabeçalho que ordena: Nome, Fecha dia, Vence dia, Ativo;
edição na linha; "+ Adicionar cartão") e **Sites** (duas linhas, AliExpress e Mercado Livre: forma "Cartão" / "Pix ou
saldo" como rádio lado a lado, e o cartão ou a conta bancária). Na bolha do cartão: "O Rise guarda só o nome e os dias.".

- [ ] **Passo 1: testes que falham** (criar, nome repetido, dia 0 e 32 recusados, desativar com padrão recusa, padrão
  com cartão inativo recusa, padrão nulo apaga). **Passo 2:** falha. **Passo 3:** implementar banco, ações e tela.
  **Passo 4:** teste passa. **Passo 5:** commit `pagar: cartões e padrão de pagamento dos sites`.

### Task 4: Pedido a fornecedor no cartão

**Files:** Modify `parcelasDoPedido.js`, `doPedidoDeCompra.js`, `src/lib/compras/banco.js` (gravar `cartaoId` da linha),
`src/components/compras/ParcelasDoPedido.jsx`, `JanelaNovaContaAPagar.jsx` + `criarContasAPagarManuais`; Test blocos
"Pedido no cartão" e "Conta digitada no cartão".

**Regra:** com `formaPagamento = "CARTAO"`, cada linha de parcela tem um seletor **Cartão** (os ativos; o primeiro
escolhido preenche as demais linhas vazias). `contasEsperadasDoPedidoDeCompra` passa a devolver em cada conta
`cartao: { cartaoId, mesesAFrente }` quando a linha tem cartão: `mesesAFrente = k − 1` na parcela k, e o `dia` é o do
envio. Sem cartão na linha continua a conta comum com o aviso `cartaoSemFatura`, de texto novo: "Compra no cartão:
escolha o cartão no pedido.". A Entrada (parcela 0) nunca vai para a fatura. Sem linhas e forma cartão: uma parcela, sem
cartão, com o aviso.

A sincronização (`sincronizar`): conta nova com `cartao` nasce e entra por `porNaFatura`; conta viva `ABERTA` sem
pagamento que ganhou cartão entra; conta `NA_FATURA` cujo cartão ou mês mudou sai (`tirarDaFatura`) e entra na outra;
conta `NA_FATURA` que deixou de ser esperada ou cujo pedido voltou a Rascunho/Cancelado sai com `cancelar: true`; valor
novo numa conta `NA_FATURA` chama `refazerFatura`. Conta já `QUITADA` pela fatura: não muda; se o valor da parcela
mudou, ganha `pedidoMudou`; pedido cancelado → `conferirReembolso` ("Compra cancelada depois de paga na fatura: confira o
estorno."), que entra em `AVISOS_QUE_FICAM_NA_PAGA`.

**Conta digitada:** a Nova conta ganha "Cartão" ao lado da Forma; com cartão, cada parcela digitada entra na fatura pela
data do vencimento dela (`mesesAFrente = 0`).

- [ ] **Passo 1: testes que falham.** Pedido ZZ de R$300,00 em 3 parcelas no cartão ZZ (fecha 25, vence 5), enviado em
  2026-12-10: 3 contas `NA_FATURA` nas faturas "2027-01", "2027-02" e "2027-03", cada fatura R$100,00; trocar o cartão
  da 2ª linha → ela sai de uma fatura e entra na do outro cartão; voltar a Rascunho → as 3 saem e as faturas ficam
  `CANCELADA`; reenviar → renascem; com a fatura de janeiro paga, mudar o total do pedido → a de janeiro fica com
  `pedidoMudou` e as outras seguem o pedido; linha sem cartão → conta comum com o aviso; sincronizar duas vezes seguidas
  = 0 escritas (`atualizadoEm` igual). Conta digitada de 2 parcelas no cartão → 2 faturas.
- [ ] **Passo 2:** falha. **Passo 3:** implementar. **Passo 4:** passa, com os blocos da entrega 1 intactos.
  **Passo 5:** commit `pagar: parcela no cartão entra na fatura`.

### Task 5: Compras do AliExpress e do Mercado Livre

**Files:** Create `doSiteRegras.js`, `doSite.js`; Modify `aliexpress/importacao.js` (`importarLista`, `importarDetalhes`),
`mercadoLivre/compras.js` (onde grava a compra), `compras/banco.js` (`mudarStatus`, `reabrirPedido`, `excluirPedido`: para
pedido de site chamam `sincronizarContaDoSite` no lugar da de fornecedor); Test bloco "Sites".

**Interfaces:**
- `contaEsperadaDoSite(pedido, { config, acompanhado })` (puro) → `{ gera, cancelar, conta }`. `pedido` traz `origem`,
  `status`, `numero`, `aliexpress: { dataDoPedido, totalInformado, loja, externoId, canceladoNoAliExpressEm }`,
  `parcelasDoPagamento`. Gera com status ENVIADO/PARCIAL/FINALIZADO, `dataDoPedido ≥ desde` (ou `acompanhado`) e
  `totalInformado > 0`. `conta = { valor, vencimento: dia da compra, descricao: "<loja> · <nº da compra>", categoriaId:
  categoria do fornecedor ou "mercadoria", forma: { tipo: "CARTAO", cartaoId } | { tipo: "PIX_OU_SALDO", contaBancariaId }
  | null, aviso }`. Forma = a linha 1 de `parcelasDoPagamento` com `formaDoSite`, senão o padrão do site. Sem forma:
  `aviso: { tipo: "semPadrao", texto: "Diga como esta compra foi paga." }`. Cancelar quando o pedido é CANCELADO ou tem
  `canceladoNoAliExpressEm`.
- `sincronizarContaDoSite(pedidoId, tx = prisma, { agora })` → `{ criadas, atualizadas, canceladas, avisos }`. Uma conta
  por compra (`origem: "SITE"`, `parcela: 1`, `parcelas: 1`), credor = o fornecedor do pedido.
  - `CARTAO` → `porNaFatura` com o dia da compra.
  - `PIX_OU_SALDO` → `QUITADA`, com um pagamento `automatico: true`, `criadoPor: "sistema"`, data = dia da compra,
    `contaBancariaId` do padrão, forma "Pix ou saldo".
  - sem forma → `ABERTA` com `semPadrao`.
  - **Trocar a forma** (linha do pedido): desfaz o que era (tira da fatura, ou marca o pagamento automático como desfeito
    por "sistema") e aplica a nova, só naquela conta.
  - **Total mudou no site:** segue o site enquanto a conta não tem pagamento de pessoa nem `editadaAMao`; senão `pedidoMudou`.
  - **Cancelada no site:** `ABERTA` sem pagamento → `CANCELADA`; `NA_FATURA` com fatura não quitada → sai da fatura
    cancelada; pagamento automático de Pix/saldo, pagamento de pessoa ou fatura já quitada → fica, com
    `conferirReembolso` ("Compra cancelada no site depois de paga: confira o reembolso.").
  - Conta `canceladaAMao` não renasce. Nunca lança para fora: erro vira `console.error` e a importação segue.
- `sincronizarContasDosSites({ desde })` → percorre os pedidos de site com data ≥ corte sem conta viva (para quando o dono
  preenche o corte ou o padrão depois); chamada por `salvarConfigDoAPagar` e `salvarPadraoDoSite`, sem `await`, uma por vez.

**Ligação:** nas importações, depois da transação de cada pedido tocado, `await sincronizarContaDoSite(pedidoId)` dentro
de `try/catch`; em `importarDetalhes` também (o total pode mudar).

- [ ] **Passo 1: testes que falham.** Pedido ZZ de origem ALIEXPRESS, total R$80,00, data 2026-12-20: (a) sem corte → nada;
  (b) corte 2026-12-01 e sem padrão → `ABERTA` vermelha com `semPadrao`; (c) padrão cartão → `NA_FATURA`, fatura de
  R$80,00; (d) padrão Pix ou saldo → `QUITADA`, 1 pagamento automático na data da compra, e o Desfazer à mão recusa;
  (e) trocar a forma no pedido de Pix para cartão → pagamento desfeito, conta na fatura; (f) total zero → nada, e com o
  total chegando depois nasce; (g) total muda de 80 para 75 → conta e fatura seguem; (h) cancelada no site com conta na
  fatura aberta → conta `CANCELADA`, fatura sem ela; com fatura paga → `conferirReembolso`; (i) data anterior ao corte →
  nada; (j) origem MERCADO_LIVRE com o padrão do ML; (k) **sincronizar 3 vezes = 0 escritas**, e conta cancelada à mão
  não renasce (Review Focus 4); (l) valor vem de `totalInformado`, não da soma dos itens (itens somando R$70,00).
- [ ] **Passo 2:** falha. **Passo 3:** implementar. **Passo 4:** passa; rodar também os testes do AliExpress e das
  compras do ML (os nomes que o `package.json` der), sem regressão. **Passo 5:** commit
  `pagar: contas das compras do AliExpress e do Mercado Livre`.

### Task 6: Recarga do frete

**Files:** Create `doFrete.js`; Modify `src/lib/frete/saldo.js` (`gerarRecarga`; o desenho a chama de `pedirRecarga`);
Test bloco "Recarga".

**Interface:** `contaDaRecarga(recarga, { hoje })` → `{ criada: boolean }`. Só com `status === "GERADA"` e hoje ≥ corte.
Conta `origem: "FRETE"`, `ABERTA`, credor "Melhor Envio", categoria `frete`, valor da recarga, vencimento hoje,
`recargaId`, forma "Pix" ou "Boleto", descrição "Recarga do Melhor Envio". Repetir não cria a segunda (índice
`ContaAPagar_recarga`; o conflito conta como já criada). Chamada em `gerarRecarga` depois do `create` da recarga, dentro de
`try/catch` que só registra: **a falha da conta não derruba a recarga**.

- [ ] **Passo 1: testes que falham** (com provedor falso: GERADA cria; FALHOU não; sem corte não; chamar duas vezes = uma
  conta; criação da conta forçada a falhar → `gerarRecarga` ainda devolve `ok: true`). **Passo 2:** falha.
  **Passo 3:** implementar. **Passo 4:** passa, e `npm run teste:frete` sem regressão. **Passo 5:** commit
  `pagar: conta da recarga do Melhor Envio`.

### Task 7: Modelos mensais (banco e regras)

**Files:** Create `modelosRegras.js`, `modelos.js`; Test bloco "Contas fixas".

**Interfaces:**
- Puro: `mesesDoModelo(hoje, quantos = 3)` → `["2026-12", "2027-01", "2027-02"]`; `vencimentoDoModelo(mes, dia)` (31 em
  mês curto = último dia); `validarModelo(dados)` (nome, credor ou fornecedor, categoria, dia 1 a 31, valor > 0).
- `listarModelos()` → com `contasFuturas: n` de cada um.
- `salvarModelo({ id, nome, fornecedorId, nomeDoCredor, categoriaId, dia, valor, valorFixo, forma, cartaoId }, quem)` →
  grava e chama `garantirContasDoModelo`. Na edição, as contas dele `ABERTA`/`NA_FATURA`, sem pagamento e sem
  `editadaAMao`, do mês corrente em diante, ganham credor, categoria, valor, vencimento, forma e cartão novos (entrando
  ou saindo da fatura).
- `garantirContasDoModelo(tx, modelo, { hoje, desde })` → para cada um dos 3 meses com vencimento ≥ corte, cria a conta
  `origem: "MODELO"`, `modeloId`, `mesDoModelo`, `valorAConfirmar: !valorFixo`, descrição = nome do modelo. Não cria se
  já existe viva, nem se existe cancelada com `canceladaAMao`. Com `cartaoId` → `porNaFatura` pelo vencimento.
- `contasQueSairiam(modeloId)` → quantas futuras (vencimento > hoje, sem pagamento) seriam canceladas: a tela mostra
  antes. `mudarSituacaoDoModelo(id, "PAUSADO" | "ENCERRADO" | "ATIVO", quem)` → pausar e encerrar cancelam essas (sem
  `canceladaAMao`, saindo da fatura); **Reativar é o Desfazer**: volta a `ATIVO` e garante as contas de novo.
- `rodarContasFixas({ hoje })` → todos os `ATIVO`; devolve `{ ok: true, criadas, falhas }`, nunca lança. Também é
  chamada por `salvarConfigDoAPagar` quando o corte muda (sem `await`), para as contas nascerem sem esperar o dia seguinte.

- [ ] **Passo 1: testes que falham.** Modelo ZZ dia 31, R$500,00, hoje 2027-01-10, corte 2027-01-01: 3 contas em
  2027-01-31, 2027-02-28 e 2027-03-31; rodar de novo = 0 criadas; `valorFixo: false` → `valorAConfirmar`; com cartão →
  `NA_FATURA`; editar o valor para R$550,00 → muda as 3, menos a paga e a `editadaAMao`; pausar → `contasQueSairiam` = o
  número certo e elas viram `CANCELADA`; reativar → renascem; cancelar uma à mão e rodar → não renasce (Review Focus 5);
  sem corte → nenhuma; vencimento anterior ao corte fica de fora; virada do mês (hoje 2027-02-01) cria só a de abril.
- [ ] **Passo 2:** falha. **Passo 3:** implementar. **Passo 4:** passa. **Passo 5:** commit `pagar: contas fixas (modelos mensais)`.

### Task 8: Rotina `contasFixas` no worker e a janela Contas fixas

**Files:** Modify `src/lib/saude/regras.js` (`{ id: "contasFixas", rotulo: "Contas fixas do mês" }`),
`scripts/worker-processo.js`, `acoes.js`, `AcoesDoAPagar.jsx`, `page.jsx`; Create `JanelaDasContasFixas.jsx`.

- Worker: uma vez por dia (primeira volta depois das 06:00 de São Paulo em que o dia mudou), pelo
  `rodarRotina("contasFixas", 24 h, () => rodarContasFixas())`, **sem `await` e com a marca "em curso"**, no molde do
  `monitorLI`. Só no worker normal.
- Botão **"Contas fixas"** no cabeçalho (letra azul; o azul cheio continua do "+ Nova conta"). Janela com a tabela dos
  modelos (cabeçalho que ordena: Nome, Credor, Categoria, Dia, Valor, Forma, Situação), "+ Nova conta fixa", edição em
  formulário dentro da janela, e por linha Pausar / Reativar / Encerrar. Pausar e Encerrar perguntam com a contagem ("3
  contas futuras serão canceladas."); depois, aviso de 15 s com **Desfazer** (reativa).
- Ações: `listarModelosAcao`, `salvarModeloAcao`, `mudarSituacaoDoModeloAcao`, `contasQueSairiamAcao`.

- [ ] **Passo 1:** teste no bloco da Saúde que existir: `contasFixas` está em `ROTINAS_DO_WORKER`; falha.
  **Passo 2:** implementar rotina, ações e janela. **Passo 3:** `teste:pagar` e o da Saúde passam; `npm run lint` limpo
  nos arquivos tocados. **Passo 4:** commit `pagar: rotina diária e janela das contas fixas`.

### Task 9: Telas da fatura e "Como foi paga"

**Files:** Create `AbaComprasDaFatura.jsx`, `JanelaDoAjuste.jsx`, `src/components/compras/ComoFoiPaga.jsx`; Modify
`JanelaDaContaAPagar.jsx`, `AbasDaContaAPagar.jsx` (`AbaDados`), `TabelaDeContasAPagar.jsx`, `acoes.js`,
`BlocosDoPedido.jsx`, ação do pedido de compra, `src/lib/tour/contasAPagar.js`.

- Janela da conta de origem `FATURA`: aba **Compras da fatura** (N) com a tabela Foto (`FotoComLupa`, do 1º produto do
  pedido; sem pedido, sem foto), Descrição (link do pedido em nova janela), Categoria, Valor e a ação **Tirar da fatura**;
  cabeçalho que ordena; **"+ Ajuste"** abre a `JanelaDoAjuste` (descrição, valor que aceita negativo, categoria com
  padrão Taxas); ajuste tem lixeira no lugar do Tirar. Depois de tirar ou ajustar, aviso de 15 s com **Desfazer**
  (`devolverContaAFaturaAcao`, `excluirAjusteAcao`). Fatura paga: ações apagadas com o motivo no `title`. Valor da
  fatura travado em Dados, com o motivo.
- Conta `NA_FATURA`: em Dados, a linha "Na fatura: <cartão> · <mês>" (abre a fatura); Pagar apagado com "Paga pela fatura
  do cartão."; a categoria da fatura aparece "(várias)" na lista e na janela.
- Pedido de site (`origem` ALIEXPRESS ou MERCADO_LIVRE), no bloco Pagamento: **"Como foi paga"** com Padrão do site /
  Cartão (seletor) / Pix ou saldo (conta bancária). Grava a linha 1 de `ParcelaDoPedidoDeCompra` (`formaDoSite`,
  `cartaoId`, `contaBancariaId`) e chama `sincronizarContaDoSite`. Nenhum pagamento é registrado ali. Só para quem vê custo.
- Tour: passos novos "Contas fixas", "Cartões no ⚙" e "Compras da fatura" (`pularSemAlvo`).
- A tela passa por `frontend-design` (com as regras do Padrão visual) e `ecc:make-interfaces-feel-better`.

- [ ] **Passo 1:** testes de servidor no `teste:pagar` para `comprasDaFatura` (foto, ordem, ajuste na lista) e para a
  ação do "Como foi paga" (grava a linha e a conta muda); falham. **Passo 2:** implementar. **Passo 3:** passam; lint
  limpo. **Passo 4:** conferir no navegador a 1366 px, no banco de teste, com `npm run teste:pagar -- --manter`: fatura
  com 3 compras e 1 ajuste, tirar, desfazer, pagar a fatura, desfazer; pedido de site trocando a forma; ⚙ e Contas
  fixas. **Passo 5:** commit `pagar: compras da fatura, ajuste e como foi paga`.

### Task 10: MCP

**Files:** Modify `src/lib/mcp/contasAPagar.js` (e o registro das ferramentas, onde as listas `FERRAMENTAS_DO_A_PAGAR_*`
são lidas), bloco MCP do `teste:pagar` e `scripts/teste-mcp.js`.

- Leitura: `lerContaAPagar` devolve `fatura` (na conta de dentro) e `comprasDaFatura` (na fatura);
  `lerConfiguracaoDoAPagar` devolve cartões, padrão dos sites e as contas fixas; `listarContasAPagar` aceita a situação
  "naFatura" (já existe) e devolve `cartao` e `mesDaFatura`.
- Escrita, em dois passos (prévia sem `confirmo`), com linha no registro de atividades:
  - `salvarContaFixa` (criar, editar, e `situacao` para pausar, encerrar ou reativar; a prévia diz quantas contas futuras
    saem).
  - `ajustarFatura` (`acao`: "ajuste", "excluirAjuste", "tirar", "devolver").
  - `configurarContasAPagar` ganha `cartoes` (lista de `{ id?, nome, diaDoFechamento, diaDoVencimento, ativo }`),
    `padraoAliExpress` e `padraoMercadoLivre`.
  - `criarContaAPagar` ganha `cartao`; `montarPedidoDeCompra` aceita `cartao` em cada parcela e, no pedido de site,
    `comoFoiPaga`.
- Textos das ferramentas repetem: "O Rise só registra: nenhum dinheiro é pago nem transferido daqui.".

- [ ] **Passo 1: testes que falham** (prévia não grava; com `confirmo` grava; sem `tela.financeiro.pagar` em editar
  recusa; `lerContaAPagar` de uma fatura traz as compras). **Passo 2:** falha. **Passo 3:** implementar.
  **Passo 4:** `teste:pagar` e `teste:mcp` passam. **Passo 5:** commit `pagar: MCP das contas fixas, da fatura e dos cartões`.

### Task 11: Fechamento

- [ ] `npm run lint` limpo; `teste:pagar`, `teste:mcp`, `teste:financeiro` (sozinho), `teste:frete`, o teste das compras
  (AliExpress e ML), o da Saúde, `teste:acessos` e `teste:navegacao` passam, um por vez.
- [ ] Conferir que nenhum arquivo do receber mudou: `git diff --stat main -- src/lib/financeiro/*.js
  src/components/financeiro/*.jsx src/app/financeiro/receber src/lib/mcp/financeiro.js` vazio.
- [ ] `CLAUDE.md`: seção "Contas a pagar, entrega 2", a linha do Financeiro na tabela Estado e a contagem de asserções do
  `teste:pagar`; memória `projeto-contas-a-pagar.md`.
- [ ] Revisão do ramo inteiro (um revisor, ou `/code-review`), correções, e a entrega ao dono com "O que foi feito" e
  "Testes que você pode fazer". Merge na `main` só com o ok dele; deploy só com o "sobe".

## Ordem e dependências

1 → 2 → 3 → 4 (usa 2 e 3) → 5 (usa 2 e 3) → 6 (independente, pode vir antes) → 7 (usa 2) → 8 (usa 7) → 9 (usa 2, 3 e 5)
→ 10 (usa tudo) → 11.

## Decisões deste plano (o desenho não ditou; conferir)

1. **Cartão por parcela no pedido a fornecedor**, escolhido na linha da parcela; sem cartão a conta continua comum, com o aviso.
2. **Mudar os dias de um cartão não refaz as faturas que já existem**; vale das próximas em diante.
3. **Compra de site é uma conta só** (parcela 1/1), mesmo parcelada no cartão do site: o Rise não sabe o parcelamento.
   Compra parcelada no cartão se acerta com "Tirar da fatura" e conta digitada, ou fica para um pedido seu.
4. **Tirar da fatura e + Ajuste têm Desfazer** (devolver à mesma fatura; excluir o ajuste), por 15 s na tela e sempre pelo MCP.
5. **Compra cancelada no site depois de paga** fica como está, com o aviso para conferir o reembolso; o Rise não cria crédito sozinho.
6. **A rotina das contas fixas roda uma vez por dia depois das 06:00** e também ao salvar o modelo ou o corte.
7. **Fatura sem compras e com pagamento** não se cancela sozinha: fica com aviso até o pagamento ser desfeito.
