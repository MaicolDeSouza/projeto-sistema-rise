# Venda editável, Clonar venda e Nova venda — plano de construção

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** rascunho de venda só no Rise (Nova venda e Clonar venda) que "Confirmar venda" transforma em pedido do Bling; depois, editar a venda do Bling pelo Rise.

**Architecture:** o rascunho mora na tabela nova `RascunhoDeVenda` (itens em JSON) e nunca entra em `PedidoDeVenda`. Confirmar adapta o rascunho ao formato que `montarCorpoDoPedido` (da proposta) já entende, faz o `POST /pedidos/vendas` e traz o pedido para Vendas pela leitura de sempre (`lerPedidoDaOrigem` + `aplicarPedidoLido`). A edição da venda do Bling (entrega 2) reusa o formulário e faz `PUT` + releitura.

**Tech Stack:** Next.js (ler `node_modules/next/dist/docs/` antes de API de framework), React 19, JavaScript, Prisma/Postgres, Tailwind, lucide-react.

**Spec:** `docs/superpowers/specs/2026-12-23-venda-editavel-design.md`

## Global Constraints

- Interface em português COM acento; identificadores e comentários sem acento; comentário diz o porquê com a data.
- Dinheiro sem espaço (`moeda`/`emDinheiro`); foto com `FotoComLupa`; tabela com cabeçalho fixo (`overflow-clip`); popup de sucesso `ConclusaoDoEnvio`; janela com `role="dialog"` e `propsDoFundo`; exclusão com popup listando o conteúdo.
- Toda ação de servidor confere `acao.pedidos.editar` e passa pelo `comAtividade`.
- `BLING_ESCRITA` (com a lista de códigos) vale para Confirmar; nada é enviado ao Bling real nos testes (Bling falso).
- Venda do ML, Shopee e LI nunca edita. Rascunho não conta em nada que lê `PedidoDeVenda`.
- Commit só dos arquivos da tarefa (`git commit -- caminhos`), na `main`, sem push e sem deploy.

## Review Focus

1. Clique duplo em "Confirmar venda" → um pedido só no Bling (teste na tarefa 3).
2. Bling responde 5xx ou a rede cai depois do POST → o rascunho fica "confirmando", não reenvia sozinho e manda conferir no Bling (tarefa 3).
3. Clonar venda com item sem produto do Rise → o item vem marcado e o Confirmar fica impedido com o motivo (tarefas 1 e 2).
4. Rascunho com produto excluído depois de criado → abre sem erro, item marcado "produto não existe mais" (tarefa 2).
5. Quantidade 0, preço negativo, desconto acima de 100% digitados → recusados no Salvar com a linha apontada (tarefa 1).

---

### Task 1: regras puras do rascunho

**Files:**
- Create: `src/lib/pedidos/rascunho/regras.js`
- Create: `scripts/teste-rascunho-venda.js`; Modify: `package.json` (`"teste:rascunhos": "node scripts/teste-rascunho-venda.js"`)

**Interfaces — Produces:**
- Item do rascunho (JSON): `{ produtoId|null, sku, titulo, quantidade:int, precoUnitario:number, descontoPercentual:number, precoDeOrigem:number|null }`.
- `totaisDoRascunho(rascunho) -> { produtos, desconto, frete, total }` (2 casas; `desconto` = soma dos descontos dos itens + `descontoGeral`; frete só soma quando `fretePorConta === "CIF"`).
- `validarRascunho(entrada) -> { ok, dados } | { ok:false, erros:[{ linha|null, texto }] }` (quantidade inteira ≥ 1, preço ≥ 0, desconto 0 a 100, `descontoGeral` ≤ produtos, `parcelas` 1 a 12, textos aparados; `ocCliente` ≤ 60, observações ≤ 2000).
- `itensDoClone(pedido) -> item[]` (de `lerPedidoDeVenda`: quantidade em unidades do produto do Rise; `precoUnitario` e desconto do item; `produtoId` nulo fica nulo).
- `impedimentosDeConfirmar(rascunho, produtosNoBling: Map<produtoId, blingId|null>) -> string[]` com os textos: "Escolha o cliente.", "O rascunho não tem itens.", "N item(ns) sem produto do Rise: troque o item.", "Sem cadastro no Bling: A, B.".
- `comoPropostaParaOBling(rascunho) -> objeto` no formato lido por `montarCorpoDoPedido` (`numero`, `itens` com `fator: 1`, `unidade: "UN"`, `nomeInterno: titulo`, `totais`, `fretePorConta`, `freteDiluido: false`, `formaPagamento`, `condicaoNome`, `parcelas`, `ocCliente`, `observacoesNf`, `observacoesInternas`, `origemDoTexto`).

