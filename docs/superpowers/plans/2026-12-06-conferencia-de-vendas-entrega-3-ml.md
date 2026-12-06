# Conferência de vendas, entrega 3 — Mercado Livre: nota pelo emissor do ML e etiqueta do ML

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Na janela "Conferir vendas", a venda do Mercado Livre conferida e embalada passa a ter **Gerar NF** pelo emissor do ML (o Faturador, série 2) e **Imprimir etiqueta** com a etiqueta do próprio ML, que sai com os dados da nota, no lugar dos dois passos cinza "próxima entrega".

**Architecture:** É o mesmo molde da entrega 3a (Bling), já no ar desde 06.12.2026.189: a nota mora em `PedidoDeVenda.nf`, a conferência guarda só o controle, e o Rise lê antes de escrever, trava o clique por linha e grava `incerta` quando o POST perde a resposta. O que muda:
- **Nota:** `src/lib/conferencia/notaML.js` emite com `POST /users/{vendedor}/invoices/orders` (o carrinho vai inteiro, com os pedidos ativos) e lê a nota com `GET /users/{vendedor}/invoices/orders/{pedido}`.
- **Etiqueta:** a nova rota `/pedidos/conferencia/[id]/etiqueta-ml` baixa o PDF com `GET /shipment_labels?shipment_ids=&response_type=pdf`. O ML só libera a etiqueta depois da nota.
- **Passos do ML:** Gerar NF → Imprimir etiqueta. O ML não tem Imprimir NF obrigatório nem Gerar etiqueta; fica um botão opcional "Imprimir NF".

**Tech Stack:** Next.js 16.4.2 (modificado: ler `node_modules/next/dist/docs` antes de mexer em rota), React 19, JavaScript, Prisma 7, Postgres local nos testes, `scripts/lib/mlFalso.js`.

**Spec:** `docs/superpowers/specs/2026-12-05-conferencia-de-vendas-design.md`, seções "Entrega 3", "Por canal" (linha Mercado Livre), "Travas, repetição e desfazer" e "A chave na etiqueta". Aprovada pelo dono em 05/12/2026. O plano irmão `docs/superpowers/plans/2026-12-06-conferencia-de-vendas-entrega-3-bling.md` (entrega 3a) traz o molde e as decisões R1–R20, que continuam valendo.

**Lido na documentação do ML (06/12/2026), nunca chamado:**
- `POST /users/{id}/invoices/orders` com o corpo `{ "orders": [id, …] }` (carrinho: todos os pedidos do mesmo vendedor). A resposta traz a nota (`id`, `status: "authorized"`, `invoice_number`, `invoice_series`, `attributes.invoice_key`, `attributes.danfe_location`, `xml_location`).
- O erro de emissão vem como `{ "message": "CPF do destinatário inválido", "error_code": "14" }`.
- O emissor exige a conta com IE, o certificado A1 e os dados fiscais dos anúncios, e o dono já emite por ele hoje (série 2).
- O envio fica `ready_to_ship` / `invoice_pending` até a nota. Depois dela e do CT-e passa a `ready_to_print`. "Uma vez impressa a etiqueta, não será possível alterar a nota."
- `GET /shipment_labels?shipment_ids=&response_type=pdf|zpl2`: só com `ready_to_ship` + `ready_to_print` ou `printed` (a reimpressão é o mesmo GET). Fora disso responde `400 not_printable_status`. Também recusa Full (`invalid_shipment_ff_public`) e envio fora do me2 (`invalid_shipment_mode`). A etiqueta é 10×15.
- `buffered`: a etiqueta só é liberada na data indicada.

## Global Constraints

- **Travas:**
  - A nota do ML sai só com `NFE_EMISSAO=true` **e** `MERCADO_LIVRE` em `NFE_EMISSAO_CANAIS` (`notaLiberada("MERCADO_LIVRE")` em `src/lib/integracoes/config.js`). Lista vazia = nenhum canal.
  - Toda escrita no ML passa também por `cliente.exigirEscrita(codigo)` (ML_PUBLICACAO + ML_PUBLICACAO_CODIGOS) para cada código da venda, antes do POST. Hoje as duas da nota estão fora do `.env` do PC e da VPS e continuam fora.
