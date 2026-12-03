# Etiquetas de estoque: lotes, saquinhos e impressão direta (02/12/2026)

Pedido do dono: etiquetar todo o estoque. Cada grupo de peças vai num saquinho zip com uma etiqueta que traz o código
vendido (5 un. do 100101 = `100101_5`), o lote e um número único do saquinho no código de barras, e embaixo o nome, o
código, a localização e um QR Code para o cliente abrir o produto na loja. "Futuramente quero conferir os produtos nas
vendas" bipando os saquinhos, e imprimir a etiqueta do Mercado Livre na mesma impressora, pelo Rise.

Este documento cobre a **fase 1** (lotes, saquinhos, etiqueta e impressão). As quatro seções do desenho foram aprovadas
pelo dono em 02/12/2026, uma a uma.

## Por que

- Hoje o saquinho não tem identificação: separar um pedido depende de contar peça e de lembrar a prateleira.
- Com o código vendido impresso, quem separa pega o saquinho pronto (`100101_5`) em vez de contar 5 peças.
- O número único por saquinho é a base da fase 2 (conferir a venda bipando) e o lote diz de que chegada a peça veio.
- O QR leva o cliente à página do produto (ficha, manual, uso) sem ele precisar procurar.

## Decidido pelo dono

- **Impressora:** C3Tech IT-200 (só térmica direta, sem ribbon; imprime até 108 mm; a ficha cita TSPL, EPL, ZPL e DPL).
- **Etiqueta do saquinho:** 50×30 mm em **2 colunas** (rolo de ~105 mm), térmica direta.
- **Lote = chegada:** cada chegada de compra lançada no estoque é um lote. **O estoque antigo é o lote 1** e a numeração
  segue 2, 3… por produto.
