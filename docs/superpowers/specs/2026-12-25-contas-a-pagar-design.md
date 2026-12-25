# Financeiro: Contas a pagar (desenho)

Data: 25/12/2026 (conversa de desenho com o dono, 13 perguntas e 4 partes aprovadas uma a uma). Segunda parte do
Financeiro: o receber está no ar (`2026-12-25-contas-a-receber-design.md`); depois deste vem o Fluxo de caixa, com desenho
próprio. Este documento cobre SÓ o **a pagar**. Nenhum plano e nenhum código antes de o dono aprovar este documento.

## 1. Para que serve

O dono quer abrir o Rise e saber, sem digitar o que o Rise já conhece: **o que tenho a pagar, a quem, quando vence e o
que está atrasado**; e registrar o pagamento quando o dinheiro sai. O Rise já conhece os pedidos de compra (fornecedor,
AliExpress, Mercado Livre) e as recargas do frete; falta transformar isso em contas e somar as despesas que se repetem.

Linha-guia da tela: o operador precisa ver primeiro **o que está atrasado e o que vence hoje**; a ação principal é
**Pagar** (registrar o pagamento).

**O Rise só REGISTRA o pagamento. Nunca paga, nunca transfere, nunca emite.** Bling, Mercado Livre, Mercado Pago, Loja
Integrada e Pagali: só leitura (GET).

## 2. Objetivos, fora de escopo e o que seria um fracasso

**Objetivos**
- Viram conta sozinhos: pedido a fornecedor, compra do AliExpress e do Mercado Livre, recarga do frete e contas fixas
  mensais (decisão do dono: "só dinheiro que sai").
- Conta digitada à mão (com parcelas mensais), inclusive os custos reais de uma importação, ligados ao pedido.
- Cartão de crédito: o Rise monta a fatura de cada cartão, uma conta por mês com as compras dentro.
- Compra em dólar: conta em US$ com estimativa em reais; os reais de verdade entram no pagamento.
- Pagamento total, parcial ou de várias contas, com juros/multa e desconto, conta bancária de saída e Desfazer.
- Categoria de despesa em toda conta.
- Anexos (boleto, nota fiscal, comprovante, outro) em qualquer momento.
- Aviso diário no Telegram: vence hoje, atrasadas e os próximos 3 dias.
- Acessos próprios, separados do receber. MCP com tudo o que a tela faz, menos enviar anexo.
- Guardar o que o Fluxo de caixa vai precisar (seção 12), sem construir nada dele.

**Fora de escopo (decidido)**
- Pagar ou transferir de verdade; ler extrato (OFX); ler código de barras; buscar boletos no banco (DDA).
- Cada etiqueta de frete (sai do saldo já pago pela recarga) e o estudo de importação (é simulação) NÃO viram conta.
- Fluxo de caixa, saldo inicial e transferências entre contas bancárias, conciliação, "mês de referência" da despesa.
- Previsão por semana na tela do a pagar (o dono escolheu "só guardar os dados").
- Contas PAGAS do Bling (o histórico antigo fica lá). Nada é escrito no Bling.
- Enviar arquivo pelo MCP.

**Fracasso, mesmo funcionando**
- A mesma despesa contada duas vezes (a compra E a fatura; a etiqueta E a recarga).
- Uma conta aparecer atrasada depois de paga, ou um pagamento sumir sem rastro.
- A releitura de um pedido apagar o vencimento, o valor ou o pagamento que o dono lançou.

## 3. Abordagens consideradas

1. A mesma tabela do receber (`ContaFinanceira`, que já tem `tipo = PAGAR`), ampliada, e as mesmas telas com os textos
   trocados. Menos código novo e um lugar só para o Fluxo de caixa ler; mexe no que está no ar. Era a recomendada.
