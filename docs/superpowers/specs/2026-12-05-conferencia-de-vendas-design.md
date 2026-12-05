# Conferência de vendas (da venda à embalagem, parte 2)

Desenho de 05/12/2026, escrito a partir da conversa com o dono. Continua a parte 1,
`2026-12-05-folha-de-separacao-design.md`, e depende dela (número da venda no Rise, código de barras `PV<número>`
e as linhas da folha). **Nada construído.** Espera o "aprovo" do dono.

## Intenção e porquê

Depois que a folha foi impressa e as peças saíram do estoque, quem embala precisa ter certeza de que o que está na
bancada é o que foi vendido, antes de fechar o pacote. Hoje o erro só aparece na reclamação do cliente. E hoje a nota
fiscal e a etiqueta de envio são feitas em três lugares: no Mercado Livre, na Loja Integrada com o Enviali, e no Bling
com o Superfrete. O dono quer um lugar só: bipar a venda, bipar as peças, ver qual embalagem usar, gerar a nota, gerar
a etiqueta já com a chave da nota e imprimir. No Mercado Livre a nota em papel deixa de ir no pacote, porque a chave
vai na etiqueta. No Bling e na Loja Integrada a nota continua indo impressa, e a chave vai na etiqueta também.

## Objetivos

- Conferir uma venda bipando o código de barras da folha e depois a etiqueta de cada peça.
- Ver de relance o que falta: vermelho é pendente, verde é conferido.
- Aceitar produto sem etiqueta pelo botão **OK**.
- Dizer qual caixa ou saquinho usar, por um número grande.
- Gerar a nota, a etiqueta de envio e a impressão no mesmo popup, nos três canais.
- Mandar ao cliente, pelo Rise, o e-mail com a nota (PDF) e o XML.

## Fora desta parte

- Os modelos de saquinho de envio (medidas e numeração). O dono define depois; o cadastro nasce pronto para recebê-los.
- Cancelar nota fiscal. Continua no painel de cada canal; o popup só mostra o link.
- Carta de correção, nota de devolução, declaração de conteúdo.
- Vendas do Full do Mercado Livre (não passam pela separação).
- Shopee.
- Corrigir a etiqueta de um saquinho aberto (ver "Saquinho aberto", abaixo).
- Baixa de estoque: continua sendo a de cada canal, como hoje. A conferência não mexe em saldo de produto.

## O que não pode acontecer (anti-objetivos)

- Duas notas para a mesma venda. Dois cliques, duas abas ou uma queda no meio resultam em uma nota só.
- Nota emitida sem alguém ter clicado e confirmado no popup. Nenhuma rotina emite nota sozinha.
- Etiqueta paga em dobro para a mesma venda.
- O mesmo saquinho contar em duas vendas.
- Uma linha ficar verde sem ter sido bipada inteira ou aceita por uma pessoa.
- A série da Loja Integrada receber nota dos dois sistemas ao mesmo tempo.

## Três entregas

Cada uma funciona sozinha e pode subir separada, nesta ordem:

1. **Conferência:** o popup, o bipe e as cores.
2. **Embalagem:** a sugestão de caixa ou saquinho numerado.
3. **Nota, etiqueta e e-mail:** canal por canal, na ordem Bling, Mercado Livre, Loja Integrada.

## Entrega 1: a conferência

### A tela

- Botão **Conferir vendas** em Vendas, ao lado de "Imprimir folha de separação". Só para quem edita Pedidos; quem só
  vê não tem o botão.
- Abre uma janela por cima da lista (regra 7 do padrão visual), com o padrão das janelas do Rise (`role="dialog"`,
  `propsDoFundo`). Não há "Sair sem salvar?": cada bipe já é gravado.
- **Primeiro estado:** um campo só, com o foco, "Bipe a folha ou digite o número da venda". Aceita `PV311` (o leitor)
  e `311` (digitado). Decisão minha: se o número não for de uma venda do Rise, tenta o número do pedido no canal,
  exato.
