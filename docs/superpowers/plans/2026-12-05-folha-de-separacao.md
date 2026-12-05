# Folha de separação: plano de construção

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> Neste projeto a execução é **inline** (`superpowers:executing-plans`), sem subagentes, por decisão do dono. A revisão final é então uma auto-revisão, e o dono é avisado disso na entrega.

**Goal:** em Vendas, marcar vendas pelo quadradinho e imprimir uma folha A4 com um bloco recortável por venda (número próprio do Rise, código de barras `PV<n>`, endereço, produtos em peças por localização e observações), marcando-as "Em separação" com Desfazer.

**Architecture:** três colunas novas em `PedidoDeVenda` (número da venda dado por sequência do banco, observação do cliente lida da Loja Integrada, observações do Rise). Os dados da folha saem de um módulo puro (`src/lib/pedidos/folha/dados.js`), que a conferência de vendas vai reaproveitar; o desenho é `pdfkit` no servidor, servido por uma rota que só lê. A lista de Vendas ganha um componente de cliente que guarda a marcação e chama duas ações (marcar pela folha e desfazer).

**Tech Stack:** Next.js 16 (ler `node_modules/next/dist/docs/` antes de escrever rota ou ação), JavaScript, Prisma 7, Postgres, `pdfkit`, `bwip-js`, `sharp`.

**Spec:** `docs/superpowers/specs/2026-12-05-folha-de-separacao-design.md` (a conferência, que depende desta parte, está em `docs/superpowers/specs/2026-12-05-conferencia-de-vendas-design.md`).

## Global Constraints

- JavaScript, sem TypeScript; identificadores e comentários sem acento; texto de tela COM acento; comentário explica o porquê.
- Padrão visual (10 regras do `CLAUDE.md`), cabeçalho que ordena (`CabecalhoOrdenavel`), 100 por página (`NavegacaoDoTopo`), toda ação com Desfazer, conferir a tela em 1366 px.
- Dinheiro sem espaço depois do símbolo (não há valor em dinheiro na folha; vale para qualquer texto novo).
- Migration feita à mão no padrão `AAAAMMDD[letra]_nome`; na VPS só com backup antes. **Nada de push nem deploy sem o "sobe" do dono.**
- Commit só dos arquivos desta tarefa, com `git commit -- <caminhos>`; nunca `AGENTS.md`, `FORNECEDORES.md`, `scripts/teste-bling-sync.js`, `li-openapi/`, `conector-19-pinos.png`, `src/lib/diferencaDeTexto.js` nem `docs/` de outras sessões. Mensagem termina com `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.
- A rota do PDF só lê: abrir o mesmo endereço de novo não marca nada. Exige login e `tela.pedidos` em `ver`.
- Quadradinho e botão só para quem tem `acao.pedidos.marcarSeparacao`; o campo Observações só para quem tem `tela.pedidos` em `editar`.
- Valores do desenho: A4 em pé (595,28 × 841,89 pt), margens de 10 mm (28,35 pt), 6 mm (17 pt) acima e abaixo do tracejado, foto de 13 mm (36,85 pt), código de barras de cerca de 55 × 13 mm sem número embaixo, texto `PV` + número da venda em Code 128.
- Tamanhos de partida: canal 10,5 pt negrito; envio 9,5 pt; nome 12 pt negrito; endereço 10,5 pt; CEP 13 pt negrito; títulos da tabela 8 pt; localização, código e quantidade 14 pt negrito; produto 9,5 pt; observações 9,5 pt; número da venda 20 pt negrito; contador 11 pt negrito. Meta: 4 vendas de até 2 produtos por página.
- Ordem dos blocos: Bling, Loja Integrada, Mercado Livre; dentro do canal, pela data e hora da venda, a mais antiga primeiro.
- Observação da folha vem só de `cliente_obs` da Loja Integrada e do campo Observações do Rise. A do Bling nunca entra.
- Teste do módulo: `npm run teste:pedidos` (Postgres local, sem rede; só escreve `ZZ-PED-*`). Antes da Tarefa 1, rodar uma vez e anotar o que já falha (em 01/12/2026 havia 2 falhas antigas de "lista do mês" perto da virada do mês): elas não são desta entrega e entram no relato pelo nome.

## Decisões deste plano (o desenho deixou para quem constrói)

1. **O botão "Em separação" com número NÃO existe hoje.** O desenho dizia "que já existe"; em `FiltrosDePedidos.jsx` só há "Enviar hoje" e os botões de situação, e a venda em separação cai em "A enviar". Este plano **cria** o botão ao lado do "Enviar hoje" (`?despacho=separacao`), no mesmo molde, com o número vermelho quando alguma está com o prazo vencido. O desenho foi corrigido nessa frase.
2. **Nomes:** `numeroDaVenda`, `observacaoDoCliente` (Loja Integrada), `observacoes` (Rise).
3. **O PDF abre por link, não por `window.open`:** o botão é um `<a target="_blank">` para a rota e o mesmo clique dispara a ação que marca. O navegador não bloqueia link clicado, e a rota não depende da marcação.
4. **Venda que saiu ou foi cancelada entre marcar e imprimir** fica fora do PDF e fora da marcação (só entram `PAGO`, `AGUARDANDO_PECAS` e `EM_SEPARACAO`); o contador "N de T" conta só as que saíram no papel.
5. **Tela da venda:** o título vira "Venda N" e o número do canal desce para a linha de baixo ("Pedido 2000…"); Observações mora na aba "Dados do cliente", com Salvar e Desfazer.
6. **Busca:** "311" e "PV311" acham a venda 311 (além do que já achavam); número com mais de 9 dígitos não é tentado como número da venda (não cabe no inteiro).
7. **No "Enviar hoje" a linha lista todos os produtos** nas colunas Qtd. e Descrição (um por linha); a foto continua a do primeiro.
8. **MCP:** só o `numeroDaVenda` entra nas duas ferramentas (a observação do cliente é texto livre de terceiro e fica fora).

## Review Focus

1. Dois cliques no Imprimir, ou duas pessoas imprimindo a mesma venda: a segunda impressão não marca nada de novo, e o Desfazer dela não desmarca o que a primeira marcou. (teste na Tarefa 4)
2. Texto que não cabe ou que a fonte do PDF não tem: nome de produto de 120 caracteres, observação de 500, endereço sem número ou sem CEP, emoji na observação do cliente. O bloco cresce ou corta com reticências; o PDF nunca falha. (testes nas Tarefas 2 e 3)
3. Venda com muitas linhas (kit de composição com 60 peças): passa de uma página, continua na seguinte com o cabeçalho e "(continuação)"; nenhum outro bloco é cortado. (teste na Tarefa 3)
4. Endereço do PDF com id que não existe, id repetido, mais de 200 ids ou nenhum id válido: sai o que existe, uma vez; sem nenhum, 404 com frase. (teste na Tarefa 3)
5. Carrinho do ML juntado depois de numerado: a venda que fica guarda o número dela, e o número da linha absorvida não passa para outra venda. (teste na Tarefa 1)

---

### Task 1: número da venda e observações no banco

**Files:**
- Create: `prisma/migrations/20261207_numero_da_venda/migration.sql`
- Modify: `prisma/schema.prisma` (model `PedidoDeVenda`)
- Modify: `src/lib/pedidos/normalizado.js` (`vazio()`), `src/lib/pedidos/li.js` (`normalizarPedidoLI`), `src/lib/pedidos/banco.js` (`cabecalhoDe`)
- Test: `scripts/teste-pedidos.js` (bloco novo acima do "Marcador")

**Interfaces:**
- Produces: colunas `PedidoDeVenda.numeroDaVenda Int @unique @default(autoincrement())`, `observacaoDoCliente String?`, `observacoes String?`; `vazio().observacaoDoCliente` (null); `lerPedidoDeVenda(id)` devolve os três campos (já vêm pelo `...p`).

- [ ] **Step 1: escrever os testes que falham** (bloco "Folha: número da venda e observações")

```js
const a = await aplicarPedidoLido(pedidoZZ("ZZ-PED-F1"), {});
const b = await aplicarPedidoLido(pedidoZZ("ZZ-PED-F2"), {});
const [na, nb] = await numerosDe([a.id, b.id]);
conferir("venda nova recebe o próximo número", nb, na + 1);
await aplicarPedidoLido(pedidoZZ("ZZ-PED-F1"), {});
conferir("reler a venda não muda o número", (await numerosDe([a.id]))[0], na);
const [c, d] = await Promise.all([aplicarPedidoLido(pedidoZZ("ZZ-PED-F3"), {}), aplicarPedidoLido(pedidoZZ("ZZ-PED-F4"), {})]);
const [nc, nd] = await numerosDe([c.id, d.id]);
conferir("duas ao mesmo tempo: números diferentes", nc !== nd && nc > nb && nd > nb, true);

