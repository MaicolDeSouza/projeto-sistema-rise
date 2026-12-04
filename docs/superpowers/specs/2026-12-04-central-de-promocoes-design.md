# Central de promoções — desenho

Data: 04/12/2026. Pedido do dono: "futuramente iremos fazer uma análise dos produtos que estão parados há mais de 3
meses e podemos usar essa feature de promoções do Mercado Livre para gerar vendas de produtos parados", com uma tela só
de promoções em Canais de Venda, "pois o produto que ficar parado está no Rise" e dali ele vai aos marketplaces e à
Loja Integrada.

## 1. Intenção

A 4hobby tem dinheiro parado em produto que não vende. O Rise passa a mostrar **quais produtos estão parados há mais de
90 dias e quanto dinheiro está parado neles**, e deixa o dono **pôr esses produtos em promoção** de uma tela só, sem
abrir o painel do ML nem o da Loja Integrada. A promoção dura no máximo 14 dias e **o preço volta sozinho** no fim.

Duas promoções diferentes, que não se misturam:

- **Loja e balcão:** a Loja Integrada e a venda no balcão (pedido de venda do Bling) andam juntas. Quem compra na loja
  física paga o mesmo preço que o site mostra.
- **Mercado Livre:** à parte. Uma promoção do ML (12.12, Venda Mais, desconto do vendedor) **não muda** o preço no Rise,
  no Bling nem na Loja Integrada.

## 2. Decisões do dono (não se reabrem)

- Uma **Central de promoções única**, como cartão em Canais de Venda (Opção 2 do dono). A Shopee e outros marketplaces
  entram depois como mais um canal dentro dela.
- Piso de lucro da promoção: **lucro zero, sem prejuízo** (o piso de R$5 do preço do ML não vale na promoção).
- Pode ler o **histórico de vendas do Bling**.
- **Relatório semanal no Telegram todo domingo** com os produtos parados há mais de 90 dias.
- **Loja Integrada com o mesmo padrão do ML: 14 dias.**
- O desconto da Loja Integrada vale **também no balcão**. A venda do balcão é feita "No Bling, pelo pedido de venda".
  Solução escolhida (Opção 1): **o Rise troca o preço do produto no Bling durante a promoção e devolve no fim.** Medido
  em 04/12/2026 no ZZ-TESTE-BLING: `PATCH /produtos/{id} {preco}` deu 200 e **não mexeu** nos vínculos das lojas
  (`/produtos/lojas`, LI e Rise_ML) nem no item do ML; o preço voltou ao original.
- No Rise, o produto em promoção mostra **o preço atual riscado e o preço da promoção embaixo**.
- **A Loja Integrada anda sempre junto com o balcão; o Mercado Livre à parte.**
- Promoção do ML (ex.: 12.12) **independente**: não muda o preço no Rise, no Bling nem na LI.
- Caminho de construção: **Opção 1** (a promoção é um registro no Rise, e o ML é espelhado), "Pode seguir".

## 3. Objetivos, o que fica de fora e o que seria fracasso

**Objetivos**
1. Saber, para cada produto conferido, **a data da última venda** em qualquer canal, e marcar o **parado** (mais de 90
   dias sem venda e estoque acima de 0) com o **dinheiro parado** (estoque × custo).
2. Uma tela, **Central de promoções**, com a lista dos produtos e o estado das promoções de cada canal.
3. Pôr um produto em promoção **Loja e balcão** (LI + Bling) ou **Mercado Livre** (um ou mais anúncios), com início,
   fim (até 14 dias) e preço, sem passar do piso de lucro zero.
4. Aceitar **convites de campanha do ML** em lote, pulando os anúncios que dariam prejuízo.
5. **Devolver o preço** sozinho no fim, e na hora pelo botão **Sair da promoção**.
6. **Espelhar o ML:** o que for feito direto no painel do ML aparece na Central.
7. **Relatório de domingo** no Telegram.

**Fora desta entrega**
- Shopee (entra como coluna e aba quando houver integração).
- Renovar promoção sozinha. Terminou sem venda, o produto volta ao relatório marcado e o dono decide.
- Sugerir o preço da promoção por IA ou por concorrente. A tela sugere só pelo piso e por percentuais fixos.
- Promoção de kit na Loja e balcão (o kit tem preço próprio no Bling; fica para depois).
- Cupom da LI, frete grátis promocional, "leve 3 pague 2".
- Produto que não é conferido e anúncio antigo do ML fora do Rise (o dono: "Anúncios antigos não há necessidade").

