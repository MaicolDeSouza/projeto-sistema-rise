# Pós-venda: linha do tempo das reclamações, cliente bloqueado e reclamação da Loja 4hobby

Data: 04/12/2026. Desenho conversado com o dono em três rodadas nesta data ("Aprovado", "Ok, apenas tenha cuidado...",
"Sim, seguir").

## 1. Por que

A reclamação 5626817950 (Carlos, Módulo Interface ESP32) mostrou três buracos:

- No Mercado Livre a tela da venda mostra o **histórico inteiro** do pedido: a reclamação anterior (5615601520, aberta em 18/11
  e encerrada em 02/12), os marcos "aberta / encerrada / não afetou a reputação", as mensagens e a situação ("Você resolveu ao
  oferecer a devolução"). A janela do Rise mostra só as mensagens da reclamação atual, e o dono precisa abrir o ML para entender
  o caso. Ele quer **ler e responder tudo pelo Rise**.
- O mesmo comprador reclamou duas vezes do mesmo produto. O dono quer **ver quem reclama demais e bloquear**, a partir do
  **cadastro do cliente**, que junta as vendas de todos os canais.
- Venda da Loja Integrada, do balcão ou do Bling também gera reclamação (por WhatsApp ou telefone) e hoje não fica registrada.

## 2. Objetivos

1. **Linha do tempo do pedido** na janela da reclamação do ML: reclamações anteriores do mesmo pedido (em cinza), marcos,
   mensagens de pós-venda do pedido e a reclamação atual em destaque, com a situação do ML no topo.
2. **Botões "Reembolsar o dinheiro" e "Falar com o Mercado Livre"** na janela, **desabilitados**, com a linha "Disponível só no
   painel do Mercado Livre" e o link "Abrir reclamação no ML".
3. **Reclamações no cadastro do cliente:** o total (todos os canais, histórico inteiro), a lista com o motivo de cada uma e o
   botão **Bloquear / Desbloquear** a partir de **2 reclamações no total**.
4. **Reclamação da Loja 4hobby:** abrir uma reclamação numa venda do Bling ou da Loja Integrada, com motivo e linha do tempo de
   anotações, Encerrar e Reabrir. Conta no total do cliente.
5. **Cartão "Pós-venda"** em Canais de Venda, com as abas **Mercado Livre**, **Loja 4hobby** e **Shopee** (desabilitada, "em
   breve"). "Atendimento ML" sai do menu da esquerda.
6. **Bloco no relatório de domingo às 20h** (o da Central de promoções): os clientes com 2+ reclamações ainda não bloqueados,
   cada um com o botão "Abrir cadastro".

## 3. Fora do escopo (não fazer)

- Reembolsar e pedir mediação pelo Rise (os botões ficam desabilitados; ligar é pedido à parte, com medição antes).
- Mandar qualquer coisa ao cliente na reclamação da Loja 4hobby (é histórico interno).
- Tornar genérica a parte do banco do Atendimento (`AtendimentoML`): só quando a Shopee for integrada.
- Impedir a compra na Loja Integrada ou no Bling (não há API de bloqueio; lá o bloqueio é marca e aviso).
- Contar reclamação que não tem cliente no Rise (venda do ML anterior a 01/11/2026 ou sem documento).

**Anti-objetivos:** a reclamação atual se confundir com as antigas; o bloqueio no ML acontecer sem confirmação ou sem caminho de
volta; o relatório de domingo repetir toda semana quem já foi bloqueado.

## 4. Abordagens consideradas

- **A (escolhida):** a linha do tempo é montada **ao abrir a janela**, a partir do que o Rise já guarda (reclamações em
  `ReclamacaoML` pelo `pedidoNumero`, conversa de pós-venda em `AtendimentoML`) mais as leituras ao vivo que a janela já faz. A
  contagem do cliente sai de `ReclamacaoML.pedido.clienteId` + a tabela nova da Loja 4hobby. Pouca escrita nova, nada no worker.
- **B:** um modelo único de "reclamação de qualquer canal" com as do ML copiadas para ele. Recusada: duplica `ReclamacaoML` e
  `AtendimentoML`, cria uma sincronização a mais e não traz nada que o dono pediu agora.
- **C:** contar pelo comprador do ML (id do ML) em vez do cliente. Recusada pelo dono: o cadastro do cliente junta todos os
  canais.

## 5. Desenho

### 5.1 Linha do tempo na janela da reclamação do ML (`JanelaDaPergunta`, tipo RECLAMACAO)

**De onde vem cada item:**

| Item | Fonte |
| --- | --- |
| Reclamações anteriores do pedido | `ReclamacaoML` com o mesmo `pedidoNumero` e outro `id`; mensagens de cada uma por `GET /post-purchase/v1/claims/{id}/messages` (leitura ao abrir; a do `AtendimentoML` quando existir) |
| Marcos | da própria `ReclamacaoML`: aberta (`abertaEm`), encerrada (`status` closed; a data é a `atualizadaEm`, a última mudança lida do ML, porque a tabela não guarda a data de fechamento; o rótulo diz "encerrada até dd/mm" quando a releitura não trouxer data melhor), `resolucao`, `afetaReputacao` |
| Mensagens de pós-venda do pedido | o `AtendimentoML` POS_VENDA do mesmo pack/pedido, se existir (só leitura) |
| Reclamação atual | o que a janela já mostra |
| Situação no topo | a frase que o ML devolve na reclamação (status, etapa, devolução: `devolucaoStatus`) no lugar da linha cinza de hoje |

**Ordem:** cronológica, a mais antiga em cima, com separador de data (como o ML).

**Aparência:**

- Reclamação anterior: marco e mensagens em **cinza** (`text-suave`, fundo `bg-fundo`), com o cabeçalho "Reclamação 5615601520 ·
  aberta 18/11 · encerrada 02/12 · não afetou a reputação".
- Reclamação atual: marco com a **borda azul** (acento) e as mensagens no estilo de hoje; é a única com a caixa de resposta.
- Pós-venda: rótulo "Mensagem da venda", no estilo de hoje da aba Mensagens.
- Cada mensagem diz quem escreveu: Comprador, Mercado Livre (mediador), 4hobby.

**Falha de leitura de uma reclamação antiga:** a linha dela aparece com "Não foi possível ler as mensagens desta reclamação"
(a janela abre igual).

### 5.2 Botões desabilitados

No rodapé da conversa, à esquerda da caixa de resposta: **Reembolsar o dinheiro** e **Falar com o Mercado Livre**, desabilitados
(regra 8), com `title` e uma linha: "Disponível só no painel do Mercado Livre." + o link "Abrir reclamação no ML" que já existe.

### 5.3 Reclamações e bloqueio no cadastro do cliente

**Banco (migration):**

- `Cliente.mlCompradorId String?` (o `order.buyer.id` do ML). Preenchido pela leitura de pedidos do ML
  (`src/lib/pedidos/ml.js` → `aplicarPedidoLido`), só quando vazio. Os clientes que já existem: script
  `scripts/clientes-comprador-ml.js --simular | --confirmo` que lê o `buyer.id` dos pedidos do ML deles (`GET /orders/{id}`), no
  ritmo da fila do ML.
- `Cliente.bloqueadoEm DateTime?`, `bloqueadoPor String?` (login), `bloqueioMl String?` (`"ok"`, `"sem-id"`, ou a mensagem de
  erro do ML).

**Contagem:** reclamações do cliente = `ReclamacaoML` cujo `pedido.clienteId` é o cliente + `ReclamacaoLoja` (5.4) cujo
pedido é do cliente. Histórico inteiro, abertas e fechadas. Função pura de regra em `src/lib/clientes/reclamacoes.js`
(`LIMITE_DE_RECLAMACOES = 2`, `podeBloquear(total)`), leitura no banco no mesmo módulo.

**Tela (cadastro do cliente, `FormularioCliente`):** aba nova **"Reclamações"** (só aparece com 1+ reclamação, regra 4), com
a lista (data, canal, pedido com link, motivo, situação, link para a reclamação) e o total. Com 2+ reclamações, o botão
**Bloquear comprador** no topo da aba; bloqueado, o selo vermelho "Bloqueado em 04/12/2026 por maicol" e o botão
**Desbloquear**. Os dois passam por pop-up de confirmação com o nome e o total de reclamações. O Desbloquear aparece sempre que o
cliente está bloqueado, mesmo com menos de 2 reclamações.

**O que Bloquear faz:**

1. ML, se o cliente tem `mlCompradorId`: `POST /users/{vendedor}/order_blacklist` com `{ user_id }` (medir o formato na 1ª
   chamada; a trava de escrita do ML vale). Sem o id: grava `bloqueioMl = "sem-id"` e a tela avisa "Sem compra no Mercado Livre
   ligada: o bloqueio vale só no Rise".
2. Rise: `bloqueadoEm`/`bloqueadoPor`.
3. Pedido novo de cliente bloqueado (qualquer canal) ganha o aviso `clienteBloqueado` (o "!" vermelho da lista de Vendas) e um
   aviso no Telegram (tipo novo `clienteBloqueado`, ligado por padrão).

**Desbloquear:** `DELETE /users/{vendedor}/order_blacklist/{user_id}` no ML (quando foi bloqueado lá) e limpa os campos. Falha
no ML não desbloqueia no Rise e mostra o erro.

**Acesso:** capacidade nova `acao.clientes.bloquear` (filha da tela de Cadastros › Clientes), delegável.

### 5.4 Reclamação da Loja 4hobby (vendas do Bling e da Loja Integrada)

**Banco (migration):** `ReclamacaoLoja { id, numero (sequencial), pedidoId → PedidoDeVenda, motivo (grupo igual ao do ML:
ARREPENDIMENTO | PRODUTO | ENTREGA | VENDEDOR | OUTRO), descricao, status ABERTA | ENCERRADA, resolucao?, abertaEm, abertaPor,
encerradaEm?, encerradaPor? }` e `ReclamacaoLojaNota { id, reclamacaoId, texto, de: CLIENTE | LOJA, autor (login), em }`.

**Tela:**

- No pedido (Vendas › pedido do Bling ou da LI): botão **"Abrir reclamação"** (pop-up: motivo e o que o cliente disse). O
  pedido com reclamação mostra o selo e o link.
- Aba **Loja 4hobby** do Pós-venda: a lista (abertas primeiro, filtros e "100 por página" como as outras listas) e a janela da
  reclamação com a linha do tempo das notas ("O cliente disse" / "Nós respondemos"), **Adicionar nota**, **Encerrar** (com a
  resolução) e **Reabrir**. Nota escrita errado tem **Excluir** com confirmação (o desfazer da nota).
- Pedido do ML não oferece "Abrir reclamação" (lá a reclamação nasce no ML).

**Acesso:** a mesma tela do Pós-venda (`tela.atendimento`) e a ação nova `acao.posVenda.reclamacaoLoja`.

### 5.5 Cartão "Pós-venda" e o menu

- `CANAIS_DE_VENDA` ganha o cartão **Pós-venda** (`/atendimento`, recurso `tela.atendimento`), com o número de reclamações
  abertas (ML + Loja 4hobby).
- A tela `/atendimento` passa a se chamar **Pós-venda**, com a seta "Canais de Venda" e as abas de canal no topo:
  **Mercado Livre** (Perguntas, Mensagens, Reclamações, como hoje, por `?canal=ml` + `?tipo=`), **Loja 4hobby**
  (`?canal=loja`) e **Shopee** (desabilitada, "em breve"). Os links antigos (`/atendimento?tipo=reclamacoes`, Telegram, o botão
  do canal ML e o "Conversa" de Vendas) continuam abrindo o ML.
- `blocos.js`: sai o "Atendimento ML". Antes de tirar, conferir na VPS quem tem `tela.atendimento` sem acesso a Canais de
  Venda (a Andrea é Administrador); a página Canais de Venda mostra o cartão a quem tem `tela.atendimento`.
- O rótulo do recurso `tela.atendimento` vira "Pós-venda".

### 5.6 Bloco do relatório de domingo (Central de promoções)

- Função `clientesParaBloquear()` em `src/lib/clientes/reclamacoes.js`: clientes com 2+ reclamações **e sem bloqueio**, com
  nome, total e o motivo mais comum.
- O cadastro do cliente hoje não abre numa aba pela URL: passa a aceitar `?aba=reclamacoes` (o mesmo padrão do `?aba=` do
  editor do ML).
- Texto do bloco: "Clientes com 2 ou mais reclamações: Carlos A. N. C. (2 · arrependimento)". Nome em `escape` do Telegram.
- Botões: um "Abrir cadastro: <primeiro nome>" por cliente (até 5), com a URL `/cadastros/clientes/<id>?aba=reclamacoes`; o
  resto como link no texto.
- **Encaixe:** o aviso `produtosParados` é da sessão da Central de promoções, em andamento neste mesmo checkout. Esta entrega faz
  a função e o texto do bloco com teste; o encaixe na mensagem de domingo é feito **depois** que o aviso dela estiver na main,
  num commit só desse encaixe. Se a mensagem de domingo ainda não existir quando o resto estiver pronto, o bloco fica pronto e
  sem uso, e isso é dito ao dono.

## 6. Como desfazer cada ação

| Ação | Desfazer |
| --- | --- |
| Bloquear comprador | Desbloquear (ML + Rise), com pop-up |
| Abrir reclamação da Loja 4hobby | Encerrar; Reabrir volta; aberta por engano: Encerrar com a resolução "Aberta por engano" |
| Encerrar reclamação da Loja 4hobby | Reabrir |
| Adicionar nota | Excluir a nota, com pop-up |
| Tirar "Atendimento ML" do menu | o cartão Pós-venda e o endereço `/atendimento` continuam |

## 7. Testes

- `teste:atendimento-ml`: linha do tempo (anterior em cinza, atual em destaque, pós-venda, ordem, falha de leitura de uma antiga),
  os botões desabilitados, os links antigos de `/atendimento`.
- `teste:cadastros`: contagem (ML + loja, histórico inteiro, cliente sem reclamação), `podeBloquear`, Bloquear e Desbloquear
  contra um ML falso (com id, sem id, ML que recusa), a trava de escrita, o aviso `clienteBloqueado` no pedido novo.
- `teste:pedidos`: `mlCompradorId` gravado pela leitura do pedido, sem sobrescrever; a reclamação da Loja 4hobby (abrir, nota,
  excluir nota, encerrar, reabrir, pedido do ML recusado).
- `teste:telegram`: o texto do bloco, os botões (até 5), o bloqueado fora da lista.
- `teste:acessos`: as capacidades novas e o cartão.

## 8. Ordem de entrega

1. Linha do tempo e botões desabilitados (5.1, 5.2).
2. Cartão Pós-venda e o menu (5.5).
3. Cliente: migration, contagem, aba Reclamações, Bloquear/Desbloquear, o aviso no pedido novo e o script do id do ML (5.3).
4. Reclamação da Loja 4hobby (5.4).
5. Bloco do relatório de domingo (5.6), depois do encaixe da sessão de promoções.

Cada etapa testada no PC e commitada; deploy só com o "sobe" do dono.

## 9. Decisões do dono e chamadas minhas

**Do dono:** histórico inteiro, a partir de 2 reclamações; Bloquear/Desbloquear no cadastro do cliente; botões do ML
desabilitados com a frase; antigas em cinza e a atual em destaque; cartão "Pós-venda" com abas ML, Loja 4hobby e Shopee;
"Atendimento ML" fora do menu; o bloco no relatório de domingo às 20h com botão que abre o cadastro.

**Minhas (para o dono conferir):**

- O nome da aba é "Loja 4hobby". A Central de promoções (outra sessão) chama o mesmo canal de **"Loja e balcão"**; os dois nomes
  devem ficar iguais: escolher um.
- A aba Reclamações do cliente só aparece com 1+ reclamação.
- No ML, o bloqueio é o de compras (`order_blacklist`); o de perguntas fica de fora.
- Cliente bloqueado que compra na Loja Integrada ou no Bling: a venda entra normal, com "!" e aviso no Telegram.
- Mensagens das reclamações antigas são lidas ao vivo ao abrir a janela (não ficam guardadas).