const li = fx("li-pedido");
li.cliente_obs = "  Entregar na portaria.  ";
conferir("LI: cliente_obs lido e aparado", normalizarPedidoLI({ pedido: li }).observacaoDoCliente, "Entregar na portaria.");
conferir("LI: sem observação é nulo", normalizarPedidoLI({ pedido: fx("li-pedido") }).observacaoDoCliente, null);
// ML e Bling com as fixtures de sempre; no do Bling, `observacoes` e `observacoesInternas` preenchidas
conferir("ML e Bling nunca trazem observação do cliente", [doML.observacaoDoCliente, doBling.observacaoDoCliente], [null, null]);
// gravar a LI com observação, pôr `observacoes` (Rise) = "Frágil" direto no banco, reler a LI já sem observação
conferir("releitura atualiza a do cliente e nunca apaga a do Rise", [relida.observacaoDoCliente, relida.observacoes], [null, "Frágil"]);
// Review Focus 5: carrinho com duas linhas antigas já numeradas (o mesmo arranjo do bloco do carrinho)
conferir("carrinho juntado guarda o número da venda que fica", [juntada.numeroDaVenda, await prisma.pedidoDeVenda.count({ where: { numeroDaVenda: numeroDaAbsorvida } })], [numeroDaMaisAntiga, 0]);
```

`pedidoZZ(idExterno)` e `numerosDe(ids)` são auxiliares do próprio teste (um normalizado mínimo do ML pago com um item; os números na ordem dos ids).

- [ ] **Step 2: rodar e ver falhar.** Run: `npm run teste:pedidos`. Expected: FALHA nas asserções novas (coluna `numeroDaVenda` não existe).

- [ ] **Step 3: migration.** O SQL abaixo é o conteúdo exato (a ordem da carga e a sequência não saem da assinatura):

```sql
ALTER TABLE "PedidoDeVenda" ADD COLUMN "numeroDaVenda" INTEGER, ADD COLUMN "observacaoDoCliente" TEXT, ADD COLUMN "observacoes" TEXT;

-- As vendas que ja existem: de 1 em diante pela data da venda (empate: criadoEm, depois id).
UPDATE "PedidoDeVenda" p SET "numeroDaVenda" = o.n
FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY "dataDaVenda", "criadoEm", id) AS n FROM "PedidoDeVenda") o
WHERE o.id = p.id;

