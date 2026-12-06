# Registro de atividades, entrega 1 (base + Produtos) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gravar quem fez o que, quando e em qual código nas ações de Produtos e em tudo o que grava pelo MCP, com a consulta pelo chat (`consultarAtividades`) e a tela Configurações › Atividades.

**Architecture:** Uma tabela `Atividade` e uma lib `src/lib/atividades/` (regras puras + banco). Cada Server Action de Produtos passa pelo invólucro `comAtividade`, que lê o "antes", roda o trabalho e grava a linha com `ok`, `recusado` ou `erro`. O MCP grava num ponto só (`executar` em `servidor.js`). Uma rotina diária do worker apaga o que passou de 12 meses.

**Tech Stack:** Next.js 16 (Server Actions), Prisma 7 + PostgreSQL 17, JavaScript (sem TypeScript), teste em script Node (`scripts/teste-*.js` com `resolver-alias.js`).

**Spec:** `docs/superpowers/specs/2026-12-06-registro-de-atividades-design.md`

## Global Constraints

- Interface com acento; identificadores, comentários e chaves sem acento.
- Falha ao registrar NUNCA derruba nem atrasa a ação: `registrarAtividade` nunca lança (erro vai ao `console.error`).
- Nunca guardar segredo (senha, token, chave). CPF, CNPJ, telefone e e-mail passam por `mascararDadosPessoais` (`src/lib/riseAi/mascarar.js`).
- Texto de um campo cortado em 300 caracteres; `antes` + `depois` juntos até 8 KB em JSON (acima disso, só `{ campos: [nomes] }`).
- Só ações de pessoas (tela e MCP); rotinas automáticas não registram.
- Prévia do MCP (sem `confirmo: true`) não registra.
- Guarda 12 meses (`RETENCAO_DIAS = 365`).
- Horário mostrado sempre em São Paulo (`America/Sao_Paulo`).
- Lista: 100 por página com `NavegacaoDoTopo` / `porPaginaDaUrl`, filtro no cabeçalho (padrões do CLAUDE.md).
- Acesso da tela e da ferramenta: `tela.configuracoes.usuarios` (não delegável = só Administrador), o mesmo da Saúde do Rise. **Decisão do plano:** o spec pedia um recurso novo `tela.configuracoes.atividades` não delegável; reaproveitar o de Usuários tem o mesmo efeito sem mexer em catálogo e semeadura.
- Teste novo `npm run teste:atividades`: Postgres local, SEM rede, só dados `ZZ-AT-*` (produtos) e logins `zz-at-*`.

## Review Focus

1. **Banco do registro fora do ar no meio de uma exclusão:** o produto é excluído e a tela recebe `ok: true`. Teste na Tarefa 2 (`registrarAtividade` com banco falso que lança).
2. **SKU trocado no Salvar:** perguntar pelo código antigo ainda acha o histórico. Teste na Tarefa 3 (`relacionados` com os dois SKUs).
3. **Exclusão em lote com um produto barrado e outro não:** uma linha por produto, a barrada com `recusado` e a frase. Teste na Tarefa 3.
4. **Produto com descrição enorme e muitos anúncios:** a cópia da exclusão não passa de 8 KB e não derruba a gravação. Teste na Tarefa 1 (`limitarPar`) e na Tarefa 3.
5. **MCP chamado em prévia e depois com `confirmo`:** só a segunda vira linha. Teste na Tarefa 4.

---

## Arquivos

| Arquivo | Responsabilidade |
|---|---|
| `prisma/schema.prisma` + `prisma/migrations/20261213_atividades/migration.sql` | modelo `Atividade` |
| `src/lib/atividades/regras.js` | puro: `mudancas`, `limitar`, `limitarPar`, `marca`, `TIPOS`, `rotuloDaAcao`, `dataEmSP` |
| `src/lib/atividades/banco.js` | `registrarAtividade`, `comAtividade`, `listarAtividades`, `limparAtividadesAntigas` |
| `src/app/produtos/acoes*.js` | chamar `comAtividade` nas ações da tabela da Tarefa 3 |
| `src/lib/mcp/atividades.js` | ferramenta `consultarAtividades` e `atividadeDaChamadaMcp` |
| `src/lib/mcp/servidor.js`, `src/lib/mcp/consultas.js` | gravar a linha do MCP e o resumo da ferramenta nova |
| `src/app/configuracoes/atividades/page.jsx`, `src/components/configuracoes/TabelaDeAtividades.jsx` | tela |
| `src/lib/configuracoes/catalogo.js` | cartão "Atividades" |
| `scripts/worker-processo.js`, `src/lib/saude/regras.js` | rotina `atividades` |
| `scripts/teste-atividades.js`, `package.json`, `scripts/teste-mcp.js`, `CLAUDE.md` | testes e documentação |

