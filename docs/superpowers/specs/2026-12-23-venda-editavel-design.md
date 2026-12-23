# Venda editável, Clonar venda e Nova venda (desenho)

Data: 23/12/2026. Situação: **esperando a aprovação do dono**. Nada foi construído.

## Por quê

Hoje toda venda do Rise é só leitura: nasce no Mercado Livre, na Loja Integrada ou no Bling e o Rise copia. Para
corrigir um pedido do Bling o dono precisa abrir o Bling, e para repetir uma venda precisa digitar tudo de novo lá.

Pedido do dono (23/12/2026): "quando for venda do ML ou Shopee ou LI não é possível editar dados da venda. Venda do
Bling, qualquer dado mudado no Rise deve ser atualizado no Bling. Venda criada no Rise pode ser editada. Criar um botão
para clonar venda, onde a venda será clonada, aí sim é possível editar os dados."

Decisões já tomadas por ele: o clone nasce como **rascunho só no Rise**; **"Confirmar venda"** cria o pedido no Bling
e dali em diante cada mudança atualiza o Bling; a lista de Vendas ganha **"Nova venda"** (o mesmo rascunho, em branco).

## Regra de quem edita o quê

| Venda | Editar | Clonar |
| --- | --- | --- |
| Mercado Livre, Shopee, Loja Integrada (canal da venda) | Não. Tela como hoje | Sim |
| Bling (digitada no Bling, gerada por proposta ou confirmada no Rise) | Sim, e cada Salvar vai ao Bling | Sim |
| Rascunho do Rise | Sim, livre, só no Rise | (é o próprio) |

Vale o **canal da venda**, não onde ela foi lida: o pedido do Bling que é espelho de uma venda do ML ou da LI continua
só leitura.

## Objetivos

- Corrigir no Rise a venda do Bling (cliente, itens, quantidade, preço, desconto, frete, pagamento e parcelas,
  observações, OC do cliente) e o Bling ficar igual.
- Repetir uma venda em dois cliques (Clonar) e digitar uma venda do zero (Nova venda), sem abrir o Bling.
- O rascunho não conta em nada: nem métricas, nem Telegram, nem estoque, nem "Enviar hoje".

## Fora desta entrega

- Editar venda do ML, da Shopee e da LI (regra do dono).
- Ferramentas do MCP para rascunho e edição (depois, se o dono pedir).
- A proposta que gerou o pedido não acompanha a edição (o pedido passa a valer; a proposta fica como foi aprovada).
- Emitir nota ou comprar etiqueta a partir do rascunho (só depois de confirmada, pelos caminhos de hoje).

## O que não pode acontecer

- Rise e Bling diferentes depois de um Salvar. Por isso o Rise **nunca grava direto** os dados de uma venda do Bling:
  manda ao Bling, relê o pedido de lá e mostra o que o Bling guardou. Se o Bling recusar, nada muda e o erro aparece.
- Confirmar duas vezes criar dois pedidos no Bling (clique duplo).
- Editar venda com nota emitida, cancelada, conferida ou com etiqueta comprada.

## Abordagens

1. **Rascunho em tabela própria + venda do Bling editada pelo Bling (escolhida).** O rascunho mora numa tabela nova
   (`RascunhoDeVenda`, itens em JSON, no molde da proposta). "Confirmar venda" monta o corpo, faz o `POST
   /pedidos/vendas` (caminho que a proposta já usa, medido) e o pedido entra em Vendas pela leitura de sempre, que já
   calcula status, peças, lucro e avisa no Telegram. A edição da venda confirmada usa o mesmo formulário e faz `PUT
   /pedidos/vendas/{id}` + releitura. Custa uma tabela e um formulário; nada do que lê Vendas hoje precisa mudar.
2. **Rascunho dentro de `PedidoDeVenda`, com um status novo "Rascunho".** Uma tabela só, mas todo lugar que lê Vendas
   (métricas, Telegram, Enviar hoje, conferência, folha, MCP, relatório, pós-venda, promoções) teria de aprender a
   pular o rascunho. Um esquecido e o rascunho vira faturamento. Recusada pelo risco.
3. **Clonar vira uma Proposta.** Já existe e gera pedido no Bling, mas proposta tem validade, PDF e link para o
   cliente, e não resolve "editar a venda do Bling". Recusada.

## Como fica na tela

**Lista de Vendas.** Botão principal **"Nova venda"** no topo, à direita. Um botão de filtro **"Rascunhos (N)"** ao
lado de "Enviar hoje" e "Em separação" (some quando não há nenhum) lista os rascunhos: número ("Rascunho 12"), cliente,
itens (com o "Diversos"), total, quem criou e quando, e de qual venda foi clonado.

**Venda (qualquer canal).** No rodapé, **"Clonar venda"**: cria o rascunho com o cliente, os itens (nome, quantidade,
preço e desconto da venda de origem), frete e observações, e abre o rascunho. Pagamento e datas não são copiados.

**Rascunho.** A mesma tela da venda (cartão do cliente, itens, observações, aba Pagamento), mas editável:

- Cliente: "Trocar cliente" (busca no cadastro) e "Editar cliente" (outra aba, com o popup do que mudou).
- Itens: buscar produto por código ou nome, quantidade, preço unitário, desconto %; lixeira por linha; produto mostra
  foto, localização e estoque disponível. Item cujo preço de origem difere do preço de venda de hoje ganha um "!"
  com "Usar o preço de hoje".
