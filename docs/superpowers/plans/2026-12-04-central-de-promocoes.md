# Central de promoções — plano de implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: superpowers:executing-plans (o dono pede execução inline, sem subagentes).
> Passos com caixa (`- [ ]`) para acompanhar.

**Objetivo:** o Rise mostra os produtos conferidos parados há mais de 90 dias com o dinheiro parado, põe cada um em
promoção na Loja e balcão (LI + Bling) ou no Mercado Livre por até 14 dias, devolve o preço sozinho e manda o relatório
de domingo no Telegram.

**Arquitetura:** a promoção é uma linha da tabela `Promocao` (uma por grupo Loja e balcão e uma por anúncio do ML); a
tela só grava a intenção, e a rotina `promocoes` do worker aplica, devolve e confere, sempre lendo antes de escrever e
anotando cada passo em `passos`. O ML é espelhado pela releitura de hora em hora. O "preço em vigor" é o único lugar
onde o preço da promoção substitui o `precoVenda`.

**Tecnologia:** Next.js (App Router, JS), Prisma 7 + Postgres, worker Node (`scripts/worker-processo.js`), APIs do ML
(`/seller-promotions` v2), da LI (`/produto_preco`) e do Bling (`/produtos`, `/pedidos/vendas`).

**Desenho:** [docs/superpowers/specs/2026-12-04-central-de-promocoes-design.md](../specs/2026-12-04-central-de-promocoes-design.md)
— quem executa lê os dois.

## Restrições globais

- JavaScript, sem TypeScript; identificadores e comentários sem acento; texto de tela com acento; comentário diz o porquê.
- Dinheiro sem espaço depois do símbolo: `emDinheiro`/`formatoDeMoeda` de `src/lib/dinheiro.js`.
- Promoção dura no máximo **14 dias**; a Loja e balcão devolve **à 00:00 de São Paulo do dia seguinte ao fim**.
- Piso: **lucro zero, sem prejuízo** por canal; os mínimos do ML (`LUCRO_MINIMO_ML` R$5, `PRECO_MINIMO_ML` R$19) **não** valem aqui.
- ML: preço da promoção **pelo menos 5% abaixo** do preço do anúncio.
- `precoVenda` do produto **nunca** é mudado por promoção; a promoção do ML **não** muda Rise, Bling nem LI.
- Só produto **conferido**, que não é Serviço (`servico`) nem Insumo (`insumo`); kit (`tipo` COMPOSICAO) fora da Loja e balcão.
- Toda escrita passa pelas travas: `bling.exigirEscrita(sku)`, `ml.exigirEscrita(codigo)`, `LI_ESCRITA`.
- Rotina que leva mais que segundos **não** entra com `await` no laço do worker (regra do deploy 168).
- Tela: padrão visual de 10 regras, tabela com `CabecalhoOrdenavel`, `NavegacaoDoTopo` + `porPaginaDaUrl` (100 por página),
  `BolhaDeAjuda`, `propsDoFundo` e `role="dialog"` nas janelas, `ConclusaoDoEnvio` no sucesso, popup de confirmação no destrutivo.
- Testes em `npm run teste:promocoes` (`scripts/teste-promocoes.js`, molde `conferir(nome, obtido, esperado)` de
  `teste-insumos.js`), com `criarMLFalso`, `criarBlingFalso`, `criarLojaIntegradaFalsa` e Postgres local; só escreve `ZZ-PROMO-*`.
- Migration nova com backup antes na VPS; deploy só com o "sobe" do dono; carga inicial da última venda na VPS só com o ok.
- Nada de envio real ao ML/LI/Bling fora do produto de teste até o dono liberar.

## Foco da revisão

1. **Devolução que falha no meio** (LI devolveu, Bling deu 500): a promoção fica `DEVOLVENDO`/`FALHOU`, nunca `ENCERRADA`,
   e a próxima volta continua só pelo passo que falta. Teste na Tarefa 5.