---

### Task 1: Tabela e regras puras

**Files:**
- Modify: `prisma/schema.prisma` (depois de `model ChamadaMcp`)
- Create: `prisma/migrations/20261213_atividades/migration.sql` (gerada pelo Prisma e conferida à mão: tirar as linhas que apagam os índices de trigramas, ver CLAUDE.md "BUSCA AMPLA")
- Create: `src/lib/atividades/regras.js`
- Create: `scripts/teste-atividades.js`; Modify: `package.json` (`"teste:atividades": "node scripts/teste-atividades.js"`)

**Interfaces:**
- Produces:
  - Modelo `Atividade { id String @id @default(cuid()); quando DateTime @default(now()); login String; nome String; origem String; acao String; resultado String; mensagem String?; alvoTipo String?; alvoId String?; alvoCodigo String?; relacionados String[]; resumo String; antes Json?; depois Json? }` com `@@index([relacionados], type: Gin)`, `@@index([login, quando])`, `@@index([quando])`.
  - `TIPOS = ["produto", "pedidoDeVenda", "pedidoDeCompra", "anuncio", "cliente"]`
  - `marca(tipo: string, codigo: string) -> string | null` → `"produto:101001"` (código aparado; vazio devolve `null`)
  - `mudancas(antes: object, depois: object, campos: string[]) -> { antes: object, depois: object } | null` (só os campos diferentes; `Decimal`/`Date` comparados por `String()`; nada mudou → `null`)
  - `limitar(valor: any) -> any` (corta texto em 300, mascara dado pessoal, apaga chaves com nome de segredo: `/senha|token|segredo|chave|secret|password/i`)
  - `limitarPar(antes, depois) -> { antes, depois }` (aplica `limitar`; se o JSON dos dois passar de 8.192 bytes, devolve `{ antes: { campos: [nomes das chaves] }, depois: null }`)
  - `ROTULOS_DAS_ACOES` (mapa `acao -> rótulo` da tela, ex.: `"produto.excluir": "Excluir produto"`, um para cada `acao` da Tarefa 3) e `rotuloDaAcao(acao) -> string` (desconhecida: a própria `acao`; `mcp.x` → `"Claude: x"`)
  - `dataEmSP(data: Date) -> "06/12/2026 10:02:11"`

- [ ] **Step 1: Escrever os testes puros em `scripts/teste-atividades.js`** (mesmo molde de `teste-saude.js`: `register` do `resolver-alias.js`, `conferir(nome, obtido, esperado)`, resumo no fim e `process.exit(falhas ? 1 : 0)`):
  - `marca("produto", " 101001 ")` → `"produto:101001"`; `marca("produto", "")` → `null`
  - `mudancas({ precoVenda: "10.00", nome: "A" }, { precoVenda: "12.00", nome: "A" }, ["precoVenda", "nome"])` → `{ antes: { precoVenda: "10.00" }, depois: { precoVenda: "12.00" } }`
  - `mudancas` sem diferença → `null`
  - `limitar("x".repeat(500)).length` → `300`
  - `limitar({ obs: "ligar 54988990008", senhaDoPortal: "abc" })` → `obs` sem `54988990008` e sem a chave `senhaDoPortal`
  - `limitarPar` com 200 campos de 299 caracteres → `{ antes: { campos: [...200 nomes] }, depois: null }`
  - `rotuloDaAcao("produto.excluir")` → `"Excluir produto"`; `rotuloDaAcao("mcp.ajustarEstoque")` → `"Claude: ajustarEstoque"`
  - `dataEmSP(new Date("2026-12-06T13:02:11Z"))` → `"06/12/2026 10:02:11"`