CREATE SEQUENCE "PedidoDeVenda_numeroDaVenda_seq" AS INTEGER OWNED BY "PedidoDeVenda"."numeroDaVenda";
SELECT setval('"PedidoDeVenda_numeroDaVenda_seq"', COALESCE((SELECT MAX("numeroDaVenda") FROM "PedidoDeVenda"), 0) + 1, false);
ALTER TABLE "PedidoDeVenda" ALTER COLUMN "numeroDaVenda" SET DEFAULT nextval('"PedidoDeVenda_numeroDaVenda_seq"'), ALTER COLUMN "numeroDaVenda" SET NOT NULL;
CREATE UNIQUE INDEX "PedidoDeVenda_numeroDaVenda_key" ON "PedidoDeVenda"("numeroDaVenda");
```

No `schema.prisma`, os três campos com comentário `///` dizendo de onde vem cada um e que a leitura da origem nunca toca em `observacoes`. Aplicar como o projeto aplica (`npx prisma migrate deploy` e `npx prisma generate`).

- [ ] **Step 4: conferir a carga, uma vez.** Run (psql local, URL do `.env` sem imprimir): `SELECT COUNT(*) FROM (SELECT "numeroDaVenda", ROW_NUMBER() OVER (ORDER BY "dataDaVenda", "criadoEm", id) AS n FROM "PedidoDeVenda") t WHERE "numeroDaVenda" <> n;` Expected: `0`. E `npx prisma migrate diff` (banco × schema) sem diferença nessas colunas.

- [ ] **Step 5: leitura.** `vazio()` ganha `observacaoDoCliente: null`; `normalizarPedidoLI` preenche com `texto(pedido.cliente_obs)`; `cabecalhoDe(n)` grava `observacaoDoCliente: n.observacaoDoCliente ?? null` e **não** cita `observacoes`.

- [ ] **Step 6: rodar e ver passar.** Run: `npm run teste:pedidos`. Expected: as asserções novas "ok"; nenhuma falha além das anotadas antes de começar.

- [ ] **Step 7: commit** (`prisma/schema.prisma`, a migration, os três arquivos de `src/lib/pedidos/` e o teste).

---

### Task 2: os dados da folha (módulo puro)

**Files:**
- Create: `src/lib/pedidos/folha/dados.js`
- Test: `scripts/teste-pedidos.js`

**Interfaces:**
- Consumes: os campos da Tarefa 1; o dia e a hora em São Paulo de `src/lib/pedidos/despacho.js` e `horaDaVenda.js` (exportar o que faltar, sem duplicar).
- Produces (tudo sem banco e sem rede; a conferência de vendas vai importar `linhasDaVenda` e `codigoDaVenda`):
  - `codigoDaVenda(numero) -> string` ("PV311")
  - `linhasDaVenda(itens, produtosPorId, { faltas = [] } = {}) -> Linha[]`, com `Linha = { produtoId: string|null, codigo: string, titulo: string, localizacao: string, quantidade: number, falta: number, servico: boolean }`. `produtosPorId` é um `Map` de `{ id, sku, tituloBase, localizacao, tipo, pecasProprias, servico, componentes: [{ componenteId, quantidade }] }`; `faltas` é o `PedidoDeVenda.pecas.pecas`.
  - `envioDaFolha(pedido, envioDoRise = null) -> string`
  - `prazoDaFolha(despacharAte, agora) -> { texto: string, atrasado: boolean }`
  - `observacoesDaFolha({ observacaoDoCliente, observacoes }) -> string[]`
  - `montarFolha(pedidos, produtosPorId, { agora, enviosDoRise = new Map() }) -> { impressaEm: Date, total: number, blocos: Bloco[] }`, com `Bloco = { id, numeroDaVenda, codigoDeBarras, canal, dataDaVenda, contador, envio, prazo, destinatario, endereco, cep, linhas, observacoes, outrasVendasDoCliente: number[] }`.

- [ ] **Step 1: escrever os testes que falham** (bloco "Folha: dados"), com produtos em memória; `linhas(itens, opcoes)` chama `linhasDaVenda` com o mapa do teste e `resumo` devolve "codigo xN":