- Desconto geral, frete cobrado e por conta de quem, OC do cliente, observações da nota e internas.
- Pagamento: forma, condição e parcelas com vencimento, no cartão da aba Pagamento (o mesmo desenho, com campos).
- Salva sozinho (como o pedido de compra em rascunho). Rodapé: **"Confirmar venda"** (principal) e "Excluir rascunho"
  (popup com o conteúdo).
- Confirmar: popup com cliente, itens e total, e o aviso "Cria o pedido no Bling". Desabilitado, com o motivo, sem
  cliente, sem item, com produto fora do Bling ou com `BLING_ESCRITA` fechada. Depois do OK o rascunho vira a
  "Venda N" e a tela vai para ela.

**Venda do Bling.** Botão **"Editar venda"** no topo da aba "Cliente e itens". A tela entra no mesmo formulário do
rascunho, com **Salvar** e **Cancelar** ("Sair sem salvar?" se houver mudança). Salvar mostra o popup de conclusão com
o que mudou ("Quantidade do 100101: 2 → 3"). Botão desabilitado, com o motivo, quando a venda tem nota emitida, está
cancelada, conferida, em separação ou com etiqueta comprada.

**Desfazer.** Cada Salvar guarda na aba Histórico a versão anterior, com **"Restaurar esta versão"** (manda a versão
antiga ao Bling pelo mesmo caminho). O rascunho excluído não volta. A venda confirmada não "desconfirma": o caminho é
cancelar o pedido no Bling, como hoje.

## Regras

- **Número:** o rascunho tem numeração própria ("Rascunho 12"). O número da venda ("Venda N") só nasce na confirmação.
- **Confirmar uma vez só:** o rascunho é marcado "confirmando" antes do envio; com o id do pedido do Bling gravado, um
  segundo clique abre a venda em vez de criar outra. Se o Bling respondeu e o Rise caiu no meio, o rascunho guarda o id
  e a retomada só relê.
- **Estoque:** rascunho não reserva nada. A reserva nasce no Bling, com o pedido (regra do "disponível" de hoje).
- **Lucro:** a estimativa da venda é congelada na 1ª leitura; ao editar itens, preço, desconto ou frete ela é refeita
  uma vez, na releitura depois do Salvar.
- **Cliente:** confirmar ou trocar o cliente envia o cadastro ao Bling quando ele ainda não tem contato lá (o mesmo
  `enviarClienteAoBling` da proposta).
- **Acesso:** ação nova "Editar venda e rascunhos" em Acessos (`acao.pedidos.editar`), fora da função de quem só separa.
  Cada confirmação, edição, restauração e exclusão entra no Registro de atividades.
- **Travas:** `BLING_ESCRITA` (e a lista de códigos, quando houver) vale para Confirmar, Salvar e Restaurar.

## Risco conhecido

O `PUT /pedidos/vendas/{id}` do Bling **nunca foi usado pelo Rise**. Antes de construir a edição é preciso medir, num
pedido de teste com o produto `ZZ-TESTE-BLING` e com o ok do dono: se o corpo é o mesmo do POST, se ele troca os itens
e as parcelas por inteiro, o que acontece com a reserva de estoque e o que o Bling recusa (pedido com nota, por
exemplo). Se o Bling não aceitar trocar itens, a edição fica limitada ao que ele aceita e o dono é avisado antes.

## Entregas

1. **Rascunho, Nova venda, Clonar venda e Confirmar venda.** Usa só o `POST`, que já é conhecido.
2. **Editar venda do Bling, com Histórico e Restaurar.** Começa pela medição do `PUT`.

## Decisões minhas (o dono pode trocar)

- O clone copia os preços da venda de origem e avisa com "!" quando o preço de hoje é outro.
- Venda em separação ou conferida não edita (primeiro desfaz a separação ou reabre a conferência).
- O rascunho aparece num botão de filtro da própria lista de Vendas, não num cartão à parte.
- Rascunho salva sozinho; venda do Bling só no Salvar.

## Para quem constrói

Fica a critério: o formato do JSON de itens do rascunho, o nome das ações de servidor, como o formulário é
compartilhado entre o rascunho e a venda do Bling (`montarCorpoDoPedido` da proposta deve virar uma função comum às
duas origens), e os testes (`teste:pedidos` com o Bling falso: confirmar, clique duplo, Bling que recusa, editar,
restaurar, travas e acesso).

## Entrega 2: como ficou (23/12/2026)

- Bloqueio (Opção 1 do dono): edita só a venda do Bling sem nota fiscal, não enviada e não cancelada; fora disso, Clonar venda.
- A edição é um `RascunhoDeVenda` com `editaPedidoId`, `editaBlingId` e `corpoAntes` (o GET do Bling na abertura). Uma edição aberta por venda.
- Salvar no Bling: relê o pedido, recusa se mudou, ganhou nota ou foi cancelado, e manda o PUT inteiro. Itens que continuam vão com o `id` do Bling.
- Pagamento: sem forma, condição ou parcelas escolhidas, as parcelas do Bling são mantidas no novo total (decisão de implementação).
- Desfazer: PUT com o `corpoAntes` (itens recriados), uma vez por edição.
- PUT num pedido Atendido, com nota ou de loja continua não medido (e bloqueado pela regra).
