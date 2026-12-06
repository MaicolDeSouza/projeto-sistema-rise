# Férias da loja Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline, escolha do dono) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cartão "Férias" em Canais de Venda: entre duas datas, o Rise ajusta todo dia o prazo de disponibilidade de todos os anúncios ativos do Mercado Livre e bloqueia as compras na Loja Integrada, e desfaz tudo na volta.

**Architecture:** Regras puras em `src/lib/ferias/regras.js`; um módulo por canal (`ml.js`, `li.js`) que recebe o cliente por parâmetro (o teste passa os falsos); a rotina `ferias` do worker decide o que fazer a cada volta e nunca lança; a configuração mora em `ConfigCanal.ferias` (linha MERCADO_LIVRE) e o que foi aplicado em duas tabelas. A tela só agenda, desliga e mostra.

**Tech Stack:** Next.js (ler `node_modules/next/dist/docs/` antes de mexer em página ou action), JavaScript, Prisma 7 + Postgres, worker em `scripts/worker-processo.js`.

**Spec:** `docs/superpowers/specs/2026-12-06-ferias-da-loja-design.md`

## Global Constraints

- JavaScript sem TypeScript; identificadores e comentários em português sem acento; texto de tela COM acento.
- Datas das férias são dias de São Paulo (`AAAA-MM-DD`); o prazo do dia D é `volta − D` em dias corridos (22/12 → 14 … 04/01 → 1); liga à 00:00 de `ultimoDiaDePostagem`; sai à 00:00 de `volta`.
- Teto do ML: 60 dias. `volta − ultimoDiaDePostagem` maior que 60 é recusado ao agendar.
- Anúncio com prazo próprio: durante as férias vale o maior dos dois; na volta volta o original (não zero).
- Escrita real: ML só com `ml.exigirEscrita`, LI só com `li.exigirEscrita(sku)`; com a trava fechada a rotina não escreve e devolve `{ parou: "trava" }`.
- A rotina não entra com `await` no laço do worker; uma rodada por vez; ML no máximo ~3 trocas por segundo, pausa de 60 s no 429.
- Tirar o prazo no ML: `{ id: "MANUFACTURING_TIME", value_id: null, value_name: null }`. Pôr: `{ id: "MANUFACTURING_TIME", value_name: "N dias" }`. O PUT leva só esse termo (a garantia fica; termo ausente o ML mantém).
- LI: `PUT /produto_preco/{id}` com `{ cheio, custo, promocional, sob_consulta }` do GET, trocando só `sob_consulta`.
- Tabela nova: cabeçalho que ordena (`CabecalhoOrdenavel`), `NavegacaoDoTopo` (100 por página), `truncate` no texto longo. Janela: `role="alertdialog"` + `propsDoFundo`. Dinheiro pelo `src/lib/dinheiro.js`.
- Commit só dos arquivos da tarefa: `git commit -m "..." -- <caminhos>`. Sem push e sem deploy.
- Dados de teste: prefixo `ZZ-FER-`; o teste devolve `ConfigCanal.ferias` do dono no fim.

## Review Focus

1. Sincronizar / Enviar mudanças de um anúncio durante as férias devolve o anúncio à pronta entrega → o operador espera que o prazo de férias fique (teste na Tarefa 3).
2. Rodada que cai no meio (429, worker reiniciado) → a seguinte continua de onde parou sem trocar duas vezes nem pular anúncio (Tarefa 2).
3. Desligar agora com a rodada do dia em curso → o prazo não pode voltar a ser posto depois de tirado (Tarefa 5).
4. Bling regrava o preço na LI e apaga o `sob_consulta` → a conferência de hora em hora refaz (Tarefa 4).
5. Produto que já era "sob consulta" antes das férias → continua sob consulta na volta (Tarefa 4).

---

### Task 1: Regras puras, tabelas e configuração

**Files:**
- Create: `src/lib/ferias/regras.js`, `src/lib/ferias/banco.js`, `scripts/teste-ferias.js`
- Create: `prisma/migrations/20261215_ferias/migration.sql`
- Modify: `prisma/schema.prisma` (model `ConfigCanal` linha 708; dois models novos), `package.json` (`"teste:ferias": "node scripts/teste-ferias.js"`)

