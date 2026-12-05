# Folha de separação (da venda à embalagem, parte 1)

Desenho aprovado em conversa com o dono em 05/12/2026 (esboço final da folha: "Sim, aprovada").
Esta é a primeira parte do processo "depois da venda até a embalagem". A conferência pelo leitor e a
embalagem ficam para as próximas partes (ver "Fora desta parte").

## Intenção e porquê

Hoje as vendas que precisam sair no dia aparecem em Vendas, no botão "Enviar hoje" (`/pedidos?despacho=hoje`).
Cada linha é uma venda e mostra só o primeiro produto. Quem separa precisa ler a tela, andar até a gaveta e
voltar, e não tem papel para acompanhar o pacote até a etiqueta de envio.

O dono quer marcar as vendas na lista e imprimir uma folha A4 com um bloco por venda, recortável, que:

- diga onde está cada peça, qual é o código e **quantas peças** pegar (nunca "1 kit");
- acompanhe o pacote até a etiqueta, para conferir só olhando (nome e CEP em destaque);
- já traga um código de barras ligado à venda, para a fase seguinte (conferência com leitor).

## Objetivos

1. Selecionar vendas na lista de Vendas (quadradinho por linha e um no cabeçalho para marcar todas).
2. Imprimir a folha de separação das marcadas, em PDF A4, cerca de 4 vendas por página.
3. Dar a cada venda um **número próprio do Rise**, curto e seguido, igual para todos os canais.
4. Levar para a folha a observação da venda, quando existir.
5. Ao imprimir, a venda passa a "Em separação", com Desfazer.

## Fora desta parte

- Conferência com leitor (bipar a folha, conferir itens, bater com a etiqueta). O código de barras já nasce aqui.
- Embalagem (caixa, insumos, peso).
- Pedidos da Shopee: o Rise não lê esses pedidos hoje (a leitura do Bling pula a loja). Entram quando forem lidos.
- Lista somada por produto (uma volta só pelo estoque). O dono escolheu um bloco por venda.

## O que não pode acontecer (anti-objetivos)

- A folha mostrar "kit", "1x" ou o código do kit: confunde quem pega a peça.
- Um pedido cortado entre duas páginas.
- Dois papéis na bancada com o mesmo número.
- Imprimir de novo mudar alguma coisa na venda (reimprimir é só ler).
- A folha sair diferente conforme o computador ou o navegador.

## A tela (Vendas)

- **Quadradinho** à esquerda de cada linha, só nas vendas que ainda não saíram (status `PAGO`,
  `AGUARDANDO_PECAS` e `EM_SEPARACAO`, os mesmos de `STATUS_QUE_SEPARAM`). Vale em qualquer filtro, não só
  no "Enviar hoje". O quadradinho do cabeçalho marca todas as marcáveis da página.
- Com pelo menos uma marcada aparece o botão **Imprimir folha de separação (N)**, na linha dos filtros. É a
  ação principal enquanto houver marcação (regra 1 do Padrão visual).
- O clique marca as vendas como "Em separação" e abre o PDF em outra aba. A marcação some da lista e fica o
  aviso "N vendas em separação" com **Desfazer** (devolve ao status anterior só as que este clique mudou).
- **Coluna "Venda"** com o número do Rise, antes da coluna "Pedido" (que continua com o número do canal).
  Cabeçalho que ordena. A busca acha a venda pelo número.
- No filtro "Enviar hoje" a linha mostra **todos** os produtos da venda, não "e mais N" (decisão minha, do
  pedido "ao clicar nele, ele já mostra os produtos").
- Quem só vê Vendas (sem editar) não vê quadradinho nem botão.
- **"Enviar hoje" conta só o que falta imprimir** (decisão do dono em 05/12/2026): o número e a lista do botão
  passam a trazer só as vendas `PAGO` e `AGUARDANDO_PECAS` com prazo até o fim de hoje. A venda impressa
  (`EM_SEPARACAO`) sai dele. Hoje o filtro (`despacho === "hoje"` em `filtroDaLista`) inclui as três.