- **Código de barras:** leva o código vendido, o lote e o número do saquinho no lote (`100101_5-3-1`).
- **QR:** link só com o **código do produto**, sem kit, lote nem saquinho ("na loja vendo apenas produto único").
- **Impressão direta**, sem a janela do navegador ("vou imprimir a etiqueta do ML também pelo Rise e teria que ser direto
  para ganhar tempo").
- **Desenho da etiqueta** (abaixo), aprovado depois de seis rodadas ("Sim, fica assim").
- **Telas e fluxo** (abaixo).

## A etiqueta (50×30 mm, 203 dpi = 400×240 pontos)

```
┌──────────────────────────────────────────────────┐
│  ▌▌▌▌▌▌▌▌▌▌▌ código de barras ▌▌▌▌▌▌▌▌▌▌▌▌▌▌▌▌  │  44 × 6,5 mm, largura toda
│ Módulo Relé 1 Canal 5V            ┌──────────┐   │
│ 10A com Optoacoplador             │          │   │  nome: até 3 linhas
│ para Arduino R3                   │    QR    │   │  QR: ~12 mm
│ 100101_5 = 5un                    │          │   │  código: a MAIOR linha, em negrito
│ ┌────┐                            └──────────┘   │
│ │ M2 │ Lote 3 - 1                  Saiba mais    │  localização em caixa preta; lote pequeno
│ └────┘                           sobre o produto │
└──────────────────────────────────────────────────┘
```

| Elemento | Texto | Regra |
| --- | --- | --- |
| Código de barras | `100101_5-3-1` | Code 128, módulo de 2 pontos (0,25 mm), 6,5 mm de altura, **sem** o código escrito embaixo |
| Nome | `Produto.nome` | Letra de ~2,5 mm, sem negrito, até **3 linhas** de ~24 caracteres, quebra por palavra. **Tem de caber com 60 caracteres**: se não couber, a letra do nome diminui só naquela etiqueta (piso de 2 mm); só depois disso corta com "…" |
| Código vendido | `100101_5 = 5un` · `100101 = 1un` | Negrito, ~3,3 mm, a linha de maior destaque. Posição fixa (nome curto deixa espaço em branco acima). Tamanho do saquinho sempre inteiro; produto que o cadastro vende por outra unidade mostra a dela (`930303_5 = 5m`, decisão minha) |
| Localização | `M2` | Caixa preta com letra branca em negrito, ~7,7×5 mm. **Sem localização, a caixa some** e o lote ocupa o lugar |
| Lote | `Lote 3 - 1` | Lote e número do saquinho. Pequeno (~2 mm), sem negrito. **Sem data** |
| QR | link do produto | ~12 mm, à direita |
| Texto do QR | `Saiba mais` / `sobre o produto` | Duas linhas centradas embaixo do QR, negrito, ~2 mm |

A referência visual é o último desenho aprovado na conversa de 02/12/2026 (quatro etiquetas no rolo, duas delas com nomes
de 60 caracteres). As medidas acima podem variar meio milímetro na calibração; o arranjo não muda.

### O que vai nas barras

1. **Forma normal:** `<código vendido>-<lote>-<nº>`, com hífen (leitor em teclado ABNT2 troca a barra). O código vendido
   é o `codigoVendido` de `src/lib/pedidos/codigo.js` (`sku` ou `sku_N`).
2. **Largura:** as barras ocupam até 44 mm (352 pontos = 176 módulos de 2 pontos), com 3 mm livres de cada lado até a
   borda da etiqueta (a zona de silêncio pede 2,5 mm). Tirando início, verificador e parada (35 módulos), cabem **12
   símbolos de dado** (troca de conjunto conta). `100101_5-3-1` usa 10.
3. **Forma compacta** (decisão minha), só quando a normal não cabe (kit de 10+, lote 10+ e saquinho 100+ juntos) e o SKU
   tem até 6 dígitos: 16 dígitos fixos, `SKU(6) kit(3) lote(3) nº(4)` (`1001010100120103`), 8 símbolos no conjunto C.
4. **Último recurso** (decisão minha), SKU com letra que não cabe: `S` + o número interno do saquinho. É o único caso em
   que as barras não trazem as três informações; a tela de saquinhos marca esses.
5. O saquinho guarda os dois textos: `codigo` (sempre a forma normal, única no banco) e `codigoDeBarras` (o que foi
   impresso). A fase 2 reconhece as três formas (tem hífen; 16 dígitos; começa com `S`).

### O QR e o link

- Conteúdo: `https://rise.4hobby.com.br/q/<sku do produto>` (a base é a `APP_URL_PUBLICA`). O saquinho `100101_5` e o `100101_10` levam `/q/100101`. O kit
  cadastrado como produto próprio (tipo composição) usa o código dele.
- Rota pública nova `GET /q/[codigo]`: redireciona (302, o destino pode mudar) para `Produto.urlLojaIntegrada`; produto
  sem página, código desconhecido ou destino desligado caem na página inicial da loja. Não mostra nada do Rise.
- Caddy: entrada própria no `deploy/caddy/Caddyfile`, no molde de `@pedidoPublico` (só GET e HEAD, formato exato do
  caminho, maiúsculas e minúsculas).
- Não gravamos o endereço da loja no QR porque ele muda com o nome do produto e a etiqueta impressa quebraria.
- **Destino configurável** em Configurações › Etiquetas: "Página do produto na loja" (padrão) ou um endereço fixo. Proposta
  minha; o dono não escolheu outro destino. Risco conhecido: o Mercado Livre pede para não mandar no pacote material que
  leve o comprador para fora da plataforma, e esses saquinhos vão também em vendas do ML. A troca do destino não exige
  reimprimir.
- Para o QR sair com quadradinhos maiores, o link pode ir em maiúsculas (modo alfanumérico, versão 2). Fica com o
  construtor decidir depois de ler com celular de verdade; se algum leitor recusar, vai em minúsculas.

## Lotes

- **Um lote por chegada, numerado por produto a partir de 1**, nunca reaproveitado.
- **Estoque antigo = lote 1:** na implantação, um script (`--simular` / `--confirmo`) cria o lote 1 de origem INICIAL para
  todo produto com estoque maior que zero naquele momento (fora serviço e kit de estoque calculado), com a quantidade do
  estoque do dia. Produto sem estoque não ganha lote; a primeira chegada dele é o lote 1. Sem isso, uma chegada depois da
  implantação pegaria o número 1 antes do estoque antigo (decisão minha sobre o como).
- **Chegada de compra:** dentro da transação de `lancarEstoqueDoItem` (`src/lib/compras/lancamento.js`), junto do
  `LancamentoDoItemDeCompra`. Quantidade em **peças** (`unidadesNoRise`: caixas × fator). É o único caminho de entrada
  por compra (Lançar estoque, Lançar todos, AliExpress e Mercado Livre passam por ele).
- **Desfazer lançamento** (`desfazerUltimoLancamento`): o lote fica marcado desfeito e os saquinhos dele, cancelados. O
  número do lote não volta.
- **Ordem de produção concluída** (`concluir` em `src/lib/producao/banco.js`): vira lote de origem PRODUCAO do produto
  montado (decisão minha).
- **Lote manual:** botão "Novo lote manual" na janela, com quantidade e observação, para o que não veio por compra nem
  produção (decisão minha).
- Ajuste de estoque, balanço e venda **não** criam nem alteram lote.

## Saquinhos

- Numerados **dentro do lote** (1, 2, 3…), qualquer que seja o tamanho, sem repetir nem reaproveitar; o cancelado mantém
  o número.
- Nascem no "Imprimir". **Reimprimir mantém o mesmo número** (a térmica direta apaga com sol, calor e atrito) e conta as
  reimpressões.
- **Não mexem no estoque.** São uma camada por cima: a fase 1 não dá baixa nem sabe o que foi vendido. Por isso "peças
  com etiqueta" é quanto foi impresso, e passa do estoque com o tempo; quem corrige é a fase 2.

## Telas e fluxo

1. **Pedido de compra:** depois de lançar o estoque de um item, o botão **Etiquetas** na linha do item
   (`EditorDoPedidoCompleto`, `PopupLancarEstoque`, `PopupLancarTodos`) abre a janela já no lote daquela chegada.
2. **Estoque › Etiquetas** (`/estoque/etiquetas`, cartão novo na página do bloco): produtos com estoque, com código,
   nome, localização, estoque e peças com etiqueta. `CabecalhoOrdenavel` em toda coluna (por localização, para ir de
   prateleira em prateleira), busca, `NavegacaoDoTopo` com "100 por página" e `LembrarLista`. Clicar abre a janela.
3. **Janela "Imprimir etiquetas"**, com duas abas:
   - **Imprimir:** cabeçalho com código, nome, localização e estoque; seletor de lote (o mais recente primeiro, com
     número, data, origem e peças; a data aparece só aqui); "Novo lote manual"; linhas "saquinho de N un. × quantos",
     sugerindo 1 un. e os kits que o produto tem anunciados no Mercado Livre, mais "outro tamanho"; a soma contra as peças
     do lote ainda sem etiqueta, com aviso âmbar quando passa (não bloqueia); ação principal **Imprimir N etiquetas**.
   - **Saquinhos:** os já impressos do lote, com número, tamanho, impresso em e situação; **Reimprimir** e **Cancelar**
     (com popup listando os saquinhos, nunca `confirm()`).
   - Estado da impressora no rodapé ("Impressora conectada" / "Impressora desligada") e o botão secundário **Baixar PDF**.
4. **Lista de Produtos:** o menu ⋮ ganha "Etiquetas", que abre a mesma janela.
5. **Configurações › Etiquetas:** medidas do rolo (largura e altura da etiqueta, colunas, margem lateral, espaço entre
   colunas e entre linhas), linguagem da impressora, impressora do Windows, destino do QR, a chave do programa de impressão
   e **Imprimir teste** (duas etiquetas com borda, para acertar o alinhamento).

Tudo segue o "Padrão visual" e os "Padrões do projeto" do `CLAUDE.md` (uma ação principal, `BolhaDeAjuda`, `propsDoFundo`,
"Sair sem salvar?", texto com acento).

## Impressão

### Abordagens consideradas

1. **PDF pela janela do navegador:** mais simples, sem programa no PC; um clique a mais por impressão e não serve para a
   etiqueta do ML em ZPL. Era a minha recomendação; fica como reserva.
2. **Direto para a impressora (escolhida pelo dono):** sem janela, e o mesmo caminho imprime a etiqueta do ML na fase 3.
   Custa um programa no computador da impressora e uma fila no Rise.
3. **Programa de etiquetas à parte com planilha exportada:** descartado; o número do saquinho e a reimpressão sairiam do
   controle do Rise.

Dentro da 2, o como é decisão minha: **programa próprio do Rise no PC**, e não QZ Tray (pede Java e certificado para não
perguntar a cada impressão) nem WebUSB (exige trocar o driver da impressora no Windows).

### Como funciona

- **A etiqueta é montada no servidor como imagem**, ponto a ponto (840×240 pontos por linha de 2 etiquetas), e mandada à
  impressora como bitmap. Motivo: sai idêntica ao desenho aprovado (letra, acento, caixa preta) sem depender das fontes
  internas da impressora nem da emulação dela. Uma única função de desenho serve a impressão direta e o PDF de reserva (o
  PDF é a mesma imagem numa página de 105×30 mm, pelo `pdfkit` que o projeto já tem).
- **Fonte embutida no repositório** e texto desenhado como contorno, para a imagem sair igual no PC e no contêiner da VPS
  (que não tem as fontes do Windows). `sharp` já existe; falta uma biblioteca de Code 128 e QR (por exemplo `bwip-js`).
- **Fila de impressão** no banco: cada "Imprimir" grava um trabalho com os bytes prontos na linguagem escolhida (TSPL
  primeiro; ZPL como alternativa em Configurações). Quantidade ímpar deixa a última etiqueta da linha em branco.
- **Programa do PC** (`npm run impressao:pc`, no molde do `worker:pc`, mas falando com o Rise por HTTPS e chave, sem túnel):
  manda sinal de vida e a lista de impressoras do Windows, busca o próximo trabalho, escreve os bytes crus na impressora
  e devolve o resultado. Não desenha nada, então quase nunca muda.
- **Rotas do programa:** fora do login, autenticadas pela chave (guardada só em hash), no molde das extensões
  (`src/lib/compras/aliexpress/chave.js` e `@extensaoAliExpress` no Caddyfile): sinal, próximo trabalho e resultado.
- **Nunca reimprime sozinho.** Trabalho pego e sem resposta vira "sem confirmação" depois de um prazo, e a tela oferece
  Reimprimir. Duas etiquetas com o mesmo número são pior que uma etiqueta a menos.
- **Programa fora do ar:** o Imprimir avisa "Impressora desligada" e o trabalho espera na fila; o Baixar PDF resolve na
  hora. Linha na Saúde do Rise com o último sinal do programa.

## Dados (nomes a confirmar pelo construtor)

- `LoteDeEstoque`: produto, `numero` (único por produto), `origem` (INICIAL, COMPRA, PRODUCAO, MANUAL), o lançamento de
  compra ou a ordem de produção de origem (únicos), quantidade em peças, observação, `desfeitoEm`.
- `Saquinho`: lote, `numero` (único no lote), `unidades`, `codigo` (único), `codigoDeBarras`, `impressoEm`,
  `reimpressoes`, `canceladoEm`, quem imprimiu.
- `TrabalhoDeImpressao`: tipo (SAQUINHOS, TESTE), os saquinhos, os bytes, situação (PENDENTE, IMPRIMINDO, IMPRESSO, FALHOU,
  SEM_CONFIRMACAO), erro, quem pediu, datas.
- `ConfigDeEtiquetas` (linha única): medidas do rolo, linguagem, impressora, destino do QR, hash da chave e último sinal do
  programa.

A numeração de lote e de saquinho é garantida pelo banco (índice único + linha travada na hora de numerar), não por
conferência antes de gravar: dois cliques ao mesmo tempo não podem gerar o mesmo número.

## Acessos

- `sub("tela.estoque.etiquetas", "Estoque › Etiquetas", "tela.estoque")` em `src/lib/acessos/recursos.js`: **ver** = a
  lista e os saquinhos; **editar** = imprimir, reimprimir, cancelar e criar lote manual.
- Configurações › Etiquetas: sub de `tela.configuracoes`, como as outras.
- O botão do pedido de compra e o do menu ⋮ aparecem só para quem vê Etiquetas.
- A rota `/q/` e as do programa não têm login; cada uma confere o próprio formato ou a chave.

## Fora desta fase

- Conferir a venda bipando os saquinhos e dar baixa por saquinho (fase 2).
- Etiqueta de envio do Mercado Livre pelo Rise (fase 3; usa a mesma fila e o mesmo programa).
- Etiqueta do Melhor Envio pelo programa, mais de uma impressora, etiquetas pelo MCP e contagem de leituras do QR.

## O que não pode acontecer

- Dois saquinhos com o mesmo código, ou a mesma etiqueta impressa duas vezes sem alguém pedir.
- Etiqueta mexendo no estoque, no Bling ou em qualquer canal.
- Lote de um lançamento desfeito continuar valendo.
- O link público mostrar custo, estoque, fornecedor ou qualquer dado interno.
- Imprimir depender da janela do navegador no caminho normal.

## Riscos e o que ainda não foi medido

- **A IT-200 não chegou.** Nada foi testado nela: o bitmap em TSPL ou ZPL, a escrita crua pela USB no Windows, o sensor
  no rolo de 2 colunas e a largura real do rolo. A primeira tarefa com a impressora na mão é a impressão de teste. Até
  lá o programa tem um modo que grava os bytes em arquivo, e o PDF de reserva garante a impressão.
- **Térmica direta apaga.** Comprar etiqueta "protegida" (top coat), guardar longe de sol e calor; o Reimprimir cobre o resto.
- **Leitura do QR em maiúsculas** e do Code 128 de 6,5 mm: conferir com o leitor e com celular de verdade.
- **Política do ML** sobre material no pacote (acima).

## Fica com o construtor

- Ler `node_modules/next/dist/docs/` antes de codar (o `AGENTS.md` avisa que este Next mudou).
- A biblioteca de código de barras/QR, a fonte embutida e como desenhar o texto em contorno.
- Como escrever bytes crus na impressora do Windows a partir do Node, e como o programa liga com o Windows.
- Os nomes finais de tabelas, colunas, rotas e arquivos, e onde mora cada função (`src/lib/etiquetas/`).
- De onde ler os kits anunciados do produto para sugerir os tamanhos (`src/lib/canaisDeVenda/ml/`).
- `npm run teste:etiquetas` (Postgres local, sem rede, só `ZZ-ETQ-*`): regras do código e da largura, as três formas das
  barras, quebra do nome com 60 caracteres, lote na chegada e no desfazer, numeração com dois ao mesmo tempo, reimpressão,
  fila (pegar, resultado, sem confirmação), rota `/q/`, Caddyfile e acessos (o guarda estático do `teste:acessos` continua
  passando).
- Execução inline, sem subagentes; ao fim, `CLAUDE.md`, lint e o ritual de fim de sessão.