**Interfaces — Produces:**
- `diaEmSP(agora: number|Date): string` → `"2026-12-22"`.
- `diasEntre(de: string, ate: string): number`.
- `validarFerias({ ultimoDiaDePostagem, volta, hoje }): { ok: true } | { ok: false, erro: string }` (datas válidas, `volta > ultimoDiaDePostagem`, `volta > hoje`, diferença ≤ 60).
- `estadoDasFerias(ferias, agora): "nenhuma" | "agendada" | "ligada" | "saindo" | "encerrada"` (`saindo` = `ferias.desligarPedidoEm` gravado ou `hoje >= volta`, com algo ainda aplicado; `encerrada` = `encerradoEm` gravado).
- `prazoDeFerias(ferias, agora): number` (0 fora de "ligada").
- `prazoDoAnuncioNasFerias(prazoOriginal: number|null, prazoDeFerias: number): number` (maior dos dois, teto 60).
- `banco.js`: `lerFerias(): Promise<object|null>`, `agendarFerias({ ultimoDiaDePostagem, volta, ml: "prazo"|"modoFerias", li: boolean }, { agora }): Promise<{ ok, erro? }>` (apaga as duas tabelas, grava `{ ..., estado: "agendada", agendadoEm }`), `pedirDesligamento({ agora })` (grava `desligarPedidoEm`), `gravarFerias(parcial)`.
- Prisma: `ConfigCanal.ferias Json?`; `FeriasDoAnuncioML { itemId String @id, titulo String, sku String?, prazoOriginal Int?, prazoAplicado Int?, conferidoEm DateTime?, erro String?, tentativas Int @default(0), atualizadoEm DateTime @updatedAt }`; `FeriasDoProdutoLI { idExterno String @id, sku String?, nome String, sobConsultaOriginal Boolean, bloqueado Boolean @default(false), conferidoEm DateTime?, erro String?, tentativas Int @default(0), atualizadoEm DateTime @updatedAt }`.

- [ ] **Step 1: Teste que falha** (`scripts/teste-ferias.js`, no molde de `scripts/teste-promocoes.js`: `conferir(nome, obtido, esperado)`, sai com código 1 se algo falhar). Asserções:

```js
const F = { ultimoDiaDePostagem: "2026-12-22", volta: "2027-01-05", estado: "agendada", ml: "prazo", li: true };
const sp = (dia, hora = "12:00") => new Date(`${dia}T${hora}:00-03:00`).getTime();
conferir("dia em SP perto da meia-noite UTC", R.diaEmSP(new Date("2026-12-22T02:30:00Z")), "2026-12-21");
conferir("21/12: agendada", R.estadoDasFerias(F, sp("2026-12-21", "23:59")), "agendada");
conferir("22/12 00:00: ligada", R.estadoDasFerias(F, sp("2026-12-22", "00:00")), "ligada");
conferir("22/12: 14 dias", R.prazoDeFerias(F, sp("2026-12-22")), 14);
conferir("23/12: 13 dias", R.prazoDeFerias(F, sp("2026-12-23")), 13);
conferir("04/01: 1 dia", R.prazoDeFerias(F, sp("2027-01-04")), 1);
conferir("05/01: saindo", R.estadoDasFerias(F, sp("2027-01-05", "00:00")), "saindo");
conferir("05/01: prazo 0", R.prazoDeFerias(F, sp("2027-01-05")), 0);
conferir("desligar pedido: saindo", R.estadoDasFerias({ ...F, desligarPedidoEm: "x" }, sp("2026-12-26")), "saindo");
conferir("encerrada", R.estadoDasFerias({ ...F, encerradoEm: "x" }, sp("2027-01-06")), "encerrada");
conferir("prazo proprio maior fica", R.prazoDoAnuncioNasFerias(20, 13), 20);
conferir("prazo proprio menor perde", R.prazoDoAnuncioNasFerias(2, 13), 13);
conferir("sem prazo proprio", R.prazoDoAnuncioNasFerias(null, 13), 13);
conferir("mais de 60 dias recusa", R.validarFerias({ ultimoDiaDePostagem: "2026-12-22", volta: "2027-03-01", hoje: "2026-12-06" }).ok, false);
conferir("volta antes do fim recusa", R.validarFerias({ ultimoDiaDePostagem: "2026-12-22", volta: "2026-12-22", hoje: "2026-12-06" }).ok, false);
```
E no banco: `agendarFerias` grava `estado: "agendada"` e esvazia as duas tabelas; `pedirDesligamento` grava `desligarPedidoEm`.