```js
conferir("código de barras", codigoDaVenda(311), "PV311");
conferir("produto simples", linhas(simples), [{ produtoId: "p1", codigo: "900112", titulo: "LED difuso 5 mm vermelho", localizacao: "A9", quantidade: 10, falta: 0, servico: false }]);
conferir("kit do anúncio sai pelo produto base, em peças", linhas(kitDoAnuncio).map(resumo), ["900112 x10"]);
conferir("kit de composição: uma linha por peça, peça × vendido", linhas(composicao2x).map(resumo), ["100101 x6", "100102 x2"]);
conferir("peças próprias: sai o produto pronto", linhas(pecasProprias).map(resumo), ["300500 x1"]);
conferir("a mesma peça de dois itens vira uma linha somada", linhas(doisItensDaMesmaPeca).map(resumo), ["900112 x15"]);
conferir("serviço: 'Serviço' no lugar da localização", [linhas(servico)[0].localizacao, linhas(servico)[0].servico], ["Serviço", true]);
conferir("fora do Rise: título e código da origem, sem localização", linhas(foraDoRise), [{ produtoId: null, codigo: "MLB-XYZ", titulo: "Título do anúncio", localizacao: "", quantidade: 2, falta: 0, servico: false }]);
conferir("ordem das linhas: A9, A10, B1, sem localização, serviço", linhas(misturado).map((l) => l.localizacao), ["A9", "A10", "B1", "", "Serviço"]);
conferir("falta de peça na linha", linhas(simples, { faltas: [{ produtoId: "p1", falta: 4 }] })[0].falta, 4);

conferir("ML agência", envioDaFolha({ origem: "MERCADO_LIVRE", envio: { tipo: "xd_drop_off" } }), "Levar à agência");
conferir("ML tipo desconhecido cai no serviço", envioDaFolha({ origem: "MERCADO_LIVRE", envio: { tipo: "novo_tipo", servico: "Expresso" } }), "Expresso");
conferir("LI: a forma de envio", envioDaFolha({ origem: "LOJA_INTEGRADA", envio: { servico: "Correios PAC" } }), "Correios PAC");
conferir("Bling: etiqueta do Rise vence a transportadora", envioDaFolha({ origem: "BLING", envio: { transportadora: "Jadlog" } }, { servico: "SEDEX" }), "SEDEX");
conferir("Bling sem nada", envioDaFolha({ origem: "BLING", envio: {} }), "Envio não informado");

const agora = new Date("2026-12-05T18:00:00-03:00");
conferir("prazo hoje com hora", prazoDaFolha(new Date("2026-12-05T19:30:00-03:00"), agora), { texto: "até hoje 19:30", atrasado: false });
conferir("prazo hoje sem hora", prazoDaFolha(new Date("2026-12-05T23:59:00-03:00"), agora), { texto: "enviar hoje", atrasado: false });
conferir("prazo outro dia", prazoDaFolha(new Date("2026-12-08T23:59:00-03:00"), agora), { texto: "enviar até 08/12", atrasado: false });
conferir("atrasado", prazoDaFolha(new Date("2026-12-05T16:30:00-03:00"), agora), { texto: "Atrasado", atrasado: true });
conferir("sem prazo", prazoDaFolha(null, agora), { texto: "", atrasado: false });

conferir("observação: nenhuma", observacoesDaFolha({}), []);
conferir("observação: só a do Rise", observacoesDaFolha({ observacoes: "Frágil" }), ["Frágil"]);
conferir("observação: só a do cliente", observacoesDaFolha({ observacaoDoCliente: "Entregar na portaria." }), ["Cliente: Entregar na portaria."]);
conferir("observação: as duas, a do cliente primeiro", observacoesDaFolha({ observacaoDoCliente: "Entregar na portaria.", observacoes: "Frágil" }), ["Cliente: Entregar na portaria.", "Frágil"]);

const folha = montarFolha([mlDas10h, blingDas15h, liDas9h, blingDas8h], produtos, { agora });
conferir("ordem dos blocos: Bling, LI, ML, e a mais antiga primeiro", folha.blocos.map((b) => b.id), ["blingDas8h", "blingDas15h", "liDas9h", "mlDas10h"]);
conferir("contador", folha.blocos.map((b) => b.contador), ["1 de 4", "2 de 4", "3 de 4", "4 de 4"]);
conferir("bloco: barras, data sem hora, destinatário e CEP", [ml.codigoDeBarras, ml.dataDaVenda, ml.destinatario, ml.cep], ["PV311", "05/12/2026", "Thiago Souza", "80010-000"]);
conferir("endereço numa linha", ml.endereco, "Rua das Flores, 120, ap 32 · Centro · Curitiba/PR");
conferir("mesmo cliente com duas vendas na folha", [bling8.outrasVendasDoCliente, bling15.outrasVendasDoCliente, ml.outrasVendasDoCliente], [[bling15.numeroDaVenda], [bling8.numeroDaVenda], []]);
// Review Focus 2
conferir("endereço sem número e sem CEP não quebra", [semNumero.endereco, semNumero.cep], ["Rua das Flores · Centro · Curitiba/PR", ""]);
```

O mapa do Mercado Livre é fechado: `xd_drop_off` "Levar à agência", `drop_off` "Levar aos Correios", `cross_docking` "Coleta do Mercado Livre", `self_service` "Entrega Flex", `fulfillment` "Full"; fora dele, `envio.servico ?? envio.transportadora ?? "Envio não informado"`. "Mesmo cliente" = mesmo `clienteId`; sem ele, mesmo documento; sem os dois, não compara. O destinatário é `enderecoDeEntrega.nome ?? nomeDoComprador`.

- [ ] **Step 2: rodar e ver falhar.** Run: `npm run teste:pedidos`. Expected: FALHA por `folha/dados.js` não existir.
- [ ] **Step 3: escrever `src/lib/pedidos/folha/dados.js`** com as assinaturas acima. A ordem por localização usa `localeCompare(…, "pt-BR", { numeric: true })`.
- [ ] **Step 4: rodar e ver passar.** Run: `npm run teste:pedidos`. Expected: bloco "Folha: dados" todo "ok".
- [ ] **Step 5: commit.**

---

### Task 3: o PDF e a rota

**Files:**
- Create: `src/lib/pedidos/folha/pdf.js`, `src/lib/pedidos/folha/banco.js`, `src/app/api/pedidos/folha/route.js`
- Modify: `src/lib/compras/dadosDoPdf.js` (exportar `fotoParaPdf`)
- Test: `scripts/teste-pedidos.js`

**Interfaces:**
- Consumes: `montarFolha` e `Bloco` (Tarefa 2); `fotoParaPdf(endereco) -> Promise<Buffer|null>`; `paraFonteDoPdf(texto)` de `src/lib/compras/pdf.js`; `bwip-js` como em `src/lib/etiquetas/desenho.js`.
- Produces:
  - `planoDaFolha(folha) -> Pagina[]`, com `Pagina = Array<{ numeroDaVenda, y, altura, continuacao: boolean, deLinha, ateLinha }>` (mede com um `PDFDocument` descartável; é o que o teste confere e o que o desenho segue).
  - `ALTURA_UTIL` (número, em pontos: o fim da área de desenho da página).
  - `pdfDaFolha(folha, { fotos = new Map() } = {}) -> Promise<Buffer>` (`fotos`: `produtoId -> Buffer|null`).
  - `lerVendasDaFolha(ids) -> Promise<{ pedidos, produtosPorId, enviosDoRise, fotos }>`: só vendas em `PAGO`, `AGUARDANDO_PECAS` ou `EM_SEPARACAO`; ids repetidos uma vez; no máximo 200.
  - `GET /api/pedidos/folha?ids=a,b`.