- [ ] Escrever as asserções (totais com desconto de item + geral + frete CIF e FOB; cada recusa do item 5 do Review Focus; clone de venda com kit e com item sem produto; os quatro impedimentos; o adaptador produzindo, via `montarCorpoDoPedido`, itens e total iguais aos do rascunho).
- [ ] Rodar `npm run teste:rascunhos` e ver falhar; implementar; rodar e ver passar.
- [ ] `montarCorpoDoPedido`: a 1ª linha das observações internas vira `proposta.origemDoTexto ?? "Gerado pela Proposta N do Rise."`; o adaptador manda "Gerado pelo Rascunho N de venda do Rise."; `npm run teste:propostas` continua ok.
- [ ] Commit.

### Task 2: tabela e banco do rascunho

**Files:**
- Modify: `prisma/schema.prisma`; Create: `prisma/migrations/20261223_rascunho_de_venda/migration.sql`
- Create: `src/lib/pedidos/rascunho/banco.js`
- Modify: `src/lib/acessos/recursos.js` (`acao("acao.pedidos.editar", "Editar venda e rascunhos de venda", "tela.pedidos")`) e a semeadura das funções (Administrador ganha; as demais não)
- Test: `scripts/teste-rascunho-venda.js`

**Modelo `RascunhoDeVenda`:** `id`, `numero Int @unique` (advisory lock `rascunhoDeVenda.numero`, começa em 1), `clienteId String?` (relation `Cliente`, `onDelete: SetNull`), `clonadoDoPedidoId String?`, `clonadoDaVenda Int?`, `itens Json`, `descontoGeral Decimal(12,2) @default(0)`, `frete Decimal(12,2) @default(0)`, `fretePorConta FretePorConta` (padrão: o valor do enum que quer dizer "sem frete"; conferir no schema), `formaPagamento String?`, `condicaoNome String?`, `parcelas Int @default(1)`, `ocCliente String?`, `observacoesNf String?`, `observacoesInternas String?`, `confirmandoEm DateTime?`, `blingPedidoId String?`, `pedidoId String?`, `criadoPor String`, `criadoEm`, `atualizadoEm`. Índice em `blingPedidoId`.

**Interfaces — Produces** (todas devolvem `{ ok, ... }` ou `{ ok:false, erro }`):
- `criarRascunho({ quem }) -> { ok, numero }`
- `clonarVenda(pedidoId, { quem }) -> { ok, numero }` (cliente, `itensDoClone`, frete cobrado, observações; sem pagamento)
- `lerRascunho(numero) -> rascunho|null` com `cliente` (os campos do `CartaoDoCliente`), cada item acrescido de `foto`, `localizacao`, `estoque`, `precoDeHoje`, `existe`, e `totais`
- `salvarRascunho(numero, entrada) -> { ok }` (passa por `validarRascunho`; recusa com "Este rascunho já virou venda." quando há `confirmandoEm`)
- `excluirRascunho(numero) -> { ok }` (mesma recusa)
- `listarRascunhos() -> linha[]` e `contarRascunhos() -> number` (só os sem `blingPedidoId` e sem `confirmandoEm`)
- `buscarProdutosParaORascunho(texto) -> [{ id, sku, titulo, preco, foto, localizacao, estoque }]` (código ou nome, até 12, sem insumo)

- [ ] Asserções: numeração com dois `criarRascunho` ao mesmo tempo; clone de `ZZ-RV-*` (com e sem produto); salvar e reler igual; produto apagado → `existe: false` sem erro; excluir; recusas depois de confirmado; lista e contagem; `PedidoDeVenda` sem nenhuma linha nova depois de tudo.
- [ ] Rodar e ver falhar; migration no banco do PC; implementar; rodar e ver passar; `npm run teste:acessos`.
- [ ] Commit.

### Task 3: Confirmar venda

**Files:**
- Create: `src/lib/pedidos/rascunho/confirmar.js`
- Test: `scripts/teste-rascunho-venda.js` (com `criarBlingFalso` de `scripts/lib/blingFalso.js`)

**Interfaces:**
- Consumes: `comoPropostaParaOBling`, `impedimentosDeConfirmar`, `montarCorpoDoPedido`, `escolherFormaDoBling`, `enviarClienteAoBling`, `lerPedidoDaOrigem("BLING", id, { bling })`, `aplicarPedidoLido`.
- Produces: `conferirConfirmacao(numero) -> { ok, impedimentos, resumo: { cliente, itens, total } }` e `confirmarVenda(numero, { bling, agora }) -> { ok, blingPedidoId, pedidoId|null, jaExistia? } | { ok:false, erro }`.

Mesma sequência do `gerarPedidoDeVenda`: já tem `blingPedidoId` → devolve `jaExistia`; marca `confirmandoEm` com `updateMany` condicional (count 0 → "Esta venda já está sendo confirmada (ou ficou sem resposta do Bling). Confira no Bling antes de tentar de novo."); `exigirEscrita` por código e cliente no Bling antes do POST (falha solta a marca); recusa 4xx solta a marca, 5xx e erro de rede NÃO soltam. Depois do id gravado, lê o pedido e aplica; se a leitura falhar, devolve `pedidoId: null` (o worker traz) sem desfazer nada.