- **Venda aberta:** em cima, "Venda 311", canal, cliente, envio, prazo e as observações em destaque. Embaixo, as
  mesmas linhas da folha, na mesma ordem: foto (`FotoComLupa`), localização, código, produto e a contagem "0 de 30".
  As linhas vêm da mesma função que monta a folha; não se escreve a regra duas vezes.
- O campo de bipe fica sempre com o foco. O leitor funciona como teclado e termina com Enter.
- **Cores:** a linha fica vermelha enquanto falta peça e verde quando completa (verde `emerald`, que aparece na tela).
  No topo, "3 de 5 linhas conferidas".
- **Sons curtos** (decisão minha): um para bipe certo, um para linha completa, um para erro. Um ícone silencia, e a
  escolha fica no navegador.
- Bipar outra folha com a venda atual incompleta troca de venda e guarda a anterior como estava (decisão minha).

### O bipe

- **O leitor lê só código de barras** (decisão do dono). O QR da etiqueta não participa.
- A etiqueta bipada é lida por `lerCodigoBipado` (`src/lib/etiquetas/codigo.js`, as três formas) e procurada no banco:
  saquinho, lote, produto. As unidades vêm do `Saquinho.unidades`, não do texto das barras.
- O produto do saquinho escolhe a linha, e as unidades somam nela. Uma venda de 30 peças fecha com um saquinho de 20 e
  um de 10 (pedido do dono). Kit de composição tem uma linha por peça, como na folha.
- **Recusas**, sempre com faixa vermelha dizendo o motivo, som de erro e nada gravado (decisões minhas, mostradas ao
  dono e não contestadas):
  - etiqueta de produto que não está nesta venda;
  - saquinho com mais unidades do que falta na linha;
  - saquinho já bipado nesta venda;
  - saquinho que já saiu em outra venda conferida;
  - saquinho cancelado;
  - código que não é etiqueta do Rise.

### O botão OK

- Cada linha tem **OK**, para o produto que ainda não tem etiqueta.
- **Linha incompleta** (decisão do dono): o OK abre "Faltam 5 peças para completar. Aceitar assim?" com **Aceitar** e
  **Cancelar**. Aceitar deixa a linha verde.
- **Linha sem nenhum bipe** (decisão minha): a mesma janela, "Confirmar 30 peças de 100101 sem bipar?".
- O registro guarda, por linha, quantas peças vieram de etiqueta e quantas foram aceitas no OK, por quem e quando.
- Linha de **serviço** não se confere e já nasce resolvida. Item que não é produto do Rise só fecha pelo OK.

### Concluir, desfazer e retomar

- Com todas as linhas verdes a venda fica **Conferida**, com quem e quando, e ganha o selo "Conferida" na lista de
  Vendas e na tela da venda.
- **Desfazer** em cada linha volta a contagem a zero e libera os saquinhos dela.
- **Reabrir conferência** na venda conferida volta tudo a pendente e libera os saquinhos. Não desfaz nota nem
  etiqueta já geradas (ver entrega 3).
- Fechar a janela no meio guarda o estado. Bipar a mesma folha de novo continua de onde parou.
- Venda cancelada, devolvida ou já enviada abre só para leitura, com o motivo em uma linha.
- Duas pessoas na mesma venda (decisão minha): cada bipe é conferido e gravado no servidor, então a contagem nunca
  passa do pedido; a segunda pessoa vê a contagem atual ao abrir.
- Venda "Aguardando peças" abre com o "faltam N" da folha. Venda paga que não foi impressa abre normalmente; a
  conferência não muda o status da venda.

### O que fica gravado

- Uma conferência por venda: situação (aberta ou concluída), quem começou e quando, quem concluiu e quando, e por
  linha a quantidade pedida, a bipada e a aceita no OK.