- **Permissões:** `acao.pedidos.emitirNF` para gerar a nota e para "Conferi no Mercado Livre: não há nota"; `acao.envios.comprarEtiqueta` para imprimir a etiqueta; `acao.pedidos.conferir` para o resto, como na 3a. Toda server action nova confere o acesso nas primeiras 7 linhas com `negarSem…` (guarda do `teste:acessos`).
- **Nunca duas notas:**
  - Ler antes de escrever, com a trava do clique por linha (`notaEmissaoEm`).
  - POST sem resposta (rede, timeout, 5xx, 429) = `notaIncerta`, e a marca não sai num Verificar que não acha nota (mesma regra da revisão final da 3a, `ca9ee1f2`).
  - Uma recusa 4xx com `error_code` não criou nota: o Gerar continua aberto.
- **Sem Desfazer:** nota emitida não tem Desfazer no Rise (exceção declarada da spec). O popup dá "Abrir o faturador do Mercado Livre" (`LINK_DO_FATURADOR_ML`, `src/lib/pedidos/reclamacoesTextos.js`). Etiqueta do ML não tem o que desfazer.
- **Sem e-mail da nota no ML:** o próprio ML entrega a nota ao comprador (spec). O `emailDaNota.js` continua só Bling e LI.
- **Sempre PDF:** a etiqueta é sempre o PDF do ML (10×15, cabe na térmica e na A4), nunca ZPL, porque o Rise imprime pelo navegador e não tem como mandar ZPL cru à impressora.
- **Testes sem rede:** `npm run teste:conferencia` usa o ML falso e o `buscar` falso no download. Rodar sem `--manter`.
- **Texto e padrão visual:** textos da tela com acento; identificadores e comentários sem acento, explicando o porquê. Padrão visual das 10 regras, conferido em 1366 px.
- **Commits:** só os próprios arquivos (`git add` dos novos, `git commit -m "…" -- caminhos`), terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Nunca o CLAUDE.md antes da Task 4 nem arquivos de outras sessões. Sem push e sem deploy.

## Review Focus

1. **Carrinho com um pedido cancelado ou devolvido:** a nota leva só os pedidos ATIVOS (`carrinho[].situacao === "ATIVO"`). Mandar o cancelado faria o ML recusar ou faturar item que não vai.
2. **Nota emitida no painel do ML antes do clique (ou entre a leitura e a trava):** o Gerar acha a nota pelo GET e não faz POST.
3. **Envio do ML lido há até 5 min:** a nota acabou de sair e o envio gravado ainda diz `invoice_pending`. A tela não pode prometer a etiqueta nem travar para sempre: o passo diz o motivo e tem "Atualizar", que relê o pedido.
4. **Venda sem envio do ML** ("a combinar", envio cancelado, sem `envio.id`) **ou envio fora do me2:** a nota pode sair, mas a etiqueta fica fechada com o motivo, nunca com um erro cru da API.
5. **Download da etiqueta que falha** (400 `not_printable_status`, 401, rede): não marca impressa e mostra a frase. A etiqueta só conta como impressa quando o PDF foi servido.

---

### Task 1: O envio do ML com id e a regra dos passos do ML

**Files:**
- Modify: `src/lib/pedidos/ml.js` (o `p.envio` e o bloco `p.nf = invoice ? {…}`)
- Modify: `src/lib/conferencia/passos.js` (`passosDaVenda`, o texto `MERCADO_LIVRE: "Nota do Mercado Livre: próxima entrega."` e o `etiquetaDeFora` do ML)
- Modify: `src/lib/conferencia/dosPassos.js` (`travasDosPassos` para a origem MERCADO_LIVRE)
- Test: `scripts/teste-conferencia.js`, `scripts/teste-pedidos.js`

