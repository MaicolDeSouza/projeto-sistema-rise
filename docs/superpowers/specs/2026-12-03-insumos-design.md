# Insumos (materiais da operação) — desenho

Data: 03/12/2026. Pedido do dono: "Estava pensando em cadastrar esses itens de insumo como saquinhos, caixas,
Etiquetas e etc no rise para o rise me avisar quando tenho que comprar."

## 1. Intenção

A 4hobby gasta todo dia materiais que não são vendidos: saquinho zip, etiqueta 50×30, ribbon, etiqueta 10×15 de
envio, caixa de envio, fita, plástico bolha. Hoje nada disso está no Rise, e a falta só aparece na hora de embalar.

O Rise passa a guardar o estoque desses materiais, **descontar sozinho** o que ele já sabe que foi gasto e **avisar
quando chegar a hora de comprar**. O dono não lança consumo à mão, a não ser do que o Rise não tem como contar.

## 2. Decisões do dono (não se reabrem)

- "Sim, como insumo": os saquinhos zip (N1, N2, N4, N6) nascem como insumo, não como cadastro à parte.
- "Só no Rise": o insumo não existe no Bling. O Rise é o dono do estoque dele.
- "Pode seguir com a 1": o insumo é um **Produto com a chave "Insumo"**, como a chave "Serviço".
- "a etiqueta 10x15 vc consegue controlar também, pois vai ser usada 01 em cada venda que tem envio": a 10×15 é
  descontada sozinha, sem esperar a fase 3 das etiquetas.
- Os saquinhos são nomeados pelo número do fabricante: "N1 5x7".

## 3. Objetivos, o que fica de fora e o que seria fracasso

**Objetivos**
1. Cadastrar um insumo com estoque, estoque mínimo, fornecedor e link de compra.
2. Baixa automática de etiqueta 50×30, ribbon, saquinho zip, caixa de envio e etiqueta 10×15.
3. O insumo abaixo do mínimo entra na reposição de Compras e manda um aviso no Telegram.
4. A chegada da compra soma ao estoque pelo pedido de compra de sempre.

**Fora desta entrega**
- Custo do insumo dentro do lucro de cada venda.
- Sugerir o saquinho pelas medidas da peça (a análise de 03/12/2026 foi feita à mão).
- Baixa automática de fita e plástico bolha (não há o que contar).
- Insumo como peça de kit ou de ordem de produção.
- Esconder do cadastro do insumo as abas que só servem a canal de venda.

**Seria fracasso, mesmo funcionando**
- Uma impressão, uma compra de etiqueta de frete ou a leitura de um pedido **falhar ou travar** por causa da baixa de
  um insumo. A baixa nunca bloqueia a operação.
- Um insumo aparecer em anúncio, no Bling, no chat da loja, no QR da etiqueta ou no faturamento.
- O dia do deploy descontar de uma vez as vendas antigas já postadas.
- O Telegram avisar a cada etiqueta impressa, em vez de uma vez por queda.

## 4. Caminhos considerados

1. **Produto com a chave "Insumo"** (escolhido pelo dono). Herda sem código novo o cadastro, a foto, o fornecedor com
   fator, o estoque mínimo, a lista de reposição, o pedido de compra e o Ajustar estoque. Custo: tirar o insumo de
   tudo que é venda e pular o Bling e o lote na chegada.
2. Tipo novo de produto ao lado de Simples e Kit. Descartado: a reposição de Compras (`listarAbaixoDoMinimo`) e
   várias telas filtram `tipo: "SIMPLES"`, e todas teriam de mudar.
3. Tabela própria, como `ModeloDeCaixinha`. Descartado: refaria fornecedor, mínimo, pedido de compra e chegada.

## 5. O cadastro do insumo

No cadastro de Produto, ao lado de "Serviço", o interruptor **Insumo** (Sim/Não). Ligado, aparecem:

- **Tipo de insumo**: Saquinho zip, Etiqueta de estoque, Ribbon, Etiqueta de envio, Caixa de envio, Outro.
- Saquinho zip: **Largura** e **Altura** do saquinho, em cm (N2 = 6 × 9).
- Ribbon: **Etiquetas por rolo** (3.900 no rolo de 65 m com a etiqueta 50×30 em 2 colunas).
- Caixa de envio: **Caixa** (uma das `CaixaDeEnvio` cadastradas).