- Os saquinhos usados. O saquinho ganha a marca "saiu na venda N" quando é bipado, e é ela que impede o mesmo
  saquinho em duas vendas. Desfazer e Reabrir tiram a marca.
- Tabela nova e campo novo no `Saquinho`; os nomes ficam com quem constrói.

### Saquinho aberto

Se alguém abre um saquinho de 20 e tira 5, a etiqueta continua dizendo 20. Nesta parte o contorno é o OK com
"Aceitar". Corrigir a etiqueta (reimprimir com a quantidade nova) fica anotado para o módulo de etiquetas.

## Entrega 2: a embalagem

- **Cadastro de embalagens de envio:** o que hoje é `CaixaDeEnvio` ganha **número** (1, 2, 3…, único, mostrado
  grande), **tipo** (Caixa ou Saquinho) e continua com medidas, peso vazio e o insumo ligado. Escrever o número com
  caneta em cada pilha de caixas resolve a bancada.
- **Regra do canal** (decisão do dono): saquinho só em venda do Mercado Livre; venda do Bling e da Loja Integrada é
  sempre caixa de papelão.
- **Sugestão:** a regra que já existe (`sugerirCaixa` em `src/lib/frete/regras.js`): a menor embalagem ativa em que
  cada peça cabe e o volume total não passa de 70% do interno. O peso do pacote vem de `pesoDoPacote`.
- **Saquinho:** como um saquinho "cabe" depende dos modelos que o dono ainda vai definir. Proposta minha para quando
  eles chegarem: tratar o saquinho como uma caixa de altura máxima informada. Fica em aberto até lá; sem saquinho
  cadastrado, o Mercado Livre recebe sugestão de caixa.
- **No popup**, com tudo verde: "Embalagem: **Caixa 2** (16×11×6)", com o número grande. Dá para trocar por outra da
  lista.
- **Sem medida:** hoje 757 dos 1.110 produtos com estoque têm peso e as três medidas. Se faltar em algum item, o popup
  diz "Sem sugestão: falta peso ou medida de 100101" com o link do produto, e a pessoa escolhe a embalagem na lista.
- **Peso:** mostra o calculado e deixa corrigir pelo da balança. No Bling e na Loja Integrada é esse peso que vai para
  a etiqueta.
- A embalagem escolhida fica gravada na conferência, vira o pacote da etiqueta e baixa o insumo ligado uma vez por
  venda, pelo mecanismo de chaves dos Insumos, sem somar com a baixa que o frete já faz.

## Entrega 3: nota, etiqueta e e-mail

### Os passos no popup

Com a venda conferida e a embalagem escolhida aparecem os passos, em sequência. Cada um só acende quando o anterior
terminou:

1. **Gerar NF.** Mostra o total e os itens e pede confirmação. Depois de autorizada mostra número e série.
2. **Imprimir NF.** Abre o PDF da nota para imprimir.
3. **Gerar etiqueta.** Usa a chave da nota. Onde gasta saldo, mostra o valor e o saldo antes e pede confirmação.
4. **Imprimir etiqueta.**

**A nota impressa depende do canal** (decisão do dono em 05/12/2026):

- **Bling e Loja Integrada:** toda venda vai com a **nota impressa** no pacote **e** com a chave na etiqueta. O passo 2
  é obrigatório: a etiqueta só acende depois de a nota ter sido mandada imprimir, e a venda só aparece como pronta
  com as duas impressões feitas. O Rise guarda quem mandou imprimir e quando; reimprimir fica sempre disponível.
- **Mercado Livre:** vai só com a chave na etiqueta, sem nota impressa. O passo 2 não existe; fica um botão
  **Imprimir NF** ao lado, para quando for preciso.

Venda por motoboy ou para retirar na loja não compra etiqueta: o passo 3 some e o passo 4 imprime a etiqueta do
próprio Rise (ver "Motoboy e retirada na loja"). A nota impressa continua obrigatória.