2. **Dono troca o `precoVenda` durante a promoção:** a devolução usa o preço novo, não o `precoAntes` velho. Teste na Tarefa 9.
3. **Duas voltas do worker ao mesmo tempo** (ou o clique em Sair durante a aplicação): uma só aplica. Teste na Tarefa 6.
4. **Promoção do ML que o ML derrubou sozinho** (preço subiu no painel): o espelho marca `ENCERRADA` e a linha deixa de
   mostrar "até dd/mm". Teste na Tarefa 8.
5. **Fim que cai na virada do horário/UTC** (promoção que termina dia 18): devolve à 00:00 de 19/12 em São Paulo, não às
   21:00 de 18/12. Teste na Tarefa 4.

---

### Tarefa 1: Medir antes de construir (LI × Bling e promoção do vendedor no ML)

O desenho (seção 11) manda medir antes. O resultado decide o caminho da LI na Tarefa 5.

**Arquivos:**
- Criar: `dados/diag/medir-promocao-li-bling.mjs` (molde de `dados/diag/teste-preco-bling-propaga.mjs`)
- Criar: `dados/diag/medir-promocao-ml.mjs`

- [ ] **Passo 1:** `medir-promocao-li-bling.mjs`, só no ZZ-TESTE-BLING: lê `/produto_preco/{idLI}` e o vínculo da loja LI
  no Bling (`/produtos/lojas?idProduto=`); grava `promocional` = cheio − 1,11 pela API da LI; faz `PATCH /produtos/{id}`
  no Bling trocando só o preço (−1,11); espera `ESPERA_MS` (padrão 15 min); relê a LI. Imprime ANTES, DEPOIS e FIM, e no
  `finally` devolve o `promocional` original e o preço do Bling.
- [ ] **Passo 2:** rodar no PC: `node dados/diag/medir-promocao-li-bling.mjs`. Anotar se o `promocional` da LI sobreviveu.
- [ ] **Passo 3:** `medir-promocao-ml.mjs --mlb=<MLB>`: lê `/seller-promotions/items/{MLB}?app_version=v2`; `POST` do
  `PRICE_DISCOUNT` com `deal_price` = preço × 0,94, `start_date` = agora + 5 min e `finish_date` = +1 dia (texto com
  `-03:00`); relê; `DELETE /seller-promotions/items/{MLB}?promotion_type=PRICE_DISCOUNT&app_version=v2`; relê o item
  (`price` igual ao de antes). Sem `--confirmo` só lê.
- [ ] **Passo 4:** pedir ao dono o MLB de um anúncio ATIVO de produto barato para o teste e o ok para rodar com
  `--confirmo` (o ZZ-TESTE-BLING está inativo no ML). Rodar e anotar: corpo aceito, resposta, formato das datas, se o
  `DELETE` devolve o preço.
- [ ] **Passo 5:** escrever o resultado no fim do desenho (nova seção "14. Medido em …") e commitar só os três arquivos:
  `git commit -m "diag: mede promocao LI x Bling e PRICE_DISCOUNT do ML" -- dados/diag/medir-promocao-*.mjs docs/superpowers/specs/2026-12-04-central-de-promocoes-design.md`

**Decide:** se o Bling apagou o `promocional` → a Tarefa 5 grava no `precoPromocional` do vínculo da loja LI no Bling
(`PATCH /produtos/lojas/{idVinculo}`), não na API da LI. Se o `DELETE` do ML não funcionar como escrito → a Tarefa 7 usa
o que a medição mostrou.

---

### Tarefa 2: Banco (Promocao, última venda, convites) e o acesso

**Arquivos:**
- Modificar: `prisma/schema.prisma` (modelo `Produto`, novo `Promocao`, novo `CampanhaML`, enums)
- Criar: `prisma/migrations/20261205_central_de_promocoes/migration.sql`
- Modificar: `src/lib/acessos/recursos.js` (recurso `tela.canaisDeVenda.promocoes`, ações ver/editar)
- Modificar: `src/lib/canaisDeVenda/catalogo.js` (cartão "Central de promoções", ícone `BadgePercent`, `recurso` acima)
- Teste: `scripts/teste-promocoes.js` (criar), `package.json` (`"teste:promocoes": "node scripts/teste-promocoes.js"`)

