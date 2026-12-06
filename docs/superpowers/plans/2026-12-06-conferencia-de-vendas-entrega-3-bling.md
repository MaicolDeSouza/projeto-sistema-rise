# Conferência de vendas, entrega 3a (Bling): nota, etiqueta e e-mail — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (escolhido pelo dono para a entrega 3) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Na venda conferida com embalagem, o popup "Conferir vendas" ganha os passos Gerar NF → Imprimir NF → Gerar etiqueta → Imprimir etiqueta para as vendas do **Bling**, o "Como vai" com a etiqueta do próprio Rise para **motoboy e retirada**, e o **e-mail da nota com PDF e XML**. Tudo construído contra falsos e sob travas fechadas.

**Architecture:** O estado dos passos mora em colunas novas da `ConferenciaDeVenda`; uma regra pura (`passosDaVenda`) diz qual passo está feito, aberto ou fechado e por quê; cada passo é uma função de banco em `src/lib/conferencia/` que **lê antes de escrever** e é chamada por uma server action em `src/app/pedidos/conferencia/acoes.js`. A etiqueta do Melhor Envio reaproveita o `Envio` do pedido e a `JanelaDeCompra`; a etiqueta do Rise é um PDF 10×15 pelo `pdfkit`/`bwip-js` que as etiquetas de estoque já usam.

**Tech Stack:** Next.js 16.4.2 (ler `node_modules/next/dist/docs/` antes), React 19, JavaScript, Prisma 7, nodemailer, pdfkit, bwip-js.

**Spec:** `docs/superpowers/specs/2026-12-05-conferencia-de-vendas-design.md`, seção "Entrega 3".

**Fora deste plano (planos próprios depois das medições com o dono):** a nota e a etiqueta do **Mercado Livre** (emissor do ML, `shipment_labels`) e da **Loja Integrada** (natureza da série 3 no Bling, Enviali, gravar a nota no pedido da loja). Nesta entrega o popup mostra os passos dessas vendas fechados, com o motivo no `title` ("Nota do Mercado Livre: próxima entrega").

## Global Constraints

- Trava de nota: a `NFE_EMISSAO` que já existe vira a chave geral, e uma lista `NFE_EMISSAO_CANAIS` diz quais canais emitem. **Lista vazia = nenhum canal** (ao contrário das listas de código do ML e do Bling: nota é ato fiscal sem Desfazer). As duas nascem fora do `.env` do PC e da VPS.
- A permissão é a `acao.pedidos.emitirNF` que já existe (passa a dizer "Emitir NF pela conferência e pelo pedido"). Gerar e imprimir etiqueta usam a `acao.envios.comprarEtiqueta` que já existe; os demais passos usam `acao.pedidos.conferir`.
- A etiqueta segue a `FRETE_COMPRA`; o e-mail segue a `EMAIL_ENVIO` (fechada: montado e registrado como "não enviado (trava)").
- **Ler antes de escrever.** Se o pedido já tem nota no Bling, o passo 1 aparece feito ("Nota 4182 já emitida") e não emite outra. Se a nota foi criada e não enviada, ela é retomada. Se a etiqueta já foi comprada, aparece pronta para imprimir.
- A nota emitida não tem Desfazer no Rise: o popup dá o link do painel do Bling. É a exceção declarada no desenho.
- O Bling é chamado **sem o e-mail dele** (`POST /nfe/{id}/enviar` com `enviarEmail=false`): quem manda é o Rise.
- Textos da tela com acento, as 10 regras do padrão visual, tela conferida em 1366 px, `ecc:make-interfaces-feel-better`.
- Nenhuma chamada real nos testes (Bling falso de `scripts/lib/blingFalso.js`, transporte de e-mail falso, Melhor Envio falso do `teste:frete`).
- Dados do cliente só vão ao Bling, ao Melhor Envio e ao e-mail dele.
- Commit só dos arquivos desta entrega (`git add` + `git commit -- caminhos`), trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Sem push nem deploy sem o ok do dono.