- [ ] Asserções: caminho feliz (um POST, corpo com itens, total e parcelas; `PedidoDeVenda` criado com canal BLING e `pedidoId` gravado no rascunho); dois `confirmarVenda` ao mesmo tempo → um POST; segundo depois de pronto → `jaExistia`; Bling 400 → marca solta e erro com o detalhe; Bling 500 → marca fica; impedimentos barram sem POST; trava fechada barra sem POST.
- [ ] Rodar e ver falhar; implementar; rodar e ver passar; `npm run teste:pedidos` e `teste:propostas` ok.
- [ ] Commit.

### Task 4: ações de servidor e a tela do rascunho

**Files:**
- Create: `src/app/pedidos/rascunhos/acoes.js`, `src/app/pedidos/rascunhos/[numero]/page.jsx`
- Create: `src/components/pedidos/rascunho/EditorDoRascunho.jsx`, `ItensDoRascunho.jsx`, `PagamentoDoRascunho.jsx`, `JanelaConfirmarVenda.jsx`
- Modify: `src/components/pedidos/CartaoDoCliente.jsx` (propriedade opcional `aoTrocar` → botão "Trocar cliente", reusando `JanelaVincularCliente`)

**Tela (linha-guia: o operador vê primeiro cliente, itens e total; a ação principal é Confirmar venda):** cabeçalho `SetaParaLista` + "Rascunho N" + "clonado da Venda M" (link) quando houver; abas "Cliente e itens" e "Pagamento" no desenho da venda. Itens: busca (código ou nome) que acrescenta linha; colunas foto, produto (código, localização, estoque), Qtd., Valor un., Desc. %, Total, lixeira; "!" âmbar no preço quando ele difere do `precoDeHoje`, com "Usar o preço de hoje". Abaixo: desconto geral, frete (por conta de quem + valor), OC do cliente, observações da nota e internas, totais. Pagamento: forma, condição e parcelas (as listas da proposta), com as parcelas calculadas embaixo. Salva sozinho 800 ms depois da última mudança (indicador "Salvo" / "Salvando…" / erro em vermelho com a linha). Rodapé: "Excluir rascunho" (popup com cliente, itens e total) e **"Confirmar venda"** (janela com o resumo, a linha "Cria o pedido no Bling" e os impedimentos; desabilitado com o motivo). Sucesso: `ConclusaoDoEnvio` "Venda confirmada" e ida para `/pedidos/<pedidoId>` (sem `pedidoId`: "O pedido foi criado no Bling e entra em Vendas em até 5 minutos", volta à lista). Rascunho já confirmado abre só leitura com o link da venda.

- [ ] Ações: `criarRascunhoAcao`, `clonarVendaAcao`, `salvarRascunhoAcao`, `excluirRascunhoAcao`, `buscarProdutosAcao`, `conferirConfirmacaoAcao`, `confirmarVendaAcao`; todas com o acesso e o `comAtividade`; `teste:atividades` e `teste:acessos` ok.
- [ ] Componentes e página; lint.
- [ ] Conferir no navegador em 1366 px: criar, buscar item, editar, recarregar (voltou igual), "!" do preço, excluir, janela de confirmar com impedimento. Confirmar de verdade NÃO (Bling real travado no PC): fica coberto pelo teste.
- [ ] `ecc:make-interfaces-feel-better` na tela; commit.

### Task 5: entradas na lista e na venda

**Files:**
- Modify: `src/app/pedidos/page.jsx`, `src/components/pedidos/FiltrosDePedidos.jsx` (botão "Nova venda" principal à direita; botão de filtro "Rascunhos (N)" ao lado de "Em separação", só com N > 0 e com o acesso)
- Create: `src/components/pedidos/rascunho/TabelaRascunhos.jsx` (`?rascunhos=1` troca a tabela: Rascunho, Cliente, Itens com o `DescricaoDiversos`, Total, Criado por, Criado em, Clonado de; linha inteira abre)
- Modify: `src/components/pedidos/RodapeDoPedido.jsx` ("Clonar venda", em toda venda, só com o acesso)

- [ ] Implementar; lint; conferir no navegador: Nova venda abre rascunho em branco; Clonar numa venda de teste abre o rascunho preenchido; o filtro lista e some com zero; sem o acesso os três somem.
- [ ] `teste:pedidos`, `teste:navegacao`, `teste:rascunhos`; commit.
- [ ] CLAUDE.md (linha Pedidos da tabela Estado + seção curta) e a memória do projeto.

### Task 6 (entrega 2): medir o PUT do Bling — só com o ok do dono

- [ ] Script de uso único `scripts/medir-put-pedido-bling.js --confirmo` (trava na linha de comando, nunca no `.env`): cria um pedido de teste com `ZZ-TESTE-BLING`, lê, faz `PUT /pedidos/vendas/{id}` trocando quantidade, preço, parcelas e observação, relê e imprime antes × depois; grava o resultado em `docs/superpowers/evidencias/`.
- [ ] Com a medição em mãos, escrever o plano da edição (formulário reaproveitado, `editarVendaDoBling`, Histórico e Restaurar, bloqueios de nota/cancelada/conferida/em separação/etiqueta) num plano próprio.