**Interfaces:**
- **Produces:**
  - `nfDoML(invoice) -> object|null`, exportada de `src/lib/pedidos/ml.js`: o mesmo objeto que `normalizarPedidoML` grava hoje em `p.nf`, extraído sem mudar nada. A Task 2 usa.
  - `p.envio` ganha três campos:
    - `id` (texto de `shipment.id`, ou null);
    - `modo` (`shipment.mode`, ex. `"me2"`);
    - `liberaEtiquetaEm` (ISO de `shipment.lead_time?.buffering?.date`, ou null). O campo do buffering não foi medido: null cai no texto genérico.
  - `etiquetaDoML({ envio, notaAutorizada, impressaEm }) -> { estado, motivo?, detalhe? }` em `passos.js`, pura. As regras, na ordem:
    1. Sem `envio?.id` ou `modo !== "me2"` → `fechado`, "Esta venda não tem etiqueta do Mercado Livre."
    2. `impressaEm` → `feito`, detalhe "Impressa".
    3. `statusDaOrigem` em `shipped`, `delivered`, `not_delivered` → `feito`, "Já saiu".
    4. Status `cancelled` → `fechado`, "O envio foi cancelado no Mercado Livre."
    5. Sem nota autorizada → `fechado`, "Gere a nota primeiro."
    6. `ready_to_ship` com substatus `ready_to_print` → `aberto`.
    7. `ready_to_ship` com substatus `printed` → `feito`, "Impressa no Mercado Livre" (o botão reimprime).
    8. Substatus `buffered` → `fechado`, "O Mercado Livre libera a etiqueta em DD/MM." (`liberaEtiquetaEm` em São Paulo), ou "O Mercado Livre ainda não liberou a etiqueta." sem a data.
    9. Qualquer outro → `fechado`, "O Mercado Livre ainda não liberou a etiqueta. Clique em Atualizar."
  - `estadoDaNota`, só para a nota do ML (o nome do status de espera do ML não foi medido): `pedido.nf` com status fora de `NOTA_AUTORIZADA`, sem `notaErro` e com `notaEm` → `esperando` ("Aguardando a Sefaz." + Atualizar), na mesma posição do "pendente com notaEm". Com `notaErro`, vale o erro, como na revisão final da 3a. Teste: "ML: nota processing com notaEm = esperando".
  - Passos de uma venda ML: `gerarNF` e `imprimirEtiqueta` (sem `imprimirNF`, sem `gerarEtiqueta`).
    - `gerarNF` usa `estadoDaNota` como no Bling, mas com a trava `notaLiberada("MERCADO_LIVRE")` no lugar do "próxima entrega".
    - `imprimirEtiqueta` = `etiquetaDoML`, **sem `deFora`**: agora o Rise faz esse passo, e a conferida parada conta "Etiqueta sem impressão".
- **Consumes:** `estadoDaNota`, `NOTA_AUTORIZADA`, `etapaParada` (já em `passos.js`), `notaLiberada` (`integracoes/config.js`).

- [ ] **Step 1: Write the failing tests**, em `scripts/teste-conferencia.js`, no bloco puro dos passos:
  - "ML: passos = gerarNF, imprimirEtiqueta" → `passosDaVenda` de uma venda MERCADO_LIVRE conferida e embalada devolve os ids `["gerarNF","imprimirEtiqueta"]`.
  - "ML: Gerar NF aberto com a trava do ML ligada", com travas `{ nfe: true, nfeCanais: ["MERCADO_LIVRE"] }` → `gerarNF.estado === "aberto"`.
  - "ML: Gerar NF fechado com a trava" → motivo `"Emissão de nota do Mercado Livre desligada (NFE_EMISSAO_CANAIS)."`.
  - "ML: nota autorizada no pedido" (`nf.status "authorized"`) → `gerarNF` feito.
  - "etiquetaDoML", um caso por linha da lista acima, com o texto exato. Inclui o `buffered` com `liberaEtiquetaEm "2026-12-08T03:00:00.000Z"` → "O Mercado Livre libera a etiqueta em 08/12."
  - "ML: etapaParada com a etiqueta liberada e não impressa = Etiqueta sem impressão".

  Em `scripts/teste-pedidos.js`:
  - "ML: envio guarda id, modo e liberação": `normalizarPedidoML` com `shipment { id: 4330, mode: "me2", lead_time: { buffering: { date: "2026-12-08T00:00:00.000-03:00" } } }` → `envio.id === "4330"`, `envio.modo === "me2"`, `envio.liberaEtiquetaEm === "2026-12-08T03:00:00.000Z"`.
  - "ML: nfDoML igual ao p.nf": `nfDoML(invoice)` é deepEqual ao `p.nf`.
- [ ] **Step 2:** Run `npm run teste:conferencia` and `npm run teste:pedidos`. Expected: FALHA nos testes novos (ids com "imprimirNF"/"gerarEtiqueta", `etiquetaDoML is not a function`, `envio.id undefined`).
- [ ] **Step 3: Implement.** Em `ml.js`, extrair `nfDoML` e acrescentar `id`, `modo` e `liberaEtiquetaEm` ao `p.envio`. Em `passos.js`:
  - criar `etiquetaDoML`;
  - trocar o ramo ML de `passosDaVenda`;
  - tirar a entrada MERCADO_LIVRE de "próxima entrega" (a da LI fica);
  - fazer `travasDosPassos` dar a trava da nota para MERCADO_LIVRE.
  - O JSON `envio` não precisa de migration; as vendas já gravadas ganham os campos na próxima leitura de 5 min.