**Produz:**
- `Produto.ultimaVendaEm DateTime?`, `Produto.ultimaVendaCanal Canal?`
- `enum GrupoDaPromocao { LOJA_BALCAO ML }`, `enum SituacaoDaPromocao { AGENDADA APLICANDO ATIVA DEVOLVENDO ENCERRADA FALHOU CANCELADA }`,
  `enum OrigemDaPromocao { RISE ML_PAINEL }`
- `model Promocao { id, produtoId (FK Cascade), grupo, anuncioId String? (FK SetNull), mlb String?, precoPromocional Decimal(12,2),
  precoAntes Json (por lugar: { bling, li, ml }), inicio DateTime, fim DateTime, situacao, origem, tipoML String?, campanhaId String?,
  mlBancaPercentual Decimal(5,2)?, passos Json @default("{}"), tentativas Int @default(0), proximaTentativaEm DateTime?, erro String?,
  criadoPor String?, encerradoPor String?, conferidaEm DateTime?, criadoEm, atualizadoEm }` com `@@index([situacao, inicio])`, `@@index([produtoId])`
- `model CampanhaML { id String @id (id do ML), tipo, nome, inicio, fim, situacao, candidatos Json, lidoEm }` (convites da conta)
- Índices parciais SÓ no SQL (comentário no schema, como `Job_fonte_aberta`):
  `CREATE UNIQUE INDEX "Promocao_loja_aberta" ON "Promocao"("produtoId") WHERE grupo='LOJA_BALCAO' AND situacao IN ('AGENDADA','APLICANDO','ATIVA','DEVOLVENDO');`
  `CREATE UNIQUE INDEX "Promocao_anuncio_aberta" ON "Promocao"("anuncioId") WHERE grupo='ML' AND situacao IN (os mesmos);`

- [ ] **Passo 1:** teste que falha: no `teste-promocoes.js`, criar o produto `ZZ-PROMO-1` e duas `Promocao` LOJA_BALCAO
  AGENDADA → `conferir("uma loja aberta por produto", segundaRecusada, true)`; a segunda depois de a primeira virar
  ENCERRADA passa → `true`.
- [ ] **Passo 2:** `npm run teste:promocoes` → FALHA (modelo não existe).
- [ ] **Passo 3:** schema + `npx prisma migrate diff` para gerar o SQL, acrescentar os dois índices à mão, aplicar no banco
  do PC. Recurso e cartão. **Atenção:** o `migrate diff` propõe apagar os índices parciais e os da busca ampla; tirar essas linhas.
- [ ] **Passo 4:** `npm run teste:promocoes` → passa. `npm run teste:acessos` → passa (guarda estático do `src/app`).
- [ ] **Passo 5:** commit só dos arquivos da tarefa.

---

### Tarefa 3: Última venda (leitura de pedidos e carga de 12 meses do Bling)

**Arquivos:**
- Criar: `src/lib/promocoes/ultimaVenda.js`
- Modificar: `src/lib/pedidos/banco.js` (`aplicarPedidoLido`, depois da transação, como o gatilho dos insumos)
- Criar: `scripts/ultima-venda-carga-inicial.js` (`--simular` | `--confirmo`, idempotente)

**Produz:**
- `vendasDoPedido(normalizado, itensCasados) -> Array<{ produtoId, em: Date, canal }>` — pura; item de kit gera a linha do
  kit e uma por peça (`ProdutoComponente`); pedido `CANCELADO` não gera nada.
- `gravarUltimaVenda(tx, vendas) -> number` — `UPDATE "Produto" SET "ultimaVendaEm" = $em, "ultimaVendaCanal" = $canal
  WHERE id = $id AND ("ultimaVendaEm" IS NULL OR "ultimaVendaEm" < $em)` (só avança; pedido antigo relido não volta a data).