**Seria fracasso, mesmo funcionando**
- **Um preço que não volta.** A promoção terminou e o Bling, a LI ou o ML ficaram com o preço baixo, sem ninguém saber.
- Uma promoção do ML mudar o preço no Rise, no Bling ou na LI.
- A promoção acender o "!" do Bling, o "!" do ML publicado ou mudar o `precoVenda` do produto.
- Vender abaixo do custo por causa de uma promoção que o Rise criou.
- O "Enviar mudanças" do ML subir o preço e **derrubar sem aviso** uma promoção ativa do ML.
- O relatório de domingo sair duas vezes, ou não sair e ninguém perceber.

## 4. Caminhos considerados

1. **A promoção é um registro no Rise, e o ML é espelhado** (escolhido). Tabela própria com o que foi aplicado em cada
   lugar; o worker aplica, devolve e confere; a releitura de hora em hora do ML lê também as promoções. Ganha histórico,
   desfazer confiável, relatório e tela rápida. Custo: mais peças.
2. **Só campos no Produto e o ML lido ao abrir a tela.** Descartado: perde o histórico, a tela consulta ~220 anúncios no
   ML a cada abertura, e sem saber o que foi aplicado onde, desfazer depois de uma falha no meio fica frágil.
3. **O Rise só mostra; as ações ficam nos painéis do ML e da LI.** Descartado: não resolve o balcão, que foi o problema
   levantado pelo dono.

## 5. Última venda e "parado"

- **Campo novo no Produto:** `ultimaVendaEm` (data) e `ultimaVendaCanal`. Gravado pela leitura de pedidos
  (`aplicarPedidoLido`) a cada pedido com item casado ao produto. Kit vendido conta como venda **das peças** e do próprio
  kit (o pedido já sabe as peças).
- **Carga inicial, uma vez:** os pedidos do Rise só existem desde 01/11/2026. Um script de uso único lê os pedidos de
  venda do Bling dos **últimos 12 meses** (todas as lojas: o Bling recebe ML e LI) e grava a última venda de cada
  produto pelo código. Simular antes, gravar com `--confirmo`, na VPS só com o ok do dono. Produto sem venda em 12
  meses fica com `ultimaVendaEm` nulo e conta como **"sem venda em 12 meses"**.
- **Parado:** conferido, não é Serviço nem Insumo, estoque acima de 0 e `ultimaVendaEm` há mais de 90 dias (ou nula).
- **Dinheiro parado:** estoque × custo do produto (o mesmo custo que o lucro usa: fornecedor padrão, rascunho do Bling,
  cadastro, peças).
- **Desde quando:** "parado há N dias" conta da última venda; sem venda, "sem venda em 12 meses".

## 6. A tela

Cartão **"Central de promoções"** em Canais de Venda, endereço `/canais-de-venda/promocoes`. Acesso próprio no catálogo
de Acessos (ver / editar), separado do Publicar do ML.

Nesta tela o operador precisa ver primeiro **quanto dinheiro está parado e em quais produtos**, e a ação principal é
**pôr em promoção**.

```
Central de promoções                                   [Produtos] [Campanhas do ML]
R$18.420,00 parados em 64 produtos  ·  7 em promoção  ·  ✉ 12 convites do ML

[busca]  [Parados +90 dias ✓] [Em promoção] [Com convite ML]       100 por página  « ‹ 1 › »
Foto | Produto              | Última venda | Estoque | Parado (R$) | Loja e balcão     | ML               | ⋮
 □   | 100106 Sensor ...    | há 142 dias  | 18      | R$412,20    | —                 | ✉ convite 12.12  | Promoção
 □   | 120608 Relé ...      | há 97 dias   | 6       | R$88,80     | R$19,90 até 18/12 | R$22,90 até 18/12| Sair
```

**Aba Produtos**
- Lista dos produtos conferidos, com os filtros compactos no topo: **Parados +90 dias** (ligado ao abrir), **Em
  promoção**, **Com convite ML**, e a busca. 100 por página, cabeçalho que ordena (Última venda, Estoque, Parado).