## Review Focus

1. **Clique duplo em "Gerar NF"** (ou duas abas): tem de sair **uma** nota. Trava por linha (`notaEmissaoEm` gravado antes da chamada, como o `comprarEtiqueta` faz) e releitura do pedido no Bling antes de criar.
2. **A Sefaz demora** (até 30 s) ou o Bling devolve "enviada, aguardando protocolo": o passo fica "Aguardando a Sefaz" com **Atualizar**, nunca emite de novo.
3. **Sefaz recusa** (rejeição com mensagem): a mensagem aparece em vermelho no passo, a nota fica "pendente" no Bling e o próximo clique **retoma a mesma** (reenviar), não cria outra.
4. **Venda reaberta depois da nota** (Reabrir da entrega 1): a nota não some nem é emitida de novo; a reabertura avisa que a nota já existe.
5. **Venda sem e-mail** ou com e-mail inválido: aviso âmbar, o fluxo segue e o Reenviar fica disponível depois de corrigir o cliente.

---

### Task 1: Trava por canal, permissão e colunas dos passos

**Files:**
- Modify: `src/lib/integracoes/config.js` (travas: `nfeCanais: separarLista(ler("NFE_EMISSAO_CANAIS"))`; função `notaLiberada(canal)`)
- Modify: `src/lib/acessos/recursos.js:125` (rótulo e texto da trava)
- Modify: `prisma/schema.prisma` (`ConferenciaDeVenda`), Create: `prisma/migrations/20261211_passos_da_conferencia/migration.sql`
- Test: `scripts/teste-conferencia.js`

**Interfaces:**
- Produces: `notaLiberada(canal: "BLING"|"LOJA_INTEGRADA"|"MERCADO_LIVRE") -> { ok: true } | { ok: false, motivo: string }` em `config.js`
- Produces (colunas novas, todas opcionais): `comoVai ComoVaiAVenda?` (enum `TRANSPORTADORA`, `MOTOBOY`, `RETIRADA`), `comoVaiPor String?`; `notaIdExterno String?`, `notaNumero String?`, `notaSerie String?`, `notaChave String?`, `notaSituacao String?` (o texto de `SITUACAO_DA_NFE`), `notaErro String?`, `notaEmissaoEm DateTime?` (trava do clique duplo), `notaPor String?`, `notaEm DateTime?`; `notaImpressaPor String?`, `notaImpressaEm DateTime?`; `etiquetaImpressaPor String?`, `etiquetaImpressaEm DateTime?`, `chaveDaEtiquetaRise String?` (insumo 10×15, uma vez); `emailDaNotaEm DateTime?`, `emailDaNotaResultado String?` (`ENVIADO`, `TRAVA`, `SEM_EMAIL`, `FALHA: …`)

- [ ] **Step 1: Testes** `trava da nota: lista vazia nega todos`, `trava da nota: NFE_EMISSAO false nega mesmo com o canal na lista`, `trava da nota: BLING na lista libera só o Bling` (montar o `config` com `process.env` do teste antes do import, como o `teste:frete` faz com `FRETE_COMPRA`).
- [ ] **Step 2:** `npm run teste:conferencia` → FAIL (`notaLiberada` não existe).
- [ ] **Step 3:** Implementar; migration gerada com `npx prisma migrate diff` e revisada à mão (tirar as linhas que apagam os índices de trigramas, como manda o CLAUDE.md).
- [ ] **Step 4:** `npx prisma migrate dev` no PC + `npm run teste:conferencia` → PASS.
- [ ] **Step 5:** Commit `feat(conferencia): trava da nota por canal e colunas dos passos`.

### Task 2: Regra pura dos passos e do "Como vai"

**Files:**
- Create: `src/lib/conferencia/passos.js`
- Test: `scripts/teste-conferencia.js`