### Por canal

| Canal | Nota | Etiqueta |
| --- | --- | --- |
| Bling | Bling: `POST /pedidos/vendas/{id}/gerar-nfe`, depois `POST /nfe/{id}/enviar`; chave, PDF e XML em `GET /nfe/{id}` | Melhor Envio, que já existe no Rise (`src/lib/frete/envios.js`), com `tipoDeDocumento` NFE e a chave |
| Mercado Livre | Emissor do ML: `POST /users/{id}/invoices/orders` com as vendas (carrinho: todas juntas) | `GET /shipment_labels?shipment_ids=&response_type=pdf` ou `zpl2`. Não gasta nada |
| Loja Integrada | **Pelo Bling**, no pedido que a loja já espelha lá, **na série e na sequência da loja** (decisão do dono) | Enviali: `POST /enviali/v2/postage/estimate`, `POST /enviali/v2/postage/bill` com a chave, `GET /enviali/v2/postage/pdf` |

- **Mercado Livre:** o ML só libera a etiqueta com o envio "pronto para imprimir". Antes disso o passo 2 diz o motivo,
  por exemplo "O Mercado Livre libera a etiqueta em 08/12".
- **Bling:** o passo 2 mostra os serviços cotados com preço e prazo, como a janela Comprar etiqueta de hoje, e segue
  a trava `FRETE_COMPRA`.
- **Enviali:** gasta a carteira do Enviali. Mostra o valor e o saldo (`GET /enviali/v2/wallets`) e segue a mesma
  trava `FRETE_COMPRA`. Entra como provedor novo ao lado do Melhor Envio.

### Motoboy e retirada na loja

Pedido do dono em 05/12/2026: essas vendas também saem com etiqueta, feita pelo Rise e impressa na térmica.

- **Motoboy:** etiqueta simples com **MOTOBOY** bem grande no topo, o nome do cliente, o endereço completo (CEP em
  destaque, como na folha) e as observações.
- **Retirar na loja:** etiqueta simbólica para prender ao pedido, com **RETIRAR NA LOJA** bem grande, o nome do
  cliente e as observações. Sem endereço.
- Decisões minhas, nas duas:
  - tamanho 10×15, o mesmo rolo e a mesma impressora da etiqueta de envio, e gasta uma etiqueta 10×15 dos Insumos;
  - levam "Venda 311", o canal, o telefone do cliente (o motoboy e o balcão precisam dele) e o código de barras
    `PV311`, para bipar na entrega ou no balcão se um dia for útil;
  - levam o número e a chave da nota em código de barras, pela regra da chave na etiqueta.
- **Como o Rise sabe:** a Loja Integrada informa a forma de envio da venda (retirada já é reconhecida hoje em
  `src/lib/pedidos/status.js`; motoboy vem pelo nome da forma de envio). No Bling o pedido não diz. Por isso o popup
  mostra "Como vai: Transportadora / Motoboy / Retirar na loja", já marcado com o que o Rise entendeu, e a pessoa
  troca se estiver errado. A escolha fica gravada na conferência.
- Vale para Bling e Loja Integrada. No Mercado Livre todo envio é pela etiqueta do próprio ML.

### A nota da Loja Integrada pelo Bling

- A série pertence ao CNPJ na Sefaz, não ao sistema. No Bling a série é da **natureza de operação**, e a primeira
  nota de uma série aceita o número escolhido; as seguintes continuam.
- Implantação, uma vez: uma natureza "Venda Loja Integrada" no Bling com a série da loja; a primeira nota sai com o
  último número da loja mais um; **a Loja Integrada deixa de emitir no mesmo dia**. Vendas do Bling seguem na série 1
  e as do Mercado Livre na série 2.
- No Rise, Configurações guarda qual natureza é a da Loja Integrada. A nota gerada do pedido da loja recebe essa
  natureza antes de ir à Sefaz.