- [ ] **Step 1: escrever os testes que falham** (bloco "Folha: PDF"):

```js
const com = (n, linhasPorVenda = 2) => montarFolha(vendasZZ(n, linhasPorVenda), produtos, { agora });
const cabem = (paginas) => paginas.every((p) => p.every((b) => b.y + b.altura <= ALTURA_UTIL));
conferir("4 vendas de 2 produtos: uma página", planoDaFolha(com(4)).map((p) => p.length), [4]);
conferir("5 vendas: duas páginas, bloco inteiro na segunda", planoDaFolha(com(5)).map((p) => p.length), [4, 1]);
conferir("9 vendas: três páginas", planoDaFolha(com(9)).map((p) => p.length), [4, 4, 1]);
conferir("nenhum bloco passa do fim da página", [4, 5, 9].map((n) => cabem(planoDaFolha(com(n)))), [true, true, true]);
// Review Focus 3
const longa = planoDaFolha(com(1, 60));
conferir("venda de 60 linhas continua na página seguinte", [longa.length > 1, longa[1][0].continuacao, longa[0][0].ateLinha + 1 === longa[1][0].deLinha], [true, true, true]);
// Review Focus 2
const dificil = montarFolha([vendaComNomeDe120ObservacaoDe500EEmoji], produtos, { agora });
conferir("texto longo e emoji não derrubam o PDF", (await pdfDaFolha(dificil)).subarray(0, 5).toString("latin1"), "%PDF-");
conferir("observação longa faz o bloco crescer", planoDaFolha(dificil)[0][0].altura > planoDaFolha(com(1))[0][0].altura, true);
const bytes = await pdfDaFolha(com(5));
conferir("PDF válido com 2 páginas", [bytes.subarray(0, 5).toString("latin1"), (bytes.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length], ["%PDF-", 2]);
conferir("foto que falha sai em branco", (await pdfDaFolha(com(1), { fotos: new Map([["p1", null]]) })).length > 0, true);
// Review Focus 4, no banco (vendas ZZ-PED gravadas: uma PAGO, uma EM_SEPARACAO, uma ENVIADO)
const lidas = await lerVendasDaFolha([paga.id, paga.id, separando.id, enviada.id, "nao-existe"]);
conferir("só as que ainda não saíram, uma vez cada", lidas.pedidos.map((p) => p.id).sort(), [paga.id, separando.id].sort());
conferir("nenhum id válido: lista vazia", (await lerVendasDaFolha(["nao-existe"])).pedidos.length, 0);
// a rota só lê: ler e desenhar a folha de uma venda paga não a marca
await pdfDaFolha(montarFolha(lidas.pedidos, lidas.produtosPorId, { agora, enviosDoRise: lidas.enviosDoRise }), { fotos: lidas.fotos });
conferir("ler e desenhar não muda o status", await statusDe([paga.id, separando.id]), ["PAGO", "EM_SEPARACAO"]);
```

- [ ] **Step 2: rodar e ver falhar.** Run: `npm run teste:pedidos`. Expected: FALHA por `folha/pdf.js` não existir.
- [ ] **Step 3: `folha/banco.js`.** Lê os pedidos com os itens, os produtos dos itens **e os componentes dos kits de composição** (sku, título, localização, primeira foto), o `Envio` de ida vivo do Rise de cada pedido do Bling e as fotos pelo `fotoParaPdf` (em paralelo, como `dadosDoPdf.js`; ler lá e em `fotoDe`, de `pedidos/banco.js`, como o endereço da foto do produto é montado). Serviço e item fora do Rise ficam sem foto.
- [ ] **Step 4: `folha/pdf.js`.** Um bloco por venda, no desenho da seção "A folha" do desenho. Decisões que a assinatura não fecha:
  - Linha do topo de cada página: "Folha de separação · 4hobby" à esquerda; "impressa em dd/mm/aaaa · N pedidos · página X de Y" à direita.
  - O plano é calculado antes de desenhar; o desenho só percorre o plano (as duas coisas não podem medir diferente).
  - Bloco que não cabe no resto da página vai inteiro para a seguinte; só o bloco maior que uma página é partido entre linhas da tabela, e a continuação repete o cabeçalho com "(continuação)" depois do canal.
  - Tracejado entre blocos com a tesoura no meio: fonte `ZapfDingbats`, caractere de código 0x22; se não sair nítido, desenhar em vetor. Depois do último bloco da página não há tracejado.
  - "Atrasado" em negrito no lugar do prazo; "faltam N" pequeno ao lado da quantidade; "Este cliente tem também a venda N" (ou "as vendas N e M") em 8 pt embaixo do nome.
  - Nome do produto em até 2 linhas, com reticências; observações na caixa, texto inteiro (o bloco cresce).
  - Todo texto passa por `paraFonteDoPdf`.
- [ ] **Step 5: a rota.** No molde de `src/app/api/compras/[id]/pdf/route.js`: sessão, `tela.pedidos` em `ver` (senão `recusarRota()`), `ids` da URL (vírgula, aparados, 200 no máximo), `lerVendasDaFolha`, sem nenhuma venda `404` com "Nenhuma venda para imprimir.", `montarFolha`, `pdfDaFolha`; cabeçalhos `inline` e `private, no-store`; nome `folha-de-separacao-AAAAMMDD-HHMM.pdf`; `export const dynamic = "force-dynamic"`. **Não grava nada.**
- [ ] **Step 6: rodar e ver passar.** Run: `npm run teste:pedidos`. Expected: bloco "Folha: PDF" todo "ok".
- [ ] **Step 7: olhar o papel.** Gravar um PDF de 5 vendas ZZ em `dados/diag/folha-teste.pdf` por um script de uma linha e abrir a primeira página como imagem; ajustar os tamanhos até caberem 4 vendas de 2 produtos, com a foto em 13 mm e as barras em cerca de 55 × 13 mm. Mandar o PDF ao dono no chat.
- [ ] **Step 8: commit.**

