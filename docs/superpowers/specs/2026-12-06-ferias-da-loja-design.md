# Férias da loja: prazo diário no Mercado Livre e bloqueio na Loja Integrada (design)

Data: 06/12/2026. Pedido do dono: férias de 23/12/2026 a 02/01/2027, ninguém posta. Em vez do modo férias do ML (pausa
tudo), manter os anúncios ativos com o prazo de disponibilidade ajustado a cada dia, para toda venda cair para postagem
no dia da volta.

## Por quê

- Pausar zera as vendas por 11 dias (ritmo atual: ~7 vendas e ~R$470 por dia no ML) e tira os anúncios da busca.
- Com o prazo de disponibilidade (`MANUFACTURING_TIME`) o anúncio segue ativo, o comprador vê a data certa e o aviso
  "As datas de entrega incluem os N dias necessários para deixar o produto pronto", e o prazo de postagem da venda já
  nasce para depois da volta: sem atraso, sem efeito na reputação.

## O que foi medido (06/12/2026, MLB1899163327, anúncio sem vendas)

- `PUT /items/{id}` com `sale_terms: [{ id: "MANUFACTURING_TIME", value_name: "13 dias" }]` → 200 em anúncio publicado.
- **Dias corridos, contados do dia da venda; fim de semana vai para o dia útil seguinte.** Posto num domingo 06/12:
  13 dias → corte de postagem 21/12 14:30 (19/12 é sábado); 5 dias → corte 11/12 (sexta).
- O app do comprador mostra a data nova em menos de 2 min; a consulta `/items/{id}/shipping_options` leva de 2 a 4 min.
- Tirar: `value_id: null, value_name: null` → 200, anúncio sem prazo.
- Conta: 518 anúncios ativos, 159 de catálogo, 0 no Full, sem Flex.

**Medido em 07/12/2026 (só leitura):** a leitura em lote `/items/bulk` só devolve o corpo quando cada campo de
`attributes` leva o prefixo `body.` (`body.id,body.sale_terms`); sem ele vem só o `id`. `GET /items?ids=` deu 403
`ResourceDeprecated`. Candidatos ao teste real: MLB1909553964 (comum, 0 vendas) e MLB2194675985 (catálogo, 0 vendas).

**Medido em 08/12/2026 (escrita real, com o ok do dono, trava só na linha de comando):** `PUT /items/{id}` com
`MANUFACTURING_TIME` "3 dias" deu 200 no MLB1909553964 (comum) e no MLB2194675985 (**catálogo: o ML aceita o prazo**); a
releitura trouxe o termo e a garantia (`WARRANTY_TYPE`/`WARRANTY_TIME`) igual. Tirar (`value_id` e `value_name` nulos) deu
200 nos dois e o termo sumiu. Os dois anúncios seguiram `active`. Nada a mudar na rotina.

**Não medido:** a data-limite de postagem (`sla`) de uma venda real com prazo: fica para a 1ª venda das férias (aviso no
Telegram).

## Como funciona

- **Dois campos:** "Último dia de postagem" (22/12/2026) e "Volta a postar em" (05/01/2027, segunda).
- **Liga sozinho** à 00:00 (São Paulo) do dia seguinte ao último dia de postagem (23/12 não: 22/12 ainda é postado, então
  a venda de 22/12 em diante já precisa do prazo → liga em 22/12 00:00).
- **Prazo do dia D = dias corridos de D até a volta** (22/12 → 14 dias; 23/12 → 13; … 04/01 → 1). Uma vez por dia, logo
  depois da meia-noite, o worker troca o prazo de todos os anúncios ativos da conta.
- **No dia da volta (05/01 00:00) o prazo sai** de todos e a rotina se desliga.
- **Todos os anúncios ATIVOS da conta**, lidos do ML (`/users/{id}/items/search`), não só os do Rise: os antigos
  (ML_4h) também vendem. Anúncio pausado fica como está; o que for ativado no meio das férias entra na volta seguinte.
- **Anúncio que já tinha prazo próprio** antes das férias: o Rise guarda o valor e, durante as férias, usa o maior dos
  dois; na volta devolve o valor original, não zero.

## Proteções

1. **Envio do Rise durante as férias leva o prazo de férias.** Publicar, Sincronizar e Enviar mudanças montam os termos
   de venda com o maior entre o prazo do rascunho e o de férias do dia (`termosDeVenda` / `termosParaAtualizar`). Sem
   isso um Sincronizar devolveria o anúncio à pronta entrega com ninguém para postar.
2. **O "!" de prazo fica apagado** enquanto as férias estão ligadas (a diferença é esperada em todos).
3. **Conferência:** depois de trocar, o Rise relê o prazo gravado no anúncio (`sale_terms`, não a consulta de entrega).
   O que falhou é tentado de novo na mesma rodada e na hora seguinte.
4. **Telegram:** um aviso por dia com "N anúncios com prazo de X dias, M falharam" (lista dos que falharam); na volta,
   "prazo retirado de N anúncios, M pendentes". A 1ª venda com prazo de férias avisa com a data-limite que o ML deu.
5. **Ritmo:** as trocas saem devagar (~3 por segundo no máximo, pausa no 429), fora do laço do worker (sem `await`,
   uma rodada por vez), como a conferência da Loja Integrada.
6. **Travas:** as mesmas do Publicar (`ML_PUBLICACAO`); com a trava fechada a rotina não roda e a tela diz por quê.

## Tela

Cartão **"Férias"** em Canais de Venda (`/canais-de-venda/ferias`), um só para a loja inteira (decisão do dono em
06/12/2026), acesso de quem publica no ML.

- Linha-guia: o operador vê primeiro se as férias estão agendadas ou ligadas e o que cada canal faz; a ação principal
  é Agendar férias / Desligar agora.
