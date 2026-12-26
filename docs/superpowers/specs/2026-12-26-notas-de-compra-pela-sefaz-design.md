# Notas de compra pela SEFAZ (desenho)

Data: 26/12/2026. Pedido do dono: "tem como também colocar as NF do ML no pedido de compra de forma automática?".
Situação: **aprovado pelo dono em 26/12/2026** ("Aprovo, pode subir").

## 1. Para que serve

A nota de cada compra entra sozinha no pedido de compra, com o XML guardado, sem o dono baixar e anexar. O operador precisa
ver primeiro **quais notas ainda não têm pedido**; a ação principal é **Ligar ao pedido**.

## 2. O que o piloto mediu (26/12/2026, 21 chamadas, sem gravar nada)

- O ML não entrega a nota ao comprador (404/401 em 2 compras). A SEFAZ entrega, com o A1 que já está na VPS.
- Fila lida do NSU 2809 ao 3835 (o fim), 1.027 documentos: a maioria é evento de nota emitida pela loja. **20 notas de
  compra**, de 15/10 a 26/12, cada uma como resumo (`resNFe`) e logo depois como XML completo (`procNFe`).
- **O XML completo veio sem o Rise registrar ciência.** Pela NT 2014.002 ele só vem depois de uma manifestação do
  destinatário, então provavelmente outro programa já manifesta pelo CNPJ. Não se sabe qual.
- **8 das 20 notas trazem o número da venda do ML** no `infAdProd` do item (`xPed:2000020294356182`), o mesmo número de
  `LinhaAliExpress.externoLinhaId` (`<numero>:<anúncio>:`): as 7 dos geradores (somam R$2.822,50) e a do leitor (PC-0082).
- Das outras 12: a NF 10027 (R$59,22) tem o valor e a data do PC-0048 (ML). A NF 28805 (R$113,09) parece a do PC-0072, que
  é de R$119,04. A Fortek fatura por outra filial (NF 12114, final 0003-93; cadastro 0001-21) e a Nightech por outro CNPJ
  (Alltele); nenhuma das duas tem o valor do pedido. As demais são compras sem pedido no Rise.

## 3. Objetivos, fora de escopo e o que seria um fracasso

**Objetivos:** guardar todas as notas emitidas contra o CNPJ (Opção 1 do dono); ligar sozinho o que é certo; deixar o resto
a um clique; avisar quando a leitura parar.

**Fora:** registrar qualquer manifestação (ciência, confirmação, desconhecimento); mexer em estoque, custo, NCM ou contas a
pagar pela nota; CT-e; NFS-e; enviar XML ao contador; gerar DANFE em PDF.

**Seria um fracasso:** nota no pedido errado, ou o CNPJ bloqueado por insistência do Rise.

## 4. Caminhos avaliados

1. **Todas as notas pela SEFAZ (escolhido pelo dono).** Cobre ML e fornecedores com o mesmo trabalho.
2. Só as do ML: a SEFAZ manda tudo junto de qualquer jeito; ignorar as outras não poupa nada.
3. Continuar à mão.

## 5. Regras

**Leitura (`distNSU`)**
- Uma vez por dia, às 4h de Brasília, na VPS. Lê em sequência, com 3 s entre chamadas e teto de 30 por dia, até `ultNSU = maxNSU`.
- O `ultNSU` é gravado **depois** de os documentos do lote estarem gravados, na mesma transação. Começa em 3835; nunca em 0.
- 137 (nada novo) encerra o dia. 656 (bloqueio) ou erro encerra o dia e **não tenta de novo antes do dia seguinte**.
- "Ler agora" na tela: apagado por 1 h depois de qualquer leitura e durante uma leitura, com o motivo.
- Uma leitura por vez (trava do Postgres), também entre o botão e a rotina.
- Trava `SEFAZ_NOTAS` no `.env`, desligada por padrão: o PC nunca consulta. Só na VPS ela é ligada.

**O que guarda**
- `resNFe` e `procNFe` de modelo 55 de outro emitente. A chave de 44 dígitos é única: o XML completa o resumo.
- Evento de cancelamento da nota marca "Cancelada" (e o "!" no pedido onde ela está). Os outros eventos são descartados.
- Resumo sem o XML depois de 3 dias aparece como "Só o resumo", com o motivo. O Rise não manifesta.

**Ligação ao pedido, nesta ordem**
1. **Número da venda do ML no XML** = linha do pedido do ML → anexa sozinho.
2. **Pedido do ML sem número na nota:** valor igual ao centavo, nota de 0 a 10 dias depois da compra e **um só** pedido e
   **uma só** nota nessa condição → anexa sozinho.
3. **Qualquer outro caso, inclusive todo fornecedor fora do ML:** só sugere. A sugestão considera o CNPJ (os 8 primeiros
   dígitos), o CNPJ de faturamento aprendido, a data e o valor.