- [ ] **Step 2:** `npm run teste:ferias` → Expected: FAIL ("Cannot find module ... ferias/regras.js").
- [ ] **Step 3:** Schema + migration (`npx prisma migrate dev --name ferias`, renomear a pasta para `20261215_ferias`; tirar do SQL os `DROP INDEX` dos índices de trigramas que o diff propõe) e implementar `regras.js` e `banco.js`.
- [ ] **Step 4:** `npm run teste:ferias` → Expected: todas ok, código 0.
- [ ] **Step 5:** Commit (`feat(ferias): regras, tabelas e configuracao`).

### Task 2: Mercado Livre — a rodada do prazo

**Files:**
- Create: `src/lib/ferias/ml.js`
- Modify: `scripts/lib/mlFalso.js` (itens ativos da conta com `sale_terms`; `GET /users/{id}/items/search?search_type=scan&status=active`; `PUT /items/{id}` com `sale_terms` grava ou tira o `MANUFACTURING_TIME`; `falhas` já existe), `scripts/teste-ferias.js`

**Interfaces — Consumes:** `prazoDoAnuncioNasFerias`, `FeriasDoAnuncioML`.
**Produces:**
- `prazoNoItem(item): number|null` (lê `sale_terms` `MANUFACTURING_TIME`, `value_name` "13 dias" → 13).
- `aplicarPrazoNoML({ ml, dias, agora, pausaMs = 350, teto = Infinity }): Promise<{ conferidos, trocados, falhas, parou?: "trava"|"429"|"erro" }>`: lista os ativos (scan, 100 por página), lê cada item (`GET /items/{id}?attributes=id,title,status,sale_terms,seller_custom_field,shipping`), cria a linha na 1ª vez com o `prazoOriginal` lido, calcula o alvo, faz o PUT só se o lido ≠ alvo, relê e grava `prazoAplicado`/`conferidoEm` ou `erro`/`tentativas + 1`. Full (`shipping.logistic_type === "fulfillment"`) fica de fora com `erro: null` e `prazoAplicado: null`.
- `retirarPrazoDoML({ ml, agora, pausaMs }): Promise<{ devolvidos, falhas, pendentes, parou? }>`: para cada linha com `prazoAplicado != null`, PUT do `prazoOriginal` (ou nulo), relê, grava `prazoAplicado: null`.

- [ ] **Step 1: Teste que falha.** Falso com 4 itens ativos (A sem prazo, B com "20 dias", C com "2 dias", D no Full) e 1 pausado. Asserções: rodada com `dias: 13` → A 13, B 20 (sem PUT), C 13, D intocado, pausado intocado; `prazoOriginal` A null, B 20, C 2; 2ª rodada no mesmo dia → 0 PUT; rodada com `dias: 12` → A e C 12, B 20, `prazoOriginal` inalterado; falso com `PUT` 500 em A → `falhas: 1`, linha com `erro` e `tentativas: 1`, e a rodada seguinte (sem a falha) acerta A; falso com 429 no 2º item → `parou: "429"` e a rodada seguinte termina sem repetir PUT do 1º; `retirarPrazoDoML` → A sem prazo, B 20, C 2, `prazoAplicado` nulo nos três; trava fechada (`ml.exigirEscrita` lança) → `parou: "trava"`, 0 PUT.
- [ ] **Step 2:** `npm run teste:ferias` → Expected: FAIL nas asserções novas.
- [ ] **Step 3:** Implementar `ml.js` e estender o falso.
- [ ] **Step 4:** `npm run teste:ferias` → ok; `npm run teste:anuncios-ml` e `npm run teste:promocoes` → ok (o falso é compartilhado).
- [ ] **Step 5:** Commit (`feat(ferias): rodada do prazo no Mercado Livre`).

