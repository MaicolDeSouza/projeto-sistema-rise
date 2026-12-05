# Conferência de vendas, entrega 1 (popup, bipe e cores) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (decisão do dono: entregas 1 e 2 inline; só a entrega 3 vai com subagentes). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Em Vendas, um botão "Conferir vendas" abre uma janela onde se bipa a folha (PV311) e depois as etiquetas dos saquinhos; cada linha fica vermelha até completar e verde quando completa, com OK para o que não tem etiqueta, Desfazer por linha, Reabrir e o selo "Conferida".

**Architecture:** Regras puras em `src/lib/conferencia/regras.js` (o que é venda e o que é etiqueta, estado da linha, recusas, quem pode conferir). Banco em `src/lib/conferencia/banco.js`: cada bipe, OK, Desfazer e Reabrir é uma transação que trava a conferência (`FOR UPDATE`) e marca o saquinho com `updateMany ... where linhaDaConferenciaId null`, então dois cliques nunca passam do pedido nem usam o mesmo saquinho duas vezes. As linhas vêm de `linhasDaVenda` da folha (`src/lib/pedidos/folha/dados.js`), nunca de uma regra nova. A janela é um componente cliente que chama ações do servidor e redesenha com o retrato que cada ação devolve.

**Tech Stack:** Next.js 16 (modificado; ler `node_modules/next/dist/docs/` antes de mexer em ação ou rota), React 19, JavaScript, Prisma 7 + Postgres 17, Web Audio API para os sons.

**Spec:** `docs/superpowers/specs/2026-12-05-conferencia-de-vendas-design.md` (seção "Entrega 1: a conferência"; aprovada pelo dono em 05/12/2026, "Sim, aprovo").

## Global Constraints

- JavaScript, sem TypeScript; identificadores e comentários em português sem acento; texto da tela com acento.
- Padrão visual das 10 regras do CLAUDE.md; janela com `role="dialog"` e `propsDoFundo` (`src/lib/fundoDaJanela.js`); conferida em 1366 px; passar por `ecc:make-interfaces-feel-better` antes de entregar.
- Verde é `emerald` (o `sky-50` sumia na tela); vermelho é `red`.
- "O leitor lê só código de barras" (decisão do dono): o QR não participa.
- "As unidades vêm do `Saquinho.unidades`, não do texto das barras."
- "A conferência não muda o status da venda" e "não mexe em saldo de produto".
- Toda ação nasce com Desfazer na tela (Desfazer por linha e Reabrir conferência).
- Nenhuma escrita em canal (ML, LI, Bling): esta entrega só grava no banco do Rise.
- Commit só dos arquivos desta entrega (`git commit -- caminhos`), mensagem terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Sem push e sem deploy sem o "sobe" do dono.
- Migration feita à mão em `prisma/migrations/20261208_conferencia_de_vendas/migration.sql`; o próximo `migrate diff` não pode propor apagar os índices de trigrama da busca ampla.

## Review Focus

1. **A venda muda depois de aberta a conferência** (a origem relida tira um item ou muda a quantidade): a linha que saiu some e libera os saquinhos; a que ficou com contagem acima do novo pedido volta a zero; a conferência concluída volta a aberta. Teste na Task 3 ("venda que mudou").
2. **Dois bipes do mesmo saquinho ao mesmo tempo** (duas abas ou o leitor repetindo o Enter): um conta, o outro é recusado como "já bipado". Teste na Task 3 (`Promise.all`).
3. **O mesmo número de pedido em dois canais** ao digitar o número do canal: recusa dizendo que há mais de uma venda, nunca abre a errada. Teste na Task 3.
4. **Leitor ABNT2 e caixa:** o SKU com letra (`PL-2303_5-3-1`) bipado em outra caixa acha o saquinho; espaço antes ou depois é ignorado. Teste na Task 3.
5. **Foco perdido:** depois do OK, do Desfazer, do clique numa linha ou da janela de confirmação, o próximo bipe cai no campo de bipe, nunca num botão (o Enter do leitor "clicaria" o botão focado). Conferido no navegador na Task 5.

---

### Task 1: Tabelas, campo do saquinho e a ação de acesso