- Colunas por canal: **Loja e balcão** e **ML**. Cada célula mostra o estado: nada, "✉ convite" (ML), "agendada para
  dd/mm", "R$X até dd/mm" (ativa), "falhou" em vermelho com o motivo no `title`.
- Ação da linha: **Promoção** abre a janela; com promoção ativa ou agendada, **Sair da promoção**.

**Janela "Promoção" (por produto), com abas Loja e balcão | Mercado Livre**
- **Loja e balcão:** preço da tabela, custo, **preço da promoção** (com atalhos 5%, 10%, 15%, 20% e "no piso"), lucro
  em R$ na LI e no balcão, início (hoje ou uma data) e fim (até 14 dias depois do início; o padrão é 14 dias).
- **Mercado Livre:** os anúncios publicados do produto, **o de 1 unidade e os kits, todos marcados** (pedido do dono em
  04/12/2026: a promoção vale para a unidade e para os kits; desmarcar um é exceção). O % de desconto digitado vale para
  todos, e cada anúncio mostra o preço atual, o preço da promoção (editável um a um), o lucro em R$ no ML com a comissão e o frete do anúncio, e o convite aberto quando
  houver (com o % que o ML banca). Mesmo início e fim (até 14 dias).
- Preço abaixo do piso: o botão **Aplicar** fica desabilitado com o motivo ("prejuízo de R$1,20 no ML") no `title`.
- ML: o preço da promoção precisa ser pelo menos **5% abaixo** do preço do anúncio (regra do ML); a tela avisa antes.

**Aba Campanhas do ML**
- Os convites da conta (`/seller-promotions/users/{id}`): nome, tipo, período, e quantos anúncios do Rise são
  candidatos.
- Ao abrir uma campanha: os anúncios candidatos com o preço que o ML sugere (ou o mínimo e o máximo do DEAL), o lucro
  em R$ nesse preço com o que o ML banca, e uma caixa por anúncio. Os que dariam prejuízo vêm **desmarcados e
  desabilitados** com o motivo. **Entrar com os marcados** grava as promoções e o worker envia.

**Na lista de Produtos e no cadastro**
- Promoção Loja e balcão ativa: o preço de venda aparece **riscado** e o preço da promoção embaixo, com "até dd/mm".
- Promoção do ML ativa: só uma linha pequena "ML: R$X até dd/mm", **sem riscar** o preço.

## 7. Como a promoção é aplicada e devolvida

### 7.1 O registro

Tabela nova `Promocao`:
- produto, **grupo** (`LOJA_BALCAO` ou `ML`), para o ML o anúncio (`anuncioId` e o MLB; uma linha por anúncio),
- `precoPromocional`, `precoAntes` (o preço de cada lugar lido **na hora de aplicar**, para devolver exatamente ele),
- `inicio`, `fim`, **situação** (`AGENDADA`, `APLICANDO`, `ATIVA`, `DEVOLVENDO`, `ENCERRADA`, `FALHOU`, `CANCELADA`),
- `origem` (`RISE` ou `ML_PAINEL` para a vista pelo espelho), tipo do ML (`PRICE_DISCOUNT`, `DEAL`, `SMART`,
  `PRICE_MATCHING`…), id da campanha,
- **o que foi feito em cada lugar** (`passos` em JSON: `{ li: { aplicadoEm, devolvidoEm, erro }, bling: {...}, ml: {...} }`),
- quem criou, quando, e quem encerrou.

Um produto tem no máximo **uma** promoção Loja e balcão aberta e uma por anúncio do ML aberta (índice parcial no banco,
como o `Job_fonte_aberta`).

### 7.2 Loja e balcão

- **Loja Integrada:** grava o campo **promocional** de `/produto_preco/{id}` (o `cheio` nunca é tocado), assim o site
  mostra "de/por". Devolve com o `promocional` que estava antes (normalmente nulo).
- **Bling:** `PATCH /produtos/{id} {preco: precoPromocional}`; devolve com `precoAntes`. É o preço que o pedido de venda
  do balcão puxa.