- **A série da loja é a 3.** A última nota emitida na Loja Integrada, informada pelo dono em 05/12/2026 pela tela
  "Detalhes da nota fiscal" do pedido, é a **número 73, série 3, de 04/12/2026**. A primeira nota pelo Bling sai
  como 74, ou o número seguinte ao da última que a loja tiver emitido até o dia da troca: conferir de novo nesse dia.
- Falta o dono confirmar a troca com a contabilidade.
- A mesma tela mostra o que a loja guarda de uma nota: número, série, chave de acesso, data de emissão, link do PDF e
  link do XML. São os campos da entrada `POST /v1/integration/pedido/nf`, então gravar ali a nota vinda do Bling
  precisa de um link público do PDF e um do XML (os do Bling, ou servidos pelo Rise; fica para quem constrói).
- Venda da loja que ainda não chegou ao Bling: o passo 1 diz "O pedido ainda não está no Bling" e fica fechado
  até a próxima leitura.
- Medido em 05/12/2026: o pedido da Loja Integrada não mostra ao Rise a nota emitida na loja (pedidos 1426 a 1428).
  Por isso a chave para a etiqueta do Enviali só existe se a nota sair pelo Bling.

### O e-mail da nota

- **Quem manda é o Rise** (decisão do dono). O Bling é chamado sem o envio de e-mail dele.
- Vai logo depois de a nota ser autorizada, para o e-mail do cliente da venda, com o **PDF da nota e o XML anexados**.
  Texto curto, no molde do aviso de postagem.
- Vale para as vendas da Loja Integrada. Decisão minha: vale também para as vendas do Bling emitidas pelo popup. No
  Mercado Livre não: o próprio ML entrega a nota ao comprador.
- Uma vez por nota, com **Reenviar** no popup e na tela da venda. Segue a trava `EMAIL_ENVIO`, que hoje está fora do
  `.env` da VPS: sem ela o e-mail é montado e registrado como não enviado.
- Venda sem e-mail do cliente: aviso âmbar e o fluxo segue.
- `enviarEmail` (`src/lib/email/enviar.js`) hoje não manda anexo; ganha essa capacidade.
- Tentativa a mais, decisão minha: gravar a nota no pedido da loja (`POST /v1/integration/pedido/nf`, sob
  `LI_ESCRITA`), para o cliente achá-la também na loja. Se a loja recusar o acesso do Rise, fica só o e-mail.

### Travas, repetição e desfazer

- **Trava nova para emitir nota**, por canal, que nasce fechada no PC e na VPS. A primeira nota real de cada canal
  sai com o dono olhando. Permissão própria na matriz de Acessos para emitir nota.
- **Ler antes de escrever.** Se a venda já tem nota (emitida à mão no painel), o passo 1 aparece feito, "Nota 4182 já
  emitida", e não emite outra. Nota criada no Bling e ainda não enviada é retomada, a mesma. Etiqueta já comprada
  aparece pronta para imprimir.
- **Recusa da Sefaz ou do canal:** a mensagem aparece no passo, em vermelho, e ele continua aberto.
- **Desfazer:** nota emitida não tem Desfazer no Rise, porque cancelar nota é ato fiscal com prazo; o popup dá o link
  do painel. É a exceção declarada à regra "toda ação com desfazer". Etiqueta do Melhor Envio usa o Cancelar que já
  existe; a do Enviali usa o cancelamento dele (que leva até 2 dias úteis); a do Mercado Livre não tem o que desfazer.

### A chave na etiqueta

A chave vai na etiqueta nos três canais (decisão do dono). A etiqueta do Mercado Livre sai com os dados da nota. No
Melhor Envio e no Enviali a chave é informada na compra, e como ela aparece impressa só se vê na primeira etiqueta
real. Se não aparecer, a entrega só fecha com uma etiqueta pequena do próprio Rise, com a chave em código de barras,
impressa junto com a de envio.