### Task 3: Mercado Livre — os envios do Rise respeitam as férias

**Files:**
- Modify: `src/lib/canaisDeVenda/ml/payload.js` (`termosDeVenda`, linhas 115-137), `src/lib/canaisDeVenda/ml/acompanhar.js` (parte `prazo`), o ponto onde o `contexto` do anúncio é montado para Publicar e Enviar mudanças (`carregarAnuncioML`, achar com `grep -n "carregarAnuncioML" -r src`), `scripts/teste-anuncios-ml.js`, `scripts/teste-ferias.js`

**Interfaces — Consumes:** `lerFerias`, `prazoDeFerias`, `prazoDoAnuncioNasFerias`.
**Produces:** `contexto.feriasDias: number` (0 fora das férias; só quando `ferias.ml === "prazo"`); `termosDeVenda(rascunho, contexto)` usa `prazoDoAnuncioNasFerias(rascunho.prazoDisponibilidadeDias, contexto.feriasDias ?? 0)`; em `acompanhar.js` a parte `prazo` não entra nas diferenças quando `contexto.feriasDias > 0`.

- [ ] **Step 1: Teste que falha** (em `teste-anuncios-ml.js`, ao lado das asserções da linha 609):

```js
conferir("ferias: sem prazo no rascunho vai o de ferias", termosParaAtualizar({ ...base, prazoDisponibilidadeDias: 0 }, { ...ctx, feriasDias: 13 }).find((t) => t.id === "MANUFACTURING_TIME")?.value_name, "13 dias");
conferir("ferias: prazo proprio maior fica", termosDeVenda({ ...base, prazoDisponibilidadeDias: 20 }, { ...ctx, feriasDias: 13 }).find((t) => t.id === "MANUFACTURING_TIME")?.value_name, "20 dias");
conferir("fora das ferias nada muda", termosParaAtualizar({ ...base, prazoDisponibilidadeDias: 0 }, ctx).find((t) => t.id === "MANUFACTURING_TIME")?.value_name, null);
```
Mais: com férias ligadas no banco, o contexto carregado de um anúncio `ZZ-FER-*` traz `feriasDias` do dia, e o "!" de prazo não acende para um anúncio cuja impressão guarda prazo 0.
- [ ] **Step 2:** rodar os dois testes → Expected: FAIL nas novas.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm run teste:anuncios-ml` e `npm run teste:ferias` → ok.
- [ ] **Step 5:** Commit (`feat(ferias): Publicar e Enviar mudancas levam o prazo de ferias`).

### Task 4: Loja Integrada — bloquear e liberar as compras

**Files:**
- Create: `src/lib/ferias/li.js`
- Modify: `scripts/lib/lojaIntegradaFalsa.js` (lista `/produto?ativo=true` paginada; `GET`/`PUT /produto_preco/{id}` guardando `sob_consulta`), `scripts/teste-ferias.js`

**Interfaces — Produces:**
- `bloquearNaLI({ li, agora, pausaMs = 700 }): Promise<{ conferidos, bloqueados, falhas, parou? }>`: lista os produtos ativos (100 por página), cria a linha na 1ª vez com `sobConsultaOriginal` lido, e onde `sob_consulta` é falso faz o PUT com `true`, relê e grava `bloqueado: true`. É a mesma função da conferência de hora em hora (só escreve onde foi desfeito).
- `liberarNaLI({ li, agora, pausaMs }): Promise<{ liberados, falhas, pendentes, parou? }>`: para cada linha `bloqueado: true`, PUT com `sobConsultaOriginal`, relê, grava `bloqueado: false`.

- [ ] **Step 1: Teste que falha.** Falsa com 3 produtos ativos (P1 normal, P2 já sob consulta, P3 normal) e 1 inativo. Asserções: `bloquearNaLI` → P1 e P3 `sob_consulta: true` com `cheio`/`custo`/`promocional` iguais aos de antes, P2 sem PUT, inativo intocado, `sobConsultaOriginal` false/true/false; 2ª chamada → 0 PUT; a falsa "desfaz" P1 (como o Bling) → a chamada seguinte faz 1 PUT; PUT 500 em P3 → `falhas: 1`, `erro` gravado, a seguinte acerta; `liberarNaLI` → P1 e P3 `false`, **P2 continua `true`**; trava fechada → `parou: "trava"`, 0 PUT. E `gravarPreco` (`src/lib/canaisDeVenda/li/envio.js`) num produto bloqueado mantém `sob_consulta: true`.
- [ ] **Step 2:** `npm run teste:ferias` → FAIL nas novas.
- [ ] **Step 3:** Implementar `li.js` e estender a falsa.
- [ ] **Step 4:** `npm run teste:ferias`, `npm run teste:li-sync` e `npm run teste:promocoes` → ok.
- [ ] **Step 5:** Commit (`feat(ferias): bloquear compras na Loja Integrada`).

### Task 5: A rotina do worker e a Saúde

**Files:**
- Create: `src/lib/ferias/rotina.js`
- Modify: `scripts/worker-processo.js` (bloco novo ao lado do `promocoes`, linha ~804, sem `await`, com `feriasEmCurso`), `src/lib/saude/regras.js` (`{ id: "ferias", rotulo: "Férias da loja" }`), `scripts/teste-ferias.js`, `scripts/teste-saude.js` se ele conta as rotinas

**Interfaces — Consumes:** tudo das tarefas 1, 2 e 4.
**Produces:** `FERIAS_MS = 5 * 60 * 1000`; `rodarFerias({ agora = Date.now(), ml = clienteML(), li = clienteLI(), pausaMs } = {}): Promise<{ ok, estado, ml?, li?, motivo?, erro? }>`, nunca lança. Decisão por volta:
- `nenhuma`/`agendada`/`encerrada` → nada.
- `ligada`: ML (se `ferias.ml === "prazo"`) quando `ferias.prazoDaUltimaRodada !== prazoDeFerias` **ou** há linha com `erro`, e a última tentativa foi há mais de 1 h no caso de só erros; grava `ultimaRodadaEm`, `prazoDaUltimaRodada`, `resumoDaRodada { dia, dias, trocados, falhas }`. LI (se `ferias.li`) quando nunca rodou ou a última conferência tem mais de 1 h; grava `liConferidaEm`, `resumoDaLI`.
- `saindo`: relê `lerFerias()` antes de cada canal; `retirarPrazoDoML` e `liberarNaLI`; com `pendentes === 0` nos dois grava `encerradoEm` e `resumoDaSaida`.
- Antes de cada PUT de `aplicarPrazoNoML`/`bloquearNaLI` em lote de 50 a rotina relê `lerFerias()` e para se virou `saindo` (parâmetro `continuar: () => Promise<boolean>` nas duas funções).

- [ ] **Step 1: Teste que falha.** Com os falsos e férias 22/12→05/01 (ML prazo, LI ligada): volta em 21/12 → 0 escrita; 22/12 00:05 → itens com 14 e LI bloqueada; outra volta 10 min depois → 0 escrita; 23/12 00:05 → 13; 23/12 com `ferias.ml = "modoFerias"` → 0 PUT no ML e LI conferida; `pedirDesligamento` em 26/12 e uma volta → prazo fora, LI liberada, `encerradoEm` gravado; 05/01 00:05 sem desligar → idem; **desligar no meio:** `continuar` devolve falso depois do 1º item → a rodada para e a volta seguinte tira o prazo do item já trocado; erro inesperado (cliente que lança) → `{ ok: false, motivo: "erro" }` sem lançar.
- [ ] **Step 2:** `npm run teste:ferias` → FAIL nas novas.
- [ ] **Step 3:** Implementar `rotina.js`, o parâmetro `continuar` e ligar no worker e na Saúde.
- [ ] **Step 4:** `npm run teste:ferias` e `npm run teste:saude` → ok; `node --check scripts/worker-processo.js` → sem saída.
- [ ] **Step 5:** Commit (`feat(ferias): rotina do worker`).

### Task 6: Avisos no Telegram

**Files:**
- Modify: `src/lib/telegram/avisosTipos.js` (tipo `ferias`, rótulo "Férias da loja"), `src/lib/telegram/avisos.js` (`CALCULO.ferias`, `caminhoDoAviso`: `ferias-*` → `/canais-de-venda/ferias`), `src/lib/telegram/texto.js`, `scripts/teste-telegram.js`
- Create: `src/lib/ferias/avisos.js`

**Interfaces — Produces:** `avisosDasFerias({ agora }): Promise<Array<{ chave, dados }>>`:
- `ferias-rodada:<dia>` quando `resumoDaRodada.dia === hoje`: "Férias: N anúncios com prazo de X dias, M falharam" + até 3 títulos dos que falharam; e "Loja Integrada: N produtos bloqueados, M falharam" no dia em que ligou.
- `ferias-saida:<dia>`: "Férias encerradas: prazo retirado de N anúncios, compras liberadas em M produtos, K pendentes".
- `ferias-ligar-modo:<ultimoDia>` (só `ml === "modoFerias"`, a partir das 18h da véspera de `ultimoDiaDePostagem`): "Ligue o Modo férias no painel do Mercado Livre"; `ferias-desligar-modo:<volta>` a partir das 08h de `volta`.
- `ferias-venda:<pedidoId>` uma vez por férias: a 1ª venda do ML criada depois de `ligadoEm`, com a data-limite de postagem gravada no pedido.

- [ ] **Step 1: Teste que falha** (em `teste-telegram.js`, com o Telegram falso): cada chave sai uma vez por destinatário; antes das 18h da véspera o lembrete não sai; com `ml: "prazo"` o lembrete nunca sai; texto com no máximo 4 linhas.
- [ ] **Step 2:** `npm run teste:telegram` → FAIL nas novas.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm run teste:telegram` e `npm run teste:ferias` → ok.
- [ ] **Step 5:** Commit (`feat(ferias): avisos no Telegram`).