**Interfaces:**
- Consumes: as colunas da Task 1; `pedido.origem`, `pedido.envio` (JSON: `tipo`, `servico`, `transportadora`), `envio` (`lerEnvioDoPedido`).
- Produces: `comoVaiSugerido(pedido) -> "TRANSPORTADORA"|"MOTOBOY"|"RETIRADA"` (retirada: `envio.tipo` "retirada", o conjunto `SEM_PACOTE_NA_LI` de `status.js`, que passa a ser exportado; motoboy: `/moto ?boy|motoqueiro/i` em `envio.tipo`, `envio.servico` ou `envio.transportadora`; ML sempre TRANSPORTADORA)
- Produces: `passosDaVenda({ conferencia, pedido, envio, travas }) -> [{ id: "gerarNF"|"imprimirNF"|"gerarEtiqueta"|"imprimirEtiqueta", estado: "feito"|"aberto"|"fechado"|"esperando", rotulo, detalhe?, motivo? }]`

- [ ] **Step 1: Testes** (um por linha, com valores):
  - venda do Bling com embalagem e sem nota → `gerarNF` aberto, os outros fechados com o motivo "Gere a nota primeiro.";
  - sem embalagem → todos fechados, motivo "Escolha a embalagem.";
  - nota `autorizada` 4182/1 → `gerarNF` feito com detalhe "Nota 4182, série 1"; `imprimirNF` aberto; `gerarEtiqueta` fechado com "Imprima a nota primeiro.";
  - nota impressa → `gerarEtiqueta` aberto; etiqueta comprada (`envio.status` `A_POSTAR`) → `imprimirEtiqueta` aberto;
  - `notaSituacao` `enviada_aguardando_protocolo` → `gerarNF` "esperando" com "Aguardando a Sefaz.";
  - `notaErro` preenchido → `gerarNF` aberto com o erro no detalhe;
  - `comoVai` MOTOBOY → não há `gerarEtiqueta`; `imprimirEtiqueta` abre depois de `imprimirNF`;
  - origem MERCADO_LIVRE ou LOJA_INTEGRADA → `gerarNF` fechado, motivo "Nota do Mercado Livre: próxima entrega." / "Nota da Loja Integrada: próxima entrega.";
  - `travas.nota` negada → `gerarNF` fechado com o motivo da trava; `travas.etiqueta` negada → `gerarEtiqueta` fechado com "Compra de etiqueta desligada (FRETE_COMPRA).";
  - `comoVaiSugerido`: `envio.tipo` "retirada" → RETIRADA, `envio.servico` "Motoboy Caxias" → MOTOBOY, vazio no Bling → TRANSPORTADORA.
- [ ] **Step 2:** rodar → FAIL. **Step 3:** implementar. **Step 4:** rodar → PASS. **Step 5:** commit.

### Task 3: Gerar a nota no Bling (ler antes, retomar, esperar a Sefaz)

**Files:**
- Create: `src/lib/conferencia/notaBling.js`
- Modify: `scripts/lib/blingFalso.js` (rotas `POST /pedidos/vendas/{id}/gerar-nfe`, `POST /nfe/{id}/enviar`, `GET /nfe/{id}` com situação programável e uma rejeição)
- Test: `scripts/teste-conferencia.js`

**Interfaces:**
- Consumes: `notaLiberada` (Task 1), `clienteBling()` e a fila de 3/s de `httpClient.js`, `normalizarPedidoBling` (os campos de `nf`).
- Produces: `emitirNotaDaConferencia(conferenciaId, { login, bling?, esperar? }) -> { ok: true, conferencia } | { ok: false, erro, conferencia? }`
- Produces: `atualizarNotaDaConferencia(conferenciaId, { bling? })` (o "Atualizar" do passo esperando: só lê `GET /nfe/{id}`).