- [ ] **Step 2: Rodar `npm run teste:atividades`** — esperado: falha ao importar `src/lib/atividades/regras.js`.
- [ ] **Step 3: Escrever `regras.js` e o modelo; gerar e aplicar a migration** (`npx prisma migrate dev --name atividades --create-only`, renomear a pasta para `20261213_atividades`, conferir o SQL, `npx prisma migrate dev`, `npx prisma generate`).
- [ ] **Step 4: Rodar `npm run teste:atividades`** — esperado: todas `ok`.
- [ ] **Step 5: Commit** — `git commit -m "feat(atividades): tabela e regras puras" -- prisma/schema.prisma prisma/migrations/20261213_atividades src/lib/atividades/regras.js scripts/teste-atividades.js package.json`

---

### Task 2: Registrador e consulta no banco

**Files:**
- Create: `src/lib/atividades/banco.js`
- Modify: `scripts/teste-atividades.js`

**Interfaces:**
- Consumes: Tarefa 1.
- Produces:
  - `registrarAtividade(linha, { db = prisma, quem = null } = {}) -> Promise<void>` — `linha = { acao, origem = "tela", resultado = "ok", mensagem, alvo: { tipo, id, codigo } | null, relacionados: string[], resumo, antes, depois }`. Sem `quem`, lê `sessaoDeAcessos()` (`login`, `usuario?.nome ?? login`; sem login: `"pc"`). Junta a marca do alvo aos `relacionados` sem repetir, aplica `limitarPar`, `mensagem` cortada em 500. **Nunca lança.**
  - `comAtividade(acao, { ler, linha }, trabalho, opcoes) -> Promise<resultado>` — `antes = await ler?.()` (se `ler` lança, `antes = null` e o trabalho roda); roda `trabalho()`; com `{ ok: false }` grava `resultado: "recusado"` e `mensagem` = `erro` (ou, sem `erro`, os `erros` por campo em `"campo: frase; ..."`); se `trabalho` lança, grava `resultado: "erro"` com a mensagem e relança; senão `"ok"`. `linha(resultado, antes)` devolve `{ alvo, relacionados, resumo, antes, depois }`. Devolve o resultado do trabalho sem mexer. `opcoes` vai para `registrarAtividade`.
  - `listarAtividades({ codigo, tipo, login, acao, resultado, de, ate, pagina = 1, porPagina = 100, direcao = "desc" }) -> { linhas, total, pagina, totalPaginas }` — com `codigo` sem `tipo`: `relacionados hasSome` das marcas de todos os `TIPOS`; com `tipo`: só aquela marca. `de`/`ate` em `AAAA-MM-DD` de São Paulo (fim do dia inclusivo).
  - `limparAtividadesAntigas({ agora = Date.now(), db = prisma } = {}) -> Promise<number>` — apaga `quando < agora − 365 dias`; devolve quantas.

- [ ] **Step 1: Escrever os testes de banco** (logins `zz-at-*`, apagados no começo e no fim):
  - `registrarAtividade({ acao: "produto.excluir", alvo: { tipo: "produto", id: "x", codigo: "ZZ-AT-1" }, resumo: "Excluiu" }, { quem: { login: "zz-at-andrea", nome: "Andrea" } })` → uma linha com `relacionados` `["produto:ZZ-AT-1"]`, `origem` `"tela"`, `resultado` `"ok"`
  - `registrarAtividade(..., { db: { atividade: { create: () => { throw new Error("fora") } } } })` resolve sem lançar
  - `comAtividade` com trabalho que devolve `{ ok: false, erro: "Tem anúncio publicado" }` → linha `recusado` com essa `mensagem`, e o retorno é o mesmo objeto
  - `comAtividade` com trabalho que lança → linha `erro` e a exceção chega ao chamador
  - `comAtividade` com `ler` que lança → o trabalho roda e a linha grava com `antes` nulo
  - `listarAtividades({ codigo: "ZZ-AT-1" })` acha a linha; `({ codigo: "ZZ-AT-1", tipo: "pedidoDeVenda" })` não acha
  - linha gravada com `quando` `2026-12-07T02:30:00Z` (06/12 23:30 em SP): `listarAtividades({ login: "zz-at-andrea", de: "2026-12-06", ate: "2026-12-06" })` acha
  - `limparAtividadesAntigas` apaga a de 400 dias e deixa a de 10 dias
