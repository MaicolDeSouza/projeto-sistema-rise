# Financeiro: Contas a receber (desenho)

Data: 25/12/2026. Pedido do dono: "construir o card de contas a receber e a pagar dentro do financeiro"; "O Rise será
o local principal"; "Comece pelo receber, depois a pagar e por último fluxo de caixa"; "esse módulo é bem importante".
Este documento cobre SÓ o **a receber**. O a pagar e o fluxo de caixa terão desenho próprio, mas a base (tabelas e
componentes) nasce aqui pensada para os três.

## 1. Para que serve

Hoje o dono controla o que tem a receber no Bling. Ele quer abrir o Rise e saber, sem digitar nada: **quem me deve,
quanto, e o que está atrasado**; e dar baixa quando o dinheiro entra. O Rise já lê todas as vendas (ML, Loja Integrada,
Bling) desde 01/11/2026, com parcelas, vencimentos e o que o Mercado Pago credita; falta transformar isso em contas.

Linha-guia da tela: o operador precisa ver primeiro **o que está atrasado e o que vence hoje**; a ação principal é
**Receber** (dar baixa).

## 2. Objetivos, fora de escopo e o que seria um fracasso

**Objetivos**
- Toda venda vira conta(s) a receber sozinha, uma por parcela.
- Conta criada à mão (um serviço, um empréstimo, algo fora das vendas).
- Baixa total ou parcial, com data, valor, forma e conta bancária de destino (Banrisul, Nubank, Mercado Pago...); Desfazer.
- Anexos em qualquer momento, **inclusive antes do pagamento** (pedido do dono): boleto emitido, comprovante que o
  cliente mandou, outro.
- Anotar cobranças (quem falou, quando, próximo contato).
- Aviso diário no Telegram do que vence hoje e do que está atrasado.
- Dinheiro do Mercado Livre baixa sozinho quando o Mercado Pago libera.

**Fora de escopo (decidido)**
- Emitir boleto ou Pix pelo Rise (o dono emite no Banrisul ou no Nubank; no Rise só anexa/anota).
- Ler ou escrever "contas a receber" do Bling. As contas antigas do Bling **não são trazidas** (decisão do dono).
- Conciliação com extrato bancário (OFX), juros e multa automáticos, régua de cobrança automática.
- Contas a pagar e fluxo de caixa (próximos desenhos).

**Fracasso, mesmo funcionando**
- Uma conta aparecer "atrasada" quando o dinheiro já entrou (o dono para de confiar na tela).
- A mesma venda gerar a conta duas vezes, ou a releitura da venda apagar uma baixa ou um vencimento que o dono mudou.
- Uma baixa sumir sem rastro.

## 3. Abordagens consideradas

1. **Tabela própria de contas no Rise (ESCOLHIDA pelo dono).** Cada parcela é uma linha gravada; nasce da venda ou à mão;
   baixas, anexos e cobranças são dela. Serve para o a pagar (muda o tipo) e para o fluxo de caixa. Mais trabalho agora.
2. Calcular na hora a partir das parcelas das vendas e guardar só as baixas. Mais rápido, mas não comporta conta manual,
   vencimento alterado nem baixa parcial sem remendo, e não serve ao a pagar.
3. Espelhar as contas do Bling (ler sempre e mandar as baixas). O Bling continuaria o lugar principal, o contrário do
   pedido, e essa parte da API nunca foi medida.

## 4. Os três tipos de "a receber"

| Tipo | Quem paga | Valor da conta | Vencimento | Baixa |
| --- | --- | --- | --- | --- |
| **A prazo** (pedido do Bling: proposta, venda digitada, rascunho de venda) | o cliente, por boleto/Pix/transferência | o valor da parcela | o da parcela | **manual** |
| **Mercado Livre** | o Mercado Pago | o líquido que o Mercado Pago credita (`mercadoPago.liquido`); antes dessa leitura, total − comissão − tarifa − frete do lucro real/estimado | a data de liberação (`mercadoPago.liberacao`); antes dela, data da venda | **automática** quando `mercadoPago.liberado` |
| **Loja Integrada, cartão** | o **Mercado Pago** (a mesma conta do ML; dono em 25/12/2026: "pode pegar por lá") | o líquido que o Mercado Pago credita | a liberação do Mercado Pago | **automática** quando liberado, como no ML |
| **Loja Integrada, Pix e boleto** | o **Pagali** (pagamentos da LI) | o valor pago menos a taxa das "Taxas de venda" da LI | data do pagamento aprovado + prazo configurável (padrão 0 dia) | automática pela API do Pagali se o dono conseguir a chave; senão **manual em lote** (ver 4.1) |