---

### Task 4: marcar pela folha, Desfazer e a lista no banco

**Files:**
- Modify: `src/lib/pedidos/banco.js` (`ORDENACOES`, `filtroDaLista`, `listarPedidosDeVenda`, `marcarEmSeparacao`; funções novas), `src/lib/pedidos/projecao.js` (`projetarLinhaDaLista`), `src/app/pedidos/acoes.js`
- Test: `scripts/teste-pedidos.js`

**Interfaces:**
- Produces:
  - `marcarParaAFolha(ids) -> Promise<{ ok: true, marcadas: string[] }>`: marca só as que estão em `PAGO` ou `AGUARDANDO_PECAS`, gravando exatamente o que `marcarEmSeparacao(id, true)` grava (tirar esses dados para um auxiliar comum, uma regra só), com `updateMany` condicionado ao status para dois cliques não marcarem a mesma duas vezes.
  - `desmarcarDaFolha(ids) -> Promise<{ ok: true, desmarcadas: string[] }>`: para cada id ainda em `EM_SEPARACAO`, a regra de `marcarEmSeparacao(id, false)`.
  - `contarEmSeparacao(agora = new Date()) -> Promise<{ total: number, atrasadas: number }>`.
  - `listarPedidosDeVenda`: cada linha ganha `numeroDaVenda`; aceita `ordenar: "venda"` e `despacho: "separacao"`; com `despacho: "hoje"` cada linha ganha `itens` (todos, no formato do `item` de hoje).
  - Ações: `imprimirFolhaAcao(ids) -> { ok, marcadas }` e `desfazerFolhaAcao(ids) -> { ok, desmarcadas }`, as duas atrás de `acao.pedidos.marcarSeparacao`, com `protegendo`, ids validados (`ehId`, 200 no máximo) e `revalidatePath("/pedidos")`.

- [ ] **Step 1: escrever os testes que falham** (bloco "Folha: marcar, desfazer e lista"), com vendas ZZ-PED: `paga`, `semPeca` (AGUARDANDO_PECAS com `pecas.falta`), `separando` (EM_SEPARACAO), `enviada`; `statusDe(ids)` devolve os status na ordem dos ids:

```js
const m = await marcarParaAFolha([paga.id, semPeca.id, separando.id, enviada.id, "nao-existe"]);
conferir("marca só as pagas e as que aguardam peças", m.marcadas.sort(), [paga.id, semPeca.id].sort());
conferir("as marcadas ficam em separação; a enviada não muda", await statusDe([paga.id, semPeca.id, enviada.id]), ["EM_SEPARACAO", "EM_SEPARACAO", "ENVIADO"]);
await desmarcarDaFolha(m.marcadas);
conferir("Desfazer devolve cada uma ao status de antes", await statusDe([paga.id, semPeca.id, separando.id]), ["PAGO", "AGUARDANDO_PECAS", "EM_SEPARACAO"]);
// Review Focus 1
const [x, y] = await Promise.all([marcarParaAFolha([paga.id]), marcarParaAFolha([paga.id])]);
conferir("dois cliques ao mesmo tempo: a venda é de um só", [...x.marcadas, ...y.marcadas], [paga.id]);
await desmarcarDaFolha((x.marcadas.length ? y : x).marcadas);
conferir("o Desfazer de quem não marcou não desmarca", await statusDe([paga.id]), ["EM_SEPARACAO"]);

// as vendas ZZ com despacharAte = hoje 19:30; agora = hoje 18:00; depoisDoPrazo = hoje 20:00
// hojeAntesDeMarcar, separandoAntes e atrasadasAntes: lidos com `agora`, depois de criar as vendas ZZ e antes de marcar qualquer uma
conferir("Enviar hoje conta só o que falta imprimir", await contarEnviosDeHoje(agora), hojeAntesDeMarcar - 1);
conferir("Enviar hoje lista sem as vendas em separação", (await listarPedidosDeVenda({ despacho: "hoje", agora })).linhas.some((l) => l.status === "EM_SEPARACAO"), false);
conferir("Enviar hoje traz todos os itens da venda", linhaDeDoisItens.itens.map((i) => i.sku), ["ZZ-PED-A", "ZZ-PED-B"]);
conferir("fora do Enviar hoje a linha não leva a lista de itens", "itens" in linhaDaListaComum, false);
conferir("Em separação: total e atrasadas", await contarEmSeparacao(agora), { total: separandoAntes + 1, atrasadas: atrasadasAntes });
conferir("Em separação com prazo vencido conta como atrasada", (await contarEmSeparacao(depoisDoPrazo)).atrasadas, atrasadasAntes + 2);
conferir("filtro Em separação lista só elas", (await listarPedidosDeVenda({ despacho: "separacao", agora })).linhas.every((l) => l.status === "EM_SEPARACAO"), true);

conferir("a linha traz o número da venda", typeof linha.numeroDaVenda, "number");
conferir("ordena pela venda", (await listarPedidosDeVenda({ busca: "ZZ-PED-F", ordenar: "venda", direcao: "desc" })).linhas.map((l) => l.numeroDaVenda), numerosEmOrdemDecrescente);
conferir("busca pelo número da venda", (await listarPedidosDeVenda({ busca: String(n) })).linhas.some((l) => l.id === paga.id), true);
conferir("busca por PV + número", (await listarPedidosDeVenda({ busca: `pv${n}` })).linhas.map((l) => l.id), [paga.id]);
conferir("número do canal com 16 dígitos não dá erro", Array.isArray((await listarPedidosDeVenda({ busca: "2000016453719723" })).linhas), true);
conferir("sem dado.localizacao, nenhum item da linha leva a localização", projetarLinhaDaLista(linhaDeDoisItens, semLocalizacao).itens.map((i) => i.localizacao), [null, null]);
```