- [ ] **Step 2: Rodar `npm run teste:atividades`** — esperado: falha no import de `banco.js`.
- [ ] **Step 3: Escrever `banco.js`.**
- [ ] **Step 4: Rodar `npm run teste:atividades`** — esperado: todas `ok`.
- [ ] **Step 5: Commit** — `git commit -m "feat(atividades): registrador, consulta e limpeza" -- src/lib/atividades/banco.js scripts/teste-atividades.js`

---

### Task 3: Ações de Produtos registrando

**Files:**
- Modify: `src/app/produtos/acoes.js` (`salvarProduto` :821, `removerArquivo` :1303, `definirImagemPrincipal` :1350, `excluirProduto` :1379, `alternarConferido` :1469, `salvarFornecedorDoProduto` :1721, `definirFornecedorPadrao` :1776, `removerFornecedorDoProduto` :1802, `salvarConcorrenteDoProduto` :1854, `removerConcorrenteDoProduto` :1905)
- Modify: `src/app/produtos/acoes-edicao-rapida.js` (`salvarLocalizacao`, `salvarPrecoVenda`, `ajustarEstoque`)
- Modify: `src/app/produtos/acoes-nao-anunciar.js` (`marcarNaoAnunciar`)
- Modify: `src/app/produtos/acoes-bling.js` (`sincronizarComBling`, `cadastrarProdutoNoBling`, `enviarEstoqueAoBling`)
- Modify: `src/app/produtos/acoes-li.js` (`sincronizarComLI`, `cadastrarProdutoNaLI`, `completarCadastroNaLI`)
- Modify: `scripts/teste-atividades.js`

**Interfaces:**
- Consumes: `comAtividade`, `marca`, `mudancas` (Tarefas 1 e 2).
- Produces: as `acao` abaixo (a tela e a ferramenta usam estes nomes, e `ROTULOS_DAS_ACOES` tem um rótulo para cada):

| acao | ler (antes) | antes / depois gravados | resumo |
|---|---|---|---|
| `produto.excluir` | produto com `anuncios` (canal, idExterno, status) e fornecedor padrão (nome, custo) | antes = cópia: sku, nome, ean, estoque, precoVenda, custo, localizacao, fornecedor padrão, anúncios; depois = null | `Excluiu o produto {sku} ({nome})`; recusado: `Tentou excluir o produto {sku}` |
| `produto.salvar` | os campos de `ProdutoSchema` do produto (novo: null) | `mudancas` desses campos; novo: depois = sku, nome, precoVenda, estoque | `Criou o produto {sku}` / `Salvou o produto {sku} ({n} campos)` |
| `produto.preco` | precoVenda | mudancas | `Preço do {sku} de R${a} para R${b}` |
| `produto.localizacao` | localizacao | mudancas | `Localização do {sku} de {a} para {b}` |
| `produto.ajustarEstoque` | estoque | antes = estoque; depois = estoque gravado + o ajuste (tipo, quantidade, observacao) | `Estoque do {sku} de {a} para {b}` |
| `produto.conferido` | conferido | mudancas | `Marcou/Desmarcou o {sku} como conferido` |
| `produto.naoAnunciar` | — | depois = { canal, marcar } | `Marcou/Tirou "não anunciar" no {canal} do {sku}` |
| `produto.fornecedor.salvar` / `.padrao` / `.remover` | o vínculo (fornecedor, código, custo, padrão) | mudancas / cópia do removido | `... fornecedor {nome} do {sku}` |
| `produto.concorrente.salvar` / `.remover` | o vínculo | mudancas / cópia | `... concorrente {loja} do {sku}` |
| `produto.arquivo.remover` / `produto.imagemPrincipal` | o arquivo (tipo, nome) | cópia | `Removeu {tipo} {nome} do {sku}` / `Trocou a foto principal do {sku}` |
| `produto.bling.sincronizar` / `.cadastrar` / `.enviarEstoque` | — | depois = o que a ação devolveu, passado por `limitar` | `Sincronizou o {sku} com o Bling` ... |
| `produto.li.sincronizar` / `.cadastrar` / `.completar` | — | idem | `Sincronizou o {sku} com a Loja Integrada` ... |

  Regras: no `salvarProduto`, quando o SKU mudou, `relacionados` leva `marca("produto", antigo)` e `marca("produto", novo)`. `excluirProdutos` não registra sozinho: cada `excluirProduto` já grava a sua linha. O `negarSemAcesso` fica FORA do `comAtividade` (sem acesso não é erro de funcionário).