**Files:**
- Modify: `prisma/schema.prisma` (modelos novos perto de `Saquinho`, ~linha 3984; relação em `PedidoDeVenda`)
- Create: `prisma/migrations/20261208_conferencia_de_vendas/migration.sql`
- Modify: `src/lib/acessos/recursos.js:118` (ação nova logo abaixo de `acao.pedidos.marcarSeparacao`)
- Create: `scripts/teste-conferencia.js`
- Modify: `package.json` (script `teste:conferencia`)

**Interfaces:**
- Produces (Prisma):
  - `enum SituacaoDaConferencia { ABERTA CONCLUIDA }`
  - `model ConferenciaDeVenda { id String @id @default(cuid()); pedidoId String @unique (FK PedidoDeVenda, onDelete Cascade); situacao SituacaoDaConferencia @default(ABERTA); iniciadaPor String?; iniciadaEm DateTime @default(now()); concluidaPor String?; concluidaEm DateTime?; linhas LinhaDaConferencia[]; atualizadaEm DateTime @updatedAt }`
  - `model LinhaDaConferencia { id String @id @default(cuid()); conferenciaId String (FK Cascade); chave String; produtoId String?; codigo String; titulo String; pedida Int; bipada Int @default(0); aceita Int @default(0); aceitaPor String?; aceitaEm DateTime?; servico Boolean @default(false); saquinhos Saquinho[]; @@unique([conferenciaId, chave]) }`
  - `Saquinho.linhaDaConferenciaId String?` (FK `LinhaDaConferencia`, `onDelete: SetNull`, com `@@index`) `Saquinho.saiuEm DateTime?` e `Saquinho.saiuPor String?` (o login de quem bipou). É a marca "saiu na venda N" (a venda se lê pela linha).
  - `PedidoDeVenda.conferencia ConferenciaDeVenda?`
  - Recurso `acao("acao.pedidos.conferir", "Conferir vendas (bipar a folha e as peças)", "tela.pedidos")`.

- [ ] **Step 1: Teste que falha.** Em `scripts/teste-conferencia.js` (mesmo molde de `scripts/teste-pedidos.js`: `register` do `resolver-alias.js`, `conferir(nome, obtido, esperado)`, limpeza de `ZZ-CONF-*` no começo e no fim, `--manter`), o bloco "Banco: tabelas":