- [ ] **Step 2: rodar e ver falhar.** Run: `npm run teste:pedidos`. Expected: FALHA (funções não existem; "Enviar hoje" ainda inclui `EM_SEPARACAO`).
- [ ] **Step 3: `banco.js`.** `despacho === "hoje"` passa a `status in ["PAGO", "AGUARDANDO_PECAS"]`; `despacho === "separacao"` é `status: "EM_SEPARACAO"`, `statusDoEnvio in ["A_POSTAR", "SEM_ENVIO"]` e fora do pedido só de serviço, ignorando o período como o "hoje" ignora. Na busca: tirar `pv` do começo; se sobrarem só dígitos, de 1 a 9, acrescentar `{ numeroDaVenda: Number(...) }` ao `OR`. `ORDENACOES.venda = (d) => ({ numeroDaVenda: d })`.
- [ ] **Step 4: `projecao.js` e `acoes.js`** conforme as interfaces.
- [ ] **Step 5: rodar e ver passar.** Run: `npm run teste:pedidos`. Expected: bloco todo "ok"; as asserções antigas do "Enviar hoje" que contavam a venda em separação são corrigidas para a regra nova (decisão do dono de 05/12/2026), não apagadas.
- [ ] **Step 6: commit.**

---

### Task 5: a tela de Vendas

**Files:**
- Create: `src/components/pedidos/VendasComSelecao.jsx`
- Modify: `src/app/pedidos/page.jsx`, `src/components/pedidos/FiltrosDePedidos.jsx`, `src/components/pedidos/TabelaPedidosDeVenda.jsx`
- Test: conferência na tela (não há teste de componente no projeto) e `npm run lint`

**Interfaces:**
- Consumes: `imprimirFolhaAcao`, `desfazerFolhaAcao`, `contarEmSeparacao`, a linha com `numeroDaVenda` e `itens` (Tarefa 4); `GET /api/pedidos/folha` (Tarefa 3).
- Produces: `VendasComSelecao({ filtros, tabela, navegacao, podeImprimir })` (cliente); `FiltrosDePedidos` ganha `emSeparacao: { ativo, total, atrasadas }` e `acaoPrincipal` (nó); `TabelaPedidosDeVenda` ganha `selecao: { marcadas: Set<string>, aoAlternar(id), aoAlternarTodas() } | null`.

Nesta tela o operador precisa ver primeiro o que falta imprimir hoje, e a ação principal (com algo marcado) é imprimir a folha.

- [ ] **Step 1: `page.jsx`.** `despacho` aceita `"hoje"` e `"separacao"`; `"venda"` entra nas ordenações; lê `contarEmSeparacao(agora)`; troca os dois componentes soltos por `<VendasComSelecao key={endereço dos filtros} …>` (a `key` zera a marcação ao trocar filtro ou página; a marcação não precisa sobreviver a recarregar); `podeImprimir = acesso.pode("acao.pedidos.marcarSeparacao", "executar")`.
- [ ] **Step 2: `VendasComSelecao.jsx`.** Guarda `marcadas` e o aviso. O botão **"Imprimir folha de separação (N)"** só existe com N > 0, é a ação em destaque da linha dos filtros e é um `<a href="/api/pedidos/folha?ids=…" target="_blank" rel="noopener">`; o `onClick` dispara `imprimirFolhaAcao(ids)` numa transição, limpa a marcação e, se a resposta trouxer `marcadas.length > 0`, mostra o aviso "N vendas em separação" (com 1: "1 venda em separação") com **Desfazer**, que chama `desfazerFolhaAcao(marcadas)` e fecha o aviso. Reimpressão (nada marcado de novo) não mostra aviso. Erro da ação aparece numa linha vermelha.
- [ ] **Step 3: `TabelaPedidosDeVenda.jsx`.** Com `selecao`: primeira coluna de 2,25rem com o quadradinho só nas linhas em `PAGO`, `AGUARDANDO_PECAS` ou `EM_SEPARACAO` (as outras ficam vazias), e o quadradinho do cabeçalho marca ou desmarca todas as marcáveis da página (`aria-label` "Marcar todas"). Coluna **"Venda"** antes de "Pedido" (`cabecalho("venda", "Venda")`, número em negrito, `tabular-nums`). Com `linha.itens` (Enviar hoje), Qtd. e Descrição mostram um produto por linha, sem o "e mais N". Somar as larguras novas ao `min-w` da tabela. Na aba Pedidos do cliente (`ordenavel={false}`) nada muda além da coluna Venda.
- [ ] **Step 4: `FiltrosDePedidos.jsx`.** Botão **"Em separação"** logo depois do "Enviar hoje", no mesmo molde (`?despacho=separacao`, um desliga o outro), com o número âmbar e, com `atrasadas > 0`, vermelho (`bg-red-600 text-white`) e `title` "N com o prazo vencido". O `title` do "Enviar hoje" passa a dizer que são as vendas ainda não impressas. `acaoPrincipal` entra antes da `navegacao`.
- [ ] **Step 5: conferir na tela, em 1366 px.** `npm run teste:pedidos -- --manter`, subir o servidor pelo preview e conferir: marcar, marcar todas, o botão com o número, imprimir (abre a aba com o PDF, a marcação some, aviso com Desfazer), Desfazer (voltam ao "Enviar hoje"), reimprimir uma em separação (sem aviso), o número vermelho, a coluna Venda ordenando, a busca por "PV<n>", e um usuário só de leitura (pelo "Ver como") sem quadradinho nem botão. Passar por `ecc:make-interfaces-feel-better`. Console sem erro. Captura de tela para o dono.
- [ ] **Step 6: `npm run lint` e commit.**