- [ ] **Step 1: Escrever os testes** (produtos `ZZ-AT-*` criados direto no Prisma, apagados no começo e no fim; as ações rodam como `pc`, administrador):
  - `excluirProduto` num produto sem anúncio → `ok`, linha `produto.excluir` `ok` com `antes.sku` `"ZZ-AT-1"` e `antes.estoque`
  - `excluirProduto` num produto com anúncio `PUBLICADO` que o canal não consegue conferir → recusado, linha `recusado` com a mesma mensagem que a tela recebeu
  - `excluirProdutos([livre, barrado])` → duas linhas, uma `ok` e uma `recusado`
  - produto `ZZ-AT-5` com `descricaoBase` de 20.000 caracteres e 30 anúncios rascunho → excluir grava a linha e `JSON.stringify(antes).length <= 8192`
  - `salvarPrecoVenda(id, "12,50")` → linha `produto.preco` com `antes.precoVenda` e `depois.precoVenda`
  - `salvarLocalizacao(id, "M2")` → linha `produto.localizacao`
  - `salvarProduto` trocando o SKU de `ZZ-AT-6` para `ZZ-AT-6B` (FormData montado com os campos atuais) → `listarAtividades({ codigo: "ZZ-AT-6" })` acha a linha `produto.salvar`
  - guarda estático: `ACOES_QUE_REGISTRAM` (constante no teste, arquivo → nomes da tabela acima); para cada função, o corpo dela no arquivo contém `comAtividade(`
- [ ] **Step 2: Rodar `npm run teste:atividades`** — esperado: falham as asserções novas.
- [ ] **Step 3: Envolver cada ação com `comAtividade`.** O corpo atual vira o `trabalho`, sem mudar o que a ação faz ou devolve. `ajustarEstoque` e as de Bling/LI não são chamadas no teste (falam com fora): ficam no guarda estático.
- [ ] **Step 4: Rodar `npm run teste:atividades`, `npm run teste:composicao`, `npm run teste:estoque`, `npm run teste:cadastros`, `npm run teste:imagens`** — esperado: todos `ok` (os quatro últimos provam que o comportamento das ações não mudou).
- [ ] **Step 5: Commit** — `git commit -m "feat(atividades): acoes de Produtos registram" -- src/app/produtos/acoes.js src/app/produtos/acoes-edicao-rapida.js src/app/produtos/acoes-nao-anunciar.js src/app/produtos/acoes-bling.js src/app/produtos/acoes-li.js scripts/teste-atividades.js`

---

### Task 4: MCP grava e consulta

**Files:**
- Create: `src/lib/mcp/atividades.js`
- Modify: `src/lib/mcp/servidor.js` (`executar`, ~linha 150; a lista `SO_LEITURA_DO_MCP`, linha 75)
- Modify: `src/lib/mcp/consultas.js` (`RESUMOS`)
- Modify: `scripts/teste-mcp.js` (lista de ferramentas esperadas e contagem de só leitura +1), `scripts/teste-atividades.js`