### Task 7: A tela

**Files:**
- Create: `src/app/canais-de-venda/ferias/page.jsx`, `src/app/canais-de-venda/ferias/acoes.js`, `src/components/ferias/PainelDeFerias.jsx`, `src/components/ferias/TabelaDeFerias.jsx`, `src/components/ferias/JanelaDesligarFerias.jsx`, `src/lib/ferias/lista.js`
- Modify: `src/app/canais-de-venda/page.jsx` (cartão "Férias", ícone `Palmtree` do lucide, depois de Promoções), `src/lib/acessos/recursos.js` (`sub("tela.canaisDeVenda.ferias", "Canais de Venda › Férias", "tela.canaisDeVenda")`), `src/lib/atividades/regras.js` (`ROTULOS_DAS_ACOES`: `ferias.agendar` "Agendou férias", `ferias.desligar` "Desligou as férias"), `scripts/teste-ferias.js`, `scripts/teste-acessos.js` se listar recursos

**Interfaces — Produces:**
- `listarFeriasDoML({ pagina, porPagina, ordenar, direcao, soFalhas, busca })` e `listarFeriasDaLI({...})` → `{ total, linhas }`; `resumoDasFerias()` → `{ ferias, estado, prazoDeHoje, ml: { total, comPrazo, falhas }, li: { total, bloqueados, falhas } }`.
- Actions (`"use server"`, `exigirAcesso("tela.canaisDeVenda.ferias", "editar")`, cada uma com `registrarAtividade`): `agendarFeriasAcao(formData)`, `desligarFeriasAcao()`, `cancelarAgendamentoAcao()` (só no estado `agendada`: apaga a configuração).