---

### Task 6: a tela da venda (título e Observações)

**Files:**
- Modify: `src/app/pedidos/[id]/page.jsx`, `src/components/pedidos/PedidoDeVenda.jsx`, `src/components/pedidos/AbaGeral.jsx`, `src/app/pedidos/acoes.js`, `src/lib/pedidos/banco.js`
- Test: `scripts/teste-pedidos.js`

**Interfaces:**
- Produces: `salvarObservacoes(id, texto) -> Promise<{ ok: true, anterior: string|null } | { ok: false, erro: string }>` (apara; vazio vira nulo; mais de 500 caracteres é recusado com "Observações com no máximo 500 caracteres."); `salvarObservacoesAcao(id, texto)` atrás de `tela.pedidos` em `editar`.

- [ ] **Step 1: escrever os testes que falham:**

```js
conferir("salva aparado e devolve o anterior", [await salvarObservacoes(v.id, "  Frágil  "), (await lerPedidoDeVenda(v.id)).observacoes], [{ ok: true, anterior: null }, "Frágil"]);
conferir("vazio apaga", [(await salvarObservacoes(v.id, "   ")).anterior, (await lerPedidoDeVenda(v.id)).observacoes], ["Frágil", null]);
conferir("mais de 500 é recusado", await salvarObservacoes(v.id, "x".repeat(501)), { ok: false, erro: "Observações com no máximo 500 caracteres." });
conferir("venda que não existe", (await salvarObservacoes("nao-existe", "a")).ok, false);
```

- [ ] **Step 2: rodar e ver falhar.** Run: `npm run teste:pedidos`. Expected: FALHA por `salvarObservacoes` não existir.
- [ ] **Step 3: implementar `salvarObservacoes` e a ação.**
- [ ] **Step 4: rodar e ver passar.** Run: `npm run teste:pedidos`. Expected: as quatro "ok".
- [ ] **Step 5: a tela.** Título `Venda {numeroDaVenda}` (e no `generateMetadata`); "Pedido {numero}" passa a abrir a linha de baixo. Em "Dados do cliente", a seção **Observações**: a do cliente (Loja Integrada) em leitura, marcada "Cliente:", e a caixa de texto do Rise com Salvar (envio manual, `startTransition`); depois de salvar, "Observações salvas" com **Desfazer** (regrava o `anterior`). Sem `tela.pedidos` em `editar` o texto fica só para leitura, e sem nenhuma observação a seção some (regra 4). Bolha "i": "Sai na folha de separação".
- [ ] **Step 6: conferir em 1366 px** (salvar, Desfazer, recarregar, e a observação saindo na folha) e commit.

---

### Task 7: MCP

**Files:**
- Modify: `src/lib/mcp/pedidosDeVenda.js` (as duas ferramentas, `acharPedido`, as descrições)
- Test: `scripts/teste-mcp.js`

**Interfaces:**
- Produces: `listarPedidosDeVenda(...).pedidos[].numeroDaVenda`; `lerPedidoDeVenda(...).numeroDaVenda`; `acharPedido("PV311")` acha pelo número da venda; `acharPedido("311")` continua achando primeiro pelo número do canal, do Bling ou do carrinho e, **só sem nenhum desses**, pelo número da venda.

- [ ] **Step 1: escrever os testes que falham** (no bloco das vendas do `teste-mcp.js`): o campo `numeroDaVenda` nas duas ferramentas; `lerPedidoDeVenda({ pedido: "PV" + n })` e `{ pedido: "pv " + n }` devolvem a venda; um pedido cujo número do canal é igual ao número da venda de outra continua vencendo; `{ pedido: "PV999999" }` responde "Pedido PV999999 não encontrado.".
- [ ] **Step 2: rodar e ver falhar.** Run: `npm run teste:mcp`. Expected: FALHA nas asserções novas.
- [ ] **Step 3: implementar.**
- [ ] **Step 4: rodar e ver passar.** Run: `npm run teste:mcp`. Expected: tudo certo.
- [ ] **Step 5: commit.**

---

### Task 8: fechamento

**Files:**
- Modify: `CLAUDE.md` (seção "Folha de separação (05/12/2026)", a linha de Pedidos na tabela de Estado e as contagens de `teste:pedidos` e `teste:mcp` em "Rodar")

- [ ] **Step 1:** `npm run lint`, `npm run teste:pedidos`, `npm run teste:mcp`, `npm run teste:acessos` (o guarda estático de `src/app` confere a rota e as ações novas), `npm run teste:extracao`, `npm run teste:coleta`, `npm run teste:cadastros`. Expected: tudo certo, fora as falhas anotadas antes da Tarefa 1, citadas pelo nome.
- [ ] **Step 2:** auto-revisão do diff inteiro contra o desenho e o Review Focus (sem subagente; dizer isso ao dono).
- [ ] **Step 3:** `CLAUDE.md` e commit. Sem push.
- [ ] **Step 4:** entrega ao dono com "O que foi feito" e "Testes que você pode fazer", incluindo a folha impressa de verdade, recortada e conferida com as etiquetas do dia (só ele pode fazer). Deploy só com o "sobe" dele; na VPS a migration roda com o backup antes.