Regras do cadastro (o servidor confere, a tela desabilita com o motivo no `title`):
- Insumo só em produto Simples, sem peças próprias e que não é Serviço.
- Etiqueta de estoque, Ribbon e Etiqueta de envio: **um insumo ativo de cada**. O segundo é recusado dizendo qual já existe.
- Caixa de envio: um insumo por caixa.
- Um produto que é peça de kit, tem anúncio em canal ou vínculo com o Bling não vira insumo: a tela diz o que impede.
- Desligar a chave é recusado enquanto uma caixa ou o campo Saquinho de algum produto apontar para o insumo.
- Apagar o insumo solta os vínculos (caixa, saquinho padrão, saquinho usado) e mantém o histórico de consumo.
- O insumo não precisa de "Conferido" para nada.

**Unidade do estoque** (minha decisão): o estoque do insumo é sempre na unidade de uso, e a embalagem do fornecedor
é o **fator** do vínculo com o fornecedor, que já existe.

| Insumo | Estoque em | Fator na compra |
| --- | --- | --- |
| Saquinho zip | saquinhos | 1.000 (ou 100 no N6) por pacote |
| Etiqueta de estoque 50×30 | etiquetas | 1.520 por rolo |
| Etiqueta de envio 10×15 | etiquetas | 200 por rolo |
| Caixa de envio | caixas | o do fornecedor |
| Ribbon | **rolos** | 1 |

O ribbon é o único em rolos, porque não se gasta "um ribbon" por etiqueta. O estoque dele conta os rolos fechados
mais o que está na impressora; o Rise guarda quantas etiquetas o rolo atual já imprimiu.

**Dados** (minha decisão, colunas em `Produto`, como a caixinha): `insumo Boolean`, `insumoTipo` (enum, nulo fora
do insumo), `insumoLarguraCm`, `insumoAlturaCm`, `insumoRendimento Int?` (etiquetas por rolo), `insumoUsado Int`
(etiquetas do rolo atual), `insumoDesde DateTime?` (quando o tipo foi definido ou trocado; ver 7.5).
`CaixaDeEnvio.insumoId`. `Produto.saquinhoId` (o saquinho padrão do produto) e `Saquinho.insumoId` (o saquinho
usado). Migration aditiva.

## 6. Onde aparece

**Estoque › Insumos** (cartão novo no bloco Estoque). O operador precisa ver primeiro **o que está acabando**, e a
ação principal é **Novo insumo**.

```
Insumos                                              [ Novo insumo ]
[ buscar... ]                                  100 por página  ‹ 1 ›
Foto  Nome ▲                  Código  Tipo         Estoque   Mínimo  A caminho  Comprar
 ▫    Saquinho zip N2 6×9     N2      Saquinho     180 ●     200     1.000      ↗
 ▫    Etiqueta 50×30 2 col.   ETQ50   Etiq. est.   4.310     1.520   —          ↗
 ▫    Ribbon cera 110×65      RIB     Ribbon       2 (62%)   1       —          ↗
```

- ● vermelho no estoque abaixo do mínimo; a ordem padrão põe esses primeiro.
- Ribbon: "2 (62%)" = 2 rolos, o atual com 62% por usar. O clique no estoque do ribbon abre o popup com o botão
  **Troquei o ribbon** (desconta 1 rolo e zera o contador) e, depois dele, **Desfazer** (devolve o rolo e o contador
  de antes). Serve para quando o rolo acaba antes ou depois da conta.
- Nos outros, o clique no estoque abre o **Ajustar estoque** de sempre (entrada, saída, balanço, Zerar).
- "Comprar" é o link do fornecedor padrão. O clique na linha abre o cadastro do produto.
- Padrões da casa: cabeçalho que ordena, `NavegacaoDoTopo` com 100 por página, `FotoComLupa`, `LembrarLista` e a
  seta de volta, bolha "i" no lugar de texto fixo, acesso conferido no servidor.

**Cadastro de Produto**: o campo **Saquinho** (lista dos insumos do tipo Saquinho zip, "N2 6×9"), junto da
localização. É o saquinho padrão do produto.

**Janela de etiquetas** (Estoque › Etiquetas): cada linha "20 saquinhos de 5 un." ganha o seletor **Saquinho**, que
abre no padrão do produto e aceita "Sem saquinho". Produto sem padrão: o primeiro escolhido vira o padrão dele.