```js
conferir("tabela da conferência existe", typeof prisma.conferenciaDeVenda?.findMany, "function");
conferir("tabela das linhas existe", typeof prisma.linhaDaConferencia?.findMany, "function");
const colunas = await prisma.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_name = 'Saquinho' AND column_name IN ('linhaDaConferenciaId','saiuEm','saiuPor') ORDER BY 1`;
conferir("saquinho ganhou a marca", colunas.map((c) => c.column_name), ["linhaDaConferenciaId", "saiuEm", "saiuPor"]);
conferir("ação de acesso nova", RECURSOS.some((r) => r.id === "acao.pedidos.conferir"), true);
```

- [ ] **Step 2:** `npm run teste:conferencia` → FAIL (`prisma.conferenciaDeVenda` indefinido).
- [ ] **Step 3:** Escrever o schema, a migration à mão (enum, duas tabelas, índice único `(conferenciaId, chave)`, colunas e FK no `Saquinho`), `npx prisma migrate deploy` e `npx prisma generate`; a ação em `recursos.js`.
- [ ] **Step 4:** `npm run teste:conferencia` → PASS; `npm run teste:acessos` → todas passam (214).
- [ ] **Step 5: Commit** `git commit -m "Conferencia de vendas: tabelas, marca do saquinho e a acao de acesso" -- prisma/schema.prisma prisma/migrations/20261208_conferencia_de_vendas src/lib/acessos/recursos.js scripts/teste-conferencia.js package.json`

### Task 2: Regras puras

**Files:**
- Create: `src/lib/conferencia/regras.js`
- Test: `scripts/teste-conferencia.js` (bloco "Regras")

**Interfaces:**
- Consumes: `vaiNaFolha` de `src/lib/pedidos/folha/dados.js`.
- Produces:
  - `tipoDoBipe(texto) -> { tipo: "venda", numeroDaVenda: number } | { tipo: "canal", numero: string } | { tipo: "etiqueta", texto: string } | null`. `PV311`/`pv 311` → venda; só dígitos com até 9 casas → venda pelo número do Rise (a busca cai no número do canal quando não há venda com esse número, Task 3); o resto → etiqueta. A forma compacta da etiqueta tem 16 dígitos, então não colide.
  - `situacaoDaLinha(linha) -> "pendente" | "completa"` (completa quando `servico` ou `bipada + aceita >= pedida`).
  - `faltaNaLinha(linha) -> number` (`max(0, pedida - bipada - aceita)`; serviço = 0).
  - `resumoDaConferencia(linhas) -> { completas: number, total: number, concluida: boolean }` (serviço conta como completa).
  - `podeConferir(status) -> { pode: boolean, motivo: string|null }`: pode = `vaiNaFolha({ status })`; motivos: `CANCELADO` "Venda cancelada.", `DEVOLVIDO` "Venda devolvida.", `ENVIADO`/`ENTREGUE`/`FINALIZADO` "Venda já enviada.", `AGUARDANDO_PAGAMENTO` "Venda aguardando pagamento.".
  - `RECUSAS` (textos fixos com acento): `naoEhEtiqueta` "Código que não é etiqueta do Rise.", `cancelado` "Saquinho cancelado.", `foraDaVenda(codigo)` "A etiqueta é de {codigo}, que não está nesta venda.", `maisQueFalta(unidades, falta)` "Saquinho de {unidades} un., faltam {falta} nesta linha.", `jaBipado` "Este saquinho já foi bipado nesta venda.", `outraVenda(numero)` "Este saquinho já saiu na venda {numero}.", `linhaCompleta` "Esta linha já está completa.".
  - `sincronizarLinhas(gravadas, daVenda) -> { criar: object[], atualizar: { id, pedida, zerar: boolean }[], apagar: string[] }`: chave da linha da venda = `produtoId` quando há, senão `fora:{codigo}|{titulo}` (a mesma de `linhasDaVenda`); linha gravada cuja chave saiu → apagar; `pedida` mudou → atualizar, e `zerar` quando `bipada + aceita > nova pedida`.

- [ ] **Step 1: Testes que falham** (bloco "Regras"):

```js
conferir("PV do leitor", tipoDoBipe("PV311"), { tipo: "venda", numeroDaVenda: 311 });
conferir("pv minúsculo com espaço", tipoDoBipe(" pv 311 "), { tipo: "venda", numeroDaVenda: 311 });
conferir("número digitado", tipoDoBipe("311"), { tipo: "venda", numeroDaVenda: 311 });
conferir("etiqueta normal", tipoDoBipe("100101_20-3-1"), { tipo: "etiqueta", texto: "100101_20-3-1" });
conferir("etiqueta compacta (16 dígitos)", tipoDoBipe("1001010200030001").tipo, "etiqueta");
conferir("vazio", tipoDoBipe("  "), null);
conferir("linha 20+10 de 30", situacaoDaLinha({ pedida: 30, bipada: 30, aceita: 0 }), "completa");
conferir("linha 20 de 30", [situacaoDaLinha({ pedida: 30, bipada: 20, aceita: 0 }), faltaNaLinha({ pedida: 30, bipada: 20, aceita: 0 })], ["pendente", 10]);
conferir("OK completa", situacaoDaLinha({ pedida: 30, bipada: 25, aceita: 5 }), "completa");
conferir("serviço nasce resolvido", situacaoDaLinha({ pedida: 1, bipada: 0, aceita: 0, servico: true }), "completa");
conferir("resumo", resumoDaConferencia([{ pedida: 2, bipada: 2, aceita: 0 }, { pedida: 1, bipada: 0, aceita: 0 }, { pedida: 1, bipada: 0, aceita: 0, servico: true }]), { completas: 2, total: 3, concluida: false });
conferir("cancelada só lê", podeConferir("CANCELADO"), { pode: false, motivo: "Venda cancelada." });
conferir("aguardando peças confere", podeConferir("AGUARDANDO_PECAS"), { pode: true, motivo: null });
conferir("enviada só lê", podeConferir("ENTREGUE").motivo, "Venda já enviada.");
conferir("venda que mudou", sincronizarLinhas(
  [{ id: "a", chave: "p1", pedida: 30, bipada: 20, aceita: 0 }, { id: "b", chave: "p2", pedida: 5, bipada: 0, aceita: 0 }, { id: "c", chave: "p3", pedida: 4, bipada: 4, aceita: 0 }],
  [{ produtoId: "p1", codigo: "100101", titulo: "X", quantidade: 10, servico: false }, { produtoId: "p3", codigo: "100103", titulo: "Z", quantidade: 6, servico: false }, { produtoId: "p4", codigo: "100104", titulo: "W", quantidade: 1, servico: false }],
), { criar: [{ chave: "p4", produtoId: "p4", codigo: "100104", titulo: "W", pedida: 1, servico: false }], atualizar: [{ id: "a", pedida: 10, zerar: true }, { id: "c", pedida: 6, zerar: false }], apagar: ["b"] });
```

- [ ] **Step 2:** `npm run teste:conferencia` → FAIL (módulo não existe).
- [ ] **Step 3:** Escrever `regras.js` com as assinaturas acima (puro: sem `@/lib/db`, roda na tela).
- [ ] **Step 4:** `npm run teste:conferencia` → PASS.
- [ ] **Step 5: Commit** `git commit -m "Conferencia de vendas: regras puras do bipe e das linhas" -- src/lib/conferencia/regras.js scripts/teste-conferencia.js`

### Task 3: Banco: abrir, bipar, OK, Desfazer e Reabrir

**Files:**
- Modify: `src/lib/pedidos/folha/banco.js` (extrair a leitura dos produtos para reaproveitar)
- Create: `src/lib/conferencia/banco.js`
- Test: `scripts/teste-conferencia.js` (bloco "Banco"), `npm run teste:pedidos` (a folha continua igual)

**Interfaces:**
- Consumes: `linhasDaVenda`, `codigoDaVenda` (folha/dados.js); `lerCodigoBipado` (`src/lib/etiquetas/codigo.js`); tudo da Task 2.
- Produces:
  - Em `folha/banco.js`: `export async function produtosDasVendas(pedidos) -> Map<string, object>` (as linhas 48 a 55 de hoje: os produtos dos itens com `PRODUTO_DA_FOLHA` e as peças dos kits). `lerVendasDaFolha` passa a chamá-la; nada muda no PDF.
  - `abrirConferencia(entrada: string, { login }) -> { ok: true, conferencia: RetratoDaConferencia } | { ok: false, erro: string }`. Acha a venda (`tipoDoBipe`: `numeroDaVenda`; se não houver, `PedidoDeVenda.numero` exato; mais de uma com o mesmo número → "Há mais de uma venda com o número {n}. Bipe a folha."; nenhuma → "Venda {n} não encontrada."). Venda que pode conferir: cria a conferência na primeira abertura (`iniciadaPor`/`iniciadaEm`; corrida resolvida pelo `@unique` relendo) e aplica `sincronizarLinhas` numa transação (apagar e zerar liberam os saquinhos dessas linhas; algo mudou numa concluída → volta a ABERTA). Venda que não pode: devolve o retrato com `somenteLeitura: true` e o `motivo`, sem gravar.
  - `RetratoDaConferencia = { id: string|null, pedidoId, numeroDaVenda, codigo: "PV311", canal, numero, cliente: string, envio: string, prazo: { texto, atrasado }, observacoes: string[], status, somenteLeitura: boolean, motivo: string|null, situacao: "ABERTA"|"CONCLUIDA", concluidaPor, concluidaEm, resumo: { completas, total, concluida }, linhas: { id, chave, produtoId, codigo, titulo, localizacao, foto: string|null, pedida, bipada, aceita, falta, faltaNoEstoque: number, servico, situacao, aceitaPor, aceitaEm, saquinhos: string[] }[] }` (linhas na ordem de `linhasDaVenda`; `faltaNoEstoque` = o "faltam N" da folha; `cliente`, `envio`, `prazo` e `observacoes` pelas funções da folha).
  - `bipar(conferenciaId, texto, { login }) -> { ok: true, som: "certo"|"linha"|"concluida", conferencia: RetratoDaConferencia } | { ok: false, erro: string, conferencia: RetratoDaConferencia }`. Transação: `SELECT ... FOR UPDATE` na conferência; venda que não pode → erro com o motivo; acha o saquinho (`interno` → `sequencial`; `compacta` → sku do produto + `lote.numero` + `numero`; `normal` → `codigo` sem diferença de caixa) e recusa na ordem: não achou → `naoEhEtiqueta`; `canceladoEm` ou `lote.desfeitoEm` → `cancelado`; produto sem linha nesta venda → `foraDaVenda`; já marcado nesta conferência → `jaBipado`; marcado em outra → `outraVenda(numeroDaVenda dela)`; linha completa → `linhaCompleta`; `unidades > falta` → `maisQueFalta`. Senão marca (`updateMany where { id, linhaDaConferenciaId: null }` gravando `saiuEm` e `saiuPor`; contagem 0 → `jaBipado`), soma `bipada += unidades` e, com tudo completo, conclui (`concluidaPor`/`concluidaEm`).
  - `aceitarLinha(linhaId, { login })`, `desfazerLinha(linhaId, { login })`, `reabrirConferencia(conferenciaId, { login })`: mesmo retorno de `bipar` sem `som`. OK: `aceita = pedida - bipada`, `aceitaPor`, `aceitaEm` (linha completa → `linhaCompleta`). Desfazer: zera `bipada`, `aceita`, `aceitaPor`, `aceitaEm`, libera os saquinhos da linha (`linhaDaConferenciaId`, `saiuEm` e `saiuPor` nulos) e volta a conferência a ABERTA. Reabrir: o Desfazer em todas as linhas. Todos recusam venda que não pode conferir.

- [ ] **Step 1: Testes que falham** (bloco "Banco", com produtos `ZZ-CONF-*`, lotes e saquinhos criados por `criarLoteManual` e `criarSaquinhos`, vendas `ZZ-CONF-*` criadas direto pelo Prisma com `status: "EM_SEPARACAO"`):

```js
// O critério de pronto da spec: 30 peças fecham com um saquinho de 20 e um de 10.
const aberta = await abrirConferencia(`PV${v1.numeroDaVenda}`, { login: "zz" });
conferir("abre pela folha", [aberta.ok, aberta.conferencia.linhas[0].pedida, aberta.conferencia.linhas[0].situacao], [true, 30, "pendente"]);
const b1 = await bipar(aberta.conferencia.id, s20.codigo, { login: "zz" });
conferir("saquinho de 20", [b1.ok, b1.som, b1.conferencia.linhas[0].bipada], [true, "certo", 20]);
const b2 = await bipar(aberta.conferencia.id, s10.codigoDeBarras, { login: "zz" });
conferir("saquinho de 10 fecha", [b2.som, b2.conferencia.situacao, b2.conferencia.linhas[0].situacao], ["concluida", "CONCLUIDA", "completa"]);
conferir("o mesmo de novo", (await bipar(aberta.conferencia.id, s10.codigo, { login: "zz" })).erro, "Este saquinho já foi bipado nesta venda.");
conferir("saquinho de outra venda", (await bipar(c2.id, s20.codigo, { login: "zz" })).erro, `Este saquinho já saiu na venda ${v1.numeroDaVenda}.`);
conferir("produto fora da venda", (await bipar(c2.id, sOutro.codigo, { login: "zz" })).erro, "A etiqueta é de ZZ-CONF-B, que não está nesta venda.");
conferir("mais que falta", (await bipar(c3.id, s20b.codigo, { login: "zz" })).erro, "Saquinho de 20 un., faltam 5 nesta linha.");
conferir("cancelado", (await bipar(c2.id, sCancelado.codigo, { login: "zz" })).erro, "Saquinho cancelado.");
conferir("não é etiqueta", (await bipar(c2.id, "ABC", { login: "zz" })).erro, "Código que não é etiqueta do Rise.");
conferir("caixa diferente acha", (await bipar(c4.id, sLetra.codigo.toLowerCase(), { login: "zz" })).ok, true);
conferir("recusa não grava", (await prisma.linhaDaConferencia.findFirst({ where: { conferenciaId: c3.id } })).bipada, 0);
// Dois bipes do mesmo saquinho ao mesmo tempo: um conta.
const corrida = await Promise.all([bipar(c5.id, s5.codigo, { login: "a" }), bipar(c5.id, s5.codigo, { login: "b" })]);
conferir("corrida", corrida.map((r) => r.ok).sort(), [false, true]);
// OK, Desfazer e Reabrir.
conferir("OK aceita o que falta", (await aceitarLinha(linhaC3.id, { login: "zz" })).conferencia.linhas[0].aceita, 5);
const desfeita = await desfazerLinha(linhaV1.id, { login: "zz" });
conferir("desfazer zera e libera", [desfeita.conferencia.linhas[0].bipada, desfeita.conferencia.situacao, (await prisma.saquinho.findUnique({ where: { id: s20.id } })).linhaDaConferenciaId], [0, "ABERTA", null]);
conferir("fechar e abrir de novo continua", (await abrirConferencia(String(v5.numeroDaVenda), { login: "zz" })).conferencia.linhas[0].bipada, 5);
conferir("reabrir volta tudo", (await reabrirConferencia(c5.id, { login: "zz" })).conferencia.linhas.every((l) => l.bipada === 0 && l.aceita === 0), true);
conferir("cancelada só lê", (await abrirConferencia(`PV${vCancelada.numeroDaVenda}`, { login: "zz" })).conferencia.motivo, "Venda cancelada.");
conferir("cancelada não grava", await prisma.conferenciaDeVenda.count({ where: { pedidoId: vCancelada.id } }), 0);
conferir("número do canal em dois canais", (await abrirConferencia("ZZ-CONF-DUP", { login: "zz" })).erro, "Há mais de uma venda com o número ZZ-CONF-DUP. Bipe a folha.");
conferir("kit sai peça a peça", (await abrirConferencia(`PV${vKit.numeroDaVenda}`, { login: "zz" })).conferencia.linhas.map((l) => l.codigo), ["ZZ-CONF-P1", "ZZ-CONF-P2"]);
conferir("serviço nasce resolvido", (await abrirConferencia(`PV${vServico.numeroDaVenda}`, { login: "zz" })).conferencia.linhas.find((l) => l.servico).situacao, "completa");
// A venda mudou depois de aberta: item de 30 virou 10 → a linha zera e libera.
await prisma.itemDoPedidoDeVenda.update({ where: { id: itemV6.id }, data: { quantidade: 10 } });
const mudou = await abrirConferencia(`PV${v6.numeroDaVenda}`, { login: "zz" });
conferir("venda que mudou", [mudou.conferencia.linhas[0].pedida, mudou.conferencia.linhas[0].bipada, mudou.conferencia.situacao], [10, 0, "ABERTA"]);
```

- [ ] **Step 2:** `npm run teste:conferencia` → FAIL (módulo não existe).
- [ ] **Step 3:** Extrair `produtosDasVendas` em `folha/banco.js`; escrever `conferencia/banco.js` com as assinaturas acima (a foto pela `urlDe(sku, "IMAGEM", arquivo)` como `fotoDe` em `pedidos/banco.js`).
- [ ] **Step 4:** `npm run teste:conferencia` → PASS; `npm run teste:pedidos` → 609 passam; `npm run teste:etiquetas` → todas passam.
- [ ] **Step 5: Commit** `git commit -m "Conferencia de vendas: bipe, OK, desfazer e reabrir no banco" -- src/lib/pedidos/folha/banco.js src/lib/conferencia/banco.js scripts/teste-conferencia.js`

### Task 4: Ações do servidor com o corte pelo acesso

**Files:**
- Create: `src/app/pedidos/conferencia/acoes.js` (`"use server"`)
- Modify: `src/lib/conferencia/regras.js` (projeção pura)
- Test: `scripts/teste-conferencia.js` (bloco "Acesso"), `npm run teste:acessos` (o guarda estático de `src/app`)

**Interfaces:**
- Consumes: Task 3.
- Produces:
  - `retratoPeloAcesso(retrato, pode) -> RetratoDaConferencia` em `regras.js`: sem `dado.localizacao` ver, `localizacao` vazia nas linhas (a mesma regra da folha). Puro.
  - Ações, todas com `negarSemAcesso("acao.pedidos.conferir", "executar")` na primeira linha, o login da `sessaoDeAcessos()`, `try/catch` devolvendo "Não foi possível concluir. Tente de novo." e `revalidatePath("/pedidos")` quando a conferência muda de situação: `abrirConferenciaAcao(entrada)`, `biparAcao(conferenciaId, texto)`, `aceitarLinhaAcao(linhaId)`, `desfazerLinhaAcao(linhaId)`, `reabrirConferenciaAcao(conferenciaId)`. Cada uma devolve o resultado da Task 3 com o retrato passado por `retratoPeloAcesso`.

- [ ] **Step 1: Teste que falha:**

```js
const retrato = { linhas: [{ codigo: "ZZ", localizacao: "A12" }] };
conferir("sem ver localização", retratoPeloAcesso(retrato, () => false).linhas[0].localizacao, "");
conferir("com acesso fica", retratoPeloAcesso(retrato, () => true).linhas[0].localizacao, "A12");
conferir("não muda o lido", retrato.linhas[0].localizacao, "A12");
```

- [ ] **Step 2:** `npm run teste:conferencia` → FAIL.
- [ ] **Step 3:** `retratoPeloAcesso` e o arquivo de ações.
- [ ] **Step 4:** `npm run teste:conferencia` → PASS; `npm run teste:acessos` → todas passam; `npm run lint` limpo.
- [ ] **Step 5: Commit** `git commit -m "Conferencia de vendas: acoes do servidor" -- src/app/pedidos/conferencia/acoes.js src/lib/conferencia/regras.js scripts/teste-conferencia.js`

### Task 5: A janela, os sons e o botão em Vendas

Linha do desenho: "nesta janela o operador precisa ver primeiro o que falta (as linhas vermelhas) e a ação principal é bipar".

**Files:**
- Create: `src/components/pedidos/JanelaConferencia.jsx`
- Create: `src/lib/conferencia/sons.js` (cliente)
- Modify: `src/components/pedidos/VendasComSelecao.jsx` (botão e prop `podeConferir`)
- Modify: `src/app/pedidos/page.jsx:79` (`podeConferir = acesso.pode("acao.pedidos.conferir", "executar")`)

**Interfaces:**
- Consumes: as ações da Task 4; `situacaoDaLinha`, `tipoDoBipe` (Task 2); `FotoComLupa`, `BolhaDeAjuda`, `propsDoFundo`.
- Produces: `<JanelaConferencia aberta={bool} aoFechar={fn} />`; `tocar(tipo: "certo"|"linha"|"concluida"|"erro")`, `somLigado() -> boolean`, `ligarSom(bool)` em `sons.js` (Web Audio com `OscillatorNode`, sem arquivo de áudio; preferência em `localStorage` `rise:conferencia:som`, "0" desliga; navegador sem áudio ou sem armazenamento só fica em silêncio).

Comportamento (da spec, sem acrescentar):
- Botão "Conferir vendas" (ícone `ScanBarcode`, peso secundário, ao lado de "Imprimir folha de separação", que continua a ação principal quando há marcadas) só com `podeConferir`.
- Janela larga (`max-w-5xl`), `role="dialog"`, `aria-modal`, fundo com `propsDoFundo`; X e Esc fecham sem perguntar (cada bipe já foi gravado).
- Campo único com foco, rótulo "Bipe a folha ou digite o número da venda". Enter envia: `tipoDoBipe` venda/canal → `abrirConferenciaAcao` (trocar de venda guarda a anterior como está); etiqueta sem venda aberta → faixa "Bipe a folha primeiro."; etiqueta → `biparAcao`.
- Venda aberta: cabeçalho "Venda 311", canal, cliente, envio, prazo (âmbar se atrasado), observações em destaque (fundo âmbar claro) e "3 de 5 linhas conferidas" à direita. Somente leitura: o motivo numa linha e nenhum botão de escrita.
- Tabela: foto (`FotoComLupa`, h-9), localização, código, produto, "20 de 30" (com "faltam 5 no estoque" em âmbar quando `faltaNoEstoque`), e na última coluna OK ou Desfazer. Linha pendente com fundo `red-50` e borda esquerda `red-500`; completa com `emerald-50` e `emerald-600`; serviço em cinza com "Serviço".
- OK abre a confirmação (`role="alertdialog"`): "Faltam 5 peças para completar. Aceitar assim?" ou, sem bipe nenhum, "Confirmar 30 peças de 100101 sem bipar?", com **Aceitar** (foco) e **Cancelar**.
- Concluída: faixa verde "Conferida por {login} em dd/mm hh:mm" e o botão **Reabrir conferência** (texto, não o principal).
- Recusa: faixa vermelha com o `erro`, som de erro, campo limpo e com foco.
- Ícone de alto-falante no canto do cabeçalho liga e desliga o som (`aria-pressed`).
- O foco volta ao campo depois de toda ação e ao fechar a confirmação; botões dentro da janela não ficam com o foco depois do clique.

- [ ] **Step 1:** `npm run teste:conferencia -- --manter` deixa vendas `ZZ-CONF-*` e saquinhos para a tela; com o servidor desta sessão (se o 3000 for de outra sessão, worktree com `node_modules` próprio, como em `conferir-tela-com-servidor-de-outra-sessao`) abrir `/pedidos` em 1366 px.
- [ ] **Step 2:** Escrever `sons.js`, a janela e o botão.
- [ ] **Step 3: Conferir no navegador** (preview, 1366×768): bipar `PV<n>` pelo campo, um saquinho de 20 e um de 10 (linha fica verde, "1 de 1", faixa Conferida), um saquinho de outra venda (faixa vermelha com o motivo), OK numa linha incompleta (pergunta antes), Desfazer (volta a vermelha), Reabrir, fechar e bipar a mesma folha (continua), e depois de cada uma `document.activeElement` é o campo. Console sem erro. Screenshot em `dados/diag/conferencia-janela.png`.
- [ ] **Step 4:** Passar a janela por `ecc:make-interfaces-feel-better` e corrigir o que ela achar; `npm run lint` limpo.
- [ ] **Step 5: Commit** `git commit -m "Conferencia de vendas: janela com bipe, cores e sons" -- src/components/pedidos/JanelaConferencia.jsx src/lib/conferencia/sons.js src/components/pedidos/VendasComSelecao.jsx src/app/pedidos/page.jsx`

### Task 6: Selo "Conferida" na lista, na venda e no MCP

**Files:**
- Modify: `src/lib/pedidos/banco.js` (`listarPedidosDeVenda` ~540-596 e `lerPedidoDeVenda` ~793)
- Modify: `src/components/pedidos/TabelaPedidosDeVenda.jsx:394` (embaixo do número da venda)
- Modify: `src/app/pedidos/[id]/page.jsx` (no `descricao`, depois do status)
- Modify: `src/lib/mcp/pedidosDeVenda.js:197` (`lerPedidoDeVenda`)
- Test: `scripts/teste-pedidos.js`, `scripts/teste-mcp.js`

**Interfaces:**
- Produces: `linha.conferida: boolean` na lista; `pedido.conferencia: { situacao, concluidaPor, concluidaEm } | null` na leitura da venda e no MCP `lerPedidoDeVenda` (só leitura).

- [ ] **Step 1: Testes que falham:** em `teste:pedidos`, uma venda `ZZ-PED-*` com `ConferenciaDeVenda` CONCLUIDA aparece com `conferida: true` na lista e `conferencia.situacao === "CONCLUIDA"` em `lerPedidoDeVenda`; sem conferência, `false` e `null`. Em `teste:mcp`, `lerPedidoDeVenda` dessa venda traz `conferencia.situacao` "CONCLUIDA".
- [ ] **Step 2:** `npm run teste:pedidos` e `npm run teste:mcp` → FAIL nas asserções novas.
- [ ] **Step 3:** O `include`/`select` da conferência e os campos; o selo da lista em `text-[11px] font-medium text-emerald-700` "Conferida"; na venda, ponto verde + "Conferida" com `BolhaDeAjuda` "Por {login} em dd/mm/aaaa hh:mm".
- [ ] **Step 4:** `npm run teste:pedidos` (todas) e `npm run teste:mcp` (todas) → PASS; conferir o selo na tela com os dados `--manter`.
- [ ] **Step 5: Commit** `git commit -m "Conferencia de vendas: selo Conferida na lista, na venda e no MCP" -- src/lib/pedidos/banco.js src/components/pedidos/TabelaPedidosDeVenda.jsx "src/app/pedidos/[id]/page.jsx" src/lib/mcp/pedidosDeVenda.js scripts/teste-pedidos.js scripts/teste-mcp.js`

### Task 7: Documentação, suíte e revisão final

**Files:**
- Modify: `CLAUDE.md` (linha de Pedidos na tabela de Estado; seção "Conferência de vendas, entrega 1 (05/12/2026)" depois de "Folha de separação"; `teste:conferencia` em "Rodar")

- [ ] **Step 1:** Escrever a seção (o que faz, as tabelas, a marca do saquinho, as recusas, as decisões tomadas na execução e o que não foi visto) e a linha do teste.
- [ ] **Step 2:** Rodar `npm run lint`, `teste:conferencia`, `teste:pedidos`, `teste:etiquetas`, `teste:insumos`, `teste:mcp`, `teste:acessos`, `teste:extracao`, `teste:coleta`, `teste:cadastros` → todas passam.
- [ ] **Step 3:** Revisão final do ramo inteiro como autorrevisão (sem subagente nesta entrega, regra do dono), pelo `code-reviewer.md`, com a Review Focus acima; o que for Crítico ou Importante é corrigido com teste antes.
- [ ] **Step 4: Commit** `git commit -m "docs: conferencia de vendas (entrega 1) no CLAUDE.md" -- CLAUDE.md`