- [ ] **Step 4:** Run `npm run teste:conferencia`, `npm run teste:pedidos` and `npm run teste:mcp`. Expected: tudo "Tudo certo." (os testes antigos de "Nota do Mercado Livre: próxima entrega." mudam junto, de propósito).
- [ ] **Step 5: Commit:** `git commit -m "feat(conferencia): passos do Mercado Livre (nota e etiqueta do ML)" -- src/lib/pedidos/ml.js src/lib/conferencia/passos.js src/lib/conferencia/dosPassos.js scripts/teste-conferencia.js scripts/teste-pedidos.js`

### Task 2: Gerar NF pelo emissor do ML

**Files:**
- Create: `src/lib/conferencia/notaML.js`
- Modify: `src/lib/conferencia/notaBling.js` (só exportar, sem mudar comportamento: `lerConferencia`, `gravar`, `emissaoEmCurso`, `TRAVA_DO_CLIQUE_MS`; e extrair `pegarTravaDoClique(id) -> Date|null` / `soltarTravaDoClique(id, trava)` do corpo de `emitirNotaDaConferencia`)
- Modify: `src/app/pedidos/conferencia/acoes.js` (`emitirNotaAcao`, `atualizarNotaAcao` e `confirmarSemNotaNoBlingAcao` escolhem pela origem)
- Modify: `scripts/lib/mlFalso.js` (`POST /users/{id}/invoices/orders`, com falhas programáveis)
- Test: `scripts/teste-conferencia.js`

**Interfaces:**
- **Consumes:** `nfDoML` (Task 1), `clienteML()` (`src/lib/canaisDeVenda/ml/cliente.js`: `get`, `post`, `usuarioId`, `exigirEscrita`), `notaLiberada`, `buscarNotaDaConferencia(conferenciaId, { ml })` (`conferencia/banco.js`: relê o pedido no canal e grava, inclusive o envio), `aplicarPedidoLido` via esse caminho, `LINK_DO_FATURADOR_ML`.
- **Produces**, em `notaML.js`:
  - `pedidosDaNota(pedido) -> string[]`, pura: os `carrinho[].idExterno` com `situacao === "ATIVO"` quando há carrinho, senão `[pedido.idExterno]`. Vazia → a emissão recusa com "Nenhum pedido ativo nesta venda."
  - `emitirNotaDoML(conferenciaId, { login, ml, travas, aoAutorizar }) -> { ok, erro?, aguardando?, conferencia }`. O retorno tem a mesma forma do Bling, para a ação e a tela não mudarem.
  - `atualizarNotaDoML(conferenciaId, { ml }) -> mesmo retorno`. É o Atualizar e o Verificar, só leitura.
  - `confirmarSemNotaNoML(conferenciaId, { login, ml }) -> mesmo retorno`. É o "Conferi no Mercado Livre: não há nota", com as mesmas condições de `confirmarSemNotaNoBling`: relê antes, recusa com `notaEm`, com emissão em curso e com venda que não é do ML.