2. **Tabelas e telas separadas só para o a pagar (ESCOLHIDA pelo dono: "Crio tudo novo só para o a pagar, sem encostar
   no receber").** Nenhum risco para o receber em produção; duplica mecanismo (baixa, anexos, lista, MCP), e o Fluxo de
   caixa vai ler dois lugares.
3. A mesma tabela, com o cartão em tabelas próprias. A fatura deixaria de ser uma conta comum.

**Consequências da 2, que quem constrói segue:**
- **Não alterar** `src/lib/financeiro/*.js`, `src/components/financeiro/*`, `src/app/financeiro/receber/*`,
  `src/lib/mcp/financeiro.js` nem as tabelas `ContaFinanceira`, `BaixaDeConta`, `AnexoDeConta`, `CobrancaDeConta`. A única
  exceção é `src/app/financeiro/page.jsx` (o cartão "Contas a pagar" deixa de ser "em breve").
- **Importar sem alterar** o que é genérico e puro (`centavos`, `diaDe`, `parcelasManuais` de `financeiro/regras.js`, `emDinheiro` de `lib/dinheiro.js`,
  componentes de `src/components/ui/`, `Campos.jsx` se servir como está). O que precisar mudar é **copiado** para
  `src/lib/financeiro/pagar/` e `src/components/financeiro/pagar/`.
- `ContaBancaria` é **uma lista só**, compartilhada: o pagamento aponta para ela (relação nova no modelo, sem coluna nova
  na tabela dela). A janela de contas bancárias do receber continua sendo o lugar de editá-las; o ⚙ do a pagar abre a mesma.
- `ContaFinanceira.tipo = PAGAR` e o código `CP-` de `numeroDaConta` ficam sem uso; não remover.
- A hora do aviso do Telegram é a de `ConfigFinanceira.telegramHora` (lida, não alterada).

## 4. De onde nascem as contas

| Origem | Quando nasce | Valor | Vencimento | Como é paga |
| --- | --- | --- | --- | --- |
| `COMPRA` (pedido a fornecedor, `PedidoDeCompra.origem = RISE`) | ao **marcar como enviado** | total do pedido, por parcela | o da parcela | à mão |
| `SITE` (AliExpress e Mercado Livre) | quando a compra entra no Rise como paga | o total que o site informa | data da compra | padrão do site: cartão (vai à fatura) ou Pix/saldo (nasce paga) |
| `FRETE` (recarga do Melhor Envio) | ao gerar a recarga pelo Rise (`RecargaDoFrete.status = GERADA`) | o da recarga | o dia | à mão (o Rise não sabe se o Pix foi pago) |
| `MODELO` (conta fixa mensal) | rotina diária, 3 meses à frente | o do modelo (fixo ou "a confirmar") | o dia do modelo | à mão, ou vai à fatura |
| `FATURA` (cartão de crédito) | quando a primeira compra entra nela | soma das compras + ajustes | o dia do cartão | à mão |
| `AJUSTE` (linha da fatura: anuidade, IOF) | o dono lança dentro da fatura | digitado | — | pela fatura |
| `MANUAL` | o dono digita | digitado | digitado | à mão |
| `BLING` (carga única) | script de carga | o do Bling | o do Bling | à mão |

Rascunho de pedido não cria conta. Compra do ML "aguardando pagamento" (rascunho importado) não cria conta.

**Corte:** `ConfigDeContasAPagar.desde` (proposta aprovada: 01/12/2026). Com `desde` nulo, NADA nasce sozinho (só a conta
manual). Pedido enviado antes do corte não gera conta. Modelo mensal e recarga também só geram depois de o corte existir.
**Quem grava o corte:** o campo "Gerar contas das compras a partir de" no ⚙ (entrega 1, vazio ao subir; o dono preenche
quando quiser ligar) ou a carga inicial (entrega 3). Preencher o campo vale para o que for enviado ou importado DALI EM
DIANTE; o que já estava enviado desde a data do corte só ganha conta pela carga inicial (seção 13), que é idempotente.

## 5. Banco (uma migration, aditiva)

Nomes sem acento. Migration com nome **posterior a `20261225d_conta_pagali`** (sugestão `20261226_contas_a_pagar`; conferir
`prisma/migrations` na hora). Só cria tabelas e enums novos e três colunas no `Fornecedor`. Índices únicos parciais ficam
só no SQL (tirar do próximo `migrate diff`, como os outros do projeto).

- **`ContaAPagar`**: `id`, `numero` (sequência própria, mostrado "CP-0001"), `origem` (enum da seção 4),
  `fornecedorId` (`SetNull`) e `nomeDoCredor` (cópia: a conta sobrevive ao fornecedor apagado e serve à digitada),
  `pedidoDeCompraId` (`SetNull`), `parcela` e `parcelas` (a entrada é a parcela 0), `categoriaId` (`Restrict`),
  `descricao`, `moeda` (`BRL` | `USD`), `valor` Decimal(12,2) (na moeda da conta), `valorPago` Decimal(12,2) (na moeda da
  conta; soma dos pagamentos vivos, refeita na mesma transação), `valorDaOrigem` (o que a origem dizia na última vez em que
  a conta a acompanhou: base do aviso "o pedido mudou"; nulo = a próxima sincronização refaz a base em silêncio),
  `vencimento` e `vencimentoOriginal` (Date), `forma` (texto), `valorAConfirmar` (Boolean), `status`
  (`ABERTA` | `PARCIAL` | `QUITADA` | `CANCELADA` | `NA_FATURA`), `quitadaEm`, `cartaoId` (a fatura é deste cartão, ou a
  compra foi neste cartão), `faturaId` (auto-relação: a conta está DENTRO desta fatura), `mesDaFatura` ("2027-01", só na
  fatura), `modeloId` e `mesDoModelo` ("2027-01"), `recargaId`, `blingId`, `documento`, `observacoes`, `editadaAMao`,
  `canceladaAMao` com `motivoDoCancelamento`, `aviso` (Json `{ tipo, texto, em }`), `criadoPor`, `criadoEm`, `atualizadoEm`.
  Únicos parciais (status ≠ CANCELADA): `(pedidoDeCompraId, parcela)` nas origens COMPRA e SITE; `(cartaoId, mesDaFatura)`
  na FATURA; `(modeloId, mesDoModelo)`; `recargaId`; `blingId`. Índices: `(status, vencimento)`, `fornecedorId`,
  `pedidoDeCompraId`, `faturaId`, `categoriaId`.
- **`PagamentoDeContaAPagar`**: `contaId` (Cascade), `valor` (o que ABATE da conta, na moeda dela), `juros` e `desconto`
  (reais, padrão 0), `valorEmReais` (o que saiu do banco: em conta BRL = valor + juros − desconto; em conta USD = digitado),
  `data` (Date), `forma`, `contaBancariaId` (`Restrict`, nulo permitido), `automatico`, `observacao`, `criadoPor`,
  `criadoEm`, `desfeitoEm`, `desfeitoPor`. Pagamento desfeito fica na tabela, só deixa de somar.
- **`AnexoDeContaAPagar`**: `contaId` (Cascade), `tipo` (`BOLETO` | `NOTA_FISCAL` | `COMPROVANTE` | `OUTRO`), `arquivo`,
  `nomeOriginal`, `enviadoPor`, `enviadoEm`. Arquivo em `dados/financeiro/pagar/<contaId>/<32 hex>.<ext>` (dentro de
  `dados/financeiro`, que o backup externo já copia).
- **`CategoriaDeDespesa`**: `id`, `nome` (único), `ativa`, `ordem`. Semeadas com **id fixo** (a conta automática acha pela
  id, não pelo nome, que o dono pode trocar): `mercadoria` Mercadoria para revenda; `insumos` Insumos e embalagens;
  `frete` Frete de envio; `importacao` Importação (frete, despachante, impostos); `impostos` Impostos; `fixas` Despesas
  fixas (aluguel, internet, luz); `sistemas` Sistemas e assinaturas; `servicos` Serviços (contador, terceiros); `taxas`
  Taxas bancárias e do cartão; `retirada` Retirada dos sócios; `outras` Outras. Em uso não se apaga: desativa. As de id
  fixo usadas pelo automático (`mercadoria`, `frete`, `taxas`, `outras`) não se desativam.
- **`CartaoDeCredito`**: `nome` (único), `diaDoFechamento` (1 a 31), `diaDoVencimento` (1 a 31), `ativo`, `ordem`. **Nunca
  número, bandeira com dígitos, validade ou código.** Com fatura viva não se apaga: desativa.
- **`ModeloDeContaMensal`**: `nome`, `fornecedorId` (nulo) e `nomeDoCredor`, `categoriaId`, `dia` (1 a 31), `valor`,
  `valorFixo` (Boolean; falso = nasce "a confirmar"), `forma` (texto) ou `cartaoId`, `status` (`ATIVO` | `PAUSADO` |
  `ENCERRADO`), `criadoPor`, `criadoEm`, `atualizadoEm`.
- **`ParcelaDoPedidoDeCompra`**: `pedidoId` (Cascade), `parcela`, `dias` (nulo; prazo contado do envio) OU `vencimento`
  (Date, nulo; data fixa digitada), `valor` (nulo = divisão igual do que falta), `cartaoId` (nulo), `contaBancariaId`
  (nulo), `formaDoSite` (nulo; `CARTAO` | `PIX_OU_SALDO`). Único `(pedidoId, parcela)`. Serve a dois casos: as parcelas do
  pedido a fornecedor e, no pedido de SITE, UMA linha quando o dono troca a forma só naquela compra.
- **`Fornecedor`** (três colunas): `formaDePagamentoPadrao` (`FormaDePagamentoDaCompra`, nulo), `prazosDePagamento`
  (`Int[]`, dias depois do envio: `[28, 35, 42]`) e `categoriaDeDespesaId` (nulo, `SetNull`).
- **`ConfigDeContasAPagar`** (id "pagar"): `desde` (Date), `padraoAliExpress` e `padraoMercadoLivre` (Json
  `{ forma: "CARTAO" | "PIX_OU_SALDO", cartaoId, contaBancariaId }`).

"Atrasada", "Vence hoje", "A vencer" e "A confirmar" **não são gravadas**: saem do vencimento contra o dia de São Paulo e
de `valorAConfirmar`. `NA_FATURA` e a conta que nasceu paga nunca atrasam.

## 6. Como a conta nasce e acompanha a origem

Regra pura separada do banco e testável sem ele (`contasEsperadasDoPedidoDeCompra(pedido, fornecedor, config, cotacao)`), e
uma função que acerta o banco (`sincronizarContasDoPedidoDeCompra(pedidoId, tx)`), **idempotente**: rodar duas vezes não
muda nada nem sobe `atualizadoEm`. Chamada, dentro da mesma transação quando há uma: em `mudarStatus`, `salvarPedido` e
`reabrirPedido` (`src/lib/compras/banco.js`), no fim da importação do AliExpress (`aliexpress/importacao.js`) e da leitura
das compras do ML (`mercadoLivre/compras.js`). **Nunca `.catch` numa consulta dentro da transação** (25P02, visto no receber).

### 6.1 Pedido a fornecedor

- **Total** = `totaisDoPedido().total` (produtos + IPI + ICMS ST + frete − desconto). Fornecedor em dólar
  (`moedaLista = USD`): conta em `USD`, pelo total em dólar **sem o fator** (a mesma conta do PDF: `dolarSemFator`).
- **Entrada** (`PedidoDeCompra.entrada` > 0): conta "Entrada", parcela 0, já paga na data do envio, com um pagamento
  `automatico` sem conta bancária (o dono completa se quiser). As parcelas dividem o total menos a entrada.
- **Parcelas:** as linhas de `ParcelaDoPedidoDeCompra`. Vencimento = data fixa, ou envio + `dias`. Valor = o digitado; as
  sem valor dividem o resto por igual, com os centavos na última. A soma tem de fechar com o total (validado no Salvar).
- **Pedido novo** copia do fornecedor a forma padrão e os prazos (uma linha por prazo). O dono muda no pedido.
- **Sem forma ou sem prazo:** uma conta só, vencendo no dia do envio, com o aviso `semPrazo` ("Complete a forma e o
  vencimento"). Pix sem prazo vence no dia do envio, sem aviso.
- **Forma cartão:** a parcela leva `cartaoId` e entra na fatura (6.5); sem cartão escolhido, conta comum com o aviso.
- **Pagamento e parcelas continuam editáveis com o pedido FINALIZADO** (caso real: PC-0026 finalizado sem forma). Só o
  CANCELADO trava. É mudança no `salvarPedido`, que hoje recusa pedido fechado: passa a aceitar SÓ o bloco de pagamento.
- **Categoria:** a do fornecedor, senão `mercadoria`.

**Quando o pedido muda** (aprovado pelo dono):

| O que acontece | Conta sem pagamento | Conta com algum pagamento |
| --- | --- | --- |
| Volta para rascunho | cancelada; refeita no novo envio | fica, com o pagamento; no novo envio mostra só o que falta |
| Mudam forma, parcelas, entrada ou valor | refeita (se não `editadaAMao`) | não mexe; aviso `pedidoMudou` ("parcela de R$X para R$Y") |
| Pedido cancelado | cancelada | **encerrada** com o aviso `pedirDevolucao` ("pedir devolução ao fornecedor") |
| Pedido finalizado ou reaberto | nada muda | nada muda |
| Sobra parcela (o pedido passou a ter menos) | cancelada | encerrada, aviso `parcelaSobrou` |

- `editadaAMao` (o dono mudou valor ou vencimento na conta): a sincronização não sobrescreve; só avisa `pedidoMudou`.
  A edição zera `valorDaOrigem`, para o "!" não acusar a edição do próprio dono (regra R14 do receber).
- **Conta encerrada:** a origem acabou com dinheiro já pago. Fica `QUITADA` com o "!", mesmo com só parte paga, e **nunca
  mostra falta** (senão o Rise mandaria pagar o resto de um pedido cancelado). Desfazer o último pagamento a deixa `CANCELADA`.
- `canceladaAMao` não renasce na releitura.
- Pedido excluído (só rascunho ou cancelado se exclui): as contas já estão canceladas e ficam, com `pedidoDeCompraId` nulo.

### 6.2 Compras do AliExpress e do Mercado Livre

- **Uma conta por compra**, quando o pedido importado está ENVIADO, PARCIAL ou FINALIZADO e a data da compra
  (`PedidoAliExpress.dataDoPedido`) é ≥ `desde`. Valor = `PedidoAliExpress.totalInformado` (o que o site cobrou); **nunca**
  `totaisDoPedido`, que dá R$0,00 enquanto o produto não foi casado (8 compras do ML estavam assim em 25/12/2026). Total
  informado zero ou nulo: não gera, e a rotina tenta de novo na próxima leitura.
- **Credor:** o fornecedor marcado ("Ali" ou "ML"); a `descricao` leva a loja do site e o número da compra.
- **Forma:** a linha de `ParcelaDoPedidoDeCompra` da compra, se o dono trocou; senão o padrão do site na configuração.
  - `CARTAO`: a conta nasce `NA_FATURA` do cartão, pela data da compra (6.5).
  - `PIX_OU_SALDO`: nasce `QUITADA`, com pagamento `automatico` na data da compra, saindo da conta bancária do padrão.
  - Sem padrão configurado: nasce `ABERTA`, vencendo na data da compra, com o aviso `semPadrao` ("Diga como esta compra
    foi paga"). Fica vermelha de propósito: é o lembrete de configurar.
- **Trocar a forma numa compra** refaz só a conta dela (sai da fatura ou entra, se a fatura não está paga).
- **Cancelada ou reembolsada no site** (pedido vira CANCELADO, ou `canceladoNoAliExpressEm`): conta sem dinheiro saído é
  cancelada (e sai da fatura); paga, ou em fatura já paga: aviso `conferirReembolso` e fica como está.
- **Categoria:** a do fornecedor marcado, senão `mercadoria`.
- Pagamento `automatico` **não se desfaz à mão**: muda-se a origem (a forma da compra, a entrada do pedido).

### 6.3 Recarga do frete

`pedirRecarga` (`src/lib/frete/saldo.js`) que termina em `GERADA` cria, depois de gravar a recarga, uma conta `FRETE`
**em aberto**: credor "Melhor Envio", categoria `frete`, valor da recarga, vencimento no dia, `recargaId`. A falha ao criar
a conta não derruba a recarga (registra e segue). Recarga `FALHOU` não cria. Recarga feita no site do Melhor Envio o Rise
não vê: conta digitada.

### 6.4 Modelo mensal (contas fixas)

- Rotina `contasFixas` no worker, uma vez por dia (linha na Saúde do Rise), e também ao salvar um modelo: para cada modelo
  `ATIVO`, garante a conta do mês corrente e dos 2 seguintes (3 ao todo), uma por `(modeloId, mesDoModelo)`.
- Vencimento = o `dia` no mês; dia 31 em mês curto cai no último dia. Mês corrente com o dia já passado é criado igual.
- `valorFixo` falso: nasce com `valorAConfirmar`. Editar o valor da conta tira a marca.
- Com `cartaoId`: nasce `NA_FATURA`, pela data do vencimento.
- **Editar o modelo** vale para as contas dele ainda `ABERTA`, sem pagamento e sem `editadaAMao`.
- **Pausar ou encerrar** cancela as futuras em aberto sem pagamento (não `canceladaAMao`: reativar as recria). A tela
  mostra quantas serão canceladas antes; **Reativar** é o Desfazer.
- Conta de modelo cancelada à mão não renasce.

### 6.5 Fatura do cartão

- **Em que fatura entra:** data da compra com dia ≤ `diaDoFechamento` → a fatura que fecha naquele mês; depois → a do mês
  seguinte. O vencimento é o `diaDoVencimento` do mês do fechamento se for depois do fechamento, senão do mês seguinte.
  `mesDaFatura` é o mês do VENCIMENTO. Regra pura, com teste de virada de ano e de mês curto.
- **Parcelado no cartão** (pedido a fornecedor com N parcelas no cartão): a parcela k entra na fatura k−1 meses depois.
- A fatura é uma `ContaAPagar` de origem `FATURA`, criada quando a primeira conta entra nela; **não existe fatura vazia**
  (ficou sem conta e sem pagamento: cancelada).
- **Valor** = soma das contas com `faturaId` nela (status `NA_FATURA`), incluindo os `AJUSTE`; refeito na mesma transação
  de cada entrada, saída ou edição. Categoria da fatura: `outras` (a tela mostra "(várias)"; as categorias de verdade
  estão nas contas de dentro, e é por elas que o Fluxo de caixa vai classificar).
- **As contas de dentro não somam** nos totais, no Telegram nem em "Em aberto": quem soma é a fatura.
- **Pagar** a fatura inteira → as de dentro viram `QUITADA` (com `quitadaEm` da fatura). Parcial → fatura `PARCIAL`, as de
  dentro seguem `NA_FATURA`. **Desfazer** o pagamento devolve as de dentro a `NA_FATURA`.
- **Fatura `QUITADA` não recebe conta nova:** a compra que chega depois vai para a próxima fatura aberta do cartão, com o
  aviso `faturaJaPaga`. Fatura `PARCIAL` ainda recebe.
- **Tirar da fatura** (janela da fatura, só com a fatura não quitada): a conta volta a `ABERTA`, vencendo na data dela.
- **+ Ajuste:** linha `AJUSTE` (descrição, valor, categoria; padrão `taxas`). Valor negativo é permitido (estorno, crédito).
- Fatura não se cancela à mão com contas dentro; esvazie-a antes.
- Cartão em dólar (compra internacional na fatura) fica como ajuste digitado em reais.

### 6.6 Conta digitada

Credor (fornecedor do cadastro ou nome digitado), descrição, categoria (obrigatória), valor, 1º vencimento, nº de parcelas
(1 a 60; gera N contas mensais, centavos na última, `parcelasManuais`), forma ou cartão, documento, observações e,
opcional, o pedido de compra a que pertence (custos da importação, frete FOB pago à transportadora). Moeda só reais.

## 7. Dólar

- Conta `USD`: `valor` e `valorPago` em dólares. A estimativa em reais (lista, topo, Telegram, MCP) = o que falta ×
  cotação do dia (`garantirCotacaoDoDia`, PTAX, a mesma do resto do Rise), mostrada com "≈" e nunca gravada.
- **Pagar:** "Dólares pagos" (`valor`) e "Reais que saíram" (`valorEmReais`, o contrato de câmbio com IOF e tarifa); os
  dois obrigatórios. Juros e desconto não aparecem. A cotação efetiva (reais ÷ dólares) é mostrada no histórico.
- Parcial é controlado em dólar (sinal de 30% e saldo no embarque).
- "Pago no mês" soma sempre `valorEmReais`.
- Frete internacional, despachante e impostos da importação: contas digitadas em reais, ligadas ao pedido.

## 8. Regras do pagamento

- Transação com a conta travada (`FOR UPDATE`); o que falta é conferido **depois** da trava. A tela e o MCP mandam a falta
  que a pessoa viu (`faltaVista`): diferente = recusa com `mudou` (clique duplo e resposta perdida nunca pagam em dobro).
- `valor` > 0 e até o que falta (centavos); `juros` ≥ 0; `desconto` ≥ 0 e ≤ `valor`. **Com desconto, a conta quita quando
  `valor` chega ao que falta** (conta R$1.000,00, desconto R$30,00: abate R$1.000,00 e saem R$970,00).
- Data não futura. Conta `CANCELADA` ou `NA_FATURA` recusa (a de dentro se paga pela fatura).
- Conta com `valorAConfirmar` pede a confirmação do valor na própria janela (o valor digitado vira o da conta).
- **Lote** ("Pagar marcadas", até 200): uma data, forma e conta de saída; paga o que falta de cada uma, uma transação por
  conta; a que falha não desfaz as outras e volta com o motivo. Sem juros nem desconto no lote; conta em dólar e conta "a
  confirmar" não entram no lote (desabilitadas com o motivo).
- **Desfazer:** marca o pagamento desfeito, refaz a soma e o status. Nunca apaga. Automático não se desfaz à mão.
- **Cancelar conta:** só sem pagamento vivo, com motivo.
- Status sai sempre de uma função só (`statusPeloPago`), como o `statusPeloRecebido` do receber.
- Toda ação que grava passa pelo `comAtividade` (registro de atividades).

## 9. Tela

Financeiro: o cartão **Contas a pagar** deixa de ser "em breve", com o detalhe vivo ("2 atrasadas · R$1.240,00" em
vermelho, "3 vencem hoje" ou "Tudo em dia"), só para quem tem o acesso.

**`/financeiro/pagar`**

```
← Financeiro   Contas a pagar                    [?] [⚙] [Contas fixas] [+ Nova conta]

 Atrasadas       Vence hoje      Próximos 7 dias   A pagar (total)    Pago no mês
 R$240,00 (1)    R$1.380,00 (2)  R$2.150,00 (3)    R$9.870,00 (14)    R$6.420,00

 [Todas] [Fornecedores] [Sites] [Cartões] [Fixas] [Outras]    Situação: [Em aberto ▾]
 [buscar nome, pedido, nº...]  [vencimento de __ até __]              25 | 100  ‹ 1/2 ›

 ☐ Vencimento ▲  A quem pagar   Descrição          Categoria    Parc.  Valor       Falta       Situação
 ☐ 22/12 (3 d)   Contador       Honorários dez.    Serviços     1/1    R$240,00    R$240,00    ● Atrasada      [Pagar]
 ☐ 25/12         Fortek         PC-0073            Mercadoria   1/3    R$1.000,00  R$1.000,00  ● Vence hoje 📎 [Pagar]
 ☐ 05/01         NexMind        PC-0027            Mercadoria   1/2    US$1.200,00 ≈R$6.600,00 ● A vencer      [Pagar]
 ☐ 10/01         Nubank         Fatura jan · 6 compras  (várias) 1/1   R$1.526,61  R$1.526,61  ● A vencer      [Pagar]
 ☐ 20/01         Receita        DAS Simples        Impostos     1/1    ~R$900,00   ~R$900,00   ● A confirmar ! [Pagar]

 [Pagar marcadas (2)]
```

- Botões de filtro por origem: Fornecedores (`COMPRA`), Sites (`SITE`), Cartões (`FATURA`), Fixas (`MODELO`), Outras
  (`MANUAL`, `FRETE`, `BLING`). Situações: Em aberto (padrão), Atrasadas, Vencem hoje, Próximos 7 dias, A confirmar, Pagas
  no mês, Pagas, Na fatura, Canceladas, Todas.
- "Em aberto" = `ABERTA` e `PARCIAL`: não mostra `NA_FATURA` nem o que nasceu pago.
- Os cinco números do topo filtram ao clicar. "Próximos 7 dias" começa amanhã. Dólar entra pela estimativa.
- Padrões do projeto, sem exceção: `CabecalhoOrdenavel` em todas as colunas (ordem no banco; Falta e Situação em memória),
  `NavegacaoDoTopo` (25/100), `LembrarLista`, cabeçalho fixo, `emDinheiro` (sem espaço), datas de São Paulo, texto cortado
  com bolha, `BolhaDeAjuda`, `propsDoFundo`, "Sair sem salvar?", `ConclusaoDoEnvio` no sucesso, exclusão com janela.
- Situação (ponto + texto): Atrasada (vermelho, com os dias), Vence hoje (âmbar), A vencer (cinza), A confirmar (âmbar),
  Parcial (azul), Paga (verde), Na fatura (cinza), Cancelada (riscado). 📎 = tem anexo; "!" = `aviso`, texto na bolha.

**Janela de pagamento**

```
 Pagar CP-0031 · Fortek · PC-0073 parcela 1/3
 Data [25/12/2026]     Conta de saída [Banrisul ▾]     Forma [Boleto ▾]
 Valor [R$1.000,00]    Juros/multa [R$0,00]    Desconto [R$0,00]
 Sai do banco: R$1.000,00
 Observação [__________]         [📎 Anexar comprovante]
                                         [Cancelar]  [Registrar pagamento]
```

Valor e Desconto, e o par Dólares/Reais, seguem o padrão "campos que se complementam" (dentro de uma faixa que os envolve).

**Janela da conta** (clique na linha), em abas: **Dados** (credor, pedido com link, categoria, valor, vencimento com
"original: dd/mm" quando mudou, forma ou cartão, documento, observações; valor de conta de pedido só muda com confirmação
e marca `editadaAMao`; valor de fatura não se edita), **Pagamentos** (com Desfazer em cada um), **Anexos** (enviar, baixar,
excluir com janela; mostra também, só leitura, os comprovantes e as notas fiscais já anexados no pedido de compra da conta)
e, só na fatura, **Compras da fatura** (lista com a **foto** do primeiro produto de cada compra via `FotoComLupa`,
descrição, categoria, valor, "Tirar da fatura" e "+ Ajuste"). Rodapé: Cancelar conta · Salvar.

**Outros lugares**
- **⚙**: categorias, cartões e padrão de pagamento dos sites (janela em abas), e o atalho para as contas bancárias.
- **Contas fixas**: janela com a lista dos modelos (nome, credor, categoria, dia, valor, forma, situação) e criar, editar,
  pausar, encerrar e reativar.
- **Pedido de compra**, bloco Pagamento: tabela das parcelas (prazo em dias ou data, valor; soma conferida com o total) e,
  depois de enviado, a situação de cada conta com o link (só com `dado.financeiro` e a tela do a pagar em ver). No pedido
  de site, a escolha "Como foi paga" (padrão do site / cartão X / Pix ou saldo). O pagamento NÃO é registrado ali.
- **Cadastro do Fornecedor**: forma padrão, prazos ("28/35/42") e categoria padrão. O texto livre `condicoesPagamento`
  continua como está.
- **Tour** (`TourGuiado`, `src/lib/tour/contasAPagar.js`), só pelo "?".
- A tela nova passa pelo Padrão visual (10 regras) e por `frontend-design` + `ecc:make-interfaces-feel-better`.

## 10. Telegram

Tipo novo `contasAPagar` (aba Canais, nasce marcado), **uma mensagem por dia** a partir de `ConfigFinanceira.telegramHora`,
só quando há algo. Chave `contas-pagar:<dia>`.

```
Contas a pagar: 2 vencem hoje (R$1.380,00) · 1 atrasada (R$240,00) · 3 nos próximos 3 dias (R$2.150,00)
• Fortek · R$1.000,00 · hoje
• Aluguel · R$380,00 · hoje
• DAS Simples · valor a confirmar · em 2 dias
```

Até 5 linhas (atrasadas, depois hoje, depois os próximos 3 dias) e o botão "Abrir no Rise". Entram `ABERTA` e `PARCIAL`,
incluída a fatura; ficam fora `NA_FATURA` e o que nasceu pago. Recebe quem já recebe os avisos (regra da C1) **e** tem
`dado.financeiro` e `tela.financeiro.pagar` em ver.

## 11. Acessos, MCP e onde mora

- **Recursos novos:** `tela.financeiro.pagar` (ver = lista, janelas e anexos; editar = criar, editar, anexar, contas fixas,
  configuração, ajustar fatura; excluir = cancelar conta sem pagamento vivo) e `acao.financeiro.pagar` (registrar pagamento
  e desfazer). Tudo exige também `dado.financeiro`. Separados dos do receber: um não dá o outro. Delegáveis;
  Administrador recebe na semeadura, as outras funções não. Editar as parcelas no pedido de compra segue o acesso do
  pedido (`tela.compras.pedidos` editar); ver a situação das contas ali pede o financeiro.
- Rota de download `/api/financeiro/pagar/anexos/<id>` (403 sem acesso, `no-store`, formato conferido pelos bytes: PDF,
  JPG, PNG, até 20 MB).
- **MCP** (`src/lib/mcp/contasAPagar.js`, pelas MESMAS funções da tela e o mesmo acesso):
  - leitura (4): `resumoDasContasAPagar`, `listarContasAPagar` (origem, situação, categoria, credor, pedido, período,
    busca), `lerContaAPagar` (dados, pagamentos, compras da fatura e a lista de anexos, sem os bytes) e
    `lerConfiguracaoDoAPagar` (categorias, cartões, padrão dos sites, contas fixas, corte);
  - escrita em dois passos (9, `doisPassos.js`, prévia sem `confirmo`): `criarContaAPagar`, `editarContaAPagar`,
    `pagarConta` (com `faltaVista`), `pagarContas` (com `faltasVistas`), `desfazerPagamento`, `cancelarContaAPagar`
    (motivo), `salvarContaFixa` (criar, editar, pausar, encerrar, reativar), `ajustarFatura` (ajuste, tirar compra) e
    `configurarContasAPagar` (categorias, cartões, padrão dos sites);
  - `montarPedidoDeCompra` (existente) passa a aceitar as parcelas; `lerPedidoDeCompra` devolve as parcelas e, com o
    acesso financeiro, a situação das contas;
  - **anexo só na tela** (o MCP não recebe arquivo). Do credor só o nome; telefone, e-mail e CPF/CNPJ em texto livre saem
    mascarados, e texto com a máscara é recusado na gravação (R24 do receber). Cada escrita confirmada vira
    `mcp.<ferramenta>` nas atividades.
- **Código:** `src/lib/financeiro/pagar/` (`regras.js` puro: situação, totais, fatura do mês, parcelas esperadas;
  `banco.js`; `pagamento.js`; `doPedidoDeCompra.js`; `fatura.js`; `modelos.js`; `arquivos.js`; `avisos.js`; `lista.js`),
  `src/app/financeiro/pagar/` e `src/components/financeiro/pagar/`.
- **Teste novo `npm run teste:pagar`** (Postgres local, sem rede; só escreve ZZ-PAG-*), **escrito antes do código**:
  regras puras; nascimento e sincronização do pedido (releitura sem mudança, cada linha da tabela 6.1, entrada, sem
  prazo, finalizado editável); sites (total informado, padrão, troca de forma, reembolso, total zero); recarga; modelos
  (3 meses, dia 31, pausar e reativar, editar); fatura (mês certo, virada de ano, parcelado, ajuste, pagar, desfazer,
  fatura paga, tirar); dólar; pagamento (parcial, duplo ao mesmo tempo, juros, desconto, desfazer, lote); anexos; aviso do
  Telegram; acessos; MCP. O `teste:acessos`, o `teste:mcp`, o `teste:compras`, o `teste:aliexpress`, o `teste:compras-ml`,
  o `teste:frete` e o `teste:financeiro` continuam passando.

## 12. O que fica gravado para o Fluxo de caixa

| O Fluxo vai precisar de | Onde está |
| --- | --- |
| Quando deve sair | `vencimento` das contas `ABERTA`/`PARCIAL` (a fatura, não as de dentro) |
| Quando saiu, de qual conta bancária e quanto | `PagamentoDeContaAPagar.data`, `contaBancariaId`, `valorEmReais` |
| Para quê | `categoriaId` (na fatura, as categorias das contas de dentro) |
| Certo ou estimado | `valorAConfirmar` e `moeda = USD` |
| Sem dobrar | `NA_FATURA` não soma; etiqueta não vira conta |

Ficam para o desenho do Fluxo: saldo inicial, transferências (Pagali → banco, Mercado Pago → banco) e conciliação.

## 13. Cargas (na VPS, depois do "sobe"; simulação antes, gravação só com o ok do dono)

1. **`scripts/pagar-carga-inicial.js --simular | --confirmo --desde=2026-12-01`**: grava o corte e roda a sincronização
   nos pedidos de compra enviados desde ele. Antes dela o dono configura os cartões e o padrão dos sites (senão as compras
   de site nascem com o aviso `semPadrao`). O `--simular` lista quantas contas, de que origem e o total. Repetida, cria 0.
   As de fornecedor entram abertas e o dono marca as que já pagou ("Pagar marcadas").
2. **Bling, contas a pagar EM ABERTO, uso único.** A API de contas a pagar do Bling **nunca foi lida pelo Rise**: a
   primeira tarefa é uma medição só GET (`/contas/pagar`: campos, filtro de situação, paginação; lembrar que
   `/contas/receber` com período maior que um ano devolve vazio sem erro: buscar em janelas). Depois
   `scripts/pagar-carga-do-bling.js --simular` mostra a lista (quantas, de quem, quanto, vencimentos) para o dono tirar o
   lixo, e `--confirmo` grava como `BLING`, com `blingId` (repetir cria 0), credor = fornecedor do Rise pelo CNPJ ou pelo
   nome, senão o nome digitado, categoria `outras`. De qualquer data: em aberto é dívida. Conta do Bling que é de um pedido
   que o Rise já transformou em conta (mesmo fornecedor e valor, vencimento próximo) aparece marcada "possível duplicada"
   na simulação e não é gravada sem o dono dizer.

## 14. Entregas (um desenho, três entregas, cada uma utilizável sozinha)

| Entrega | O que traz |
| --- | --- |
| 1 | Migration inteira; tela, conta digitada, categorias, pagamento com juros e desconto, anexos, Telegram, acessos, MCP; conta do pedido a fornecedor em reais (prazos no Fornecedor, parcelas no pedido) |
| 2 | Cartões e fatura; compras do AliExpress e do Mercado Livre; recarga do frete; modelos mensais |
| 3 | Compras em dólar; carga inicial das compras; medição e carga do Bling |

A migration vai inteira na entrega 1 (uma só, aditiva). Na entrega 1, forma "cartão" e fornecedor em dólar ainda não
geram fatura nem conta em US$: a conta nasce comum em reais com o aviso, e as entregas 2 e 3 trocam isso.

**Antes de construir:** conferir de novo o `git status`/`git log` (em 25/12/2026 o ramo `financeiro-baixa-li` JÁ está na
main, commit `86e4e4ba`, ainda sem deploy); trabalhar num worktree com banco de teste próprio; deploy só com o "sobe".

## 15. Decisões desta sessão (o dono não ditou; conferir)

1. A fatura é uma conta a pagar comum com as outras dentro (`faturaId`), e os ajustes são contas `AJUSTE`.
2. A recarga do frete nasce **em aberto** (o Rise não sabe se foi paga).
3. A entrada vira a parcela 0, paga na data do envio, sem conta bancária.
4. Compra que chega com a fatura já paga vai para a próxima fatura aberta, com aviso; a fatura paga não reabre.
5. Com `desde` nulo nada nasce sozinho; o corte vale também para modelos e recargas.
6. Compra de site sem padrão configurado nasce aberta e vermelha, com o aviso.
7. Total da compra de site = o total informado pelo site, não a soma dos itens do Rise.
8. Pagamento do pedido de compra editável também no FINALIZADO.
9. Lote sem juros, sem desconto, sem dólar e sem "a confirmar".
10. Desconto abate a conta pelo valor cheio (quita com menos dinheiro saindo).
11. Prazos do fornecedor em campo próprio (`Int[]`), sem reaproveitar o cadastro de Condições de pagamento das vendas.
12. Categorias com id fixo; quatro delas não se desativam.
13. Os filtros de cima são por origem; a categoria é coluna que ordena.
14. Sem aba "Cobranças" e sem pagamento na tela do pedido de compra.
15. A migration inteira vai na entrega 1.
16. O corte é um campo no ⚙, vazio ao subir: até o dono preenchê-lo, nenhuma conta nasce sozinha. O que já estava
    enviado só entra pela carga inicial (entrega 3).
17. Revisão deste documento feita pela própria sessão, sem subagente (preferência do dono de 05/10 e 12/10/2026).

## 16. Deixado para quem constrói

Nomes exatos de funções e componentes; o desenho fino das janelas (dentro das 10 regras); os textos do tour; a divisão em
tarefas de cada plano (um plano por entrega); se a busca aceita "CP-12" e "PC-73" como o receber aceita "CR-12" e "PV311".