A lista abre no filtro **A prazo**: é onde há cobrança. ML e LI são conferência.

**Só a conta A prazo (e a manual) fica "Atrasada".** ML e LI passadas do vencimento aparecem como **"Aguardando
liberação"** / **"Aguardando repasse"** (âmbar), nunca em vermelho, e ficam fora do número de atrasadas do cartão do
Financeiro e do Telegram (achado da revisão: a leitura do Mercado Pago é a cada 6 h, e a LI não tem leitura nenhuma).
Na LI é **uma conta por venda** (a LI não informa vencimento por parcela do cartão); a data do pagamento é a do
histórico de situações (`pagoEmDaLI`). Parcela do Bling sem vencimento ("0000-00-00") usa a data da venda. O líquido
do ML já inclui o frete do comprador (não somar de novo).

Pedido do Bling "à vista" (uma parcela, vence no dia) também é conta a prazo: o dono dá baixa quando o Pix cai.

### 4.1 Loja Integrada: de onde vem a informação (MEDIDO em 25/12/2026)

**Resultado da medição (25/12/2026, na VPS, só GET; os 25 pedidos da LI no Rise, de 04/11 a 16/12/2026): BATE.** O texto
abaixo desta lista é o que se sabia antes de medir.

- **Pix (Pagali):** `externalId` da transação = número do pedido da LI, e `id` da transação = `pagamentos[0].transacao_id` do
  pedido na LI, nos 21 pedidos em Pix. Os 14 pagos têm transação `paid` com o mesmo valor e UM recebível `credit`/`paid`; os 7
  cancelados estão `expired`, sem recebível.
- **Líquido do Pix** = `amount` − `fee` do recebível. A taxa é 1% com os centavos cortados (R$45,90 paga R$0,45), então usa-se a
  `fee` lida, nunca o cálculo. Nos 14: R$2.614,69 vendidos, R$2.588,61 líquidos.
- **Data:** o dinheiro cai no mesmo dia. `paymentDate` é a meia-noite de São Paulo do dia do pagamento, ANTES da hora da venda:
  procurar o recebível só pelo `transactionId`, sem `de` (com `de` = hora da transação volta vazio).
- **Para onde vai:** cai no saldo do Pagali (`account: "tenant"`) e sai para o banco por `/v1/transfers` (`isAutoTransfer`; visto
  um de R$1.000,00 em 07/12/2026), que aparece em `/v1/payables` como `debit`: filtrar `type = credit`.
- **Cartão (Mercado Pago):** `GET /v1/payments/search?external_reference=<número do pedido>` com o token do ML acha o pagamento, e
  o `id` = `transacao_id` da LI, nos 4 pedidos. Os 3 aprovados têm o mesmo valor, `net_received_amount` (tarifa de cerca de 4%) e
  `money_release_date` 30 dias depois, já `released`. O cancelado está `rejected`, com líquido 0 e `money_release_status` `pending`.
- **Separar os meios:** `forma_pagamento.codigo` `proxy-pagali-v2-pix` / `proxy-mercadopago-v1-cartao`; `pagamento_tipo`
  `instantPayment` / `creditCard`.
- **Não medido, por não haver caso:** boleto, cartão parcelado e venda paga e depois estornada (Pix ou cartão). A baixa automática
  tem de deixar esses para conferência manual quando algo não casar.
- **Defeito achado:** as Taxas de venda da LI são gravadas como `pix`/`cartao_credito`, e o pedido traz `instantPayment`/
  `creditCard`: `taxaCobradaNaLI` e o prazo `repasseLI` nunca casam. Na VPS as taxas estão vazias, então a conta da LI nasce pelo
  valor cheio e o lucro real da LI sai sem a taxa do pagamento.