**Desenho (linha-guia: o operador vê primeiro se as férias estão agendadas ou ligadas e o que cada canal faz; a ação principal é Agendar férias / Desligar agora):**

```
Férias                                                  [ Agendar férias ]
Último dia de postagem [22/12/2026]   Volta a postar em [05/01/2027]
● Agendadas · ligam em 22/12 às 00:00

Mercado Livre      (•) Prazo ajustado todo dia (i)   ( ) Pausar tudo pelo modo férias do ML ↗
                   518 anúncios · hoje 13 dias · 2 falharam
Loja Integrada     [x] Bloquear compras (i)          727 produtos bloqueados
Shopee             Em breve

[ Mercado Livre ] [ Loja Integrada ]            Só os que falharam   [100 por página] ‹ 1 2 ›
foto | título | código | prazo aplicado | prazo de antes | conferido em | situação
```

- Estado `ligada`/`saindo`: campos de data e escolhas travados (com o motivo no `title`), botão principal vira **Desligar agora** (vermelho), que abre a `JanelaDesligarFerias` ("Tirar o prazo de N anúncios e liberar as compras de M produtos?", Cancelar com o foco, Desligar). `saindo` mostra "Desfazendo: faltam N".
- Trava fechada (`ML_PUBLICACAO` ou `LI_ESCRITA`): uma linha âmbar "Escrita no Mercado Livre desligada neste ambiente".
- Opção "modo férias": link para `https://www.mercadolivre.com.br/anuncios/lista` em nova aba e a frase "O Rise avisa no Telegram para ligar e desligar".