**Configurações › Envios**, lista de caixas: a coluna "Insumo" mostra o insumo ligado a cada caixa.

**A lista de Produtos não mostra insumo.** "Novo insumo" abre o cadastro de produto já com a chave ligada.

## 7. Baixa automática

Um caminho só, `consumirInsumo` (`src/lib/insumos/`), usado por todos os gatilhos:

- Cada consumo tem uma **chave única** gravada no banco (`ConsumoDeInsumo.chave`). O mesmo fato nunca desconta duas
  vezes: o segundo `insert` bate no índice único.
- **Nunca derruba quem chamou.** Erro na baixa vira linha no log, e a impressão, a compra ou a leitura seguem.
- **O estoque não fica negativo.** Sem saldo, desconta o que há, vai a zero e o consumo guarda o pedido e o baixado.
- Cada baixa grava um `MovimentoEstoque` (motivo novo "Consumo"; a devolução, "Devolução de consumo"), para o
  histórico do Ajustar estoque. São motivos do sistema: não entram nas opções do popup (`MOTIVOS` em
  `src/lib/estoque.js` é a lista que a pessoa escolhe).
- O movimento de um insumo **nasce marcado como tratado para o Bling** (`enviadoAoBlingEm` preenchido), venha da
  baixa, da chegada ou do Ajustar estoque: senão ficaria pendente para sempre e acenderia o "!" do Bling.
- A devolução usa a mesma chave: soma de volta o que foi baixado e marca `devolvidoEm`.

`ConsumoDeInsumo`: `chave` única, `produtoId`, `origem`, `pedido`, `baixado`, `movimentoId`, `criadoEm`, `devolvidoEm`.

### 7.1 Etiqueta de estoque (50×30)
- Gatilho: o programa do PC confirma a impressão (`registrarResultado` com `ok`). Chave `trabalho:<id>:etiqueta`.
- Quantidade: as etiquetas **físicas** do trabalho, `ceil(n / colunas) × colunas` (3 etiquetas em 2 colunas gastam 4).
- Conta reimpressão e página de teste. Não conta trabalho que falhou nem o "sem confirmação".

### 7.2 Ribbon
- Mesmo gatilho e mesma quantidade, só com Tipo de impressão = Ribbon. Chave `trabalho:<id>:ribbon`.
- Soma em `insumoUsado`; a cada `insumoRendimento` etiquetas, desconta 1 rolo e guarda o resto.

### 7.3 Saquinho zip
- Gatilho: a **primeira** impressão do saquinho (quando `impressoEm` deixa de ser nulo). Chave `saquinho:<id>`.
- Desconta 1 do insumo gravado no saquinho. "Sem saquinho" não desconta.
- Reimpressão não desconta. Cancelado antes de imprimir nunca descontou; cancelado depois não devolve.

### 7.4 Caixa de envio
- Gatilho: a compra da etiqueta de frete dá certo (`comprarEtiqueta`). Chave `envio:<id>:caixa`.
- Desconta 1 do insumo da caixa do envio. "Outra medida" ou caixa sem insumo: nada.
- `cancelarEtiqueta` devolve.

### 7.5 Etiqueta de envio (10×15): 1 por pacote
- **Envio do Rise (Melhor Envio)**: na compra da etiqueta, junto da caixa. Chave `envio:<id>:etiqueta`. Só quando
  `ConfigDeFrete.formatoDeImpressao` é "TERMICA" (A4 ou vazio: nada). O cancelamento **não** devolve (já foi impressa).
- **Venda lida do ML, da LI ou do Bling**: quando a leitura (`aplicarPedidoLido`) grava `statusDoEnvio` em POSTADO ou
  adiante (EM_TRANSITO, ENTREGUE, NAO_ENTREGUE, DEVOLVIDO). Vale também para o pedido lido pela primeira vez já
  postado: a chave garante uma vez só. Chave `pack:<packId>:etiqueta` no carrinho do ML (um pacote, uma etiqueta),
  senão `pedido:<id>:etiqueta`.
- O pedido que tem envio do Rise comprado e não cancelado não desconta pela leitura (já descontou na compra).
- Não descontam: venda sem envio (SEM_ENVIO: retirada, a combinar, serviço), cancelada sem ter sido postada, e envio
  que sai do depósito do próprio ML (Full, `envio.tipo` "fulfillment").