- Topo: "Último dia de postagem" e "Volta a postar em", o estado e o botão principal.
- Uma linha por canal, com a escolha e o estado de cada um:
  - **Mercado Livre:** "Prazo ajustado todo dia" (padrão; bolha "i": "O prazo de entrega dos anúncios é ajustado todo
    dia para a postagem cair na sua volta") ou "Pausar tudo pelo modo férias do ML".
  - **Loja Integrada:** "Bloquear compras" (ligado/desligado).
  - **Shopee:** "Em breve" (linha apagada).
- **Desligar agora** é o desfazer, para todos os canais: tira o prazo do ML (devolve o original de quem tinha) e
  libera as compras na LI, com pop-up de confirmação dizendo quantos anúncios e produtos. Serve para a volta antecipada.
- Abas "Mercado Livre" e "Loja Integrada" com a tabela do canal (padrão do Rise: cabeçalho com filtro e ordenação, 100
  por página): foto, título, código, o que foi aplicado, conferido em, situação (ok / falhou, com o motivo). Filtro
  "Só os que falharam".
- Cada agendar, desligar e rodada entra no Registro de atividades.

## Mercado Livre: "Pausar tudo pelo modo férias do ML"

O botão "Modo férias" do painel do ML (Anúncios) **não tem chamada na API** (06/12/2026: nada na documentação; 9
caminhos sondados na conta, nenhum existe). Decisão do dono: o Rise não imita a pausa anúncio a anúncio; a opção é um
**atalho**: o cartão mostra o link para a tela de Anúncios do painel do ML e o Telegram lembra o dono de ligar (na
véspera do início, 18h) e de desligar (no dia da volta, 08h). Com essa opção o prazo diário não roda.

## Loja Integrada: bloquear compras

O dono não quer prazo na LI: "mesmo com informativo o pessoal acaba comprando". A API não tem "fechar a loja"; o
bloqueio é por produto, em todos os produtos ATIVOS da loja (727 em 06/12/2026, lidos da LI, não só os do Rise):

- **`sob_consulta: true` no `/produto_preco/{id}`** (o corpo inteiro do GET, só com essa chave trocada): a página
  continua na loja e no Google, sem botão de comprar. Na volta, `sob_consulta` volta ao valor guardado.
- Liga e desliga nos mesmos instantes do ML (22/12 00:00 e 05/01 00:00), uma vez; a cada hora o Rise confere e refaz
  o que tiver sido desfeito (o Bling manda preço à LI).
- O Sincronizar e o preço da LI pelo Rise (`gravarPreco`, promoções) mantêm `sob_consulta: true` durante as férias.
- **Medido em 06/12/2026 no 180905 (id 201817573), com o ok do dono, 6 segundos:** `PUT` com `sob_consulta: true` → 200;
  em 5 s a página pública perdeu o botão de comprar e o preço, e o endereço do carrinho
  (`/carrinho/produto/{id}/adicionar`) respondeu "Não é possível comprar produtos que estão sob consulta". Devolvido com
  `sob_consulta: false` → 200, botão e preço de volta. O `promocional` "0.0000" voltou `null` (sem promoção nos dois).
  O plano B (`ativo: false`) não é necessário.
- **Não medido:** se o envio de preço do Bling à LI desfaz o `sob_consulta` (por isso a conferência de hora em hora).

## Shopee (quando a integração existir)

Entra como mais uma linha do cartão. Pesquisa de 06/12/2026, só fontes de terceiros: a API tem o modo férias da loja
inteira (`v2.shop.set_shop_holiday_mode`, ninguém compra) e o prazo de envio por anúncio (sob encomenda, 2 a 15 dias
num guia). O provável é o modo férias; confirmar na documentação oficial na época.

## Dados

- `ConfigCanal.ferias Json?` no canal MERCADO_LIVRE: `{ ultimoDiaDePostagem, volta, estado, ligadoEm, encerradoEm,
  ultimaRodadaEm, prazoDaUltimaRodada }`.
- Tabela `FeriasDoAnuncioML`: `itemId` (único), `titulo`, `prazoOriginal Int?`, `prazoAplicado Int?`, `conferidoEm`,
  `erro`, `tentativas`. Apagada ao agendar férias novas.
- Tabela `FeriasDoProdutoLI`: `idExterno` (único), `sku`, `nome`, `sobConsultaOriginal Boolean`, `bloqueado Boolean`,
  `conferidoEm`, `erro`, `tentativas`. Apagada ao agendar férias novas.
- A configuração (datas, estado, escolha de cada canal) mora numa linha só: `ConfigCanal.ferias` do MERCADO_LIVRE
  guarda também `{ ml: "prazo" | "modoFerias", li: true | false }`.
- Rotina `feriasML` no worker e linha "Férias do Mercado Livre" na Saúde.

## Fora desta entrega

- O botão "Já tenho o produto" / adiantar envio (assunto anterior, parado esperando o print do painel).
- Refinar o fim (tirar o prazo já na sexta 02/01 depois do corte, em vez de 05/01 00:00).

## O que seria um fracasso

- Uma venda com postagem vencendo entre 23/12 e 04/01.
- Anúncio que continua com prazo depois da volta sem ninguém saber.
- Anúncio que tinha prazo próprio e volta zerado.
- A rotina prender o worker (pedidos lidos com atraso, healthcheck caindo).

## Antes de 22/12

1. Deploy até 18/12 (sexta), para sobrar tempo de teste.
2. Teste real em 2 anúncios (um comum, um de catálogo): ligar, conferir, desligar.
3. Dono: postar tudo o que estiver pago até 22/12, zerar perguntas e reclamações.