**Interfaces:**
- Consumes: `registrarAtividade`, `listarAtividades`, `marca`, `dataEmSP`, `rotuloDaAcao`, `TIPOS`.
- Produces:
  - `atividadeDaChamadaMcp({ nome, argumentos, resultado, gravadora, temConfirmo }) -> linha | null` (puro) — `null` quando `gravadora` é falso, quando `temConfirmo` e `argumentos.confirmo !== true`, ou para `anotarDuvida`. Senão `{ acao: "mcp." + nome, origem: "mcp", resultado: resultado.ok ? "ok" : "recusado", mensagem: resultado.erro, relacionados, resumo: "Pelo Claude: " + (RESUMOS[nome]?.(argumentos) ?? nome), depois: argumentos }`. `relacionados`: `marca("produto", v)` para as chaves `sku`, `codigo`, `skus[]`, `codigos[]`, `itens[].sku`, `itens[].codigo`; `marca("pedidoDeVenda", numero)` em ferramentas com `PedidoDeVenda` no nome; `marca("pedidoDeCompra", numero)` nas com `PedidoDeCompra`.
  - Em `servidor.js`: `gravadora` = a ferramenta está em `PROPOSTAS` com `anotacoes?.readOnlyHint !== true`; `temConfirmo` = o esquema dela tem a chave `confirmo`. A gravação vai depois do `registrar(...)` atual, com `quem: { login: autenticacao.login }` (o `nome` sai do `UsuarioRise` pelo login, dentro do `registrarAtividade`, quando `quem.nome` falta).
  - Ferramenta `consultarAtividades` (em `SO_LEITURA_DO_MCP`), esquema `{ codigo?, tipo?: enum(TIPOS), login?, acao?, resultado?: enum(["ok","recusado","erro"]), de?, ate?, limite?: 1..300 = 100 }`; exige `pode("tela.configuracoes.usuarios", "ver")` (senão `ErroDeFerramenta("Só o Administrador consulta as atividades.")`); devolve `{ total, linhas: [{ quando: dataEmSP, quem: nome, origem, acao: rotuloDaAcao, codigo: alvoCodigo, resumo, resultado, mensagem, antes, depois }] }` em ordem de tempo CRESCENTE (a história contada do começo, `direcao: "asc"`). A descrição diz: "Use para perguntas como 'o produto 101001 foi excluído, o que aconteceu?': chame com codigo e conte o fluxo em ordem, com quem, dia e hora."

- [ ] **Step 1: Escrever os testes**:
  - em `teste-atividades.js` (puro): `atividadeDaChamadaMcp({ nome: "ajustarEstoque", argumentos: { sku: "ZZ-AT-9", quantidade: 2 }, resultado: { ok: true }, gravadora: true, temConfirmo: true })` → `null`; com `confirmo: true` nos argumentos → `relacionados` `["produto:ZZ-AT-9"]`, `origem` `"mcp"`; `gravadora: false` → `null`
  - em `teste-mcp.js`: `consultarAtividades` entra na lista e na contagem de só leitura; um login sem o recurso recebe a recusa; com uma linha `zz-mcp` gravada, `consultarAtividades({ codigo })` devolve a linha com `quando` no formato `DD/MM/AAAA HH:MM:SS`; uma ferramenta de escrita que o teste já chama com `confirmo: true` grava uma `Atividade` `origem: "mcp"` com o login do teste, e a mesma chamada sem `confirmo` não grava
- [ ] **Step 2: Rodar `npm run teste:atividades` e `npm run teste:mcp`** — esperado: falham as asserções novas.
- [ ] **Step 3: Escrever `src/lib/mcp/atividades.js`, ligar em `executar`, registrar a ferramenta e o `RESUMOS.consultarAtividades`.**
- [ ] **Step 4: Rodar `npm run teste:atividades` e `npm run teste:mcp`** — esperado: todas `ok`.
- [ ] **Step 5: Commit** — `git commit -m "feat(atividades): MCP grava e consultarAtividades" -- src/lib/mcp/atividades.js src/lib/mcp/servidor.js src/lib/mcp/consultas.js scripts/teste-mcp.js scripts/teste-atividades.js`

---

### Task 5: Tela Configurações › Atividades

**Files:**
- Create: `src/app/configuracoes/atividades/page.jsx`
- Create: `src/components/configuracoes/TabelaDeAtividades.jsx`
- Modify: `src/lib/configuracoes/catalogo.js` (cartão `{ href: "/configuracoes/atividades", recurso: "tela.configuracoes.usuarios", rotulo: "Atividades", icone: History, resumo: "Quem fez o quê no Rise, e quando." }`)
- Modify: `scripts/teste-atividades.js` (opção `-- --manter`: grava um conjunto de linhas `zz-at` variadas e não apaga no fim)