- **Cartão pelo Mercado Pago:** o Rise já lê o Mercado Pago com o token do ML (`mpGet`, `clienteML().mp`), mas só para
  pagamentos de pedidos do ML. Para a LI falta **medir** (só GET, na VPS, com o ok do dono) como achar o pagamento de um
  pedido da LI: candidato `GET /v1/payments/search?external_reference=<número do pedido da LI>`; se não casar, por data e
  valor. A primeira tarefa do plano é essa medição em 2 ou 3 pedidos reais de cartão. Achado, a conta usa
  `resumoDoMercadoPago` igual ao ML e guarda o resumo no pedido (`PedidoDeVenda.mercadoPago`). Não achado, o cartão da LI
  cai na regra do Pix (manual em lote) e o documento é atualizado.
- **Pix pelo Pagali: a API EXISTE** (documentação pública lida em 25/12/2026, `docs.pagali.com.br`, OpenAPI 3.1 "InfraPSP",
  servidor `https://api.pagali.com.br`; nada foi chamado de verdade). O que ela descreve, só GET:
  `/v1/transactions` (filtros `externalId`, `externalSaleChannel`, `method`, `status`, `createdAtGte/Lte`; a transação tem
  `amount`, `status`, `paidAt`, `method` pix/credit_card/boleto, `externalId`), `/v1/payables` (o que entra na conta: `amount`,
  `fee`, `paymentDate`, `status` waiting_funds/paid/canceled, `transactionId`, `transferId`), `/v1/transfers` (os saques, com
  `isAutoTransfer` e `status`), `/v1/balance` e `/v1/operations/statement` (extrato em csv/xlsx). Valores em centavos, datas
  em UTC. Autenticação `Authorization: Bearer {apiKey}.{apiSecret}`; a chave se cria "pelo dashboard" ou por
  `POST /v1/auth/api-keys` (papéis merchant, custom, integration; pede código de verificação e sessão do usuário).
  **O lojista CRIA a chave** (print do dono em 25/12/2026: painel do Pagali › Configurações avançadas › Chaves de API ›
  "Gerar nova chave"; a tela diz "acessar dados sobre pedidos, saques, extratos"; já existe lá a chave "Integração com
  Loja Integrada", que não é nossa e não se mexe). **O Pagali também faz os BOLETOS da LI** (dono, mesmo dia): Pix e boleto
  da LI seguem a mesma regra (`method` pix ou boleto).
  **Chave colada em 25/12/2026 (dono, no cartão da VPS; "Salvar e testar" deu certo):** o painel entrega **um código só, no
  formato `chave.segredo`**; antes do ponto é a Chave e depois do ponto é o Segredo (os dois campos do cartão). O painel **não
  ofereceu chave só de leitura nem restrição por IP**: a chave em uso é a normal, que também saca. A proteção fica do lado do
  Rise (conector só GET, base fixa, segredo cifrado e fora dos logs).
  **Ordem no plano:** (1) cartão "Pagali" em Integrações, onde o dono cola a chave e o segredo (cifrados em `Conexao`,
  serviço novo `PAGALI`; nunca no chat nem no `.env`), com "Testar" = `GET /v1/balance`; (2) medição de 2 ou 3 transações
  reais, só GET, na VPS; (3) conector `src/lib/integracoes/pagali.js` (só GET, auditado em `LogIntegracao`) e a conta de
  Pix/boleto pelo `payable` (líquido = `amount` − `fee`, vencimento = `paymentDate`, baixa automática quando `paid`), como o
  Mercado Pago. Enquanto não houver chave ou a medição falhar: baixa manual em lote.
- Como separar cartão de Pix: `pagamento[].tipo`/`forma` do pedido da LI (medir os códigos reais na mesma tarefa).

## 5. Banco (uma migration, aditiva)

Nomes sem acento, como o resto do schema.

- **`ContaFinanceira`**: `id`, `numero` (sequência, mostrado "CR-0001"), `tipo` (`RECEBER` | `PAGAR`; só RECEBER é usado
  agora), `origem` (`VENDA` | `MANUAL`), `grupo` (`A_PRAZO` | `MERCADO_LIVRE` | `LOJA_INTEGRADA` | `OUTRO`),
  `pedidoId` (PedidoDeVenda, `SetNull`), `parcela` e `parcelas` (posição e total), `clienteId` (`SetNull`) e
  `nomeDaPessoa` (cópia, para a conta sobreviver ao cliente apagado e para a manual sem cadastro), `descricao`,
  `valor` Decimal(12,2), `valorBaixado` Decimal(12,2) (soma das baixas vivas, mantida na mesma transação),
  `vencimento` (Date), `vencimentoOriginal` (Date, o da venda), `forma` (texto da venda), `status`
  (`ABERTA` | `PARCIAL` | `QUITADA` | `CANCELADA`), `quitadaEm`, `observacoes`, `documento` (texto livre: nosso número do
  boleto, id do Pix), `canceladaAMao` (Boolean, com `motivoDoCancelamento`), `editadaAMao` (Boolean: o dono mudou valor ou vencimento; a releitura da venda não sobrescreve),
  `aviso` (Json nulo: `{ tipo, texto, em }`, o "!"), `proximoContato` (Date), `criadoPor`, `criadoEm`, `atualizadoEm`.
  Único parcial `(pedidoId, parcela)` quando `origem = VENDA` e status ≠ CANCELADA (só no SQL; tirar do próximo
  `migrate diff`). Índices: `(tipo, status, vencimento)`, `clienteId`, `pedidoId`.
- **`BaixaDeConta`**: `contaId` (Cascade), `valor`, `data` (Date, o dia em que o dinheiro entrou), `forma`,
  `contaBancariaId` (nulo), `automatica` (Boolean), `observacao`, `criadoPor`, `criadoEm`, `desfeitaEm`, `desfeitaPor`.
  Baixa desfeita **fica na tabela** (rastro), só deixa de somar.
- **`AnexoDeConta`**: `contaId` (Cascade), `tipo` (`BOLETO` | `COMPROVANTE` | `OUTRO`), `arquivo`, `nomeOriginal`,
  `enviadoPor`, `enviadoEm`. Arquivo em `dados/financeiro/<contaId>/<32 hex>.<ext>`.
- **`CobrancaDeConta`**: `contaId` (Cascade), `em`, `quem`, `texto`, `proximoContato` (Date). Molde do `ContatoDaProposta`.
- **`ContaBancaria`**: `nome` (único), `ativa`, `ordem`. Semeadas: Banrisul, Nubank, Mercado Pago, Caixa (dinheiro).
  Editável numa janela pequena da própria tela (engrenagem).
- **`ConfigFinanceira`** (id "financeiro"): `repasseLI` (Json `{ "<forma>": dias }`), `telegramHora` (padrão 8),
  `desde` (Date: vendas anteriores não geram conta).

"Atrasada", "vence hoje" e "a vencer" **não são gravadas**: saem de `vencimento` contra o dia de São Paulo.

## 6. Como a conta nasce e acompanha a venda

Uma função só, `sincronizarContasDoPedido(pedidoId, tx)` (`src/lib/financeiro/doPedido.js`), chamada no fim do
`aplicarPedidoLido` (dentro da mesma transação) e no recálculo do Mercado Pago. Regra pura separada
(`contasEsperadasDoPedido(pedido, taxas, config)`) e testável sem banco.

- **Quando gera:** A prazo (Bling): todo pedido que o Rise tem (desde 01/11/2026); ML e LI: pedido com `dataDaVenda >= ConfigFinanceira.desde`; ML e LI só a partir de pago (não gera para
  "aguardando pagamento"); Bling gera em qualquer status não cancelado. Pedido só de serviço gera igual.
- **Casamento:** pela posição da parcela. Para cada parcela esperada:
  - não existe conta → cria;
  - existe, `ABERTA`, sem baixa e sem `editadaAMao` → atualiza valor, vencimento, forma e cliente;
  - existe com baixa ou `editadaAMao` e o valor/vencimento esperado mudou → **não mexe** e grava o `aviso`
    ("a venda mudou: parcela de R$X para R$Y");
  - conta que sobrou (a venda passou a ter menos parcelas): sem baixa → `CANCELADA`; com baixa → **encerrada** (abaixo),
    com o aviso "a venda mudou: esta parcela não existe mais".
- **Venda cancelada ou devolvida:** contas sem baixa → `CANCELADA`; com baixa → **encerradas**, com o aviso
  "venda cancelada com valor recebido: devolver ao cliente" (grave, vermelho). **No Mercado Livre** o aviso é outro, âmbar:
  "Venda cancelada ou devolvida: o Mercado Livre devolve ao cliente. Confira o estorno no Mercado Pago." (quem devolve é o
  ML; obedecer ao outro aviso pagaria o cliente duas vezes). Quando o Mercado Pago mostra o estorno, a baixa automática cai e
  a conta é cancelada; enquanto não mostra, a venda continua na fila de releitura dele (a cada 6 h, até 60 dias da venda).
- **Conta encerrada** (decisão da revisão final): a venda ou a parcela acabou com dinheiro já recebido. Fica `QUITADA` com o
  "!", mesmo que só parte do valor tenha entrado: conta recebida ou cancelada **nunca mostra falta** (lista, topo, cartão,
  Telegram, aba da venda, MCP), senão o Rise cobraria quem a loja deve. O valor dela não se edita. Desfazer o último
  recebimento (o dono devolveu o dinheiro) a deixa `CANCELADA`; com outro ainda vivo, segue encerrada. Se a venda volta a
  valer, ela reabre com o que falta.
- **Carrinho do ML juntado:** as contas das vendas absorvidas passam para a venda que fica (como reclamações e licenças).
- **ML:** uma conta por venda (não por pagamento). Valor e vencimento seguem o Mercado Pago a cada leitura enquanto não
  quitada. `liberado` → cria a `BaixaDeConta` automática (data = liberação, conta bancária "Mercado Pago") e quita.
  `estornado` → desfaz a baixa automática e cancela, com aviso (com baixa à mão, encerra). Baixa automática nunca é criada duas vezes (confere
  antes; o único parcial e a transação seguram).
- **Idempotência:** rodar duas vezes seguidas não muda nada nem sobe `atualizadoEm` (comparar antes de escrever, como
  o resto do Rise).

**Carga inicial** (`scripts/financeiro-carga-inicial.js --simular | --confirmo`, na VPS depois do deploy e só com o ok
do dono): grava `ConfigFinanceira.desde` (proposta: 01/12/2026, vale para ML e LI) e roda a sincronização. As vendas a prazo
entram TODAS as que o Rise tem (desde 01/11/2026), porque as contas do Bling não são trazidas e uma venda de novembro
ainda não paga não pode ficar de fora. ML já liberado nasce quitado. As parcelas a prazo já vencidas entram
**abertas**, e o dono quita as que já recebeu pela baixa em lote. O `--simular` lista quantas contas, de que grupo e o total.

## 7. Tela

Financeiro deixa de ser "em construção" e vira página de cartões (`GradeDeCartoes pagina="financeiro"`): **Contas a
receber** (detalhe vivo: "3 atrasadas · R$1.240,00" em vermelho, ou "2 vencem hoje", ou "Tudo em dia") e, apagados
"em breve", Contas a pagar e Fluxo de caixa.

**`/financeiro/receber`**

```
← Financeiro   Contas a receber                              [?]  [+ Nova conta]

 Atrasadas        Vence hoje      Próximos 7 dias    A receber (total)   Recebido no mês
 R$1.240,00 (3)   R$380,00 (1)    R$2.100,00 (4)     R$8.450,00 (17)     R$12.300,00

 [A prazo] [Mercado Livre] [Loja Integrada] [Todas]     Situação: [Em aberto ▾]
 [buscar cliente, venda, nº...]   [vencimento de __ até __]            25 | 100  ‹ 1/2 ›

 ☐  Vencimento ▲   Cliente          Venda / Descrição     Parcela  Valor       Falta      Situação        
 ☐  18/12 (7 d)    SENAI SBC        Venda 311 · OC 2822   1/1      R$1.260,00  R$1.260,00 ● Atrasada  📎 !  [Receber]
 ☐  25/12          João Silva       Venda 402             2/3      R$380,00    R$380,00   ● Vence hoje    [Receber]
 ☐  02/01          Coppetec         Proposta 2027         1/2      R$900,00    R$400,00   ● Parcial       [Receber]

 [Receber marcadas (2)]
```

- Os cinco números do topo são do grupo escolhido e **filtram** ao clicar. Sem `dado.financeiro` a tela não abre.
- Padrões do projeto: `CabecalhoOrdenavel` (ordem no banco), `NavegacaoDoTopo` (25/100), `LembrarLista`, cabeçalho
  fixo, texto cortado com bolha, valores por `emDinheiro` (sem espaço), datas de São Paulo. Ordem padrão: vencimento
  crescente, as atrasadas primeiro.
- Situação (ponto de cor + texto): Atrasada (vermelho, com os dias), Vence hoje (âmbar), A vencer (cinza), Parcial
  (azul), Recebida (verde), Cancelada (riscado). 📎 = tem anexo; "!" = `aviso`, com o texto no `title`.
- **Receber** (ação principal da linha) abre a janela de baixa: data (hoje), valor (o que falta; menor = parcial;
  maior é recusado), forma (a da conta), conta bancária, observação, e **anexar comprovante** ali mesmo. Sucesso no
  `ConclusaoDoEnvio`.
- **Receber marcadas**: mesma janela, uma data/forma/conta para todas, valor = o que falta de cada uma; lista as
  contas e o total antes de confirmar.
- Clicar na linha abre a **janela da conta** (`propsDoFundo`, "Sair sem salvar?"), com abas:
  - **Dados**: cliente, venda (link), descrição, valor, vencimento (editável; mostra "original: dd/mm" quando mudou),
    forma, documento (nº do boleto), observações. Conta de venda: valor só muda com confirmação e marca `editadaAMao`.
  - **Recebimentos**: as baixas (data, valor, forma, conta, quem), com **Desfazer** em cada uma (pede confirmação;
    automática do ML não se desfaz à mão).
  - **Anexos**: enviar boleto / comprovante / outro (PDF, JPG, PNG, até 20 MB, conferido pelos bytes), baixar, excluir
    com janela. **Vale em qualquer situação da conta, antes ou depois da baixa**, e grava na hora.
  - **Cobranças**: histórico e "Anotar cobrança" (texto + próximo contato).
  - Rodapé: Cancelar conta (qualquer conta SEM baixa viva, com motivo obrigatório; a de venda normalmente cancela
    sozinha pela venda, mas o pedido excluído no Bling não avisa o Rise, e a conta ficaria aberta para sempre) · Salvar.
    A conta de venda cancelada à mão não renasce na releitura (a linha cancelada à mão guarda `canceladaAMao`).
- **Nova conta** (manual): cliente (busca do Rise) ou nome digitado, descrição, valor, 1º vencimento, nº de parcelas
  (gera N contas mensais, centavos na última), forma, observações.
- Na **tela da venda**, aba Pagamento: linha por parcela com a situação da conta e o link para ela.
- No **cadastro do Cliente**: nada nesta entrega (fica para depois, junto do a pagar).
- Passo a passo da tela (`TourGuiado`, `src/lib/tour/contasAReceber.js`).

## 8. Regras da baixa

- Transação com a conta travada (`FOR UPDATE`): confere o que falta **depois** da trava (clique duplo cai na recusa),
  cria a `BaixaDeConta`, soma `valorBaixado`, decide `PARCIAL`/`QUITADA` e `quitadaEm`.
- Valor > 0, até o que falta (centavos); data não futura; conta `CANCELADA` recusa.
- Desfazer: marca a baixa desfeita, tira do `valorBaixado`, volta o status. Nunca apaga.
- Toda ação que grava passa pelo `comAtividade` (registro de atividades): baixa, desfazer, criar, editar, cancelar,
  anexar, excluir anexo.

## 9. Telegram

Tipo novo `contasAReceber` (aba Canais, nasce marcado), **uma mensagem por dia** a partir da hora configurada (8h de
São Paulo), só do grupo A prazo e só quando há algo: "Contas a receber: 1 vence hoje (R$380,00) · 3 atrasadas
(R$1.240,00)" e até 5 linhas "• SENAI SBC · R$1.260,00 · 7 dias". Botão "Abrir no Rise". Chave `contas-receber:<dia>`.
Quem recebe: quem já recebe os avisos (regra da C1) **e** tem `dado.financeiro`.

## 10. Acessos, MCP e onde mora

- Recursos novos: `tela.financeiro.receber` (ver = lista e anexos; editar = criar, editar, anexar, anotar cobrança;
  excluir = cancelar qualquer conta sem recebimento vivo) e `acao.financeiro.baixar` (receber e desfazer). Tudo exige também `dado.financeiro`.
  Delegáveis; a função Atendimento não ganha na semeadura.
- Rota de download `/api/financeiro/anexos/<id>` (403 sem acesso, `no-store`, `fluxoDeArquivo`).
- **MCP com acesso a tudo o que a tela faz** (regra do dono em 25/12/2026, agora no CLAUDE.md), em
  `src/lib/mcp/financeiro.js`, pelas mesmas funções da tela e o mesmo acesso:
  São 12 ferramentas:
  - leitura (4): `resumoDasContasAReceber` (os cinco números, por grupo), `listarContasAReceber` (situação, grupo,
    cliente, venda, período, busca), `lerContaAReceber` (dados, baixas, cobranças e a lista de anexos, sem os bytes) e
    `lerConfiguracaoDoFinanceiro` (contas bancárias, hora do aviso, prazo do repasse por forma e `desde`, só leitura);
  - escrita em dois passos (8, `doisPassos.js`, prévia sem `confirmo`): `criarContaAReceber`, `editarContaAReceber`
    (vencimento, valor, documento, observações, próximo contato; descrição e forma só na conta digitada), `receberConta` (com `faltaVista`: o valor que falta
    visto na prévia; mudou entre os passos = recusa), `receberContas` (o lote, com `faltasVistas` de cada conta),
    `desfazerRecebimento`, `cancelarContaAReceber` (motivo), `anotarCobranca` e `configurarFinanceiro` (hora do aviso,
    prazo do repasse e contas bancárias: criar, renomear, ativar ou desativar);
  - **anexo fica só na tela**: o MCP não recebe arquivo (a foto e o PDF não vão ao Rise pelo chat);
  - do cliente só o nome (como nas vendas); telefone, e-mail e CPF/CNPJ digitados em texto livre saem mascarados; cada escrita confirmada vira linha `mcp.<ferramenta>` nas atividades.
- Código: `src/lib/financeiro/` (`regras.js` puro: situação, totais, parcelas manuais; `doPedido.js`; `banco.js`;
  `baixa.js`; `arquivos.js` reaproveitando `prepararArquivo`; `avisos.js`), `src/app/financeiro/receber/`,
  `src/components/financeiro/`. Os componentes de lista e janela recebem o `tipo`, para o a pagar reusar.
- Teste novo `npm run teste:financeiro` (Postgres local, sem rede; só escreve ZZ-FIN-*): regras puras, nascimento e
  sincronização (releitura sem mudança, parcela que muda com e sem baixa, cancelamento, ML liberado e estornado,
  carrinho), baixa (parcial, dupla ao mesmo tempo, desfazer, lote), anexos, aviso do Telegram, acessos e o MCP.

## 11. Decisões desta sessão (o dono não ditou; conferir)

1. Conta do ML pelo **líquido** do Mercado Pago, não pelo total da venda.
2. Loja Integrada: cartão pelo Mercado Pago (automático, a medir) e Pix pelo Pagali (API existe; automático se houver chave, senão manual em lote).
3. Carga inicial: ML e LI desde **01/12/2026**; a prazo desde 01/11/2026 (tudo o que o Rise tem), as vencidas entrando abertas.
4. Cadastro pequeno de **contas bancárias** (Banrisul, Nubank, Mercado Pago, Caixa) para dizer onde o dinheiro entrou
   (vai servir ao fluxo de caixa).
5. Uma mensagem diária no Telegram às 8h, só das vendas a prazo.
6. ML e LI nunca ficam "Atrasada"; qualquer conta sem baixa pode ser cancelada à mão, com motivo.
7. Nada vai ao Bling; as contas que o Bling cria sozinho para os pedidos ficam lá, sem uso.

## 12. Deixado para quem constrói

Nomes exatos de funções e componentes, o desenho fino das janelas (dentro das 10 regras do padrão visual), os textos
do tour e a divisão em tarefas do plano.