- **As impressas ficam no botão "Em separação"**, com o número dele, até o canal avisar a postagem. (Correção de
  05/12/2026, ao escrever o plano: esse botão ainda **não existe** em Vendas, onde a venda em separação cai em
  "A enviar"; ele é criado nesta parte, ao lado do "Enviar hoje" e no mesmo molde.)
  Quando alguma venda em separação está com o prazo vencido, o número desse botão fica **vermelho** (o pacote
  separado e esquecido não pode sumir da tela). "Enviar hoje" zerado = tudo impresso; "Em separação" zerado =
  tudo saiu.
- Tela da venda: o título passa a trazer "Venda N" e ganha o campo **Observações**, que qualquer canal pode
  ter e que sai na folha (ver "Observações da venda").

## A folha

PDF A4 em pé, margens de 10 mm, gerado no servidor. Um bloco por venda, separados por tracejado com
tesoura e espaço de 6 mm acima e abaixo. Meta: 4 vendas de até 2 produtos por página.

```
Folha de separação · 4hobby                    impressa em 05/12/2026 · 4 pedidos · página 1 de 1

Mercado Livre · 05/12/2026                3 de 13   ||||||||||||||||||||||   +--------+
Levar à agência · até hoje 19:30                    ||||||||||||||||||||||   | Venda  |
Thiago Souza                                        ||||||||||||||||||||||   |  311   |
                                                                             +--------+
Rua das Flores, 120, ap 32 · Centro · Curitiba/PR                      [ CEP 80010-000 ]
+----+------+-------------+----------+------------+---------------------------------+
|    |      | Localização |  Código  | Quantidade | Produto                         |
+----+------+-------------+----------+------------+---------------------------------+
| [] | foto |     A9      |  900112  |     10     | LED difuso 5 mm vermelho        |
+----+------+-------------+----------+------------+---------------------------------+
[ Observações: Entregar na portaria. ]            (só quando a venda tem observação)

- - - - - - - - - - - - - - - - - - - ✂ - - - - - - - - - - - - - - - - - - - - - - -
```

**Cabeçalho do bloco**
- Esquerda, três linhas: canal em negrito e a **data da venda** (sem hora), com o **contador "N de T"** no fim
  da linha (ex.: "3 de 13"); envio e prazo; nome do destinatário.
- Direita: código de barras largo (cerca de 55 × 13 mm, sem número embaixo) e, na extrema direita, a caixa
  com "Venda" e o número do Rise em letra grande.
- Linha seguinte, de ponta a ponta: endereço (rua, número, complemento, bairro, cidade/UF) à esquerda e o
  **CEP numa caixa de borda forte** à direita.

**Tabela**, fechada nas quatro bordas, com divisória entre as colunas e título pequeno em cada uma:
quadradinho para riscar à caneta · foto do produto · **Localização** · **Código** · **Quantidade** · Produto.
Localização, Código e Quantidade centralizados e em letra grande; o nome do produto em letra menor.

**Observações** no fim do bloco, numa caixa, só quando existem.

**Tamanhos** (ponto de partida; quem constrói ajusta para caberem 4 vendas): canal 10,5 pt negrito; envio
9,5 pt; nome 12 pt negrito; endereço 10,5 pt; CEP 13 pt negrito; títulos da tabela 8 pt; localização, código
e quantidade 14 pt negrito; produto 9,5 pt; observações 9,5 pt; número da venda 20 pt negrito; contador 11 pt negrito; foto 13 mm
(o dono pediu a foto maior que a do primeiro esboço, de 9 mm).

**Linha do topo de cada página:** "Folha de separação · 4hobby", data da impressão, quantos pedidos e a página.

## Regras da folha

**Ordem dos blocos:** canal Bling, depois Loja Integrada, depois Mercado Livre (Bling e LI primeiro porque
podem ter motoboy). Dentro do canal, pela data e hora da venda, a mais antiga primeiro.

**Contador "N de T":** a posição do bloco nesta impressão e o total de vendas dela ("1 de 13", "2 de 13"…),
na ordem dos blocos. Serve para saber, na bancada, se falta algum papel. Não é guardado: outra impressão
conta de novo.

**Linhas de produto**
- Produto simples: o produto, a localização dele e `quantidade` do item (que já está em peças).
- Kit do anúncio (ex.: "Kit de 10" de LED): o item já aponta para o produto base e a `quantidade` já é em
  peças. Sai o código do produto base, quantidade 10, sem citar o kit.
