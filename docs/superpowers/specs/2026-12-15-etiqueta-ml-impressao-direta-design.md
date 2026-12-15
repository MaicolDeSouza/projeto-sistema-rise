# Etiqueta do Mercado Livre impressa direto pelo Rise

Data: 15/12/2026. Situação: aguardando a aprovação do dono. Nada programado.

## 1. Para que serve

Hoje o dono emite a nota e imprime a etiqueta 10x15 de cada venda do Mercado Livre no site do ML. Ele quer fazer tudo
pelo Rise:

> "hoje imprimo direto pelo ML, mas quero fazer pelo rise e ter a opção de imprimir logo após a conferência ou todas de
> uma vez, porém o ML só libera a etiqueta após a emissão da NF então a NF também tem que sair do Rise"

Para isso ele instalou uma segunda impressora térmica só para a etiqueta 10x15 (POS-9250, fila do Windows
"ZIJIANG LABEL"). A Elgin L42 Pro Full continua só com as etiquetas de estoque 50x30.

O que muda para quem opera: o botão **Imprimir etiqueta** da venda do ML manda a etiqueta direto para a impressora,
sem abrir o PDF no navegador e sem escolher impressora. E um botão novo em Vendas faz, de uma vez, a nota e a
etiqueta de todas as vendas do ML já conferidas.

## 2. O que já existe

- **Fila de impressão** (`src/lib/etiquetas/fila.js`, tabela `TrabalhoDeImpressao`): o Rise grava os bytes prontos na
  linguagem da impressora e o nome da fila do Windows; o programa do PC (`scripts/impressao-pc.js`, tarefa
  "Sistema Rise - Impressão") pega um trabalho por vez e manda os bytes crus pelo spooler
  (`scripts/impressao-pc/imprimir-cru.ps1 -Impressora <nome>`). Trabalho pego e sem resposta em 2 min vira
  SEM_CONFIRMACAO e nunca volta à fila.
- **Passo "Imprimir etiqueta" da venda do ML** (`src/lib/conferencia/passos.js`, `etiquetaDoML`): só abre com a
  conferência concluída, a embalagem escolhida, a nota autorizada e o envio `ready_to_print`. O clique abre uma aba em
  `/pedidos/conferencia/[id]/etiqueta-ml`, que baixa o PDF do ML (`/shipment_labels?...&response_type=pdf`) e só marca
  `etiquetaImpressaEm` depois de servir (`src/lib/conferencia/paraImprimir.js`).
- **Passo "Gerar NF" da venda do ML** (`src/lib/conferencia/notaML.js`): pronto e no ar, mas desligado pelas travas
  `NFE_EMISSAO` e `NFE_EMISSAO_CANAIS` (as duas fora do `.env` da VPS). Nunca emitiu uma nota real.
- **Conferidas paradas** (`src/lib/conferencia/paradas.js`): a lista de Vendas já sabe quais conferidas pararam sem nota
  ou sem etiqueta.

## 3. O que foi medido em 15/12/2026, com o dono

- A POS-9250 é uma Zjiang ZJ-9250: térmica direta, 203 dpi, fala TSPL (não ZPL). Fila "ZIJIANG LABEL", porta USB002,
  papel 100 mm x 150 mm.
- **PDF 10x15 → imagem → TSPL cru → impressora, sem o driver:** `pdf-parse` (`PDFParse.getScreenshot`,
  `desiredWidth: 800`) + `sharp` (fundo branco, 800x1200, tons de cinza) + `bytesTspl` de
  `src/lib/etiquetas/linguagem.js` (SIZE 100 mm,150 mm; GAP 3 mm). 120 KB de bytes, ~0,3 s, nenhuma biblioteca nova.
  A etiqueta saiu inteira e certa ("Sim, saiu certa").
- **Texto pequeno fraco:** com o corte de preto em 160 e sem contraste, o endereço saiu apagado. O dono comparou três
  faixas e escolheu a **Faixa 3: corte 228 (de 255), DENSITY 12, SPEED 3**.
- O Windows do dono troca a impressora padrão para a última usada; a impressão por nome não depende disso.