- [ ] **Passo 1:** testes que falham: `vendasDoPedido` com um item simples e um kit de 2 peças → 3 linhas com a data da venda;
  cancelado → `[]`; `gravarUltimaVenda` com data mais antiga que a gravada não muda (`conferir("não volta a data", ...)`).
- [ ] **Passo 2:** rodar → FALHA.
- [ ] **Passo 3:** implementar e chamar no `aplicarPedidoLido` (falha aqui só vai ao log; não derruba a leitura do pedido).
- [ ] **Passo 4:** script: lista `GET /pedidos/vendas?dataInicial=&dataFinal=` mês a mês dos últimos 12 meses (todas as lojas),
  lê o detalhe só de pedido não cancelado, casa item pelo `codigo` com `Produto.sku` (kit `_N` → o produto do código base,
  como o `casarItens`), guarda a maior data por produto e grava com `gravarUltimaVenda`. `--simular` imprime quantos
  produtos ganham data e os 10 mais antigos. Respeita a fila de 3 req/s do `clienteBling()`; imprime o progresso por mês.
- [ ] **Passo 5:** `npm run teste:promocoes` e `npm run teste:pedidos` → passam. Rodar `--simular` no PC e mostrar o resumo ao dono.
- [ ] **Passo 6:** commit.

---

### Tarefa 4: Regras puras (parado, piso, período, preço em vigor)

**Arquivos:**
- Criar: `src/lib/promocoes/regras.js`

**Produz (todas puras):**
- `DIAS_PARADO = 90`, `DIAS_MAXIMOS = 14`, `DESCONTO_MINIMO_ML = 0.05`
- `ehParado(produto, agora) -> boolean` — conferido, `!servico`, `!insumo`, `estoque > 0`, `ultimaVendaEm` nula ou há mais de 90 dias.
- `diasParado(produto, agora) -> number|null` (nulo = "sem venda em 12 meses")
- `dinheiroParado(produto, custo) -> number` (estoque × custo, 2 casas; custo de `custoDoProduto` em `canaisDeVenda/custo.js`)
- `pisoLojaBalcao({ custo, taxasLI, imposto }) -> { li: number, balcao: number }` — menor preço com lucro ≥ 0 em cada lugar.
- `pisoML({ custo, percentual, tarifaFixa, frete, imposto, mlBancaPercentual = 0 }) -> number` — resolve com `custosDoAnuncio`.
- `validarPromocao({ grupo, precoPromocional, precoAtual, piso, inicio, fim, agora }) -> { ok: true } | { ok: false, motivo: string }`
  — motivos com acento e valor: "prejuízo de R$1,20 no ML", "o ML exige pelo menos 5% abaixo de R$40,00", "dura mais de 14 dias".
- `fimDaPromocao(inicio) -> Date` (00:00 de São Paulo do 15º dia).
- `precoEmVigor(produto, promocaoLojaAtiva) -> number` — promoção LOJA_BALCAO `ATIVA` → `precoPromocional`; senão `precoVenda`.
  Comentário: exceção explícita à regra "preço sempre o NORMAL" do CLAUDE.md, só para o preço do PRÓPRIO produto.

- [ ] **Passo 1:** testes que falham, com valores: produto com última venda há 91 dias e estoque 3 → parado; há 90 → não;
  estoque 0 → não; servico → não. `dinheiroParado({estoque:18}, 22.9)` → `412.2`. `pisoML` de um anúncio com custo 10,
  13% de comissão, tarifa 6,25, frete 0, imposto 4% → o preço cujo lucro dá 0,00 (conferido por `custosDoAnuncio`).
  `validarPromocao` ML com 4% de desconto → recusa com o texto dos 5%. **Foco 5:** `fimDaPromocao(new Date("2026-12-04T15:00:00-03:00"))`
  → `2026-12-19T03:00:00.000Z`.
- [ ] **Passo 2:** FALHA. **Passo 3:** implementar. **Passo 4:** passa. **Passo 5:** commit.