- Ligar à mão uma nota de fornecedor fora do ML grava o CNPJ dela como CNPJ de faturamento daquele fornecedor (Fortek
  0003-93, Nightech/Alltele), para as próximas já virem sugeridas. Desfazer a ligação tira o que ela gravou.
- Nota já anexada à mão com a mesma chave: só liga, sem duplicar. PDF sem chave não é comparado.
- Um pedido aceita várias notas; uma nota fica em um pedido só. Desfazer solta a nota e ela **não volta sozinha**.
- **"Não é de pedido"** (cartões de visita, embalagens) tira da fila de pendentes, com Desfazer.

**Ordem com a junção da compra dividida**
- A junção dos 7 pedidos recusa pedido com nota anexada. Então a junção **sobe primeiro** e, na rotina, a leitura das
  compras do ML roda antes da ligação das notas. A nota também não é ligada a pedidos que ainda esperam a junção.

## 6. Tela

Compras › **Notas fiscais**, cartão novo, só para quem vê Pedidos de compra.

```
Notas fiscais                       [Ler agora]   Última leitura: hoje, 04:00  (i)
[Sem pedido (12)] [Ligadas (8)] [Não é de pedido] [Todas]        busca   100 por página

Data   Nota     Emitente            Valor       Pedido                        Ações
18/12  133084   3A COMERCIO         R$677,40    PC-0075  (pelo nº do ML)      XML · Desfazer
13/11  10027    EVOLUTION           R$59,22     PC-0048  (pelo valor)         XML · Desfazer
11/11  12114    CABRAL (Fortek)     R$6.754,63  Sugestão: PC-0024  [Ligar]    XML · Não é de pedido
```

- Clicar na linha abre os itens da nota. "Ligar" sem sugestão abre a busca de pedidos.
- No pedido, a nota aparece no bloco Nota fiscal de hoje, com o selo "SEFAZ" e o Desfazer.
- Telegram, uma vez por dia e só quando houver: notas novas ligadas e as que esperam escolha.

## 7. Partes

- `src/lib/compras/sefaz/cliente.js`: a chamada SOAP com o A1 (`certificadoParaAssinar`, PEM em memória pelo node-forge;
  o `.pfx` nunca vai a disco nem a log). Só a consulta: não existe função de manifestação.
- `src/lib/compras/sefaz/regras.js`: puro. Ler a resposta, abrir o `docZip`, decidir parar ou seguir, ligar ou sugerir.
- `src/lib/compras/sefaz/banco.js`: gravar o lote, a trava, ligar, desfazer, listar. O XML usa o `anexarNotaFiscal`.
- Migration: `NotaRecebida` (chave única, NSU, emitente, valor, data, XML, situação, pedido, como ligou, quem) ,
  `LeituraDaSefaz` (linha única: `ultNSU`, última leitura, próxima permitida, último erro) e `CnpjDeFaturamento` por fornecedor.
- Worker: rotina `notasSefaz` **sem `await` no laço**, com a linha na Saúde do Rise; 2 dias seguidos de bloqueio acendem o
  aviso "outro programa está consultando a SEFAZ". A validade do A1 já é avisada hoje.
- **Carga inicial:** as 20 notas do piloto entram pelo arquivo guardado (`dados/sefaz-piloto/`, fora do git), sem consultar
  a SEFAZ de novo: script com `--simular` e `--confirmo`.
- **MCP:** `listarNotasDeCompra`, `lerNotaDeCompra`, `ligarNotaAoPedido`, `desfazerLigacaoDaNota`,
  `marcarNotaSemPedido`, com o acesso da tela e dois passos na escrita. Fica fora o "Ler agora", para uma conversa não
  gastar a consulta do dia.
- Registro de atividades em toda ligação, automática ou não. Passo a passo da tela ("?").

## 8. Testes

`teste:notas-sefaz`, com a SEFAZ falsa: 137, 656, erro no meio do lote (o `ultNSU` não avança), resumo antes do XML, chave
repetida, cancelamento, 7 notas num pedido junto, valor igual em dois pedidos (não anexa), nota desfeita que não volta,
pedido que espera a junção, trava desligada. Mais `teste:compras-ml`, `teste:compras`, `teste:acessos` e `teste:mcp`.

## 9. Ordem de entrada

1. Subir a junção da compra dividida e conferir o PC-0075.
2. Implementar, subir com `SEFAZ_NOTAS` desligada e fazer a carga das 20 notas (simular, conferir, gravar).
3. Ligar `SEFAZ_NOTAS` na VPS (o dono já autorizou ligar depois do piloto) e conferir a primeira leitura das 4h.

## 10. Em aberto

- **Quem já consulta e manifesta pelo CNPJ** (contador ou o Bling): não impede o começo. Se esse programa for desligado, as
  notas passam a chegar só como resumo, e aí o Rise registrar a ciência vira uma decisão nova do dono. O horário das 4h muda
  se coincidir com o dele.