- **Regra de `emitirNotaDoML`, na ordem:**
  1. **Recusas antes de tudo:**
     - conferência não concluída ou venda fora do ML;
     - trava (`notaLiberada("MERCADO_LIVRE")`);
     - venda cancelada (`pedido.status === "CANCELADO"`): "A venda foi cancelada no Mercado Livre.";
     - nota autorizada no pedido (ok, sem POST);
     - `notaIncerta` (`M.verifiqueAntes`);
     - emissão em curso;
     - `exigirEscrita(codigo)` de cada código dos itens.
  2. `pegarTravaDoClique`. Sem trava → `M.emAndamento`. Releitura da conferência com a trava na mão.
  3. **Ler antes de escrever:** `GET /users/{vendedor}/invoices/orders/{primeiro de pedidosDaNota}`.
     - **200 com `status "authorized"`:** grava `pedido.nf = nfDoML(...)` e `notaEm`, `notaPor` e `notaOrigem` como a 3a grava. Sem POST.
     - **200 com outro status:** é a nota que o ML já criou. Sem POST: grava `pedido.nf` e `notaEm`, e dá `notaErro` = "O Mercado Livre tem a nota desta venda com a situação <status>. Confira no faturador do Mercado Livre." O passo mostra o link.
     - **404:** segue para o POST.
     - **Outro erro na leitura:** `notaErro` com a frase da 3a e sem POST.
  4. `POST /users/{vendedor}/invoices/orders` com `{ orders: pedidosDaNota.map(Number) }`, uma tentativa só (`mlPost` já é assim):
     - **2xx com `status "authorized"`:** grava como no item 3 e chama `aoAutorizar(id)` (o gancho do e-mail: no ML ele não manda nada, porque o `emailDaNota` filtra a origem).
     - **2xx com outro status:** grava `pedido.nf` e `notaEm` e devolve `aguardando: true`. A tela mostra "Aguardando a Sefaz" + Atualizar, pelo `estadoDaNota`.
     - **4xx com `error_code`:** nenhuma nota criada. `notaErro` = "<message> (código <error_code>). Corrija no Mercado Livre e clique em Gerar NF de novo." Gerar aberto.
     - **401/403:** `notaErro` = "O acesso do Rise ao Mercado Livre não permite emitir nota (HTTP <n>)." É a mesma regra de mensagens da 3a.
     - **429, 5xx, rede ou timeout:** `notaIncerta: true` (`M.incerta`).
  5. `soltarTravaDoClique` no `finally`. Depois de autorizada: `buscarNotaDaConferencia(id, { ml })` para o envio gravado trazer o substatus novo. Uma falha aqui só vai ao log.
- **`atualizarNotaDoML`:** GET da nota pelo primeiro pedido:
  - autorizada → grava (e limpa `notaIncerta` e `notaErro`);
  - 404 com `notaEm` nulo → mantém `notaIncerta` e grava `notaErro` com a mesma frase "sem resposta" da 3a (I-5(a)).
- **Escolha pela origem na `acoes.js`:** MERCADO_LIVRE → `notaML`; BLING → `notaBling`; o resto recusa como hoje. As ações continuam com `negarSemAcesso("acao.pedidos.emitirNF", …)` na 1ª linha. `confirmarSemNotaNoBlingAcao` vira `confirmarSemNotaNoCanalAcao`, chamada pela tela com o texto do canal.

- [ ] **Step 1: Write the failing tests**, num bloco "Entrega 3 ML: Gerar NF" de `scripts/teste-conferencia.js`, contra o ML falso, com travas injetadas:
  - "ML nota: recusa com a trava fechada, 0 POST".
  - "ML nota: lê antes, nota já autorizada no ML, 0 POST e pedido.nf gravado".
  - "ML nota: 404 → POST com os pedidos ativos do carrinho" (carrinho de 2 com 1 CANCELADO → `corpo.orders` tem 1 id).
  - "ML nota: authorized na resposta → feito, notaEm gravado, envio relido".
  - "ML nota: 400 error_code 14 → notaErro com a mensagem e Gerar aberto; 2º clique faz novo POST".
  - "ML nota: 503 depois do POST → incerta; Gerar recusado sem POST".
  - "ML nota: Verificar sem nota mantém a incerta; Conferi no ML libera".
  - "ML nota: clique duplo → 1 POST".
  - "ML nota: status processing → esperando e Atualizar grava a autorizada".
  - "ML nota: 403 → frase de permissão".
  - "ML nota: venda cancelada recusa".
  - "acoes: emitirNotaAcao escolhe notaML para MERCADO_LIVRE", estático sobre o fonte, como os testes de acesso da 3a.
- [ ] **Step 2:** Run `npm run teste:conferencia`. Expected: FALHA (`emitirNotaDoML is not a function`; o ML falso recusa a rota POST).
- [ ] **Step 3: Implement** `notaML.js`, as exportações e a extração da trava em `notaBling.js` (sem mudar o comportamento do Bling), a escolha pela origem em `acoes.js` e a rota POST no `mlFalso.js` (grava a nota e a devolve no GET seguinte; falhas por `falhas.push({ metodo: "POST", caminho, status, corpo, lancar })`, como as outras rotas).
- [ ] **Step 4:** Run `npm run teste:conferencia`, `npm run teste:acessos`, `npm run teste:pedidos`, `npm run teste:mcp` and `npm run lint`. Expected: todos "Tudo certo." e lint sem erro. Os testes do Bling da 3a têm de continuar verdes, sem tocar neles.
- [ ] **Step 5: Commit:** `git commit -m "feat(conferencia): Gerar NF pelo emissor do Mercado Livre" -- <os arquivos acima>`