---

### Tarefa 5: Aplicar e devolver Loja e balcão

**Arquivos:**
- Criar: `src/lib/promocoes/lojaBalcao.js`

**Consome:** `clienteBling()`, `clienteLI()` (ou o vínculo do Bling, conforme a Tarefa 1), `regras.js`.
**Produz:**
- `aplicarLojaBalcao(promocao, { bling, li, agora }) -> { situacao: "ATIVA"|"APLICANDO", passos, precoAntes }` — por
  passo (`bling`, `li`): lê o preço atual; se já está no promocional, só anota; senão grava `precoAntes[lugar]` (só se
  ainda não gravado) e escreve.
- `devolverLojaBalcao(promocao, { bling, li, agora }) -> { situacao: "ENCERRADA"|"DEVOLVENDO", passos }` — devolve o
  `precoAntes.bling` (Bling) e o `promocional` anterior (LI); passo já devolvido não é refeito.
- `conferirDevolvida(promocao, { bling, li }) -> { ok: boolean, diferencas: string[] }` (só lê).

- [ ] **Passo 1:** testes que falham com Bling e LI falsos: aplicar → Bling com o preço da promoção, LI com `promocional`
  e `cheio` intacto, `passos.bling.aplicadoEm` preenchido; aplicar de novo não faz 2ª escrita (conta chamadas do falso);
  **Foco 1:** devolver com o Bling falso respondendo 500 → LI devolvida, `situacao` "DEVOLVENDO", e a 2ª chamada só faz o
  PATCH do Bling; `conferirDevolvida` acusa o preço que ficou.
- [ ] **Passo 2:** FALHA. **Passo 3:** implementar (as duas travas antes da 1ª escrita). **Passo 4:** passa. **Passo 5:** commit.

---

### Tarefa 6: Registro, rotina do worker, conferência diária e Sair da promoção

**Arquivos:**
- Criar: `src/lib/promocoes/banco.js`, `src/lib/promocoes/rotina.js`
- Modificar: `scripts/worker-processo.js` (rotina `promocoes`, `PROMOCOES_MS = 5 * 60 * 1000`, sem `await`, uma por vez, como o `monitorLI`)
- Modificar: `src/lib/telegram/avisosTipos.js` (`promocaoFalhou`: "Promoção que falhou ao aplicar ou devolver"), `texto.js`, `avisos.js` (`avisosDevidos`)
- Modificar: `src/lib/saude/regras.js` (a rotina `promocoes` entra na lista das rotinas)

**Produz:**
- `criarPromocao({ produtoId, grupo, anuncioId, precoPromocional, inicio, fim, tipoML, campanhaId, mlBancaPercentual }, { login }) -> Promocao`
  — revalida no servidor (`validarPromocao` com o piso recalculado); recusa produto fora da regra.
- `sairDaPromocao(id, { login }) -> Promocao` — AGENDADA → CANCELADA sem tocar em nada; ATIVA → DEVOLVENDO com `fim = agora`.
- `pegarParaAplicar(agora)` / `pegarParaDevolver(agora)` — `UPDATE ... SET situacao='APLICANDO' WHERE id = (SELECT ... FOR UPDATE SKIP LOCKED)`.
- `rodarPromocoes({ bling, ml, li, agora }) -> { aplicadas, devolvidas, falhas, conferidas }` — 3 tentativas com espera de
  10 min (`proximaTentativaEm`); na 3ª, `FALHOU` + aviso `promocaoFalhou` (texto com produto, lugar e o preço que ficou).
  Uma vez por dia confere as ENCERRADA dos últimos 7 dias (`conferidaEm`).

- [ ] **Passo 1:** testes que falham: AGENDADA com início passado → ATIVA; ATIVA com fim passado → ENCERRADA; **Foco 3:**
  duas `rodarPromocoes` em `Promise.all` → o Bling falso recebe um PATCH só; `sairDaPromocao` de AGENDADA → CANCELADA e
  nenhuma chamada; 3 falhas → FALHOU e um aviso `promocaoFalhou`; conferência com o preço que não voltou → FALHOU.