- **Rise:** o `precoVenda` **nunca muda** e continua editável. O Rise ganha o conceito de **preço em vigor** (a
  promoção Loja e balcão ativa, ou o `precoVenda`), usado por:
  - a lista e o cadastro (riscado + promoção);
  - **Propostas para cliente** e o **chat da loja (o Hobi)**, que hoje citam o `precoVenda`;
  - o lucro estimado dos pedidos da LI e do Bling (já usa o preço pago, então nada muda lá).
- **O "!" do Bling não acende** por causa da promoção: a comparação de `preco` (`campos.js`) compara o Bling com o
  **preço em vigor**. O Sincronizar do Bling durante a promoção envia o preço em vigor.
- **Trocar o `precoVenda` durante a promoção** (cadastro ou edição rápida): grava a tabela no Rise e o `precoAntes` da
  promoção passa a ser o novo, para a devolução já usar ele. O Bling e a LI continuam no preço da promoção.
- Kit (composição) não entra na Loja e balcão nesta entrega.

### 7.3 Mercado Livre

- **Desconto do vendedor:** `POST /seller-promotions/items/{MLB}?app_version=v2` com `PRICE_DISCOUNT`, `deal_price`,
  `start_date`, `finish_date` (até 14 dias).
- **Convite de campanha:** o mesmo endpoint com o `promotion_type` e o id da campanha e o preço dentro da faixa do
  convite.
- **Devolver:** `DELETE` da promoção do item (o preço do anúncio volta sozinho; o Rise não muda o `price`).
- O preço do anúncio **não é mudado** pelo Rise para fazer promoção. Nada no Rise, no Bling nem na LI muda.
- **Enviar mudanças / Sincronizar do ML:** antes de enviar um preço **maior** num anúncio com promoção ativa, pergunta
  ("Subir o preço tira o anúncio da promoção 12.12. Enviar assim?"), porque o ML derruba o desconto quando o preço sobe.

### 7.4 O worker

Rotina nova `promocoes`, **a cada 5 minutos**, fora do `await` do laço principal se passar de segundos (regra do
deploy 168):
1. `AGENDADA` com `inicio` chegado → aplica (situação `APLICANDO` antes de escrever, para duas voltas nunca aplicarem a
   mesma).
2. `ATIVA` com `fim` passado → devolve. **A devolução da Loja e balcão é no dia 15, à 00:00 de São Paulo** (fim = início
   + 14 dias). O ML encerra sozinho no `finish_date`; o Rise só confere e marca `ENCERRADA`.
3. Cada passo **lê antes de escrever** (repetir continua de onde parou) e anota em `passos`.
4. Falha: 3 tentativas com espera; depois `FALHOU`, **aviso no Telegram** (tipo novo `promocaoFalhou`) e **"!"** na
   linha da Central. A falha na devolução é a mais grave: o aviso diz o preço que ficou e onde.
5. **Conferência diária** (uma vez por dia): as `ENCERRADA` dos últimos 7 dias têm o preço de volta no Bling e na LI?
   Se não, `FALHOU` com aviso. É a defesa contra "o preço que não volta".

As escritas passam pelas travas de sempre (`exigirEscrita` do Bling e do ML, `LI_ESCRITA`).

### 7.5 Sair da promoção (desfazer)

Botão em toda promoção agendada ou ativa. Agendada: vira `CANCELADA` sem tocar em nada. Ativa: devolve na hora pelo
mesmo caminho do fim. Popup listando produto, grupo e preço que volta (destrutivo por último).

### 7.6 Espelho do ML

A releitura de hora em hora (`relerEstadosML`) passa a ler também `/seller-promotions/items/{MLB}` dos anúncios do Rise
de produto conferido e grava no anúncio (`dados.promocoes`: as ativas e os convites). Promoção ativa que o Rise não
criou vira uma linha `Promocao` com `origem: ML_PAINEL`, para a Central e a lista mostrarem. Convites da conta são lidos
uma vez por hora e guardados, para a aba Campanhas abrir sem esperar o ML.

## 8. Piso de lucro

- **Lucro zero, sem prejuízo:** o preço da promoção precisa cobrir o custo total.
- **Loja Integrada:** custo + taxas da LI (as mesmas Taxas do pedido) + imposto.
- **Balcão:** custo + imposto.
- **ML:** custo + comissão + tarifa + frete + imposto do anúncio (`custosDoAnuncio`), **menos a parte que o ML banca**
  no convite (`meli_percentage`). O piso de R$5 e o mínimo de R$19 do preço do ML **não valem** aqui; o ML pode ainda
  recusar, e a recusa aparece com o motivo dele.