**Não medido:** o PDF de uma etiqueta real do ML (tamanho da página, número de páginas), o código de barras real com
o corte 228 (letra grossa engrossa as barras), a conversão rodando na VPS (Linux no Docker; só rodou no Windows) e
tudo o que a entrega 3 do ML já listava para a 1ª nota real.

## 4. Objetivos, o que fica de fora e o que seria fracasso

**Objetivos**

1. Um clique em Imprimir etiqueta, na venda do ML, faz o papel sair na POS-9250.
2. O passo só vira "Impressa" quando o programa do PC confirma que mandou à impressora.
3. A nota do ML sai pelo Rise (ligar o que já está pronto, com o dono olhando a 1ª).
4. Um botão em Vendas gera as notas que faltam e imprime as etiquetas de todas as vendas do ML já conferidas.
5. Sem programa do PC no ar, tudo funciona como hoje (PDF no navegador).

**Fora desta entrega**

- Etiqueta do Melhor Envio e a etiqueta do próprio Rise (motoboy, retirada): continuam em PDF.
- Imprimir a nota (DANFE) na térmica.
- Nota e etiqueta antes de conferir (a Opção 2, recusada pelo dono: "Opção 1", só as conferidas).
- Notas do Bling e da Loja Integrada no botão de lote.
- A etiqueta em ZPL do ML e a etiqueta em A4.
- Imprimir sozinho, sem clique de ninguém.

**Seria fracasso, mesmo funcionando**

- Sair etiqueta em dobro sem ninguém pedir (o Rise nunca reimprime sozinho).
- Uma etiqueta velha sair horas depois, quando o programa do PC voltar.
- Sair mais de uma nota da mesma venda.
- Etiqueta encolhida ou cortada que a transportadora não lê.
- Uma etiqueta 10x15 ir para a Elgin, ou uma de estoque para a POS-9250.

## 5. Caminhos considerados

- **A. O Rise converte o PDF do ML em imagem e manda em TSPL pela fila que já existe. (Escolhido.)** Provado no
  papel em 15/12/2026. O programa do PC não muda; a impressora certa vai no nome gravado em cada trabalho; qualquer
  computador (o da Andrea) imprime na impressora do PC do dono. Custo: a imagem passa por um corte de preto, que
  precisou de calibração (feita).
- **B. Pedir a etiqueta em ZPL ao ML e mandar crua.** Não serve: a POS-9250 não fala ZPL.
- **C. O programa do PC baixa o PDF e imprime pelo driver do Windows.** O driver já imprime certo, mas o programa
  ganharia leitura de PDF, um jeito de imprimir sem janela e as preferências de papel do Windows (que se perdem); mais
  peças no PC e nada testável sem ele.
- **D. Trocar a impressora padrão do Windows e abrir o PDF.** Continua abrindo janela, e o Windows troca a padrão
  sozinho a cada impressão.

## 6. Entrega 1: impressão direta na conferência

### 6.1 Configurações › Etiquetas

Bloco novo **"Etiqueta do Mercado Livre (10x15)"**, abaixo do bloco da impressora de estoque:

| Campo | Regra |
| --- | --- |
| Impressora do Windows | A lista que o programa do PC enxerga, mais "Nenhuma (abrir o PDF)". Nasce em "Nenhuma". |
| Linguagem | TSPL ou ZPL. Nasce em TSPL. |
| Contraste | Inteiro (TSPL 0 a 15, ZPL 0 a 30) ou vazio. Nasce em 12. |
| Velocidade | 1 a 6 ou vazio. Nasce em 3. |
| Imprimir teste 10x15 | Só com impressora escolhida e o programa no ar. |

- A ajuda de cada campo vai na bolha "i". Nada de texto fixo.
- O teste 10x15 é um PDF gerado pelo Rise (moldura a 3 mm da borda, um endereço de exemplo em 11, 10, 8, 7 e 6 pt e um
  bloco de barras) que passa **pelo mesmo caminho** da etiqueta real (PDF → imagem → bytes). É também o jeito de
  provar a conversão na VPS depois do deploy.