- [ ] **Passo 2:** FALHA. **Passo 3:** implementar e ligar no worker. **Passo 4:** `teste:promocoes`, `teste:telegram`,
  `teste:saude` passam. **Passo 5:** commit.

---

### Tarefa 7: Aplicar e devolver no Mercado Livre

**Arquivos:**
- Modificar: `src/lib/integracoes/mercadolivre.js` (`mlDelete = (caminho, params) => chamar("DELETE", caminho, { params, tentativas: 1 })`)
- Modificar: `src/lib/canaisDeVenda/ml/cliente.js` (`delete: mlDelete`)
- Modificar: `scripts/lib/mlFalso.js` (rotas `/seller-promotions/items/{MLB}` GET, POST e DELETE, com recusa de < 5%)
- Criar: `src/lib/promocoes/ml.js`
- Modificar: `src/lib/promocoes/rotina.js` (grupo ML usa estas funções)

**Produz:**
- `corpoDaPromocaoML(promocao) -> object` — PRICE_DISCOUNT: `{ promotion_type, deal_price, start_date, finish_date }`;
  convite: mais `promotion_id` (datas no formato medido na Tarefa 1).
- `aplicarML(promocao, { ml }) -> { situacao, passos }` — lê as promoções do item; já com esta ativa, só anota; senão `POST`.
- `devolverML(promocao, { ml }) -> { situacao, passos }` — `DELETE` (ou nada, se o ML já encerrou) e relê.
- A recusa do ML com status 400 vira `FALHOU` na hora, com a mensagem dele (regra do ML não muda tentando de novo).

- [ ] **Passo 1:** testes que falham com o ML falso: corpo com as datas em `-03:00`; aplicar → o falso tem a promoção;
  devolver → sumiu e o `price` do item não mudou; 400 do falso → FALHOU já na 1ª, com a mensagem do ML.
- [ ] **Passo 2:** FALHA. **Passo 3:** implementar. **Passo 4:** `teste:promocoes` e `teste:anuncios-ml` passam. **Passo 5:** commit.

---

### Tarefa 8: Espelho do ML e convites da conta

**Arquivos:**
- Modificar: `src/lib/canaisDeVenda/ml/relerEstadoML.js` (ler as promoções dos anúncios de produto conferido)
- Criar: `src/lib/promocoes/espelhoML.js`

**Produz:**
- `espelharPromocoesDoItem(anuncio, lidas, promocoesDoRise, { agora }) -> { dadosPromocoes, criar: [], encerrar: [] }` — pura:
  `dados.promocoes = { ativas, convites, lidoEm }`; ativa sem linha do Rise → `Promocao` `origem: ML_PAINEL` ATIVA;
  linha ATIVA do Rise que o ML não traz mais → ENCERRADA.
- `lerCampanhasDaConta({ ml, agora }) -> number` — `/seller-promotions/users/{id}` uma vez por hora, grava `CampanhaML`
  com os candidatos do Rise.

- [ ] **Passo 1:** testes que falham: item com DEAL ativo sem linha → cria ML_PAINEL; **Foco 4:** linha ATIVA do Rise e o
  ML sem promoção → ENCERRADA, sem chamada de escrita; convite vira `dados.promocoes.convites` com `meli_percentage`.
- [ ] **Passo 2:** FALHA. **Passo 3:** implementar; `relerEstadosML` chama o espelho por anúncio (falha aqui não derruba a releitura).
- [ ] **Passo 4:** `teste:promocoes` e `teste:anuncios-ml` passam. **Passo 5:** commit.

---

### Tarefa 9: Preço em vigor nos lugares que leem o preço