Ordem dentro de `emitirNotaDaConferencia`, sem trocar:
1. Recusa sem trava, sem embalagem, venda que não é do Bling, `notaEmissaoEm` de menos de 2 min (outro clique em curso).
2. Grava `notaEmissaoEm = agora` com `updateMany where notaEmissaoEm null ou velho` (só um clique passa).
3. `GET /pedidos/vendas/{blingId}`: se `notaFiscal.id > 0`, `GET /nfe/{id}`; situação autorizada (5 ou 6) → grava e termina sem escrever; pendente (1) ou rejeitada → vai ao passo 5 com esse id.
4. Sem nota: `POST /pedidos/vendas/{blingId}/gerar-nfe` → id da nota.
5. `POST /nfe/{id}/enviar?enviarEmail=false`.
6. `GET /nfe/{id}` até 5 vezes com 3 s entre elas (`esperar` injetável no teste). Grava número, série, chave, situação; rejeição → `notaErro` com a mensagem do Bling.
7. Autorizada → chama `enviarEmailDaNota` (Task 4) e devolve. Limpa `notaEmissaoEm` no fim, sempre (`finally`).

- [ ] **Step 1: Testes** com o Bling falso: emite e grava 4182/1/chave de 44; pedido que já tem nota autorizada **não chama POST** (contar as chamadas do falso); nota pendente é **reenviada, não gerada de novo**; dois `emitirNotaDaConferencia` em `Promise.all` → **uma** chamada a `gerar-nfe`; rejeição grava `notaErro` e o clique seguinte reenvia a mesma; "aguardando protocolo" depois de 5 leituras → situação gravada, `atualizarNotaDaConferencia` depois acha autorizada; trava fechada → nenhuma chamada.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** Commit `feat(conferencia): gerar a nota do Bling pela conferência`.

### Task 4: E-mail da nota com PDF e XML

**Files:**
- Modify: `src/lib/email/enviar.js` (`anexos`)
- Create: `src/lib/conferencia/emailDaNota.js`
- Test: `scripts/teste-conferencia.js` (e as asserções do aviso de postagem do `teste:frete` continuam verdes)

**Interfaces:**
- Produces: `enviarEmail({ para, assunto, texto, anexos? : [{ nome: string, conteudo: Buffer, tipo: string }] })` (mesmo retorno de hoje)
- Produces: `enviarEmailDaNota(conferenciaId, { reenviar = false, transporte?, baixar? }) -> { ok, resultado: "ENVIADO"|"TRAVA"|"SEM_EMAIL"|"FALHA", erro? }`
- Texto: assunto "Nota fiscal da sua compra na 4hobby (Venda N)", corpo de 4 linhas no molde do aviso de postagem (nome, número da nota, "segue em anexo o PDF e o XML", assinatura).
- Os arquivos vêm dos links do Bling (`urlPdf` e `xml`) baixados pelo `obter` de `src/lib/coleta/http.js` (o que passa pelo filtro de `src/lib/redePublica.js`; só https), com teto de 5 MB cada.
- Uma vez por nota: sem `reenviar`, não manda se `emailDaNotaResultado` já é `ENVIADO`.

- [ ] **Step 1: Testes:** anexos chegam ao transporte falso com nome `NF-4182.pdf` e `NF-4182.xml`; trava fechada → `TRAVA` gravado e transporte não chamado; cliente sem e-mail → `SEM_EMAIL`; segunda chamada sem reenviar não manda; `reenviar` manda; link `http://` ou de IP interno → `FALHA` sem baixar.
- [ ] **Step 2–4:** FAIL → implementar → PASS. **Step 5:** commit.

### Task 5: Imprimir a nota, etiqueta do Melhor Envio com a chave, Como vai

**Files:**
- Modify: `src/lib/conferencia/banco.js` (funções abaixo; `conferenciaParaTela` devolve `passos`, `comoVai`, `nota`, `envio`)
- Modify: `src/app/pedidos/conferencia/acoes.js` (uma action por função, cada uma com a sua permissão)
- Test: `scripts/teste-conferencia.js`