## Caminhos considerados

1. **Um popup com passos, estado gravado por venda, e cada canal com a sua peça de nota e de etiqueta, em três
   entregas (escolhido).** Entrega valor cedo (a conferência não depende de nota) e isola o risco fiscal na última
   entrega, canal por canal.
2. **Conferência no Rise e nota e etiqueta continuam nos painéis,** com botões que só abrem cada painel. Barato e sem
   risco fiscal, mas mantém os três lugares e não põe a chave na etiqueta sozinho. É o contrário do pedido.
3. **Tudo pelo Bling,** também a nota do Mercado Livre. Um emissor só, mas a nota do ML hoje sai pelo emissor do ML
   (série 2, com os dados fiscais dos anúncios mantidos lá) e a loja do Rise no Bling não importa pedido do ML.
   Mudaria uma rotina que funciona.

Para a nota da Loja Integrada foram vistos: emitir no painel da loja (o Rise não consegue ler a chave), pelo Bling na
série 1 (mais simples) e pelo Bling na série da loja. O dono escolheu a terceira.

## Restrições

- JavaScript, textos da tela com acento, padrão visual das 10 regras, conferido em 1366 px.
- Nenhuma escrita em canal sem trava; nenhuma chamada real nos testes.
- Poucas chamadas: Bling a 3 por segundo, Loja Integrada a 90 por minuto.
- Dados pessoais do cliente não saem para lugar nenhum além do canal da própria venda e do e-mail dele.
- Deploy e push só com o ok do dono.

## O que precisa ser medido antes de construir a entrega 3

Tudo abaixo foi lido na documentação, nunca chamado. Cada item é um teste com uma venda real e o dono olhando:

1. Se o acesso do Rise ao Bling tem permissão de gerar e enviar nota.
2. Se a nota gerada do pedido aceita a troca de natureza (e com ela a série) antes do envio.
3. A primeira emissão pelo emissor do Mercado Livre e a primeira etiqueta lida de lá.
4. A primeira etiqueta comprada no Enviali com a chave.
5. Se a Loja Integrada aceita o Rise gravar a nota no pedido, e o que o cliente vê.
6. Como a chave aparece impressa nas etiquetas do Melhor Envio e do Enviali.

Se um item falhar, a entrega 3 daquele canal é redesenhada com o dono antes de seguir.

## O que fica para quem constrói

- Nomes de tabela, campo e rota.
- Como a janela guarda o foco no campo de bipe com as janelas de confirmação por cima.
- O texto exato das recusas e do e-mail (curtos, com acento).
- O formato da etiqueta por canal conforme o "Formato de impressão" de Configurações › Envios.
- Como o popup espera a Sefaz (o Bling pode levar até 30 segundos) sem travar a tela.
- O estado da conferência no `lerPedidoDeVenda` do MCP (só leitura).

## Como saber que está pronto

- Teste novo `teste:conferencia` (regras puras, banco, e os falsos do Bling, do ML, da Loja Integrada e do Enviali),
  mais `teste:pedidos`, `teste:frete`, `teste:etiquetas` e `teste:insumos` verdes.
- Entrega 1: uma venda de 30 peças fecha com um saquinho de 20 e um de 10; um saquinho de outra venda é recusado; o
  OK numa linha incompleta pergunta antes; fechar e bipar de novo continua.
- Entrega 2: a venda mostra o número da caixa; produto sem medida mostra o motivo.
- Uma venda por motoboy e uma para retirar na loja imprimem a etiqueta do Rise na térmica, sem comprar etiqueta.
- Entrega 3: em cada canal, uma venda real conferida termina com nota autorizada, etiqueta impressa com a chave, nota
  impressa no Bling e na Loja Integrada (no Mercado Livre não) e,
  no Bling e na Loja Integrada, o e-mail com PDF e XML recebido.
- Tela conferida em 1366 px.