- **Só vendas com data de venda depois de `insumoDesde`.** Sem isso, a primeira leitura depois do deploy descontaria
  as vendas antigas já postadas.
- Etiqueta perdida (enroscou, saiu torta): Ajustar estoque.

## 8. Reposição, aviso e chegada

- **Reposição**: `listarAbaixoDoMinimo` passa a aceitar `conferido OU insumo`. O resto (a caminho, popup de
  fornecedores, rascunho por fornecedor) não muda.
- **Aviso no Telegram**, tipo novo "Insumo abaixo do mínimo", marcável na aba Canais. Vale a mesma conta da lista
  (estoque + a caminho < mínimo): depois de pedir, para de avisar. **Um aviso por queda**: a chave leva o produto, e
  a linha é apagada quando ele volta ao mínimo, como no "produto zerou". Botão "Abrir reposição".
- Insumo fica fora do aviso "Produto que zerou" e dos zerados do resumo das 20h.
- **Chegada** (`lancarEstoqueDoItem` e o Desfazer): no insumo soma no Rise e **não** chama o Bling, **não** cria lote
  de etiquetas e **não** mexe no depósito Virtual (compras do AliExpress e do Mercado Livre).
- Compra feita no Mercado Livre: entra sozinha em Compras como hoje, casada pelo anúncio do vínculo do fornecedor.

## 9. De onde o insumo fica fora

Regra: **insumo nunca é tratado como mercadoria.** Lugares conhecidos, a conferir um a um no plano (ponto de
partida: toda consulta que lista `Produto` e os usos de `servico`):

- Lista de Produtos e os ícones de canal; popups e editores do ML e da LI; Publicar, Cadastrar e Sincronizar recusam.
- Bling: sem ícone, sem "Cadastrar no Bling", fora do "Sincronizar estoque com Bling" e dos saldos lidos.
- Estoque › Etiquetas, o lote inicial e os lotes da chegada. Rota pública `/q/<código>`.
- Chat da loja: as visões públicas do papel `rise_ia`.
- MCP: buscas e listas do catálogo, proposta de produto e de anúncio. `consultarProduto` e `consultarEstoque` pelo
  código continuam respondendo.
- Painel, Indicadores, Métricas de faturamento, relatório semanal, foto mensal dos produtos.
- Peça de kit e peça de produto com peças próprias: a busca de peças não oferece insumo.

## 10. Restrições

- Nenhuma escrita em serviço de fora (Bling, ML, LI, Melhor Envio) nasce desta feature.
- Rotina nova que demore não entra com `await` no laço do worker. A baixa roda dentro de quem a dispara e é curta.
- JavaScript, sem acento em identificador e comentário, texto de tela com acento, dinheiro sem espaço, padrão visual
  das 10 regras, `propsDoFundo` nas janelas, toda ação nova com desfazer.
- Migration aditiva: sem insumo cadastrado, nada no Rise muda de comportamento.

## 11. Testes

`npm run teste:insumos` (Postgres local, sem rede; só escreve `ZZ-INS-*`): regras do cadastro, cada gatilho da seção
7 (inclusive duas vezes o mesmo fato, sem saldo, devolução, a baixa que falha sem derrubar quem chamou, venda
anterior ao `insumoDesde`, carrinho do ML), o ribbon virando o rolo, "Troquei o ribbon" e o desfazer, a reposição, o
aviso uma vez por queda e a chegada sem Bling, sem lote e sem Virtual. Asserções novas nos testes que já existem:
etiquetas, frete, pedidos, compras, telegram, mcp, ia-isolamento e acessos.

## 12. Implantação

1. Deploy com a migration (só com o ok do dono).
2. Carga inicial por script `--simular | --confirmo` (só com o ok do dono): os quatro saquinhos (N1 5×7, N2 6×9,
   N4 8,5×12, N6 12×17,3), a etiqueta 50×30, o ribbon de cera 110×65 e a etiqueta 10×15, com estoque 0.
3. O dono informa o estoque contado, o mínimo de cada um e liga cada caixa de envio ao seu insumo.

## 13. Fica com quem constrói

Nomes de arquivo e de função, o desenho fino da página e do popup do ribbon, o recurso de acesso da tela nova, e a
ordem das tarefas no plano.