- Kit de composição (`tipo = COMPOSICAO`): uma linha por peça, quantidade da peça × quantidade vendida.
- Produto com peças próprias: sai o produto pronto (quem monta é a ordem de produção).
- A mesma peça vinda de dois itens da venda vira uma linha só, somada.
- Serviço (`Produto.servico`): sai na lista com "Serviço" no lugar da localização, sem foto (decisão minha:
  some da prateleira, mas não pode sumir do papel).
- Item que não está no Rise (`produtoId` nulo): título e código da origem, localização vazia.
- Dentro do bloco as linhas seguem a localização (A9 antes de A10, "B" depois de "A"); sem localização por último.
- Foto: a primeira foto do produto, pequena. Sem foto, o quadrinho fica vazio.

**Envio e prazo**
- Mercado Livre: pelo tipo do envio (ex.: `xd_drop_off` = "Levar à agência") e o serviço quando ajuda.
- Loja Integrada: a forma de envio do pedido (ex.: "Correios PAC").
- Bling: a transportadora ou serviço do pedido, ou a etiqueta comprada no Rise; sem nada, "Envio não informado".
- Prazo a partir de `despacharAte`: "até hoje 19:30", "enviar hoje", "enviar até dd/mm". Passou do prazo:
  **"Atrasado"** em negrito no lugar do prazo.
- Venda em `AGUARDANDO_PECAS`: pode ser impressa; a linha da peça em falta mostra "faltam N" ao lado da
  quantidade (decisão minha, a partir de `PedidoDeVenda.pecas`).

**Quebra de página:** o bloco nunca é cortado. Se não couber inteiro no resto da página, vai para a seguinte.
Só o bloco maior que uma página inteira continua na outra, repetindo o cabeçalho com "(continuação)".

**Mesmo cliente com duas vendas na mesma folha:** uma linha pequena no bloco, "Este cliente tem também a
venda N" (decisão minha: nome e CEP iguais não distinguem os dois pacotes).

## Número da venda no Rise

- Coluna nova em `PedidoDeVenda` (sugestão de nome: `numeroDaVenda`), inteiro, único, dado pelo banco.
- **Vendas que já existem** (cerca de 300 na VPS): numeradas de 1 em diante pela `dataDaVenda`, a mais antiga
  primeiro (empate: `criadoEm`, depois `id`). A numeração segue dali.
- **Venda nova:** recebe o próximo número quando o Rise a grava (ordem de chegada ao Rise).
- Cancelada e devolvida também têm número. O número nunca muda e nunca é reaproveitado. Quando o Mercado
  Livre junta pedidos num carrinho, a venda que fica guarda o número dela (pode sobrar um buraco).
- Aparece: na folha, na coluna "Venda" da lista, no título da tela da venda, na busca de Vendas e nas
  ferramentas `listarPedidosDeVenda` e `lerPedidoDeVenda` do MCP (campo novo e busca pelo número).

## Código de barras

- Code 128, pelo `bwip-js` que as etiquetas de estoque já usam.
- Texto: `PV` + o número da venda (ex.: `PV311`). O prefixo evita confusão com as três formas da etiqueta
  de saquinho (`100101_5-3-1`, 16 dígitos e `S123`), que o `lerCodigoBipado` já entende.
- Nesta parte nada lê o código. A leitura entra na parte da conferência.

## Observações da venda

Decisão do dono em 05/12/2026: a observação da folha vem **só** de dois lugares.

- **Loja Integrada:** `cliente_obs` do pedido (o que o cliente escreveu ao comprar). Campo novo em
  `PedidoDeVenda`, relido a cada leitura do pedido.
- **Campo "Observações" da venda no Rise:** campo novo, que hoje não existe, editável na tela da venda em
  qualquer canal (Mercado Livre e Bling incluídos), por quem edita Vendas. É do Rise: a leitura da origem
  nunca o apaga.

**Não entram:** as observações do pedido no Bling (nem as internas nem as da nota fiscal) e o Mercado Livre,
que não tem observação do comprador. O complemento do endereço já sai no endereço.

Na folha: sem nenhuma das duas, a caixa não aparece. Com as duas, saem as duas na mesma caixa, a do cliente
primeiro, marcada "Cliente:" (decisão minha).

## Em separação e Desfazer

- Imprimir chama a mesma regra do botão "Marcar em separação" (`marcarEmSeparacao`) para cada venda marcada
  que ainda não estava em separação.