- [ ] **Step 1: Teste que falha** (em `teste-ferias.js`): `resumoDasFerias` e as duas listas (ordenar por título, `soFalhas`, página de 25/100) sobre linhas `ZZ-FER-*`; `agendarFerias` com datas inválidas devolve o erro em português; o recurso novo existe e a função sem acesso é recusada (molde do `teste-acessos`).
- [ ] **Step 2:** `npm run teste:ferias` → FAIL nas novas.
- [ ] **Step 3:** Implementar `lista.js`, as actions, a página e os componentes (skill `frontend-design` com o Padrão visual; depois `ecc:make-interfaces-feel-better`).
- [ ] **Step 4:** `npm run teste:ferias`, `npm run teste:acessos`, `npm run teste:atividades`, `npm run lint` → ok. Conferir no navegador (1366 px): agendar para datas futuras com os canais de mentira (linhas `ZZ-FER-*` gravadas pelo `-- --manter`), abrir as duas abas, ordenar, "Só os que falharam", abrir e cancelar a janela de desligar, cancelar o agendamento. Nenhuma escrita real (travas do PC fechadas).
- [ ] **Step 5:** Commit (`feat(ferias): cartao e tela de Ferias`).

### Task 8: Medição real, documentação e fechamento

**Files:**
- Create: `scripts/ferias-medir.js` (uso: `--item=MLB... --dias=N | --tirar`, `--li=<idExterno> --bloquear | --liberar`; usa `aplicar`/`retirar` reais restritos a um id; exige as travas na linha de comando)
- Modify: `CLAUDE.md` (seção "Férias da loja (06/12/2026)", linha na tabela Estado, `npm run teste:ferias` em Rodar), a spec (o que foi medido)

- [ ] **Step 1:** Com o ok do dono para cada escrita: prazo de 3 dias num anúncio comum sem vendas e num de **catálogo** (`ML_PUBLICACAO=true` só na linha de comando), reler `sale_terms` e a garantia (tem de continuar), tirar e reler. Expected: 200 nos dois; se o de catálogo recusar, anotar o erro na spec e a rodada passa a gravar esses como "catálogo: o ML não aceita prazo" sem contar como falha (ruling no ledger).
- [ ] **Step 2:** Atualizar o CLAUDE.md e a spec.
- [ ] **Step 3:** Ritual de fim de sessão: `npm run lint`, `teste:ferias`, `teste:anuncios-ml`, `teste:li-sync`, `teste:promocoes`, `teste:telegram`, `teste:saude`, `teste:acessos`, `teste:atividades`, `teste:extracao`, `teste:coleta`, `teste:cadastros` → todos ok.
- [ ] **Step 4:** Commit (`docs(ferias): CLAUDE.md e medicao real`). Deploy só com o "sobe" do dono, até 18/12/2026; depois dele, na VPS, agendar as férias na tela com as datas do dono.