**Interfaces:**
- Produces: `marcarNotaImpressa(conferenciaId, { login }) -> { ok, conferencia, url }` (grava quem e quando na 1ª vez; reimprimir só devolve a `url`, por `destinoDaNF` de `pedidos/nf.js`)
- Produces: `escolherComoVai(conferenciaId, comoVai, { login })` (recusa trocar para MOTOBOY/RETIRADA com etiqueta já comprada: "Cancele a etiqueta antes.")
- Produces: `prepararEtiquetaDaConferencia(conferenciaId, { login }) -> { ok, envioId }`: usa o rascunho do pedido (`salvarRascunhoDoPedido`) com o pacote da embalagem e o peso da conferência, e chama `conferirPacote(envioId, { tipoDeDocumento: "NFE", chaveNfe: notaChave })`. A cotação e a compra seguem pela `JanelaDeCompra` que já existe.
- Produces: `marcarEtiquetaImpressa(conferenciaId, { login }) -> { ok, url }` (Melhor Envio: `linkDaEtiqueta`; motoboy/retirada: a rota da Task 6)
- Actions: `emitirNotaAcao`, `atualizarNotaAcao`, `imprimirNotaAcao`, `reenviarEmailDaNotaAcao` (`acao.pedidos.emitirNF` para emitir; `acao.pedidos.conferir` para o resto), `escolherComoVaiAcao`, `prepararEtiquetaAcao` e `imprimirEtiquetaAcao` (`acao.envios.comprarEtiqueta`).

- [ ] **Step 1: Testes:** imprimir antes da nota é recusado; 1ª impressão grava, a 2ª não muda quem/quando; preparar a etiqueta grava NFE e a chave no envio do pedido (lido de volta pelo `lerEnvioDoPedido`); preparar sem nota é recusado; trocar Como vai com etiqueta comprada é recusado; Reabrir a conferência mantém as colunas da nota.
- [ ] **Step 2–4:** FAIL → implementar → PASS. **Step 5:** commit.

### Task 6: Etiqueta do Rise para motoboy e retirada (PDF 10×15)

**Files:**
- Create: `src/lib/conferencia/etiquetaDoRise.js` (desenho puro + `pdfDaEtiquetaDoRise(dados) -> Buffer`)
- Create: `src/app/pedidos/conferencia/[id]/etiqueta/route.js` (GET, `acao.pedidos.conferir`, `Content-Type: application/pdf`, `inline`)
- Test: `scripts/teste-conferencia.js`

**Interfaces:**
- Consumes: `bwip-js` (Code 128) e `pdfkit`, como `src/lib/etiquetas/desenho.js`; `consumirInsumo` com a chave `conferencia:<id>:etiquetaRise` e o insumo 10×15 que o frete já baixa.
- Produces: `dadosDaEtiquetaDoRise({ pedido, conferencia }) -> { titulo: "MOTOBOY"|"RETIRAR NA LOJA", venda: "Venda 311", canal, cliente, telefone, endereco?: string[], cep?, observacoes?, codigoDaVenda: "PV311", nota?: { numero, chave } }`
- Layout: 100×150 mm; título em ~22 mm de altura de letra no topo; CEP em destaque (só motoboy); código de barras do `PV311`; chave da nota em Code 128 (44 dígitos) embaixo com o número da nota em texto.

- [ ] **Step 1: Testes:** RETIRADA sem endereço; MOTOBOY com endereço e CEP; telefone formatado `(54) 98899-0008`; sem nota, sem o bloco da chave; o PDF começa com `%PDF` e tem 1 página de 283×425 pt; a 2ª impressão não baixa o insumo de novo.
- [ ] **Step 2–4:** FAIL → implementar → PASS. **Step 5:** commit.

### Task 7: Os passos no popup e na tela da venda