**Arquivos:**
- Modificar: `src/lib/blingSync/campos.js` (`normalizarDoRise` usa `precoEmVigor`; o produto chega com a promoção ativa)
- Modificar: quem chama `normalizarDoRise` para trazer a promoção (`src/lib/blingSync/envio.js`, `leitura.js`)
- Modificar: `src/lib/propostas/banco.js` (`precoUnitario` sugerido pelo preço em vigor, linha ~276)
- Criar: `prisma/migrations/20261205b_preco_em_vigor_hobi/migration.sql` (a visão do Hobi de `20261120b_ia_papel_e_visoes`
  passa a `COALESCE(<promoção LOJA_BALCAO ATIVA>, p."precoVenda") AS "preco"`; o `teste:ia-isolamento` confere a migration
  igual ao gerador, então o gerador muda junto)
- Modificar: a gravação do `precoVenda` (Salvar do cadastro e edição rápida): com promoção LOJA_BALCAO ativa, `precoAntes.bling` vira o novo preço
- Modificar: `src/lib/canaisDeVenda/ml/atualizar.js` (`enviarMudancasML`: preço maior num anúncio com promoção ativa pede
  `confirmarPromocao: true`; sem ele devolve `{ ok: false, pedeConfirmacao: "Subir o preço tira o anúncio da promoção <nome>. Enviar assim?" }`)
  e o editor do ML mostra a pergunta

- [ ] **Passo 1:** testes que falham: produto em promoção → a comparação com o Bling no preço da promoção não acende o "!"
  (`teste:bling-sync`); **Foco 2:** trocar o `precoVenda` de 30 para 32 durante a promoção → `precoAntes.bling` = 32 e a
  devolução manda 32; `enviarMudancasML` com preço maior e promoção ativa sem confirmação → `pedeConfirmacao`.
- [ ] **Passo 2:** FALHA. **Passo 3:** implementar. **Passo 4:** `teste:promocoes`, `teste:bling-sync`, `teste:propostas`,
  `teste:ia-isolamento`, `teste:anuncios-ml` passam. **Passo 5:** commit.

---

### Tarefa 10: A tela — aba Produtos e janela Promoção

Só depois das Tarefas 5 a 7 (devolução e conferência existem antes de a tela poder aplicar).

**Arquivos:**
- Criar: `src/app/canais-de-venda/promocoes/page.jsx`, `src/app/canais-de-venda/promocoes/acoes.js`
- Criar: `src/components/promocoes/TabelaDePromocoes.jsx`, `JanelaPromocao.jsx`, `JanelaSairDaPromocao.jsx`
- Criar: `src/lib/promocoes/lista.js` (`listarParaCentral({ busca, parados, emPromocao, comConvite, ordenar, direcao, pagina, por }) -> { linhas, total, resumo: { dinheiroParado, parados, emPromocao, convites } }`, filtro e ordem no banco antes de paginar)

**Ações:** `criarPromocaoAcao(entrada)`, `sairDaPromocaoAcao(id)` — acesso `tela.canaisDeVenda.promocoes` em `editar`.

- [ ] **Passo 1:** teste que falha de `listarParaCentral`: filtro parados liga por padrão, ordem por "Parado (R$)" desc, 100 por página.
- [ ] **Passo 2:** FALHA. **Passo 3:** implementar a lista e a tela pelo desenho (seção 6): linha de resumo, filtros
  compactos, colunas Loja e balcão e ML com o estado ("agendada para dd/mm", "R$X até dd/mm", "falhou" em vermelho com o
  motivo no `title`, "!" quando FALHOU), ação Promoção/Sair. Janela com abas Loja e balcão | Mercado Livre: atalhos 5/10/15/20%
  e "no piso", lucro em R$ por lugar, início e fim (padrão 14 dias); no ML todos os anúncios do produto marcados, o % vale
  para todos e cada preço é editável; Aplicar desabilitado com o motivo no `title`. Usar a skill `frontend-design` com as 10 regras.
- [ ] **Passo 4:** `teste:promocoes` passa; `npm run lint`; conferir no navegador em largura de notebook com o ZZ-TESTE-BLING
  (só até gravar AGENDADA e o Sair voltar CANCELADA; aplicar de verdade é a rotina).
- [ ] **Passo 5:** commit.