- Impressora de estoque e impressora do ML iguais: o Salvar recusa ("Escolha impressoras diferentes para o estoque e
  para o Mercado Livre.").

### 6.2 O clique em Imprimir etiqueta (venda do ML)

A venda abre a janela já sabendo o modo: **direto** quando há impressora do ML escolhida e o programa deu sinal há
menos de 30 s; senão **PDF**, igual a hoje.

No modo direto:

1. O clique não abre aba. O Rise confere o passo como hoje, baixa o PDF do ML, converte e põe na fila um trabalho
   `ETIQUETA_ML` com a conferência, a impressora do ML e quem pediu.
2. O passo mostra "Imprimindo…" e a tela pergunta o estado do trabalho a cada 1 s.
3. **Impresso:** o Rise grava `etiquetaImpressaPor` e `etiquetaImpressaEm` e o passo vira "Impressa". A marca é
   gravada pelo resultado do programa, não pela tela: fechar a janela no meio não perde a marca.
4. **Falhou:** o motivo em vermelho e o botão **Imprimir de novo**.
5. **Sem confirmação** (o programa pegou e não respondeu em 2 min): "Não sei se a etiqueta saiu. Olhe a impressora."
   e **Imprimir de novo**.
6. **Ninguém pegou em 30 s:** "O programa de impressão do PC não pegou a etiqueta." com **Cancelar** (tira o trabalho
   da fila) e **Abrir o PDF**.

Regras:

- **Etiqueta velha não sai:** o trabalho `ETIQUETA_ML` (e o teste 10x15) que ficar mais de 2 min na fila sem ser pego
  vira FALHOU com "O programa do PC não pegou a etiqueta em 2 minutos." e não é impresso depois.
- **Clique duplo:** com um trabalho da mesma venda na fila ou imprimindo, o segundo clique não cria outro; a tela
  acompanha o que já existe.
- **Abrir o PDF** fica sempre no menu ⋮ do passo (o caminho de hoje, pela rota que marca depois de servir).
- **Imprimir de novo** no passo já feito manda outra etiqueta direto, sem pergunta (é o que o botão diz).
- **Página que não é 10x15:** se a página do PDF não tiver a proporção 2:3 (tolerância de 5%), o Rise não imprime
  encolhido: recusa com "A etiqueta do Mercado Livre não veio em 10x15 (veio A x B mm)." e oferece Abrir o PDF.
- **Mais de uma página:** uma etiqueta por página, no mesmo trabalho. Mais de 4 páginas: recusa e oferece o PDF.
- **Quem clica de outro computador:** a etiqueta sai na impressora ligada ao PC do dono.
- **Insumo:** a etiqueta 10x15 da venda do ML continua sendo descontada uma vez quando a venda é postada
  (`descontaEtiquetaDeEnvio`); a impressão direta não desconta nada, nem etiqueta de estoque, nem ribbon.
- **Acesso:** o mesmo de hoje (comprar etiqueta + conferir).

Limite conhecido: o ML marca a etiqueta como impressa quando o PDF é baixado, antes de o papel sair. Se a impressão
falhar e a venda for relida, o passo pode aparecer "Impressa no Mercado Livre"; o Imprimir de novo continua lá.

### 6.3 Como é feito

- **Banco** (uma migration): `TipoDoTrabalho` ganha `ETIQUETA_ML` e `TESTE_ML`; `TrabalhoDeImpressao` ganha
  `conferenciaId` (opcional, com índice); `ConfigDeEtiquetas` ganha `impressoraML`, `linguagemML` (TSPL),
  `contrasteML` (12) e `velocidadeML` (3).
- **Conversão** (arquivo novo em `src/lib/etiquetas/`): PDF → uma imagem de 800x1200 pontos por página → bits com o
  corte 228 → `bytesDaLinguagem` com 100 x 150 mm, vão de 3 mm, 1 coluna, sem margem. O tamanho em pontos, o corte e o
  vão são constantes do código; contraste e velocidade vêm da configuração.
- **Baixar sem marcar:** `paraImprimir.js` separa "conferir o passo e baixar o PDF" de "marcar impressa". A rota do
  PDF usa as duas partes como hoje; a impressão direta usa só a primeira e deixa a marca para o resultado da fila.
- **Fila:** `registrarResultado` marca a conferência quando um `ETIQUETA_ML` termina impresso; `pegarProximoTrabalho`
  vence os trabalhos do ML parados há mais de 2 min; o gatilho dos insumos ignora os dois tipos novos.
- **Programa do PC:** não muda (já imprime pelo nome que vem no trabalho).
- **Tela:** `PassosDaVenda.jsx` ganha o modo direto do passo; o formulário de Etiquetas ganha o bloco novo.

### 6.4 Riscos a conferir

- **A conversão na VPS:** `pdf-parse` desenha com `@napi-rs/canvas`, que tem binário próprio por sistema, e nunca
  rodou no contêiner do app. Conferir logo depois do deploy com o Imprimir teste 10x15.
- **Fontes:** o PDF de teste usa fonte padrão não embutida e saiu certo no Windows; conferir na VPS que o texto do
  teste e o da etiqueta real saem.
- **Código de barras real com o corte 228:** conferir a 1ª etiqueta real com o leitor antes do uso diário. Se não
  ler, baixar o corte (constante) e subir o contraste.

## 7. Entrega 2: a nota do ML pelo Rise

Não é código novo: é ligar o que a entrega 3 da conferência deixou pronto.

- No `.env` da VPS, com o dono olhando: `NFE_EMISSAO=true` e `NFE_EMISSAO_CANAIS=MERCADO_LIVRE` (só o ML; a nota do
  Bling e a da Loja Integrada continuam desligadas). Cópia `.env.bak-*` antes; recriar `app` e `worker`.
- Emitir a 1ª nota real pela conferência de uma venda escolhida pelo dono e medir o que a seção da entrega 3 no
  CLAUDE.md lista: a resposta do emissor, a mensagem se o acesso não puder emitir, **quanto tempo o ML leva para
  liberar a etiqueta depois da nota**, e a etiqueta real saindo 10x15 (agora na POS-9250).
- Se o acesso do Rise ao ML não puder emitir nota, a entrega 3 abaixo passa a só imprimir (as notas seguem no site
  do ML) até isso se resolver.

A entrega 1 não depende desta: com a nota emitida no site do ML, o Buscar nota e o Imprimir etiqueta do Rise já
funcionam.

## 8. Entrega 3: todas de uma vez

### 8.1 Onde

Em [Vendas](https://rise.4hobby.com.br/pedidos), ao lado de "Conferir vendas": botão secundário
**"Etiquetas do ML (N)"**, onde N são as vendas do Mercado Livre **conferidas, com embalagem, que ainda não saíram e
estão sem etiqueta impressa** (a mesma conta das conferidas paradas, só lendo o banco). N zero: o botão some. Sem
programa do PC no ar ou sem impressora do ML: desabilitado, com o motivo.

### 8.2 A janela

Tabela com cabeçalho fixo, uma linha por venda, na ordem do número da venda:

| Marcar | Foto | Venda | Cliente | Itens | Situação |
| --- | --- | --- | --- | --- | --- |

- Foto do 1º item (`FotoComLupa`), "Venda 375", nome do cliente, "1 item" ou "3 itens".
- Situação, como estado e não como frase: **Falta a nota**, **Esperando o ML liberar**, **Pronta**, **Imprimindo…**,
  **Impressa** (verde) ou o erro em vermelho com o link para a venda.
- Todas nascem marcadas. A venda cuja nota está em dúvida ou com erro (Verificar, recusa da Sefaz) nasce desmarcada e
  não pode ser marcada: resolve-se na conferência dela.
- Ação principal: **Gerar notas e imprimir (N)**. Quando nenhuma marcada precisa de nota: **Imprimir etiquetas (N)**.
- Quem não pode emitir nota vê só as que já têm nota.

### 8.3 O que o botão faz

1. Se alguma marcada precisa de nota, pergunta antes: "Emitir N notas fiscais no emissor do Mercado Livre? Nota fiscal
   não tem desfazer." com **Emitir e imprimir** e **Cancelar**. O Enter do leitor de código de barras não confirma.
2. **Notas, uma venda por vez,** pela mesma função do botão Gerar NF da conferência (lê antes de escrever, uma nota
   só por venda, dúvida vira Verificar). Nota recusada, demorando ou em dúvida: a linha mostra o motivo e as outras
   seguem.
3. **Etiquetas, uma por vez, na ordem da lista:** relê a venda no ML; liberada, manda imprimir e espera o resultado
   da fila antes da próxima.
4. As que o ML ainda não liberou são tentadas de novo a cada 10 s, por até 3 min; depois ficam "Esperando o ML
   liberar" e a janela oferece **Tentar de novo**. (O tempo é um chute até a 1ª nota real; é constante do código.)
5. **Parar** interrompe antes da próxima venda. Fechar a janela também. O que já saiu fica feito; abrir de novo
   mostra o estado atual.
6. No fim, uma linha: "7 impressas · 1 esperando o Mercado Livre · 1 com erro na nota".

O lote nunca clica Verificar, Informar nota nem "Conferi: não há nota", e nunca reimprime o que já está impresso.

### 8.4 Na conferência, depois do Gerar NF

Com a nota autorizada e a etiqueta ainda não liberada, a janela da conferência passa a reler a venda sozinha a cada
10 s por até 3 min (a mesma espera do lote), até o Imprimir etiqueta abrir. Não imprime sozinha: o clique continua
do operador. O botão Atualizar fica.

### 8.5 Como é feito

- A lista vem de uma função nova ao lado de `paradas.js` (só banco e travas, sem rede).
- O laço mora na tela e chama as ações que já existem, uma venda por vez (nenhuma requisição longa): emitir nota,
  reler a venda, imprimir direto, estado do trabalho.
- Acesso: conferir + comprar etiqueta para imprimir; emitir NF para a parte das notas.

## 9. Testes

- `teste:etiquetas`: a conversão (PDF de exemplo → 800x1200, corte, página fora de proporção, mais de 4 páginas), os
  bytes TSPL e ZPL do 10x15, a configuração nova, o trabalho do ML que vence em 2 min, a marca da conferência no
  resultado, o insumo que não é descontado e o teste 10x15.
- `teste:conferencia`: o clique no modo direto (enfileira, clique duplo, falha, sem confirmação, cancelar), a volta ao
  PDF sem programa ou sem impressora, a rota do PDF igual a antes, a lista do lote e quem fica de fora dela.
- Na tela, no PC, com dados de teste e a POS-9250 ligada: o bloco de Configurações, o teste 10x15, o passo no modo
  direto e a janela do lote.
- **Só com o dono:** a 1ª etiqueta real, a 1ª nota real e o 1º lote real.

## 10. Ordem

1. Entrega 1 → deploy (uma migration) → escolher a impressora do ML na VPS → Imprimir teste 10x15 pela VPS → 1ª
   etiqueta real (nota ainda pelo site do ML).
2. Entrega 2 → ligar as travas e a 1ª nota real, com o dono olhando.
3. Entrega 3 → deploy → 1º lote real com o dono.

Cada deploy só com o ok do dono.

## 11. Deixado para quem programa

- Como o retrato da conferência diz à tela o modo (direto ou PDF) e o trabalho em andamento da venda. A tela nunca
  recebe o id de um trabalho que não seja da própria conferência: a ação de estado lê o último `ETIQUETA_ML` dela.
- "Quem pediu" no trabalho do ML é o **login** (é o que vai para `etiquetaImpressaPor`), não o nome de tela.
- O Cancelar só vale para trabalho ainda PENDENTE e o encerra como FALHOU com "Cancelado." (não há situação nova).
- A releitura da venda (lote e seção 8.4) é a do botão Atualizar de hoje (`buscarNotaAcao`: pedido e envio no ML).
- Se o `pdf-parse` precisar entrar em `serverExternalPackages` do Next para rodar dentro de uma ação do servidor.
- Os nomes dos arquivos e funções novos, seguindo os vizinhos.

## 12. Decisões minhas, para o dono conferir

- Contraste e velocidade editáveis em Configurações; a grossura das letras (corte 228) fixa no código.
- Etiqueta que fica mais de 2 min na fila não é impressa depois.
- "Imprimir de novo" não pergunta antes.
- O lote só existe com a impressão direta funcionando (sem ela o botão fica desabilitado).
- A venda com nota em dúvida ou com erro fica fora do lote.
- Depois do Gerar NF, a conferência relê a venda sozinha até a etiqueta abrir.
- O lote imprime na ordem do número da venda.