**Files:**
- Create: `src/components/pedidos/PassosDaVenda.jsx`
- Modify: `src/components/pedidos/JanelaConferencia.jsx` (abaixo do `BlocoDaEmbalagem`, só com a embalagem escolhida; o foco volta ao campo de bipe depois de cada passo, como no bloco da embalagem)
- Modify: `src/components/pedidos/RodapeDoPedido.jsx` (o "Criar NF" desligado sai; entra "Reenviar e-mail da nota" quando há nota)
- Modify: `src/lib/mcp/pedidosDeVenda.js` (`conferencia.nota` {numero, serie, situacao}, `conferencia.comoVai`; só leitura)

**Interfaces:**
- Consumes: `passos`, `comoVai`, `nota`, `envio` de `conferenciaParaTela` (Task 5); as actions da Task 5; a `JanelaDeCompra` de `src/components/frete/` aberta com o `envioId` de `prepararEtiquetaAcao`.

Desenho (uma linha para si: "o operador precisa ver primeiro qual é o próximo passo, e a ação principal é ele"):
- Linha "Como vai:" com três opções lado a lado (`EscolhaDoTipo`), marcada com a sugestão; some no ML.
- Os passos numa linha com setas, cada um com ícone de estado (feito verde com o detalhe, aberto com o **único botão em destaque**, fechado cinza com o motivo no `title`, esperando com o giro e "Atualizar"). Erro da Sefaz em vermelho, numa linha, embaixo do passo.
- "Gerar NF" abre uma confirmação (`role="alertdialog"`, `propsDoFundo`) com o total e os itens; Enter confirma.
- Nota feita: link "Abrir no Bling" (a exceção do Desfazer) e "Reenviar e-mail" discreto; aviso âmbar quando o e-mail ficou `SEM_EMAIL` ou `FALHA`.
- PDFs abrem em aba nova (`window.open` com a `url` devolvida).

- [ ] **Step 1:** `npm run lint` e `npm run teste:conferencia` verdes.
- [ ] **Step 2:** Conferir na tela em 1366 px pela worktree da porta 3007 (receita do CLAUDE.md), com `npm run teste:conferencia -- --manter`, as travas abertas **só no `.env` da worktree** e o Bling e o Melhor Envio falsos (`MELHOR_ENVIO_URL` no falso do `teste:frete --servir`). Ver cada estado: sem nota, esperando, erro da Sefaz, nota feita, motoboy, retirada, venda do ML fechada com motivo.
- [ ] **Step 3:** `ecc:make-interfaces-feel-better` no `PassosDaVenda.jsx`.
- [ ] **Step 4:** Commit `feat(conferencia): passos da nota e da etiqueta no popup`.

### Task 8: Fechamento

- [ ] Ritual: lint + `teste:conferencia`, `teste:pedidos`, `teste:frete`, `teste:etiquetas`, `teste:insumos`, `teste:acessos`, `teste:mcp`.
- [ ] Revisão final do ramo inteiro (subagente revisor no modelo mais capaz).
- [ ] CLAUDE.md: seção "Conferência de vendas, entrega 3a" (travas `NFE_EMISSAO` + `NFE_EMISSAO_CANAIS`, o que foi medido e o que não), linha de Pedidos na tabela Estado, o teste novo na lista de "Rodar"; memória do projeto.
- [ ] Ao dono: o roteiro da **1ª nota real com ele olhando**, antes de abrir a trava na VPS: (1) `NFE_EMISSAO=true` e `NFE_EMISSAO_CANAIS=BLING` só no `.env` da VPS, com cópia; (2) uma venda real do Bling conferida; (3) Gerar NF e conferir número, série e chave no painel do Bling; (4) e-mail com `EMAIL_ENVIO` (decisão dele); (5) etiqueta com a chave e **como a chave aparece impressa** (item 6 das medições). Se o Bling recusar a permissão de nota (item 1 das medições), a trava volta a fechar e a Task 3 é revista com ele.