- A tela calcula na hora; o servidor recusa igual (nunca confiar só no botão desabilitado).

## 9. Relatório de domingo no Telegram

- Tipo novo de aviso `produtosParados`, ligado por padrão, para quem tem o Telegram vinculado e o aviso ligado.
- **Domingo às 20h** de São Paulo (pedido do dono em 04/12/2026), **uma vez por domingo** (chave com a data); se o worker estava parado, sai na primeira
  volta depois, ainda no domingo ou na segunda.
- Conteúdo: total de produtos e de dinheiro parado; **novos nesta semana** (passaram dos 90 dias); os **10 de maior
  dinheiro parado** (código, nome, dias, R$, ✉ quando há convite do ML); os que **terminaram promoção sem venda**; link
  para a Central.
- Valor sem espaço depois do símbolo (`emDinheiro`).

## 10. Restrições

- JavaScript, texto da tela com acento, código sem acento, comentário explica o porquê.
- Padrão visual (10 regras), tabela com filtro e 100 por página, `BolhaDeAjuda` para explicação, `ConclusaoDoEnvio` no
  sucesso do envio, `propsDoFundo` nas janelas, `role` nos popups.
- Toda ação com desfazer (Sair da promoção).
- Testes novos num `teste:promocoes` (ML, LI e Bling falsos, Postgres local, só escreve ZZ-PROMO-*).
- Migration com backup antes na VPS; deploy só com o "sobe" do dono; carga inicial da última venda só com o ok.
- Preço de comparação continua o NORMAL (regra do CLAUDE.md): a promoção do Rise é exceção explícita só no **preço em
  vigor** do próprio produto, dito no comentário.

## 11. Medir antes de ligar (achados da revisão do desenho)

- **O Bling pode sobrescrever o promocional da LI.** O preço da LI segue pelo Bling (o vínculo da loja LI tem `preco` e
  `precoPromocional` próprios). Se a integração do Bling empurrar o vínculo para a LI, o `promocional` gravado pela API
  da LI some na próxima sincronia. **Primeira tarefa do plano:** no ZZ-TESTE-BLING, gravar o promocional na LI, mexer no
  produto no Bling e reler a LI depois. Se o Bling apagar, a promoção da LI passa a ser gravada no **`precoPromocional`
  do vínculo da loja LI no Bling** (e devolvida lá). Chamada minha; não muda o que o dono vê.
- **O preço do ML com promoção do vendedor:** medir num anúncio de teste o `POST` e o `DELETE` de `PRICE_DISCOUNT`
  antes de liberar a tela (só lemos até aqui). O ML pode exigir que o item esteja ativo e com vendas recentes.
- **Datas de início e fim no ML** são em horário de Brasília com fuso no texto; o fim do dia 14 deve bater com a
  devolução da Loja e balcão.

## 12. Chamadas minhas (o dono confere)

- Promoção do ML é **por anúncio**; a unidade e os kits vêm todos marcados (decisão do dono em 04/12/2026), com o mesmo
  % de desconto e o preço de cada um editável.
- **Preço em vigor** vale também para Propostas e para o Hobi (senão o cliente vê no site um preço e recebe outro).
- A promoção do **kit** não entra na Loja e balcão nesta entrega.
- O relatório de domingo sai **às 20h** (decisão do dono em 04/12/2026), e só fala dos **conferidos**.
- A Central abre com o filtro **Parados +90 dias** ligado.
- O worker confere uma vez por dia se o preço voltou mesmo, nos 7 dias seguintes ao fim.

## 13. O que fica para quem constrói

- Nomes de arquivos e funções, a divisão em `src/lib/promocoes/`, e o formato exato de `passos`.
- Onde guardar os convites da conta (tabela própria ou JSON).
- A ordem das tarefas do plano, desde que a **devolução e a conferência diária** venham antes de a tela poder aplicar
  uma promoção de verdade.
- O texto exato do relatório de domingo, dentro do conteúdo da seção 9.