- O Desfazer do aviso desmarca só as que esse clique marcou (voltam a `PAGO` ou `AGUARDANDO_PECAS`, pela
  regra que já existe).
- Venda já "Em separação" pode ser marcada e reimpressa: sai com o mesmo número e nada muda nela.
- A rota do PDF só lê. Abrir o mesmo endereço de novo não marca nada.

## Caminhos considerados

1. **PDF no servidor com `pdfkit` (escolhido).** É como o Rise já faz o pedido de compra, a proposta, o
   relatório e as etiquetas. Layout exato em A4, igual em todo computador, barras nítidas. Custa escrever o
   desenho à mão em coordenadas.
2. **Página de impressão do navegador (HTML e CSS).** Mais rápida, mas a quebra de página, a margem e a
   escala são do navegador: um bloco pode sair cortado e as barras podem perder leitura.
3. **Direto para a impressora pelo programa do PC.** Caminho da térmica de etiquetas; não serve para A4.

Também decididos pelo dono na conversa: um bloco por venda (e não a lista somada por produto); ordem por
canal e depois por hora (e não pela ordem das gavetas); contador "N de T" em cada bloco; observação só da
Loja Integrada e do campo do Rise (e não do Bling); número próprio do Rise (e não o número do canal nem
um contador que zera a cada dia); código de barras (e não QR Code).

## Restrições

- Padrões do projeto: Padrão visual (10 regras), tabela com cabeçalho que ordena, 100 por página, toda ação
  com Desfazer, texto de tela com acento, conferir em 1366 px.
- JavaScript, sem TypeScript. Migration com backup antes na VPS. Nada de push nem deploy sem o ok do dono.
- `pdfkit` aceita JPEG e PNG; foto em outro formato passa pelo `sharp` (como o PDF de Compras já faz com fotos).
- O PDF abre em outra aba depois de uma ação no servidor: cuidar do bloqueio de pop-up do navegador.
- Dado pessoal: a folha traz nome e endereço do cliente. A rota do PDF exige login e o mesmo acesso de Vendas.

## O que fica para quem constrói

- Nomes exatos das colunas e funções novas, e onde a montagem dos dados da folha mora (sugestão: o molde de
  Compras, `dadosDoPdf.js` puro + `pdf.js`).
- O texto do envio por canal. Conferido em 05/12/2026: não existe função pronta que traduza o tipo de envio do
  Mercado Livre; criar um mapa pequeno (`xd_drop_off` = "Levar à agência") que cai no serviço ou na
  transportadora do `envio` quando o tipo for desconhecido.
- A foto: seguir `fotoParaPdf` de `src/lib/compras/dadosDoPdf.js` (JPEG pequeno sobre branco; foto que falha sai
  em branco e não derruba o PDF).
- A observação da Loja Integrada: conferir o `cliente_obs` no pedido lido de verdade (o campo está na
  documentação da API, `li-openapi/api.json`; o `normalizarPedidoLI` não o guarda hoje).
- Onde o campo "Observações" fica na tela da venda e como salva (com o padrão de edição da tela).
- O ajuste fino dos tamanhos para caberem 4 vendas por página.
- O desenho da tesoura (fonte de símbolos do `pdfkit` ou vetor).
- Como guardar a marcação na lista (estado da tela; não precisa sobreviver a recarregar).

## Como saber que está pronto

- `teste:pedidos` com asserções novas: numeração (ordem da carga, venda nova, duas ao mesmo tempo), dados da
  folha (ordem dos blocos, kit em peças, kit de composição, serviço, soma da mesma peça, observação da
  Loja Integrada e do Rise (uma, as duas, nenhuma; a do Bling nunca), envio, atrasado, falta de peça, contador "N de T"), PDF gerado (4, 5 e 9 vendas: páginas e nenhum bloco cortado),
  marcar e desfazer, acesso, o "Enviar hoje" sem as vendas em separação e o número vermelho do "Em separação"
  com prazo vencido.
- `teste:mcp`: o número da venda nas duas ferramentas.
- Na tela, em 1366 px: marcar, marcar todas, imprimir, Desfazer, reimprimir.
- Uma folha impressa de verdade pelo dono, recortada e conferida com as etiquetas do dia.