**Interfaces:**
- Consumes: `listarAtividades`, `rotuloDaAcao`, `ROTULOS_DAS_ACOES`, `dataEmSP`.
- Produces: página com `exigirAcessoNaPagina("tela.configuracoes.usuarios", "ver")`, `dynamic = "force-dynamic"`, `PageHeader` "Atividades" com volta para Configurações. Parâmetros da URL: `quem`, `acao`, `resultado`, `codigo`, `de`, `ate`, `pagina`, `por`, `direcao` (só "Quando" ordena, `CabecalhoOrdenavel`). Colunas: Quando, Quem, Ação, Onde (link `/produtos?q={codigo}` quando `alvoTipo` é produto), Resumo (`truncate`), Resultado (ponto verde/âmbar/vermelho + texto). Filtro no cabeçalho de Quem, Ação e Resultado (só o que existe no banco), campo Código e período no topo, `NavegacaoDoTopo` no canto direito. Clicar na linha abre janela (`role="dialog"`, `propsDoFundo`) com a mensagem e a tabela campo | antes | depois. Sem linhas: "Nenhuma atividade no filtro."

- [ ] **Step 1: Escrever a página e a tabela.** Linha-guia: "nesta tela o operador precisa ver primeiro quem fez o quê e quando; a ação principal é filtrar por código ou pessoa".
- [ ] **Step 2: Conferir no navegador** (`preview_start` do dev server, `https://localhost:3000/configuracoes/atividades`) com as linhas do `npm run teste:atividades -- --manter`: filtros, paginação, janela do detalhe, largura 1366, nenhum erro no console. Passar por `ecc:make-interfaces-feel-better` (regra 10 do padrão visual). Depois, `npm run teste:atividades` (sem `--manter`) limpa.
- [ ] **Step 3: Rodar `npm run lint`** — esperado: sem erro.
- [ ] **Step 4: Commit** — `git commit -m "feat(atividades): tela Configuracoes > Atividades" -- src/app/configuracoes/atividades src/components/configuracoes/TabelaDeAtividades.jsx src/lib/configuracoes/catalogo.js scripts/teste-atividades.js`

---

### Task 6: Limpeza diária, Saúde e documentação

**Files:**
- Modify: `scripts/worker-processo.js` (junto da rotina `temporarios`, ~linha 626)
- Modify: `src/lib/saude/regras.js` (`ROTINAS_DO_WORKER`: `{ id: "atividades", rotulo: "Limpeza do registro de atividades" }`)
- Modify: `scripts/teste-saude.js` (se confere a lista de rotinas)
- Modify: `CLAUDE.md` (seção "Registro de atividades (06/12/2026, entrega 1, SEM deploy)" e a linha do `teste:atividades` em "Rodar")

**Interfaces:**
- Consumes: `limparAtividadesAntigas`.
- Produces: `LIMPA_ATIVIDADES_MS = 24 * 60 * 60 * 1000`; `rodarRotina("atividades", LIMPA_ATIVIDADES_MS, () => limparAtividadesAntigas())` só no worker normal (`!FONTES && !SO_NO_PC`), com `log` quando apagou alguma.

- [ ] **Step 1: Acrescentar a rotina e a linha na Saúde.**
- [ ] **Step 2: Rodar `npm run teste:saude` e `npm run teste:atividades`** — esperado: todos `ok`.
- [ ] **Step 3: Escrever a seção do CLAUDE.md** (o que grava, as `acao`, a ferramenta, a tela, o acesso, a retenção, o que fica para as entregas 2 e 3) e rodar o ritual de fim de sessão: `npm run lint`, `teste:extracao`, `teste:coleta`, `teste:cadastros`, `teste:mcp`, `teste:atividades`.
- [ ] **Step 4: Commit** — `git commit -m "feat(atividades): limpeza diaria e documentacao" -- scripts/worker-processo.js src/lib/saude/regras.js scripts/teste-saude.js CLAUDE.md`