---

### Tarefa 11: Aba Campanhas do ML (entrar em lote)

**Arquivos:**
- Criar: `src/components/promocoes/AbaCampanhasML.jsx`, `src/components/promocoes/JanelaCampanha.jsx`
- Modificar: `src/app/canais-de-venda/promocoes/acoes.js` (`entrarNaCampanhaAcao(campanhaId, anuncios: Array<{ anuncioId, preco }>)`)
- Modificar: `src/lib/promocoes/banco.js` (`entrarNaCampanha(...)` cria uma `Promocao` ML por anúncio, com `tipoML`, `campanhaId`, `mlBancaPercentual`)

- [ ] **Passo 1:** teste que falha: anúncio que daria prejuízo com o que o ML banca → recusado no servidor mesmo marcado; os outros viram AGENDADA.
- [ ] **Passo 2:** FALHA. **Passo 3:** implementar (lista de `CampanhaML`, janela com os candidatos, prejuízo desmarcado e
  desabilitado com o motivo, "Entrar com os marcados", `ConclusaoDoEnvio` ao gravar).
- [ ] **Passo 4:** passa; conferir na tela. **Passo 5:** commit.

---

### Tarefa 12: Preço riscado na lista de Produtos e no cadastro

**Arquivos:**
- Modificar: `src/components/produtos/LinhaProduto.jsx`, `src/components/produtos/FormularioProduto.jsx`
- Modificar: a consulta da lista e do cadastro para trazer a promoção ATIVA (LOJA_BALCAO e ML) de cada produto da página

- [ ] **Passo 1:** Loja e balcão ativa: `precoVenda` riscado e o preço da promoção embaixo com "até dd/mm"; ML ativa: linha
  pequena "ML: R$X até dd/mm" sem riscar. O campo de preço do cadastro continua editável.
- [ ] **Passo 2:** conferir no navegador com uma promoção ATIVA gravada à mão no ZZ-PROMO-1 do banco do PC; apagar depois.
- [ ] **Passo 3:** `npm run lint`; commit.

---

### Tarefa 13: Relatório de domingo no Telegram

**Arquivos:**
- Modificar: `src/lib/telegram/avisosTipos.js` (`produtosParados`: "Produtos parados há mais de 90 dias (domingo 20h)")
- Modificar: `src/lib/telegram/avisos.js` (`deveMandarParados({ agora, jaMandadoNoDomingo }) -> boolean`; `relatorioDeParados({ agora }) -> { texto, botao }`)
- Modificar: `src/lib/telegram/texto.js`

- [ ] **Passo 1:** testes que falham: domingo 19:59 SP → não; 20:00 → sim; já mandado neste domingo → não; segunda 08:00
  sem ter mandado no domingo → sim; terça → não. Texto: total e R$ parado, novos na semana, os 10 de maior R$ (código,
  nome, dias, R$, "✉" com convite), os que terminaram promoção sem venda, link para `/canais-de-venda/promocoes`, valores
  por `emDinheiro`.
- [ ] **Passo 2:** FALHA. **Passo 3:** implementar (chave do aviso com a data do domingo). **Passo 4:** `teste:telegram` e
  `teste:promocoes` passam. **Passo 5:** commit.

---

### Tarefa 14: Fechamento

- [ ] **Passo 1:** CLAUDE.md: linha na tabela de Estado (Canais de Venda), seção "Central de promoções (04/12/2026)" com o
  que foi medido na Tarefa 1, o preço em vigor e a regra "promoção nunca muda o `precoVenda`", e `teste:promocoes` em "Rodar".
- [ ] **Passo 2:** ritual de fim de sessão: `npm run lint` e os testes do ritual mais `teste:promocoes`, `teste:pedidos`,
  `teste:bling-sync`, `teste:anuncios-ml`, `teste:telegram`.
- [ ] **Passo 3:** commit; avisar o dono do que falta dele: rodar a carga inicial na VPS (`--simular` e depois `--confirmo`)
  e o "sobe".
