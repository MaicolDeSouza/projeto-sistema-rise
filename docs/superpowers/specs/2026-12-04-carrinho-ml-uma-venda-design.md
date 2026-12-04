# Carrinho do Mercado Livre = uma venda no Rise (04/12/2026)

## Problema

Pedido do dono em 04/12/2026, na venda do Thiago Pedro Morais (900211_10 + 900211_20 no mesmo carrinho): o Rise mostrou
**duas vendas**, cada uma com o frete inteiro do envio (R$13,71 em cada), lucro de -R$1,58 e R$1,47 e o "!" de lucro
divergente. O lucro real do carrinho era R$13,60, igual ao estimado (R$13,61). E duas linhas em Vendas dão a entender dois
envios, quando é uma caixa e uma etiqueta. O dono escolheu: **mesclar o carrinho numa venda só**.

## Medido no ML (04/12/2026, só leitura)

- `GET /orders/2000019993186530` traz `pack_id: 2000016453719723` e `shipping.id: 48731353316`.
- `GET /packs/2000016453719723` devolve `{ id, status, shipment: { id }, orders: [{ id }, { id }], buyer, date_created }`.
- `GET /orders/{pack_id}` dá **404**: a releitura da venda do carrinho parte de um dos pedidos.
- O ML põe `pack_id` até em venda de um pedido só (09/11/2026): só vira carrinho com **2 ou mais** pedidos no pack.

## Regras

1. **Leitura** (`lerPedidoML`): pedido com `pack_id` lê `GET /packs/{id}`; com 2+ pedidos, lê cada pedido inteiro e junta
   (`mesclarCarrinhoML`, `src/lib/pedidos/carrinhoML.js`, puro). Falha no `/packs` = lê o pedido sozinho, como antes.
   Releitura por número (rotinas de reconferir e do Mercado Pago) com o número do carrinho usa o 1º pedido guardado.
2. **A venda do carrinho**: `idExterno = numero = packId`; colunas novas `pedidosDoCarrinho String[]` (os ids dos pedidos
   do ML) e `carrinho Json` (`[{ pedido, statusDaOrigem, situacao: ATIVO|CANCELADO|DEVOLVIDO, itens: [{ titulo, quantidade,
   total }] }]`).
   - **Itens, totais e pagamentos** = os dos pedidos ATIVOS (comissão de cada item, somada); o frete cobrado e o envio
     vêm UMA vez (é o mesmo envio).
   - **Pedido do carrinho cancelado**: os itens dele saem da venda (e do lucro); a venda só fica Cancelada quando todos
     forem cancelados (aí ela guarda todos os itens, como a venda cancelada de hoje).
   - **Pedido do carrinho devolvido**: os itens saem e o frete de retorno dele entra no frete da venda (prejuízo). Todos
     devolvidos (ou cancelados e devolvidos): a venda é Devolvida, com o retorno somado.
   - Mercado Pago: os pagamentos dos pedidos ativos e o do frete, uma vez; a conferência passa a valer para o carrinho
     inteiro (hoje é pulada).
   - Data da venda = a mais antiga; NF = a primeira achada.
3. **Gravação** (`aplicarPedidoLido`): a venda do carrinho é achada pelo `packId`; se não existe e há linhas antigas dos
   pedidos (gravadas uma por pedido), a MAIS ANTIGA vira a venda do carrinho (mantém id, criadoEm e o aviso de nova venda
   já enviado) e as outras são absorvidas: itens (com o custo congelado), envios do Rise, licenças, reclamações do ML e da
   loja e conversas do atendimento passam para ela; Bling ligado, em separação, em mediação e nota de devolução são
   somados; estimativa, real e divergência aceita são refeitos. Depois as linhas absorvidas são apagadas.
   A estimativa da venda de carrinho guarda a chave dos itens: mudou (pedido cancelado), é refeita.
4. **Busca pelo número de um pedido do carrinho** acha a venda: reclamações do ML, atendimento, MCP e a busca de Vendas.
5. **Telas**: Vendas mostra o número do carrinho com o selo "Carrinho (N)"; a venda mostra os pedidos do ML do carrinho,
   cada um com a situação. O Telegram avisa uma venda com todos os itens (efeito da linha única).
6. **Vendas antigas**: `scripts/carrinho-ml-juntar.js --simular | --confirmo` acha os packs com 2+ linhas e relê cada um
   pelo ML com o caminho normal. Na VPS, depois do deploy, com backup antes e o ok do dono.

## Fora

Pedido que entra no pack depois (o ML não faz). Shopee.