### Task 3: Imprimir a etiqueta do ML

**Files:**
- Create: `src/app/pedidos/conferencia/[id]/etiqueta-ml/route.js`
- Modify: `src/lib/conferencia/banco.js` (`marcarEtiquetaImpressa`: ramo ML)
- Modify: `src/lib/conferencia/paraImprimir.js` (`etiquetaDoMLParaImprimir`)
- Test: `scripts/teste-conferencia.js`

**Interfaces:**
- **Consumes:** `etiquetaDoML` (Task 1), `pedido.envio.id` (Task 1), `baixarDoML(caminho, { obterToken, buscar })` (`src/lib/pedidos/nf.js`).
- **Produces:**
  - `marcarEtiquetaImpressa(conferenciaId, { login })`, numa venda ML com o passo `aberto` ou `feito`: devolve `{ ok: true, url: "/pedidos/conferencia/<id>/etiqueta-ml" }` **sem marcar nada**. Quem marca é a rota, depois de servir o PDF. Passo fechado → recusa com o motivo, como hoje.
  - `etiquetaDoMLParaImprimir(conferenciaId, { login, buscar }) -> { ok: true, bytes } | { ok: false, erro }`:
    - relê a conferência e o pedido e exige o passo `imprimirEtiqueta` em `aberto` ou `feito`;
    - baixa `/shipment_labels?shipment_ids=<envio.id>&response_type=pdf` com `baixarDoML`;
    - confere que os bytes começam com `%PDF` e só então grava `etiquetaImpressaEm` e `etiquetaImpressaPor`;
    - na recusa do ML devolve "O Mercado Livre ainda não liberou a etiqueta. Clique em Atualizar." (400) ou a frase do `baixarDoML`, sem marcar.
  - **A rota:**
    - `GET` com `sessao.pode("acao.envios.comprarEtiqueta","executar")`, senão `recusarRota()`;
    - responde `application/pdf` inline, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, nome `Etiqueta-ML-<numero da venda>.pdf`;
    - no erro, `text/plain` 409 com a frase.
    - Ler `node_modules/next/dist/docs` sobre route handlers antes de escrever. A rota `nota/route.js` da 3a é o molde.

- [ ] **Step 1: Write the failing tests:**
  - "ML etiqueta: marcarEtiquetaImpressa devolve a rota e não marca".
  - "ML etiqueta: PDF servido marca impressa" (`buscar` falso devolvendo `%PDF-1.4…`; confere o caminho pedido com `shipment_ids=4330&response_type=pdf`).
  - "ML etiqueta: 400 not_printable_status não marca e dá a frase".
  - "ML etiqueta: resposta que não é PDF não marca".
  - "ML etiqueta: passo fechado (sem nota) recusa sem chamar o ML".
  - "ML etiqueta: reimpressão com o passo feito baixa de novo".
  - "rota etiqueta-ml: pede comprarEtiqueta e manda nosniff" (estático sobre o fonte).
- [ ] **Step 2:** Run `npm run teste:conferencia`. Expected: FALHA nos testes novos.
- [ ] **Step 3: Implement** `etiquetaDoMLParaImprimir`, o ramo ML de `marcarEtiquetaImpressa` e a rota.
- [ ] **Step 4:** Run `npm run teste:conferencia`, `npm run teste:acessos`, `npm run teste:frete` and `npm run lint`. Expected: tudo verde.
- [ ] **Step 5: Commit:** `git commit -m "feat(conferencia): etiqueta do Mercado Livre pela conferencia" -- <os arquivos acima>`

### Task 4: A tela dos passos do ML e a documentação

**Files:**
- Modify: `src/components/pedidos/PassosDaVenda.jsx`, `src/lib/conferencia/telaDosPassos.js`
- Modify: `CLAUDE.md` (nova seção "Conferência de vendas, entrega 3 — Mercado Livre", a linha Pedidos da tabela Estado e a linha do `teste:conferencia`)
- Test: `scripts/teste-conferencia.js`

**Interfaces:**
- **Consumes:** passos da Task 1, ações da Task 2 (`emitirNotaAcao`, `atualizarNotaAcao`, `confirmarSemNotaNoCanalAcao`), `imprimirEtiquetaAcao` (Task 3), `buscarNotaAcao` (o Atualizar da etiqueta: relê o pedido e o envio), `LINK_DO_FATURADOR_ML`.
- **Produces:**
  - **Gerar NF:** na venda ML, a mesma confirmação do Bling, com o total, os itens e a guarda do Enter do R19. O texto: "Emitir a nota no emissor do Mercado Livre (série do ML)?".
  - **Nota feita:** mostra "Nota N/série" e, ao lado, o botão opcional **Imprimir NF**, que abre `/api/pedidos/<pedidoId>/nf?tipo=pdf` numa aba. O ML não grava a impressão, porque ela não é passo.
  - **Erro:** em vermelho, com o link "Abrir o faturador do Mercado Livre".
  - **Menu ⋮ da nota incerta:** "Conferi no Mercado Livre: não há nota".
  - **Etiqueta fechada pelo envio:** o motivo + o botão **Atualizar** (`buscarNotaAcao`).
  - **Etiqueta aberta:** **Imprimir etiqueta** abre a rota da Task 3 numa aba e relê o retrato.
  - **Ajuda de cada botão novo** no `title` (regra 8). Um "!" do aviso de bloqueador de pop-up, como os outros botões que abrem aba.

- [ ] **Step 1: Write the failing tests**, estáticos sobre o fonte e puros em `telaDosPassos.js`, no estilo da 3a:
  - "tela ML: Imprimir NF opcional aparece só com nota do ML com PDF".
  - "tela ML: Atualizar no passo da etiqueta fechado pelo envio".
  - "tela ML: menu ⋮ diz Mercado Livre na venda do ML".
  - "tela ML: confirmação do Gerar NF com a guarda do Enter".
- [ ] **Step 2:** Run `npm run teste:conferencia`. Expected: FALHA.
- [ ] **Step 3: Implement** a tela. Conferir no navegador numa worktree, com porta própria, as travas fechadas e `teste:conferencia -- --manter` (R20 da 3a). Ver em 1366 px a venda ML em quatro estados: sem nota (Gerar cinza com o motivo da trava), nota feita com a etiqueta `invoice_pending` (motivo + Atualizar), etiqueta liberada e erro do ML. Rodar `npm run teste:conferencia` sem `--manter` no fim, para limpar.
- [ ] **Step 4:** Atualizar o `CLAUDE.md`. Incluir:
  - o que entra (passos do ML, nota pelo emissor do ML, etiqueta do ML pela rota);
  - as travas (acrescentar `MERCADO_LIVRE` em `NFE_EMISSAO_CANAIS` só no dia da 1ª nota);
  - o que foi visto e o que não foi;
  - o bloco "Medir na 1ª nota real do ML":
    1. se o POST devolve `authorized` na hora ou um status de espera;
    2. a mensagem do 401/403 se o acesso do Rise não puder emitir;
    3. quanto tempo o envio leva de `invoice_pending` para `ready_to_print`;
    4. o campo da data do `buffered`;
    5. o PDF da etiqueta saindo 10×15 na térmica com os dados da nota;
    6. um carrinho de 2 pedidos virando 1 nota.
  - Run `npm run teste:conferencia`, `teste:pedidos`, `teste:frete`, `teste:acessos`, `teste:telegram`, `teste:mcp` and `npm run lint`. Expected: tudo verde (o `teste:telegram` depois do `teste:conferencia` sem `--manter`).
- [ ] **Step 5: Commit:** o código (`-- src/components/pedidos/PassosDaVenda.jsx src/lib/conferencia/telaDosPassos.js scripts/teste-conferencia.js`) e depois `git commit -m "docs: conferencia de vendas, entrega 3 do Mercado Livre no CLAUDE.md" -- CLAUDE.md`.

## Fora deste plano

- **A nota e a etiqueta da Loja Integrada** (série 3 pelo Bling, Enviali, gravar a nota no pedido da LI): plano próprio, depois da confirmação da contabilidade e da 1ª nota real do Bling.
- **Etiqueta ZPL:** fica para quando o Rise tiver impressão direta na térmica.
- **Imprimir a nota junto com a etiqueta do ML numa folha só:** o ML oferece, e o dono decidiu que a venda do ML vai sem nota impressa.
