@AGENTS.md

# Sistema Rise

Painel de controle das operações de uma loja de eletrônicos (4hobby) que vende no
**Mercado Livre** e na **Loja Integrada**, com o **Bling** como ERP. **Roda numa VPS da Hostinger desde 09/10/2026**
(https://rise.4hobby.com.br); a máquina do dono é o ambiente de desenvolvimento.

Organizado em **blocos** no menu lateral, cada um desenvolvido de forma independente.

## Convenções

- **JavaScript**, sem TypeScript. O client do Prisma é gerado em `.ts` (o gerador da v7 não
  emite JS) e fica em `src/generated/`, fora do git — nada escrito à mão é TypeScript.
- **Interface e código em português**, sem acentos nos identificadores e comentários.
- **Comentários explicam o porquê**, não o quê. Se um trecho parece estranho, o comentário
  diz que problema ele evita.
- **Preço: sempre o NORMAL (de tabela), nunca o promocional** — regra do dono em 19/09/2026,
  **valendo para todas as sessões** (Agente 1, Agente 2 e `main`). Vale para todo preço de
  concorrente ou fornecedor que o sistema mostra, compara, ordena ou copia para outro campo. O
  promocional (desconto à vista, pix, campanha) é temporário, e comparar ou ordenar por ele engana.
  Só se usa o promocional **na falta do normal** (`normal ?? promocional`), e nunca no lugar dele
  quando os dois existem. Onde a tela mostra os dois lado a lado (Mercados, prévia do teste de
  fonte), o promocional aparece como informação, **não** como o número que decide. Ao escrever
  código novo que escolhe um preço, siga isso e diga no comentário.
- Fonte única para listas que a tela usa: `src/lib/blocos.js`, `src/lib/canais.js`,
  `src/lib/unidades.js`, `src/lib/limites.js`, `src/lib/fiscal.js`,
  `src/lib/integracoes/registro.js`.

## Padrões do projeto

Regras de **dado e de interface que valem em toda tela, de toda sessão** (Agente 1, Agente 2, a
principal). Cada uma diz onde está o componente ou a função, para a próxima tela **reaproveitar** em
vez de reinventar. Quando o dono decidir um padrão, ele entra aqui, com a data. Onde a regra já
existe em texto corrido mais abaixo, esta seção só aponta para lá.

**Dado**

- **Telefone** (`src/lib/telefone.js`, decidido em 19/09/2026): **grava só os dígitos com DDD, sem
  código de país** (`54988990008`); a tela e a digitação usam **`(54) 98899-0008`** (fixo:
  `(54) 3333-4444`). Vale para todo campo de telefone.
  - **Validação:** DDD real (lista fechada de 67; "10" e "23" não existem), celular com 11 dígitos e
    9 depois do DDD, fixo com 10 dígitos começando de 2 a 5. Colar `+55 54 98899-0008` é aceito. Um
    número com DDD que não existe é **recusado** com o texto digitado na mensagem.
  - **Filtra a cada tecla** (some letra) e **formata ao sair do campo**, o mesmo momento do CPF/CNPJ.
    Formatar a cada tecla trava o apagar: apagar o hífen não muda os dígitos e a máscara o devolve.
  - **Por que dígitos, e não formatado como o CPF:** o telefone é *consumido* — vira link de
    WhatsApp (`wa.me/55…`), vai para integração e é buscado por quem digita só o número. Formatado,
    `(54)98899-0008` e `(54) 98899-0008` seriam dois textos para o mesmo número. O documento só é
    exibido e conferido.
  - **O dono sugeriu `(xx)9NNNNNNNN`** (sem espaço nem hífen). Ficou o formato usual de leitura
    `(xx) 9NNNN-NNNN`; a entrada nesse formato é aceita. Trocar o de tela é uma linha em
    `formatarTelefone` e **não muda o que está gravado**.
- **CPF, CNPJ e CEP**: conferidos e gravados **formatados** (`src/lib/documentos.js`).
- **Vários valores no mesmo campo** (`ListaDeValores`): o **primeiro é o principal** e fica na coluna
  original (`telefone`, `email`); os demais vão para uma lista (`String[]`). Um `<input>` por linha
  com o mesmo `name`, lido com `formData.getAll`. Linha em branco sai e repetido vira um só.
- **Marca e Modelo** sempre em MAIÚSCULAS (ver "Produtos: Buscar por código").
- **Valor em dinheiro SEM espaço depois do símbolo** (regra do dono em 22/11/2026: "Sempre quando houver valor R$ ou $
  não precisa ter espaço entre eles"): `R$18.195,36`, `US$12,50`, nunca `R$ 18.195,36`. O `Intl.NumberFormat` com
  `style: "currency"` põe um espaço (NBSP) depois do símbolo, então **todo formato de moeda passa por `src/lib/dinheiro.js`**
  (`formatoDeMoeda(opcoes)` no lugar do `new Intl.NumberFormat`, `emDinheiro(valor)` no lugar do `toLocaleString`) e
  texto montado à mão escreve `R$${valor}`. Aplicado em 22/11/2026 a todo o Rise (Opção 1 do dono: telas, PDFs, Telegram,
  MCP, relatório, prompts e a janela do chat da loja), 99 arquivos.
- **Texto da descrição** (pedidos do dono em 03/11/2026, `normalizarDescricao` em `src/lib/ia/revisaoDescricao.js`): sempre
  uma linha em branco depois do título (`espacoAposTitulo`; só quando a 1ª linha é um título em maiúsculas) e o valor de cada
  "- Nome: valor" das Especificações técnicas começando com maiúscula (`maiusculaNoValor`, também dentro de
  `formatarLinhaTecnica`, para a chave da loja de origem casar com a linha). Vale na IA (`montarDescricao`), no editor
  (`organizarDescricao`), na proposta (`gravarProposta`, seção descricao) e no Salvar do produto (esquema `descricaoBase`).
  Desde 07/11/2026 a `normalizarDescricao` passa cada linha técnica pela `formatarLinhaTecnica` inteira (`formatarLinhasTecnicas`:
  unidade colada e "tensão" no lugar de "voltagem"), então a proposta e o texto digitado também gravam "5V"; a prosa não muda
  ("consome 2 A partir de"). Depois dessas regras fixas valem as **Correções da descrição** do dono (seção própria, abaixo).
  **O título da descrição e o 1º item incluso acompanham o Nome** (`acompanharTituloNaDescricao`): desde 03/11/2026 o título
  (1ª linha em maiúsculas) acompanha sempre, e o item quando é o Nome de antes ou o título antigo da descrição (sem acento,
  "*SKU" ou "(Cód. …)" na comparação); a proposta que aplica Nome e descrição juntos também passa por aqui.
- **Estilo dos parágrafos da descrição = um bloco só, igual em todo prompt** (pedido do dono em 09/11/2026: "não fica fluido no
  mesmo raciocínio ... tenho que ler 2 a 3 vezes", com a Smartkits como referência). O bloco "ESTILO DOS PARÁGRAFOS" mora em
  `src/lib/ia/estiloDosParagrafos.js` (ordem direta começando pelo sujeito, cada frase continuando a anterior com o porquê,
  frases de 15 a 30 palavras, sem ";" nem ":" dentro do parágrafo, um "assim não / assim sim" e a releitura antes de
  responder) e entra **igual** na seção PARÁGRAFOS de todo prompt de `docs/prompts-descricao/`, no `PROMPT_DESCRICAO_PADRAO` e
  no roteiro da proposta (v18, que o manda seguir mesmo quando o prompt não o traz). **Prompt novo copia o bloco e escreve só
  o tamanho e o conteúdo de cada parágrafo; nunca redefine o estilo nem pede "frases curtas de no máximo N palavras"** (foi
  essa regra, nas fresas e nos eletroímãs, que deixou o texto picado). O `teste:extracao` falha se um arquivo da pasta não
  trouxer o bloco igual, voltar a pedir frase telegráfica ou passar do teto da tela (`MAXIMO_PROMPT_DESCRICAO`, 16.000 desde
  09/11/2026). O prompt da biblioteca da VPS é cópia do arquivo: mudou o bloco, regrave a biblioteca. Regras comuns e molde de
  prompt novo em `docs/prompts-descricao/LEIA-ME.md`.
- **% de lucro = MARKUP sobre o custo, nunca margem sobre o preço** (pedido do dono em 24/10/2026: "custo R$ 50 com 100%
  = R$ 100"). Cadastro de Produto e edição rápida: `(preço − custo) ÷ custo`, sem o imposto (`calcularMarkup` em
  `lib/margem.js`; o R$ continua líquido). Mercado Livre: o lucro ÷ o CUSTO TOTAL (fornecedor + comissão + tarifa +
  frete + imposto, o "Total dos custos" da tela; dono: "quero que o custo total entre na conta"), em
  `custosDoAnuncio().markup`; o modo "percentual" do `precoPorMargem` resolve `P = (1+m)·fixos ÷ (1 − (1+m)·(comissão% +
  imposto%))` (custo R$ 80,48 + frete R$ 19,05 com 13% de comissão e 40% dá R$ 189,85). Proposta de produto: opções de 60,
  80 e 100%, piso de 30% e aviso abaixo de 60% (25/10/2026); proposta do ML: **desde 05/11/2026 sem %**, o preço que deixa no
  ML o mesmo lucro em R$ da loja (ver "Preço do ML" na proposta de anúncio; de 25/10 a 05/11/2026 era piso de 30% com as
  taxas e desejado 40%, antes 40% de piso e antes 30% de margem). Propostas gravadas antes guardaram `margem` e
  aparecem como margem. Os nomes antigos (`calcularMargem`, `CalculadoraDeMargem`, `dado.margem`) ficaram; tela nova
  mostra markup. **As seções abaixo que falam de "margem" de 30% ou 60% descrevem o que valia antes.**
- **Mínimos do preço do ML (27/11/2026, pedido do dono, commit `e8a4ee25`, NO AR em 28.11.2026.157):** lucro de pelo menos **R$5** por venda
  (`LUCRO_MINIMO_ML`, de 11/11/2026, que só valia no botão "Preço pelo lucro da loja") e preço de pelo menos **R$19**
  (`PRECO_MINIMO_ML`, `comPrecoMinimo` em `canaisDeVenda/ml/faixas.js`: abaixo disso o comprador paga o frete; em 90 dias foi 1
  venda abaixo de R$19 em 169 do ML). Valem no preço que o Rise CALCULA: a proposta do ML pelo MCP (`precoDaPropostaML`, com
  aviso), o botão (`precoPelaFaixaNoML` devolve `precoMinimo` e `lucroNoPreco`), a variante (`clonarVarianteML`) e o anúncio
  já publicado que o MCP reaproveita ou que a proposta acha (`precoDoPublicadoPelasRegras` em `propostaDeAnuncio/ml.js`: preço
  abaixo dos mínimos sobe para o da proposta, **só para cima**, gravado no Rise pelo Salvar do publicado; o dono confere e usa
  o Enviar mudanças). **O preço continua editável no editor** ("deixa aberto para eu editar"): nenhuma validação recusa menos.
  Roteiro do ML v15.
- **Fornecedor padrão do produto** (pedido do dono em 08/11/2026: "sempre que o produto tiver um único fornecedor
  automaticamente deve marcar aquele como padrão"): o **único fornecedor é sempre o padrão**; com vários, **o padrão não
  sai** até o dono marcar outro (lixeira desabilitada com o motivo no `title`, regra 8, e o servidor recusa igual);
  sozinho, sai mesmo marcado. Regra pura em `src/lib/fornecedorPadrao.js` (`comPadraoUnico`, `podeRemoverFornecedor`,
  `semOFornecedor`): a aba abre com o único já marcado e o Salvar grava. No banco, `garantirPadraoDoUnico`
  (`src/lib/fornecedorPadraoBanco.js`) marca e leva o custo do vínculo para o produto (menos com peças próprias ou vínculo
  sem custo), chamada no `removerFornecedorDoProduto`, no `marcarReferencias` do MCP (roteiro de referências v2) e no
  `gravarVinculo` do AliExpress. **Exceção:** o fornecedor do Bling em rascunho que ainda vale (`rascunhoVale`) conta como
  fornecedor (a aba mostra dois e o rascunho é o padrão), então o vínculo real não é marcado. Até ali, remover o padrão
  passava a marca ao mais antigo em silêncio e o custo trocava sem o dono escolher. Os que já estavam sem padrão:
  `scripts/fornecedor-padrao-unico.js --simular | --confirmo` (VPS em 08/11/2026: 5 a corrigir, todos Fortek; 229 com
  rascunho do Bling e 149 com vários ficam; **não aplicado**, esperando o dono). Testes no `teste:cadastros` e no `teste:mcp`.

- **marcarReferencias com item SEM código** (12/11/2026, os micromotores N20 da NexMind): "N/A" é a marca de sem código da coleta,
  nunca um código. Casar por ele ligava o PRIMEIRO "N/A" da fonte (o motor N20 virou o UNO R3 no 130501, desfeito na hora). Agora
  (`src/lib/referencias/marcar.js`) o item sem código vai pelo endereço ou pelo **nome exato** (`nome` no item do MCP; "N/A"
  sozinho é recusado no esquema), grava o código vazio (como a tela de Fornecedores, para o custo seguir a lista pelo nome) e
  desmarca pela descrição. Teste no `teste:mcp`.

**Interface**

- **Formulário de Cadastros:** `Campo` dentro de um `Card`. O envio é **manual** (`onSubmit` +
  `startTransition`), porque o React 19 limpa o formulário depois de uma action. Campos de um tipo
  ficam **montados e ocultos** (`hidden`) quando o outro tipo está escolhido, e o **servidor zera** o
  que não é do tipo salvo.
- **Abas para agrupar um formulário** (decidido em 19/09/2026 como padrão do sistema; **aplicado só
  ao Cliente**, e o dono pediu para **não mexer no resto agora**). Abas lado a lado como as do
  cadastro de Produto: `Card className="p-0"`, barra com `border-b-2`, a ativa em `border-acento`
  e as demais em `text-suave`. Regras, todas em `FormularioCliente.jsx`:
  - **Todas as abas ficam montadas e só escondidas (`hidden`)** (`Painel`): campo desmontado não
    entra no `FormData`, e salvar de uma aba perderia o que foi digitado nas outras.
  - **Erro do servidor leva à primeira aba com erro** e põe um **ponto vermelho** no título de cada
    aba com erro. A tabela `ABA_DO_CAMPO` diz em que aba mora cada campo; campo novo entra nela.
  - **Campo inválido para o navegador numa aba escondida abre a aba** (`onInvalidCapture`): o
    navegador não consegue focar um campo `display: none`, e o Salvar — que fica fora das abas —
    parecia não fazer nada.
  - Formulários que ainda **não** seguem: Fornecedor, Concorrente e Transportadora
    (`FormularioParceiro`), e os demais do sistema. Convertê-los é pedido do dono, não é dívida.
- **Escolha entre poucas opções:** opções lado a lado com `<input type="radio">` de verdade
  escondidos (`EscolhaDoTipo` em `FormularioCliente.jsx`). Entram no envio como um `<select>`
  entraria, e o teclado continua funcionando.
- **Ajuda de campo:** bolha "i" (`BolhaDeAjuda`), abre **para cima**; nunca texto fixo embaixo do
  campo. Ver "Ajuda de campo é bolha".
- **Exclusão:** popup listando nome e código de cada item, **nunca** `confirm()` nativo (Produtos).
- **Janela (popup) com fundo escuro:** o fundo fecha a janela **só se o botão do mouse foi apertado E solto nele**
  (`{...propsDoFundo(fechar)}` no elemento do fundo, `src/lib/fundoDaJanela.js`, decidido pelo dono em 10/10/2026).
  O `onClick` com `target === currentTarget` fechava também quando se selecionava o texto de um campo e se arrastava
  para fora (o navegador manda o `click` ao ancestral comum): a janela fechava e o digitado se perdia. O estado é por
  elemento (`WeakMap`), porque há janela dentro de janela. **Janela nova usa o `propsDoFundo`, nunca o `onClick` direto.**
- **Sair sem salvar?** (pedido do dono em 14/10/2026, no desenho dos editores de anúncio): formulário ou janela com
  alteração não salva **pergunta antes de descartar**, com o pop-up "Sair sem salvar?" (`role="alertdialog"`, título,
  uma linha, **Continuar editando** com o foco e **Sair sem salvar** em vermelho; clicar fora e Esc também continuam
  editando, `propsDoFundo`). Sem alteração, sai direto. Já seguem: os editores de anúncio ML e LI (X, Esc e fora), a
  janela de Fotos, a de Descrição e as Configurações do Rise AI; desde 14/10/2026 o **Cancelar do cadastro de
  produto** (`pedirCancelamento`, em `FormularioProduto.jsx`; o "Sair sem salvar" também apaga o rascunho e o lote de
  fotos). Substitui o "sem confirmação" de 18/09/2026. O botão Voltar (seta) do cadastro ainda não pergunta.
- **Sincronização ou envio que DEU CERTO termina num popup com OK** (pedido do dono em 14/10/2026: "ao finalizar a
  sincronização, deve mostrar um popup informando que foi bem sucedida e um botão de OK"; não havia componente pronto,
  só faixas dentro da janela). Componente `ConclusaoDoEnvio` (`src/components/ui/`, `role="alertdialog"`, círculo verde,
  título, a frase e a lista do que foi feito, o aviso âmbar do que ficou pendente e o botão **OK** com o foco; OK, Enter,
  Esc e clique fora fecham, e o Esc/Enter são ouvidos na captura para não fechar também a janela de baixo). **Só o
  sucesso passa por ele:** a falha e o resultado parcial continuam em vermelho/âmbar dentro da janela, que precisa ficar
  à vista enquanto o operador decide. Já usam: a janela do Bling (Sincronizar, Cadastrar e Enviar estoque, depois de
  reler o Bling) e o editor da Loja Integrada (Sincronizar e Cadastrar). **Canal novo com envio usa o mesmo componente**,
  para a conclusão parecer igual em todo lugar; o Publicar do ML tem a janela de resultado própria (`JanelaPublicarML`) e
  não foi trocado.
- **Foto pequena (miniatura de produto):** mouse em cima abre uma **prévia ampliada** (260 px, acima da linha) e o
  clique abre a **foto grande** (`FotoComLupa`, `src/components/ui/`, decidido pelo dono em 12/10/2026). Miniatura nova
  usa esse componente, nunca monta o seu. A lista de Produtos já usa, e a do Scraper desde 28/10/2026 (`Miniatura` de
  `TabelaMercados.jsx`, que só tinha a foto parada); **`ReferenciasDeMercado.jsx` ainda tem a cópia
  própria** (`Foto`, com o mesmo desenho) e as telas de fotos do produto usam `ImagemComZoom`, que é outro caso (zoom
  dentro da caixa, para comparar duas fotos). Migrar as cópias é pedido do dono, não dívida.
- **Rascunho automático do cadastro de produto** (pedido do dono em 13/10/2026, opção 1: no navegador): tudo o que ele
  edita fica no `localStorage` e volta ao recarregar a página; o banco só muda no Salvar, e **ao salvar ou cancelar o
  rascunho some**. Chave `rise:rascunho:produto:<id>` (`:novo` e `rise:rascunho:clone:<id>` no cadastro novo e no
  clone). Entra: os campos do formulário, o tipo e as peças do kit, fornecedores e concorrentes, as fotos do painel
  (com o lote temporário), documentos enviados ou excluídos e o gasto com IA da edição; **não** entra o que é só tela
  (lupa marcada, opções de título, aba aberta). Regra pura em `lib/rascunhoDoCadastro.js` (montar, ler, validade:
  texto 7 dias; fotos e documentos só 20 h, porque o worker apaga o lote com 24 h), `localStorage` com try/catch em
  `lib/rascunhoNoNavegador.js` e o relógio em `components/produtos/useRascunhoAutomatico.js` (grava 800 ms depois da
  última tecla e na hora ao sair da aba; só com o cadastro alterado; nunca enquanto o aviso estiver pendente).
  - **Ao abrir com rascunho:** aviso âmbar "Alterações não salvas deste cadastro, de hoje às 17:06" com **Recuperar**
    (principal; espera as fotos do produto carregarem) e **Descartar**. Se o produto foi salvo de novo depois do rascunho
    (`Produto.atualizadoEm` ≠ o da época), o aviso diz que recuperar sobrescreve o que mudou.
  - **O `input` marca "alterado", e não só o `change`** (que só dispara ao sair do campo): senão quem digita e recarrega
    sem sair do campo perderia tudo (achado na tela). E a primeira gravação resolve o aviso (`setResolvido`): o que
    está no armazenamento passou a ser o rascunho DESTA tela, não um antigo esperando decisão (sem isso o aviso
    reaparecia sozinho e travava as gravações).
  - **Lido com `useSyncExternalStore`** (o React 19 barra `setState` em efeito). Janela privada ou armazenamento cheio
    só tiram o rascunho; o cadastro funciona igual. Conferido na tela no ZZ-TESTE-BLING: gravar, Recuperar, Descartar,
    Cancelar e Salvar apagando. **Não testado:** o gravar-ao-sair-da-aba (`pagehide`), a volta das fotos com o lote já
    expirado e o rascunho de clone.
- **Última escolha de prompt e de modelo da descrição** (pedido do dono em 13/10/2026): fica no `localStorage`
  (`rise:descricao:preferencia`, `lib/preferenciaDaDescricao.js`), vale para todo produto e volta ao abrir "Criar
  descrição". Só o que o **dono escolhe** é gravado (trocar no seletor, criar, excluir, "Usar como padrão"); o que a
  janela aplica sozinha ao abrir **não** (`aplicarLista(..., lembrar)`), senão o padrão de hoje viraria "a escolha" e o
  "Usar como padrão" de amanhã perderia para ele. Prompt excluído ou modelo que saiu da lista cai no padrão, sem erro.
- **Ícone de estado na coluna Canais:** o ícone **Rise** (Conferido, verde/fosco, com o "!" do kit) vem antes do Bling;
  cor = estado, selo "!" no canto superior direito, texto do estado no `title` e no `aria-label`. A coluna "Conf." e a
  coluna vazia depois de Canais saíram em 12/10/2026 (o menu ⋮ mora no fim da célula Canais).
  **Filtro da coluna (28/10/2026, Opção 1 do dono):** o popup mostra os próprios ícones (Rise, Bling, LI, ML e "!"); cada
  clique avança desligado → verde (tem) → riscado em vermelho (não tem) → desligado, e os ligados valem juntos. **Desde
  08/11/2026 (pedido do dono) o ciclo é por ícone** (`estados` em `lib/filtroDeCanais.js`): o Rise segue com "em proposta"
  (borda âmbar com o "P", a proposta pronta e não conferida, a regra do "P" da linha) e o ML, que virou **um ícone só**,
  segue com "em proposta" (proposta de anúncio gravada) e "com catálogo" (borda azul com o "C"; o ícone "ML com catálogo"
  saiu, e o `?mlc=` antigo é ignorado). **O "!" aplica o filtro e fecha o popup**; os outros ficam abertos para combinar.
  Shopee fora até ter integração. Rise/Bling/LI/ML (tem/não tem) filtram no banco; "proposta", "C" e "!" leem os ícones do
  acervo filtrado (`iconesDosProdutos` em `lib/iconesDaListaDeProdutos.js`, a MESMA conta que desenha a linha; ~1 s nos
  1.320 do PC; a proposta do produto é um `findMany` em `PropostaDeProduto` só quando o filtro pede). Regras em
  `lib/filtroDeCanais.js`, testadas no `teste:navegacao`.
- **Cartões das páginas de bloco trocam de lugar** (pedido do dono em 07/11/2026, Opção 1: salvo POR USUÁRIO): segurar o cartão
  0,4 s (mouse ou dedo) pega ele (cresce com borda azul), passar por cima de outro troca os dois, soltar grava; o clique depois
  de um arrastar não abre o cartão; "Ordem padrão" embaixo volta a do Rise. `GradeDeCartoes` (servidor, lê a ordem) +
  `GradeArrastavel` (cliente, eventos de ponteiro; o arrastar nativo do HTML não existe no celular e arrastaria o link), tabela
  `OrdemDosCartoes` (chave = login, "pc" no PC sem login; migration `20261107c`), ação `salvarOrdemDosCartoesAcao`
  (`src/app/acoes-cartoes.js`). Já usam: Painel (Blocos do sistema), Cadastros, Canais de Venda, Compras, Configurações,
  Estoque, Ferramentas e Indicadores. **Página nova de cartões usa `<GradeDeCartoes pagina="..." className="grid ...">`** e
  põe a página em `PAGINAS_COM_CARTOES` e no mapa de recursos da ação. Cartão novo entra no fim da ordem salva.
  **O menu lateral também troca de lugar (pedido do dono em 09/11/2026: "mesma dinâmica dos cards", por usuário):** segurar
  0,4 s um botão do menu pega ele (azul do acento com brilho, os outros esmaecem; ao soltar volta tudo às cores de sempre) e
  passar por cima de outro troca. O gesto saiu do `GradeArrastavel` para o hook `useOrdemArrastavel` (`src/components/ui/`),
  que os cartões e o `Sidebar` usam; a ordem é a página `menu` da mesma tabela `OrdemDosCartoes` (id = href do bloco, lida no
  `layout.jsx`, acesso pelo `tela.painel`). Desligado enquanto a pesquisa do menu filtra; "Ordem padrão" aparece no fim do menu
  só com a ordem mudada; bloco novo ou liberado depois entra no fim. **Conferido no PC com eventos simulados** (a tela de
  verdade, com o dedo e o mouse, não foi vista). Regras puras testadas no `teste:navegacao`.
- **Lista longa:** paginada, 100 por página, filtro por parâmetro repetido (`?fonte=A&fonte=B`), e
  nenhuma marcada quer dizer todas (Mercados).
- **Lista de produtos (Produtos e Scraper), padrão desde 23/10/2026 (pedido do dono):**
  - **Navegação de páginas no canto DIREITO**, com o botão liga/desliga **"100 por página"** logo acima
    (`NavegacaoDoTopo`, `src/components/mercados/`). O tamanho vem de `?por=100` (`porPaginaDaUrl`, `src/lib/porPagina.js`)
    e **sempre nasce em 25**: abrir ou recarregar a tela com `?por=100` volta a 25 (variável do módulo, o mesmo truque da
    Pesquisa profunda). **Desde 08/11/2026 vale para TODA tela com lista paginada, não só de produtos** (pedido do dono ao ver
    Pedidos de compra sem o botão): a linha da busca/filtros leva o `NavegacaoDoTopo` no fim, a página lê `porPaginaDaUrl(params?.por)`
    no lugar de um `POR_PAGINA` fixo, e link que troca filtro mantém `?por=100`. Já seguem: Produtos, Scraper, Vendas, Licenças,
    Estoque mínimo, **Pedidos de compra e Ordens de produção** (08/11/2026). **Ficam de fora, por decidirem 100 fixo:** as listas
    de anúncios do ML e da LI (28/10/2026). **Tela nova com lista usa o mesmo, sem perguntar.**
    **Voltar de um detalhe mantém a lista como estava** (pedido do dono em 09/11/2026, em Vendas: marcou "100 por página", abriu uma
    venda e a lista voltou a 25): a lista guarda o próprio endereço no `sessionStorage` (`LembrarLista`, `src/components/ui/ListaLembrada.jsx`,
    `src/lib/ultimaListaDaTela.js`) e a seta do detalhe (`SetaParaLista`) volta para ele, com o 100, os filtros e a página; sair pelo menu e
    voltar começa limpo em 25. Já seguem Vendas, Ordens de produção e Pedidos de compra (o Salvar e o Cancelar do editor). Produtos tem o
    seu desde 20/10/2026 (`ultimaListaDeProdutos.js`). **Detalhe novo de uma lista usa a mesma seta.**
    **E volta na mesma ALTURA da tela** (pedido do dono em 10/11/2026, em Vendas: "me leva para o topo da página. Eu quero que ele me
    leve para onde a tela estava"): a `LembrarLista` anota a rolagem da janela junto do endereço (`rise:rolagem:<caminho>`; outro filtro ou
    outra página é outra lista) e a seta (ou o `irParaALista` do editor de Compras) pede a volta (`pedirVoltaNaRolagem`) e navega com
    `scroll={false}`; a lista retoma a altura num `useLayoutEffect`, antes de pintar. Só quem volta do detalhe retoma; pelo menu começa no
    topo. O Voltar do navegador já retomava sozinho. A lista de Produtos (mecanismo próprio) **não** ganhou isto. Conferido no PC com o
    painel do navegador oculto (o evento de rolagem foi disparado à mão; em painel oculto ele não dispara sozinho).
  - **Filtro de coluna = cabeçalho que ordena** (`CabecalhoOrdenavel` e `parametrosDaOrdenacao`, `src/components/ui/`):
    nada → crescente → decrescente → nada, na URL (`?ordenar=&direcao=`), feito no banco antes de paginar, e volta à
    página 1. No Scraper: Nome, Código, Estoque, Valor e Atualizado (`listarProdutos` ganhou `ordenar`/`direcao`; vazio,
    "N/A" e sem quantidade vão para o fim; "Atualizado" ordena pelo `coletadoEm`, que é a data da coluna). "Menor valor" e
    "Maior valor" ligam a coluna Valor; o link antigo `?ordem=menor|maior` ainda vale.
  - **Listas de anúncios do ML e da LI (28/10/2026, pedido do dono):** colunas foto (`FotoComLupa`), título, código, preço,
    estoque, (tipo, no ML), situação (ponto colorido + texto numa linha; o estado lido do ML só ganha linha própria quando
    pede ação), link do anúncio, link do painel, (concorrência compacta, no ML) e por último o ícone do canal igual ao de
    Produtos ("!" e "C"; o da LI vem de `iconesDosProdutos`, a mesma conta). "Atualizado em" e "Sincronizado em" saíram.
    Ordenam título, código, preço, estoque, (tipo) e situação: no ML em memória antes de paginar (o preço e o código do kit
    moram no JSON), na LI no banco.
  - **Excluir anúncio do ML (28/10/2026, Opção 1 do dono):** lixeira na lista do ML, no popup do produto e "Excluir anúncio"
    no rodapé do editor, sempre com o popup que lê o item no ML antes (`JanelaExcluirAnuncioML`, `lib/canaisDeVenda/ml/excluir.js`).
    Ordem ML → Bling → Rise. Rascunho sem MLB: só o Rise. **Sem venda** (`sold_quantity` 0 e `temVendas` falso): `PUT status
    closed` e `PUT deleted "true"` no ML, `DELETE /anuncios/{id}?tipoIntegracao=&idLoja=` no Bling e o vínculo da loja
    (`DELETE /produtos/lojas/{id}`) só quando o produto não tem outro anúncio registrado nela, e sai do Rise. **Com venda**:
    só encerra no ML, sai do Bling igual e fica no Rise com `situacaoCanal` ENCERRADA (selo "Encerrado"). O produto do kit no
    Bling fica. Cada passo lê antes de escrever (repetir continua de onde parou); as duas travas antes da 1ª escrita; acesso do
    Publicar para o que tem MLB. `clienteBling()` ganhou `delete`. **O DELETE do Bling num anúncio de produção nunca foi
    medido** (só o de 10/10/2026, num inativo); o primeiro uso real é o teste.
    **Desde 09/11/2026 (Opção 1 do dono, "excluir de vez") COM venda também exclui:** encerra e apaga no ML (as vendas ficam
    nos pedidos), sai do Bling e sai do Rise; o "com venda" acima é a regra de 28/10. Se o ML recusar apagar o com venda (nunca
    medido), fica encerrado lá e Encerrado no Rise, com o aviso. E o Bling é limpo em **todas as lojas do ML ativas**
    (`LOJAS_DO_ML_NO_BLING`: Rise_ML, ML_4h e MercadoShops): o MLB6529880486 (260104, reaproveitado sem o Mover) foi excluído
    pelo Rise e o registro e o vínculo ficaram na ML_4h. Nas lojas antigas sai só o vínculo que aponta para aquele MLB.
  - **Fotos do kit do ML acompanham o produto base e as peças (28/10/2026, pedido do dono):** `fotosDoKitDoRise` (`rascunho.js`)
    mantém as marcadas, tira a foto que saiu do produto e põe no fim a foto criada depois do último Salvar do kit
    (`dados.fotosVistasEm`, gravado pelo servidor nos três Salvar; kit salvo antes do campo usa a criação do anúncio, então
    foto posta no produto depois de montar o kit entra na primeira abertura). Desmarcada e salva continua fora. Vale ao abrir
    o editor, no Publicar, no Sincronizar e no "!" de fotos do kit publicado (`conteudoAtualDoAnuncio`). O anúncio simples já
    seguia o produto desde 24/10/2026. O contexto dos produtos ganhou `imagens[].criadoEm`.
  - **Imagem "Compre em kit e economize" como 3ª foto (27/11/2026, pedido do dono, NO AR em 28.11.2026.157, commit `1ce37135`):** o anúncio
    do ML ainda NÃO publicado que tem o bloco "Compre em kit e economize" na descrição (o de 1 un. e os kits menores;
    `kitsParaOBloco` com algum kit) ganha a imagem como 3ª foto (com menos de 2 fotos, no fim; sem foto nenhuma, não entra, para
    não virar capa). A imagem mora UMA vez em `public/anuncios-ml/compre-em-kit.jpg` e no rascunho é o id fixo
    `banner-compre-em-kit` (`src/lib/canaisDeVenda/ml/bannerDoKit.js`, regras puras). Escolha do dono em `dados.bannerKit`:
    `null` automática, `false` tirou (o X da foto; não volta sozinha), `true` incluiu ("Incluir imagem Compre em kit" na aba
    Imagens). Entra no `novoRascunhoML` e no `carregarAnuncioML` (que o Publicar usa); `fotosDoRise`, `fotosDoKitDoRise` e a
    troca de composição mantêm a posição dela; Publicar e Enviar mudanças leem os bytes pelo `bytesDaFoto` (`publicar.js`); o
    "!" de fotos a conta pelo nome `compre-em-kit.jpg`. **Publicado não muda** (decisão do dono: a troca em todos fica para
    depois). Trocar a imagem = trocar o arquivo e subir; anúncio que já a enviou não acende o "!" sozinho (o nome não muda).
- **Texto cortado mostra o resto AO PASSAR O MOUSE, rápido**, em todo o Rise (23/10/2026 o dono pediu ao clique; em
  24/10/2026 mudou: "ao clicar não quero que abra esse popup, quero que abra rapidamente o texto como é feito ao deixar o
  mouse em cima por um tempo"): `TextoCortadoAoClicar` (`src/components/ui/`, montado no `layout.jsx`; o nome ficou)
  ouve o `mouseover` do documento e, num texto com reticências (`truncate`/`line-clamp`), abre em 150 ms (`ATRASO_MS`) uma
  bolha com o `title` ou o texto inteiro. Enquanto ela está aberta o `title` vai para `data-titulo-cortado` (a dica lenta
  do navegador não aparece por cima). O clique não abre nada; não age em campo de digitação; fecha ao sair do texto, Esc
  ou rolagem.
  **Nenhuma tela precisa mudar**: basta o texto ter `truncate`, inclusive numa **célula de tabela** (`<td className="truncate">`;
  a primeira versão ignorava `td`, e o dono pediu de novo ao ver a descrição e a Obs dos fornecedores sem abrir).
- **Ícone de informação = `BolhaDeAjuda`, sempre** (padrão do projeto pedido pelo dono em 25/10/2026, ao ver o `Info`
  cinza do lucide com `title` nativo ao lado do nome das fontes): o "i" azul desenhado de `src/components/ui/`, que
  abre o texto **na hora** ao passar o mouse ou clicar (foco), nunca a dica lenta do `title`. Ao lado de texto ou
  rótulo, `variante="inline"`; o `texto` aceita JSX (uma informação por linha com `<span className="block">`). Sem
  nenhum dado para mostrar, o "i" some (regra 4). Botão que só usa o desenho de um "i" para outra ação (o "Instruções
  desta fonte" de `ArquivosDaFonte`, que abre a anotação) não é dica e fica como está.
  Primeiro uso: Fontes (`LinhaFonte`), com "Plataforma: Tray" e "Caxias do Sul (RS)" (`FonteColeta.cidade`/`uf`,
  preenchidos na migration `20261025c_fonte_cidade_uf` pelo CNPJ de cada loja e editáveis no lápis da linha).
- **Pop-up aberto: a tela de trás não rola** (pedido do dono em 23/10/2026, padrão do projeto). Duas peças globais:
  `TravaDaRolagem` (`src/components/ui/`, no `layout.jsx`) põe `overflow: hidden` no `<html>` enquanto houver janela
  `role="dialog"`/`"alertdialog"`/`aria-modal` dentro de um fundo `fixed inset-0` (agenda com `setTimeout`: o
  `requestAnimationFrame` para em aba de fundo); e o `globals.css` dá `overscroll-behavior: contain` a toda área
  `overflow-*-auto`, para a rolagem não vazar ao chegar no fim, com `scrollbar-gutter: stable` no `<html>`. **Janela nova
  precisa do `role`**; nenhuma outra mudança. Na mesma leva, "Fotos da proposta" mantém a rolagem ao escolher uma foto
  (grade com `overflow-anchor: none` e a posição devolvida depois da troca).
- **Texto da tela COM acento** (decidido pelo dono em 07/10/2026; até ali era sem acento): `Pessoa Física`,
  `Última varredura`, `Não foi possível salvar.`. Vale para tudo o que a pessoa lê: rótulos, botões, bolhas,
  mensagens de erro e avisos que as ações devolvem. **Continuam sem acento:** identificadores, ids de aba e chaves,
  comentários, slug/URL e nome de arquivo, e valores que o código compara ou grava como dado. A troca foi feita com
  as ferramentas de `.acentos/` (fora do git): o extrator só pega texto de JSX e strings de tela, nunca chave,
  classe CSS ou comparação.
  - **Ficaram sem acento de propósito:** as "origens" e os textos de leitura de site de `src/lib/coleta/` (são dados
    gravados em `ProdutoColetado` e entram na assinatura: acentuar regravaria todos os produtos na próxima varredura),
    as notas de `plataformas.js` e os prompts da IA. Os passos e as mensagens do "Testar fonte" ganharam acento.
  - **Teste que confere mensagem por regex** compara sem acento (`casa`/`casaTexto` no `teste-bling-sync`,
    `semAcento` no `teste-imagens`); código que reconhece mensagem por regex aceita as duas grafias
    (`/n[aã]o configurada/` em `integracoes/lojaintegrada.js`).

**Padrão visual** (decidido pelo dono em 12/10/2026, depois de muitas correções pedidas tela a tela: "o Claude
deixa a tela poluída e difícil de entender"). O Rise é uma ferramenta de uso diário: toda tela é **densa, silenciosa
e escaneável**. Antes de desenhar uma tela ou janela nova, a sessão escreve UMA linha para si: "nesta tela o operador
precisa ver primeiro X e a ação principal é Y", e desenha a partir dela. Cada regra abaixo veio de uma correção real.

1. **Hierarquia:** uma ação principal por tela, em destaque; as demais em ícone, menu ou pop-up. Nunca três botões
   do mesmo peso lado a lado.
2. **Nada de texto explicativo fixo.** Instrução, ajuda e aviso de rotina vão para a bolha "i" (`BolhaDeAjuda`) ou
   para o `title`; o parágrafo embaixo do campo não existe (Cadastros, 18/09). Aviso colorido só para erro real ou
   para dinheiro/estoque; estado normal é cor e ícone, não frase (o aviso azul "campos preenchidos" foi retirado em
   16/09: a cor verde já diz).
3. **Rótulo diz o que faz:** botão com verbo + objeto ("Clonar a partir de um código"), no vocabulário do operador
   ("Fontes", "Atualizar dados", "Características"); a explicação fica só na bolha. Nome de aba igual ao do cadastro
   de Produto ("Peso e dimensões", "Tributação").
4. **Mostrar só o que tem dado:** ícone, coluna ou caixa sem valor some (ícones de marca/peso/NCM do cadastro; a
   caixa de reserva do fornecedor); coluna que repete o que a aba já diz sai (coluna "Fornecedor/Concorrente" em
   Fontes).
5. **Agrupar em abas, não empilhar:** formulário ou janela com mais de um assunto usa abas lado a lado (Cliente,
   JanelaDescricao). Cartões empilhados e "resumo dos dois tipos lado a lado" foram recusados: a lista inteira de um
   tipo por vez.
6. **Página de bloco = cartões** (Ferramentas, Cadastros, Canais de Venda); dentro da tela, tabela paginada (100 por
   página) com filtros compactos no topo.
7. **Edição longa abre janela por cima** (prompt da descrição, texto grande), para a área principal manter o espaço.
8. **Resposta ao clique é estado, não texto:** recusa vira botão desabilitado com o motivo no `title` e em uma linha;
   botão nunca some sem dizer por quê (pop-up do Bling). Marcação precisa ser visível (verde `emerald`, não
   `sky-50`, que sumia na tela).
9. **Textos curtos**, com acento (regra acima). Rótulo de botão de aviso em uma palavra ("Sair / Salvar / Cancelar");
   o destrutivo fica por último e sempre com pop-up listando os itens.
10. **Revisão antes de entregar:** a sessão passa a tela por `ecc:make-interfaces-feel-better` (espaço, alinhamento,
    estados de botão) e confere no navegador em largura de notebook. Tela nova segue o desenho anotado do dono, sem
    acrescentar o que ele não pediu. Para o desenho inicial, chamar a skill `frontend-design` (plugin oficial da
    Anthropic, ativado pelo dono em 12/10/2026), com estas 10 regras como restrição.

## Estado

| Bloco | Situação |
| --- | --- |
| Produtos | Cadastro completo — é a base de que todo anúncio deriva. Cadastro novo com importação do Bling, busca por código, referências de mercado e título/descrição por IA (Anthropic). Sincronização com o Bling: ícone na lista, pop-up de diferenças, envio de campos e de ajustes de estoque e botão "Sincronizar estoque com Bling"; a **escrita no Bling está travada**. Produto com composição (kit): aba Composição, estoque calculado pelas peças, abas de fornecedores/medidas/NCM das peças e envio da composição ao Bling |
| Integrações | Bling e ML conectados e testados; Loja Integrada pelo Personal Token (API direta para o conteúdo; estoque, preço e pedidos seguem pelo Bling) |
| Painel | Indicadores lendo do banco |
| Anúncios | Interface e validação por canal, **sem publicar** |
| Canais de Venda | Mercado Livre: rascunho de anúncio simples e de composição/kit (salvar, pop-up pelo ícone na lista de Produtos e página própria, frases fixas), inteligência do ML (categoria, título, ficha, custos) e **Publicar pronto sob trava** (`ML_PUBLICACAO=false`; nenhum envio real ainda). Loja Integrada: editor por abas (Geral, SEO, Descrição, Fiscal, Envio, Prévia) com categorias ao vivo, ícone com selo e pop-up de diferenças na lista de Produtos, Cadastrar e Sincronizar **sob trava** (`LI_ESCRITA=false`). Shopee é só cartão "em breve" |
| Cadastros | Clientes (física/jurídica, endereço Geral/Entrega com lupa de CEP, contatos), fornecedores, concorrentes, transportadoras e marcas, numa página de **cartões** (sem cascata no menu); a seção Produtos abre o mesmo formulário de Produtos. Grava só no banco local |
| Mercados | Teste de fonte, importação de arquivo (HTML/PDF/XLSX) e coleta gravando **no Postgres**, com série de preço |
| Ferramentas | Conversor de imagem para SVG (PNG/JPG/WebP em vetor colorido, motor VTracer) e cotação do dólar (PTAX do Banco Central, com gráfico), que não gravam nada. **Licenças Softwares (NO AR na VPS desde 06.11.2026.72, importação feita lá):** chaves do LightBurn e arquivos do Mach3 com os clientes de cada licença, vagas livres e último uso lidos do portal pela extensão "Rise LightBurn"; ver "Ferramentas: Licenças Softwares" |
| Rise AI | **Mudança de rumo em 20/10/2026:** o chat interno saiu da tela e a equipe consulta o Rise pelo **Claude ou pelo ChatGPT**, pelo servidor MCP (`/mcp`, OAuth próprio, só leitura, nunca chama IA paga), pronto e **sem deploy**. Ficam a aba Conexões (o endereço e as conexões de cada pessoa), a Revisão do dia (com as dúvidas que o Claude e o ChatGPT anotam), o Consumo e as Configurações (Modelos, orçamento dos clientes e o prompt do cliente); a lib `src/lib/riseAi/` fica inteira como o motor do WhatsApp. A Entrega 1 está na VPS desde 13/10/2026; o chat da A1 nunca subiu e saiu. **Entrega C1 (avisos no Telegram) pronta em 23/10/2026, SEM deploy:** aba Canais com o bot, vínculo por código na tela do usuário e cinco avisos pelo worker. Ver "Servidor MCP (20/10/2026)", "Rise AI (Entrega 1)" e "Rise AI (Entrega C1, avisos no Telegram)". **Chat da loja (o Hobi), fase 1 pronta em 19/11/2026, SEM deploy e sem nada visível na loja:** o serviço `ia` isolado (usuário de banco `rise_ia` só com visões públicas, sem as chaves do Rise), o cérebro do cliente e a porta `hobi.4hobby.com.br` desligada; ver "Chat da loja (o Hobi), fase 1". **Fase 2 pronta em 20/11/2026, código na VPS desde o deploy 20.11.2026.132 (serviço `ia` ainda desligado):** a janela do chat com o mascote (conferida numa loja de mentira no PC), a tela Canais › Chat da loja (ligar, textos, limites, chaves cifradas, etiqueta), as conversas da loja na Revisão do dia, o Consumo sem o gasto em dobro e a linha "Assistente da loja" na Saúde; ver "Chat da loja (o Hobi), fase 2". **Fase 3 pronta em 22/11/2026, SEM deploy:** acompanhar pedido (função do banco com prova) e anexar arquivo (foto, PDF, planilha, CSV, TXT); ver "Chat da loja (o Hobi), fase 3" |
| Configurações (Acessos) | Lançamento 1 pronto em 12/10/2026 e **no ar na VPS desde 13/10/2026**: usuários, funções com a matriz de permissões, exceções, quebra-vidro `RISE_AI_ADMINS` e segredo de borda; o Rise AI e Configurações conferem o acesso no servidor. Integrações virou cartão de Configurações. **Lançamento 2 pronto em 22/10/2026, SEM deploy:** o Rise inteiro confere o acesso (menu e Painel filtrados, telas em `ver` com o selo "Somente leitura", dados sensíveis cortados no servidor), "Ver como" e a aba Histórico. Ver "Acessos (lançamento 1)" e "Acessos (lançamento 2)" |
| Relatórios | **Relatório semanal da coleta** em PDF (tela `/relatorios`, 20/10/2026, sem deploy): lista das rodadas, "Gerar agora" e baixar o PDF. Ver "Relatório semanal da coleta" |
| Compras | Pedidos de compra e reposição do estoque mínimo (26/10/2026, sem deploy): lista dos conferidos abaixo do mínimo com popup de fornecedores e rascunho automático por fornecedor, editor do pedido no molde do Bling, estoque a caminho calculado, lançar estoque no Bling por item com Desfazer, proposta anexada e PDF para o fornecedor. Ver "Compras (26/10/2026)". **AliExpress (28/10/2026):** extensão do Chrome "Enviar ao Rise" importa os pedidos do site com rastreio por item e depósito Virtual do Bling; ver "AliExpress no Compras (28/10/2026)". **Mercado Livre (11/11/2026):** as compras da conta da loja entram sozinhas pela API, mais a busca pelo rastreio e a nota fiscal do pedido; ver "Compras do Mercado Livre, busca pelo rastreio e nota fiscal (11/11/2026)". **Rastreio da J&T (23/11/2026, NO AR em 23.11.2026.145):** o pedido de compra com rastreio da J&T é lido pelo PacoteVício a cada 6 h, com o botão "Atualizar rastreio" no bloco Frete; ver "Rastreio da J&T nos pedidos de compra (23/11/2026)". **Estudos de viabilidade (12/11/2026, NO AR em 12.11.2026.112):** produtos marcados no Scraper estudados no Mercado Livre pelo Claude Desktop (MCP), com veredito e quantidade; ver "Estudo de viabilidade de produto" |
| Estoque | Ordens de produção dos produtos com peças próprias (26/10/2026, sem deploy): baixa das peças, conclusão com perda, cancelamento que devolve. Saldo e movimentações ainda não. Ver "Peças próprias e ordem de produção (26/10/2026)". **Mapa do estoque (12/11/2026, fase 1, SEM deploy):** os três estoques em 3D e de frente, colunas, modelos de caixinha e a caixinha do produto; ver "Mapa do estoque (12/11/2026)". **Etiquetas de estoque (02/12/2026, NO AR desde 03.12.2026.170, lote 1 gravado):** lote por chegada, saquinhos numerados com código de barras e QR, impressão direta pelo programa do PC (impressora de ribbon, modelo a escolher; TSPL ou ZPL) e PDF de reserva; ver "Etiquetas de estoque (02/12/2026)". **Insumos (03/12/2026, NO AR desde 04.12.2026.172, os 7 criados na VPS):** saquinhos zip, etiquetas, ribbon e caixas como Produto com a chave "Insumo", baixa automática, reposição em Compras e aviso no Telegram; ver "Insumos (03/12/2026)" |
| Pedidos | **Pedidos de venda, fase 1 (04/11/2026, NO AR na VPS desde 04.11.2026.60):** o worker lê a cada 5 min os pedidos do ML, da LI e do Bling (desde 01/11/2026), cria o cliente pelo CPF/CNPJ, casa os itens com os produtos, calcula status, peças em falta e lucro estimado × real; lista `/pedidos`, tela do pedido com abas, taxas da LI e nível do cliente. Ver "Pedidos de venda (04/11/2026)" |
| Propostas | **Propostas para cliente, fase 1 (12/11/2026, SEM deploy):** proposta comercial que vive só no Rise (nº 2026, 2027…), cliente do Rise ou do Bling (ou provisório, sem cadastro), itens com a descrição e o código do cliente, prazo por item, pagamento, frete, OC/obs. da NF, validade de 15 dias que vence sozinha, "!" de contato, PDF, link público com WhatsApp, cotação anexada e pedido de venda no Bling na aprovada. Ver "Propostas para cliente (12/11/2026)" |
| Frete | **Módulo de frete, fase 1 (cotação) NO AR na VPS desde 19.11.2026.130, Melhor Envio de produção conectado em 19/11/2026.** **Fase 2 (etiqueta, rastreio e aviso) NO AR desde o deploy 20.11.2026.131** (`FRETE_COMPRA` e `EMAIL_ENVIO` ainda fechadas na VPS): comprar, imprimir e cancelar a etiqueta no pedido do Bling e no envio avulso, lista de Envios (bloco novo), rotina de rastreio no worker, custo da etiqueta no lucro e aviso ao cliente por e-mail (trava `EMAIL_ENVIO`) e WhatsApp. **MCP do frete (9 ferramentas, compra em dois passos) pronto em 20/11/2026, SEM deploy.** Reverso, a 3. Ver "Módulo de frete (18/11/2026)" |
| Pós-venda (antigo Atendimento ML) | **Pós-venda (04/12/2026, SEM deploy):** cartão em Canais de Venda com abas Mercado Livre / Loja 4hobby / Shopee, linha do tempo das reclamações, reclamações do cliente somadas com Bloquear e a reclamação da Loja 4hobby; ver "Pós-venda (04/12/2026)". **Fase 1 (perguntas dos anúncios) NO AR na VPS desde 24.11.2026.147**, com `ML_RESPONDER_PERGUNTAS=true` lá (ok do dono em 24/11/2026): tela `/atendimento`, sugestão da IA só no botão, envio único, a pergunta no Telegram com botões (o bot passou a escutar) e 5 ferramentas no MCP com envio em dois passos. **Fase 2 (mensagens de pós-venda) NO AR na VPS desde 25.11.2026.149** (commit `377f563`, "Pode subir" do dono em 25/11/2026; migration `20261124e_atendimento_pos_venda` com backup de 343 MB antes; as 6 respostas de fora ok e a rotina `atendimentoML` ok depois do deploy; `ML_RESPONDER_MENSAGENS=true` no `.env` da VPS desde 25/11/2026 ("pode ligar o envio de mensagens" do dono; cópia `.env.bak-20261125-184055`, só `app` e `worker` recriados), e o dono marcou **Messages** (Created e Read) no aplicativo do ML no mesmo dia; nenhuma mensagem real vista ainda): aba Mensagens, conversa com o pedido, limite de 350 lido do ML, trava `ML_RESPONDER_MENSAGENS`, aviso `mensagemML` no Telegram e as mesmas 5 ferramentas no MCP. **Fase 3 (mensagens das reclamações) PRONTA em 25/11/2026, SEM deploy** (uma migration, `20261125_atendimento_reclamacoes`; trava `ML_RESPONDER_RECLAMACOES`, nasce desligada): aba Reclamações, conversa com o comprador e o mediador do ML, IA que nunca oferece resolução, o aviso `reclamacaoML` com botões e as mesmas 5 ferramentas no MCP. Ver "Atendimento do Mercado Livre (24/11/2026)" |
| Promoções | **Central de promoções (04/12/2026, PRONTA, SEM deploy; duas migrations, `20261205` e `20261205b`, com backup antes):** cartão em Canais de Venda (`/canais-de-venda/promocoes`) com a lista dos produtos parados há mais de 90 dias e o dinheiro parado, promoção da Loja e balcão (Loja Integrada + preço do Bling) e do Mercado Livre por anúncio, campanhas do ML em lote, espelho do que se faz no painel do ML, preço riscado em Produtos e o relatório de domingo no Telegram. A promoção nunca muda o `precoVenda`. Falta o dono: rodar a carga da última venda na VPS (`--simular` e depois `--confirmo`) e o "sobe". Ver "Central de promoções (04/12/2026)" |
| Financeiro | Esqueleto |

**O que está no ar (24/10/2026):** o deploy 24.10.2026.29 (commit `5ede491`) subiu TUDO o que estava na main até esse commit
(conferido com `git merge-base --is-ancestor`: concorrentes do ML e o ranking pelos catálogos de referência, o anúncio publicado
que acompanha o produto, a proposta de produto e a de anúncio LI e ML, o gerador de EAN interno, a rodada semanal corrigida, os
avisos no Telegram, OBR e Imobras, a revisão de segurança, o custo adicional do fornecedor e o markup). **Toda menção a "SEM
deploy" nas seções abaixo que seja anterior a essa data está obsoleta.** O que continua pendente é ação do dono, não deploy
(2º fator, criar o bot do Telegram, cadastrar OBR e Imobras na VPS, a chave da OpenAI na VPS, o 1º envio real do "Enviar
mudanças ao ML", a revisão das propostas do 100105 e do 100107). **Deploy 25.10.2026.32 (commit `b668795`, 25/10/2026):** subiu
tudo até ali (Nome que a descrição acompanha, a lista do "$" por estoque, a regra de preço Usinainfo/top 5/piso de 30% e a do ML
30/40%, os roteiros v12 e ML v5, os parágrafos no estilo da Smartkits e o teto de 14.000 do prompt) e o trabalho das outras
sessões até esse commit, conferido com `git merge-base --is-ancestor`: o cadastro automático da LI, o monitor da LI e o estoque dos
canais, a Saúde do Rise, categorias e SEO no produto, preço e ficha editáveis no ML publicado, o estado e o catálogo do ML de hora
em hora, e a migration `20261025c_fonte_cidade_uf`. As seções abaixo que dizem "SEM deploy" para esses itens estão obsoletas.

**Deploy 20.11.2026.131 (commit `176532b`, 20/11/2026, 04:17-04:24):** subiu tudo até ali, com o ok das sessões do frete e do
chat da loja. **Telegram:** o relógio próprio dos avisos, a nova venda com foto, a venda da Loja Integrada só com pagamento
aprovado e o resumo das 20h (vendas por canal, valor e lucro, das 20h da véspera às 20h, sem a linha das varreduras, LI pelo
pagamento). **Frete fase 2** (migration `20261119_frete_fase_2`): bloco Envios e rotina `envios` no ar, mas `FRETE_COMPRA` e
`EMAIL_ENVIO` **não estão no `.env` da VPS**, então comprar etiqueta e o e-mail seguem travados. **Chat da loja, fase 1**
(migrations `20261120_ia_enums` e `20261120b_ia_papel_e_visoes`): o banco e o Caddy foram recriados uma vez com as redes novas,
o `caddy validate` aceitou o `import ligado-*.caddy` sem arquivo, o papel `rise_ia` existe **sem login** e o serviço `ia`
**não subiu** (sem `IA_DATABASE_URL`; falta o `preparar-ia.sh`, com o ok do dono). Conferido depois: os 5 contêineres de pé,
as 6 respostas de fora do script, as rotinas `telegram`, `pedidos` e `envios` rodando e nenhum aviso com erro ou pendente.
**Não visto ainda:** uma venda real com foto no celular, o resumo das 20h real e uma venda da LI paga depois de criada. As
seções abaixo que dizem "SEM deploy" para esses itens estão obsoletas.

**Deploy 20.11.2026.132 (commit `11d5da9`, 20/11/2026, 20:27):** "Sobe" do dono, levando tudo da main desde o 131: o
Desconto adicional e o "Compre em kit e economize" na descrição do ML, as reclamações do ML (migration
`20261120c_reclamacoes_ml`, com o backup de 302,5 MB antes), o Ajustar estoque da lista de Produtos, o MCP do frete (compra
segue travada sem `FRETE_COMPRA`) e o chat da loja fase 2 (o serviço `ia` continua desligado). Conferido: as 6 respostas de
fora do script e os contêineres de pé. As seções abaixo que dizem "SEM deploy" para esses itens estão obsoletas.

**Deploy 22.11.2026.134 (commit `42e9595`, 22/11/2026):** "Aprovo, pode implementar e subir" do dono; desde o 133 só os
ajustes da descrição do ML (NF, 70 hífens, linha que fecha o bloco dos kits e a frase do campo de perguntas), sem migration.
Conferido: as 6 respostas de fora do script e os contêineres de pé.

**Deploy 22.11.2026.135 (commit `97129ce`, 22/11/2026):** "Aprovo, pode implementar e subir" do dono. Editor do ML: a aba
Descrição do KIT abre no texto que vai ao ML (igual ao anúncio simples), com "Editar texto" para a caixa; e o topo da janela
do kit mostra "código do kit · título" com o selo "Kit de N unidades" (kit misto: "Kit com N peças", soma das quantidades,
`seloDoKit` em `EditorAnuncioML.jsx`) e "Produto base: ..." embaixo. Levou também 3 commits de outras sessões (prazo de envio
em dia útil em Vendas, ritmo até a meta com uma casa em Produtos, ordem das caixinhas no Mapa do estoque), sem migration.
Conferido no PC (kit de 2 de teste, criado e excluído) e, na VPS, as 6 respostas de fora e os contêineres de pé.

**Deploy 22.11.2026.136 (commit `97d4deb`, 22/11/2026):** "Sobe e exclui" do dono. Levou o kit de composição pelo cadastro
(seção própria, abaixo de "Produto com composição"), a correção do "!" do kit com texto editado (`9454248`) e um commit de outra
sessão (`f2f038d`, Telegram: produto zerado no resumo das 20h), sem migration. Conferido: as 6 respostas de fora e os
contêineres de pé. Depois, o rascunho 258262 (kit misto montado no editor) foi excluído na VPS pelas mesmas funções do botão
(`conferirExclusaoML` deu "rascunho", sem MLB; `excluirAnuncioML` tirou só o rascunho do Rise).

**Deploy 22.11.2026.137 (commit `6dae217`, 22/11/2026):** "Sobe e completa" do dono. Levou a segunda leva do kit (colunas
"Preço venda" e "Link Rise", `?aba=`, fotos das peças marcadas, categoria sugerida) e o MCP `criarKit`, mais três commits do
chat da loja de outra sessão, com a migration `20261122_ia_whatsapp_da_empresa` (backup de 317,6 MB antes). Conferido: as 6
respostas de fora. O aviso "Ecmascript file had an error" do build (`process.cwd()` no `instrumentation.js`) já aparecia nos
deploys 134 a 136. Depois, o kit 258262 foi completado na VPS (fotos, categoria e SEO).

**Deploy 22.11.2026.138 (commit `37dba50`, 22/11/2026):** "Sobe e grava" do dono. Levou o custo do produto kit pelas peças no
ML (`custoDoKitPelasPecas` em `canaisDeVenda/custo.js`, usado pelo `contextoDosProdutos` no tipo COMPOSICAO: sem ele a proposta
e o editor do anúncio de todo produto kit ficavam sem preço), o EAN interno do kit na `criarKit` e o popup do ML que **não abre
mais sozinho** o anúncio único ("aguarde eu clicar"; o comportamento de 24/10/2026 saiu), mais dois commits do chat da loja,
sem migration. O kit 258262 ganhou o EAN interno `2000002582625` (cadastro, GTIN do rascunho e Bling, pelo `sincronizarComBling`)
e a proposta do ML: Clássico sem frete R$ 43,10, lucro R$ 15,06 no ML contra R$ 15,01 na loja, sem catálogo.

**Deploy 22.11.2026.139 (commit `78046a1`, 22/11/2026):** "Sim, subir" do dono. Levou o dinheiro sem espaço depois do símbolo
em todo o Rise e o Diário nas caixinhas de Vendas (`15934d9`), a localização ao lado do código nos itens do pedido de compra
(`cb40bbd`), a varredura que **não apaga o NCM guardado** quando a loja não publica (`5f980a5`; o NCM do Rise nunca é mexido
pela varredura, decisão do dono) e o **fator editável no item do pedido de compra** enquanto nada foi lançado, fora do AliExpress
(`78046a1`), mais um commit de outra sessão (`60d3ae9`, ajustes de estoque ao Bling num lançamento só), sem migration. Antes,
direto no banco da VPS: o NCM da NF 1547 (Alltele/Nightech) nos 19 itens da Nightech no Scraper e em 11 produtos do Rise, e o
fator 5 no item do cabo flat 930303 do PC-0024 (lança 25 m). Conferido: as 6 respostas de fora e os contêineres de pé.

**Deploy 22.11.2026.140 (commit `41386b2`, 22/11/2026):** "Sim, subir" do dono. Levou o rótulo "Fator" no item do pedido de
compra (o já lançado mostra o fator em cinza, `d2cd2d9`), o **"!" do ícone Rise quando o NCM de um produto conferido muda fora
do cadastro** (`Produto.ncmAviso = { anterior, novo, origem, em }`, migration `20261122b_ncm_aviso` com backup de 320 MB antes;
o Salvar do produto zera, `70b8c57`) e o **"!" fiscal do ML** (`41386b2`): o worker, na releitura de hora em hora, lê
`/items/fiscal_information/{sku}` de cada anúncio do Rise e grava `publicacao.fiscal = { igual, diferencas, em }` só quando muda
(relê quando o plano fiscal do Rise muda ou uma vez por dia; `diferencasFiscais` em `dadosFiscais.js`); o "Enviar dados fiscais"
e o Sincronizar apagam (`marcarFiscalEnviado`). NF 12114 da Fortek: NCM da NF em 25 produtos (o resistor 920327 ficou com
8533.10.00, a NF trazia o de transistor), nenhum conferido. Depois do deploy, os dados fiscais do 100209 (NCM 8531.20.00) foram
enviados ao ML pelo `scripts/ml-dados-fiscais.js --item=MLB7933718444 --confirmo` e relidos iguais.

**Deploy 22.11.2026.141 (commit `892abd9`, 22/11/2026):** "Sim, subir" do dono. Editor do ML: ao abrir um anúncio publicado,
relê ELE no ML (`relerAnuncioNoMLAcao`, a mesma `relerEstadosML` do worker; as Divergências mostravam a leitura de 15 min antes,
com o que o dono já tinha corrigido); o fiscal diferente vira item da aba Divergências (ação = Sincronizar) e a linha "Dados
fiscais" da aba Status mostra o que o ML guarda (NCM, CEST, origem, CSOSN, EAN) e o que difere, **sem o botão "Reenviar dados
fiscais"** (o Sincronizar já manda); o título fiscal do kit é comparado **sem diferença de maiúsculas** (`mesmoTitulo`: 44 kits
acendiam o "!" só por "5x Módulo" × "5X MÓDULO"); e o anúncio que **sai do catálogo por falta de estoque** não acende o "!" (o
catálogo gravado fica; com o estoque de volta, ou voltou ao mesmo ou saiu de verdade; o "saiu" antigo desses some). Levou também
dois commits do chat da loja de outra sessão, com a migration `20261123_ia_situacao_do_pedido` (backup de 320 MB antes).
Conferido: as 6 respostas de fora.

**Deploy 23.11.2026.143 (commit `34afc05`, 23/11/2026):** "Sim, subir e testar" do dono. Levou as caixinhas de Vendas que
**nascem escondidas** com o botão "Mostrar resumo" e o "(R$570,29/4,3 vendas por dia)" no lugar do "Diário" (`cdbf477`), e o
**saldo do Melhor Envio** (`34afc05`, migration `20261123c_saldo_do_frete`, backup de 327 MB antes): o worker lê o saldo de hora
em hora e depois de cada etiqueta (`lerEGravarSaldo` em `lib/frete/saldo.js`, grava `ConfigDeFrete.saldoAtual/saldoLidoEm`) e,
abaixo do limite (`limiteDeSaldo`, R$50, em Configurações › Envios), marca `saldoBaixoDesde`; o aviso `saldoFrete` do Telegram
sai UMA vez por queda (chave com essa data) com o botão "Adicionar saldo" (`ROTULO_DO_BOTAO`, `rotulo` no `enviarMensagem`). A
página `/envios/saldo` (o saldo no topo de Envios leva a ela) gera a recarga pela API (`POST /api/v2/me/balance`, `gateway:
"yapay-transparente"`, `slug` pix/boleto, `value` "10.00", `redirect_url`; `meCobrar` sem a trava FRETE_COMPRA, porque só gera
a cobrança) com a **senha da recarga** (inicial "123"; a gravada em Configurações › Envios fica em scrypt) e só para quem compra
etiqueta; cada pedido fica em `RecargaDoFrete` com a resposta inteira. **Medido na 1ª recarga real (Pix de R$10, sem pagar):** o
link do Pix vem em `payment.link` (a imagem SVG do QR Code) e o copia e cola em `digitable`; o token atual tem permissão. O 1º
aviso real saiu na hora (saldo R$26,60). Levou também oito commits do chat da loja de outra sessão. Conferido: as 6 respostas.
O `45bd440c` (botão "Ver QR Code" / "Abrir boleto") ficou SEM deploy.

**Deploy 23.11.2026.145 (commit `2e369ed`, 23/11/2026):** "Sim, subir" do dono. Levou o rastreio da J&T nos pedidos de
compra pelo PacoteVício (migration `20261123d_rastreio_jt`, backup de 329 MB antes). A chave `PACOTEVICIO_API_KEY` entrou no
`.env` da VPS no mesmo dia (arquivo do dono, cópia `.env.bak-*` ao lado, só `app` e `worker` recriados). Conferido: as 6 respostas de
fora e os contêineres de pé.

**Deploy 26.11.2026.151 (commit `1c0bfb2`, 26/11/2026, 03:34):** "Sobe" do dono. Levou o produto que é Serviço (chave no
cadastro, fora do Aguardando peças, lucro sem NF, "Lucro produtos" e a linha "Serviços" na Geral das Métricas; migration
`20261125b_produto_servico`, que marca o 999906) e a fase 3 do atendimento do ML de outra sessão (migration
`20261125_atendimento_reclamacoes`; trava `ML_RESPONDER_RECLAMACOES` fora do `.env` da VPS, então o envio segue desligado), com
o backup de 353,6 MB antes. Conferido: as 6 respostas de fora, o chat da loja respondendo e os 6 contêineres de pé.

**Deploys 26.11.2026.153 e 154 (commits `74f74e8a` e `03c70fba`, 26/11/2026):** "Pode subir" do dono. O item do pedido do Bling era lido com o desconto tirado DUAS vezes: o `valor` do GET já vem com o desconto (pedido 18363: POST com 100 e 30%, GET `valor: 70, desconto: 30`) e o Rise gravava R$49. Agora `normalizarPedidoBling` usa o `valor` como o pago e calcula dele o preço cheio e o desconto em R$; e o "Lucro na loja" (`parcelasDaEstimativa`, LI e Bling) calcula pelo preço PAGO por kit (total ÷ kits), não pelo `precoUnitario`, que passou a ser o cheio. Relidos na VPS: 18363 (item 100 − 30 = 70, estimativa refeita à mão de 49 para 70, porque fica congelada) e 18311 (item 48 × 28 − 84 = 1.260; a estimativa já batia com o real, 692,16). Só esses dois pedidos do Bling tinham desconto no item.

**Pedido clonado no Bling (26/11/2026, Opção 1 do dono, NO AR em 26.11.2026.155, commit `2b36325`):** a Andrea clonou o 18318 (cópia do pedido 1418 da LI) e o clone 18367 herdou a loja da LI e o número da loja 1418. O Rise o tomou por espelho, trocou o número do Bling do pedido 1418 para 18367 e não criou pedido nem o aviso do Telegram. Agora `espelharNoBling` devolve `"clone"` quando o pedido do ML/LI já tem OUTRO pedido do Bling ligado, e a rotina (e a notificação do Bling) lê esse como pedido do Bling (`lerPedidoBling` + `aplicarPedidoLido`). O mesmo espelho lido de novo (mesmo id) continua casando. **Limite:** se um dia o Bling refizer a cópia de uma venda com outro id, ela entra como pedido do Bling em dobro. Na mesma mudança, os espelhos pendentes guardam um por pedido do Bling (a lista da VPS estava em 500 de 500 com repetidos). Logo depois do deploy ("Pode subir" do dono), o pedido 1418 da LI voltou ao 18318 (`blingPedidoId` 27462534209) direto no banco da VPS; o 18367 entra sozinho na volta seguinte da leitura, enquanto estiver na janela de um dia. Conferido: as 6 respostas de fora e os contêineres de pé.

**Deploy 26.11.2026.156 (commit `6f4d3ec`, 26/11/2026):** "Sim, subir" do dono, sem migration. **Fotos da proposta em duas seções**
(`FotosDaProposta.jsx` e a grade do `QuadroDaProposta.jsx`): "Escolhidas (N)" em cima e, depois de um risco, "Descartadas (N)" com
o motivo, **sem efeito apagado** (o dono ainda analisa as descartadas). **SEO acompanha o Nome** (Opção 1 do dono): o Tag Title
(`seoTituloLI`) que ainda é o Nome de antes (inteiro ou cortado em 70) troca junto com o Nome, digitado, pela lista de títulos ou
pela proposta (`tituloSeoAcompanhaNome` em `canaisDeVenda/li/seo.js`, chamado pelo `trocaDoNome` do `FormularioProduto`); o escrito
à mão fica e a aba SEO ganha o "!" com "Atualizar pelo nome" e "Manter" (`tituloSeoAtrasado`); a Meta Description que ainda cita o
Nome com que o cadastro abriu ganha o "!" com "Escolher outra" (`descriptionCitaNomeAntigo`). O "!" vale só durante a edição (não
há coluna guardando o Nome do SEO). A URL da LI não muda, de propósito. Asserções no `teste:li-sync`. Conferido no PC; as 6
respostas de fora ok.

**Deploy 28.11.2026.157 (commit `6738387`, 28/11/2026):** "Sim, subir" do dono, sem migration. Levou a imagem "Compre em kit e economize" como 3ª foto do anúncio do ML ainda não publicado (`1ce37135`) e os mínimos do preço do ML, R$5 de lucro e R$19 de preço (`e8a4ee25`). Conferido: as 6 respostas de fora, o chat da loja respondendo e os contêineres de pé. As seções acima que dizem "SEM deploy" para esses dois itens estão obsoletas.

**Deploy 30.11.2026.158 (commit `a109d51`, 30/11/2026):** "Sim" do dono, a partir da OC 2822 do SENAI (proposta 2038, pedido 18409).
Levou: o pedido de venda gerado pela proposta com **parcelas no Bling** (`parcelasDoPedido` em `propostas/pedidoDeVenda.js`: dias da
condição, entrada hoje, centavos na última, forma casada pelo nome com `/formas-pagamentos`; antes ia sem parcelas e o Bling punha
uma à vista vencendo no dia); a condição **"28 dias após o recebimento"** (migration `20261130_condicao_28_dias_recebimento`, backup
de 406 MB antes), que conta da entrega estimada = hoje + maior prazo dos itens + 5 dias úteis de aceite (`inicioDosPrazos`); a aba
Pagamento do pedido do Bling com parcela, vencimento e condição (`normalizarPedidoBling` guarda `vencimento`/`observacao`); a aba
Envio com o frete diluído da proposta como "Cobrado do cliente" (`freteNoPreco`, só tela; NF e total não mudam); e no pedido
gerado por proposta o link "Proposta N", a "OC do cliente" no topo e a aba **Anexos** com os anexos da proposta (lidos dela, sem
cópia; só para quem vê Propostas). Medido no mesmo dia: a leitura do Bling lista por data de ALTERAÇÃO (pedidos antigos
alterados entram) e a rotina releu o 18409 sozinha depois de um PUT pela API. Conferido: as 6 respostas de fora; a tela não foi
vista (pede login).

**Deploy 01.12.2026.159 (commit `7273855`, 01/12/2026):** "sim" do dono, sem migration. Levou a **hora da venda do pedido do
Bling** (`50b6c905`, Opção 1 do dono): o Bling só guarda a DATA do pedido (`data: "2026-11-30"`), então a hora é a de quando a
proposta gerou o pedido (`PropostaParaCliente.pedidoDeVendaEm`) ou a da 1ª leitura no mesmo dia; lido em outro dia fica à
meia-noite e a tela mostra só a data, com a bolha "i" (`src/lib/pedidos/horaDaVenda.js`, ligado no `aplicarPedidoLido`). Levou
também o prompt de painéis solares de outra sessão (`72738558`, só `docs/`). Conferido: as 6 respostas de fora; o 18409 ficou
com 30/11/2026 20:40 sozinho (a rotina releu antes de mim). **2 falhas antigas no `teste:pedidos`** ("lista do mes" das notas de
devolução), que já falhavam antes da mudança, perto da virada do mês em UTC: não investigadas.

**Deploy 01.12.2026.160 (commit `8e5d738`, 01/12/2026):** "Subir a correção" do dono, sem migration. Levou o **"!" fiscal do kit
pelo título do anúncio** (`planoFiscalDoAnuncio`; ver "Dados fiscais do ML") e o prompt de acoplamentos de outra sessão
(`0040a7fd`, só `docs/`). Conferido: as 6 respostas de fora e os 6 contêineres de pé. Medido logo depois, só lendo, com a
conferência nova nos 102 kits publicados: 73 iguais; **16 com o "!" aceso apagam** na releitura seguinte do worker; **21 acendem
com diferença de verdade** ("título do kit diferente": o SKU fiscal no ML ficou com "NX nome do produto", gravado pelo
`ml-dados-fiscais.js` de antes, e o anúncio tem outro título; um Sincronizar em cada um, ou o script com `--confirmo`, resolve);
os 5 Premium antigos de 900203_10 a 900207_10 ficam "diferente" enquanto dividirem o código com o Clássico novo; e 121110_3,
121111_3 e 121112_3 seguem "sem dados fiscais no ML" (falta o Sincronizar deles). **Os 21 foram igualados no mesmo dia**
("sim, faça apenas dessa vez" do dono: autorização em massa só daquela vez, não repetir sem perguntar), por um script de uso
único que chamou o `enviarDadosFiscaisDoAnuncio` (o botão do editor) em cada um: 19 SKUs com o `PUT`, 2 já iguais pelo par de
mesmo código, nenhuma falha, e os 21 relidos iguais. O título da nota desses kits passou a ser o do ANÚNCIO; nos anúncios
antigos reaproveitados ele é o título velho do ML ("5x Módulo Relé 1 Canal 5v 10a 5", "10X Níquel ... Com 100mm 10pçs"), e
antes era "NX NOME DO PRODUTO". Ficaram de fora, de propósito: os 5 Premium antigos, o 220801 (apareceu diferente na simulação
geral e minutos depois já estava igual) e os 3 kits de acoplamento reaproveitados no dia (o ajuste trocaria o vínculo fiscal do
anúncio do código unitário para o do kit; fica para o Sincronizar ou Publicar de cada um).

**Deploy 01.12.2026.161 (commit `4fe6591`, 01/12/2026):** "Sim, subir" do dono, sem migration. Levou o **título único da nota
por código de kit** (`donoDoTituloFiscal`; ver "Dados fiscais do ML"). Conferido: as 6 respostas de fora e os 6 contêineres de
pé. Medido logo depois, só lendo, nos 105 kits publicados: 95 iguais, nenhum "!" fiscal aceso, e os 3 kits de acoplamento já
com dados fiscais (o dono sincronizou). **Os 10 anúncios dos 5 pares de 900203_10 a 900207_10 saem "título do kit
diferente"**: o dono sincronizou os Premium antes deste deploy e o ML ficou com o título velho deles; os dois anúncios de cada
par passam a pedir o título do Clássico. Um Sincronizar em um anúncio de cada par grava o título certo e os dois ficam iguais
de vez.

**Deploy 01.12.2026.162 (commit `d08c9ff`, 01/12/2026):** "Sim, subir" do dono, sem migration. Levou só a correção do **"P" do
ML preso no anúncio já publicado** (a `enviarMudancasML` apaga a proposta no envio que dá certo; ver "Dados fiscais do ML").
Conferido: as 6 respostas de fora do script. O "P" do 120608 sai no próximo Sincronizar dele (não some sozinho); não foi visto
na tela.

**Frete: compra de etiqueta ligada na VPS (02/12/2026):** "quero fazer a compra da primeira etiqueta" do dono: `FRETE_COMPRA=true`
no `.env` da VPS (cópia `.env.bak-*` ao lado; `app` e `worker` recriados). `EMAIL_ENVIO` continua fora. Na mesma conversa o
dono trocou o endereço em Dados da empresa (Comunidade Urbana Altos de Galópolis, 2135, CEP 95090-899; a conta do Melhor Envio
ainda tem Rua Hércules Gallo, CEP 95090-110, que a etiqueta não usa) e foi cadastrada a caixa **CX 16x11x13** (peso vazio
0,07 kg copiado da CX 19x12x12, direto no banco da VPS). **O remetente é COPIADO para o envio ao cotar**: trocar a empresa
não muda um rascunho já cotado; o "Cotar de novo" regrava.

**Deploy 02.12.2026.163 (commit `a959fc6`, 02/12/2026):** "Sim, subir" do dono, sem migration. A janela Comprar etiqueta e o
"Cotar de novo" abrem em **"Outra medida"** com as três medidas do envio quando ele não tem caixa cadastrada (antes o select ficava
sem valor e MOSTRAVA a primeira caixa, e o "Conferir preço" voltava com o erro das medidas escondido: parecia não fazer nada);
erro de campo que a janela não desenha vai para a linha geral. Levou também um commit de prompts de outra sessão (`240a686f`, só
`docs/`). Conferido: as 6 respostas de fora.

**Frete da proposta na estimativa do pedido (02/12/2026, pedido do dono no 18409, commit `76616c5e`, NO AR no deploy 02.12.2026.164):** o pedido do
Bling gerado por proposta **CIF** usa o frete que a proposta cobrou do cliente (`PropostaParaCliente.frete`) como "Frete pago" da
estimativa, no lugar do frete padrão das Taxas (`freteDaPropostaDoPedido` em `pedidos/banco.js`, parâmetro `freteDaProposta` da
`parcelasDaEstimativa`). A estimativa congelada antes disso sem esse frete é refeita UMA vez na próxima leitura do pedido
(`estimativaValida` com `freteDaProposta`; a nova grava `freteDaProposta: true`). Asserções no `teste:pedidos`. Depois do deploy 164 ("Sim, subir" do dono; as 6 respostas de fora ok) o 18409 foi relido do Bling por um
script de uso único: a estimativa foi de frete R$0,00 e lucro R$213,10 para frete R$45,00 (o frete da proposta 2038) e lucro R$168,10;
o real segue R$177,77 com a etiqueta de R$35,33.

**Ajustar estoque: botão Zerar e aviso da lista (02/12/2026, "Sim, melhorar" do dono, NO AR no deploy 02.12.2026.165):** no 170114 uma Saída de 13
sobre o saldo de 14 lido do Bling deixou 1 unidade, que o ML vendeu com a prateleira vazia (Rise, Bling e ML estavam iguais, em 1;
a sincronia funcionou). O popup ganhou **Zerar** ao lado do saldo (Balanço com contagem 0, só com saldo maior que 0) e o aviso
âmbar "A lista mostrava X un.; o saldo agora é Y un." quando o Bling lido na abertura difere do número da lista (`PopupEstoque`
em `EdicaoRapida.jsx`). Conferido no PC sem confirmar.

**Deploys 02.12.2026.166 a 168 (02 e 03/12/2026, "Sim, subir" do dono, sem migration):** **166** (`9758e652`): o pacote do AliExpress que deixou de vir na resposta (consolidado num código novo) sai do Rise (`importarDetalhes`; só quando a resposta traz algum pacote); 21 pacotes parados apagados na VPS. **167** (`3ab2ef24`): **"Reabrir pedido"** no pedido de compra Finalizado (`reabrirPedido` em `compras/banco.js`, fora do `PROXIMOS_STATUS`: volta a Entrega parcial com estoque lançado, a Enviado sem), o Desfazer desabilitado com o motivo no Finalizado, a coluna Rastreio dos itens fora e a tabela cabendo em 1366 px. **168** (`448c64b4`): a conferência da Loja Integrada (`monitorLI`, 134 anúncios, ~10 min a cada 15) saiu do laço do worker (**sem `await`, uma por vez**): presa nela, a batida do healthchecks atrasava ("Worker do Rise is DOWN" depois de cada deploy), os pedidos eram lidos a cada 15 min e a Saúde avisava todo dia "Rodada semanal: Parou". **Rotina nova que demore minutos não entra com `await` no laço.** O `site-no-ar.sh` tenta 3 vezes (40 s) antes do `/fail` e o deploy grava a hora de cada etapa em `~/logs/deploy-etapas.log` (o 168 levou 446 s, 402 no build porque o `npm ci` refez). Conferido depois do 168: pedidos às 00:04 e 00:09 com a LI rodando. **Aberto:** a Conexao OPENAI do Rise está em ERRO desde 19/10/2026 (aviso diário da Saúde); a chave do Hobi é outra (cofre do serviço `ia`).

**Deploy 04.12.2026.174 (commit `a87029e7`, 04/12/2026):** "sobe tudo" do dono; levou os 55 commits da main desde o 168: a Central de promoções, o Pós-venda (bloqueio do cliente e reclamação da Loja 4hobby) e o carrinho do ML numa venda só. Cinco migrations (`20261204b_cliente_bloqueio`, `20261204c_reclamacao_loja`, `20261205_central_de_promocoes`, `20261205b_preco_em_vigor_hobi`, `20261205c_carrinho_ml`) com o backup de 464,5 MB antes; 417 s. Conferido: as 6 respostas de fora, o chat da loja respondendo e os 6 contêineres de pé. O `carrinho-ml-juntar.js --simular` na VPS achou 1 carrinho (o do Thiago, pack 2000016453719723: soma do lucro −0,11 em duas vendas, uma venda de R$51,50 com o frete de R$13,71 uma vez). As seções acima que dizem "SEM deploy" para esses itens estão obsoletas. O `--confirmo` rodou no mesmo dia ("Sim, gravar" do dono): 1 carrinho juntado, lucro real R$13,60 e estimado R$13,61, conferido pelo MCP. **Falta o dono:** a carga da última venda das promoções.

**Travas de escrita na VPS (decisão do dono em 22/10/2026):** o dono mandou liberar **o Mercado Livre e o Bling para todos os
códigos** (`ML_PUBLICACAO=true`, `ML_PUBLICACAO_CODIGOS` ausente, `BLING_ESCRITA=true`, `BLING_ESCRITA_CODIGOS` vazio) depois
de o Publicar recusar com "ML_PUBLICACAO está false"; aplicado só no `.env` da VPS (cópia `.env.bak-AAAAMMDD-HHMMSS` ao lado),
recriando só o `app` (o worker só lê). **O Publicar confere as duas travas antes de enviar** (`publicar.js`:
`ml.exigirEscrita` e `bling.exigirEscrita`), então abrir só uma não adianta. O `.env` do PC segue com tudo fechado. Os botões
de sincronização de produto e estoque do Bling usam a mesma trava: com a lista vazia, qualquer produto escreve no ERP real.
**O texto abaixo é o que valia antes (até 22/10/2026):** a publicação nunca tinha sido ligada na VPS. `ML_PUBLICACAO`, `BLING_ESCRITA` e `LI_ESCRITA` estavam em `false`, e
`exigirTravaLiberada` em `src/lib/integracoes/config.js` barra todo `POST`/`PUT` antes da
requisição sair. A conta tem **1007 anúncios e estoque reais** — não ligue sem pedir. Em 05/10/2026 houve um
teste de escrita real no Bling com UM produto de teste (`ZZ-TESTE-BLING`), com as travas abertas só no ambiente
de um script (o `.env` continuou em `false`); liberar produtos reais continua decisão do dono. O Mercado Livre
tem a segunda trava no mesmo molde desde 08/10/2026: `ML_PUBLICACAO_CODIGOS` (lista de códigos liberados;
**vazia libera todos**).

## Rodar

```bash
npm run dev                       # https://localhost:3000 (banco: servico postgresql-x64-17)
npm run diagnostico               # testa as integrações pela linha de comando
npm run teste:extracao            # 926 asserções (com a guarda do estilo dos parágrafos dos prompts) da extração, do site em moeda estrangeira (com Adafruit, SparkFun, Waveshare e o ritmo próprio dela), da página Shopify pelo ProductJson (Teknimas), do EAN interno, da conciliação, das medidas, das opções de parágrafo da descrição, do Nome que a descrição acompanha, das regras puras das Correções da descrição, da ordem da aba Concorrentes e da lista do "$" e do cabeçalho de download de arquivo, SEM rede
npm run teste:svg                 # 60 asserções do conversor de imagem para SVG (Ferramentas), SEM rede e SEM banco
npm run teste:cotacao             # 86 asserções da cotação do dólar (Ferramentas): datas, leitura do PTAX e do boletim, gráfico. SEM rede e SEM banco
npm run teste:versao              # 26 asserções da versão no pé do menu (VPS: DD.MM.AAAA.NN, a data do deploy em São Paulo e o número do deploy, mostrada como "DD.MM.AAAA (build NN) - commit"; PC: "dev" + hora do último commit, "+" se há alteração não commitada; o commit curto aparece ao lado nos dois). SEM rede e SEM banco
npm run teste:migracao            # regras puras da migração para a VPS (nomes de arquivo com caixa diferente; restore da cópia; quais Conexao do PC sobrevivem à cópia; `BACKUP_MANTER` inválido). SEM rede e SEM banco
npm run teste:rede                # o filtro de rede pública do servidor (`src/lib/redePublica.js` + `lookup`/`validar` do `obter`) e sua LIGAÇÃO em `bytesDe` e `baixarDocumento`: IPs internos, nome que resolve para IP interno, ponto final, redirecionamento para IP escrito, IPv6. Os "sites" são servidores nesta máquina: SEM internet e SEM consulta ao banco
npm run auditar:arquivos          # confere que todo ProdutoArquivo existe no disco com o nome EXATO (o Linux distingue caixa); só lê; código 1 se houver problema
npm run copia:atualizar           # RESTAURA no banco do PC o backup da VPS (R2, ou --dump=<arquivo>) e APAGA as Conexao do ML e do Bling vindas do dump (tokens que rotacionam). As Conexao que o PC já tinha VOLTAM quando o token é do app do .env do PC (ML_CLIENT_ID/BLING_CLIENT_ID = o `clientId` gravado no segredo, desde 08/10/2026); token de outro app ou de antes disso sai. Recusa banco remoto, servidor no ar e worker vivo; faz cópia de segurança antes
npm run copia:atualizar -- --banco=sistema_rise_ensaio --dump=<arquivo>   # o mesmo restore AO LADO, sem tocar no banco do .env (ensaio); apagar depois com dropdb
npm run teste:fonte -- <url>      # avalia um concorrente pela linha de comando
npm run teste:fonte -- --tipo=FORNECEDOR <url>   # preco deixa de ser exigido
COLETA_TIMEOUT_MS=90000 npm run teste:fonte -- <url>   # site lento
npm run teste:coleta              # 112 asserções da gravação no banco, da busca ampla (inclusive pelo nome da fonte), do custo que segue a varredura (também pelo nome, na lista sem código) e do custo adicional do fornecedor (usa o Postgres, SEM rede)
npm run teste:cadastros           # 149 asserções (com as condições comerciais do cliente: a aba, o ICMS e a senha cifrada do portal com o Histórico): CPF/CNPJ/CEP/telefone, CNPJ obrigatório do fornecedor, a ligação fonte -> cadastro, as indicações dos vínculos salvos e a regra do fornecedor padrão (lista e banco) (Postgres, SEM rede)
npm run coletar -- <url>          # colhe uma fonte CADASTRADA e grava no banco
npm run worker                    # supervisor + worker: varre o que "Atualizar dados" enfileira
npm run worker:parar              # encerra do jeito certo (devolve as varreduras a fila)
npm run worker:pc                 # NO PC: abre um tunel SSH ate o banco da VPS, poe na fila as fontes ativas marcadas "Varrer pelo PC" (o site bloqueia a VPS), varre SO elas, grava direto na VPS e TERMINA quando acabar (`-- --ficar` mantem no ar). Ctrl+C encerra. O "Varrer agora" da fonte no Rise do PC faz o mesmo, so para ela. Ver "Fonte que bloqueia a VPS"
npm run teste:vps                 # 69 asserções das regras do cartão "Servidor VPS" (Integrações): onde os botões funcionam, decisões de deploy e cópia, log do deploy, quem o ajudante para (e quem NUNCA) e os scripts mandados à VPS; e do nome do usuário e do botão Sair (src/lib/sessao.js). SEM rede, SEM banco, SEM processos
npm run teste:fila-pc             # 66 asserções dos TRÊS modos do worker na fila (normal, do PC e de teste): quem pega, recolhe e fecha o job de uma fonte marcada, a regra "servidor do banco é o Windows", o "Varrer agora" do Rise do PC (só a fonte pedida) e o arquivo de estado do worker do PC (Postgres local, SEM rede; só escreve fontes e jobs ZZ-PC-*)
npm run backup                    # dados/backup/sistema_rise-AAAAMMDD-HHMMSS.dump (pg_dump, conferido com pg_restore; guarda os 4 mais recentes)
npm run teste:worker              # 58 asserções: rede, fila, retomada e o worker de verdade (~6 min). RODE SOZINHO: junto de outros testes o "segundo worker" já saiu com 3221226505 (0xC0000409, aborto do Node no Windows ao encerrar, antes de o código 3 chegar); sozinho passa
npm run foto:mensal               # tira a foto mensal de preço e estoque (só se passou do dia 14 e o mês não tem foto); `-- --forcar` ignora o dia
npm run teste:fotos               # 49 asserções da foto mensal (Postgres, SEM rede; fotografa meses fictícios de 2025 e apaga tudo)
npm run teste:estoque             # 57 asserções da edição rápida da lista de Produtos: localização, preço e ajuste de estoque (Postgres, SEM rede; cria um produto ZZ-EDIT-1 e apaga)
npm run teste:imagens             # 429 asserções das fotos: padronização, lote temporário, Photoroom simulado, a edição das fotos de um produto que já existe ("só as validadas ficam"), a versão nomeada, a reserva de imagens, o Nano Banana (Google falso) e o prompt salvo da descrição (Postgres e dados/, SEM rede)
npm run teste:anuncios-ml         # 1429 asserções do anúncio do Mercado Livre (com o "!" fiscal do kit pelo título do anúncio, 01/12/2026; com o kit de composição de 22/11/2026: o grupo do anúncio, o misto recusado, o popup com os kits que usam a peça e o "!" pelo preço das peças; o "Compre em kit e economize" da descrição: boas-vindas, garantia fora, bloco dos kits, o "!" dos kits e o formato antigo, o Desconto adicional do preço pelo lucro da loja, o lucro mínimo de R$ 5 do "Preço pelo lucro da loja", o Microcontrolador da descrição no "Preencher com IA", o apto a faturar lido de hora em hora, os anúncios antigos fora do Rise e o botão que os verifica, a proposta do ML, o kit no ML, o preço pelo lucro da loja, o reaproveitar (com os kits do código na conta, as fotos do kit reaproveitado, que o 1º Salvar não dá por enviadas, e o selo "Reutilizado" com o "!" até o Publicar), o atacado com a espera da sugestão no Publicar, o kit sem atacado e o atacado desligado sem frete grátis e o popup do produto: o "!" de cada anúncio e a ordem fixa): composição, validação, payload, ícone, gravação, estoque e descrição do Rise, a fase 2 (categoria, atributos, custos, preço por margem, IA), a fase 3 (publicar, retomar, kit e vínculo no Bling), os concorrentes pelo catálogo (leitura, acompanhar, reler, rodada diária, avisos), o ranking pelos catálogos de referência e o anúncio publicado acompanhando o produto (o "!" e o Enviar mudanças) contra um ML falso e um Bling falso (Postgres, SEM rede; só escreve produtos ZZ-ML-* e a linha ConfigCanal, que restaura)
npm run teste:loja-integrada      # contrato do cliente da Loja Integrada (handoff): paginação, normalizadores, Personal Token. SEM rede e SEM banco
npm run teste:li-sync             # 440 asserções da sincronização Rise -> Loja Integrada (com o cadastro automático, o estoque acertado pelo Bling no Sincronizar e as categorias e o SEO que vêm do produto): slug, SEO, descrição HTML, campos, corpo do PUT, rascunho, banco, leitura, envio, ícone e as etapas do Cadastrar (LI falsa e Bling de mentira, SEM rede; Postgres local, só escreve produtos ZZ-LI-*)
npm run teste:fundo               # 9 asserções da regra do fundo das janelas (`src/lib/fundoDaJanela.js`: fecha só com clique que começa e termina no fundo, inclusive janela dentro de janela). SEM rede e SEM banco
npm run teste:composicao          # 144 asserções do produto com composição (kit): regras puras (com o NCM e as categorias pela peça de maior quantidade), gravação, estoque calculado, cadastro, busca de peças (com o que falta a cada produto), a descrição só com referências cadastradas e os ajustes de 10/10/2026 (código sugerido, localização da peça, peça de origem, documentos e descrições das peças, o "!" do kit e o "Anexar a este produto") (Postgres, SEM rede; só escreve produtos ZZ-KIT-* e a pasta dados/produtos/ZZ-KIT-C3, que apaga)
npm run teste:bling-sync          # 803 asserções da sincronização Rise <-> Bling: ícone, pop-up (com a frase do estoque igual e só ajuste por enviar), envio de campos e de fotos, fornecedores, ajustes e saldos de estoque (num lançamento só, com o saldo líquido, também dentro do Sincronizar), o ajuste da lista que já vai ao Bling e as travas (Bling falso, SEM rede; Postgres local, só escreve produtos ZZ-BS-*)
npm run teste:rise-ai             # 621 asserções do Rise AI (Entrega 1 e A1; com a imagem na mensagem do usuário, 22/11/2026; o chat da tela e a leitura do fluxo SSE saíram em 20/10/2026): provedores, laço da conversa, ferramentas, conhecimento, sugestões, revisão, consumo e a coluna Outros, configuração e as quatro abas, orçamento e reserva, cotação do dia, Parar, texto seguro, perfil cliente, pesquisa na internet, trava do token e túnel. Provedores FALSOS (SEM rede, SEM IA paga); Postgres local, só escreve `ZZ-IA-*` e devolve a configuração e a conexão OLLAMA do dono
npm run teste:mcp                 # 393 asserções do servidor MCP (com os insumos: listarInsumos, o ajuste só no Rise e as recusas de canal; com a escrita do dia a dia em dois passos: clientes, propostas e o pedido de venda delas, pedidos, preço/localização/estoque, licenças e produção; com o portal de compras do cliente que nunca sai; com o criarKit: kit de composição pelas peças, fotos marcadas, SEO, recusas; com as 9 ferramentas do frete, o marcarReferencias de item sem código pelo nome, o buscarNoMercado, os filtros do catálogo, anúncios, histórico de preço, os cadastros, as Correções da descrição e o roteiro da análise de fornecedor): sondagem do SDK, OAuth puro e no banco (só hash, rotação, revogação por família), portão 401/403/503, rotas do protocolo, tela Autorizar, as ferramentas com o pode() do login, o registro de cada chamada, anotarDuvida, a rota /mcp, o Caddyfile, a aba Conexões e a Revisão do dia. Postgres local, SEM rede e SEM IA; só escreve zz-mcp-*, ZZ-MCP * e ZZ-MCP-*
npm run teste:telegram            # 204 asserções da Entrega C1 (com o relatório de produtos parados de domingo 20h e a segunda a partir das 08h, 04/12/2026, avisos no Telegram, com a nova venda no formato "Canal de venda:" de 24/11/2026, com os produtos zerados dentro do resumo das 20h, com o relógio próprio da rotina, a nova venda com foto dos produtos, a venda da Loja Integrada só com pagamento aprovado e as vendas no resumo das 20h, contadas das 20h da véspera às 20h do dia): banco, texto dos avisos (4 linhas, neutralizado, mascarado), cliente da API do bot e o token mascarado no log, vínculo por código, a configuração e a aba Canais, e a rotina do worker (linha de base, zerou/voltou/zerou, orçamento 80/100%, varredura que falhou, resumo das 20h, bloqueado, 3 tentativas). Telegram FALSO (SEM rede); Postgres local, só escreve zz-tg-* e ZZ-TG-* e devolve a Conexao TELEGRAM, a configuração e a linha de base do dono
npm run teste:producao            # 89 asserções das peças próprias e da ordem de produção: regras (custo, cor do estoque, validação, arredondamento), custo pelas peças e o recálculo, trava da entrada manual, preparo do Salvar, clone, rascunho, a ordem (cria, baixa com falta, baixa, clique duplo, conclui com perda, cancela devolvendo, kit recalculado) contra o Bling falso. Postgres local, SEM rede; só escreve ZZ-PROD-*
npm run teste:compras             # 206 asserções do módulo Compras (com a observação por item, o link público e o "Voltar para rascunho" do enviado): regras (totais, desconto % ou R$, a caminho, carrinho, situação), lista do mínimo e rascunho automático (com concorrência), pedido (salvar, itens, situação, preço que não se apaga), lançamento contra o Bling falso (clique duplo, Bling que recusa, desfazer com estoque vendido), proposta pelos bytes, dados da empresa, o PDF e as ferramentas de Compras do MCP. Postgres local, SEM rede; só escreve ZZ-COMPRA-* e "ZZ Compra *"
npm run teste:aliexpress          # 156 asserções do AliExpress no Compras: regras puras, esquema, chave da extensão, depósito Virtual (saída por balanço, Reenviar que acerta), casamento (anúncio+opção, fator), importação, chegada, rotas e a leitura para a tela, contra um Bling falso. Postgres local, SEM rede; só escreve ZZ-ALI-*, "ZZ Ali *" e pedidos 99…; `-- --manter` deixa os dados para conferir a tela
npm run teste:compras-ml           # 50 asserções das compras do Mercado Livre no Compras e da nota fiscal do pedido de compra: regras puras (pack, situação, totais, variação, 1ª leitura, envio e fases), XML da NF-e, leitura contra um ML falso (rascunho que vira enviado, rastreio que aparece, cancelada, sem duplicar), casamento pelo MLB, Virtual contra o Bling falso, busca pelo rastreio e pela nota e a guarda que impede a compra de virar venda. Postgres local, SEM rede; só escreve ZZ-CML-*, "ZZ CML Fornecedor" e compras 98…; `-- --manter` deixa os dados
npm run teste:rastreio-jt          # 72 asserções do rastreio da J&T nos pedidos de compra pelo PacoteVício: quem é da J&T, a leitura da resposta (eventos do mais recente, a atribuição do plano Básico que não some), próxima leitura, Situação e "!" da lista, o cliente contra um PacoteVício FALSO nesta máquina (cabeçalhos, cobrado ou não, fora do ar), CNPJ e CPF alternativo, código trocado, a rotina com o teto do mês, a tela do pedido e o lerPedidoDeCompra sem o documento. Postgres local, SEM rede; só escreve "ZZ JT Fornecedor *" e devolve a ConfigDeFrete
npm run teste:estoque3d            # 110 asserções do Mapa do estoque: leitura da localização ("M2"), peças que cabem na caixinha (arrumadas em fileiras com 2 mm de folga, pela medida interna quando existe), caixinha certa, peso, a cena montada (ordem, largura, o que passa do vão, a 1 em cima ou embaixo, fora das prateleiras), as regras da fase 2 (parecidos, vizinhos, pesado em cima, Onde guardar) e o banco (colunas pela localização, coluna, modelo, caixinha do produto, Mover com renumeração e histórico, ordem pelas fotos). Postgres local, SEM rede; só escreve ZZ-E3D-*, as colunas ZY/ZZ e os modelos "ZZ E3D *", e apaga
npm run teste:etiquetas           # 170 asserções das etiquetas de estoque (com a baixa dos insumos na impressão): código e largura das barras (as três formas), desenho da linha (nome de 60 caracteres), TSPL e ZPL (com o modo ribbon/direta, contraste e velocidade), lote na chegada, na produção e no desfazer, o lote 1 do estoque antigo, saquinhos (dois ao mesmo tempo, reimprimir, cancelar), a fila e as rotas do programa (chave, sem confirmação), a rota /q/ e o Caddyfile, Configurações, Saúde e a lista de Estoque > Etiquetas. Postgres local, SEM rede; só escreve ZZ-ETQ-* e devolve a ConfigDeEtiquetas
npm run impressao:pc              # NO PC da impressora: o programa que liga a fila do Rise à térmica (sinal a cada 2 s, bytes crus pelo spooler do Windows). Precisa de RISE_IMPRESSAO_URL e RISE_IMPRESSAO_CHAVE (a chave de Configurações > Etiquetas) no .env; `-- --arquivo=dados/diag/prn` grava os bytes em arquivo em vez de imprimir. Ver "Etiquetas de estoque"
node scripts/etiquetas-lote-inicial.js --simular | --confirmo   # implantação: o lote 1 (estoque antigo) de todo produto com estoque e sem lote; idempotente. Na VPS, logo depois do deploy e só com o ok do dono
npm run teste:promocoes           # 376 asserções da Central de promoções (com os preços lidos do menor possível para cima, com o Reabrir da cancelada, com o kit que entra nos parados pela peça parada e o "em N kits" da peça, com a conferência que só acusa o preço da promoção ainda no ar, 1 h depois da devolução, e a promoção aplicada pela metade que é desfeita): regras puras (piso de lucro zero na Loja e balcão e no ML, 5% do desconto do vendedor, limite de 14 dias de calendário, preço em vigor), aplicar e devolver na Loja Integrada e no Bling falsos (travas, retomada, devolução que falha e tenta de novo), o ML falso (aplicar, devolver, convite, conferência), a rotina do worker (3 tentativas, FALHOU com aviso, expirar, conferência diária), o espelho do ML, a lista e a janela, as campanhas em lote, o preço riscado e o relatório de domingo. Postgres local, SEM rede; só escreve ZZ-PROMO-*
node scripts/ultima-venda-carga-inicial.js --simular | --confirmo   # carga única da última venda de cada produto (Central de promoções): lê os pedidos de venda do Bling dos últimos 12 meses e grava `ultimaVendaEm` e `ultimaVendaCanal`; só avança, repetir é inofensivo. `--simular` só lê e conta. Na VPS, depois do deploy e só com o ok do dono
npm run teste:insumos             # 251 asserções dos Insumos: regras puras, o cadastro (chave, tipos únicos, caixa, saquinho), a lista de Estoque > Insumos e o ribbon (Troquei o ribbon e Desfazer), cada baixa automática (impressão, ribbon, saquinho, caixa e 10×15 do frete, venda postada, uma vez por chave, sem saldo, devolução, venda anterior ao insumoDesde), a reposição, a chegada sem Bling/lote/Virtual, o insumo fora de tudo que é venda e a carga inicial. Postgres local, SEM rede; só escreve ZZ-INS-* e deixa inativos durante a rodada os insumos de verdade dos tipos únicos
node scripts/insumos-carga-inicial.js --simular | --confirmo   # implantação dos Insumos: os 7 insumos com estoque 0 e o formato Térmica em Envios (só se vazio); idempotente. Na VPS, logo depois do deploy e só com o ok do dono
npm run teste:estudos             # 51 asserções do estudo de viabilidade: regras puras (mediana, piso dos vendidos, demanda, preço por unidade, quantidade, vendas por mês entre estudos, veredito), banco (fila sem repetir, contas contra um ML falso, gravar, estudar de novo, lista) e as 5 ferramentas do MCP com o acesso. Postgres local, SEM rede; só escreve "ZZ-EST *" e ZZ-EST-*, e apaga
npm run teste:frete               # 298 asserções do módulo de frete (com o aviso aos e-mails do rastreio do cliente; fases 1 e 2 e o MCP do frete: preparar, comprar com o valor confirmado, retomar, sem dado pessoal; a compra sem dobra e a retomada, o carrinho expirado, imprimir, cancelar, o rastreio do worker, o aviso por e-mail uma vez só e o WhatsApp, o custo da etiqueta no lucro, a lista de Envios e o avulso): regras de caixa, peso e valor a cobrar, caixas e configuração, o conector do Melhor Envio (OAuth, renovação com 5 dias de folga, User-Agent, trava FRETE_COMPRA), o provedor (CEP recusado, fora do ar, não conectado), a cotação com o pacote sugerido (kit pelas peças) e o rascunho do envio do pedido (dois cliques, um envio). Melhor Envio FALSO nesta máquina (SEM rede); Postgres local, só escreve "CX 9*"/"CX ZZ*", ZZ-FRETE-* e devolve a ConfigDeFrete e a Conexao MELHOR_ENVIO do dono. `-- --servir --porta=4599` deixa só o falso no ar, para conferir a tela com MELHOR_ENVIO_URL apontando para ele
npm run teste:propostas           # 253 asserções (com as condições do cliente na proposta, o ICMS e os e-mails da NF no contato do Bling) (com a cotação do frete gravada no CIF) das Propostas para cliente (com a assinatura digital: certificado de teste gerado na hora, senha com acento, cadeia, cofre cifrado, PDF assinado conferido pelo digest, link público /pdf e o Caddy) (com o nome/código do Rise no PDF, o fator, o estoque do item, as parcelas pela condição e o frete diluído) (com o cabeçalho no molde da cotação: contatos com link, faixa e "Entregar em", e o A/C da lista ou digitado): regras puras (totais, desconto, frete só no CIF, prazo geral, "!", vencer), cliente (busca Rise/Bling, cópia, provisório, cadastro nos dois, Bling travado), gravação e numeração (duas ao mesmo tempo), situação, contatos, lista, pedido de venda contra o Bling falso (recusa avulso, não duplica), anexos, link público, PDF e página pública (nunca nosso código, custo nem internas) e as ferramentas do MCP. Postgres local, SEM rede; só escreve "ZZ Proposta *" e ZZ-PROP-CLI-*, e apaga
npm run teste:pedidos             # 486 asserções dos Pedidos de venda (com o carrinho do ML numa venda só, /packs e as linhas antigas absorvidas, com o pedido clonado no Bling que vira pedido do Bling e os espelhos pendentes sem repetidos, com o desconto do item do Bling lido uma vez só e o lucro na loja pelo preço pago, com o período das Métricas de faturamento, a nota de devolução do ML na postagem, o envio do ML entregue na agência pelo substatus): falsos (ML, LI, Bling), normalizadores, status, cliente automático, itens e custo congelado, lucro e devolução, peças, aplicarPedidoLido, a leitura com cursor, acessos e taxas da LI. Postgres local, SEM rede; só escreve ZZ-PED-*, "ZZ Ped *" e os documentos de teste, e devolve a linha "pedidos" de RotinaDoWorker e as taxas da LI; `-- --manter` deixa os pedidos para conferir a tela
node scripts/carrinho-ml-juntar.js --simular | --confirmo   # junta numa venda os carrinhos do ML gravados um pedido por linha (antes de 04/12/2026); relê cada pack no ML. Na VPS, depois do deploy e só com o ok do dono
npm run teste:extensao-aliexpress # 15 asserções da leitura da extensão (extensao-aliexpress/leitura.js) com as respostas da página Meus pedidos medidas em 28/10/2026. Puro: sem banco, sem rede, sem Chrome
npm run teste:licencas            # 109 asserções das Licenças Softwares: regras (vagas, casamento por nome do PC, situação, frescor, ordem), zip e upload do arquivo, banco (programas, licenças, linhas, versões do arquivo, download), leitura do portal (esquema, aplicação, incompleta, sumidos, chave da extensão) e a importação das planilhas (fixtures em scripts/fixtures/licencas/). Postgres local, SEM rede; só escreve ZZ-LIC-*, zz-lic-* e "ZZ LIC *" e devolve a Conexao LIGHTBURN; `-- --manter` deixa os dados para conferir a tela
npm run teste:extensao-lightburn  # 13 asserções da leitura da extensão "Rise LightBurn" (extensao-lightburn/leitura.js) com as respostas da API do portal medidas em 05/11/2026 (fixtures anonimizadas em scripts/fixtures/lightburn/). Puro: sem banco, sem rede, sem Chrome
npm run teste:analise-fornecedor  # 73 asserções do modelo padrão da análise de lista de fornecedor (src/lib/analiseFornecedor/): formato dos dados, montagem e a página com DOM falso em US$ dentro do claude.ai (com a lista "vincular" do item sem vínculo), em R$ fora dele (Copiar escolhas) e em R$ com fator. Puro: sem banco, sem rede, sem navegador
node scripts/importar-licencas.js --lightburn=<xlsx> --mach3=<xlsx> --pasta=<pasta> --pdf=<pdf> --simular   # importação das planilhas antigas de licenças e da pasta do Mach3 (uma vez; idempotente); --confirmo grava
npm run teste:assistente          # 363 asserções do chat da loja (o Hobi), fases 1, 2 e 3 (acompanhar pedido: rota /pedido e o formulário pela ferramenta; anexo: tipo pelos bytes, foto sem EXIF, PDF, planilha, zip-bomba, guarda de 10 min, rota /anexo e o arquivo no cérebro) e os ajustes de 22/11 (WhatsApp da empresa, suporte técnico, lista em qualquer formato) (com o widget montado e servido, o canal gravado pelo Rise com os segredos cifrados, a Revisão e o Consumo sem dobra): configuração do canal, segredos do serviço, leitura só pelas visões públicas, lista de peças, filtro de saída, limites, verificação de robô, as 8 ferramentas (com a conta pelo `calcularTotal`), o cérebro (cartões, reserva, orçamento, passagem ao WhatsApp), a porta HTTP (status, chat em SSE, avaliar) e, como texto, o compose, o Caddy e o deploy. Provedor e Turnstile FALSOS (SEM rede, SEM IA paga); Postgres local, só escreve ZZ-LOJA-*, loja:zz-* e "ZZ LOJA *" e devolve a ConfiguracaoIA do dono
npm run teste:widget              # 95 asserções do núcleo da janela (com os atalhos que abrem a conversa e o produto da tela, o formulário e o resultado do pedido, o arquivo anexado) do chat da loja (assistente/widget/nucleo.js): sessão, leitor do fluxo, que link e que foto podem aparecer, carrinho, aviso de CPF/cartão, estado da conversa e o que fica guardado na aba. Puro: sem banco, sem rede, sem navegador
npm run hobi:demo                 # a LOJA DE MENTIRA do chat (http://127.0.0.1:8790): a janela de verdade numa página que imita a Loja Integrada, com o banco do PC e respostas de roteiro (sem IA e sem gasto). `-- --real` usa a chave da OpenAI do Rise do PC e GASTA (só com o ok do dono)
npm run hobi:montar               # monta e publica a janela do chat em assistente/publicado/ (nome pelo conteúdo + integridade). Rodar depois de mexer em assistente/widget/ ou no mascote e commitar o publicado junto; nunca apagar publicado antigo depois que a etiqueta estiver na loja
npm run hobi:mascote              # recorta o fundo das imagens do mascote (docs/mascote-hobi/) e grava os .webp de assistente/mascote/; `-- --conferir` grava também cada recorte sobre fundo escuro em dados/diag/
npm run teste:ia-isolamento       # 95 asserções do usuário de banco `rise_ia` (com os dois WhatsApp da empresa pela visão e a função do pedido: prova, mesma resposta para o não achado, 5 erros por número, número só em hash): veste o papel no Postgres de verdade e tenta ler o proibido (18 tabelas negadas, nenhuma coluna sensível nas visões, conversas e orçamento só do canal de cliente), a migration igual ao gerador, uma conversa inteira e o serviço de verdade (`scripts/ia-processo.js`) rodando como `rise_ia` num ambiente sem as chaves do Rise. Postgres local, SEM rede; dá ao papel uma senha de uso único e a tira no fim; recusa rodar na produção e onde o papel já tem login
npm run teste:atendimento-ml      # 330 asserções do Atendimento do ML, fases 1 (perguntas), 3 (mensagens das reclamações: retrato com o mediador, chegada pela rotina e pela notificação, envio único que confere a etapa e o que a pessoa viu, contexto e prompt sem oferta de resolução, tela, Telegram e MCP) e 2 (mensagens de pós-venda: retrato da conversa, chegada pela notificação e pelas não lidas, reabertura, envio único com a trava própria, conversa bloqueada, mensagem nova no meio, contexto do pedido sem dado pessoal, Telegram e MCP): banco, filtro e etiquetas de link, chegada pela notificação e pela rotina, envio único (dois ao mesmo tempo, respondida fora, trava), contexto sem dado interno, sugestão da IA, acessos, o bot que escuta e o vínculo pelo ouvinte, a pergunta no Telegram (botões, resposta escrita, texto solto) e o MCP em dois passos. ML, Telegram e IA FALSOS (SEM rede, SEM gasto); Postgres local, só escreve ZZ-ATD-* / zz-atd-* e devolve o estado do bot do dono; `-- --manter` deixa 3 perguntas ZZ-ATD-T* e 2 conversas ZZ-ATD-TP* para conferir a tela
npm run teste:saude               # 80 asserções da Saúde do Rise (com a linha "Assistente da loja"): regras (rotinas, worker, disco, backup, memória, banco, integrações, orçamento, varreduras, PC, healthchecks, certificado digital), o aviso do Telegram, a gravação em RotinaDoWorker e a coleta nos modos PC e VPS. Postgres local, SEM rede; só escreve zz-saude-*
npm run teste:acessos             # 209 asserções de Acessos: catálogo, resolução, sessão (segredo de borda, PC simulado), invólucro, semeadura, gravação com auditoria, matriz, o cadastro de Produto por poder de edição, as projeções do lançamento 2 (Painel, lista de Produtos, Cadastros, canais, Scraper, Indicadores), "Ver como", Histórico e o guarda estático de src/app (sem lista de exceções). Postgres local, SEM rede; só escreve zz-ac-* e ZZ-AC *
npm run teste:proposta            # 341 asserções da proposta automática de produto (com as seções de categorias e SEO da loja e as Correções da descrição no banco): regras de preço/medidas/NCM, validação do plano, gravação por seção (fotos padronizadas em proposta/), aplicar ao formulário, Salvar marcando aplicadas, fotos para a reserva, Conferido com pergunta e o script de verdade (Postgres local, SEM rede; só escreve produtos ZZ-PROP-* e as pastas deles)
npm run acessos:admin -- <login>  # torna um login Administrador do Rise (cria ou reativa e liga à função). Na VPS, por SSH, dentro do contêiner do app
npm run ia:pc                     # NO PC: abre o túnel SSH reverso do LM Studio (127.0.0.1:1234) até a VPS e o religa sozinho se cair; o estado vai para `dados/ia-pc.estado.json` (cartão "Servidor VPS"). Ctrl+C encerra. Ver "Rise AI (Entrega 1)"
npm run medir:lmstudio -- --modelo=<id>   # mede o modelo carregado no LM Studio com um prompt do tamanho do Rise AI: tempo até o primeiro token, tokens/s e o efeito do cache do prefixo (2 rodadas). Só fala com o LM Studio
npm run bancada:descricao -- --sku=100101 --prompt=<arquivo|nome|sistema> --modelos=claude-opus-5-5,claude-sonnet-5-5   # gera a descrição do MESMO produto em cada modelo (um processo por modelo) e escreve o relatório lado a lado em dados/diag/. SEM `--rodar` não chama a IA (nada gasta); com `--rodar` gasta de verdade (~R$ 1 por geração no Opus 5.5). Modelo `gpt-*` (ou `o*`) vai pela chave da OpenAI cadastrada no Rise, pelo mesmo caminho do Rise (`src/lib/ia/gptComoAnthropic.js`, Chat Completions; a Responses foi recusada: a chave é restrita), com o custo pela tabela da OpenAI × a cotação do sistema
```

**Backup semanal agendado** (pedido do dono em 16/09/2026): tarefa do Agendador de Tarefas do
Windows "Sistema Rise - Backup semanal do banco", toda segunda às 12:00. Com
`StartWhenAvailable`, se o computador estiver desligado ela roda assim que ligar.
- **Retenção:** o script mantém os **4** backups automáticos mais recentes (nome
  `sistema_rise-AAAAMMDD-HHMMSS.dump`). Só apaga depois de o novo passar na conferência do
  pg_restore, e backup com outro nome, feito à mão, nunca é apagado.
- **Log:** `dados/logs/backup.log`.
- **Senha:** vai por `PGPASSWORD` com `--no-password`. Pela URL, o pg_dump do Windows parou
  esperando senha no terminal.
- **Na VPS:** o agendamento não vai junto; lá vira um cron com `npm run backup`.

HTTPS é obrigatório (o OAuth do ML exige). Certificado em `certificates/`, gerado com
mkcert, fora do git.

- **`certificates/rootCA.pem` é obrigatório**, e é só a parte pública da CA do mkcert
  (`%LOCALAPPDATA%\mkcert\rootCA.pem`) — a `rootCA-key.pem` **nunca** vem para cá. O
  navegador confia no certificado porque a CA está no Windows; o **Node não olha lá**. Com
  `--experimental-https-key/cert` e sem `--experimental-https-ca`, o `next dev` põe
  `NODE_EXTRA_CA_CERTS` **indefinido** no processo filho. Nada falha até o Next precisar
  **encaminhar uma Server Action** para outro worker — ele faz `fetch` no próprio
  `https://localhost:3000` e leva `UNABLE_TO_VERIFY_LEAF_SIGNATURE`. No log aparece
  `failed to forward action response`; na tela, botão que não responde em `/mercados/fontes`.

**O banco é PostgreSQL 17 nativo, não mais Docker** — migrado em 15/09/2026 a pedido do dono:
o Docker Desktop travava ao abrir e o sistema ficava sem banco.

- Serviço do Windows `postgresql-x64-17`, **início automático** — liga com a máquina, sem
  `npm run db:up`. Superusuário `rise` com a senha do `.env`, o mesmo arranjo do container,
  então o `DATABASE_URL` não mudou.
- **`listen_addresses = 'localhost'`**, posto à mão em
  `C:\Program Files\PostgreSQL\17\data\postgresql.conf`. O instalador do Windows deixa `'*'`, e
  o compose publicava só em 127.0.0.1 de propósito.
- Banco criado com **`TEMPLATE template0`, UTF8, ICU `en-US`**: o `template1` do instalador herda
  a codificação do Windows (WIN1252), e restaurar nele estragaria os acentos.
- A cópia do banco do Docker está em `dados/backup/` (fora do git — leva os tokens cifrados).
  Contagens conferidas tabela a tabela depois de restaurar, e o ML autenticou com o token
  restaurado.
- **O container `rise-postgres` foi parado, não apagado** (`docker compose stop`), e o
  `docker-compose.yml` continua valendo para a VPS. Os dois ligados disputam a porta 5432.
  **Desde 08/10/2026 o compose é o da produção na VPS** (`db`, `app`, `worker`, `auth`, `caddy`, com o
  `Dockerfile` e o `deploy/caddy/Caddyfile`); `npm run db:up` e `db:down` mexem **só no `db`**, para nunca montar o
  sistema inteiro no PC.
- **Não fechar o Docker Desktop à força.** `Stop-Process -Force` deixa sockets unix órfãos
  (`%LOCALAPPDATA%\Docker\run\dockerInference`, `docker-secrets-engine\engine.sock`); na abertura
  seguinte ele tenta apagá-los, o Windows devolve erro 1920 e o Docker fecha com *"unexpected
  error"*. `Remove-Item`, `del` e `fsutil reparsepoint delete` falham; **renomear a pasta** que os
  contém resolveu. **Nunca "Reset to factory defaults"** — apaga os volumes, e o banco com eles.

---

## Conhecimento que custou caro

### Bling

- Credenciais no header **`Authorization: Basic`**, não no corpo.
- Autorização em `https://www.bling.com.br/b/Api/v3/oauth/authorize` — **com `/b/`**.
  Token em `https://api.bling.com.br/Api/v3/oauth/token` — **sem `/b/`**.
  API em `https://api.bling.com.br/Api/v3`.
  **Até 15/09/2026 a API era em `www`**; naquele dia passou a responder *"A URL
  'www.bling.com.br' está bloqueada para requisições de API. Por favor, utilize o endpoint
  oficial: 'api.bling.com.br'"*. Trocado em 16/09. O token foi conferido **sem credencial**
  (um pedido por host, os dois devolvem `invalid_client`), para não gastar a cota de 20
  pedidos que bloqueia o IP. A autorização continua em `www`: é a página que o navegador
  abre. **A primeira renovação de token pelo host `api` ainda não aconteceu** — se falhar,
  é o primeiro suspeito.
- **"Importar do Bling" importa UM produto, pelo código digitado** (pedido do dono em 07/10/2026;
  `importarPorCodigoDoBling` em `src/lib/integracoes/importarBling.js`, janela em
  `BotaoImportarBling.jsx`). Até ali o botão lia o catálogo ativo inteiro (1.834 produtos, 19
  páginas de 100) e trazia em lotes tudo o que faltava, inclusive o que o dono tinha apagado de
  propósito; esse caminho (plano + lotes) foi removido. Hoje: `GET /produtos?codigos[]=<código>`
  (só ativos), e recusa sem gravar nada quando o código é vazio ou não serve de SKU, quando o
  produto já existe aqui (pelo SKU sem caixa, ou pelo `blingId`; a janela dá o link para ele),
  quando não há produto ATIVO com o código, quando há mais de um, ou quando é variação (formato
  `V`). **Composição (kit, formato `E`) é importada como produto comum** (pedido do dono em
  07/10/2026; antes kit só existia no anúncio do Mercado Livre), já com a lista de peças (aba Composição; ver
  "Produto com composição (kit)"); **só entra se TODAS as peças já existem no Rise** (pelo `blingId`
  ou pelo código), senão recusa dizendo quais faltam ("o item 121503_z do kit 121503_10z não está
  cadastrado no Rise"). E o envio de ajustes de estoque **recusa kit de estoque virtual** (só o de
  estoque próprio, `estrutura.tipoEstoque` "F", recebe ajuste). Primeiro kit importado: o 990204.
  Importa com fotos e fornecedor em rascunho, e cria junto o `Anuncio` BLING com
  `idExterno`: sem ele a lista oferece "Cadastrar no Bling" e duplicaria o item no ERP. Código
  com barra (`900314_8/conector`) não vira SKU, porque SKU é nome de pasta.
- **Imagem do Bling é link do S3 que expira em uma semana** — por isso é baixada para
  `dados/produtos`, não guardada como URL.
- O `code` vale **1 minuto**. O refresh token dura 30 dias e **rotaciona**.
- **20 pedidos de token em 60s bloqueiam o IP por 60 minutos.** Nunca pedir token se o
  guardado ainda vale.
- **3 requisições por segundo**, da conta inteira. Toda chamada passa pela fila de
  `src/lib/integracoes/httpClient.js`.
- `GET /canais-venda` (**`/lojas` dá 404**), `GET /produtos/lojas` (o campo `codigo` guarda
  o `MLB...`), `GET /produtos?codigo=<sku>`, `GET /depositos`.
  **`GET /integracoes` dá 403** com os escopos atuais.
- **Desde 10/10/2026 o canal do ML do Rise é o `206326819` ("Rise_ML")**, uma integração do ML que o dono
  criou no Bling só para o Rise (`LOJA_ML_NO_BLING` em `canaisDeVenda/ml/bling.js` e `BLING_CANAL_ML_ID` no
  `.env`). O antigo **`203593931` ("ML_4h")** continua ativo com os anúncios de antes: medido no mesmo dia, 833
  registros em `/anuncios` e 836 vínculos em `/produtos/lojas`, contra 0 e 0 no Rise_ML. Há 9 canais do tipo
  Mercado Livre e dois ativos — gravar no canal errado quebra a sincronia de estoque **sem dar erro**. Os testes
  reais da fase 3 (08/10/2026, abaixo) foram feitos no ML_4h. `GET /produtos/lojas?idLoja=` e
  `GET /anuncios?tipoIntegracao=MercadoLivre&idLoja=` filtram pela loja (medido).
- **Mudar um anúncio do ML_4h para o Rise_ML** (medido em 10/10/2026, com OK do dono, só no ZZ-TESTE-BLING e o
  MLB7771172470, que estava INATIVO no ML): `POST /produtos/lojas` na loja 206326819 → 201 (id 1025320728) e
  `POST /anuncios` na mesma loja → 201 (id 64620022), já com nome e preço; depois `DELETE
  /anuncios/64439359?tipoIntegracao=MercadoLivre&idLoja=203593931` → 204 e `DELETE /produtos/lojas/1024857128` → 204.
  O mesmo MLB ficou um instante nas duas lojas sem recusa. O item no ML **não mudou** (`last_updated` igual antes e
  depois) e o vínculo da Loja Integrada do produto ficou intacto. **Não medido:** o DELETE num anúncio ATIVO (se o
  Bling mexe no ML) e o que o Bling faz com pedidos de um MLB registrado nas duas lojas.

### Mercado Livre

- Credenciais **no corpo**, não em header Basic. Sem PKCE.
- **Recusa `localhost`** como redirect. Usamos `sistema-rise.localtest.me` (domínio público
  que resolve para 127.0.0.1). **Mas a interface não funciona nesse domínio** — o navegador
  bloqueia os scripts por DNS rebinding. Daí: interface em `localhost`, OAuth do ML em
  `localtest.me`. O fluxo **começa e termina** no mesmo domínio, senão o cookie de `state`
  se perde.
- Access token dura 6h; o refresh exige o escopo **`offline_access`**.
- Conta **`4HOBBY_STORE`**, seller `212386247`, no modelo **User Products** →
  **`family_name` é obrigatório** ao publicar e **o `title` NÃO pode ser enviado** no `POST /items`: o ML
  gera o título a partir do `family_name` e dos atributos (documentação `preco-variacao`, lida em 08/10/2026).
  O "Título" do editor do Rise vai como `family_name` (decisão do dono).
- **Preço: na CRIAÇÃO ele vai no `POST /items`** (a documentação de preços, de 26/02/2026, diz que criar e
  editar continua pela `/items`, e o "editar preço standard" ainda não existe). O que mudou em março/2026: um
  `PUT /items` que manda **só** o `price` é recusado (400). Até 08/10/2026 este arquivo dizia que o preço
  tinha saído do `POST`, o que estava errado.
- Descrição: `POST /items/{id}/description` (`{ plain_text }`) depois de criar o item; não vai no `POST /items`.
- **Título não muda depois que o anúncio tem vendas.** Encerrar é irreversível.
- Publicar **pausado**, ajustar, e só então ativar — falha no meio não deixa anúncio
  incompleto no ar.
- Imagens por **upload binário** (`POST /pictures/items/upload`), 500×500 a 1920×1920.
- `GET /sites/MLB/search` dá **403** (busca pública fechada).

### Loja Integrada

- **Autenticação: Personal Token** do proprietário, em `Authorization: Basic <token>` (a Chave de Aplicação, emitida
  só a provedores, continua suspensa para lojistas e não é usada). API em `https://api.awsli.com.br/v1`, **100
  requisições por minuto por loja** (o cliente limita a 90). Listagens em no máximo 100 (`limit=200` dá 400).
- **O que a API grava e o que não grava foi MEDIDO** em 07/10/2026 no produto de teste: ver "Canais de Venda: Loja
  Integrada" (origem e tipo de produção são só leitura; SEO só pelo `/seo`; `categorias: []` apaga; medidas inteiras).
- As URLs de produto são baseadas no **nome** e editáveis — não dá para deduzi-las do id. O vínculo pelo SKU grava
  `Produto.urlLojaIntegrada` com `LI_DOMINIO` + o `url` da loja.

### Marcas no INPI (consultas feitas a pedido do dono)

O INPI (Instituto Nacional da Propriedade Industrial) é o órgão federal que registra marcas, patentes, desenhos industriais
e programas no Brasil. Registro de marca vale 10 anos, renováveis, e só protege nas **classes de Nice** pedidas e na lista de
produtos **deferida** (o resto da classe, o cabeçalho genérico "aparelhos e instrumentos...", não protege nada). Serve para o
Brand Protection do Mercado Livre (o dono da marca registrada pode pedir a retirada de anúncios).

- **Como consultar:** base pública pePI, `https://busca.inpi.gov.br/pePI/` (sem login: "Consultar por: Titular" ou "Marca";
  o detalhe do processo traz a especificação deferida e a excluída, datas e despachos). A busca na internet não acha os
  processos; foi preciso abrir a base no navegador.
- **Marca DELTA (Delta Electronics, fabricante de CLP, IHM, inversor), consultada em 15/11/2026 (dados do INPI até
  10/11/2026):**
  - **Processo 934836183, DELTA (mista), titular DELTA ELECTRONICS BRASIL LTDA. (CNPJ 28.738.080/0001-04), classe NCL(12) 09,
    REGISTRO EM VIGOR**: depósito 03/06/2024, concessão 24/02/2026, vigência até 24/02/2036. A lista deferida cita
    **"controlador lógico programável (CLP)"**, interface homem máquina, inversor de frequência, servo drive, fonte AC/DC,
    nobreak, controlador de temperatura, medidores elétricos, sensores (indutivo, óptico, pressão, fluxo), computador
    industrial, conversor de comunicação e controle de máquinas CNC. Excluído: servo motor.
  - Processo 914876511, DELTA (mista), titular DELTA ELECTRONICS, INC. (Taiwan), classe 09, em vigor até 05/10/2031, mas a
    lista deferida não tem automação (robôs de laboratório, monitores AR/VR, raios-X, scanner, câmeras industriais). Foi
    indeferido por imitar DELTA PT (912346540) e DELTA STAR (821285254) e deferido no recurso.
  - Também em vigor: 840274220 (DELTA ELECTRONICS INC., classe 12). Os pedidos nas classes 07, 10, 11, 37, 39 e 42
    (da matriz e da Delta Brasil) estão indeferidos ou aguardando recurso.
  - Para a 4hobby: vender Delta original com o nome é normal; anunciar compatível ou paralelo como "Delta" fere o registro e
    pode ser derrubado pela Delta no ML.

### Mercados (coleta de concorrentes e fornecedores)

Bloco que lê sites de terceiros. **Não tem vínculo com o catálogo próprio** — nada aqui
lê ou escreve `Produto`, por decisão explícita do dono. **Uma exceção que não é `Produto`:**
desde 18/09/2026 `salvarFonte` também grava o `Fornecedor` ou `Concorrente` da fonte em
Cadastros (ver "Cadastros", abaixo).

**Duas etapas que não se misturam** — combinado com o dono em 28/08/2026, depois de uma
tentativa de coletar os 20 produtos direto do teste:

1. **"Testar fonte" só valida, não coleta.** É o campo que responde "dá para ler este
   site?". Amostra pequena (3 produtos, teto de 25 páginas), **nada é gravado — nem em
   JSON nem no banco**. Verificar HTTP 200 não responderia nada — toda loja devolve 200 na
   home; o que decide é conseguir normalizar produto com nome, endereço e preço.
2. **A coleta de verdade só começa depois que a fonte é salva.** São os ~20 produtos por
   concorrente ou fornecedor. Nunca disparar coleta a partir da tela de teste: são
   momentos diferentes do fluxo, e juntá-los já foi erro cometido uma vez.

**A coleta grava no Postgres** — desde 15/09/2026, a pedido do dono ("não vamos mais usar
JSON"). Até ali gravava em `dados/coleta/<domínio>/produtos.json`; os 7 arquivos foram
carregados por `scripts/migrar-coleta-json.js` (2.471 produtos, contagem conferida fonte a
fonte) e guardados em `dados/backup/coleta-json-20260915/`.

- **Quanto se colhe: TUDO, de todas as fontes** — decidido pelo dono em 15/09/2026, no fim da
  sessão (antes eram 20 por concorrente). `TETO_POR_FONTE` e `ORCAMENTO_PAGINAS` (20.000, em
  `coletar.js`) não são cota: são freio para a loja gigante não prender o worker. Quem
  encostar no freio aparece na tela com "produtos no site" maior que o coletado.
- **Custo disso, medido nos números das fontes de hoje:** cada produto exige abrir a página
  dele, a 1 requisição a cada 2 s por domínio — a Smartkits (3.780) leva ~2 h, a Casa da
  Robótica (2.294) ~1,3 h. **Eletrogate e Impacto CNC pedem 10 s entre visitas**: 500
  produtos já são ~1,4 h cada. A varredura completa das oito fontes é trabalho de uma noite,
  e desde 16/09/2026 corre com **3 lojas ao mesmo tempo** (ver "Worker da coleta").
- **O botão "Atualizar dados" enfileira**, não executa: varrer seis lojas passa de dez
  minutos, o que não cabe numa requisição HTTP e morreria no primeiro hot reload. Quem
  executa é o `scripts/worker.js` (`npm run worker`): `varrerFonte` → `colherProdutos` ou
  `reprocessarArquivos` → `gravarColeta` (`banco.js`).
- **O mesmo `colher.js` do "Testar fonte".** Era aqui que as duas trilhas divergiam: a tela
  mostrava o que o normalizador completo extraía e a gravação guardava o que um extrator
  antigo entendia. O caminho antigo do banco (`gravar.js`, `coletarUrl`, `conferirSite`, a
  tabela `PaginaColetada`) foi **removido**: gravava o formato do extrator antigo e exigia
  URL, que os 1.911 da Fortek não têm.
- **`ProdutoColetado` espelha o produto de `normalizar.js`**, e `linha.js` converte nos dois
  sentidos. A conversão tem que **voltar igual**: conciliar lê do banco e grava de novo, e
  assinatura diferente reescreveria a lista inteira a cada envio.
- **O JSONB reordena as chaves.** `origens` e `seo` voltam do Postgres em outra ordem, e com
  `JSON.stringify` comum o mesmo produto dava outra assinatura. A assinatura usa chaves
  ordenadas; a ordem dos ITENS continua valendo, porque a ficha é ordenada.
- **A chave é `fonteId + chave`**: `codigo:` quando há código (não `N/A`), senão `url:`,
  senão `nome:` normalizado. A Usinainfo publica o mesmo produto (09109, id 6072) por dois
  endereços; pelo código, é um só — por isso 20 no JSON viraram 19 no banco.
- **Só escreve o que mudou.** Sem mudança de conteúdo, só `vistoEm` avança, num
  `updateMany`. A série (`PrecoHistorico`) ganha linha quando **preço normal, promocional,
  de reserva ou status de estoque** mudam — a quantidade fica de fora, senão todo
  reprocessamento da Fortek viraria mudança. O detalhe mostra como anterior o **último
  preço diferente**, e não a penúltima linha, que pode ser só mudança de estoque.
- **Produto de site que some da amostra não é apagado** — fica com o `vistoEm` antigo.
  Ficar fora de 20 não prova que saiu do ar, e o histórico de preço dele continua valendo.
- **A tabela mostra TODOS os produtos do banco** (pedido do dono em 07/10/2026: "não quero que esconda nenhum
  produto"). De 15/09 a 07/10/2026 ela mostrava só a última coleta de cada fonte, para não misturar preço de hoje
  com preço antigo. O efeito colateral foi esconder sem aviso tudo o que uma varredura deixava de ver: o
  ESP32-S3-WROOM-1 da Usinainfo estava no banco e sumiu da lista e da lupa, junto de outros 106 produtos dela
  (a causa do sumiço era a paginação; ver "A navegação segue a paginação").
  - **O que a última varredura da loja não viu vem marcado:** `naoVistoDesde` é o `vistoEm` do produto quando ele é
    anterior ao `ultimaColetaEm` da fonte. A coluna "Atualizado" do Scraper e a lupa mostram "Não visto desde
    dd/mm/aa", em âmbar. Loja que nunca fechou varredura não marca nada.
  - **Os não vistos vão por último em qualquer ordenação** da tela (`foraDaUltima` em `listarProdutos`), para o
    preço antigo não ficar no meio dos de hoje.
  - `produtosParaLista` e `listarProdutos` fazem a mesma coisa (a lupa e o Scraper). O `incluirIds` (concorrentes
    ligados) ficou sem efeito, porque todos já vêm.
  - **Custo:** a tela passou a contar 70.442 produtos; a lupa e as indicações dos vínculos leem esse acervo
    inteiro na memória a cada busca.
- **BUSCA AMPLA** (pedido do dono em 09/10/2026), botão **"Pesquisa profunda"** (nome pedido pelo dono no mesmo dia;
  `BotaoBuscaAmpla.jsx`, `?ampla=1` na URL) ao lado do campo de busca do **Scraper** e de **Produtos**. **Sempre
  começa desligado:** abrir ou recarregar a tela com `?ampla=1` (link salvo, F5) desliga; continua ligado só nas
  navegações de dentro da tela (outra busca, outra página da lista), por uma variável do módulo do botão. Ligado, procura também no texto, e cada linha achada
  só no texto ganha o selo "achado na descrição / na ficha técnica / no SEO / na categoria" (Produtos: "na
  descrição / no NCM / na homologação / na localização"). Todas as palavras continuam exigidas.
  - **Índice sobre EXPRESSÃO, sem coluna nova** (migration `20261009_busca_ampla`): três índices de trigramas
    sobre "fórmulas" que juntam os campos sem acento e em minúsculas (`EXPRESSAO_AMPLA_COLETADO`,
    `EXPRESSAO_BUSCA_PRODUTO`, `EXPRESSAO_AMPLA_PRODUTO` em `src/lib/buscaAmpla.js`). O banco monta o índice
    para todos ao criar e o mantém sozinho em toda gravação. **A busca tem de repetir a expressão EXATAMENTE**,
    senão o Postgres lê a tabela inteira: o SQL da migration foi GERADO das constantes, e o `teste:coleta` confere.
    Só funções imutáveis (`lower`, `translate`, `||`, `->>`, `jsonb_path_query_array`); `unaccent` e `concat`
    não servem em índice. A ficha entra pelos nomes e valores, não pelo JSON inteiro.
  - **Medido em 09/10/2026 (PC, 70.513 coletados):** índices de 56 MB (coletado), 1,4 MB e 0,5 MB (Produto);
    banco de 331 para 389 MB; criação em menos de 1 min. "atmega328" no Scraper: 275 achados (127 pelo nome)
    em ~200 ms; sem índice, só a descrição levava 1,4 s.
  - **Scraper:** os achados pelo NOME vêm primeiro em qualquer ordenação; o selo lê o texto só das linhas da página.
  - **Também acha pelo NOME DA FONTE** (pedido do dono em 11/10/2026): digitar "4hobby" traz todos os produtos da 4hobby.
    Cada palavra da busca vale se está no texto OU no nome de uma fonte da aba (`ouNaFonte` em `listarProdutos`: um
    `OR "fonteId" IN (...)` com os ids já resolvidos, então o índice de trigramas segue valendo; `todasAsPalavrasOuTambem`
    em `buscaAmpla.js`). Vale só com a Pesquisa profunda ligada, e só para as fontes da aba aberta. A palavra achada só
    pelo nome da fonte não ganha selo (a loja já está na linha) e conta como "achado pelo nome" na ordem. Medido no PC:
    "4hobby" ~1,8 s em modo de desenvolvimento (703 achados), igual a outras buscas profundas.
  - **Produtos:** a busca NORMAL também passou a usar índice (todas as palavras, em qualquer ordem, no nome,
    código, marca, modelo e EAN; antes era o texto inteiro, só em nome e código). O índice devolve os ids; ordem e
    página continuam no Prisma, então Produtos não põe "pelo nome primeiro".
  - **Produtos, Pesquisa profunda pelos VÍNCULOS** (pedido do dono em 20/10/2026, opção 2: "patola" tem de trazer os
    produtos do fornecedor Patola): cada palavra vale também se estiver no **nome do fornecedor vinculado**, no **código
    e na descrição do produto nesse fornecedor**, no **fornecedor em rascunho do Bling** (nome, código, descrição) ou na
    **loja do concorrente** (a do produto coletado ou a digitada à mão). É um `OR id IN (subconsulta)` ao lado da
    expressão do índice (`palavraNosVinculos` em `buscaAmpla.js`, pelo `todasAsPalavrasOuTambem` do Scraper); a busca
    normal não muda. Selo "achado no fornecedor" / "achado no concorrente" (a lista lê as lojas dos concorrentes só com a
    Pesquisa profunda ligada). Medido no PC: "patola" acha 9 produtos (todos pelo rascunho do Bling: a Patola não está
    cadastrada como fornecedor) em ~0,5 s.
  - **Voltar do produto para a lista como ela estava** (pedido do dono em 20/10/2026): a lista guarda o próprio endereço
    (pesquisa, página, ordem, Pesquisa profunda) no `sessionStorage` da aba, e o Cancelar, o Salvar e a seta do cadastro
    voltam para ele (`lib/ultimaListaDeProdutos.js`, `components/produtos/ListaDeProdutosNaAba.jsx`, prop `voltar` do
    `PageHeader`). Fechar a aba esquece. Teste `npm run teste:navegacao`.
  - Migration feita à mão: o próximo `migrate diff` vai propor apagar esses três índices. Tirar essas linhas.
- **O saldo anterior fica guardado** (`quantidadeAnterior`, `quantidadeAnteriorEm`), pedido do
  dono em 15/09/2026 para montar depois o histórico de venda: com os dois números e as duas
  datas dá para dizer quanto saiu entre uma varredura e outra. **São dois campos porque um
  só não serve** — "de 20 para 10" não diz se foi numa semana ou em seis meses. Só muda
  quando a quantidade muda, e **saldo não informado não apaga o anterior**: produto fora da
  lista do fornecedor fica sem saldo, e isso não é uma quantidade nova. O histórico em si
  **ainda não existe** — por enquanto só se guarda o par.
- **Ausente guarda a data da PRIMEIRA lista em que faltou.** A conciliação carimba a data da
  lista atual; `gravarColeta` mantém a guardada, senão um produto fora há dois meses
  pareceria ausente desde a semana passada.
- **A última coleta mora na fonte** (`ultimaColetaEm`, `ultimaColetaOrigem`,
  `ultimaColetaTotal`, `ultimaColetaDuracaoMs`, `ultimaColetaResumo`), escrita por quem
  grava. A trava de queda compara com `ultimaColetaOrigem`.
- **A lista enviada também**: `listaArquivos` e `listaEnviadaEm` substituíram o
  `manifesto.json`. Os **originais** (HTML, planilha) continuam em
  `dados/coleta/<domínio>/arquivos/` — não são JSON, e é deles que se reprocessa.
- **A lista da tela é leve**: `produtosParaLista` traz tudo sem galeria, descrição nem
  ficha, e filtra em memória; a miniatura (base64, na Fortek) vem só para as 100 da página.
- **Json nulo no Prisma é `Prisma.DbNull`.** `null` puro num campo `Json?` é recusado.
- **A fonte nasce pausada**, com `proximaVarreduraEm` a 100 anos: salvar um cadastro não
  pode disparar varredura sozinho. Fonte pausada dá recado dizendo para usar "Retomar".
- **(DESATUALIZADO: desde 23/09/2026 a coleta é MANUAL — migration `20260923_coleta_manual`,
  `enfileirarVencidas` devolve 0 — e o ciclo descrito abaixo não roda.)** O ciclo automático estava
  LIGADO, e desde 16/09/2026 era de 30 dias (`intervaloHoras` = 720,
  migration `20260916_intervalo_30_dias`). Era de 24 h, mas com o catálogo inteiro de cada loja
  uma varredura leva horas (Eletrogate: 8.783 páginas a 10 s cada) e emendava na seguinte.
  Fonte ativa cuja `proximaVarreduraEm` venceu é enfileirada pelo worker a cada volta
  (`enfileirarVencidas`), sem clique. A migration levou a próxima varredura das fontes já
  varridas para 30 dias depois da última. As que estavam na fila rodam uma vez e ganham a data
  nova no fim.
- **Fornecedor com lista e site (Nightech) navega o site sem gravar em lotes**: a trava de queda
  precisa da lista inteira, mesclada.
- **O teto da tabela subiu de 100 para 300.** A data é da **coleta inteira**, não de cada
  produto, então a ordenação agrupa por fonte e um teto apertado corta a fonte mais antiga
  **por completo**: com 100, a Casa da Robótica sumia da tela inteira tendo 20 produtos
  coletados. Com a Fortek e a Nightech em disco o teto passou a ser atingido de verdade, e
  foi substituído pela paginação (item seguinte).
- **A tela filtra, ordena, conta e pagina NO BANCO** (`listarProdutos`, 17/09/2026). Antes lia a
  lista inteira e fazia tudo em memória: com 2 mil produtos passava, com **35.226** eram **20 MB
  montados em 2,3 s a cada clique** — marcar fonte, trocar de aba, limpar filtro. Hoje o Postgres
  devolve as 100 linhas e as contagens, e a tela responde em 350–900 ms.
  - **SQL cru** porque a ordenação não cabe no Prisma: o preço que ordena é `COALESCE(normal,
    promocional)` (era o contrário até 19/09/2026, ver "Preço: sempre o NORMAL" em Convenções) com
    os sem preço no fim, e a ordem padrão põe o disponível na frente.
  - **Cada contagem é uma varredura da tabela**, então só se conta o que não dá para somar: o total
    filtrado sai da contagem por fonte, e o acervo inteiro só vira consulta quando há aba ou busca.
  - **Índice de trigramas** (`pg_trgm`, migration `20260917_busca_trigrama`): a busca é
    `LIKE '%palavra%'`, que índice comum não atende. Caiu de **600 ms para 15 ms**.
- **A gravação lê só as chaves DO LOTE, não a fonte inteira** (17/09/2026). `gravarColeta` buscava
  todos os produtos da fonte a cada lote, e a varredura grava de 10 em 10: na Mamute, **17.153 linhas
  relidas a cada dez produtos**, por horas. Era a causa de a tela ficar lenta durante qualquer
  varredura.
- **Modo de desenvolvimento custa 2 a 4 vezes mais que o de produção.** Medido nas mesmas telas:
  1,2–2,3 s no `next dev` contra 0,4–1,2 s no build. O sistema roda em `npm run dev` por causa do
  `--experimental-https` (o OAuth do ML exige HTTPS), e `next start` não tem esse recurso — trocar
  exigiria um proxy TLS na frente.
- **A lista é paginada, 100 por página.** O teto de 300 não cortava linhas: cortava o
  acervo — com 2.469 produtos, **88% eram inalcançáveis** e o rodapé mandava "refinar a
  busca" para ver o que já estava coletado. Navegação em setas (`«  ‹  [n]  ›  »`), no topo
  e no rodapé; a de cima é compacta porque medido: filtros ocupam 772px e a barra completa
  455px, e não cabem em 1165px.
- **Trocar filtro ou busca zera a página.** Quem está na página 12 e filtra uma fonte de 40
  produtos cairia numa página que não existe mais e veria tabela vazia — parecendo que o
  filtro não achou nada. Além disso a página vinda da URL é **grampeada** ao intervalo
  válido, porque link antigo e varredura que encolhe a lista produzem o mesmo efeito.
- **O filtro de fontes aceita VÁRIAS**, por caixa de marcação (`?fonte=A&fonte=B`). Começou
  como `<select>` de escolha única, e comparar Fortek com Nightech — que é o trabalho —
  exigia carregar a tela duas vezes. Parâmetro repetido, nunca lista separada por vírgula:
  "Casa da Robótica - Varejo" já mostra que pontuação em nome de loja é normal. **Nenhuma
  marcada quer dizer todas**, e "Todas" limpa a escolha em vez de marcar as sete — marcar
  todas prenderia o filtro ao conjunto de hoje, e a fonte cadastrada amanhã ficaria de fora
  sem ninguém perceber.
- **Caixa de busca dentro da lista de fontes** (pedido do dono em 11/10/2026): ao lado de "Todas as fontes", no topo
  da lista, uma caixa pequena filtra as fontes pelo nome enquanto se digita (sem caixa nem acento: "robotica" acha
  "Casa da Robótica"). Só esconde linhas da lista, não desmarca nada, e zera a cada abertura (`procura` em
  `FiltroFontes.jsx`).
- **O filtro lista TODAS as fontes cadastradas da aba**, com 0 na que ainda não tem produto (pedido do dono em
  09/10/2026: a Oceantech, recém-cadastrada, sumia do seletor e parecia não existir). Até ali só entrava fonte com
  produto gravado (`contagemPorFonte` em `listarProdutos`).
- **`IN_STOCK` e `AVAILABLE` são o mesmo fato com dois nomes**: os leitores de arquivo
  gravam o primeiro, o raspador de site o segundo. A tela só conhecia `AVAILABLE`, e os
  **1.592 produtos em estoque da Fortek não mostravam linha nenhuma** — nem disponível, nem
  esgotado. Quem interpreta status tem que aceitar os dois.
- **Na lista, produto de fornecedor mostra o preço COM imposto em destaque.** O
  distribuidor cobra por fora — a Benser escreve *"Preço unit. sem IPI"* — então os R$ 44,90
  não são o que se paga; embaixo vem R$ 47,82 com o rótulo `IPI 6.5%`. Sem dizer **quais**
  impostos entraram, o número não tem como ser conferido.
- **Sem endereço não há link, e havia um que não levava a lugar nenhum.** O `<a>` era
  montado sempre; com `url` nulo o href sumia e sobrava texto azul convidando ao clique. São
  os 1.911 da Fortek, que vieram de arquivo de portal atrás de login — não existe página
  pública, e isso não é defeito de coleta. A tela diz a razão.
- A **ficha técnica** no painel é lista ordenada, igual à prévia — linha sem rótulo aparece
  com marcador, nunca com nome inventado. O campo `atributos` (objeto) era do caminho do
  banco.
- O bloco foi fundido na **`main`** em 18/09/2026 (avanço simples, commit `73d813f`, 16 commits).
  A branch `bloco-mercados` continua existindo, mas **não recebe mais trabalho**.

### Rodada semanal de 20/10/2026: as quedas do worker, as listagens do Magento e a fila (22/10/2026)

O relatório semanal de 20/10/2026 saiu com 5 lojas em erro ("o worker parou de dar sinal": A2, Curto Circuito, Eletropecas,
Mamute e Smartkits), a Santana com HTTP 520, e a tela Fontes com "produtos no site" diferente do coletado. Pedido do dono:
analisar, corrigir e acelerar "sempre preferindo qualidade e precisão". O que foi medido no log e no banco da VPS:

- **O worker caiu 6 vezes por `JavaScript heap out of memory`** (~765 MB de heap). O `mem_limit: 1536m` do compose vale
  para `app`, `worker` e `db`, e o Node deduz dali um teto de heap de ~864 MB. Cada queda derruba as 5 varreduras em
  paralelo e **gasta uma tentativa de cada job** (`recolherLargados`); a Mamute falhava assim desde 09/10 (por isso o
  "10.000" dela nunca foi substituído; a última varredura boa foi 04/10, 18.355 em 13h20). Duas causas de memória:
  - **`colherProdutos` retinha TODOS os produtos** em `encontrados` até o fim (a Mamute, 18 mil × 3-5 KB = ~52 MB;
    Smartkits 19 MB, Saravati 16 MB, medidos no PC), embora a varredura já gravasse em lotes pelo `aoGuardar` e só
    usasse `colheita.produtos.length`. Agora `reterProdutos: false` (só em `varrerFonte`) guarda `{url, code}`; o
    "Testar fonte" e o fornecedor com lista continuam com tudo.
  - **A fila da Curto Circuito explodia** (abaixo).
  - **Compose:** o `worker` ganhou `mem_limit: 2560m` e `NODE_OPTIONS=--max-old-space-size=2048` (a VPS tem 7,9 GB,
    5,9 livres); o `environment` do `x-rise` não é herdado campo a campo pelo `<<`, por isso o `TZ` está repetido no
    bloco. O log do worker mostra a memória no fim de cada varredura e de hora em hora (`memoriaEmUso`).
- **Curto Circuito (Magento 2): 6.257 das 7.263 linhas eram páginas de CATEGORIA gravadas como produto** (nome "Módulos",
  "Componentes Eletrônicos"..., código N/A, o MAIOR preço dos cards; o relatório listava "Módulos · R$ 25,20" como
  produto novo). Duas causas, as duas gerais:
  - **`linksDe` não decodificava entidades do `href`**: `?p=2&amp;cat=5` virava o parâmetro `amp;cat` (`?p=2&amp%3Bcat=5`),
    a loja respondia a vitrine inteira e cada página dessas gerava outras iguais (1.722 páginas em 19/09, 4.051 em
    21/09, crescendo até 22/10). Agora o `href` passa por `decodificar`, `parametroRuim` recusa parâmetro que começa
    por `amp;` e os filtros do Magento (`cat`, `price`, `manufacturer`, `brand`, `rating`, `product_list_*`).
  - **A categoria do Magento tem cara de produto**: og:type `product.group` e um `Product` em JSON-LD por card, e o
    `doOpenGraph` aceitava (`/product|item/`). `ehListagemDoMagento` (`src/lib/coleta/magento.js`: body
    `catalog-category-view`/`page-products`/`catalogsearch-result-index` sem `catalog-product-view`, ou og:type
    `product.group`) desvia em `normalizarPagina` e em `extrairProduto`. Vale para toda loja Magento (Saravati, Mamute).
  - **As 6.257 linhas continuam no banco da VPS** (com 6.378 `PrecoHistorico` e 11.872 `FotoMensalColeta`; 0 vínculos):
    `scripts/limpar-listagens-coletadas.js --simular` conta, `--confirmo` apaga. **Só com o OK do dono.**
- **Santana (portal Add Suite): HTTP 520 duas vezes e um pedido sem resposta em 2 min derrubavam a varredura inteira**,
  que não retoma (a paginação do portal repete). `pedir()` repete o MESMO pedido até 3 vezes (esperas de 2 e 4 min, dentro
  dos 10 min do vigia) em timeout, falha de rede ou HTTP 500/502/503/504/520-524; `ECONNRESET` continua fatal (é o
  sinal de bloqueio).
- **Ordem da fila:** `fontesDaRodada` ordenava por nome, e a Mamute (13 h) só começou à 01:23, depois de lojas de minutos:
  a rodada dura o tempo da mais longa mais o que veio antes. Agora as fontes vão por `ultimaColetaDuracaoMs desc` (sem
  duração por último), e `enfileirar` grava `criadoEm` crescendo 1 ms por fonte (num `createMany` todas teriam o mesmo
  instante e `pegarProximoJob` lê por `criadoEm`). Com 5 em paralelo, o piso da rodada é a Mamute: ~10-13 h a 2 s/página.
- **Divergências "no site" × coletado, medidas:** Smartkits 3.790 no catálogo Tray (a tela guardava 3.807 de uma leitura
  anterior) contra 3.717 linhas: **79 itens `available: 0` cujo endereço redireciona (302) para a página "não encontrado"**
  (a loja conta e não publica) e 2 produtos novos ainda não varridos; Casa da Robótica 2.305 ids no catálogo contra 2.295:
  ids que a loja conta e não publica ou código repetido; Mamute "10.000" é o número do cadastro (varredura nunca fechou
  desde 04/10); Usinainfo "—" é por desenho (sitemap só de rotas de busca). As 1.428 mudanças de preço da Usinainfo são
  reais (+4,7%). A rodada "2026-10-20" (terça) não veio do relógio de sábado: foi disparada à mão; o próximo sábado abre
  normal.
- **Testes:** `teste:extracao` ganhou 11 asserções (`parametroRuim` do Magento e do `amp;`, `linksDe` decodificando,
  `ehListagemDoMagento` e a categoria/produto em `normalizarPagina` e `extrairProduto`).

### Fotos mensais de preço e estoque (30/09/2026)

Pedido do dono: guardar **12 meses** de preço e estoque de fornecedores, concorrentes e dos produtos
da loja, para análise futura. **Todo dia 14** o worker copia o que está no banco para duas tabelas
novas (migration `20260930_fotos_mensais`), em `src/lib/coleta/fotos.js`.

- **Por que o dia 14 e não o 15:** a varredura leva mais de um dia (o Eletrogate sozinho passa de 20 h)
  e, no meio dela, o banco mistura lojas novas com antigas. No dia 14 todas as fontes já fecharam o
  ciclo anterior. Consequência: a foto do dia 14 traz o **estoque do ciclo anterior**, com cerca de 30
  dias — por isso cada linha guarda `lidoEm`, a data em que o número foi de fato lido.
- **`FotoMensalColeta`** (fornecedor e concorrente), uma linha por produto por mês:
  - **Preço:** fornecedor guarda o **com impostos** (o que se paga), e o normal na falta dele;
    concorrente guarda o **normal**. O promocional só entra quando a loja não publicou o normal
    (`normal ?? promocional`, a regra do sistema), e `tipoPreco` (`NORMAL`, `COM_IMPOSTOS`,
    `PROMOCIONAL`) diz qual foi, para a série não misturar "com IPI" e "sem IPI".
  - **Estoque:** `quantidade` e `aChegar` (nunca somados) e `estoqueStatus`. **Nulo é "a fonte não
    informa"** — a maioria dos concorrentes só diz "disponível" —, nunca 0. `ausente` marca o produto
    que saiu da lista do fornecedor.
  - **Quem entra:** todo produto de fornecedor (a lista é regravada inteira) e o de concorrente **visto
    desde a foto anterior**; sem foto anterior, os vistos nos últimos 45 dias. Sem isso, amostras
    antigas (a Usinainfo traz 19 produtos diferentes a cada varredura) entrariam como se fossem do mês.
- **`FotoMensalProduto`** (produtos da loja): `precoVenda`, `custo`, `estoque` e `canais` (onde tem
  anúncio). **O estoque é o da importação do Bling, não o do dia** — o dono escolheu "fotografar o que
  está no banco" em vez de reler o Bling antes de cada foto, e nada atualiza `Produto.estoque` depois
  da importação. `produtoAtualizadoEm` mostra o quão velho é o número. O custo sai, nesta ordem, do
  fornecedor padrão confirmado, do rascunho do Bling (`fornecedorRascunho.precoCusto`) e do cadastro;
  `custoOrigem` diz qual.
- **Preço por canal NÃO existe no banco:** os três conectores leem `Produto.precoVenda` (o dono pediu
  "de cada canal — Mercado Livre e Loja Integrada"). A foto guarda o preço de venda único e a lista de
  canais com anúncio; quando houver preço por canal, é nessa lista que ele entra.
- **Sem chave estrangeira, de propósito:** com `onDelete: Cascade`, apagar uma fonte levaria o histórico
  dela. A foto copia fonte, código e nome, e sobrevive à exclusão da fonte e do produto (testado).
- **Idempotente e com recuperação:** uma foto por mês e por tabela (chave única produto + mês). O
  worker confere de hora em hora; se ficou desligado no dia 14, a foto sai na primeira volta depois de
  ligar, em qualquer dia a partir do 14. `npm run foto:mensal` faz o mesmo na mão.
- **Fuso:** o dia 14 e o mês são os de **São Paulo** (perto da meia-noite o UTC já é o dia seguinte), o
  `mes` vai para o SQL como texto `2026-09-01` (um `Date` cairia no fim do mês anterior no fuso do
  Postgres) e `tiradaEm` é gravado em UTC explicitamente.
- **Volume medido em 30/09/2026:** cerca de 61 mil linhas de coleta e 1.314 da loja por foto (~730 mil
  por ano).
- **A varredura NÃO é agendada:** desde 23/09/2026 a coleta é **manual** (migration
  `20260923_coleta_manual`; `enfileirarVencidas` devolve 0). O "dia 15" é a rotina do operador, e a foto
  do dia 14 funciona igual com a varredura manual ou automática.
- **Em aberto:** retenção. Nada apaga foto antiga (guarda tudo); se o dono quiser cortar em 12 meses, é
  um `deleteMany` no fim de `tirarFotoMensal`. O backup segue guardando só os 4 mais recentes (~1 mês);
  para o histórico sobreviver a um disco perdido, falta um backup mensal com retenção maior.
- **Depois de mudar `fotos.js` ou o worker, reiniciar o worker** (`npm run worker:parar` e `npm run worker`).

### Worker da coleta — reescrito em 16/09/2026

Um dia inteiro de defeitos no mesmo lugar levou à reescrita:
- job "em andamento" por horas sem ninguém varrendo;
- dois workers disputando a fila;
- worker preso para sempre;
- loja que falhava voltando à fila na hora.

A raiz era uma só: **a vida de um job era deduzida do andamento dele** (`atualizadoEm`), e as
duas coisas não são a mesma.

**Como rodar.**
- `npm run worker` sobe o **supervisor** (`scripts/worker.js`), que sobe o worker
  (`scripts/worker-processo.js`) e o religa quando cai, com espera de 5 s a 2 min.
- **Não use mais laço de shell** (`until npm run worker; do ...`). Ele sobrevivia à sessão e
  religou um worker enquanto outro rodava.
- **Log em arquivo:** `dados/logs/worker-AAAA-MM-DD.log`. Quando uma varredura "para", é lá
  que se vê por quê.
- **Para parar:** Ctrl+C no terminal dele, ou `npm run worker:parar` de qualquer lugar (pedido
  por arquivo, `dados/worker.parar`). Os dois devolvem as varreduras à fila **sem gastar
  tentativa**, gravam o lote aberto e encerram em ~1 s. O supervisor sai junto, sem religar.
- **Matar o processo (`taskkill /F`) não é parar.** No Windows o Node põe o filho num *job
  object* que o mata junto com o pai, sem aviso (medido: até filho sem canal nenhum morre). Os
  jobs ficam `PROCESSANDO` e o próximo worker os recolhe **na partida**, gastando uma
  tentativa.

**Três sinais, cada um com uma pergunta** (`src/lib/coleta/fila.js`):

| Sinal | Pergunta | Como |
| --- | --- | --- |
| `WorkerColeta.sinalEm` | o processo está vivo? | relógio, a cada 15 s (`SINAL_MS`) |
| `Job.sinalEm` + `workerId` | o dono ainda cuida do job? | relógio, a cada 15 s; sem sinal há 2 min = largado |
| última resposta do site (`ultimaRespostaDe`) | a varredura anda? | o vigia cancela após 10 min sem resposta |

Loja lenta não parece worker morto (o sinal é por relógio), e varredura travada não parece
viva (o vigia olha a atividade).

**O vigia olha a última RESPOSTA do site, e não o andamento em produtos.** O andamento só
aparece nos laços de página. A leitura de catálogo e sitemap vem antes e passou de 2 min na
Smartkits; numa loja com 10 s entre visitas passaria dos 10 min, e o vigia cancelaria uma
varredura legítima. Toda requisição termina em até 20 s, com sucesso ou erro, então varredura
viva responde a cada poucos segundos em qualquer fase.

**Três garantias que o banco dá**, em vez de o código conferir antes de agir:
- **Um worker por vez:** `pg_try_advisory_lock` numa conexão própria. A trava morre com a
  conexão, então processo morto nunca a deixa presa. O segundo worker sai com código 3, e o
  supervisor não insiste.
- **Um job aberto por fonte:** índice único parcial `Job_fonte_aberta` (só `PENDENTE` e
  `PROCESSANDO`), migration `20260916_worker_paralelo`. O Prisma não descreve índice parcial,
  então ele mora só no SQL. `enfileirar` usa `createMany({ skipDuplicates })`, e o botão e o
  ciclo de 30 dias podem enfileirar no mesmo instante.
- **Um dono por job:** `pegarProximoJob` é um `UPDATE ... WHERE id = (SELECT ... FOR UPDATE
  SKIP LOCKED)`. Antes era "achar, depois marcar", e dois workers pegavam o mesmo job.

**5 lojas em paralelo** (`COLETA_PARALELO`, padrão 5, pedido do dono; eram 3 no mesmo dia).
Cada domínio tem a própria fila de ritmo (`buscar.js`), então paralelo não aperta site nenhum.
É um worker com cinco varreduras, e não cinco workers, porque a varredura é espera de rede, não
CPU.

**A coleta NÃO usa `fetch`** (`src/lib/coleta/http.js`, sobre `node:http`/`node:https`). O
`fetch` do Node é o `undici`, e ele derruba o **processo inteiro** com
`AssertionError: assert(!this.paused)` em `Parser.finish`, seguido de abort do libuv.
- **Quando acontece:** o site responde com `Connection: close` e sem tamanho declarado, e fecha
  a conexão no instante em que o leitor do corpo está pausado por contrapressão. Nenhum
  try/catch alcança.
- **Quanto custou:** derrubou o worker 4 vezes em 16/09/2026, e 3 delas vieram em 13 min com
  três lojas em paralelo.
- **Reprodução:** 12 conexões simultâneas lendo com pequenas pausas
  (`dados/diag/repro4.mjs`, descartável). Cai no undici 7.29.0 do Node 24 **e** no 8.10.2, o
  mais novo, então atualizar não resolve. O cliente nativo passou 3×1.500 requisições no mesmo
  teste.
- **O que `obter` refaz à mão:** segue redirecionamento (recusa outro domínio em página, aceita
  em sitemap), descompacta gzip/deflate/br, aplica o teto de tempo até o último byte e o teto de
  tamanho, e sempre consome ou descarta o corpo.
- **Resto do sistema:** fora da coleta (integrações, IA, imagens) o `fetch` continua. Lá ele
  roda no servidor do site, e não no worker.

**Retomada: a varredura continua de onde parou** (pedido do dono em 16/09/2026).
- **Como funciona:** o job guarda `payload.inicioDaColeta`, gravado ao começar e mantido em
  queda, encerramento e recolhimento. A tentativa seguinte passa a data a `varrerFonte`, que
  busca os endereços gravados pelos lotes desde então (`enderecosGravadosDesde`).
  `colherProdutos({ jaColetadas })` não reabre essas páginas e as conta como `retomados`, no
  catálogo, no sitemap e na navegação (`rastrear({ pular })`, que não segue os links delas).
- **Fechamento:** a coleta fecha com a data da primeira tentativa e o total inclui os
  retomados.
- **Perda máxima numa queda:** o lote aberto, até 9 produtos.
- **Validade:** 3 dias (`RETOMADA_VALE_MS`). Depois disso o preço gravado envelheceu, e a
  varredura começa de novo.
- **Fornecedor com lista (Nightech) não retoma:** a trava de queda precisa da lista inteira.
- **Cada endereço é tratado uma vez por colheita** (`tratados` em `colher.js`, 16/09/2026).
  Catálogo, sitemap e navegação listam os mesmos produtos, e cada fase refazia a anterior.
  - **Retomados em dobro:** na Smartkits a tela mostrou 7.249 retomados para 3.625 gravados.
  - **Produtos reabertos:** os 3.780 itens do catálogo eram abertos de novo pelo sitemap, antes
    mesmo da retomada existir.
- **Catálogo completo encerra a colheita:** a loja declara o total e todos os itens foram
  lidos, então sitemap e navegação não rodam. Antes, a navegação ia até o teto de 20.000
  páginas atrás de produto que o catálogo já tinha dado; a tela marcava 564 s/produto. Com a
  correção, a Smartkits fechou em 8 min (157 páginas).
- **Teste:** queda no meio de uma loja de 25 produtos; o seguinte abre só o que faltava.

**Freio de secura: 300 páginas seguidas sem produto novo encerram a navegação** (`SEM_ACHADO` em
`descobrir.js`, 17/09/2026). O teto de 20.000 páginas não bastava. O Eletrogate declara **2.033** no
catálogo público e a colheita fecha em **2.030**: por causa de três itens que a loja conta e não
publica, a navegação saiu atrás deles e passou **6h40 abrindo 6.111 páginas sem gravar nada**. Loja
com produto a achar acha bem antes disso — a Usinainfo, que só se varre por navegação, acha um a
cada duas páginas. **Retomado não zera o contador:** não custou visita e não prova que ainda há o
que achar. Quando o freio corta, a tela diz por quê ("N páginas seguidas sem produto novo"), senão
"2.030 de 2.033" pareceria varredura interrompida por erro. Testado com um corredor infinito de
categorias na loja falsa do `teste:worker`.

**A navegação segue a paginação das categorias** (`parametroRuim` em `descobrir.js`, 07/10/2026). Até então
`p=` e `page=` estavam na lista de parâmetros recusados, junto de ordenação e filtro, e **a página 2 de
categoria nenhuma era aberta**. Produto que só aparece na página 2 ou seguinte de uma categoria, sem link em
destaque ou relacionados, nunca era achado. Caso real: o ESP32-S3-WROOM-1 N8 da Usinainfo (09795) só estava
em `esp32-611?p=2`. Visto em 17/09, ele sumiu da lista porque a varredura de 04/10 não passou por ele, e
**107** dos 2.515 produtos da Usinainfo ficaram de fora dela.
- **Regra nova:** paginação é seguida quando é um número de 2 a 500 (`ULTIMA_PAGINA`). `p=1` (a própria
  página 1), número inválido, número acima de 500 ou paginação junto de ordenação, filtro, busca ou `n=`
  continuam recusados.
- **Não era o preço:** a primeira suspeita foi a página do produto indisponível sem preço ser descartada. A
  Usinainfo publica o preço no OpenGraph mesmo indisponível (R$ 69,83, `OUT_OF_STOCK`), e a página passa como
  produto válido.
- **Efeito esperado:** a varredura de site abre mais páginas (as páginas 2+ das categorias) e acha os
  produtos que só estavam ali. A primeira varredura da Usinainfo com a regra nova ainda não rodou: conferir o
  total e o tempo.

**Tentativas numa queda.** Antes, o erro fatal devolvia todo job como PENDENTE, e o log mostrou
"tentativa 4/3".
- **Erro fatal:** o job na última tentativa agora FALHA e a fonte é adiada.
- **Pegar job:** `pegarProximoJob` não pega job com tentativas esgotadas.
- **Na fila:** `fecharEsgotados` fecha os que já estavam nela.

**Tela: botão de status** ao lado de "Varredura em andamento", com o número de lojas em
varredura. Ao clicar abre a tabela: produtos, páginas, **segundos por produto** e quanto falta.
- **Segundos por produto:** o worker mede entre o primeiro e o último produto **novo** desta
  passada, sem contar descoberta nem retomados, e só com 2 ou mais produtos.
- **"Falta" e o total:** só aparecem quando o total é o catálogo de verdade. `total` igual ao
  teto (20.000) é loja que não publica quantos tem, e "falta 11h38" seria inventado.
- **Vale a pena:** mostra por que uma loja demora. A Impacto CNC dá ~18–20 s/produto (10 s de
  Crawl-delay mais as páginas de categoria no caminho); as outras, ~2 s.

**Defeitos fechados, com a causa medida:**
- **Worker preso para sempre numa página.** `buscarPagina` desligava o relógio de 20 s quando
  chegavam os cabeçalhos, e o corpo era lido **sem teto**: loja que parasse de mandar bytes
  prendia o worker sem erro e sem log. Agora o `AbortSignal.timeout` vale até o último byte (e
  para robots.txt e sitemap). Teste: página que manda cabeçalho e para.
- **Cancelar demorava até 60 s**, porque catálogo, sitemap e preço à vista não recebiam o
  sinal. Hoje `sinal` chega a `colherProdutos`, `rastrear`, `lerCatalogo`, `descobrirSitemaps`,
  `lerSitemaps`, `lerAVista` e à requisição em voo.
- **Loja que esgotava as tentativas voltava à fila na volta seguinte**: continuava "vencida".
  Agora `adiarFonte` a empurra 6 h (`ESPERA_APOS_ESGOTAR_MS`).
- **Job largado só era recolhido entre um job e outro**: a Smartkits ficou 4 h "881 de 3780"
  com o worker varrendo a Impacto CNC. `recolherLargados` roda a cada volta (5 s), esteja o
  worker ocupado ou não.
- **Erro fatal fora de qualquer `try`** (o `AssertionError` do `undici` que derrubou o worker
  na Casa da Robótica): `uncaughtException`/`unhandledRejection` devolvem os jobs e saem com
  código 1, e o supervisor religa.
- **Varredura que não responde nem ao cancelamento** (60 s de graça): o job é devolvido e o
  worker reinicia, porque a promessa viva ainda poderia escrever no banco.
- **Andamento velho na tela**: o job pego zera `total/feitas/visitadas` no próprio `UPDATE`.
- **`NOT` sobre chave ausente de JSON nunca casa** (18/09/2026): `recolherLargados` e
  `fecharEsgotados` filtravam com `NOT: { payload: { path: ["teste"], equals: true } }`. Em SQL
  isso vira `NOT (payload->'teste' = true)`, que vale **NULL** para todo job *sem* a chave — e
  NULL não passa no `WHERE`. As duas funções não achavam job real nenhum. Como o índice
  `Job_fonte_aberta` só admite um job aberto por fonte, a fonte largada por worker morto ficava
  presa em "varredura em andamento" **para sempre**: foi o que prendeu a Santana e a Eletrogate
  depois de a máquina cair sem `worker:parar`. Hoje o descarte é em JS (`ehDeTeste`, poucos jobs
  abertos por vez). `pegarProximoJob` sempre esteve certo: usa
  `COALESCE(payload->>'teste','false') <> 'true'` em SQL cru.
  Nenhum teste pegou porque **todos** passavam `fontes` — o caminho do worker de verdade
  (`fontes = null`) não era exercitado. Ao testá-lo, o job de mentira não pode ser pegável pelo
  worker que está no ar: nasce `PROCESSANDO` e com as tentativas esgotadas, numa escrita só.

**`NOW()` do Postgres está em `America/Sao_Paulo`, e as colunas são UTC.** As colunas são
`TIMESTAMP` sem fuso, gravadas pelo Prisma em UTC. Comparado a elas, `NOW()` vira hora local,
3 h atrás. Em SQL cru, use `(NOW() AT TIME ZONE 'UTC')`. O teste do worker pegou isso antes de
ir ao ar: o job só seria pego 3 h depois, e todo sinal de vida nasceria velho.

**`COLETA_FONTES=<id,id>`** restringe o worker a essas fontes, com **outra trava**. Serve para
o teste (sobe ao lado do worker normal sem tocar na fila dele) e para varrer uma loja só ao
investigar. Fonte com `dominio` gravado **com protocolo** (`http://127.0.0.1:porta`) é varrida
como está; é assim que o teste usa uma loja falsa local.

**O teste do worker roda com o worker real no ar.** Os jobs dele levam `payload.teste = true`,
que o worker sem filtro não pega nem recolhe. Uma primeira versão criava uma fonte de teste já
vencida, e o worker no ar a enfileirou para si no meio do teste. Hoje o ciclo automático é
testado com um `agora` simulado (`enfileirarVencidas({ agora })`).

**Tela Mercados:** depois da migration, o servidor do site precisa ser **reiniciado**. Sem isso,
o cliente Prisma antigo na memória (`globalThis.prismaRise`) não tem `workerColeta`, e a consulta
de andamento dá 500.

**Em aberto no Mercados** — estado em 15/09/2026:

- **Conferir o campo Documentos na prévia do teste de fonte.** A extração está testada; o
  que nunca foi visto é a tela desenhando o link clicável.
- **A Nightech passa a varrer a vitrine inteira** (decidido em 15/09/2026). A primeira
  varredura depois disso ainda não rodou: conferir o tempo e o total que ela dá.
- **Usinainfo sem total de catálogo é de propósito**, não pendência: o único sitemap dela
  são 12 rotas de busca (ver "Sitemap", abaixo).
- **A varredura de site grava em lotes de 10 produtos** (`LOTE_GRAVACAO`), desde 16/09/2026, a pedido do dono (que escolheu 10, e não 50).
  Antes `gravarColeta` só rodava no fim, e a queda custava a varredura inteira: a Casa da
  Robótica tinha aberto 1.157 das 2.294 páginas e **nada** foi salvo, e o Eletrogate chegou a
  2.000 produtos só em memória, com dias de navegação pela frente.
  - `colherProdutos` chama `aoGuardar` a cada produto novo, e `varrerFonte` junta 10 e grava.
  - Os lotes vão **em fila** (`gravacoes`): produto é achado dentro de chamada que ninguém
    aguarda, e duas transações da mesma fonte criariam a mesma chave. O lote sai do buffer
    antes de gravar; lote que falha volta para a gravação final.
  - Lote grava com `fecharColeta: false` (não mexe na "última coleta"). A gravação final
    fecha com **`inicioDaColeta`**: a tela lista quem tem `vistoEm` a partir dessa data, e
    com a data do fim os lotes anteriores sumiriam da lista. O total é o da varredura inteira.
  - **Lista de fornecedor continua gravando de uma vez**: a trava de queda precisa da lista
    inteira para comparar.
  - Se o worker cair, os lotes gravados ficam, mas a "última coleta" da fonte não avança. A
    tela mostra a coleta anterior mais os lotes novos, até a próxima varredura fechar.
  - Varredura **cancelada** (worker encerrando, vigia) grava o lote aberto antes de sair.
  - **Mudança no código da coleta só vale depois de reiniciar o worker**: o Node carregou o
    código antigo. `npm run worker:parar` e `npm run worker`.
- A unidade de venda do fornecedor (ver "Ainda em aberto" em Fornecedores).

**As telas, e o vocabulário do dono** — ajustado ao longo de 01/09/2026:

- **"Sites" virou "Fontes"**, "Atualizar tabelas" virou **"Atualizar dados"**, "Coletados"
  virou **"Produtos atualizados"** e "Ficha Técnica" virou **"Características"**, para
  casar com a aba Produtos. Nome de tela é vocabulário de quem opera, não do código.
- **Fontes é dividida por abas** (Fornecedores / Concorrentes), por `?tipo=` na URL. Uma
  primeira versão pôs os dois lado a lado como cartões de resumo e o dono recusou: ele quer
  **a lista inteira de um tipo por vez**, não um resumo dos dois. Com a aba respondendo o
  tipo, a coluna "Fornecedor/Concorrente" saiu — repetir o rótulo em toda linha de uma aba
  que já se chama Fornecedores só gasta largura.
- **A coluna da lista só aparece na aba de fornecedor.** Concorrente tem vitrine; cinco
  linhas de travessão não são informação. Quem muda de colunas muda o `colSpan` das linhas
  de apoio junto (`COLUNAS_BASE`), senão as linhas de erro e edição desalinham.
- **"Última varredura" traz a duração entre parênteses.** É o que explica por que uma fonte
  demora quatro vezes mais que outra pelo mesmo trabalho — o Eletrogate e o Impacto CNC
  pedem 10s entre visitas, e sem o número a lentidão parece defeito nosso. Coleta antiga
  não tem o campo e **não ganha um inventado**: `null`, e a tela não mostra nada.
- **O botão pergunta o estado ao ABRIR a tela, não só depois do clique.** `situacao`
  nascia `null`, então quem chegasse no meio de uma varredura via o botão ocioso, clicava,
  e levava *"Já há uma varredura em andamento"* **em vermelho** — concluindo que a
  atualização falhou, quando ela estava correndo. Recusa não é erro: ela agora vira
  estado (botão desabilitado, fonte da vez e percentual), e o vermelho fica para falha de
  verdade.
- **Uma linha por loja em varredura** (até três), e "e mais N fontes na fila". O aviso
  "Nenhum worker no ar" vem do registro do worker (`WorkerColeta`), não da idade dos jobs —
  ver "Worker da coleta".
- **"2000 de 500 (400%)"**: o total é o que se sabia do catálogo, e o sitemap do Eletrogate
  lista só 500 endereços. Quando a contagem passa do total, a tela mostra só "N produto(s)" e as
  páginas abertas, sem percentual.
- **A fila aparece ao lado do andamento** ("e mais 4 fontes na fila"). Só a fonte da vez
  faz a varredura parecer quase pronta com cinco lojas pela frente, e há loja que pede 10s
  entre visitas — o Eletrogate leva 4min sozinho contra 49s da Smartkits.
- **"Retomar" ligava a fonte e a deixava invisível para o ciclo automático.** A fonte nasce
  pausada com `proximaVarreduraEm` a cem anos — para que salvar um cadastro não dispare
  varredura sozinho —, e `alternarFonte` só virava o `ativa`, deixando a data em **2126**.
  O ciclo filtra por ela, então a fonte aparecia **"Ativa" na tela e nunca era varrida**.
  Foi o que houve com a Fortek e a Nightech: passaram a sessão inteira ativas, com
  *"última varredura: nunca"*, enquanto as cinco concorrentes rodavam — e ninguém notou,
  porque a tela não tinha como mostrar a diferença entre "ativa" e "agendada". Retomar
  agora devolve a data; pausar não mexe nela, porque quem pausa quer parar.
- **A coluna se chama "Produtos no site/arquivo" na aba de fornecedor.** "No site" mentia
  ali: o catálogo da Fortek vem da **lista** que ela manda, não de vitrine — o portal dela
  está atrás de login e varrer devolve zero.
- **"Produtos no site" era gravado só no CADASTRO da fonte.** A colheita mede o tamanho do
  catálogo a cada varredura (`produtosNoSite` em `colher.js`) e o worker **descartava o
  número**: a coluna ficava congelada no que o teste viu no dia do cadastro, e fonte cujo
  teste não provou o total mostrava travessão para sempre — por mais varreduras que
  rodasse. O worker agora persiste, e o catálogo público e o sitemap são reconsultados a
  cada volta de qualquer jeito, então guardar sai de graça.
- **Mas só escreve quando a varredura PROVOU o total.** Espalhar o resultado inteiro no
  `update` gravaria `null` na varredura que não conseguiu medir, **apagando um número bom
  da semana passada** — a loja continua tendo 2.296 produtos no dia em que o sitemap não
  responde. Não saber quantos são não é o mesmo que saber que são zero.
- **Para fornecedor que manda lista, o catálogo É a lista.** Não há vitrine para contar:
  o total é o que a lista declara depois de conciliada, ausentes incluídos — eles
  continuam sendo produtos dele, só sem saldo confirmado nesta remessa.
- **A data é a da última coleta gravada, não a da varredura.** `ultimaVarreduraEm` só é
  escrito pelo worker; reprocessar a lista fora dele não mexia nele, e a Fortek aparecia
  como "nunca" com 1.911 produtos guardados. Hoje é `ultimaColetaEm`, escrito por quem grava.
- **O ⓘ guarda instruções de download/upload por fonte** (`FonteColeta.instrucoes`), porque
  cada portal tem um caminho diferente e isso vive hoje na cabeça do dono. **Senha não vai
  aí** — o campo é texto puro, aparece na tela e vai para o dump; credencial pertence à
  `Conexao`, cifrada. A tela diz isso por escrito.
- **O detalhe do produto de fornecedor espelha a prévia do teste de fonte:** duas caixas,
  *Pronta entrega* e *Reserva*, cada uma com preço, preço com impostos e a **quantidade
  dela**. Repor o que vendeu e planejar importação não se comparam pelo mesmo número, e na
  Fortek a reserva chega a custar mais caro (`65-276`: 79,90 contra 82,90). O operador
  aprova a fonte olhando aquelas caixas e depois consulta o produto aqui — dois desenhos
  para o mesmo dado obrigariam a reaprender a ler. Fornecedor que não diferencia o preço da
  reserva mostra o da pronta entrega com a nota *(mesmo da pronta entrega)*, e a caixa de
  reserva **some** quando o arquivo não trouxe o dado: vazia, ela diria que não há nada a
  chegar, quando a verdade é que a lista não informou.

**Um caminho só.** `colher.js` é usado pelo teste e pela coleta em lote, mudando só o
limite. Houve um período com duas trilhas — o teste usava o normalizador completo e a
gravação um extrator antigo — e o que a tela mostrava não era o que se guardava.

**Três formatos combinados, nunca escolhidos.** JSON-LD, **Microdata** (`itemprop`) e
OpenGraph. A Usinainfo publica preço em OpenGraph e código/marca em Microdata, sem
JSON-LD nenhum; o impactocnc só tem Microdata. Escolher um formato devolve metade.

- **Recorte no bloco do produto.** A página traz `schema.org/Product` dos **relacionados**
  ("quem viu isso viu também"). Sem recortar, 4 das 5 imagens eram de outros produtos.
  Corte no primeiro `isRelatedTo` ou segundo `itemtype=Product`.
- **Preço normal ≠ preço marcado.** Loja brasileira anuncia "R$ 49,90 / R$ 47,40 no pix".
  O `itemprop="price"` costuma ser o do **pix**. O de tabela vem em
  `productPriceWithoutReduction` (PrestaShop) ou `data-sell-price`. Atributo `data-price`
  **só conta se for MAIOR que o preço marcado** — noutra loja havia `data-price="0"`,
  `"2.09"` e `"4.85"`, que eram **opções de frete**.
- **`og:description` é resumo de SEO** (~155 caracteres). Vence a descrição **mais longa**
  entre as fontes, não a de um formato preferido: 138 contra 2946 na mesma página.
**Documentos: o datasheet do concorrente** — `documentos: [{titulo, url}]`, campo próprio e
clicável na prévia, nunca endereço colado dentro da descrição. É o que permite conferir se
o produto do concorrente é o **mesmo** que o nosso: dois módulos com nome diferente e o
mesmo CI são o mesmo item.

- **O que identifica documento é o TEXTO DO LINK**, mais extensão de arquivo (`.pdf`,
  `.zip`, `.stl`…) e endpoint de anexo (`controller=attachment`, do PrestaShop).
- **"Sai da loja" NÃO serve, e chegou a ser usado.** Parecia bom porque foi medido só no
  bloco da descrição de uma loja. Varrendo a página inteira, esse critério devolve **30**
  candidatos na Smartkits — WhatsApp vinte vezes, Instagram, TikTok, o selo da Loja
  Protegida — e **6** na Usinainfo, todos redes sociais. Com texto + extensão + anexo, as
  duas devolvem **um**: o datasheet.
- **Os dois casos reais não se parecem, e nenhum critério sozinho pega os dois.** A
  Smartkits hospeda no **Google Drive** — fora do domínio e sem extensão. A Usinainfo serve
  pelo **anexo do PrestaShop** (`index.php?controller=attachment&id_attachment=101`) — no
  próprio domínio e também sem extensão; responde `200` com
  `Content-Disposition: filename="Datasheet DS18B20.pdf"`. O `get-file` é que está no
  `Disallow` do robots; `attachment`, não — e de todo modo o endereço só é **guardado**,
  nunca baixado.
- **Varre a página inteira**, porque o link não mora num lugar só: na Tray fica dentro da
  descrição, na Usinainfo numa aba própria (`li.download_produto`), fora dela.
- Vocabulário de **documento**, não de página: "blog", "tutorial" e "projeto" ficam de fora
  de propósito — a Usinainfo linka o próprio blog no meio da descrição.
- **Especificações**: seção declarada pelo site, lida como **lista ordenada** de
  `{nome, valor}` — `nome: null` na linha sem rótulo, porque objeto JSON não comporta isso
  sem inventar chave. Encerra no título seguinte, num parágrafo, ou numa **linha em branco
  seguida de algo que não é par**.
- **O título da seção nem sempre tem dois-pontos.** A Smartkits escreve só
  `Especificações` no JSN-SR04T, em caixa normal, e a ficha inteira — dez itens — era
  descartada por causa de um caractere. A folga vale só para o título que o vocabulário já
  reconhece, curto e de até três palavras: aceita-se a linha que **só anuncia** a seção,
  nunca a frase que menciona a palavra.
- **O marcador de lista vale mais que a heurística de tamanho.** Onde o site escreveu `-`,
  ele está dizendo "isto ainda é ficha": o teto de palavras do rótulo sobe, e a regra de
  parágrafo não se aplica. `- Diferença mínima entre a entrada e saída: 1. 5 V DC;` tem
  sete palavras no rótulo (o teto era seis), então deixava de ser par, caía na regra de
  parágrafo por ter doze palavras no total e **encerrava** a ficha do XL6009 no terceiro
  item de onze. Quem limita rótulo é o tamanho em caracteres.
- **Numa lista marcada, linha sem marcador encerra.** É o site mudando de assunto sem usar
  dois-pontos no subtítulo: no JSN-SR04T a ficha é seguida de `Downloads`, `Acompanha` e
  `Garantia` — sem marcador, sem dois-pontos e sem linha em branco antes. Nenhuma das
  outras regras os alcançava, e os seis viravam especificação. O par escapa antes, então
  item solto sem hífen no meio da lista continua sendo lido.
- **Categoria**: breadcrumb em Microdata (só os `name` dentro de `itemListElement`) ou o
  **dataLayer do GA4** (`item_category`), casando por `item_sku` — a página empurra um
  objeto por produto, incluindo relacionados.
- **Estoque**: nenhuma loja testada declara `inventoryLevel`; o número está no texto
  (`estoque-qtd-45`, "Estoque: 45 unidades").
- **Imagens**: deduplicar por foto, ignorando o segmento de dimensão da URL
  (`/600x450/` e `/800x800/` são a mesma), e ficar com a maior.
- Campo ausente fica `null` — **nunca inventado**. Cada produto carrega `origens`, dizendo
  de onde veio cada valor, para distinguir lido de derivado.

**Plataformas, e o que cada uma esconde:**

- **Magento 2 (Saravati): o JSON-LD não vem solto — vem dentro de `ItemPage`.** O bloco único
  da página é um `ItemPage` com o produto em `mainEntity`, e o achatamento só descia por
  `@graph`: a página inteira era lida como "sem JSON-LD", caía no OpenGraph e o código saía
  **deduzido do endereço** (`4gb-ram` em vez de `srvt001158`). Em 15/09/2026.
- **Três preços na mesma página, e só um é o que se paga.** `data-price-type="finalPrice"` e
  o `product:price:amount` do OpenGraph trazem o do cartão (1.499,90); a oferta do JSON-LD
  traz o do **pix/boleto** (1.349,91); e `data-price-type="oldPrice"` é o **riscado**
  (1.599,90), que não é preço vigente e **não pode virar o normal** — o dono marcou o de
  1.499,90 como o preço integral. A loja não publica Microdata nenhum, então o riscado não
  entra como candidato; se um dia entrar, a regra do maior preço o elegeria.
- **O saldo está só no texto**: `<div class="availability only" title="2 itens">`. Ancorar no
  bloco é o que separa do "N itens" do carrinho.
- **A galeria do Magento só existe num bloco JSON.** Das três fotos da página da Saravati,
  só a principal é `<img>`; as outras duas vivem na inicialização
  `"[data-gallery-role=gallery-placeholder]"`, como `{thumb, img, full}`. Nenhuma regra
  baseada em `<img>` as alcançava. Fica o `full`, que é a maior das três versões do mesmo
  arquivo, e a galeria entra **antes** das estruturadas — a primeira entrada é a principal, e
  endereço de Magento não declara dimensão, então quem chega primeiro é quem fica.
- **O `/cache/<hash>/` do Magento é recorte, não foto.** A mesma foto principal chega por três
  caminhos (og:image, JSON-LD e o `full` da galeria), cada um com um hash diferente: a
  Saravati aparecia com "2 imagens" que eram **a mesma foto duas vezes**. O hash de 32
  caracteres e o segmento `cache` saem da identidade, como já saía o `/600x450/`.
- **CDN citado num link não é CDN da loja.** A mesma página da Saravati saiu identificada
  como **Loja Integrada**: ela cita `cdn.awsli.com.br` uma única vez, num `<a>` para o PDF do
  datasheet hospedado no CDN de outra loja, e isso valia os 5 pontos de CDN próprio — empate
  com o Magento (caminho 3 + marca 2), decidido pela ordem da lista. Agora o host só vale 5
  quando **serve** a página (`src`, `<link href>`); citado num `<a href>` vale 2. Plataforma
  errada não é detalhe: é ela que diz à tela onde procurar preço, código e imagens.

- **Tray** (Casa da Robótica): o microdata declara **só o nome** — sem `price`, sem
  `offers`, sem `sku`. A página tinha nome e endereço e mesmo assim reprovava por falta
  de preço. O preço vive num campo oculto, `<input id="preco_atual" value="25.99">`, que é
  o único lugar legível por máquina: o preço visível quebra os centavos em `<span>`
  aninhados. Logo abaixo vem `precoAvista`, **menor** — é o do pix, não o de tabela.
- **Tray: `preco_atual` vem `0.00` no produto esgotado.** A página do SK1089 mostra "Não
  disponível" e zera o campo, enquanto o `dataLayer` segue anunciando 59,90. Quem lê só o
  input perde o preço justamente onde a comparação interessa — o concorrente continua
  publicando quanto cobra. A alternativa é `price`/`priceSell` do `dataLayer`.
- **Tray: `priceSellDetails` vem STRING VAZIA quando não há parcelamento.** Não é lista
  vazia nem campo ausente, e é assim na Smartkits inteira, inclusive num produto de
  R$ 4.299,90 — enquanto `listSku` e `breadcrumbDetails` na mesma página são arrays de
  verdade. O `?.` não alcança `""`, e `"".find` derrubava a validação da fonte com
  `find is not a function` antes de qualquer preço ser lido. Campo de JSON de terceiro
  quer `Array.isArray`, não encadeamento opcional.
- **Tray, bloco `description` com título dentro (Eletrodex, 10/10/2026):** o bloco abre com `<div class="title">Descrição
  Geral</div>` e o texto vem depois, em `board_htm`. `descricaoDoBloco` cortava no PRIMEIRO `</div>` e a descrição saía
  "Descrição Geral" (o JSON-LD trazia só "DS8877 8877"); a lista "Especificações DS-8877:" sumia junto. Agora o bloco é
  recortado pelo `</div>` que o equilibra (`conteudoDoDiv`) e o título `class="title"` do começo sai. **Vale para toda loja**
  com `class="...description..."` aninhado: a descrição pode ficar mais longa na próxima varredura (é correção).
- **Tray, ficha na descrição que não vinha (Eletrodex MC-154A e HDB-882, 10/10/2026), três causas, todas gerais:** (1) o título é "Especificações <NOME DO PRODUTO>:" e `TITULO_DE_FICHA` só aceitava a palavra sozinha (`TITULO_DE_FICHA_COM_NOME`, só com dois-pontos no fim); (2) um `<ul></ul>` vazio entre o título e a lista de verdade fazia a leitura desistir; (3) `RH <80%` sem escapar: o `<[^>]*>` de `comoTexto` engolia o texto até o próximo `>` (agora `<` que não abre tag vira `&lt;`). `especificacoesDeListaHtml` passou a juntar TODAS as listas com título de ficha ("Especificações Elétricas X:" também), não só a primeira. Mesma regra: só vale na próxima varredura.
- **Ficha com subtítulo por peça (CNC Fresas, Tray, 05/11/2026):** o kit escreve "Especificações Técnicas:" e depois um
  bloco por fresa ("Ballnose 12mm:", "Fresa V Bit 90 Graus" sem dois-pontos), cada um com "- Diâmetro: 12,0mm". O subtítulo
  era lido como título de outra seção e a ficha saía VAZIA. `ehSubgrupo` em `especificacoesDeLista`: linha curta, sem
  marcador, sem valor depois dos dois-pontos e seguida de item marcado "- Nome: valor" entra sem nome e a leitura continua
  ("Garantia:" seguido de frase continua encerrando). Item marcado aceita valor de até 250 caracteres (era 120). Vale para
  toda loja; produtos já gravados só mudam na próxima varredura (reiniciar o worker).
- **Tray, caixa "Estoque Disponível" do tema (CNC Fresas, 05/11/2026, pedido do dono):** a página traz o saldo numa caixa
  por produto, inclusive os relacionados; só vale a oculta `produto-estoque-<idProduct>` ("Estoque da Variação: <strong>2067")
  com o id do dataLayer (`estoqueDaTrayPorId`, depois do quadro `id="ficha"` e antes do texto). Vale para toda loja Tray com o
  tema; os produtos já gravados só ganham o saldo na próxima varredura (reiniciar o worker).
- **Tray, quadro `id="ficha"` (Código, Estoque, Categoria)** (`fichaDaLoja`): vira `code` (só na falta dos outros), `stock.quantity`
  e `category` (depois dos breadcrumbs, antes do dataLayer), e as três linhas **saem das características**. Produtos já
  gravados só mudam na próxima varredura, e o worker (ou `worker:pc`) precisa ser reiniciado para carregar o código.
- **Loja Integrada** (Eletrogate): a galeria fica **fora** do escopo do `itemtype=Product`.
- **Tray**: os relacionados ficam **dentro** desse escopo. As duas convenções são opostas,
  e é por isso que recortar no bloco do produto **não** serve de regra geral para imagem.
- **Loja Integrada (4hobby), 22/09/2026: galeria repetida na página derrubava o teto de
  segurança e cortava fotos de verdade.** O produto tinha 4 fotos, mas só 1 era salva. A página
  publica a galeria **duas vezes** (a tira visível + um bloco oculto para o zoom/lightbox,
  `jquery.fancybox`), e cada foto aparece em várias resoluções (miniatura, zoom, tamanho médio)
  — 4 fotos reais geravam **17 candidatas brutas**, acima do teto de 10 que existe para não
  confundir "pasta compartilhada da loja" com galeria de verdade (`TETO_DE_GALERIA` em
  `normalizar.js`). O teto descartava a galeria **inteira**, sobrando só a foto principal.
  Corrigido: as candidatas são deduplicadas por foto única (`semRepetir`, que já escolhe a maior
  resolução de cada uma) **antes** de aplicar o teto — ele agora compara fotos de verdade, não
  ocorrências repetidas da mesma foto.
- O **dataLayer é JSON lido por regex**, então os escapes chegam crus: a categoria aparecia
  como "Componentes Eletr\u00f4nicos" na tela. Decodificar só ali, onde se sabe que a
  origem é JSON — em `comoTexto` isso alcançaria texto de HTML, onde a sequência não é
  escape nenhum.

**Imagens além do formato estruturado:**

A loja publica só a principal em `itemprop`/`og:image`; as outras ficam em `<img>` comum
(`data-largeimg`, `data-zoom-image`). O filtro do que é do produto é o **diretório
completo** da foto, com origem — não a última pasta: a RoboCore serve
`.../1180/images/1180_1_H.png`, e "images" casava com o ícone do WhatsApp, o `blank.gif`
e a foto do produto 908.

- **Tamanho pode estar no NOME**, não no caminho: `1180_1_H`, `_X`, `_S`, `_L` são a mesma
  foto. Sem tratar isso, três fotos viravam dez.
- **Teto de 10 por galeria**, para a plataforma sem regra própria. Passando disso o
  diretório não é do produto, é balde da loja inteira. Descarta-se a galeria inteira, e não
  se apara a lista: não há como saber quais eram do produto. Fica só o que veio estruturado.
- **Na Tray o filtro é o id do produto no nome do arquivo**, não o diretório: o CDN serve
  o catálogo inteiro de `/img/img_prod/<loja>/`, e ali o diretório não separa nada.

**Catálogo público da plataforma:**

Algumas plataformas publicam a lista de produtos em JSON, sem credencial — a Tray em
`/web_api/products`, a Shopify em `/products.json`. O registro em
`src/lib/coleta/plataformas.js` guarda o endereço de cada uma; a leitura mora em
`src/lib/coleta/catalogo.js` e passa por `buscarPagina`, então robots.txt e ritmo valem
igual — catálogo público não é licença para atropelar o servidor.

- **Ele encurta a descoberta, não a leitura.** Na Tray o catálogo dá o total exato (2296
  contra o "500+" do sitemap) e a lista de imagens, mas **não traz a referência da loja**
  (`Ref: 21A502`) nem o preço à vista. Como o código é a chave de acesso ao produto do
  concorrente, a página continua sendo aberta uma a uma.
- **Só imagens e NCM vêm do catálogo.** Preço, nome e código não: o `promotional_price`
  da Tray vem `0` num produto que anuncia desconto à vista, e a referência não existe ali.
  Deixar o catálogo vencer nesses campos apagaria dado bom com dado ausente.
- **A LISTAGEM da Tray trunca em 4 imagens por produto.** Medido: todo item de
  `/web_api/products?limit=50` vem com exatamente 4; `/web_api/products/{id}` do mesmo
  produto traz 9.
- **Fonte declarada ≠ fonte completa.** O catálogo **soma** às imagens da página, nunca
  substitui. Substituir custou cinco fotos por produto: a lista era autoritativa sobre
  *de quem* é a foto, e ainda assim era uma amostra. Trocar uma fonte por outra só se
  justifica depois de medir que a nova cobre tudo que a antiga cobria — somar é o padrão
  seguro, porque a deduplicação já cuida da sobreposição.
- **Não afirme sobre o site o que não foi medido.** O sitemap só é consultado quando o
  catálogo não completa a cota, e o passo "Sitemap identificado" só aparece quando a
  consulta aconteceu — dizer "não publicado" sem ter olhado é inventar um fato.

**O preço à vista pode não estar na página:**

Na Tray o bloco "Formas de Pagamento" é montado por AJAX. A Smartkits anuncia
*"à vista R$ 52,15 — Desconto de 5 %"* e a string `52,15` **não existe uma vez sequer** no
HTML entregue: o que vem é o preço de tabela, 54,90. Sem abrir
`/mvc/store/product/payment_options?loja=<idLoja>&IdProd=<id>&preco=<preco>`, o desconto do
pix não é coletado e a comparação usa um preço que ninguém paga. Leitura em
`src/lib/coleta/pagamento.js`; o endereço é dado, no registro da plataforma.

- **Fora do `Disallow`.** O robots.txt da Tray barra o endpoint **antigo**
  (`/loja/pag_parcelado.php`) e os de carrinho — não este. Responde **ISO-8859-1**, então
  tem que passar por `buscarPagina`.
- **UMA requisição por FONTE, não por produto.** O ritmo é de uma visita a cada 2 s por
  domínio, então perguntar item a item **dobrava** a colheita: numa fonte de 20 produtos,
  40 s viravam 80 s. O desconto à vista não é do produto — é da **loja**: 5% em todos os
  produtos medidos na Smartkits e na Casa da Robótica. A regra é aprendida no primeiro item
  e aplicada ao resto (`novaMemoriaDePagamento`, uma por colheita — nunca global, senão uma
  loja responde pela outra).
- **O arredondamento do centavo NÃO é igual em toda loja Tray.** A Smartkits **trunca**
  (8,90 −5% = 8,455 e ela cobra 8,45); a Casa da Robótica **arredonda** (4,89 −5% = 4,6455
  e ela cobra 4,65). Supor um dos dois erra o outro em um centavo.
- **Só adota a regra quando a amostra DISCRIMINA os dois modos.** Conferir que a regra
  reproduz o valor lido não basta, e isso já custou um centavo errado: o primeiro produto
  da Casa da Robótica (12,99 −5% = 12,3405) dá 12,34 truncando **ou** arredondando, então
  não prova nada — e a regra escolhida ali errou o produto seguinte. Enquanto os dois modos
  explicarem todas as amostras, continua perguntando. Na prática: Smartkits resolve em 1
  leitura, Casa da Robótica em 2.
- **A conta é em centavos inteiros.** Em ponto flutuante, 59,90 × 0,95 vira
  56,90499999999999 e o meio-centavo some — fazendo os dois modos parecerem iguais
  justamente na amostra que os separaria.
- Modo nenhum explicando as amostras, ou percentual mudando entre produtos: `semRegra`, e a
  fonte pergunta produto a produto até o fim. Preço errado de concorrente é pior que coleta
  lenta.
- `percentual: 0` é resposta legítima: loja sem desconto à vista. Guardar isso evita 19
  requisições que devolveriam sempre o preço de tabela.
- **A origem diz se foi lido ou calculado.** `origens.precoPromocional` sai como *"formas
  de pagamento — desconto de 5%"* no primeiro e *"calculado: desconto de 5% da loja,
  conferido em N leitura(s)"* nos demais. Sem isso, não haveria como saber em qual dos
  dois casos um produto caiu.
- **Só uma parcela conta**, a mesma regra do `priceSellDetails`. E o valor sai do `<b>`,
  não de qualquer `R$` da linha: o cartão escreve *"Parcela Mínima de `<strong>`R$
  30,00"* na mesma `<tr>`, e um leitor guloso gravaria 30,00 como preço do produto.

**Códigos, imagens e charset:**

- **O código é o ponto de acesso ao produto do concorrente.** Campo com mais de um código
  vira mais de um produto: a Casa da Robótica publica `reference="AF01 ou AF02"`, e um
  registro com os dois dentro não é achado por nenhum dos dois. Separa em disjunção
  explícita (`ou`, vírgula, ponto-e-vírgula) — **nunca em hífen, ponto ou barra**, que
  fazem parte de códigos inteiros (`F30-004`, `HK-502`, `5V/3A`).
- **Na Tray, o `sku` do JSON-LD é o id INTERNO, não o código da loja.** Medido em três
  lojas: onde o JSON-LD publica `sku`, ele é sempre igual ao `idProduct` do `dataLayer`
  (Smartkits 1079, Arduino Brasil Shop 1001), e o código que a página mostra ao cliente —
  **`REF: SK1244`** — é o `reference`. A Casa da Robótica não publica `sku` nenhum, e por
  isso já vinha certa. O desvio em `normalizar.js` só vale quando está **provado** que os
  dois são o mesmo número: loja que um dia publicar `sku` próprio continua vencendo pela
  ordem normal.
- **Sem código na página, o produto entra como `N/A`** — decidido pelo dono, e é a única
  exceção à regra de nunca inventar valor. Por isso `origens.code` sempre registra que a
  marcação foi nossa. Constante `SEM_CODIGO` em `normalizar.js`.
- **A Tray usa três convenções de nome de arquivo na mesma loja:** `73_5_<data>` (id abre),
  `71_variacao_3_0_<data>` (id abre, foto de variação) e
  `modulo_..._ky_019_73_1_<hash>` (id depois do slug). O padrão aceita o id no início ou
  entre sublinhados seguido de número — a segunda forma exige o dígito porque um hash
  como `..._5227_1_71ff6f9c...` seria confundido com o produto 71.
- **Charset não é sempre UTF-8.** A Casa da Robótica serve `charset=ISO-8859-1`, e
  decodificar tudo como UTF-8 gravava "M�dulo Rel�" **no banco**, não só na tela. O
  charset vem do cabeçalho e, na falta dele, do `<meta charset>` — lido numa prévia em
  latin1, onde todo byte é válido e a declaração, sendo ASCII, sobrevive intacta.

### Fornecedores: importação de arquivo

Fornecedor não tem vitrine para varrer — a Fortek/Benser é um **portal B2B atrás de
login**, a Santana Import só mostra preço a cliente cadastrado. O caminho é o operador
trazer o arquivo (Ctrl+S na página, ou o catálogo baixado). **Nenhuma credencial passa
pelo sistema**, e pedir a senha do dono foi recusado de propósito.

Leitura em `src/lib/coleta/arquivos.js`. O produto sai no **mesmo formato da coleta** —
muitos leitores, uma forma só, senão a tela passaria a precisar saber de onde veio a linha.

**Os três formatos, medidos em arquivos reais:**

| Arquivo | Formato | Produtos | Onde o dado estava |
| --- | --- | --- | --- |
| Benser (10,8 MB) | HTML | 1592 | array JSON num `<script>`, com 1592 fotos em base64 |
| Santana (3,7 MB) | PDF | 989 | texto tabulado; `getTable()` volta **vazio** em 65 de 69 páginas |
| Nightech (16 MB) | XLSX | 457 | cabeçalho na **linha 6**; 459 imagens **ancoradas**, fora das células |

- **PDF: ancore no código no início da linha.** O catálogo da Santana tem 9465 linhas e
  só 989 são produto — sem âncora entram título de seção e texto de garantia.
- **XLSX: procure o cabeçalho, não assuma a linha 1.** Planilha de fornecedor começa com
  logo e total. E **casar coluna por PREFIXO**: a Nightech escreve `PREVISÃO 20/09` e
  `VALOR UNIT. (R$)`, com data e moeda coladas no nome.
- **Coluna que parece estoque e não é.** `QUANTIDADE DO PEDIDO` é o pedido do comprador —
  lê-la como saldo mostraria zero num produto com 4618 em estoque. Lista `CAMPOS.ignorar`.
- **Imagem no Excel flutua sobre a folha**, ancorada a uma posição. O caminho é
  âncora → linha → código → foto, com o binário em `workbook.model.media[imageId]`.

**Pronta entrega e reserva:**

- `stock.quantity` é **sempre** a pronta entrega; `stock.aChegar` é o que está comprado e
  em trânsito. **Nunca somados** — um número só prometeria entrega que não existe.
- `prices.normal` é o de pronta entrega (decisão do dono); `prices.reserva` é o do que vai
  chegar. Medido na Fortek: `65-276` custa **79,90 na reserva e 82,90 na pronta entrega** —
  num campo só essa inversão sumiria.
- **Dois arquivos** (Fortek) ou **duas colunas** (Nightech). O arquivo diz qual lista é pelo
  `<title>`: *Benser · Lista de Reserva* contra *Benser · Portal de Pedidos*. O título veio
  do fornecedor; o nome do arquivo o operador renomeia. Na dúvida, pronta entrega.

**Benser: o estoque da página salva é ANTIGO; o Rise lê o ao vivo** (22/10/2026, pedido do dono: o 64-380 aparecia
com 214 no Scraper e estava zerado). O portal guarda na página uma lista de estoque velha e, ao abrir no navegador,
troca os números pelos do Bling deles (`https://benser.com.br/api/estoque` na Pronta Entrega,
`/api/estoque-reserva` na Lista de Reserva; JSON `{ok, ts, saldos, precos}`, sem login). O Ctrl+S salva os velhos.
Medido no dia: 1.202 de 1.968 itens com outro estoque e 187 com estoque no arquivo e zero de verdade; na Reserva, 6 de 16.
- `lerArquivo` (`arquivos.js`, a terceira exceção a "arquivo não usa rede") chama `estoqueAoVivoDaBenser`
  (`benser-ao-vivo.js`) quando a página é do portal (og:url `benser.com.br` ou título "Benser ·"). Vale no envio
  do arquivo e no Atualizar dados, que releem o original.
- **As regras são as da página do portal** (`startEstoqueSync`): resposta `ok` com no mínimo 1.000 itens (Reserva:
  200); o item que não veio fica com zero se faltarem no máximo 20%; preço só troca por número maior que zero.
- **Só os itens do arquivo mudam.** O ao vivo da reserva traz ~460 códigos com quantidade, e a página mostra só 16
  (o resto não tem nome nem descrição; vários com sufixo de carga, `64-490-2`): ficam de fora.
- A origem passa a dizer "estoque e preço ao vivo do portal Benser (Pronta Entrega, 12:46 de 22/10)", e o aviso conta
  o que mudou. Falha (rede, resposta pequena, JSON quebrado) é aviso: valem os números do arquivo. `buscarJson`, então
  robots.txt (a Benser não tem) e ritmo valem.

**Fortek varrida sozinha pelas TRÊS listas do portal** (01/11/2026, pedido do dono: "Opção 1. Mas deixar bem separado.
Pronta entrega, a chegar e em montagem"; frequência: "1x por semana junto com a varredura dos concorrentes", mais o botão).
O "login" do portal da Benser é só a tela de senha conferida no navegador: a página traz a lista inteira e o ao vivo responde
sem sessão (medido sem cookie: 1.997 na Pronta Entrega, 4 na Lista de Reserva, 490 Em Montagem; as listas não repetem código).
- **Varredura:** `varrerFonte` (regra `listasDoPortalBenser` em `fornecedores.js`) baixa `/`, `/reserva/` e `/montagem/`
  (`baixarListasDaBenser`, por `buscarBytes`, teto de 50 MB; a Pronta Entrega tem 16 MB com as fotos em base64), guarda como
  lista enviada (`benser-pronta-entrega.html`, `benser-lista-de-reserva.html`, `benser-em-montagem.html`, baixáveis na tela),
  grava `listaArquivos`/`listaEnviadaEm` e segue pelo `reprocessarArquivos` de sempre (ao vivo, junção pelo código com o
  `sufixoDeCarga`, conciliação, trava de queda). Página que falha derruba o conjunto sem tocar no gravado. A rodada de sábado já
  inclui a Fortek (`fontesDaRodada`), e "Atualizar dados" é a varredura manual. Medido no PC: 6 s para baixar, 15-27 s no total.
- **Desde 03/12/2026 o portal NÃO tem mais a página Em Montagem** (`/montagem/` dá HTTP 404; a Fortek falhava inteira com
  "Em Montagem do portal Benser não baixou"). Os itens foram para a Lista de Reserva (648 itens, `loc` A-DEZEMBRO, A-JANEIRO,
  JANEIRO e FEVEREIRO), então aparecem como "a chegar" com a previsão. A página virou `opcional` em `PAGINAS_DA_BENSER`: com 404
  fica de fora e a varredura segue com as outras duas; outra falha nela ainda derruba o conjunto; se voltar, entra sozinha. E o
  `paresDaFuncao` lê condição com várias chaves (`if(k==='A-JANEIRO'||k==='JANEIRO')return '...'`), senão a carga aérea de
  janeiro ficava sem previsão. Medido nas páginas do dia: 2.339 produtos, 1.363 com estoque e 615 a chegar, todos com previsão
  (commit `fbb16bac`).

**Nightech varrida pelo PORTAL B2B** (04/12/2026, pedido do dono: "ao invés de a Nightech receber os produtos por propostas, por
Excel, acessar diretamente o site"). O portal `nightech-production.up.railway.app` é um Next.js com **uma senha só** (sem usuário):
`GET /acesso` dá o cookie `nt_csrf`, `POST /api/acesso` com `{ senha, csrf }` dá a sessão (401 senha errada, 429 tentativas
demais) e `GET /api/catalogo` devolve `{ produtos, indisponiveis, imports: { data1, data2 } }` (medido: 511 disponíveis, 404 com
estoque, 107 só chegando, 606 indisponíveis; sku, descricao, preco, estoque, previsao1/2, ncm, categoria, imagem, peso_g). As fotos
abrem sem sessão. Os códigos são os mesmos ROBxxxx da planilha (ROB0011 R$11,89 igual).
- **Varredura:** regra `catalogoDoPortalNightech` em `fornecedores.js`; `varrerFonte` chama `baixarCatalogoDaNightech`
  (`src/lib/coleta/portal-nightech.js`) com **`NIGHTECH_SENHA` do `.env`** (nunca no banco nem na tela), guarda o JSON como a
  lista enviada (`nightech-portal.json`, baixável na tela) e segue pelo `reprocessarArquivos` (mescla com o site nightech.com.br,
  "fora da lista = sem estoque", trava de queda). Falha (sem senha, senha recusada, menos de 100 disponíveis, JSON quebrado) é erro
  da varredura sem tocar no gravado.
- **Leitura:** `lerArquivo` reconhece o JSON (`ehCatalogoDaNightech`) e usa `brutosDaNightech`: disponíveis e indisponíveis
  (estoque 0, com o preço de referência; o mesmo código nas duas fica com o disponível), `a_chegar` com a previsão em
  `aChegarPrevisao` ("Chegada prevista 22/01: 500 un."; o `comoProduto` passou a aceitar a previsão pronta do leitor, só quando
  há valor) e a foto com o endereço do portal.
- **Conferir sem gravar:** `node scripts/nightech-portal-conferir.js` (no PC ou, pela entrada do comando, no `worker` da VPS):
  baixa, lê e compara com o banco. Testes no `teste:extracao` (portal falso, sem rede).
- **Em Montagem é a modalidade `MONTAGEM`** (`modalidadeDoArquivo`, título "Benser · Em Montagem"); lê o ao vivo da reserva
  (`/api/estoque-reserva`, o mesmo da página). Vai para colunas próprias: `emMontagem` e `precoMontagem` (migration
  `20261101_fortek_tres_listas`, também em `PrecoHistorico`). **Nunca** entra em `quantidade` (pronta entrega) nem em `aChegar`.
- **A chegar ganhou `aChegarPrevisao`**: a carga e a previsão que a página escreve nas funções `cargaLabel`/`cargaPrev`
  ("Marítimo Outubro — Chegada prevista para a segunda quinzena de outubro"), lidas como texto (`previsoesDaBenser`).
- **Assinatura:** os três campos novos só entram na linha quando têm valor (a regra do `multiploVenda`), então os produtos das
  outras fontes não foram regravados; no banco a ausência apaga (`paraGravar`). Conferido: a 2ª varredura seguida grava 0 alterados.
- **Telas:** coluna Estoque do Scraper com uma linha por situação ("N pronta entrega", "N a chegar" com a previsão no `title`,
  "N em montagem" em azul), coluna Valor com o preço "montagem", detalhe com "Pronta entrega / A chegar (+previsão) / Em
  montagem" e o preço em montagem, prévia do teste de fonte com a caixa "Em montagem", aba Fornecedores do Produto com
  "+N em montagem" e o preço no relógio, e o MCP (`estoque.emMontagem`, `aChegarPrevisao`, `precoMontagem`). O "disponível" do
  fornecedor continua sendo só a pronta entrega.
- **O que não está na Pronta Entrega fica com pronta entrega 0** (pedido do dono no mesmo dia: "caso algum item da lista não
  seja encontrado a pronta entrega o mesmo item deve ser zerado"): o que só está a chegar ou em montagem (`reprocessarArquivos`,
  só com `listasDoPortalBenser`) e o que saiu de todas as listas (`conciliar({ zerarAusentes })`; continua marcado ausente).
  **Só a Fortek:** os outros fornecedores seguem com o ausente a null ("ausente não é zero"), porque a lista deles é arquivo
  que pode chegar pela metade; a da Fortek é o portal lido pelo Rise.
- **Custo de quem só está em montagem ou na reserva (09/11/2026, o dono: o 64-997 mostrava R$ 10,54 no Scraper e a lupa trazia o
  preço vazio):** `custoDoFornecedor` (`lib/coleta/impostos.js`) só olhava com impostos, normal e promocional. Agora, sem preço
  de pronta entrega, vale o da Lista de Reserva e depois o da Montagem, **com o IPI por cima** (`precoDeOutraLista`), antes do
  promocional. A mesma ordem em todo lugar que decide o custo: a lupa (`buscaPorPalavras`), o MCP (`marcar.js`), a aba
  Fornecedores (`produtoParaFormulario.js`) e o SQL que segue a varredura (`CUSTO_DA_VARREDURA` em `coleta/banco.js`, no
  fechamento da coleta e no Salvar). Pronta entrega e o "com impostos" gravado continuam vencendo. Testes: `teste:extracao`
  (função pura) e `teste:coleta` (varredura, Salvar e aba). **O vínculo que já existia com preço vazio se acerta no próximo
  Salvar do produto ou na próxima varredura da Fortek.**
  **A lupa do código e a busca por nome da janela do fornecedor** (`buscarItemColetadoPorCodigo` e `buscarItemColetadoPorNome`, `produtos/acoes.js`)
  também usam `custoDoFornecedor` (`custoDoItemColetado`): o dono em 09/11/2026 clicou na lupa do 64-997 e o preço seguiu vazio, porque as duas
  tinham a conta própria (com impostos, normal, promocional) e ficaram de fora da correção. Conferido no PC: a lupa traz R$ 10,54.
- **Primeira varredura (PC, 01/11/2026):** 2.218 produtos (239 novos, 22 ausentes: os itens das listas antigas que não estão
  mais no portal).

**Lista em DÓLAR (NexMind, Shenzhen, 04/11/2026, Opção 1 do dono):** fornecedor estrangeiro fica no MESMO cadastro de
Fornecedor, com dois campos novos (migration `20261104c_moeda_do_fornecedor`): **Moeda da lista** (`moedaLista`, R$/US$) e
**Fator de importação** (`fatorImportacao`, frete + impostos; o dono: "fator 2x", R$ 10 convertidos viram R$ 20).
- **Leitor:** `listaEmDolarDoPdf` (`arquivos.js`): PDF "Product Name | Picture | Unit Price", nome em até três linhas terminando
  em "US$2.95", página fechando em "-- N of M --". **Sem código, sem estoque**: o produto é reconhecido pelo NOME (`N/A`,
  chave `nome:`, decisão do dono); nome repetido na lista (três "2 x AA Battery Case Storage Holder") ganha " (2)", " (3)" na
  ordem da lista. Medido: 654 produtos em 100 páginas, ~8 s.
- **Fotos pela POSIÇÃO na página** (`fotosDaListaEmDolar`): a lista de imagens do PDF NÃO vem na ordem das linhas (a página 10
  devolvia fotos de ESP-01 para linhas de HC-05) e a mesma foto é desenhada em duas linhas. O operador `paintImageXObject` do
  pdf.js dá onde cada foto é desenhada; cada produto fica com a foto cujo centro está mais perto da altura do PREÇO dele (até
  meia linha). Reduzida a 300 px JPEG (~15 KB, data URI). 647 de 654 com foto, conferidas à vista em amostras.
- **Convertido NA GRAVAÇÃO, não na tela** (`moeda.js`, `converterParaReais`): `normal` = US$ × PTAX do dia, `comImpostos` =
  normal × fator, `taxes` = "Importação 100%" (fator 2), e `precoOriginal` (coluna JSON nova em `ProdutoColetado`) guarda o
  dólar, a cotação e o fator. Assim o custo do produto, o Compras, a proposta e o MCP (que leem o preço do fornecedor em reais,
  `custoDoFornecedor`) não precisaram mudar. A conversão é refeita a cada "Atualizar dados" e na rodada de sábado; PTAX fora do
  ar = cotação fixa, com aviso. O fator vem do Fornecedor ligado à fonte (`cambioDoFornecedor` em `coletar.js`) ou de mesmo
  nome; a cotação só é buscada quando a lista é mesmo em dólar.
- **Tela:** coluna Valor do Scraper com "US$ 3,96" pequeno embaixo dos reais (a conta no `title`); cadastro do fornecedor com
  os dois campos ao lado do pedido mínimo. Conferido de ponta a ponta no PC com uma fonte ZZ-TESTE-NEXMIND (apagada): 654
  gravados, PTAX 5,4778, 2ª varredura "0 atualizados".
- **Vínculo sem código segue a lista PELO NOME** (06/11/2026, pedido do dono: "Sim, fazer" o custo dos vínculos da NexMind
  seguir a lista). O custo que segue a varredura casava só pelo código, e a lista da NexMind não tem código: todo item é
  "N/A", e gravar o vínculo com "N/A" faria todos pegarem o preço do último item visto (por isso a tela de Fornecedores já
  grava N/A como código vazio). Agora o vínculo com código vazio ou "N/A" casa com o item **"N/A" da mesma fonte cujo nome é
  igual à descrição do vínculo** (exato; repetido na lista tem " (2)"), em `atualizarCustosDosVinculos` (fechar a coleta),
  `atualizarCustosDoProduto` (Salvar) e `produtoParaFormulario` (a aba abre com o custo da lista). "N/A" nunca casa com
  "N/A" pelo código; item com código não casa pelo nome; nome que muda numa lista nova deixa o custo como estava. Medido na
  VPS: só os 169 vínculos da NexMind (gravados em 06/11 com a descrição = nome da lista) casam, e nenhum vínculo tem código
  "N/A". Teste no `teste:coleta` ("sem codigo: ...").
- **Foto, estoque e preço na aba Fornecedores do Produto sem código** (06/11/2026, pedido do dono ao ver a NexMind sem foto):
  `estoqueDosFornecedores` casava o vínculo só pelo link ou pelo código; vínculo sem os dois (NexMind) casa agora pela
  **descrição no fornecedor = nome do produto na lista**, e a fonte do fornecedor é a de mesmo nome **ou** a ligada ao
  cadastro (`Fornecedor.fonteId`), também para o código. Vale para Compras (mesma função). Conferido no PC só com a Fortek (o
  PC não tem a NexMind; a leitura na VPS não foi feita).

**SITE em moeda estrangeira (SparkFun e Adafruit, 08/11/2026, pedido do dono: "ver a moeda se dólar, euro ou etc e salvar isso na
varredura... ex: $10 (R$ 60) usando a PTAX do Rise"; Opção 1: R$ em destaque, o original embaixo).** Medido no dia: as duas lojas
respondem ao robô, publicam `priceCurrency: "USD"` no JSON-LD e no OpenGraph, e o Rise gravava "R$ 15,95" para US$ 15,95.
- **Leitura só pelo código ISO**, nunca pelo símbolo ("$" é meia dúzia de dólares e "R$" também tem "$"): `ofertaDe` (extrair.js)
  devolve `moeda` da oferta escolhida, `doMicrodata` lê `itemprop="priceCurrency"`, e `normalizarPagina` escolhe (JSON-LD, Microdata,
  OpenGraph `product:price:currency`; `moedaEstrangeira`) e põe `prices.moeda` + `origens.moeda` **só quando não é BRL** (em real a
  chave não entra, senão a assinatura dos 70 mil produtos gravados mudaria). O preço fica na moeda da página.
- **Convertido na gravação da varredura de site** (`gravarDoSite` em `varrerFonte`, coletar.js, nos três `gravarColeta` do site):
  `converterProdutosDoSite` (moeda.js) chama `converterParaReais` com a PTAX do dia (`garantirCotacaoDoDia`) e o fator do Fornecedor
  ligado à fonte (`cambioDoFornecedor`), buscados **uma vez por varredura e só quando aparece dólar**. O promocional vai na mesma
  cotação sem fator. **Só o dólar tem cotação** (`MOEDAS_COM_COTACAO`): euro, libra etc. ficam **sem preço em reais** (`semCotacao`:
  `normal` null, original guardado, tela "€ 7,00 (sem cotação)"), porque gravar o número estrangeiro em `normal` o faria passar por
  reais em todo o sistema. Não há campo de moeda na fonte: a moeda é a que cada página declara. Concorrente estrangeiro não ganha fator.
- **Histórico pelo valor original** (`mudouPreco`, linha.js; `precoOriginal` entrou no select de `gravarColeta`): com os dois lados
  na mesma moeda, a linha do `PrecoHistorico` só nasce quando o dólar ou o fator muda, não quando a PTAX muda (vale também para a
  NexMind). O promocional ainda compara em reais.
- **Telas:** passo "Moeda dos preços" no Testar fonte (ok em dólar; vermelho noutra moeda), prévia com "US$ 15,95" e a nota
  "convertido em R$ pela PTAX do dia na gravação" (o teste não converte: nada é gravado), `teste:fonte` imprime "USD 12.5", e o
  Scraper/aba Fornecedores já mostravam o original embaixo do R$ (`precoOriginalEmTexto`, agora com `simboloDaMoeda`). **Não visto no
  navegador** (o 3000 era de outra sessão); conferido pelo `teste:fonte` da Adafruit e pelo `teste:extracao`.
- **Adafruit lida de verdade (08/11/2026, depois da 1ª varredura do dono: "estoque indeterminado e no site fora de estoque; descrição
  errada; fotos em miniatura e de outros produtos; sem categoria; as características trouxeram vendas em quantidades; alguns anúncios sem
  características, sempre em Technical Details"; `src/lib/coleta/adafruit.js`):** o `itemprop="availability"` é um `<h2>` com o texto
  da vitrine ("No longer stocked"), então `situacaoDe` lê inglês (out of stock / no longer stocked / sold out / backorder → esgotado; in
  stock → disponível) e **os negativos antes dos positivos** ("indisponível" contém "disponível"; bug latente); a descrição mora numa
  `<section class="...description...">` (`descricaoDoBloco` aceita section, além de div, e tira o `<h2>Description</h2>`); a categoria
  vem do `<nav aria-label="Breadcrumbs">` sem Microdata (`categoriaDoNav` em categoria.js, só os links, último recurso de toda loja); as
  fotos vêm pelo sku no nome do arquivo (`<sku>-NN.jpg`), no tamanho 970x728 (a pasta do CDN é só o tamanho, e a galeria genérica trazia
  os relacionados em 100x75); a tabela `quantityDiscount` ("1-4 $12.50 / 5-9 $11.88 / 10+ $11.25") vira **`precosPorQuantidade`**, no
  formato da Santana, e **fica na moeda do site** (cada faixa com `moeda: "USD"`; `converterParaReais` não a converte; `comoMoeda(valor,
  moeda)` em precoTexto.js e o RegrasDeCompra mostram "US$ 11,88", sem imposto por fora) — o dono: "o valor em lote deve respeitar a
  moeda do site"; `especificacoesDeTabela` pula a linha "faixa | preço" em qualquer loja; a ficha é a seção "Technical Details"
  (`fichaDaAdafruit`: só as linhas "Nome: valor" do `tab-technical-details-content`; "Details:" solto e "Revision History" ficam de
  fora), e os títulos em inglês ("Technical Details", "Specifications") entraram no `TITULO_DE_FICHA` geral.
- **SparkFun lida de verdade (08/11/2026, Magento 2 com galeria do Amasty; `src/lib/coleta/sparkfun.js`):** a oferta do JSON-LD não
  traz `availability`, o "In stock" está só em `product-info-stock-sku` (`disponibilidadeDaSparkFun`; os relacionados repetem a
  marcação); a galeria é `"[data-role=amasty-gallery]"` (`galeriaDoMagento` aceita as duas marcas, pula a entrada `"type":"video"` —
  miniatura do YouTube — e, **com a galeria do Magento lida, a galeria genérica pelos `<img>` não entra**: o banner "RTK Facet" de outro
  produto mora na mesma pasta `/1/9/` e saía como última foto de todo anúncio); a ficha é a aba "Features & Specs" (`fichaDaSparkFun`:
  `<p><strong>Peça:</strong></p>` vira linha sem nome, `<li>` vira "nome: valor" ou linha sem nome, `I<sup>2</sup>C` → I²C, nota
  `[1]` sai); os documentos são **todos** os links da aba "Documentation" (`documentosDaSparkFun`, 30 no KIT-20683 contra 9 da regra
  geral), com o grupo da peça no título ("BME280: Datasheet"); o MPN igual ao código é a loja repetindo o SKU (o dono conferiu).
  Só a `moeda` do primeiro commit chegou à VPS; o resto está na main SEM deploy; produtos já gravados só mudam na próxima varredura.
- **Waveshare (08/11/2026, o dono: "não estou conseguindo varrer"):** o `robots.txt` pede `Crawl-delay: 60` (uma visita por minuto) e o
  Rise respeita (`janelaDe` em buscar.js, nunca menos que o pedido): o Testar fonte (até 25 páginas) passa de 20 min e a varredura de
  um catálogo de milhares de produtos levaria dias. Magento 1 (`skin/frontend`), sitemap só de categorias. **Opção 2 do dono no mesmo
  dia ("vamos tentar a opção 2"): ritmo próprio** em `src/lib/coleta/ritmo.js` (módulo de dados: `waveshare.com` = 5 s, 12 visitas por
  minuto), que `janelaDe` usa no lugar do Crawl-delay, nunca abaixo dos 2 s do Rise; o passo "robots.txt analisado" do Testar fonte diz
  "pede 60s entre visitas; o Rise usa 5s (ritmo próprio, decisão do dono)". Site novo com a mesma decisão entra na lista, não no código.
  Risco assumido: bloqueio pelo site. **Leitura (mesmo dia):** o Testar fonte dava 0 válidos porque o sitemap lista as 300 categorias
  ("/product.htm", "/product/<...>.htm") antes dos 2.384 produtos da raiz ("/5inch-hdmi-amoled.htm"), todas ".htm", e a amostra de 8
  endereços abria só categoria. Agora **SparkFun e Waveshare ordenam o sitemap pela `<priority>`** (produto 1.0, categoria 0.5, rotas
  internas 0.2; `lerSitemaps` devolve `prioridade` em cada item, `grupo` em colher.js só a usa nesses dois domínios, porque em outras
  lojas a prioridade pode estar invertida). Isso também resolveu o erro do dono na SparkFun com a **"Amostra variada"** ligada (os
  endereços já vistos saíam e sobravam categorias: 0 válidos em 11 páginas); conferido com 2 rodadas seguidas nas duas lojas, 3
  produtos novos em cada. `waveshare.js`: ficha pela grade de ícones (`igKey`/`igValue`, só nas telas) e `precosPorQuantidade` pela tabela
  `waveshare_view_table` ("1~9" usa o preço da página), na moeda do site. **Fica sem:** categoria (o breadcrumb só mostra o SKU) e
  descrição boa SÓ NO INÍCIO: depois o dono pediu a descrição completa e o Wiki — `descricaoDaWaveshare` lê a aba `tab-description` inteira (títulos em linha, listas com "- ", sem imagem, teto de 20 mil caracteres; vence o JSON-LD) e `documentosDaWaveshare` põe cada link `waveshare.com/wiki/<página>` da seção Downloads como documento "Wiki: <página>". O preço é o que a página
  exibe (STM32-QFP144: US$ 110,99, enquanto a tabela de faixas dele mostra US$ 108,99 para 1 unidade: não conciliado).
- **Página Shopify lida pelo `ProductJson` (Teknimas, teknimas.com.br, 08/11/2026; `src/lib/coleta/shopify.js`):** o dono viu o
  produto sem código ("está em referência no site"), sem as fotos e com a descrição cortada ("está no dropdown descrição"). A página
  não tem JSON-LD nem `itemprop="sku"`, mas o tema embute o produto inteiro num `<script type="application/json"
  id="ProductJson-...">` (o mesmo objeto do `/products/{handle}.js`). `produtoJsonDaPaginaShopify` tira dali o **código**
  (`variants[].sku`, só quando todos os variantes dizem o mesmo; a "Referência: TKA0243" da tela), as **fotos** (`images[]`, a galeria
  inteira e na ordem; a genérica trazia só o og:image recortado em 1200x1200 mais dois logos da loja da mesma pasta `/cdn/shop/files/`),
  a **descrição** completa do dropdown (`description` em HTML; o og:description tinha 320 dos 1.825 caracteres) e a **categoria** como
  último recurso (`type`, "Industrializados"). Vale para toda loja Shopify com o `ProductJson` na página. A ficha fica vazia nela: a
  loja escreve "Especificações Técnicas: Marca: ...; Modelo: TP 72; ..." num parágrafo só, sem lista. **Cloudflare:** o site barra o
  IP da casa (403 com o desafio em toda URL, inclusive robots.txt e sitemap), mas responde normal à VPS: o diagnóstico foi feito com a
  página baixada pela VPS; nenhuma tentativa de contornar o desafio. Produtos já gravados só mudam na próxima varredura.

**Janela do fornecedor no cadastro de Produto** (06/11/2026, pedido do dono): o lápis e o "Adicionar fornecedor" abrem uma
janela larga (`JanelaDoFornecedor` em `Fornecedores.jsx`, moldura `Janela` das Licenças, "Sair sem salvar?", portal no
`<body>`) no lugar da linha de campos na tabela. A **Descrição no fornecedor busca por nome enquanto se digita**
(`buscarItemColetadoPorNome`, 350 ms, todas as palavras no `buscaTexto`, 20 resultados com foto e preço, US$ quando a lista é em
dólar); com o fornecedor escolhido, só a lista dele. Escolher preenche descrição, código, preço e link e mantém Obs e
adicionais. O Enter não salva (a janela usa `<div>`: no React ela continua dentro do `<form>` do produto).
A **lupa do código relê o banco e aplica sozinha** (07/11/2026, pedido do dono: o preço da Fortek estava velho e a lupa só abria
uma lista sem preço): com um item só daquele código na lista do fornecedor escolhido, troca descrição, preço e link na hora
e mostra "Atualizado da lista de Fortek: R$ 8,06" (check verde, 4 s); com mais de um, abre a lista, agora com o preço
(`fornecedor` em `BuscaColetadoPorCodigo`; a aba Concorrentes não passa o fornecedor e continua só com a lista).

**Fator do fornecedor (embalagem)** (06/11/2026, pedido do dono: "a fortek vende resistor em lote de 5000, mas eu vendo
avulso"; Opções escolhidas: pedido em caixas e custo com 4 casas). O campo `ProdutoFornecedor.fator` já existia para o
AliExpress (28/10) e agora vale para todo fornecedor, com o campo **Fator** na janela do fornecedor (bolha "i", mostra o
"R$ x / un."). Migration `20261106b_fator_do_fornecedor`.
- **Custo:** `precoFornecedor` é o preço da UNIDADE DO FORNECEDOR (a caixa) e `precoCusto` = `precoFornecedor / fator` +
  adicionais, por unidade do Rise, em **4 casas** (`custoTotal(preco, soma, fator)` em `custoAdicionalRegras.js`; o SQL da
  varredura em `coleta/banco.js` usa `ROUND(custo / v.fator + adicionais, 4)`). `precoCusto`, `precoFornecedor`,
  `Produto.custo` e `ItemDoPedidoDeVenda.custoUnitarioCongelado` passaram a `DECIMAL(12,4)`: R$ 61,10 / 5000 = R$ 0,0122
  (com 2 casas virava R$ 0,01). A tela mostra custo abaixo de R$ 1 com até 4 casas (`custoNaTela`) e "R$ 61,10 / cx 5.000"
  embaixo. **O Bling continua recebendo 2 casas** (`custoOuNull`, nunca medido com 4).
- **AliExpress:** o `precoFornecedor` dos vínculos com fator era o preço POR PEÇA; a migration multiplicou pelo fator (na
  VPS, 3 vínculos: 120740 ×5, 192002 ×50, 900907 ×200) e `atualizarCustoDosVinculos` grava custo × fator. O item do pedido do
  AliExpress continua em unidades do Rise (`ItemDoPedidoDeCompra.fator` = 1; as linhas convertem).
- **Compras:** o item é em CAIXAS, com o preço da caixa, e guarda o fator do vínculo (`ItemDoPedidoDeCompra.fator`). O popup
  do mínimo sugere `caixasPara(máximo, fator)` (para cima) e mostra "cx com N un."; a linha do pedido mostra "cx = N un.";
  o lançamento é em caixas e entra caixas × fator no Rise e no Bling (`unidadesNoRise`), o desfazer tira o mesmo; o "a
  caminho" (`aCaminho`, a lista do mínimo, o MCP) é em unidades. O PDF não mudou (caixas × preço da caixa = o que o fornecedor
  fatura). O MCP devolve `fator` nos fornecedores e nos itens, e `montarPedidoDeCompra` recebe quantidade em caixas.
- **Testes:** `teste:coleta` (custo ÷ fator) e `teste:compras` (a caminho × fator, caixas para cima, popup, item, lançar e
  desfazer 1 cx = 5000).

**Regras por fornecedor** — `src/lib/coleta/fornecedores.js`, dado e não código:

- **Fortek — `sufixoDeCarga`.** `02-268-A` é o mesmo item que `02-268`; o sufixo é a carga.
  Confirmado pelo dono em 31/08/2026. Junta 153 pares a mais (1911 contra 2064). **Vale só
  para ela**: noutro catálogo `-2` pode ser voltagem ou versão, e juntar apagaria produto.
- **Nightech — `mesclarSiteComArquivo`.** O site tem foto, texto de venda e endereço; a
  planilha tem preço e saldo. Mesmo código = um produto.
  - **`foraDaListaEsgotado` (05/11/2026, pedido do dono: "caso o produto não esteja na lista varrida deve constar como
    indisponível"):** o produto do site que não tem linha na planilha ficava "disponível" (o site diz isso no catálogo
    inteiro) e sem preço. Agora `esgotarForaDaLista` (`arquivos.js`, depois do `juntarListas` em `reprocessarArquivos`)
    põe estoque 0 / `OUT_OF_STOCK` com a origem "fora da lista do fornecedor", e o que saiu da planilha também fica com 0
    (`zerarAusentes`, a regra da Fortek). **Só a Nightech:** o arquivo da R&AC é um orçamento com os itens pedidos. Vale
    na próxima "Atualizar dados" dela (reiniciar o worker).

A mesclagem em si mora em `src/lib/coleta/mesclar.js`, **sem imports**, usada pelo servidor
(duas listas) e pela tela (site + arquivo). Duplicá-la faria as duas divergirem em silêncio.

- **Quem chega primeiro vence**, e quem chama decide a ordem: pronta entrega antes da
  reserva; site antes da planilha.
- **Descrição: vence a mais longa**, não a primeira.
- **Fotos somam, a nova por último.** Site primeiro (resolução de venda), planilha depois
  (miniatura de conferência). A primeira é a que vira miniatura na tela.
- **`aChegar` SOMA** quando o mesmo produto vem em duas cargas. Manter só a primeira
  descartava a segunda em silêncio — 13 casos com `65-361` e `65-361-2` na mesma lista.

**A prévia mostra 3 produtos, o arquivo tem centenas.** Por isso a ação devolve também um
`porCodigo` — índice do arquivo inteiro, **sem imagem e sem descrição** (são os campos
pesados). Sem ele a mesclagem tentava casar 3 sorteados com 3 do site e quase nunca
acertava, o que fazia a regra *parecer* quebrada.

**O total da fonte é um TETO.** Site + arquivo − códigos conferidos nos dois. O teste abre
três páginas, então só três casamentos são confirmados; os outros produtos do site podem
estar no arquivo também. O passo na tela diz quantos foram conferidos, em vez de fingir
precisão.

**Impostos** — `src/lib/coleta/impostos.js`. Distribuidor cobra por fora: a Benser escreve
*"Preço unit. sem IPI"*. `prices.comImpostos` guarda o valor somado, e `taxes` diz quais
entraram. **Só rótulo conhecido** (IPI, ICMS, ICMS ST, FCP, PIS, COFINS) e alíquota entre 0
e 100 — varrer atrás de qualquer `%` traria desconto e garantia para dentro do custo. O
imposto sai das especificações: ele tem campo próprio, e repetir diria a mesma coisa duas
vezes.

**O arquivo entra pela tela, não pela linha de comando** — feito em 01/09/2026. O
fornecedor manda a lista por e-mail ou WhatsApp; o operador anexa na linha da fonte, em
`ArquivosDaFonte.jsx`, e "Atualizar dados" reprocessa **o último arquivo de cada tipo**.

- Os originais vão para `dados/coleta/<domínio>/arquivos/` (`guardarArquivosOriginais`);
  quais são e quando chegaram, para `FonteColeta.listaArquivos` e `listaEnviadaEm`. Fora do
  git e fora de `public/`, igual às fotos de produto.
- **O nome do arquivo vem do navegador e é dado de terceiro.** Passa por
  `path.basename` e `replace(/[^\w.\- ]/g, "_")` antes de virar caminho: `../../.env` é um
  nome de arquivo perfeitamente válido para quem envia, e sem isso seria um destino de
  escrita perfeitamente válido para nós.
- **Teto de 24 MB, conferido nos dois lados.** No cliente para dar recado, no
  `next.config.mjs` porque acima disso o 413 vem **antes** do nosso código — a planilha da
  Nightech tem 16 MB.
- Reprocessar é `reprocessarArquivos`, o mesmo caminho da leitura de arquivo: a tela não
  ganhou um segundo extrator.

**Conciliação: o que some da lista não é apagado** — `src/lib/coleta/conciliar.js`, sem
imports, testado em `npm run teste:extracao`. Combinado com o dono em 01/09/2026:

- Novo entra; conhecido atualiza; **ausente fica, com o saldo a `null`**.
- **Ausente não é zero, e a distinção é o ponto todo.** "Esgotou" é afirmação do
  fornecedor; "não veio na lista" é observação nossa. Gravar `0` poria na boca dele um
  número que ele não disse — contra a regra que vale no resto do sistema. O motivo fica em
  `ausente.desde/motivo` e em `origens.quantidade`, para a tela dizer qual dos dois casos é.
- Apagar jogaria fora código, descrição, fotos e NCM — caros de obter — por causa de uma
  linha que não veio, e o item costuma voltar na semana seguinte.

**A trava de queda: uma lista pela metade é recusada inteira.** `quedaSuspeita`, teto de
50%. Não é hipótese: um upload parcial da Fortek chegou com 512 produtos contra 1.911
guardados, e teria marcado **73% do catálogo como ausente sem um erro na tela**. Foi
recusado, e os 1.911 ficaram intactos.

- A causa concreta é a Fortek mandar **duas** listas — pronta entrega e reserva. Enviar só
  uma marca como ausente todo produto que só existe na outra. Vale igual para exportação
  truncada ou da aba errada.
- **Só compara arquivo com arquivo.** A colheita do site traz 20 produtos e o arquivo traz
  1.900: comparar os dois acusaria queda em toda troca de caminho, e o aviso viraria ruído
  que se aprende a ignorar.

**Ainda em aberto:** a unidade de venda — a Santana publica *Múltiplo de venda: 100*, e
preço por embalagem comparado com varejo engana.

**Fornecedores com conta, ainda não ligados** — `FORNECEDORES.md`, na raiz. São 32 contas
que o dono já tem, registradas a partir de 01/09/2026.

**Nomes não entram no código.** Uma primeira versão colocou a lista dentro de
`src/lib/coleta/fornecedores.js` e o dono recusou em 01/09/2026: o arquivo de regras é
lido pelo `regrasDoFornecedor` a cada coleta, e uma lista de intenção ali passa a parecer
configuração ativa — alguém acabaria iterando sobre ela. O `.md` na raiz não tem `export`,
ninguém o importa, e ele volta à conversa só quando o dono pedir um nome.

Ter a conta não é ter o fornecedor ligado: implementar um deles começa por descobrir como
o dado chega — vitrine pública, portal atrás de login ou arquivo exportado —, e só então
decidir entre coleta e importação. **Site só está anotado onde o dono deu** (hoje doze). A
**Solda Fria** é a mais adiantada — é a loja em que a plataforma OpenCart foi conferida em
`plataformas.js`, então só falta cadastrá-la como fonte.

Arquivos de origem em `C:/Users/pesso/Downloads/`.

### Sites que exigiram tratamento próprio

- **Santana (santanaimport.com.br): portal B2B, preço SÓ com login, varrido POR CATEGORIA** —
  implementado em 17/09/2026. Plataforma Add Suite, ASP.NET WebForms. Leitor em
  `src/lib/coleta/portal-addsuite.js`, regra (ritmo, itens por página) em `fornecedores.js`
  (`portal`), reconhecida **só pelo domínio** (`portalDoEndereco`): pelo nome, um concorrente
  "Santana Eletrônicos" viraria portal.
  - **Como o dono usa:** cadastra com o link de UMA categoria e o login. O teste entra e lê a
    primeira página (12 itens). Depois, em **Categorias** na linha da fonte, adiciona ou remove
    links e troca o login. A varredura lê só as categorias da lista.
  - **Onde mora:** `FonteColeta.categorias` (`[{url, total, lidos, varridaEm, adicionadaEm}]`) e
    `credencialCifrada` (`{usuario, senha}` com `lib/crypto.js`) + `credencialAtualizadaEm`,
    migration `20260917_fonte_portal_login`. **Não em `Conexao`**: lá é uma linha por serviço
    (enum único), e o login é de cada fornecedor. A tela só recebe `temLogin`.
  - **Sem login:** nome, código, foto, NCM, EAN, peso e dimensões; no preço, *"Faça o Login para
    visualizar o preço"*. Nenhum JSON-LD, Microdata ou OpenGraph com preço.
  - **Login sem captcha:** GET em `/minhaconta/identificacao`, POST com os campos ocultos
    (`__VIEWSTATE`...), `__EVENTTARGET=ctl00$ContentPlaceHolder1$lkEntrar`, `tblogin` e `tbSenha`.
    302 para `PainelCliente`; sessão = cookie `ASP.NET_SessionId`. Quem prova que entrou é o link
    `SAIR` (`PainelCliente` aparece também no anônimo). Por isso `obter` (`http.js`) ganhou
    `metodo`, `corpo`, `seguir: false` e `setCookie`: o cookie chega na resposta do POST.
  - **A lista da categoria dispensa a página do produto.** A página da categoria chama
    `/handlers/departamento/CategoriaResult.ashx?categoria=&subcategoria=&qtdePorPagina=&paginaAtual=&ordenacao=`,
    que devolve JSON com `html` e `total_registros`. Cada item traz link com `?sku=`, código
    (`data-sku`; esgotado só tem `Ref:`), preço, IPI %, ST em R$, preço com impostos, caixa
    inner/master, faixas de quantidade, múltiplo de venda (`adicionarMaisVitrini('sku', 5)`) e botão
    de comprar. Sem quantidade em estoque, e sem marca (só na página do produto).
  - **Link → parâmetros:** último trecho = `subcategoria`, penúltimo = `categoria`; um trecho só é
    a `categoria`. Categoria termina em **`.html`**, produto em **`.htm`**: aceitar os dois
    cadastraria página de produto como categoria (o teste pegou).
  - **A paginação repete e pula produtos.** Empates na ordenação: na Componentes (7.068), a página
    40 de 100 veio inteira com itens das 34 e 35. A leitura nunca para na página repetida, vai até
    `ceil(total/porPagina)` e repassa nas ordenações 0, 1 e 2 enquanto a categoria não fechar o total.
  - **Peso:** cada item traz foto em base64 (~150 KB); descartada antes de ler.
  - **Compra em lote e múltiplo de venda NÃO são característica** (o dono, 17/09/2026, repetindo).
    Campos próprios em `ProdutoColetado` — `precosPorQuantidade` (`[{rotulo, minimo, maximo, preco}]`)
    e `multiploVenda` —, migration `20260917_compra_em_lote`, e caixas próprias ao lado de Pronta
    entrega (`RegrasDeCompra.jsx`, na prévia e no detalhe). Vale também para o múltiplo das
    planilhas (`arquivos.js`). Na assinatura, os dois só entram quando existem (`undefined`), senão
    a primeira varredura depois deles reescreveria todas as fontes; no banco, ausência grava null.
  - **Marca e EAN não vêm na lista** (só na página do produto, 1,5 MB cada). O dono decidiu NÃO abrir
    a página na varredura: o leitor grava em `origens.brand/ean` o aviso *"nao vem na lista: veja no
    link do produto"*, e a tela o mostra sob o campo vazio. Só este leitor grava o aviso — vale só
    para a Santana.
  - **Exceção desde 23/10/2026: o item INDISPONÍVEL tem a página aberta para pegar o preço** (pedido do dono, Opção 1).
    Na lista ele vem sem preço nenhum (só nome, "Ref:" e "Avise-me quando chegar"); a página traz o quadro "Detalhes
    do preço" (`pPrecoUnitario` sem IPI, `pIPI` e `pST` em reais, `pPrecoUnitarioComImposto`), lido por
    `precoDaPaginaDoProduto` (`sessao.lerProduto`, mesmo ritmo de 30 s). Medido na VPS: 269 de 7.100 sem preço, ~2h15 a
    mais por varredura. Conferido no portal real: 010-0461 indisponível = R$ 47,25 + IPI 3,07 (R$ 50,32); 075-3010
    disponível dá na página o mesmo 6,16 / 6,56 da lista. Página que falha não para a varredura; corte de conexão para.
    Marca e EAN continuam não sendo lidos.
  - **Status:** o leitor grava `IN_STOCK`; a prévia só conhecia `AVAILABLE` e mostrava
    "Indeterminado". Acrescentado ao mapa da `PreviaProduto`.
  - **BLOQUEIO medido:** a 2 s entre pedidos, ~150 pedidos no dia (listas de 1,5 a 15 MB), a Santana
    passou a cortar a conexão (`ECONNRESET`) **só para o user-agent do sistema**. Voltou em menos
    de 1 h. **Não se troca o user-agent para contornar.** Ritmo agora **30 s**, 50 itens por página;
    `ECONNRESET` encerra a varredura com recado. A 30 s, 500 produtos levaram 6,8 min, sem bloqueio.
  - **Só segue redirecionamento para o próprio portal** (`ehDoPortal`: mesmo esquema, porta e host, com ou sem
    `www.`): o cookie de sessão vai em TODO pedido da sessão, e um redirecionamento para outro site, ou um open
    redirect no portal, o levaria junto. Outro destino interrompe a varredura com recado (revisão de 08/10/2026).
  - **Sem retomada:** paginação que repete não permite pular página já lida. A queda recomeça, mas
    os lotes (uma página por lote) ficam gravados.
  - **Sem `?sku=` a página do produto mostra o padrão do modelo** (R$ 0,00, "indisponível") — só
    importa para quem abrir produto avulso; a coleta não abre.
  - **Termos de uso:** site para clientes com login; proíbem reproduzir conteúdo "para fins
    comerciais", sem falar de acesso automatizado. Uso decidido pelo dono.
  - **Scripts de investigação** (`scripts/teste-login-santana.js`, `teste-categoria-santana.js`)
    leem `SANTANA_USUARIO`/`SANTANA_SENHA` do `.env`. A coleta de verdade usa o login cifrado da
    fonte; as linhas do `.env` podem sair quando os scripts não forem mais usados.

- **Magazord (Proesi, 04/11/2026): o produto inteiro vem num JSON da página** (`const dataProduct = { ..., produto: {...} }`),
  porque a tela é montada no navegador. O JSON-LD só traz a 1ª foto e a descrição numa linha só, e o dono viu a Proesi entrar
  sem a 2ª foto e sem características. Leitor `src/lib/coleta/magazord.js` (`dadosDaMagazord`), ligado no `normalizarPagina`:
  todas as fotos de `midias` na ORIGINAL (sem o `?ims=fit-in/600x600`, 39 KB contra 13 KB; `versaoGrande` faz o mesmo com a
  do JSON-LD, então não repete), a descrição do HTML da loja (um parágrafo por linha; vence o JSON-LD), as `caracteristicas`
  declaradas ("Tamanho") e a ficha dos parágrafos depois do título "Dados Técnicos" (`fichaDaDescricaoMagazord`, linha sem
  dois-pontos entra sem nome; a regra geral da descrição encerrava a ficha nela), e o estoque somando `estoque_depositos`.
  **A Proesi bloqueia a VPS (HTTP 403)**: cadastrar com "Cadastrar para varrer pelo PC".
- **Código G (codigog.com.br, front próprio, 05/11/2026)**: `src/lib/coleta/codigog.js` (`dadosDaCodigoG`). O JSON-LD traz o
  preço do **pix** como `price` (269,80 contra 284,00 no cartão) e a descrição cortada em 155 caracteres. O normal é o de cartão
  (`data-amount` do botão `btn_carrinho` em centavos, ou o "ou R$..." de `sem_desconto`); o "Por R$..." de `price` antes de "à vista
  no PIX" entra como à vista; "De R$..." (`old-price`) é o riscado e não vale. A descrição é o `produto-desc` sem o rótulo da aba e
  sem o aviso "*Imagens meramente ilustrativas", e a ficha ("Dimensões da fresa", "Haste: 12mm") sai dela pela leitura sem título.
  Esgotado não tem painel de preço (fica o preço do JSON-LD) mas tem a descrição. Fotos: cada uma vem em `_pp`, `_p` (webp e jpg) e
  `_g`; `versaoGrande` leva todas para `https://…/fotos/produto/webp/<id>/<nome>_g.webp` (4 fotos em vez de 9). **A página
  redireciona para `http://`** (o sitemap lista `https://…/item-Fresa…` e a loja responde `http://…/item-fresa…`): o og:image
  continua https e em `/fotos/produto/62/…_p.jpg`, e a galeria (relativa, em `/fotos/produto/webp/62/`) caía fora por "outro
  diretório" — a fresa 62 ficava com 1 foto de 4 (dono, 05/11/2026). `diretorioDaImagem` compara pelo host sem o esquema e
  `partesSemDimensao` ignora o `webp` de formato; o `versaoGrande` da Código G fixa https.
- **"Amostra variada" do teste de fonte voltava zero (CNC Fresas e Código G, 05/11/2026), três causas, todas gerais:**
  (1) o catálogo da Tray lista o produto DESATIVADO (`available: "0"`, link para "Produto não encontrado"; 360 dos 508 na
  CNC Fresas) e o teste lia só a 1ª página (9 ativos): `lerCatalogo` ganhou `aproveitavel` (só o ativo e ainda não mostrado
  conta para o limite) e a colheita abre os ativos primeiro (os desativados continuam sendo abertos, por último);
  (2) `pareceProduto` tomava `/land-…-18.html`, `/departamento-…`, `/categoria-…` e `/subcategoria-…-N.html` por produto, e o
  sitemap da Código G lista 285 delas antes do 1º `item-…htm` (`listagemComPrefixo` em `descobrir.js`; agora são listagem);
  (3) o produto guarda o endereço FINAL (a Código G redireciona `https://…/item-Fresa…` para `http://…/item-fresa…`) e o
  "já mostrado" não casava com o do sitemap: o `evitar` compara também sem esquema e sem caixa (`chaveSolta`, só no teste).
  **O "0 em 25 páginas" da CNC Fresas depois da correção era tela velha** (sem F5): o log do servidor mostrou que só as duas
  primeiras chamadas levaram 59 s (25 páginas × 2 s) e todas as seguintes 14–19 s (4 páginas, 3 válidos).
- **Página que não abre agora é contada e nomeada (05/11/2026):** a colheita jogava fora o `erro` de cada `tentarUrl` e do
  `rastrear`, e um site que responde 429/503 ou corta a conexão aparecia como "0 válido(s) em N página(s)" com o motivo "o
  site não publica JSON-LD" — culpa do site quando nenhuma página chegou. `falhas` (por motivo) em `colher.js`, somando as do
  `rastrear` (campo novo `falhas` no retorno); o passo "Produtos encontrados" ganha "— N não abriram: HTTP 429 (6×)" e, quando
  metade ou mais das páginas falhou e nada foi achado, o motivo diz que o site está recusando ou limitando o acesso e
  para tentar em alguns minutos. Conferido com uma loja falsa em 127.0.0.1 que devolve 429 nas páginas de produto.
- **Yampi (Engenharia FSI, 05/11/2026)**: `src/lib/coleta/yampi.js` (`dadosDaYampi`) lê o `window.data = {"product":{"data":...}}`
  da página: todas as fotos (`images.data`), `price_sale` como normal (com promoção `price` é o riscado), `pix.price` como à vista,
  o saldo somando `skus.data[].total_in_stock` e a situação por `stock_status`, e a categoria pelos `breadcrumbs`. O JSON-LD só tinha
  nome, código, uma foto e o preço. Amostra de 15 produtos conferida (estoque com número, esgotados com 0). Produto com variações
  ficaria como um só (nenhum na FSI).
- **Nuvemshop (Oceantech, 09/10/2026): cada tamanho é um produto.** Leitor em `src/lib/coleta/nuvemshop.js`
  (`variantesDaNuvemshop`), ligado em `normalizarPagina`. A página tem só UM item no JSON-LD, que descreve a primeira
  variante sem nenhuma opção escolhida, e o resto está no JS `LS.variants` (uma linha por variante). No "Fuso com Castanha
  SFU 2005" (24 tamanhos, 250 a 2200 mm) o JSON-LD trazia o **código 1156** (a de 250 mm), o **preço 297** (o RISCADO dela;
  ela é vendida a 267) e o **saldo 178** (a SOMA dos 24 tamanhos); a tela da loja mostrava o preço do tamanho escolhido.
  - **Cada variante vira um produto** (decisão do dono): código = o `sku` da variante, nome = o da página + as opções
    (`... SFU 2005 - 250 mm`), e a opção entra também na ficha (`Medidas: 250 mm`). Variante única mantém o nome da página.
    O MPN e o EAN da página saem quando há várias variantes (são do produto inteiro). Variante sem `sku` entra como `N/A`.
  - **Preço normal = o que a loja cobra** pela variante (`price_number`); o riscado (`compare_at_price_number`, só a de 250 mm
    tem) **não é preço vigente** e fica só na origem, a mesma regra da Tray em promoção. **O preço no pix**
    (`price_with_payment_discount_short`, 5% abaixo) vai como **promocional**, só informação. A tela da loja NÃO mostra o pix
    por variante (só "5% de desconto pagando com Pix"): o número está no JS.
  - **Saldo = o da variante** (`stock`). A página não o mostra ao cliente, mas é o número que a própria loja usa para liberar
    a venda (`available` vem dele), então é tão confiável quanto o estoque dela. `stock: null` = a loja não controla (fica
    sem número, nunca zero); `stock: 0` = esgotada.
  - **Documentos: só os da descrição** (`data-store="product-description-<id>"`). O menu e o rodapé repetem "Catálogo de
    produtos" (link do Drive) em toda página. Vale para toda Nuvemshop. Link que aponta para a própria página (`href="#"`)
    também não é mais documento, em qualquer plataforma.
  - **Fonte chaveada 36V (mesmo dia): três defeitos.** (1) **Acento:** `decodificar` (`texto-html.js`) procurava a
    entidade pelo nome em minúsculas, e `&Iacute;` virava "í" ("CARACTERíSTICAS"). Agora o nome exato vence, e maiúscula
    fora da tabela volta em caixa alta. **Vale para todas as lojas**: quem escreve entidade em maiúscula terá a descrição
    regravada na próxima varredura (é correção). (2) **Foto repetida:** a Nuvemshop põe tamanho e formato no NOME
    (`-480-0.webp`, `-640-0.webp`, `-1024-1024.png` são a mesma foto); `semRepetir` tira isso da identidade só no CDN
    `mitiendanube.com`, fica com a maior e passa `http://` para `https://` (a tela em https bloqueia a foto em http).
    (3) **Categoria:** o dataLayer só tem o primeiro nível ("ELETRÔNICA"); hoje vem o caminho do breadcrumb
    do JSON-LD ("ELETRÔNICA > FONTES DE ENERGIA"), pelo leitor genérico de `categoria.js`.
  - **A home virava produto (mesmo dia).** A home e as categorias da Nuvemshop trazem um Product no JSON-LD por card da
    vitrine (26 na home da Oceantech), e o primeiro virava produto com o link da home, o resumo cortado do card, o logo
    da loja como foto e o "Catálogo de produtos" do menu como documento. Era isso que a prévia do "Buscar dados" mostrava.
    `ehListagemDaNuvemshop`: página do CDN `mitiendanube.com` SEM sinal de produto não rende produto. Sinais de produto,
    qualquer um: `og:type` "nuvemshop:product" ou `<body class="template-product">`. **O `LS.variants` NÃO é sinal:** produto que
    saiu da loja continua no sitemap, e o endereço responde 200 com "A página solicitada não existe" e "Produtos em destaque",
    com o `LS.variants` do primeiro destaque (o redutor 2511 da Policomp virava o spindle de R$ 862,90). A classe do `<body>`
    sozinha não bastou: o tema da Policomp (`lojapolicompcomponentes.com.br`, 10/10/2026) não põe classe nenhuma, e a home
    (19 Product no JSON-LD) voltou a virar produto com o link da home. O `policompcomponentes.com.br` é o site
    INSTITUCIONAL (phpwcms, sem preço nem carrinho): a loja é o outro domínio.
  - **Ficha sem título com item solto** (`fichaSemTitulo`, vale para toda loja): numa lista MARCADA ("- "), item sem
    dois-pontos ("- Rosca Direita") entra sem nome e não quebra mais a sequência, e o nome pode ter até 5 palavras
    ("Máxima Folga Fuso Axial"). Continua exigindo 3 pares "Nome: valor" (lista de propaganda com um par não vira ficha).
  - **Efeito:** a Oceantech sai com mais produtos que páginas (24 de uma página). A varredura continua tratando a página uma vez.
    Os produtos já gravados dela só se corrigem na próxima varredura, e o worker do PC (`worker:pc`) precisa ser reiniciado
    para carregar o código novo.
- **R&AC (rac.tec.br, 10/10/2026): catálogo em UM arquivo JavaScript, sem página de produto nem preço.** O dono pediu para
  varrer e o coletor de páginas devolvia zero. O `index.html` carrega `js/produtos-data.js`
  (`window.PRODUTOS=[{codigo, descricao, imagem, pagina_pdf, imagem_compartilhada, ...}]`, 2.195 itens, 590 KB) e a busca roda
  no navegador. Atacado e varejo por orçamento no WhatsApp: **não há preço, estoque, marca nem endereço por produto, e a categoria não vem no dado.**
  - **Leitor:** `src/lib/coleta/catalogo-js.js` (`listaDoCatalogoJs` lê o array como JSON, NUNCA executa o arquivo;
    `produtoDoCatalogoJs`; `colherCatalogoJs`, que baixa por `buscarPagina`, então robots.txt e ritmo valem). Ligado por
    dado em `fornecedores.js` (entrada `rac`, `catalogoJs: { caminho }`, reconhecida **só pelo domínio** em
    `catalogoJsDoEndereco`), em `varrerFonte` (`varrerCatalogoJs`, grava de uma vez e vale a trava de queda de 50%) e em
    `testarFonte` (3 itens de amostra, resultado "PARCIAL" por não haver preço, o que é o desenho do site).
  - **Categoria = a "família" que o site mostra no card** (pedido do dono em 10/10/2026, com o print de "Buzzers"): o site a
    deduz da descrição por uma lista em `js/catalogo-inicial.js` (`const families=[['Buzzers','BUZZER'],...]`, 90 famílias,
    a primeira expressão sem caixa que casa vence, senão "Componente eletrônico"). `familiasDoCatalogoJs` lê essa lista como
    texto a cada coleta (não copiamos: o site a muda), e a categoria sai com a origem "família do site, deduzida da
    descrição". Sem a lista (arquivo fora do ar) a categoria fica vazia, sem derrubar a coleta. Medido: 2.195 itens em 84
    famílias, 57 em "Componente eletrônico" e os 6 buzzers do print.
  - **Preço pelo ORÇAMENTO em PDF** (pedido do dono em 10/10/2026, arquivo "ORÇAMENTO 4 HOBBY.pdf" de 09/10/2026): o
    fornecedor manda um orçamento, não a tabela. **49 itens de 2.195**, cada linha "qtde CÓDIGO - descrição abreviada, unitário,
    total". `orcamentoDoPdf` (`arquivos.js`) lê as linhas (antes o leitor de PDF achava 0 produtos neste formato) e o produto
    entra pelo caminho de arquivo. **O vínculo é pelo código RAC**, exato; a descrição do orçamento é abreviada e NÃO serve
    para casar. Os 49 códigos existem no catálogo.
    - **Preço = o unitário COMO IMPRESSO** (decisão do dono, Opção 2): ele vem arredondado ao centavo e diverge do total ÷
      quantidade em 8 itens (RAC4136: 0,18 × 300 = 54,00 contra 52,91 no papel; RAC5339: 2.000 × 0,19 = 380,00 contra
      388,01). Se um dia o dono quiser o preço exato, é total ÷ quantidade: uma linha em `orcamentoDoPdf`.
    - **Sem faixa de quantidade na tela** (o dono mandou tirar em 10/10/2026): o orçamento só dá o `prices.normal`. O preço vale
      para a quantidade orçada, mas isso não é mostrado. A quantidade do orçamento **não é estoque**: o campo se chama
      `unidades_orcadas`, porque o leitor genérico casa "qtd" e "quantidade" por prefixo como estoque (foi o primeiro erro).
    - **Mescla com o site** (`mesclarSiteComArquivo` na entrada `rac`, a regra da Nightech): em `reprocessarArquivos` o "site" é
      o catálogo em arquivo (`colherCatalogoJs`, não o coletor de páginas). Site vence em nome, categoria e foto; o orçamento
      entra com o preço. Conferido com os dados reais: 2.195 produtos, 49 com preço (RAC4042 2,65 / RAC4136 0,18 / RAC4920 2,52).
    - **Cada orçamento novo reprocessa a lista:** o Rise guarda o último arquivo de cada tipo, não acumula orçamentos; os itens
      que não estão no orçamento atual ficam sem preço. **A gravação no banco pela varredura continua sem teste de ponta a ponta.**
  - **O produto sai com** código `RACnnnn` (chave `codigo:`), descrição como nome e a foto em endereço absoluto; `url` nula
    (não há página). Preço, estoque e o resto ficam `null`, nunca inventados. `imagem_compartilhada` (o mesmo arquivo serve a
    vários códigos) vai para a origem da imagem.
  - **Para usar:** cadastrar em Fontes como FORNECEDOR com o endereço `https://www.rac.tec.br/` e usar "Atualizar dados".
    Conferido contra o site real em 10/10/2026 (só leitura): 2.195 produtos. **A gravação no banco pela varredura NÃO foi
    exercitada de ponta a ponta.** Preço, se o dono quiser, só por tabela enviada pelo fornecedor (importação de arquivo).
- **Prado Automação Industrial (pradoautomacaoindustrial.com.br, 11/10/2026): loja Shopify por trás de um site próprio.**
  O site monta a página no navegador (o HTML é uma casca de 3,8 KB, sem produto, com os dados num Supabase), a
  `loja.pradoautomacaoindustrial.com.br` e o `prado-automacao-industrial.myshopify.com` redirecionam toda página HTML
  para ele, e o "Testar fonte" dava zero nos três. **Só o catálogo público do Shopify em JSON responde**
  (`/products.json?limit=250`, 3 páginas), e é dele que sai o produto inteiro: leitor `src/lib/coleta/catalogo-shopify.js`
  (`produtoDoShopify`, `colherCatalogoShopify` sobre o `lerCatalogo`), ligado por domínio em `fornecedores.js` (entrada
  `prado`, `catalogoShopify: { loja, urlProduto }`, `catalogoShopifyDoEndereco`), em `varrerFonte` (`varrerCatalogoShopify`,
  pelo mesmo `varrerCatalogoDeLista` do catálogo em arquivo da R&AC: lista inteira, trava de queda, gravação de uma vez) e em
  `testarFonte`. Nenhuma página é aberta. Medido: 581 itens, 580 produtos (um SKU repetido fica com o primeiro), um
  variante cada, `vendor` = a própria loja, `product_type` = categoria, `available` = status sem quantidade, endereço gravado
  = `https://pradoautomacaoindustrial.com.br/produto/{handle}` (o do sitemap do site). **88 produtos (eixos e fusos) têm a
  etiqueta `mm` e preço POR MILÍMETRO** (R$ 0,24 o SBR20): o número fica como a loja publica, com "Unidade de venda:
  milímetro" na ficha e o aviso na origem do preço. **Os documentos NÃO estão no Shopify** (o dono viu o
  eixo sem eles em 11/10/2026): desenho técnico, tabela de especificações em imagem, arquivo 3D (.IGS) e o PDF "Ficha
  Técnica" moram na base Supabase do próprio site (`product_technical_data` e `product_pdfs`, pelo `product_handle`; 289 dos
  581 produtos têm). `extrasDoSupabase` lê as duas tabelas inteiras (2 requisições, `buscarJson` em `buscar.js`, com a
  chave pública `anon` do site gravada na regra, **leitura autorizada pelo dono em 11/10/2026**) e `produtoDoShopify` as
  junta pelo handle em `documentos` (e em `specifications`, se um dia a tabela em texto for preenchida; hoje vem só em
  imagem). Falha na base é aviso no teste, nunca erro: o catálogo vale sozinho. O "Amostra variada" do teste pula os endereços já mostrados (`evitar`) antes de tirar os três (o dono viu os mesmos três se repetirem em 11/10/2026). Cadastrar como CONCORRENTE pelo endereço
  do site público; resultado do teste é PARCIAL (sem EAN, NCM e características na maioria).
- **Kalatec (12/10/2026): o endereço certo é `https://loja.kalatec.com.br/` (Tray, 186 produtos, teste PARCIAL como toda Tray).** O dono cadastrou `www.kalatec.com.br`, que é o site institucional em WordPress (o Rise chutou PrestaShop com confiança baixa e abriu 25 páginas sem produto). Como o robots.txt do site lista `Sitemap: https://loja.kalatec.com.br/sitemap.xml`, o teste ganhou o passo "Loja em outro endereço" e a frase "teste https://loja.kalatec.com.br/" na mensagem de falha (`lojasApontadasPeloRobots` em `sitemap.js`, pura; ignora o próprio host com ou sem `www` e o `blog.*`). Nenhuma mudança na coleta em si.
- **Kalatec (loja Tray, 12/10/2026), dois defeitos no motor de passo 3939:** (1) **fotos de outros produtos**: o `idProduct` da loja é `1`, e a regra da galeria da Tray `_<id>_\d+_` casava o ÍNDICE `_1_` + carimbo de 14 dígitos de toda foto da loja (convenção nova `{slug}_{índice}_{carimbo}_{hash}`, sem id); três miniaturas `180_` de relacionados entravam. Agora o número depois do id tem até 3 dígitos (`_<id>_\d{1,3}_`). (2) **ficha pela metade**: a tabela trazia 4 linhas e a ficha de verdade (14 itens "- Nome: valor") estava no texto da descrição sob "Características do Motor de passo" (nome do produto no título, sem dois-pontos). `especificacoesDeLista` aceita título que COMEÇA pela palavra do vocabulário, até 8 palavras, quando a linha seguinte já é item marcado (`ehSecaoComNome`), e em `normalizarPagina` **a lista da descrição SOMA à tabela** (`juntarFichas`), como a lista HTML já somava; os 670 testes de antes não mudaram. Produtos já gravados só mudam na próxima varredura.
- **Tray: produto DESATIVADO pela loja não é gravado** (23/10/2026, Opção 1 do dono; o dono viu links da Casa da Robótica
  que não abriam). O catálogo público (`/web_api/products`) continua listando o produto tirado da loja com
  `available: "0"` e data de desativação, e a página dele redireciona para "Produto não encontrado"
  (`/loja/busca.php?...pageNotFound=1`). Desde 13/10 (Kalatec) a página sem dado virava produto só com o catálogo
  (`produtoDoItemDoCatalogo`), e isso gravava esses itens como "sem estoque", sem código e com link morto: na Casa da
  Robótica, 680 de 2.305 itens do catálogo, 8 de 25 links da amostra. Agora `available: "0"` devolve null; o esgotado ATIVO
  vem com `available: "1"` e continua. Os já gravados não são apagados: param de ser vistos e aparecem "Não visto desde"
  depois da próxima varredura da loja.
- **Redirecionamento domínio ↔ `www.` (12/10/2026, Neoyama e Karimex):** o teste dizia "Redirecionou para outro domínio" quando a loja manda `karimex.com.br` para `www.karimex.com.br` (ou o contrário). `obter` (`http.js`) aceita o salto quando só o prefixo `www.` muda (`mesmoSiteSemWww`, pura), e `colherProdutos` passa a usar o ENDEREÇO CANÔNICO (o do destino) para links, sitemap e robots.txt, com o passo "Endereço canônico" no teste. **A regra de "mesma origem" da navegação (`mesmaOrigem`) continua estrita**: o teste "subdomínio NÃO é da origem" segue valendo. Outro subdomínio ou domínio continua sendo outro domínio. Cobre a Karimex (Magento 1, mas sem dados de produto nas 25 páginas abertas: ainda falha) e deixa a Neoyama (WordPress de automação, sem produto publicado) como estava.
- **Fornecedores medidos em 12/10/2026 (diagnóstico, nada mudou no código além do `www.`):** Cromatek (WooCommerce, Store API aberta pelo nosso user-agent, 635 produtos em 75 s, **todos com código `N/A` e sem preço** porque o site não publica SKU nem preço, 129 com ficha) e Fermarc (Loja Integrada, código, preço, 5 fotos e ficha, **Crawl-delay de 10 s**: a varredura inteira leva horas) coletam; MPC (WooCommerce sem catálogo público, 404), Sibratec, Patola (PrestaShop sem dados na 25 páginas), Imobras (`imobras.ind.br`), Lukbox e Neoyama (sites próprios sem dados de produto) **não**: pedir catálogo a eles. Megamix não tem site próprio (só Mercado Livre). Circuitronix é fábrica de placas dos EUA.
- **Eletropecas (ASP.NET, tema novo, 13/10/2026): três defeitos.** (1) **a listagem virava produto**: `/produtos/.../clip-01-para-bateria-2032` é CATEGORIA (cards `produto__item`), mas o `pareceProduto` a tomava por produto (termina em número) e o card saía sem código nem foto, com o link da categoria; `ehListagemAspNet` agora aceita `produto__item` (antes só `produto__item--box`). (2) **o sitemap plano tem 1.017 categorias ANTES de 14.694 produtos `/{slug}/p`**, e o corte de 500 não pegava produto nenhum: quando o corte bate no teto sem nenhum produto, relê o arquivo inteiro (`TETO_SITEMAP` 60.000); na plataforma `aspnet-uploads` o produto é SÓ `/{slug}/p` (`produtoDoAspNet`). (3) **tema novo da página de produto**: `Cód: <span>2948</span>` (fora do span do rótulo; o campo escondido `pcod` repete), breadcrumb `loja__breadcrumb py-4...`, descrição sem abas em `produto__descricao`; e o menu "Controle Bimanual" virava documento porque "manual" casava dentro de "bimanual" (`manual`, vale para todas as lojas). Medido: 15.721 endereços no sitemap, produtos com código, marca, categoria "Resistores > Resistores de Fio", foto e descrição. A Eletropecas não publica ficha técnica nem documento.
- **Imobras (imobras.ind.br, 21/10/2026): catálogo de fabricante, agora COLETA** (a nota de 12/10 abaixo, "não coleta",
  ficou para trás). Sem preço, sem `Product` em JSON-LD e com `og:type` "website": o OpenGraph genérico recusava toda
  página. Leitor `doCatalogoInstitucional` em `extrair.js`, reconhecido **só pelo domínio** (`DOMINIOS_DE_CATALOGO`, com o
  caminho `/pt-br/produtos/`: o site repete o catálogo em `/en/` e `/es/` com o MESMO código, e o inglês sobrescreveria o
  português no banco). Prova de produto: a trilha JSON-LD tem 4+ degraus e o último é a própria página (categoria tem 3).
  Nome e resumo do painel (`app-tagline-1` + `h2` + `text-block`), código de "Cod. 10.13.501.12V ou 24V" (`codigoDaImobras`:
  a tensão é o fim do código, então vira "10.13.501.12V ou 10.13.501.24V" e a regra do "ou" dá dois produtos; aceita "e" e
  "v" minúsculo), características do bloco "Características do produto" (`caracteristicasDaImobras`, "Aplicações" junta a
  lista; "Não há aplicações..." sai), foto do og:image com a barra invertida trocada e o desenho técnico (PDF) como
  documento. Sem sitemap (o declarado dá 404): só navegação. Cadastrar como FORNECEDOR com
  `https://www.imobras.ind.br/pt-br`; teste PARCIAL (sem preço é o desenho do site).
  - **Só 10 produtos na primeira varredura (22/10/2026, achado em 23/10):** o endereço `/pt-br` não é a raiz, e o Rise o
    tratou como CATEGORIA: leu só aquela página e a paginação dela (17 links de destaque, 18 páginas em 40 s). Agora a
    página inicial em idioma (`/pt-br`, `/en`, `/es`, `/pt_BR`...; `ehInicioEmIdioma` em `enderecos.js`, só códigos de
    idioma conhecidos) conta como **loja inteira**: a varredura começa nela e navega o site. O endereço fica gravado em
    `categorias` (só a raiz `/` dispensa a lista). **Vale depois do deploy e de uma nova varredura da Imobras.**
  - **Duas correções GERAIS que vieram junto (valem para todas as lojas, mudam produtos na próxima varredura):**
    (1) `metaTags` fecha o `content` na MESMA aspa que abriu (`content="MOTOR 10'' 12V"` saía "MOTOR 10"); (2) o
    `<base href>` da página vale para os links da navegação (`linksDe` em `descobrir.js`) e para os documentos
    (`baseDaPagina` em `texto-html.js`), como no navegador: sem ele o PDF da Imobras apontava para um 404.
- **OBR Equipamentos Industriais (obr.com.br, 22/10/2026): catálogo de fabricante, agora COLETA** (pedido do dono: "o Rise
  não conseguiu ler esse fornecedor"; o teste dava FALHA, 0 produtos em 25 páginas). Site próprio (PHP, sem sitemap nem
  robots.txt) sem preço, sem carrinho e sem `Product`: o JSON-LD é só a trilha genérica ("Home > Produtos > Produto > nome") e o
  og:title, o og:description e o og:image são o texto e o LOGO da empresa, iguais em toda página. Leitor `src/lib/coleta/obr.js`,
  **só pelo domínio**, ligado no fim do `extrairProduto` (`extracaoDaObr`), num desvio de `normalizarPagina` (`produtosDaObr`:
  nome, código, descrição, ficha, fotos e categoria da página; marca, MPN e EAN nulos, a ficha das tabelas SOMA a escrita no
  texto) e no `pareceProduto` (`/produtos/item/<id>/` fura a fila; antes a navegação abria só categoria).
  - **O código, medido nas 712 páginas do site:** escrito ("Código: MPS23CM12-15A08D", motores, servos, CLPs), o próprio título
    quando é um modelo ("OBR-SFUR-1605-4", "OBR A 15 S", "OL-A"; vence a tabela, que na página do RFSI5010-4.0P foi copiada de
    outra e diz 2005) ou a tabela de UMA linha (coluna Modelo/Código). **Tabela com VÁRIOS códigos vira um produto por código**
    (a regra de sempre: suportes "Suporte MA - MA5", fibra cerâmica "Manta de Fibra Cerâmica 1260ºC - Densidade 80 (kg/m³) -
    25,4 x 610 x 7.620 mm" quando o código é só número), com a linha da tabela como ficha; o mesmo código duas vezes na página
    fica uma vez.
  - **Tabela de compatibilidade não divide** (`OL-A`, `G-PT1/8`): a coluna Modelo lista as GUIAS em que a peça serve e a
    própria peça aparece numa coluna ao lado; dividir juntaria quatro adaptadores diferentes num código só no banco. Vira um
    produto com "Modelo (serve em): OBR-A 20, OBR-B 20, ...".
  - **Tabelas** (`gradeDaTabela`, `lerTabela`): colspan e rowspan abertos numa grade (cabeçalho em duas linhas vira
    "CAPACIDADE DE CARGA - Dinâmica (kgf)"; o rowspan do "CORDA (GAXETA) FG" vale para as dez linhas), linhas de seção
    ("Densidade 96") trocando a anterior, "x" e traço como "não se aplica", dois pares por linha ("Corrente | 1.5 A | | Torque |
    ...", com ou sem a célula vazia) e tabela de medidas sem código (cremalheira) mantida na descrição com " | " entre colunas.
  - **14 listagens com a tabela de modelos e sem página de produto** (mancais BK, BF, FK e FF, trilhos JM2, HEPCO) também
    rendem produto, um por modelo ("Modelo BK - BK10"); listagem com link para página de produto continua só navegação. Os
    modelos "NMS 12 ..." da HEPCO GV3 (tabela quebrada) ficam de fora.
  - Fora da descrição: os botões (WhatsApp, "Download dos arquivos em 3D", que abre formulário de cadastro, inclusive o
    link do Bitrix24 no meio do texto). Fotos: a principal (`height-img`) e os desenhos do texto, só de `uploads/produtos`,
    `arquivos`, `subcategoria` e `divisao`, resolvidos pelo `<base href>` (depende da correção da Imobras).
  - **Medido nas páginas baixadas (22/10/2026):** 600 páginas de produto e listagem, 872 produtos, 833 códigos (as repetições
    são do próprio site, a mesma graxeira em duas páginas), 30 sem código (cabos e acessórios que o site não codifica), todos
    com foto e categoria. Teste ao vivo: PARCIAL (sem preço é o desenho do site). Cadastrar como FORNECEDOR com
    `https://www.obr.com.br/`. **A varredura inteira no worker ainda não rodou.**
  - **Duas correções GERAIS que vieram junto** (mudam texto de outras lojas na próxima varredura): `decodificar` passou a ler
    entidade com número no nome (`&sup3;`, `&sup2;`, `&frac12;` ficavam crus) e conhece `&Omega;`, `&Oslash;`, `&mu;`, `&sup1;`.
- **Endereços da fonte (20/10/2026): o campo Seção saiu da tela de cadastro.** O formulário tem o campo URL e "adicionar outra URL"; cada endereço é a loja inteira (só a home) ou o endereço de uma CATEGORIA, todos da mesma loja ("uma loja = uma fonte"). O teste traz 3 produtos de cada endereço (passos e produtos marcados com o endereço) e a lista é gravada em `FonteColeta.categorias` (só a home = sem lista, varre como sempre; sem migration). A varredura percorre cada endereço (`colherVariasUrls`, produto em duas categorias entra uma vez). Categoria em loja VTEX usa a busca pública; nas demais, `listagem.js` lê a página da categoria e as páginas dela (links ao lado de preço, `ItemList` do JSON-LD, paginação `?page=`/`/page/N`) e cada produto é lido na página dele; sem produto na listagem, a navegação fica dentro da categoria (`expandir`). Fonte já cadastrada ganha o botão **Endereços** na linha (adicionar/remover). `prefixoUrl` continua funcionando nas fontes antigas. **Visto e não resolvido:** carrossel de "mais vendidos" com preço pode entrar como candidato se a loja não põe a categoria no caminho do produto (Kalatec `/guia-linear` trouxe produtos de outras categorias); só testado ao vivo na Patolastore (VTEX) e na Kalatec (Tray). **Etapa 2 (20/10/2026):** o filtro de carrossel (`doMaiorBloco`: fica o maior bloco de cards; o "/guia-linear" da Kalatec era página de conteúdo, e uma categoria de verdade, `/motor-de-passo`, trouxe 12 produtos todos dela) e o botão **Varrer** por endereço (`varrerEndereco`: o job leva `payload.endereco`, o worker passa `enderecoUnico` e a varredura parcial **não fecha a coleta** da fonte). **VTEX, página de produto** (`vtex-pagina.js`): o preço normal é o `productListPriceFrom`/`listPrice` (o `itemprop=price` é o à vista, que vira promocional) e a galeria são os `/arquivos/ids/<id>-1000-1000/`. **O campo `prefixoUrl` (Seção) foi REMOVIDO** (migration `20261020_fonte_sem_secao`: tira a coluna e troca o unique `[dominio, prefixoUrl]` por `[dominio]`; nenhuma fonte o usava, e não havia domínio repetido no banco do PC). **Ainda não deployada:** o deploy a aplica com backup antes; se a VPS tiver dois cadastros no mesmo domínio, o `CREATE UNIQUE INDEX` falha, então conferir antes (`SELECT dominio, count(*) FROM "FonteColeta" GROUP BY 1 HAVING count(*) > 1`). Em loja Woo e Magento PWA a URL da categoria vira o filtro da própria API (`secao` interno dos dois leitores). Teste: `npm run teste:enderecos`.
- **Patola, orçamento de venda em PDF (20/10/2026): `orcamentoDeVendaDoPdf` + Patolastore (`patolastore.js`).** O PDF "Orçamento de Venda" (cabeçalho "Unit.R$ … Total R$") traz `Item Qtde Código Descrição Unit Total ST IPI%`; o código pode ter mais de uma palavra ("PB-108 TE") e a descrição recomeça por ele (o código é o que vem antes da 2ª aparição da 1ª palavra). Preço = unitário **sem IPI** (normal); o IPI (9,75%) vira imposto e o preço com impostos aparece; a quantidade é a do orçamento (`unidades_orcadas`), não estoque. **Junção com a Patolastore** (exceção a "arquivo não usa rede", como a Tespo): cada item é buscado na busca pública da VTEX (`/api/catalog_system/pub/products/search?ft=<código>`) e casado pela **referência do fabricante** (`productReference`; igual sem caixa/espaços; o sufixo " PT" a mais só vale sem igual e sai marcado como aproximado no aviso). O que casa ganha nome, descrição, fotos grandes (`-1000-1000`), categoria, link, marca e a ficha cadastrada na VTEX (`allSpecifications`); o preço continua o do PDF. Medido no orçamento 091961: 6 de 9 casaram (PB-108 TE, PB-108, PB-114, PB-075, PB-060, PB-040); PB-112, PB-112 TE e PB-211 não estão na loja e ficam só com os dados do orçamento. A ficha da loja é quase vazia (só "Modelo" em alguns). O catálogo de caixas da Patola (PDF de 95 páginas) é só imagem, sem preço nem código: não é lido. Teste: `npm run teste:enderecos`.
- **Nuvemshop, fotos e ficha repetida (Neoyama, 20/10/2026):** (1) a galeria genérica desiste quando as fotos moram todas na mesma pasta do CDN (é o caso da Nuvemshop), e o produto saía só com a foto principal (a fonte chaveada tinha 5); `galeriaDaNuvemshop` (`nuvemshop.js`) lê o carrossel da página (`js-swiper-product`, até a paginação), na ordem, e a deduplicação já pega a maior versão. (2) a ficha saía duas vezes: a lista com rótulo ("Tensão de saída" / "24 VDC") e o texto da descrição ("Tensão de saída 24 VDC", sem nome); `juntarFichas` agora descarta a linha SEM nome cujo texto é "rótulo valor" de uma linha com nome já lida (vale para toda loja; a da esquerda, com rótulo, é a que fica). Só vale na próxima varredura.
- **Makerhero é lida pela Store API, não pela página** ("WooCommerce Store API" nas origens), e a API não traz o PIX.
  `colherWooCommerce` abre a página dos PRIMEIROS produtos, lê o "R$ X no PIX" do Simulador de Parcelas
  (`precosDoSimuladorWoo`) e aprende a regra da loja com a lógica da Tray (`aprenderRegraDePagamento` /
  `aplicarRegraDePagamento`, em `pagamento.js`): na Makerhero, 5% truncando, aprendido numa página só (12,90 → 12,25 separa
  os dois modos) e conferido no 2CC58 (14,90 → 14,15 na página). Loja WooCommerce sem o bloco desiste depois de UMA página.
  A categoria da API vem pelo link da categoria mais funda (`caminhoDasCategoriasWoo`: "Impressão 3D > Partes").
- **"Amostra variada" não funcionava em loja WooCommerce** (a Makerhero, 09/10/2026): o toggle manda `evitar` (os
  produtos já mostrados) a `colherProdutos`, que o pré-marcava só no caminho de página e no Magento PWA; o
- **Redirecionamento domínio ↔ `www.` (12/10/2026, Neoyama e Karimex):** o teste dizia "Redirecionou para outro domínio" quando a loja manda `karimex.com.br` para `www.karimex.com.br` (ou o contrário). `obter` (`http.js`) aceita o salto quando só o prefixo `www.` muda (`mesmoSiteSemWww`, pura), e `colherProdutos` passa a usar o ENDEREÇO CANÔNICO (o do destino) para links, sitemap e robots.txt, com o passo "Endereço canônico" no teste. **A regra de "mesma origem" da navegação (`mesmaOrigem`) continua estrita**: o teste "subdomínio NÃO é da origem" segue valendo. Outro subdomínio ou domínio continua sendo outro domínio. Cobre a Karimex (Magento 1, mas sem dados de produto nas 25 páginas abertas: ainda falha) e deixa a Neoyama (WordPress de automação, sem produto publicado) como estava.
- **Fornecedores medidos em 12/10/2026 (diagnóstico, nada mudou no código além do `www.`):** Cromatek (WooCommerce, Store API aberta pelo nosso user-agent, 635 produtos em 75 s, **todos com código `N/A` e sem preço** porque o site não publica SKU nem preço, 129 com ficha) e Fermarc (Loja Integrada, código, preço, 5 fotos e ficha, **Crawl-delay de 10 s**: a varredura inteira leva horas) coletam; MPC (WooCommerce sem catálogo público, 404), Sibratec, Patola (PrestaShop sem dados na 25 páginas), Imobras (`imobras.ind.br`), Lukbox e Neoyama (sites próprios sem dados de produto) **não**: pedir catálogo a eles. Megamix não tem site próprio (só Mercado Livre). Circuitronix é fábrica de placas dos EUA.
- **Eletropecas (ASP.NET, tema novo, 13/10/2026): três defeitos.** (1) **a listagem virava produto**: `/produtos/.../clip-01-para-bateria-2032` é CATEGORIA (cards `produto__item`), mas o `pareceProduto` a tomava por produto (termina em número) e o card saía sem código nem foto, com o link da categoria; `ehListagemAspNet` agora aceita `produto__item` (antes só `produto__item--box`). (2) **o sitemap plano tem 1.017 categorias ANTES de 14.694 produtos `/{slug}/p`**, e o corte de 500 não pegava produto nenhum: quando o corte bate no teto sem nenhum produto, relê o arquivo inteiro (`TETO_SITEMAP` 60.000); na plataforma `aspnet-uploads` o produto é SÓ `/{slug}/p` (`produtoDoAspNet`). (3) **tema novo da página de produto**: `Cód: <span>2948</span>` (fora do span do rótulo; o campo escondido `pcod` repete), breadcrumb `loja__breadcrumb py-4...`, descrição sem abas em `produto__descricao`; e o menu "Controle Bimanual" virava documento porque "manual" casava dentro de "bimanual" (`manual`, vale para todas as lojas). Medido: 15.721 endereços no sitemap, produtos com código, marca, categoria "Resistores > Resistores de Fio", foto e descrição. A Eletropecas não publica ficha técnica nem documento.
  - **Eletropecas, desconto no pix e "Sobre o produto" (13/10/2026, pedido do dono):** a página só ESCREVE "5% de desconto no pix e no boleto bancário", sem o valor (`produto__pix` e `produto__boleto` vêm vazios). O percentual é lido da página, produto a produto, e o à vista é CALCULADO em centavos, meio para cima (141,00 → 133,95), como **promocional** (só informação; o normal segue o de tabela), com a origem "calculado: 5% de desconto no pix e no boleto, escrito na página". **O arredondamento do centavo da loja não foi medido** (ela não mostra o valor). O resumo "Sobre o produto" (`itemprop="description"` do painel) abre a descrição, antes do bloco "Descrição", e some quando o bloco já o repete.
  `colherWooCommerce` nem o recebia, e o segundo clique repetia os mesmos três. Agora recebe o conjunto já normalizado
  (`enderecoComparavel`, que foi para `texto-html.js` porque `colher.js` importa `woocommerce.js` e seria um ciclo; `colher.js`
  a reexporta) e pula sem contar como achado. Medido na Makerhero real: 1ª chamada 8IN07/2CC58/2CC59, 2ª 9SS80/8IMQ5/8IMK3,
  zero repetidos.
- **Policomp (Nuvemshop, 10/10/2026): as 4 anotações do dono.**
  - **Pix não é promoção:** a prévia do teste de fonte (`PreviaProduto`) só risca o preço normal quando o promocional É
    promoção. Quando a origem dele diz pix, à vista, boleto, pagamento, depósito, transferência ou "desconto de N% da loja",
    o rótulo vira **"À vista (pix/boleto)"** e o normal fica sem risco (a Policomp mostra R$ 632,90 e o 601,26 só no popup
    "Ver meios de pagamento"). O dado gravado não mudou.
  - **Datasheet por `download.php?f=<hash>`** (no site institucional, na raiz e sem extensão) entra como anexo
    (`ENDPOINT_DE_ANEXO`); antes caía na regra contra "página de primeiro nível". E o escopo dos documentos da Nuvemshop
    aceita também o `<div class="user-product-description">` do tema da Policomp (o da Oceantech usa `data-store`).
  - **Ficha "NOME = valor"** (`fichaSemTitulo`): " = " (com espaço em volta) também separa, e vale o PRIMEIRO separador
    da linha ("REDUÇÃO = 6.25:1" -> nome REDUÇÃO, valor 6.25:1; antes nome "REDUÇÃO = 6.25", valor "1"); com "=" o nome
    pode ter até 5 palavras. No redutor NEMA 34: 17 características (eram 5). Repetidos da página ("Redução" e "REDUÇÃO")
    ficam os dois, como o site mostra.
  - **Foto ampliada com setas na prévia:** clicar na foto ou numa miniatura abre a `AmpliacaoDeFoto` de Produtos.
  - **Visto e NÃO corrigido (fora das 4):** descrição que só existe no JSON-LD, ou em `<br><br>`, chega cortada (fica só
    o que vem depois da última linha em branco). Já era assim antes; nas páginas reais testadas a descrição vem do bloco
    HTML em `<p>` e sai inteira.
  - **Itens 5 e 6 (mesmo dia, pedido do dono):** (5) **fotos pequenas** na Nuvemshop (só a 1ª vinha grande; as outras eram
    a miniatura `-240-0`) e, pedido junto, **em todas as fontes**. `versaoGrande` (`normalizar.js`, em `semRepetir`) troca o
    endereço pela versão grande, medida em 10/10/2026 com HTTP 200 e o tamanho real: Nuvemshop `-NNN-N` → `-1024-1024`
    (240 → 1024 px); Usinainfo (PrestaShop) `-small|cart|home|medium|large_default` → `-thickbox_default` (397 → 1192 px);
    Eletrus `_thumb` → `_orig` (300 → 500); Wix (Nightech) sem o recorte `/v1/...` (500 → 2000). Mais duas pela
    deduplicação: o OpenCart (Solda Fria) põe o tamanho no nome (`-600x315w`, `-1000x1000`, só em `/image/cache/`) e fica
    o maior; a miniatura `90_` da Tray (WJ) sai quando a foto grande do mesmo arquivo está na lista (sozinha, fica). As
    outras fontes (Mamute, Saravati, Ryndack, Curto Circuito, Smartkits, Casa da Robótica, Easytronics, RoboCore, Forseti,
    Unitel, Loja Integrada) já vinham entre 800 e 2500 px. (6) **Descrição do cone BT30:** na Nuvemshop o bloco da
    descrição da página (com 20+ caracteres) VENCE o JSON-LD, que ali é um resumo de SEO gerado (e mais longo); `comoTexto`
    passou a quebrar linha também em `<br style="...">`; e na ficha sem título um nome de UMA letra vale se for maiúscula
    ("D: 42 mm"). O cone sai com a descrição real em 6 linhas e as 6 características. Produtos já gravados só mudam na
    próxima varredura.
    **Ardurobotica (Nuvemshop, 08/11/2026):** o tema dela não tem classe `description` no produto, e a PRIMEIRA da
    página era a newsletter do rodapé (`js-footer-news-description`): a descrição saía vazia e sobrava o og:description
    (134 caracteres), sem "Principais características" (o buzzer ficou sem ficha). `descricaoDoBloco` ancora primeiro no
    `data-store="product-description-<id>"` (o mesmo de `escopoDoProductInfo`), tirando o rótulo "Descrição" do tema.
    Vale para toda Nuvemshop; produtos já gravados só mudam na próxima varredura (reiniciar o worker).
  - **Itens 7 a 10 (mesmo dia):** (7) **Características por coluna** na prévia e no detalhe do Scraper: a primeira
    metade na esquerda, o resto na direita (`sm:grid-flow-col` com `--linhas` = metade arredondada para cima). (8) **Ficha
    sem título** (`fichaSemTitulo`): nome até 5 palavras e valor até 80 caracteres também sem marcador (eram 3 e 40: o
    redutor NEMA 23 tinha 6 pares e saía com ZERO, partido em 2+2 por "Torque maximo na saída"); valor acima de 40 (60
    com marcador) só com NÚMERO, que é o que separa "Potência: 35W sob..." de "Leveza: Ideal para projetos..."; e UMA
    linha curta solta entre dois pares ("Altura x Largura") entra sem nome em vez de quebrar a ficha. Comparado em
    todas as descrições do banco do PC (~62 mil): nenhuma loja perdeu item, ~760 produtos ganharam (Mamute, Saravati,
    Smartkits, Forseti, Solda Fria...). Ruído que sobrou: sumário de e-book da Casa da Robótica ("Projeto 1: ...") em 4
    produtos. Lista de recursos sem "Nome:" (placa controladora, driver DM542) continua sem ficha. (9) **"Amostra
    variada" esgotava na 3ª busca:** a amostra do sitemap (8 endereços) agora é escolhida DEPOIS de tirar os já
    mostrados, e na Nuvemshop `/produtos/<slug>/` conta como produto (antes só o "-NNN" no fim, e o resto ficava atrás da
    home, do contato e da FAQ). Policomp: 4 buscas seguidas, 3 produtos novos em cada. (10) A tela acumula os produtos
    mostrados em TODA busca (o `evitar` só vai com o toggle ligado): a 1ª busca depois de ligar repetia os anteriores.
- **CATEGORIA = CAMINHO COMPLETO** (decisão do dono em 09/10/2026): `Impressão 3D > Partes`, `ELETRÔNICA > FONTES DE ENERGIA`,
  e não mais um nível só (era o ÚLTIMO degrau no Microdata, RoboCore e Eletrus, e o PRIMEIRO no dataLayer). Regras em
  `src/lib/coleta/categoria.js` (`caminhoDeCategoria`, separador ` > `): tira a raiz do começo (Início, Home, Página inicial,
  Loja, Shop, Produtos, Todos os produtos), o próprio produto do fim e degrau repetido. Ordem das fontes: painel da Eletrus,
  RoboCore, breadcrumb em Microdata, **breadcrumb do JSON-LD** (`caminhoDoJsonLd`, novo, fica com a trilha mais longa: a
  Makerhero publica duas), `category` do JSON-LD e, por último, o dataLayer (só o primeiro nível). **Efeito:** a categoria
  de todas as lojas muda na próxima varredura de cada uma (os produtos são regravados com o caminho).
- **WooCommerce com "Simulador de Parcelas" (Makerhero, 09/10/2026): o JSON-LD traz só o preço do PIX** (12,25), que
  entrava como preço normal. `precosDoSimuladorWoo` (`normalizar.js`) lê o PRIMEIRO `<p class="price">` que tem o
  simulador: o valor cobrado (o `<ins>` quando há riscado) vira o preço normal declarado (12,90) e o valor de
  `wc-simulador-parcelas-detalhes-valor` seguido de "pix", "boleto" ou "à vista" vira candidato a promocional. Os blocos
  seguintes da página são de produtos relacionados (99,90 / 94,90 na mesma página).
- **Eletru's (eletruscomp.com.br): plataforma própria em ASP.NET MVC** (IIS,
  `x-aspnetmvc-version`), mapeada em 16/09/2026 como `aspnet-uploads` em `plataformas.js`.
  - **Formatos:** não tem JSON-LD. O Microdata traz só nome, preço e imagem, com `sku` **vazio**.
  - **Onde estão os dados:** `daVitrineAspNet` (`normalizar.js`) lê o painel e as abas.
    - `Ref:` é a referência do fabricante e vira MPN e modelo. Descartada quando é só o nome
      cortado em 30 letras ("LAMPADA VAPOR SODIO 250 W E-40"): começa como o nome ou tem 3+
      palavras.
    - `Cód: 53.00.1463` é o código.
    - `itemprop="brand"`, quando há.
    - Categoria: o último degrau do `loja__breadcrumb` antes do produto.
    - Preço: `itemprop="price"`, e o à vista escrito "Ou R$ 304,00 à vista ( - 5% )".
    - Estoque: botão `comprar-btn`; `avise-btn` é sem estoque, e aí não há preço (concorrente
      sem preço é descartado).
    - Descrição e ficha nas abas `#abaNNNN`; ficha em "Nome: valor".
  - **A home virava produto:** os cards da vitrine repetem `itemtype=Product`. Com
    `ehListagemAspNet`, página com cards e sem o painel de detalhe não rende produto.
  - **Aba recortada pelo `</div>` que a equilibra** (`conteudoDoDiv`). Cortar em "próxima aba
    ou relacionados" levava a última aba até o rodapé, e o formulário "avise-me", o telefone
    e o CNPJ viravam 30 especificações.
  - **Fotos:** a galeria usa **duas pastas**, `_uploads/ProdutoDestaque/` (a principal) e
    `_uploads/produtoArquivo/` (as demais). O borne PT 2,5 tem 1 + 5, e só a principal vinha.
    Só a versão `orig`, nomeada `__orig` ou `_orig`. O Microdata de imagem trazia "Passe o mouse
    para dar zoom" como endereço.
  - **"Catálogos" do menu virava documento de todo produto** (`/catalogos`, página
    institucional). Em `documentosDaPagina`, link reconhecido **só pelo texto** (sem extensão
    nem endpoint de anexo) que aponta para página de primeiro nível e tem até 2 palavras é
    seção do site, e não documento. Conferido nas outras 6 concorrentes: nenhum documento real
    se perdeu.
  - **Sitemap plano:** 249 categorias (`/produtos/...`) **antes** de 1.825 produtos (`/{slug}/p`).
    `colher.js` ordena o sitemap em produto (`pareceProduto`, que agora reconhece `/{slug}/p`),
    resto e listagem (`pareceListagem`). Sem isso a amostra do teste abria só categoria.

- **Mamute Eletrônica (Magento 2): o preço à vista não está no HTML** (16/09/2026). A página
  mostra "R$ 46,46 — 5% OFF no PIX", mas o servidor só entrega R$ 48,90. O resto é calculado
  no navegador a partir do módulo de parcelamento, num `text/x-magento-init` com
  `"installment": {"discounts": {"name": "PIX, Transferência ou Depósito", "percentage": "5"}}`.
  `aVistaDoMagento` refaz a conta em centavos, arredondando meio para cima
  (48,90 × 0,95 = 46,455 → 46,46). Só vale desconto de pagamento à vista (pix, boleto,
  transferência, depósito).
  - **A base é o preço de CARTÃO** (`product:price:amount` / `finalPrice`), nunca o JSON-LD. Na
    Saravati o JSON-LD já é o preço do pix, e aplicar os 10% de novo dava 12,07 onde a loja
    cobra 13,41. A primeira versão errou assim, e a comparação com os produtos já gravados
    pegou.
- **Mamute: ficha técnica em lista HTML, com tabela de atributos de UMA linha.** A regra era
  "tabela OU lista da descrição". A tabela (`Fabricante: IMP`) calava a lista, e a lista por
  texto também não serviria: a descrição do JSON-LD vem numa linha só, sem quebras.
  `especificacoesDeListaHtml` lê o `<ul>` colado a um título "Especificações Técnicas" /
  "Ficha técnica" (`<li><strong>Nome:</strong> valor`), e `juntarFichas` soma com a tabela sem
  repetir rótulo. Nas outras 6 concorrentes a contagem de especificações não mudou.
- **Mamute: a descrição chegava num bloco só.** O JSON-LD dela vem numa linha ("...
  Especificações Técnicas Modelo: CJMCU-219 Interface de comunicação: I2C ..."), e pela regra
  da mais longa vencia o bloco HTML da página por poucos caracteres. Duas mudanças:
  - `melhorDescricao` compara o tamanho **sem espaços nem marcadores**. Entre as que trazem
    ao menos 85% do texto da mais longa, vence a que tem **mais linhas**. Resumo de SEO continua
    perdendo.
  - `descricaoDoBloco` mantém a estrutura: título ganha linha em branco antes, `<li>` vira
    `- item`, e os itens ficam colados.

  Nas outras 6 concorrentes o conteúdo ficou idêntico (conferido sem espaços e marcadores),
  e só a disposição melhorou: a Casa da Robótica perdeu as linhas em branco entre itens, e a
  Smartkits ganhou hífen nas listas.
- **Mamute: a categoria do dataLayer vem errada da própria loja** (kit de fusíveis em
  "Espaguetes Termo Retráteis"). O breadcrumb é montado por JavaScript, e não há outra fonte
  na página. Não se corrige: é dado deles.

- **Solda Fria (OpenCart), 19/09/2026 (Agente 1):** cinco defeitos na mesma página.
  - **Estoque:** "Estoque Atual: 317" sem a palavra "unidades" depois deixava a quantidade como
    "não informada".
  - **Tabelas de especificação** vêm só do HTML da página: `<script>` e `<style>` saem antes
    (`especificacoesDeTabela`). O JavaScript do cálculo de frete monta tabelas em strings, e isso
    virava "Métodos de envio: Valor" na ficha técnica.
  - **"Características" sozinho anuncia ficha, mas só se TODOS os itens forem pares "Nome: valor"**
    (`TITULO_DE_FICHA_CURTO`): em outras lojas é título de lista de marketing ("Alta durabilidade").
  - **Descrição na aba "Descrição"** (`descricaoDaAba`, exige `data-toggle="tab"`; link `#descricao`
    comum é âncora de rolagem). O JSON-LD, o og:description e o Microdata trazem a descrição
    cortada em ~250 caracteres, e o texto inteiro só está no painel da aba. Quem decide continua
    sendo `melhorDescricao` (a mais longa). A plataforma ASP.NET já lê a própria aba.
  - **Tray em promoção (WJ Componentes):** o `price` do dataLayer é o RISCADO ("de R$ 6,05") e o
    `priceSell` é o que a loja cobra (R$ 5,75). O riscado entrava como preço normal (6,05 → 5,58
    contra 5,75 → 5,58 na tela). Agora `origens.precoNormal` diz quando o riscado foi descartado.
- **O mesmo produto por vários endereços (OpenCart, 19/09/2026, Agente 1).** O painel da Solda Fria
  dizia **10.647 produtos** com **5.350 no banco**, e o dono achou que a coleta tinha perdido dado.
  Não perdeu: o OpenCart lista cada produto por **um endereço por caminho de categoria** (`/x`,
  `/arduino/x`, `/arduino/acessorios/x`), o sitemap traz todos (**38.839 endereços para ~8,6 mil
  produtos**) e o worker abria cada um a 2,3 s.
  - **Por que o banco parecia certo e o painel não:** o contador usava `código|endereço` (variante
    = produto novo), e o banco identifica por **código** (`chaveDoProduto`). A segunda variante
    **reescrevia a linha** já gravada, trocando `url` e `coletadoEm` pela da última visita: 3.286
    linhas foram regravadas mais de 1 h depois de criadas. Por isso o `coletadoEm` **não** diz
    quando a linha nasceu; `criadoEm` diz.
  - **Identidade por endereço** (`identidadeDoEndereco`, `plataformas.js`): `p:<id>` quando termina em
    `-p-<id>.html`, senão o **último segmento** do caminho, com o `?` (`/arduino?page=2` é outra
    página). **Só onde o registro declara** `entrega.identidadePorProduto` — hoje só o OpenCart; em
    loja genérica o último segmento pode repetir de verdade (`/produto/1`, `/servico/1`). Medido no
    sitemap: 38.839 → **8.644** identidades (4,5×), e **nenhuma** das 5.352 linhas gravadas divide
    identidade com outra, então a regra não junta produtos diferentes.
  - **Marca só o que virou produto ou foi retomado** (`identidadesTratadas`). Categoria nunca marca,
    senão a navegação deixaria de seguir os links dela. Vale no catálogo, no sitemap e no `pular` da
    navegação.
  - **Retomada casa por identidade:** o endereço gravado é o da última variante visitada, e o sitemap
    pode trazer outra primeiro.
  - **O contador usa a chave do banco** (`chaveDoProduto`), e "produtos no site" conta identidades,
    não endereços do sitemap. A tela ganhou o passo "Endereços repetidos ignorados".
  - **O `coletadoEm` e o `url` de linhas já gravadas só se acertam na próxima varredura.** Nada foi
    perdido nem precisa de correção no banco.
  - **Não se sabe se algum lote falhou:** o `console.error` do worker (`lote de N produto(s) nao
    gravado`) vai para o terminal dele, não para `dados/logs/`. Nada indicou falha.
- **Curto Circuito (19/09/2026, Agente 2):** a ficha vem sob **"Principais Características:"**,
  título que o vocabulário de seção não conhecia, e voltava vazia. "Características" só vale como
  **segunda opção**: também é título de texto de venda e não pode disputar com "Especificações"
  quando as duas existem (a propaganda trocaria a ficha de verdade). E item que o site quebrou
  no meio de um parêntese ("Consumo: 70 mA (Standby) e Max 215 mA (802.11b, CCK" + "- 1Mbps,...);")
  é **juntado ao anterior**: parêntese aberto e sem fechar prova que a linha é continuação.
- **RoboCore: a quantidade em estoque só existe dentro de JavaScript** (29/09/2026, Agente 2). A
  coluna ESTOQUE mostrava o status (disponivel/esgotado, do Microdata) mas nunca o número: o
  "(92 un. em estoque)" que a página exibe nunca está no texto visível nem em `inventoryLevel`
  (a RoboCore não declara) — só existe em `document.getElementById('estoque_<id base>').innerHTML
  = '(92 un. em estoque)'`, a mesma técnica já tratada para o preço (`precosDaRoboCore`). Corrigido
  com `estoqueDaRoboCore` (`src/lib/coleta/robocore.js`).
  - **Produto com cores (HockeyBot, código `3388-416`) tem VÁRIOS blocos escrevendo no MESMO id**
    (`estoque_3388`), um por opção de `extras.value` (a cor escolhida): sem isolar o bloco da
    variante antes de ler, a primeira cor da página venceria para qualquer código. O código é
    dividido em id base + variante pelo último hífen, e a leitura busca a atribuição só dentro do
    bloco `extras.value == '<variante>'`.
  - **Produtos já coletados continuam com quantidade `null`** até a próxima varredura: a correção
    vale só para coleta nova, e o worker precisa ser reiniciado para carregar o código (ver linha
    abaixo).
- **Depois de juntar mudança de coleta na `main`, reiniciar o worker** (`npm run worker:parar` e
  `npm run worker`): ele carregou o código antigo. Varredura em curso grava com a regra velha até
  lá — a WJ Componentes, por exemplo, com o preço riscado.
- **Makerhero: Cloudflare.** Desafio anti-bot em qualquer combinação de cabeçalho,
  inclusive nenhum. **Não se contorna** — o `buscar.js` diz por escrito que user-agent
  disfarçado de navegador é o oposto de educado. A mensagem na tela nomeia a proteção em
  vez de dizer `HTTP 403` seco, senão parece erro de digitação.
- **Santana Import: lenta e irregular.** 1,5 MB de home variando de 0,4s a 26s no mesmo
  minuto. O teto era fixo em 20s e cortava no meio; virou `COLETA_TIMEOUT_MS`.
- **Wix (Nightech): `ImageObject` com `contentUrl`.** O JSON-LD publica cada foto como
  objeto completo, e ler só `url` trazia 1 de 6. As duas chaves são válidas no schema.org.
- **Código na URL, confirmado pelo nome.** A Santana publica `018-0071` no endereço e no
  título, e em nenhum formato estruturado. Exigir que apareça nos **dois** transforma o
  palpite em conferência — slug tem número de tudo quanto é tipo.
- **EAN na ficha técnica.** Rótulo em português (`Cód. Barras`), ancorado nas pontas para
  deixar `EAN Caixa Mãe` de fora: aquele é o código do fardo, não da peça.
- **Preço é opcional para `FORNECEDOR`.** Atacadista publica catálogo aberto e preço só a
  cliente cadastrado; exigir preço jogaria fora um catálogo inteiro de dados úteis. Para
  `CONCORRENTE` a exigência continua.

**robots.txt e educação:**

- Vários `User-agent:` seguidos formam **um** grupo. Tratando cada linha como grupo novo,
  um arquivo com dezessete agentes era julgado pelo último e as regras eram ignoradas.
- **`?` na regra é caractere, não curinga.** Ficou fora do escape em `caminhoCasa` e
  `Disallow: /*?*` virava `/.*?.*`, que casa com tudo: a Saravati (Magento 2) apareceu
  **inteira** bloqueada, home inclusive, quando só barra endereço com parâmetro. Em
  15/09/2026. Regra é convertida em regex — todo metacaractere que não seja `*` e `$`
  final precisa de escape.
- **`Crawl-delay` é respeitado** (impactocnc pede 10s). Isso faz o teste levar minutos —
  a tela avisa.
- Ritmo próprio: 1 requisição a cada 2s por domínio, via `limitar()` de `httpClient.js`.
  O scraper **não** usa `requisitar()`, que gravaria `LogIntegracao` com um enum `Servico`
  inexistente.

**Sitemap:**

- **Sitemap tem teto de 50 MB** (`MAXIMO_BYTES_SITEMAP` em `buscar.js`, o máximo do
  protocolo), e não os 2 MB de página. A Mamute Eletrônica (Magento) publica dois arquivos de
  **10 MB** cada, com 18 mil produtos. Com o teto de página eles eram recusados (o erro não vai
  ao log), só o terceiro (0,7 MB, 492 endereços) era lido, e a colheita caía na navegação.
  No Magento a navegação **não pagina categoria**, porque `?p=` está em `PARAMETROS_RUINS`:
  só acha produto pela primeira página de cada categoria e pelos relacionados. Em 17/09/2026
  a varredura estava havia **4 h sem produto novo**, com 14.331 páginas abertas. O worker não
  a cancelava porque o site respondia, e a tela mostrava 10,7 s/produto e "falta 18h44".
  Com o teto novo, o sitemap entrega 18.951 endereços.
- **Só entram endereços da loja** (mesmo host, com ou sem `www.`). O robots.txt da Mamute
  declara também o sitemap do blog, e 68 posts iam para a fila de produtos.
- **O "10.000" de "produtos no site" da Mamute não foi provado por varredura.** É o número do
  cadastro, e a primeira varredura completa o substitui.

- O índice pode listar a home como se fosse sitemap, e o de produtos pode não ser o
  primeiro. Priorizar quem tem cara de produto — mas **o padrão não pode conter "item"**:
  a palavra "s**item**ap" casa, todos os filhos furam a fila e a ordem se inverte.
- Sitemap declarado no robots.txt nem sempre lista produtos (a Usinainfo declara um de
  rotas de busca). Quando ele não entrega, a descoberta é por **navegação**, priorizando
  URLs com cara de produto (`.html`, id numérico no fim) — em largura pura o orçamento
  acaba nas categorias.
- **ENDEREÇO NÃO É PRODUTO, e confundir os dois já enganou o dono.** O passo contava as
  linhas do sitemap e as chamava de "produto": a Usinainfo aparecia com *"12 produto(s) no
  sitemap"*, e o número ia para **"Catálogo da loja"** e ficava **gravado na fonte** — como
  se a loja inteira tivesse doze itens. `usbuscaroute-sitemap.xml` é o único sitemap dela
  (todos os outros caminhos dão 404) e traz 12 rotas de `/busca/...`.
- **A coleta nunca esteve limitada** — o defeito era só de relatório. Medido: com limite
  20, a Usinainfo entrega **20 produtos em 78 s**, abrindo 35 páginas, com 20 códigos
  distintos. A navegação compensa o sitemap inútil por inteiro.
- **Filtrar por "cara de produto" não resolveria.** Das 12 rotas, onze não têm cara de
  produto e a décima segunda tem **por acidente**: `baterias-18650` casa com o padrão de id
  numérico, e 18650 é o modelo da bateria.
- Hoje o passo diz **"N endereço(s) no sitemap"**, que é o que foi contado, e o total só
  vira "produtos da loja" depois de **provado** que aquele sitemap lista produto — ou seja,
  quando pelo menos um endereço dele virou produto de verdade. Sem prova, `null` e
  travessão na tela. E a frase distingue a origem: catálogo público da plataforma
  (`produtosNoSiteFonte: "catalogo"`, o caso dos 2.296 da Casa da Robótica, que vêm do
  `/web_api/products` e **não** do sitemap) ou sitemap.

---

## Armadilhas da stack

- **`prisma migrate dev` é interativo** e falha aqui. Use
  `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`
  gravando em `prisma/migrations/<timestamp>_nome/migration.sql`, depois `migrate deploy`.
- **Ele nem sempre regenera o client.** Depois de migrar: `npx prisma generate` **e
  reiniciar o servidor** — o dev server mantém o client antigo em memória e a tela mostra
  "banco indisponível" com o Postgres saudável. **Esta armadilha já estava escrita aqui e
  ainda assim foi repetida** ao adicionar a coluna `instrucoes`: migration aplicada,
  `generate` rodado, servidor não reiniciado — e o campo não salvava. O sintoma não é erro
  de banco: o client em memória **não conhece a coluna**, então ela some do `update` em
  silêncio e a tela volta como se tivesse salvado. Ler a regra não basta; reiniciar faz
  parte do passo de migrar.
- **Renomear relação no schema deixa telas para trás, e o aviso genérico esconde isso por
  semanas.** `Produto.imagens` virou `arquivos` em 27/08/2026; as duas telas de Anúncios
  continuaram pedindo `imagens`, e a consulta falhava inteira. Como `AvisoBanco` dizia
  "não foi possível conversar com o banco de dados" para **qualquer** exceção — e mandava
  subir o Docker —, o dono passou a olhar o Postgres, que estava perfeito. Descoberto só em
  16/09, quando alguém abriu o bloco. O aviso agora separa os dois casos: conexão
  (`P1001`, `PrismaClientInitializationError`) fala do serviço `postgresql-x64-17`; o resto
  diz que o defeito é da consulta e mostra a mensagem do Prisma, que nomeia o campo.
- **Tela mostrando zero pode estar lendo a fonte errada, não contando errado.** A coluna
  "Coletados" exibia 0 com 1.911 produtos em disco: ela lia `_count.paginas` do Postgres,
  que está **vazio de propósito** enquanto a coleta grava em JSON. Trocar o rótulo teria
  escondido o defeito. Enquanto duas origens convivem, número na tela pede a pergunta
  "de onde este veio?" antes de "a conta está certa?".
- **Renomear tabela**: escreva a migration à mão com `ALTER TABLE ... RENAME`. O
  `migrate diff` gera `DROP` + `CREATE` e apaga os dados.
- **Erro de sintaxe envenena o cache do Turbopack, e o veneno sobrevive ao restart.** Um
  arquivo salvo por instantes com erro de parse — no caso, uma aspa a mais deixada por um
  `sed` em `mercados/page.jsx` — derrubou o manifesto de rotas da **subárvore inteira**:
  depois de corrigido o arquivo, `/mercados/fontes` continuou devolvendo **404** enquanto
  `/mercados` e `/integracoes` respondiam 200. O arquivo da rota estava intacto, com
  `export default` no lugar, e **três reinícios do servidor não resolveram**. O que resolve
  é apagar o cache:

  ```bash
  rm -rf .next && npm run dev
  ```

  O sintoma engana: parece rota apagada ou site fora do ar, e não é nenhum dos dois — o
  layout renderiza normalmente em volta do 404. Antes de procurar no código, confira se a
  rota some só numa subárvore e se o arquivo dela foi mesmo alterado (`git status`).
- **Patch com `sed` em JSX cobra caro por isso.** Aspas dentro de atributo e de string
  fazem o comando escapar do que se pretendia, e o estrago não aparece no arquivo editado —
  aparece numa rota vizinha, minutos depois. Em JSX, prefira edição por trecho exato.
- **Abas precisam ficar montadas e apenas ocultas.** Campo desmontado não entra no
  `FormData` — salvar por uma aba invalidava os campos das outras.
- **Arquivo `"use server"` só exporta função assíncrona.** Uma constante exportada faz o
  Next recusar o módulo inteiro.
- **Limite de corpo de Server Action** é 1 MB por padrão; está em **55 MB** no
  `next.config.mjs` desde 30/10/2026 (era 24 MB) por causa dos documentos. Acima disso vem 413 **antes** do nosso código,
  e a tela recebe só "Minified React error #441": por isso o documento também é conferido na tela
  (`MAXIMO_DOCUMENTO_BYTES`, `lib/limites.js`, **50 MB** desde 30/10/2026 por pedido do dono; era 20 MB).
- **`next/image` lança exceção** quando o host não está em `images.remotePatterns` — uma URL
  externa inválida derruba a página. Use `<img>` para URL externa (ver `ehLocal`).
- **Tailwind v4**: `divide-x` usa `border-inline-end`, e o utilitário de translação escreve
  a propriedade `translate`, não `transform`.
- **`pdf-parse` precisa ficar FORA do bundle.** Ele usa o pdfjs, que carrega um worker em
  arquivo separado; empacotado pelo Turbopack o caminho se perde e a leitura morre com
  `Cannot find module .../pdf.worker.mjs` — funcionando fora do Next o tempo todo. Está em
  `serverExternalPackages` no `next.config.mjs`.
- **`exceljs` foi escolhido no lugar de `xlsx`**: o `xlsx` no npm está parado na 0.18.5 com
  vulnerabilidades sem correção, porque a SheetJS saiu do npm. O `exceljs` traz um aviso
  **moderado** transitivo (`uuid` < 11.1.1, GHSA-w5hq-g745-h8pq), cujo caminho vulnerável
  exige passar buffer próprio a `v3/v5/v6` — coisa que ler planilha não faz.
- **`String.replace` interpreta `$` na string de substituição.** `` $` `` insere tudo que
  vem ANTES do casamento: um patch com isso injetou 3120 caracteres no meio de
  `normalizar.js`. Em substituição gerada por script, use função `() => novo`.
- **Barra invertida some entre shell e JS.** Um `node -e` com `\d` gerou `d` no arquivo:
  código válido que não fazia nada, e o lint passou. Patch com regex vai por arquivo.
- **Não canalize teste com `| head`.** O SIGPIPE mata o processo antes da limpeza, deixa
  linhas no banco e envenena a execução seguinte. Redirecione para arquivo e leia depois.
- **Constante usada antes da linha que a declara, no mesmo componente, derruba a página em produção** ("Cannot access 'as'
  before initialization", página inteira em branco). Caso real em 26/10/2026: o popup de etapas do Sincronizar da LI usava
  `linkDoPainel`/`linkDoSite`, declarados mais abaixo em `EditorAnuncioLI.jsx`; só quebrava no instante em que o popup abria.
  Desde então o `eslint.config.mjs` tem `no-use-before-define` com `variables: false` (só o uso no MESMO escopo; dentro de função
  de clique é seguro e passa). O minificado da VPS se lê por SSH em `.next/static/chunks/` no contêiner `app`.
- **React 19 barra `setState` dentro de efeito.** Para ler `localStorage`, use
  `useSyncExternalStore` (ver `src/lib/preferenciaMenu.js`); para reagir ao resultado de uma
  ação, trate dentro do próprio `useActionState`.

---

## Produtos: "Buscar por código" no cadastro novo

Pedido do dono em 16/09/2026. **Desde 19/09/2026 o botão se chama "Clonar a partir de um código"**
(o arquivo e a ação continuam `BuscarPorCodigo`/`buscarPorCodigo`): é isso que ele faz, e o nome
diz o que esperar. A explicação mora só na bolha "i", sem parágrafo fixo. O botão fica ao lado de Salvar/Cancelar, **só em produto novo**
(num produto existente, sobrescrever o cadastro com um clique é arriscado demais). Procura por
**igualdade** de código, EAN ou MPN em `Produto` (Rise) e `ProdutoColetado` (fornecedores e
concorrentes), em `src/lib/buscaPorCodigo.js`.

- **Um resultado preenche direto; mais de um vira lista** com a origem. O mesmo código em
  fornecedor e concorrente traz nome e descrição diferentes, e quem escolhe é o operador.
  Em 16/09 nenhum código se repetia entre fontes, então **a lista nunca foi vista com dado
  real**.
- **Os campos são não controlados** (`defaultValue`). Preencher é remontar o corpo do
  formulário com `key={versao}`. **Clonar RECOMEÇA DO ZERO** (pedido do dono em 19/09/2026):
  parte dos `valoresIniciais`, o `FormData` lido na montagem (Unidade "UN", Situação ativa, o
  resto vazio), e sobrepõe só o que o produto achado trouxe **com valor**. Partir do que estava
  na tela fazia a segunda busca herdar da primeira tudo o que a nova não traz (Marca, NCM, peso
  e estoque de um produto misturados com o outro). Junto saem os ícones já usados (voltam a
  azul) e as opções de título pedidas para o Nome antigo. **A lupa sai junto** (pedido do dono em
  19/09/2026, depois de ver o contador da lupa ainda apontando para o primeiro clone): as
  referências marcadas, os valores lidos delas (`valoresRefs`, que acendem os ícones de marca,
  peso, NCM), a busca da janela (`reiniciar()` em `ReferenciasDeMercado`), as linhas de
  fornecedores e concorrentes que entraram sozinhas a partir da marcação, e os documentos
  enviados (apagados do lote temporário). O que foi digitado antes da busca **também some** — é
  o preço de clonar sem confirmação. A **IA** (título, descrição, medidas) segue **somando** ao
  que está na tela (`aplicar` sem `recomecar`).
- **Preço de CONCORRENTE vai para "Preço venda"; o de fornecedor não** (19/09/2026). O
  concorrente entra como ponto de partida, sempre o preço normal (ver "Preço: sempre o NORMAL"
  em Convenções), e continua editável. O de fornecedor é custo, e vender por ele é vender sem
  margem: aparece na lista só para comparar. De produto da Rise copia quase tudo, **menos a
  localização e o link da Loja Integrada**, que pertencem àquela peça.
- **O código do produto achado vai SEMPRE para o SKU**, inclusive por cima do que já estava no
  campo (pedido do dono em 16/09/2026; antes só entrava com o campo vazio e o código livre).
  Outro código, só pela varinha (25xxxx). Código repetido ou que não serve de nome de pasta
  é recusado no Salvar, com o motivo.
- **Marca e Modelo são sempre MAIÚSCULAS** (pedido do dono em 16/09/2026): a tela converte ao
  digitar (sem mover o cursor), ao escolher da lista e ao vir da busca por código; o
  `ProdutoSchema` converte de novo ao salvar, e a importação do Bling também. Os 5 produtos
  já importados foram convertidos no banco ("Genérica" virou "GENÉRICA").
- Marca igual ao nome da loja é descartada: a Casa da Robótica publica a si mesma em `brand`.
- **As imagens vêm junto**, pedido do dono em 16/09/2026. O produto novo ainda não tem pasta,
  então a tela mostra a **prévia** no lugar da imagem e a cópia acontece no **Salvar**
  (`anexarImagens` em `src/lib/imagensImportadas.js`, que a importação do Bling também usa).
  - **O formulário manda só a referência** (`importarImagensDe` = `rise:<id>` ou
    `coletado:<id>`), e os endereços são lidos de novo no servidor. Aceitar endereço vindo do
    navegador faria o servidor baixar o que alguém mandasse.
  - **Passa pelo `salvarArquivo`**, com as regras do envio manual (JPEG/PNG, 500 a 1920 px).
    O tipo é lido **pelos bytes**, porque CDN de loja devolve `octet-stream`. Foto recusada não
    desfaz o cadastro: a tela do produto criado mostra quantas vieram e quantas ficaram de fora
    (`?imagens=&recusadas=` na URL). Medido com o 06811 da Usinainfo: 4 copiadas e 1 recusada,
    a `large_default` de 397 px.

## Produtos: referências de mercado e texto por IA

Pedido do dono em 16/09/2026, como etapa de criação de anúncio. A **lupa ao lado do Nome** abre
uma **janela (pop-up)**, e não um painel no meio do formulário: o dono pediu a troca no mesmo
dia. A janela lista fornecedores e concorrentes **parecidos** com o Nome
(`src/lib/buscaPorPalavras.js`, lendo a mesma `produtosParaLista` da tela Mercados). O
operador marca referências e pede **título** ou **descrição** à IA (`src/lib/ia/anuncio.js`).

- **A busca é por relevância, não por "todas as palavras".** A primeira versão usava a
  `combina` do Mercados, e o título inteiro `PLACA COMPATIVEL ARDUINO UNO R3 CH340 COM CABO USB`
  **não achava nada**, com 37 produtos tendo "arduino uno": ninguém repete as nove palavras. A
  nota vai de 0 a 1 e é a fração do peso do título que aparece no produto. Entra quem tem pelo
  menos metade (com até 2 palavras, todas). A lista é ordenada pela nota, e a janela mostra a
  coluna "Parecido".
  - **Peso pela raridade** (log N/df), com bônus de 1,5× para palavra com dígito. Com peso
    igual, "SENSOR DE DISTÂNCIA ULTRASSÔNICO HC-SR04 5V" punha sensores ToF (sensor +
    distância + 5V) no nível do HC-SR04.
  - **Compara por palavra, não por trecho** (`casaPalavra` em `texto.js`). Por trecho, o "4" de
    "4 canais" casava com "RS485". Até 3 caracteres, a palavra precisa ser igual; mais longa
    pode ser o começo ("ch340" em "ch340g").
  - **Cada nome é indexado em várias formas** (`indiceDePalavras`): a palavra sem símbolo, os
    pedaços dela e os pares de pedaços vizinhos. É o que junta "HCSR04" com "HC-SR04" e "5V"
    com "5 V".
  - A **tela Mercados continua com `combina`** (todas as palavras): lá o operador filtra, e
    filtro não pode trazer linha que não tem o que se digitou.
- **A marcação NÃO é gravada**, por decisão do dono: serve só para gerar o texto. O Mercados
  continua sem vínculo com `Produto`.
- **A janela só busca e marca; os botões de IA ficam no formulário**, pedido do dono no mesmo
  dia. O título era **só o símbolo (✦) ao lado da lupa** (**substituído em 04/10/2026 pela lista "Escolher o
  título"**, que traz os títulos dos produtos marcados e a opção de IA; ver mais abaixo), e só aparece com
  referências marcadas.
  **"Criar descrição"** fica no topo da **aba Descrição** e abre uma janela própria
  (`JanelaDescricao.jsx`): à esquerda, os produtos marcados **em abas lado a lado** (a cor do
  ponto diz fornecedor ou concorrente; ficha, descrição da loja e link); à direita, a criação
  com IA. Começou como seções empilhadas, e o dono redesenhou em abas. O texto gerado aparece **editável**, e só vai para
  o campo em "Usar esta descrição".
- **A descrição segue o padrão da loja**, que o dono definiu em 16/09/2026, em **texto puro**
  (é exportada para várias plataformas): TÍTULO EM MAIÚSCULAS · **2 parágrafos sucintos, SEM
  linha em branco entre eles** (o que é e o que diferencia; como usar e para quem; eram 2 ou 3
  separados até a revisão do dono no mesmo dia), **cada um com no máximo 4 linhas**
  — **padrão "técnico-comparativo" dos parágrafos, revisado com o dono em 22/09/2026**: o
  primeiro começa pelo NOME do produto como sujeito ("A Placa...", "O Sensor..."), diz o que é e
  a especificação central que decide a compra (chip/CI, processador, clock), terminando na tensão
  de operação quando as referências trouxerem; o segundo é compatibilidade prática — o que o
  produto aceita ou exige junto (shields, bibliotecas, módulo complementar) e o que acompanha.
  Frases completas com verbo ligando os fatos ("possui", "é compatível com"), nunca lista
  telegráfica separada só por vírgula; tom acessível, sem perder precisão técnica, sem adjetivo de
  efeito.
  (`LIMITE_PARAGRAFO`, que foi 230 até 25/10/2026 e hoje é 550; ver "Parágrafos no estilo da Smartkits"). Parágrafo
  mais longo volta uma vez para a IA encurtar, com o texto recusado. Se ainda passar, ficam
  as frases inteiras que cabem (`frasesQueCabem`), nunca corte no meio da frase ·
  `Especificações técnicas:` (era "Características") com `- Nome: valor;` ·
  `Itens inclusos: (Cod:SKU)` com `- 01 ITEM;` · `Garantia:` com
  `- Garantia Legal de 90 dias (contra defeitos de fabricação);`.
  **As duas últimas linhas de "Especificações técnicas" são sempre `- Dimensões(CxLxA):
  68x53x10mm;` (sem espaço antes do parêntese nem em volta do "x") e `- Peso: 55g;`** (pedido do dono em 16/09/2026), escritas pelo código
  (`linhaDeDimensoes`/`linhaDePeso` em `medidas.js`) para serem **lidas de volta**
  (`medidasDaDescricao`). A IA devolve `pesoGramas` e `dimensoesMm` como números, e
  especificação de medida que ela puser na lista é descartada, para não aparecer duas vezes.
  **Medida já preenchida no formulário vence a da IA**: o texto não pode dizer uma coisa e o
  campo outra. Ao usar a descrição, e ao sair do campo Descrição (texto colado ou editado), as
  medidas lidas vão **só para os campos vazios**, e o aviso diz quais. Medida faltando some da
  letra do rótulo: `(CxA): 30,5 x 17mm`.
  **O campo Descrição é um só, em texto puro e alto (40rem)**: as abas "Escrever" e
  "Pré-visualizar" e o conversor de Markdown (`Markdown.jsx`) saíram, porque a prévia passou a
  mostrar o mesmo texto do campo.
  **Sem seção de documentos técnicos**: chegou a existir no mesmo dia, e o dono tirou. Texto puro
  não tem link clicável, e os arquivos só terão endereço público na VPS. A lista com link será
  feita na Loja Integrada, que aceita HTML, numa etapa própria.
  **A ordem e a pontuação são do código** (`montarDescricao`), não da IA: a IA devolve JSON
  (`paragrafos`, `caracteristicas`, `itensInclusos`), e o texto é montado aqui. O
  `textoPuro` tira `**`, `#`, crase e emoji que escapem da instrução, e só os 2 primeiros
  parágrafos entram. Pedir o texto
  pronto dava variação a cada chamada. O título e o código saem do Nome e do Código do
  formulário **na hora de gerar**, e a garantia é texto fixo (`GARANTIA_PADRAO`). O
  `;`/`.` que vier no fim de um valor é removido antes de pôr o `;`, para não sair dobrado.
  Medido em 16/09 com 3 referências de placa Uno: 14 s, 21 características.
- **A descrição acompanha o Nome** (pedido do dono em 25/10/2026: "quando eu alterar o título mudar automaticamente o título na
  descrição e o primeiro campo do itens inclusos, mas a descrição ainda deve ser editável nesses campos"). Ao digitar no Nome do
  cadastro de produto, a 1ª linha da descrição e o 1º item de "Itens inclusos" (`- 01 NOME;`) trocam pelo Nome novo em maiúsculas,
  **só se a linha ainda for o Nome de antes**: quem editou uma delas à mão (outro texto, quantidade 02, acessório no lugar) a mantém, e
  a outra continua acompanhando, cada uma por si. Regra pura `acompanharTituloNaDescricao` (`lib/ia/revisaoDescricao.js`, testada no
  `teste:extracao`); o `CampoNome` guarda o Nome de antes (o último não vazio, então apagar tudo e digitar outro continua
  acompanhado) e o `FormularioProduto` escreve na descrição pela via da digitação (`escreverNoCampo`, o setter nativo que o
  `IconeDaProposta` já usava), então "alterado" e o rascunho seguem. O Nome escolhido na lista de títulos passa pelo `aplicar`, que faz
  o mesmo. **Não acompanha** a descrição que já não começava pelo Nome (colada de outro lugar) nem o 2º item em diante; o que o dono
  quiser refazer é só digitar a linha igual ao Nome de novo. Conferido na tela no ZZ-TESTE-BLING (digitando no Nome, e com a 1ª linha
  editada à mão).
- **O título vem em 3 opções para escolher** (`gerarTitulos`, `OPCOES_DE_TITULO`). Com um
  título só, o dono tinha que clicar de novo até sair um bom, e cada volta é uma chamada paga.
  Nada vai para o Nome até ele clicar numa opção. Opção acima de 60 caracteres ou repetida é
  descartada, e uma segunda chamada pede só as que faltaram, mostrando as recusadas.
  O pedido manda variar **o que ganha espaço** (CI, especificação, o que acompanha), não só a
  ordem: foi o que deu três opções realmente diferentes no teste do relé. Por isso a marcação
  (`marcados`) mora no `FormularioProduto`, e não na janela: os botões precisam dela com a janela
  fechada. As palavras enviadas à IA são as do Nome no momento do clique.
- **O título agora é escolhido numa LISTA, e o botão "✦" saiu do sistema** (pedido do dono em 04/10/2026).
  Ao lado da lupa, depois que há produtos marcados, o botão **"Escolher o título"** (`ListaDeTitulos`, em
  `FormularioProduto.jsx`) abre uma lista só com:
  - os **títulos dos produtos de fornecedores e concorrentes marcados na lupa**, cada um com a loja e o tipo e a
    contagem dos 60 do Mercado Livre (passar de 60 não impede escolher: o Nome mostra o aviso). Entram em
    **MAIÚSCULAS**, como o padrão da loja (o que o Bling já usa), e **sem repetir**: o mesmo nome em duas lojas
    vira uma linha com as duas origens;
  - e, **na mesma lista**, a opção **"Gerar título com IA"**, que chama a **mesma ação de antes**
    (`criarTitulosIA` → `gerarTitulos`, o mesmo `PADRAO_TITULO`, 3 opções de até 60 caracteres) e põe as 3 na
    própria lista, com o selo "IA" e o link "Gerar outras opções".
  Nada vai para o Nome até o dono clicar numa linha. O que não mudou: a IA só roda no clique, e o aviso de erro
  continua embaixo do Nome.
- **A marcação fica fora dos trechos com `key={versao}`.** Preencher o Nome remonta os campos,
  e ela sumiria junto. Por isso o formulário tem dois `Fragment` (`geral-` e `abas-`).
  O `BotaoIA` pode ser remontado no meio da geração porque o estado da chamada também é do
  formulário.
- **A função que lê o formulário vai em prop separada (`aoCriarIA`)**, não dentro do objeto
  `ia`. Um objeto que junta dados e uma função que lê `ref` faz o lint do React Compiler acusar
  "Cannot access ref value during render" no primeiro uso de `ia.quantos`.
- **Foto principal por rota própria**: `/api/mercados/miniatura/[id]`, com `<img loading="lazy">`.
  A miniatura da Nightech é base64 no banco (média de 50 KB, a maior com 1 MB), e 200 linhas
  com a foto embutida pesariam megabytes na resposta da busca. Foto de loja (http) vira
  redirecionamento; base64 vira bytes, **só JPEG/PNG/WebP/GIF**. SVG é XML com script e seria
  servido do nosso domínio.
- **Foto: mouse em cima amplia, clique mostra grande.** A prévia (260 px) usa posição
  `fixed` calculada da miniatura, porque a lista rola num contêiner com overflow que cortaria
  um `absolute`. O clique na foto **não marca a linha**. O Esc da foto grande é ouvido na
  captura da `window` e para ali; sem isso, o mesmo Esc fecharia também a janela de
  referências, que escuta no `document`.
- **Link aberto muda para "Aberto", em roxo**, por estado da tela (`abertos`), e não pelo
  `:visited` do navegador: o histórico guarda visitas de meses atrás e não diz o que foi
  conferido agora. O clique do meio é contado por `onAuxClick`.
- **Medido na primeira chamada real** (16/09, 3 referências de placa Uno):
  `PLACA UNO R3 CH340 COMPATÍVEL ARDUINO COM CABO USB`, com 50 caracteres, em 3,8 s e ~6,8 mil
  tokens de entrada. A descrição levou 17 s, com ~6,2 mil tokens de entrada e 1,2 mil de saída.
- **Padrão de título em `src/lib/ia/padraoTitulo.js`**: TIPO + FUNÇÃO + MODELO/CI +
  ESPECIFICAÇÃO + COMPATIBILIDADE, **em MAIÚSCULAS**. A ordem foi medida nos concorrentes
  (todos abrem pelo tipo da peça, com mediana de 41 a 57 caracteres). A caixa alta é decisão do
  dono e é o que o Bling já usa. O código força maiúsculas e **recusa acima de 60**, pedindo
  uma nova tentativa, em vez de cortar no meio da palavra.
- **O cliente manda só ids.** O conteúdo das referências é lido do banco no servidor, e o
  **nome da loja não entra no prompt**: o que não entra não vaza para o texto da Rise.
- **Modelo `claude-opus-5-5`** (Opus 5.5, desde 13/10/2026; era o `claude-opus-5`) com `fallbacks: "default"` (beta
  `server-side-fallback-2026-07-01`), no máximo 20 referências. **`effort: "low"` na descrição** (`ESFORCO_POR_TAREFA`;
  as outras tarefas não mandam effort): medido na geração do 100101, 3.941 dos 6.129 tokens de saída eram raciocínio do
  Opus 5 (R$ 1,75 por geração). **O prompt da biblioteca vai no `system`**, depois do papel e com `cache_control`, e o
  pedido também tem cache (a retentativa de parágrafo longo manda a nota num bloco à parte, para o cache bater): ver
  `blocosDoSistema` e `blocosDoPedido`. `IA_MODELO` troca o modelo por PROCESSO (constante lida na carga, de propósito:
  a assinatura de `chamar` e a linha do gasto são de outra frente). **Bancada:** `npm run bancada:descricao` (ver
  "Rodar"). GPT na bancada (13/10/2026; o adaptador é o mesmo da janela, ver "Escolha do modelo" abaixo). Resultado no 100101 com o prompt do Arduino (13/10/2026): `gpt-6.1-sol` R$ 0,34 em 52 s, qualidade equivalente à do Opus (junta os quadros, padroniza os nomes, mesmas recomendadas); `gpt-6-luna` R$ 0,015 em 25 s e `gpt-4.1-mini` R$ 0,055 em 22 s FALHAM no que importa (não padronizam os nomes: "Tensão de Alimentação" sai duas ou três vezes com valores diferentes no texto final; somem 7 a 10 campos principais em vez de "?"). Ficam como candidatos só a tarefas simples (título, SEO). Com o cache quente o Opus (R$ 0,38) empata em custo com o Sol. Medido em 13/10/2026 no 100101 (1ª geração, cache frio): Opus 5.5 R$ 1,15 (R$ 0,38 com o cache quente) e `claude-sonnet-5-5` R$ 0,54 em 17 s. O Sonnet padroniza e funde os quadros como o Opus (mesmas recomendadas), mas traz 13 linhas comuns contra 17, não junta as duas opções de Microcontrolador e escreve a tensão sem "5V pela USB". Por isso a descrição segue no Opus 5.5.
- **Escolha do modelo na janela "Criar descrição"** (pedido do dono em 14/10/2026, depois de medir cinco modelos na bancada):
  uma caixa ao lado do prompt com **GPT 6.1 Sol** (padrão, já vem selecionado: pedido do dono no mesmo dia) e **Claude Opus 5.5** (`MODELOS_DA_DESCRICAO`,
  `src/lib/ia/modelosDaDescricao.js`, sem imports). O navegador manda só o id e `criarDescricaoIA` o confere
  (`modeloDaDescricao`: vazio vale o padrão, id fora da lista é recusado). `gerarDescricao` recebe `modeloIA` e `chamar`
  recebe `modelo` (padrão: o do código ou `IA_MODELO`). Para modelo GPT, `clienteDoModelo` cria um cliente do SDK da
  Anthropic só com um `fetch` próprio (`criarFetchDaOpenAI`, `src/lib/ia/gptComoAnthropic.js`) que traduz a chamada para a
  API **Chat Completions** da OpenAI e devolve uma Message da Anthropic; o `fetch` global e o cliente da Anthropic não
  mudam. O prompt vai em `system`, o JSON estrito em `response_format` e o effort em `reasoning_effort`; sem `fallbacks` e
  sem retentativa automática (`maxRetries: 0`). A chave é a de Rise AI > Configurações (Conexao OPENAI) ou
  `OPENAI_API_KEY`; **na VPS é preciso cadastrá-la lá** (o banco é outro). O log vai para `LogIntegracao` com servico
  `OPENAI`. Custo: GPT 6.1 Sol a US$ 2/10 por milhão e cache lido a 5% da entrada (`pesoDoCacheLido` em
  `PRECOS_USD_POR_MILHAO`), na linha de gasto da tela. A escolha vale só enquanto a página está aberta (não é gravada).
  Conferido na tela em 14/10/2026 (100101, prompt do sistema): R$ 0,29 em ~35 s. **Só vale no ar depois do deploy.**
- **Gasto de cada geração na tela** (pedido do dono em 12/10/2026): descrição, título, SEO e categorias da LI mostram
  "Claude Opus 5 · N tokens (entrada / saída) · R$ X" ao lado do botão (`GastoDaIA`, `src/components/ui/`). Quem gera
  cria um `novoGasto()` (`src/lib/ia/gasto.js`), o `chamar` soma cada resposta (a descrição pode fazer 2 chamadas) e a
  ação devolve `gasto` **também no erro** (o que falhou no meio já foi cobrado). Custo pela tabela do Rise AI
  (`PRECOS_USD_POR_MILHAO`, onde o `claude-opus-5` entrou a US$ 5/25) e pela cotação fixa do sistema; cache lido 0,1x e
  gravado 1,25x. Os textos do ML (`tituloML`, `fichaML`, `categoriaML`) ainda não mostram. **Próximo passo combinado
  (Opção 1):** escolher Claude ou GPT na mesma linha, quando o dono tiver a chave da OpenAI.
- **Total gasto no produto** (pedido do dono em 12/10/2026): ao lado do Salvar, "IA salvo" (o total gravado em
  `Produto.gastoIA`, migration `20261012_produto_gasto_ia`) e, em âmbar, "Nesta edição" (títulos e descrições gerados
  desde que a tela abriu, `GastoDoProduto`). O Salvar **soma** a edição ao total, na mesma transação do produto
  (`gastoDoFormulario` confere o campo oculto `gastoIA`; inválido vira nada, nunca erro). Gerar e não salvar não conta.
  "Salvou os dados mas não as fotos/documentos" devolve `gastoGravado` e a tela zera a edição (o segundo Salvar não
  soma duas vezes). O clone nasce sem o total. SEO e categorias da LI mostram o gasto na aba, mas **não entram no total
  do produto** (são salvos pelo editor da LI, não pelo Salvar do produto). Conferido em 12/10/2026 no ZZ-TESTE-BLING
  com um gasto fictício: 0,60 + 0,60 = 1,20 no banco e na tela (depois zerado).
- **`baseURL` fixo em `https://api.anthropic.com`.** O SDK lê `ANTHROPIC_BASE_URL` do ambiente,
  e nesta máquina essa variável existe (vem de outras ferramentas). Sem fixar, a chave da
  loja iria para outro servidor.
- **Precisa de `ANTHROPIC_API_KEY` no `.env`**, que o dono cria no console da Anthropic. Sem
  ela, os botões dizem isso na tela.
- **Auditoria:** `Servico` ganhou `ANTHROPIC` (migration `20260916_servico_anthropic`). Grava
  modelo, `stop_reason`, uso de tokens e erro, nunca o texto.

**Ícones dentro dos campos Código e Preço** — pedido do dono em 16/09/2026:

- **Código automático na faixa 25xxxx** (`gerarSku`): o **maior já usado mais um**, a partir de
  250001. Não reaproveita o buraco deixado por um produto excluído: anúncio antigo ou planilha
  apontariam para outra peça. Dois cadastros abertos ao mesmo tempo podem receber o mesmo número,
  e o SKU único recusa o segundo Salvar.
- **Preço das referências marcadas na lupa**: a lista separa **"Fornecedor · custo"** de
  concorrente (o preço do fornecedor é custo, e vender por ele é vender sem margem). Clicar
  preenche o campo, que continua editável.
- **A lista do "$" segue a ordem da aba Concorrentes** (pedido do dono em 25/10/2026: "menor preço e lojas sem estoque devem ir para o
  fim da lista, assim como feito na aba Concorrentes/Fornecedores; caso o concorrente informe quantidade, também colocar nessa lista").
  `ordenarPrecosDasReferencias` (`lib/estoqueDoConcorrente.js`, a mesma `situacaoDeEstoque` e a mesma exceção da 4hobby da tabela):
  concorrentes antes de fornecedores; em cada tipo, quem vende ou não informa o estoque primeiro, do mais barato ao mais caro, e os sem
  estoque por último. Cada item de `buscarReferencias` leva `estoque` (`{ quantidade, estoqueStatus }`, do produto coletado) e a linha
  mostra "Em estoque · 12 un." (a quantidade só quando a loja a informa) ou "Sem estoque"; sem informação não escreve nada. Conferido
  na tela no 100103 (Easytronics e Solda Fria, sem estoque, no fim) e no 100101.
- Os dois escrevem **direto no `<input>`** (campo não controlado) e marcam o formulário como
  alterado, sem remontar os campos.
- **Marca, Modelo e Número de homologação** usam o mesmo desenho (`CampoDeReferencias`). Cada
  valor aparece uma vez, com as lojas que o publicam.
- **Peso, Altura, Largura, Comprimento e NCM também vêm das referências** (16/09/2026). O NCM é
  a coluna própria, publicada por Fortek, Casa da Robótica e Smartkits; Eletrogate, Saravati e
  Usinainfo não publicam. Peso e medidas são lidos da ficha (`src/lib/medidas.js`, sem imports,
  testado no `teste:extracao`) e convertidos para kg e cm. Cada loja escreve de um jeito:
  `12,3g`; `Altura: 32mm`; `Dimensões (CxLxA): 54 x 30,5 x 17mm`, com a ordem no rótulo;
  `35mm (Altura) x 50mm (Largura)`, com a ordem no valor; e `31 x 15 x 18mm`, sem ordem, que
  vira C x L x A e fica marcado "ordem presumida". **Comprimento do cabo, largura do canal e
  dimensões da embalagem ficam de fora**: não são o corpo da peça. Peso com embalagem entra,
  com o rótulo à vista. Cada opção mostra o texto de onde saiu.
- **Medida é lida da ficha E do texto da descrição** (`medidasDoProdutoColetado`, que usa
  `linhasDeEspecificacao`). Tem loja que só escreve a medida no texto: a Usinainfo deixa
  `- Dimensões (CxLxE): ~54x29x5mm;` e `- Peso: 11g.` na descrição e a ficha sem medida
  nenhuma. Em 16/09/2026 a IA recebia esse texto solto e devolvia `null`, e a descrição saía
  sem Dimensões e Peso. **Correção:** `gerarDescricao` manda a lista "Peso e medidas já
  encontrados nas referências" já lida. Se a IA ainda assim devolver `null`, o código usa a
  medida da referência cujo nome mais se parece com o título (`reservaDasReferencias`), para
  não pegar a de outro produto marcado por engano. A ordem é: formulário > IA > reserva.
- **Ficha lida da lista na descrição parava num item em caixa alta** (`especificacoesDeLista`
  em `coleta/normalizar.js`). Linha curta toda maiúscula conta como título de seção, e
  `- RAM: 256KB;` também é toda maiúscula. A leitura parava ali, e tudo o que vinha depois
  (Dimensões e Peso, no EMW3080V2 da Usinainfo) sumia da aba Características. Agora caixa
  alta só vale como título **sem valor depois dos dois-pontos**. Em 16/09/2026 eram cerca de
  140 produtos cortados (99 da Usinainfo, 30 da Casa da Robótica, o resto espalhado). **Os
  dados gravados só se corrigem na próxima varredura.** O cadastro já não depende disso,
  porque lê a medida também do texto da descrição.
- **Campos de número recusam `e`, `E`, `+` e `-`** (`propsDeNumero`). O `<input type="number">`
  aceita essas teclas por causa da notação científica, e o dono achou `-e` na Garantia. Campo
  inteiro (`step="1"`) recusa também ponto e vírgula. Ao testar com ferramenta de navegador,
  saiba que o ponto e a vírgula chegam como tecla vazia (`key: ""`): o `005` no lugar de `0.05`
  vem da ferramenta, não do bloqueio.
- **Cor dos ícones = uso, e não disponibilidade** (pedido do dono em 16/09/2026, revisto no
  mesmo dia): **azul enquanto não usado, verde depois** (`usos` no `FormularioProduto`, com
  `COR_DE_USO` e `BORDA_DE_USO`). Lupa (verde quando há referências marcadas), lista de título (era o ✦),
  varinha do código e $ preço sempre aparecem. **Ícone de lista (marca, modelo, homologação,
  peso, medidas, NCM) some quando as referências não trazem aquele dado.** Antes foi cinza e
  sem dado, e chegou a ser vermelho quando não usado; o dono pediu azul. "Usado" é escolher um
  valor pelo ícone, e digitar à mão não conta. **Sem aviso azul de "campos preenchidos"**: o
  dono tirou, e a cor verde cumpre o papel.
- **Contador no canto do ícone** (`Contador`), pedido do dono em 16/09/2026. No $ preço e nos
  ícones de lista, mostra quantos valores **distintos** há para escolher, e por isso pode ser
  menor que o número de marcados (a marca da loja é descartada, e valores iguais se juntam). Na
  lupa, mostra quantos produtos estão marcados. A cor acompanha o ícone: azul enquanto não
  usado, verde depois.
- **Lista de um ícone abre sempre dentro da tela** (`ListaFlutuante`). Aberta sempre para baixo
  e alinhada à direita, a do Peso (campo no pé da página e na primeira coluna) saía pela borda
  de baixo e ficava atrás do menu lateral. Agora a posição é decidida em `useLayoutEffect`,
  antes da pintura: abre **acima** quando não cabe embaixo e há espaço em cima, e alinha **à
  esquerda** quando invadiria o `<main>`. O estilo é escrito direto no elemento, sem estado,
  para não haver segunda renderização nem salto.
- **O primeiro bloco do cadastro termina onde terminam os campos**: a coluna da imagem fica em
  `absolute inset-0` dentro de um `relative`, então não dita a altura da linha do grid. A foto
  grande encolhe (`flex-1 min-h-0`), as miniaturas ficam numa linha com rolagem lateral (44 px),
  e a legenda "N imagem(ns) de X · Não importar" cabe em uma linha. Em tela estreita a coluna
  tem altura fixa (`h-80`).
- Para a cor e a presença dos ícones estarem certas **antes** do clique, os valores são lidos
  (`lerCamposDasReferencias`) quando a **janela da lupa fecha** (`aoFechar`), e não ao abrir a
  lista. A marcação só muda dentro da janela, então fechar é o momento certo. O Esc chega ao
  `fechar` por `useEffectEvent`, sem recriar o ouvinte do teclado.
  - **Marca igual ao nome da loja é descartada**: o Eletrogate põe "Eletrogate" nos 2.000
    produtos, e a Casa da Robótica e a Impacto CNC fazem o mesmo.
  - **Homologação quase nunca existe**: medido em 16/09, de 8.588 produtos só um publica o
    número (Saravati, `4556-15-1209`). Os outros escrevem "certificado pela Anatel". Só entra o
    que tem o **formato** do número (`0000-00-0000`), vindo de especificação com rótulo
    Anatel/homologação/INMETRO, ou colado à palavra na descrição. Número solto com hífen pode ser
    telefone.
- **Indicações sempre à mostra: lupa + vínculos salvos** (pedido do dono em 06/10/2026). Antes, as indicações só
  vinham da lupa, e um produto salvo abria sem nenhuma. Agora marca, modelo, homologação, **GTIN/EAN** (novo),
  peso, medidas, NCM, preço e a **lista de títulos** vêm da soma das marcadas na lupa com os **fornecedores e
  concorrentes salvos** na aba Fornecedores / Concorrentes. O "Gerar título com IA" usa a mesma soma.
  - **Os vínculos NÃO entram em `marcados`**: a lupa continua começando vazia (decisão de 22/09/2026, porque
    pré-marcar importava fotos sozinho). Os vínculos ficam em `vinculosItens`, lidos por `buscarPorPalavras` com
    `limite: 0` (só os vínculos, sem achados por semelhança). É só leitura: nada é gravado, nenhuma foto é trazida.
  - Relê quando a lista de fornecedores/concorrentes da tela muda, com 600 ms de espera (o nome de um fornecedor
    novo muda a cada tecla, e a busca lê o acervo inteiro, uns 4 s). A lupa entra pelo que estava marcado quando
    a janela **fechou** (`idsDaLupa`), como antes.
  - `buscarReferencias` com o **Nome vazio** passou a achar os vínculos (antes devolvia nada). Fornecedor sem
    código nem link, sem Nome, não escolhe produto no chute.
  - **EAN só entra com formato de código de barras** (8, 12, 13 ou 14 dígitos, `eanValido`): há loja que põe o
    código interno no campo de EAN.
  - **Links de consulta rápida abaixo do GTIN / EAN** (pedido do dono em 06/10/2026): "Consultar em: Cosmos ·
    EAN-Search · Product-Search" abre o site numa aba nova com o código digitado na hora (só os dígitos); com o
    campo vazio, usa o Nome. O `pt.product-search.net/?q=` é o endereço que o próprio dono usou. O **NCM** tem o
    mesmo "Consultar em: Cosmos" (a busca do Cosmos aceita o NCM de 8 dígitos). Os dois usam o componente
    `LinksDeConsulta`, com as listas `SITES_DO_EAN` e `SITES_DO_NCM`. O endereço é montado no clique, porque o campo não é controlado. `ean-search.org/?q=` está nos exemplos
    da própria documentação; o `cosmos.bluesoft.com.br/pesquisar?q=` **não foi conferido** (o site tem
    verificação da Cloudflare). **Consulta pela API foi descartada** (06/10/2026): o Cosmos é pago (a partir de
    R$ 499,99/mês para 100 consultas por dia; o plano grátis citado em resumos de busca não aparece na página
    de preços), e o EAN-Search também cobra. Ficam só os links.
  - **Conferência do EAN no Mercado Livre** (pedido do dono em 21/10/2026, opção 1): o EAN que o produto JÁ TEM é
    conferido ao abrir o cadastro, ao sair do campo e ao escolher um da lista (só quem edita). Aviso âmbar embaixo do campo
    quando o formato está errado, o dígito verificador não confere (conta da GS1), o código é o do produto completado com
    zeros (o 100106 tinha `0000000100106`) ou, no catálogo do ML, o código é de OUTRO produto (o mesmo `0000000100106` é de
    uma loção; vem o nome com link para `mercadolivre.com.br/p/<id>`). Catálogo sem o código ou com nome parecido (2+
    palavras em comum) não avisa; ML fora do ar também não. Regras puras em `src/lib/eanNoMercadoLivre.js`, consulta em
    `canaisDeVenda/ml/eanNoCatalogo.js` (`GET /products/search?site_id=MLB&status=active&product_identifier=<EAN>`, só
    leitura, memória de 6 h por EAN), ação `conferirEanNoMercadoLivre`. **Buscar o EAN pelo NOME foi medido e descartado**:
    em peça genérica cada vendedor registra o próprio código (o "Uno R3 SMD" tem 6 GTINs em 5 cadastros do catálogo), e
    usar um deles seria pôr o código de barras de outra empresa na NF-e. A lista de todos os suspeitos sai de
    `scripts/conferir-ean-ml.js` (roda na VPS pela entrada do SSH; o ML responde 429 a rajadas, por isso a pausa de 300 ms
    e a segunda volta).
  - **Gerador de GTIN/EAN interno** (pedido do dono em 23/10/2026; spec `docs/superpowers/specs/2026-10-23-gerador-ean-interno-design.md`).
    O dono decidiu **não se associar à GS1** (caro), sabendo que **o Mercado Livre recusa código interno como GTIN e a
    SEFAZ tende a barrar na NF-e** ("depois os problemas com ML e NF eu resolvo"). O código é o EAN-13 da faixa de uso
    interno da GS1: `2` + zeros à esquerda + os dígitos do SKU (até 11) + dígito verificador (100101 → `2000001001011`).
    Derivado do SKU, e não de um contador: único por construção, sem sequência no banco, e a etiqueta mostra o SKU.
    Botão **"Gerar EAN interno"** na linha abaixo do campo GTIN/EAN (à direita de "Consultar em"), só com o campo vazio e
    só para quem edita; SKU com letras ou vazio dá a recusa em vermelho, sem escrever. O **Salvar recusa EAN de 13 dígitos
    começando com 2 cujo dígito verificador não confere** (antes da checagem de EAN repetido); código de fabricante segue
    sem conferir dígito. Regras puras em `src/lib/eanInterno.js` (`gerarEanDoSku`, `ehEanInternoDoRise`,
    `problemaDoEanInterno`), com `calcularDigitoVerificador` em `eanNoMercadoLivre.js`; testes no `teste:extracao`.
    Conferido na tela em `/produtos/novo` (gerar, apagar, SKU com letras); **a recusa do Salvar na tela não foi vista**: o
    servidor da porta 3000 era de outra sessão e estava com o `acoes.js` antigo em memória (gravou o DV errado uma vez; o
    EAN de teste foi desfeito no banco). Fora: gerar em lote, etiqueta, mudanças nos canais.
    - **Na proposta automática o EAN é SEMPRE o interno** (dono, 23/10/2026: "sempre gerar EAN, independente se tem ou
      não"; roteiro **v4**): a seção 6 manda gravar `escolhido: { valor: "interno" }` sem pesquisar EAN na internet, os
      EANs dos concorrentes vão em `descartados` só como registro, e `gravarProposta` troca "interno" pelo EAN-13 do
      código (`gerarEanDoSku`), com a origem "EAN interno do Rise". Código com letras recusa a seção com o motivo
      (a conversa grava `escolhido: null`). Testes no `teste:proposta` (228).
  - Medido em 06/10/2026 no 100103, servidor de desenvolvimento: as indicações aparecem uns 17 s depois de abrir
    a página. As ações do servidor rodam uma de cada vez, e a preparação das fotos vem antes. Testes em
    `teste-cadastros` ("Indicações dos vínculos salvos").
  - **Abrir o cadastro sem varrer o acervo (16/11/2026, pedido do dono: "ao clicar ao salvar, ele aguarda terminar o
    carregamento"; Opção 1):** a leitura das indicações (`buscarReferencias` com `limite: 0`) lia os **120 mil** produtos
    coletados a cada abertura (4 a 6 s na VPS), e o Salvar esperava atrás dela na fila das ações. Agora: sem vínculo
    (produto novo) volta vazio na hora e o formulário nem chama o servidor; com vínculos, `produtosDosVinculos` lê no banco
    só os possíveis (concorrentes pelo id; do fornecedor com código, os do código parecido na loja dele; com link, os do
    mesmo endereço; sem os dois, a loja inteira, porque a escolha é pela nota) e `notasPelaRaridadeDoAcervo` mede a
    raridade das palavras lendo só a coluna `buscaTexto` (a palavra só casa se aparece no texto sem separadores, então o
    índice é montado só para esses). As notas são as MESMAS do acervo inteiro: `teste:cadastros` compara os dois caminhos
    em 4 casos, e 7 produtos reais do PC deram iguais (2,6 s → 0,6 s cada). `pesoDaPalavra` e `notaComPesos` (texto.js)
    saíram de `notasDeRelevancia`, que não mudou; `produtosParaLista` aceita um filtro opcional. A lupa (limite 200) segue
    lendo o acervo inteiro.

**O React 19 limpa o formulário depois da action**, e o que volta é o `defaultValue`, não o
que foi digitado. Num Salvar recusado (SKU repetido), o SKU voltava **vazio** junto com a
mensagem de erro. Agora a action guarda o que foi enviado como valor inicial
(`setPreenchido`), e o reset devolve os mesmos valores. Vale para todo campo não controlado
deste formulário.

## Produtos: importação do Bling, margem de lucro e paginação (22/09/2026)

Sessão de correções e funcionalidades pedidas pelo dono depois da primeira importação completa
do catálogo do Bling (1.316 produtos de formato simples).

**Importação do Bling — dois bugs achados testando com produtos de verdade:**
- **A paginação do catálogo quebrava com o filtro de formato.** `listarCatalogo` decidia "acabou
  a paginação" olhando o tamanho da lista **já filtrada** (só formato `S`), não da página crua do
  Bling — uma página cheia de variação/composição tinha poucos itens `S` e parecia a última
  página, cortando o resto do catálogo. Corrigido: o critério de parar usa o tamanho da página
  crua (`importarBling.js`).
- **(HISTÓRICO: a importação em lotes saiu em 07/10/2026; hoje o botão importa um código.)** **O
  botão "Importar do Bling" travava aos 20 produtos numa fila grande.** `importarProximo`
  encadeava só **um** lote extra (uma chamada aninhada), e parava em silêncio depois disso — sem
  erro, sem "Importação completa". Numa fila de exatamente 10 (os primeiros testes) isso nunca
  apareceu; numa fila de 1.266 ele parava aos 20. Reescrito como um laço de verdade
  (`BotaoImportarBling.jsx`), com um `ref` (`rodandoRef`) para o Pausa interromper entre um lote e
  o próximo — o estado do React sozinho leria o valor antigo, capturado no fechamento.
- **Fornecedor do Bling, em RASCUNHO** (`Produto.fornecedorRascunho`, migration
  `20260922_produto_fornecedor_rascunho`): a importação grava `{nome, descricao, codigo,
  precoCusto}` sem criar `Fornecedor`/`ProdutoFornecedor` — pedido do dono: "esses campos devem
  ser apenas rascunhos". A aba Fornecedores mostra essa linha como editável; **salvar o produto**
  confirma em vínculo de verdade (reaproveitando `Fornecedor` existente pelo nome) e zera o
  campo. Combinado de **duas chamadas** à API do Bling, porque o fornecedor vem espalhado:
  `GET /produtos/{id}` traz só o nome (`fornecedor.contato.nome` — não `fornecedor.nome`, que não
  existe), e `GET /produtos/fornecedores?idProduto=` traz descrição (o que o Bling chama
  "Descrição no fornecedor" é, na prática, o link do produto no site do fornecedor, ex.
  AliExpress), código e preço de custo. Quando o produto tem mais de um fornecedor cadastrado,
  usa o marcado como `padrao`, igual ao Bling.

**Margem de lucro no campo Preço venda** (`CampoPreco` em `FormularioProduto.jsx`): ícone de
calculadora ao lado do ícone `$` abre um painel com Fornecedor (custo, só leitura — quem muda é a
aba Fornecedores), Preço de venda, % de lucro e Margem financeira, os três últimos editáveis e
sincronizados entre si (mudar um recalcula os outros dois e o campo principal). No campo
principal, mostra `(X% / R$Y)` entre parênteses, colorido: vermelho se o preço fica abaixo do
custo do fornecedor (prejuízo), amarelo com lucro líquido abaixo de 60%, verde a partir de 60%.
- **Imposto de 6% embutido no lucro** (`IMPOSTO_PADRAO`, fixo por enquanto — pedido do dono:
  "futuramente faremos esse valor dinâmico"): lucro líquido = `preço × (1 − 6%) − custo`. O
  painel mostra o valor do imposto em R$ e uma nota avisando que é fixo.
- **Bug corrigido no painel:** editar "% de lucro" ou "Margem financeira" **reescrevia o próprio
  campo a cada tecla** (a função que propaga o novo preço também escrevia de volta no campo que
  originou a mudança), e digitar "60" virava "6" — o "0" seguinte "entrava" depois do campo já
  ter sido resetado para "6.0". Corrigido: cada campo tem um `origem` que nunca é sobrescrito por
  si mesmo, só reformatado (2 casas / 1 casa) ao perder o foco.

**Lista de Produtos, paginada e ordenável** (pedido do dono, mesmo padrão de Mercados):
- **25 por página**, navegação compacta no topo (ao lado da busca) e completa embaixo
  (`Paginacao`, reaproveitado de `src/components/mercados/`). Antes a lista carregava os 1.316
  produtos de uma vez e ficava pesada para interagir.
- **Cabeçalhos clicáveis** (Código, Localização, Preço, Estoque): ciclo nada → crescente →
  decrescente, ordenado **no banco antes de paginar** — importante, senão "ordenar por preço" só
  reorganizaria os 25 da página, sem tocar no resto do acervo.
- **"Conferido" agora grava no banco** (`Produto.conferido`, migration `20260922_produto_conferido`)
  — antes vivia só no navegador (`ConferidoProduto.jsx`) e sumia ao recarregar. A caixa ao lado da
  busca mostra `N produto(s) (M verificados)`, contados no banco (todo o acervo, não só a página).

**Lupa de referências de mercado (`ReferenciasDeMercado.jsx`):**
- **Marca sozinha, ao BUSCAR, quem já está vinculado ao produto** (comparando por
  `produtoColetadoId` para concorrente e por nome para fornecedor) — mas **só reage a uma busca
  nova**, nunca ao abrir a página. Uma primeira versão pré-marcava no carregamento da página e
  isso disparava efeitos que deviam ser só por ação do operador (o painel de imagens chegou a
  tentar importar fotos de 20 produtos marcados sozinho, só de a página ter carregado) — revertido
  a pedido do dono.
- **Verde mais forte** nos itens marcados da busca (`bg-emerald-100`/`accent-emerald-600`, no
  lugar do azul claro `bg-sky-50` de antes, que sumia na tela).
- **Tooltip com o texto completo** ao passar o mouse nas colunas "Concorrente" e "Produto" da
  tabela de Concorrentes, e "Descrição no fornecedor" da tabela de Fornecedores — o corte
  (`truncate`) é só visual, os campos não têm limite de caracteres no banco.

**Janela "Criar descrição" (`JanelaDescricao.jsx`):**
- **Conteúdo de cada referência em DUAS sub-abas**: Descrição (o texto original da página) e
  Especificações (com a quantidade entre parênteses no rótulo) — antes vinham empilhadas, e uma
  ficha técnica longa empurrava a descrição para baixo da rolagem.
- **"Levar para edição"** (pedido do dono em 06/10/2026): na sub-aba Descrição de qualquer referência,
  inclusive a "Descrição atual", o botão põe aquele texto na área de edição da direita, no lugar de gerar com IA.
  Abre em "Editar texto completo" (o texto da loja não segue o padrão), e zera as opções de parágrafo e as
  divergências da geração anterior. Se já houver texto lá, pergunta "Substituir?" antes; desabilitado enquanto a
  IA escreve. Não custa nada: nenhuma chamada à IA.
- **Prompt editável, com "Salvar prompt"** (pedido do dono em 06/10/2026, no molde do Nano Banana): no lugar do
  texto informativo, **uma linha com o botão "Editar prompt"** e o estado ("o padrão do sistema", "o salvo por
  você" ou, em âmbar, "editado, vale só nesta janela"). O botão abre o prompt numa **janela grande por cima**
  (`editandoPrompt`), para a área da descrição ficar com o espaço (pedido do mesmo dia). "Salvar prompt" grava e
  fecha; "Fechar", o X, o Esc e o clique fora fecham mantendo a edição só para esta janela. A caixa vem já
  carregada com o salvo. São só as
  INSTRUÇÕES (`PROMPT_DESCRICAO_PADRAO`, em `anuncio.js`); o Nome, as referências, as medidas e as divergências
  entram sozinhos antes dele (`montarPedidoDaDescricao`). Editar sem salvar vale só para as gerações da janela
  aberta; "Voltar ao salvo" descarta, "Restaurar padrão" põe o texto do código na caixa (e só vale depois de
  salvar). Vazio ou acima de 12.000 caracteres (`MAXIMO_PROMPT_DESCRICAO`) não gera nem salva; o servidor confere
  de novo (`limparPromptDaDescricao`).
  - **BIBLIOTECA DE PROMPTS** (pedido do dono em 09/10/2026: "Microcontrolador", "Motor DC"...). A linha do
    prompt virou uma **lista de escolha** ("Prompt: [Microcontrolador ▾]  ✏ Editar prompt"). Escolher na lista põe
    o texto daquele prompt na caixa, e a edição não salva do anterior se perde.
    - **"GERENCIAR PROMPTS"** (redesenhado pelo dono em 10/10/2026; o botão era "Editar prompt"). **O que está
      acima desta linha sobre "Salvar prompt", "Voltar ao salvo", "Restaurar padrão" e "editado, vale só nesta janela"
      ficou para trás:**
      - **Topo:** seletor dos prompts, **"+ Novo prompt"** (limpa nome e texto, deixa o seletor vazio e põe o cursor
        no Nome) e "Usar como padrão" (ou o selo "padrão: já vem escolhido ao abrir"). X no canto.
      - **Quadro do prompt:** o **Nome** na primeira linha, sempre visível (renomeia o escolhido ou dá nome ao
        novo), o ícone de **copiar** o texto inteiro e o contador; o texto embaixo.
      - **Rodapé: só Excluir e Salvar.** Salvar cria o novo ou grava o escolhido e fecha o popup; sem nome não
        salva. Excluir pede confirmação e fica cinza no do sistema e no novo ainda não salvo.
      - **Alteração não salva** + clique fora, X, Esc, trocar no seletor ou "Novo prompt": pergunta **Sair**
        (descarta; o novo descartado volta ao escolhido antes dele), **Salvar** ou **Cancelar**, no molde do "Sair
        sem usar?" da janela (`saidaDoPrompt`, `comPergunta`). Por isso a edição deixou de "valer só nesta janela".
      - **A janela gera com o último prompt aberto no popup** (decisão do dono): é o mesmo `promptId`.
      - Conferido na tela em 10/10/2026: editar e clicar fora perguntou, Sair descartou; "Novo prompt" + Salvar criou
        e a janela passou a usá-lo; Excluir confirmou e voltou ao do sistema.
    - **"Padrão do sistema"** é sempre o primeiro da lista e **não se exclui**. **Desde 10/10/2026 ele se edita e
      se salva** (nome e texto, pedido do dono): a edição mora numa linha de `PromptDescricao` com o **id fixo
      `"sistema"`** (`ID_DO_SISTEMA`), que nunca fica com `padrao` ligado; sem essa linha ele é o
      `PROMPT_DESCRICAO_PADRAO` do código, que continua guardado como o original. Não há botão de restaurar: o texto
      original volta só se o dono pedir. Nenhum prompt marcado = ele é o padrão, e a geração usa o texto editado.
    - **Onde fica:** tabela `PromptDescricao` (nome único, comparado sem caixa; `padrao` em no máximo um),
      regras em `src/lib/ia/promptsDescricao.js`. As ações (`promptsDaDescricao`, `criarPromptDaDescricao`,
      `salvarPromptDaDescricao`, `excluirPromptDaDescricao`, `definirPromptPadraoDaDescricao`) devolvem sempre a
      lista atualizada. Nome: até 60 caracteres, não vazio, não o do sistema. `criarDescricaoIA` sem prompt da
      tela usa o marcado como padrão.
    - **Migração `20261009_prompts_descricao`:** o prompt único de antes (linha `"descricao"` da `PromptImagem`,
      06 a 09/10/2026) virou "Meu prompt", marcado como padrão, e a linha velha saiu.
    - Testes em `teste-imagens` ("biblioteca de prompts", 28, com o do sistema editável). Escolher o prompt pela **categoria do produto** fica
      para quando o produto tiver categoria no banco.
  - **"Salvar e sair"** (pedido do dono em 09/10/2026): o antigo "Usar esta descrição" saiu do pé da janela e foi
    para a linha do "Gerar com IA", à direita. Põe o texto na aba Descrição e fecha.
  - Os nomes das partes no texto (paragrafos, caracteristicas, itensInclusos, pesoGramas, dimensoesMm, decisoes)
    são os campos da resposta; tirar um do prompt não quebra a leitura, porque o formato JSON os exige. O
    `SISTEMA` (o papel de redator da Rise) continua fixo e é o mesmo dos títulos.
  - Ao separar o prompt, o pedido montado ficou idêntico, caractere por caractere, ao de antes (conferido contra o
    commit anterior). Testes: `teste-extracao` (regras e montagem) e `teste-imagens` (salvar e ler no banco).
- **Remover uma referência só DESTA geração** (lixeira em cada aba): não desmarca na lupa nem
  mexe no que está salvo — pedido do dono: "não excluir fonte". Reabrir a janela (que reseta o
  estado local `excluidos`) traz todas de volta.
- **Sair com texto gerado pergunta antes** (pedido do dono em 04/10/2026: clicar fora fechava a janela e
  perdia o texto sem avisar). Clique fora, X e Esc passam por `pedirFechamento`, no molde do "Sair sem
  salvar?" do editor do Mercado Livre. **Só pergunta quando há o que perder**: texto já gerado, ou geração em
  andamento (fechar a descarta, e ela é paga); janela vazia fecha direto. O aviso oferece, nesta ordem, **Sair**
  (descarta), **Salvar** (o mesmo "Usar esta descrição" de baixo, desabilitado enquanto houver parâmetro aguardando
  escolha) e **Cancelar** (volta à janela); rótulos trocados a pedido do dono em 06/10/2026 (eram "Sair sem usar",
  "Usar esta descrição" e "Continuar editando"). Com o aviso aberto, o Esc o fecha e volta à edição.
- **3 opções para cada um dos 2 primeiros parágrafos** (pedido do dono em 04/10/2026). A IA devolve
  `paragrafos` como DOIS grupos, `[[p1a, p1b, p1c], [p2a, p2b, p2c]]` (`OPCOES_DE_PARAGRAFO`), e a descrição
  nasce com a **primeira** de cada. A janela mostra as 6 opções em duas listas de escolha, e clicar numa troca
  **a linha do parágrafo** no texto (`trocarParagrafo`, em `revisaoDescricao.js`).
  - **O limite de 230 caracteres vale para CADA opção** (`opcoesDeParagrafos`): a que passa volta para a IA
    reescrever (uma segunda chamada, todas as opções), e a que ainda passar fica nas frases inteiras que cabem
    (`ajustarAoLimite`); o corte pode igualar duas opções, e a repetida sai. Repetida, em branco e a quarta em
    diante também saem. Faltar opção não é erro; só não vir nenhuma é.
  - **Parágrafo editado à mão não é trocado "no escuro"**: a troca procura a linha exata, e se o dono mexeu
    nela a janela avisa em vez de escrever a opção no lugar errado. `organizarDescricao` só mexe nas
    especificações, então as linhas dos parágrafos não mudam sob a troca.
  - O retorno de `criarDescricaoIA` ganhou `opcoesParagrafos`; `texto` continua sendo a descrição pronta.
  - **A janela não importa `anuncio.js`** (puxaria o SDK e o banco para o navegador): por isso o limite não
    aparece como "x/230" na tela, só a contagem de caracteres.
- **Revisão em texto corrido, "Finalizar" e "Reajustar"** (pedido do dono em 10/10/2026; substitui as "duas listas de
  escolha" acima e o "Organizar descrição"):
  - **Uma tela só** (`LinhasDescricao.jsx`): a descrição na ordem final, e no lugar de cada escolha um **quadro
    preto** (`Quadro`) com título curto ("Parágrafo 1: escolha uma opção", "Corrente Pinos I/O") e as opções dentro,
    com as cores internas de antes. O quadro do parágrafo entra na linha que tem a opção escolhida dele. Saiu a lista
    de parágrafos acima do texto e o link "Revisar linha por linha / Editar texto completo": o modo vem do estado
    (com opções = quadros; finalizada, digitada ou levada da esquerda = texto editável).
  - **"Finalizar descrição"** (`calcularFinal` + `finalizar`): cada parâmetro com a escolha do dono e, sem escolha, a
    **recomendada pela IA**; parágrafo sem escolha fica com a 1ª opção; depois `organizarDescricao`. Guarda o retrato
    de antes (`antesDeFinalizar`). O botão vira **"Reajustar descrição"** (hoje se chama "Editar descrição", ver "Quatro ajustes seguintes"), que volta às opções com as escolhas do
    dono; se o texto finalizado foi editado, pergunta antes ("Voltar às opções?"), porque a edição se perde.
  - **"Salvar e sair" não trava mais** por parâmetro pendente: sem finalizar, finaliza sozinho (as escolhas e, no
    resto, a recomendada). Peso e medidas vão aos campos pelas escolhas USADAS.
  - **A IA SEMPRE recomenda** (`recomendacaoDaDivergencia`, em `divergencias.js`, testada no `teste:extracao`): a
    decisão dela quando aponta uma opção da lista; senão a opção com mais lojas (empate: a primeira). **Corrente de
    pico × contínua:** antes a recomendação era apagada; agora vai para a opção que traz a contínua (o valor de
    operação), com o motivo.
  - Conferido em 10/10/2026: o componente renderizado no Node com dados de exemplo (3 quadros, na ordem certa, sem
    repetir o parágrafo) e, na tela, Finalizar → Reajustar → "Voltar às opções?" com texto digitado. **A revisão de
    uma geração de verdade com os quadros ainda não foi vista** (a geração é paga): o primeiro uso é do dono.
  - **Ajustes de 10/10/2026 na mesma tela** (pedidos do dono, itens 8 a 14):
    - **Marca de escolha igual à dos parágrafos:** as opções dos parâmetros usam o **círculo** (vazio; azul com o visto
      quando escolhida) no lugar do "?", e a marca "Selecionada" saiu. As cores do grupo continuam. Cada opção é um
      `role="radio"` dentro de um `radiogroup`.
    - **No fim da linha:** primeiro a **loja** (as que publicam aquele valor), depois o selo "IA recomenda".
    - **Quadro sem opções some:** excluídas todas as opções de um parâmetro, o quadro sai da tela, o parâmetro fica de
      fora da descrição e não conta como pendente.
    - **Mover quadros e linhas:** as setas ˄ ˅ aparecem também no cabeçalho de cada quadro de parâmetro. A `posicao` de um
      quadro é quantas linhas comuns vêm antes dele; quadros na mesma posição seguem `ordemDosQuadros`. Quadro troca com
      o vizinho (posição e ordem) ou passa por cima de uma linha comum; uma linha comum também passa por cima de **um**
      quadro por clique (o quadro ganha ou perde uma linha antes dele). A regra é `moverQuadroNoEstado`
      (`revisaoDescricao.js`, pura, testada). O "Finalizar" e o `calcularFinal` respeitam a mesma ordem.
    - **A tela segue o item movido e o destaca** (fundo azul-claro com anel): `scrollIntoView({ block: "nearest" })`
      **instantâneo** (o suave não rolava a cada clique no navegador de teste), e o destaque some ao clicar fora. Conferido
      em 40 passos numa página de teste temporária (apagada), com a rolagem da página travada como na janela.
    - **Lápis nas linhas comuns das especificações** (`substituirEspecificacao`): a linha vira um campo (Enter ou ✓ salva,
      Esc ou ✕ cancela) e volta no formato "- Nome: valor;", com a unidade colada. A linha editada mostra **"editada"** no
      lugar da loja.
    - **Loja de cada especificação comum** (`lojasDaCaracteristica`, em `divergencias.js`): a IA devolve, em cada item de
      `caracteristicas`, `referencias` (os números das referências de onde o tirou; o pedido manda isso, em
      `INSTRUCAO_DE_REFERENCIAS`, e o nome da loja **continua sem ir para a IA**). O Rise **confere no texto de cada
      referência** (nome, descrição e ficha) se o valor está lá (os pedaços com número, como "16mhz", ou, sem número,
      todas as palavras) e só então mostra a loja; senão a linha fica **sem nome de loja**. **Faixa casa pelos números**
      (`pedacoNoTexto`, 13/10/2026): "7V a 12V" da IA confirma em loja que escreve "7-12V", "7~12V" ou "de 6 até 20 V"
      (número, conector e o outro número antes da unidade; "7 ampères" não é faixa). Antes a Tensão de Alimentação
      voltava sem loja com três lojas publicando "7-12V". Especificação que não veio de
      concorrente nem de fornecedor também fica sem nome (pedido do dono). `gerarDescricao` devolve
      `fontesDasLinhas` (`{ "- Nome: valor;": [lojas] }`, chave = a linha formatada); só valem as referências de loja,
      não as peças de um kit. Vale só para a geração nova: texto digitado ou levado da esquerda não tem loja.
    - **Dica da opção = a característica original da loja** (pedido do dono em 13/10/2026): ao passar o mouse numa
      opção do quadro, cada loja aparece como `4hobby: Microcontrolador: Atmega328P`, e não mais com o título do produto
      (`4hobby: Placa Arduino compatível...`). `identificarDivergencias` guarda em cada fonte da opção a `caracteristica`
      (o `nome: valor` exatamente como a loja publicou; nas medidas, a linha da opção sem o marcador) e
      `dicaDasFontes` (`revisaoDescricao.js`) a usa, caindo no título do produto e depois só na loja se faltar. A dica
      do rótulo "IA" (`dicaDaOrigem`) segue com o título do produto apontado.
    - **Quadros canônicos** (13/10/2026, pedido do dono): os quadros de divergência nascem de `identificarDivergencias` com
      o RÓTULO CRU da loja ("Tensão de entrada (recomendada)" e "Tensão de Entrada" eram dois quadros, e a linha final saía
      com 7-12V e 7-9V juntas), e a padronização do prompt não chegava lá. Agora a IA é o motor de sinônimos: cada
      `decisao` devolve `campo` (o nome padronizado do prompt), `ids` (os quadros que são o mesmo campo), `valor` (a opção
      escolhida no padrão do prompt) e `iguais` (opções que são o mesmo valor escrito de outro jeito).
      `fundirDivergencias` (`src/lib/ia/decisoes.js`) junta os quadros, reescreve as linhas como `- <campo>: <valor da
      loja>;` (a escolhida leva o valor da IA) e manda para `resolvidas` o grupo em que tudo era o mesmo valor (vira linha
      comum, com as lojas de todas as opções); `integrarDecisoes` põe cada quadro na posição que a IA reservou
      (característica com o nome padronizado e valor `""`; quadro sem reserva entra pela prioridade do nome). Resposta no
      formato antigo, id desconhecido e opção fora da lista são ignorados (o quadro fica como antes). O pedido manda
      "Referência N" no lugar do nome da loja (`fontes[].numero`) e a `INSTRUCAO_DE_DECISOES` junto das divergências, então
      vale com qualquer prompt da biblioteca. **Campo novo ou sinônimo novo é só ajustar o prompt.** Exceções: nome que
      começa por peso, dimens, tamanho, medidas, altura, largura, comprimento, profundidade ou espessura é medida e some das
      características; Dimensões e Peso são escritos pelo código e nunca renomeados (`IDS_FIXOS`); o prompt cabe em 12.000
      caracteres (o do Arduino está em 11.963 com CRLF). **O prompt do Arduino (14/10/2026) manda TODOS os 28 campos obrigatórios
      aparecerem, com valor "?" quando não há dado (o operador pesquisa e preenche à mão), e aceita campos a mais**; os nomes
      são "Pinos Digitais I/O" e "Saídas PWM" (escrita "6 (entre os pinos digitais)", para o cliente não somar). Medido no
      100101 com Opus e Sol: 28 de 28 presentes, 4 a 5 com "?". **Só vale no ar depois do deploy** e com o prompt novo salvo na
      biblioteca da VPS.
    - **Estilo dos parágrafos e separador de valores no prompt do Arduino** (25/10/2026, pedidos do dono; só o
      `docs/prompts-descricao/embarcados/01-arduino.txt`, e **só vale depois de colado na biblioteca de prompts da VPS**): "possui", não
      "tem"; tom um pouco mais amigável (a âncora da Smartkits deixou de ser "direto"); depois da vírgula o comprador tem de entender o
      porquê ("sem adaptador externo" vira a explicação de que o USB nativo dispensa o conversor); e duas informações distintas no mesmo
      valor se separam por " / " ("Tensão de Alimentação: 5V a 12V no pino RAW / 5V pela USB"), a vírgula fica só para itens da mesma
      lista ("UART, SPI, I2C"). O prompt está a 9 caracteres do limite de 12.000 (11.991): para caber saíram frases que repetiam regras
      (o "A descrição será apresentada como..." do formato Nome: valor, "Sem evidência, omita o campo", "Não coloque fonte, loja ou link
      dentro de nome ou valor" e "Não presuma que uma placa compatível seja um produto original Arduino"). Os outros quatro prompts
      (ESP32 e demais) não foram mexidos.
    - **Prompt do ESP32** (`docs/prompts-descricao/embarcados/02-esp32.txt`, refeito em 25/10/2026; pedido do dono: "use o prompt do
      Arduino como referência para criar para o ESP32, seguir as mesmas regras; o ESP vai ter mais campos nas especificações pois tem
      Wi-Fi e Bluetooth; pegar os produtos dos concorrentes que são ESP32, analisar com precisão e ver quais dados são relevantes").
      Feito a partir dos **458 ESP32 coletados** no banco do PC (18 lojas; 145 clássicos, 41 CAM, 33 LoRa, 32 S3, 20 C3, 22 com tela)
      e dos 1.198 nomes de campo que elas publicam: 27 obrigatórios (Marca, Modelo = a PLACA, Módulo = ESP32-WROOM-32D..., SoC,
      Processador, Clock, Flash, RAM, ROM, Wi-Fi, Bluetooth, Modos Wi-Fi, Segurança, Tensão de Alimentação por entrada com " / ",
      Tensão de Operação, Nível Lógico "3,3V (não tolera 5V)", Consumo "típico / máximo", Corrente por Pino, Pinos Digitais I/O = os GPIO
      da PLACA com o total de pinos, Saídas PWM, Entradas Analógicas, Interfaces, Conector USB, Chip de Interface USB, Antena, Botões,
      Pinos Soldados, Temperatura, Ambiente de Programação) e 16 condicionais (PSRAM, DAC, Touch, Deep Sleep, Corrente na Saída 3,3V,
      Sensores, Tela e Resolução, os 5 da CAM, Bateria e Corrente de Carga, Cabo USB). **Ajustes do dono no mesmo dia:** "SoC" virou "Chip
      Espressif (SoC)"; a corrente por pino voltou (só 1 loja num produto a publica: vem do datasheet); "Pinos GPIO" virou "Pinos Digitais
      I/O" e o PWM saiu de Interfaces para "Saídas PWM", pelo padrão do Arduino; "Passo entre Pinos" saiu (sempre 2,54mm). Depois:
      "Tensão de Operação" saiu (no ESP32 é o mesmo 3,3V do Nível Lógico, que fica só), "Consumo de Corrente" virou "Consumo de
      Corrente da Placa", "Processador" virou "Processador/CPU" (passou por "Arquitetura" no mesmo dia; valor "Xtensa LX6 dual-core de 32 bits") e "Chip Espressif (SoC)" virou
      "Chip(SoC)" (sem espaço) com o fabricante no valor ("ESP32-D0WD (Espressif)"); Corrente por Pino no formato "20mA (40mA máximo)".
      **Fabricante no lugar de Marca** (25/10/2026, pedido do dono: "mudar de Marca=genérica para Fabricante=OEM, apenas onde realmente
      não tem fabricante"): no Arduino e no ESP32 o primeiro campo é "Fabricante" (o fabricante real; placa compatível ou genérica sem
      fabricante declarado: OEM), e o roteiro da proposta de produto (v13) propõe a marca OEM no lugar de GENÉRICA, só sem fabricante.
      28 obrigatórios. Regras próprias: placa > módulo > SoC são três coisas; não copiar entre variantes (clássico, S2, S3, C3, C6,
      H2); USB-C não prova USB nativo; sufixo U = U.FL sem antena; CAM não tem USB; GPIO 6-11 da placa de 38 pinos não contam. Ficaram
      de fora de propósito: Taxa de Transferência, RTC, Cor, textos de aplicação. **LoRa continua no `03-esp32-lora.txt`, não revisado**
      (ainda com "?"), assim como STM32 e Raspberry. **Gravado na biblioteca da VPS em 25/10/2026 como "Embarcados-ESP32"** (ver
      "Parágrafos no estilo da Smartkits"; a cópia do PC só tem "Padrão do sistema", "Arduino" e "teste"). O 170113 (DevKitC V4 WROOM-32D) é o primeiro
      candidato: ainda sem concorrente vinculado, mas o acervo tem o mesmo produto em Usinainfo, Mamute, Wj, Saravati, Eletrogate,
      Piscaled e na Fortek (R$ 38,90); as lojas divergem no conector (Micro USB × USB-C) e na alimentação pelo VIN (4,5-12V × 5V).
    - **Parágrafos no estilo da Smartkits** (25/10/2026, pedido do dono: "gosto muito como eles fazem a introdução dos produtos;
      analise profundamente e altere o prompt para ficar similar; se a regra de 2 parágrafos e de número de caracteres precisar
      ser quebrada, não tem problema, apenas me avise"). Medido no acervo (3.654 descrições da Smartkits; nas 200 mais recentes,
      182 têm exatamente 2 parágrafos; 1º: mediana 270, p90 367; 2º: mediana 472, p75 553). **Os 2 parágrafos ficam; o que
      mudou foi o limite:** `LIMITE_PARAGRAFO` passou de 230 para **550** (o teto que o código impõe aos dois) e o prompt pede
      **330 no 1º** (`LIMITE_PRIMEIRO_PARAGRAFO`, só texto). `MAXIMO_PROMPT_DESCRICAO` passou de 12.000 para **14.000**, porque a
      seção nova não cabia no Arduino nem no ESP32. A fórmula, escrita no padrão do sistema e nas seções PARÁGRAFOS do Arduino e do
      ESP32: **1º parágrafo = UMA frase** "A Placa <nome> é uma placa de desenvolvimento <adjetivo> com <o que tem integrado>,
      baseada no <chip/módulo>, indicada para <3 ou 4 aplicações> que exigem <necessidade>, oferecendo <diferencial>"; **2º = o
      porquê de ser boa, 3 ou 4 frases**, começando pelo coração ("Equipada com...") e, a cada recurso, o que ele permite ou
      dispensa, fechando com a programação ou "é a escolha ideal para quem..."; "possui", "você" quando couber, tom que explica e
      ensina sem vender; memória e clock só quando são o diferencial (a proibição antiga saiu). Roteiro da proposta v12. A regra
      "4 linhas por parágrafo" de 16/09/2026 ficou para trás. **No ar na VPS desde o deploy 25.10.2026.32, e os dois prompts estão
      gravados na biblioteca da VPS** (25/10/2026, pela lib do Rise dentro do contêiner): o texto novo do Arduino foi para o
      "Embarcados-Arduino" que o dono já tinha (12.111 caracteres) e o ESP32 entrou como "Embarcados-ESP32" (12.210), no mesmo
      padrão de nome. Nenhum dos dois é o padrão da janela; a proposta escolhe pelo nome exato.
    - **Prompt de bornes de placa** (`docs/prompts-descricao/componentes/01-bornes.txt`, 27/10/2026, pedido do dono com os exemplos
      900902, 902202 e 900904_z, aprovado no mesmo dia; feito a partir de 284 bornes de 15 concorrentes): parafuso, plugável macho e
      fêmea e pressão de placa (DIN, banana e sindal fora); Cor e materiais entram; parágrafos simples, o 1º UMA frase até 200 e o 2º
      com 1 ou 2 frases até 300. **Roteiro da proposta v14:** o tamanho dos parágrafos é o do prompt, e o 330/550 da Smartkits só vale
      quando o prompt não diz. O código não precisou mudar (o teto de 550 do `LIMITE_PARAGRAFO` fica acima). Nome na biblioteca da
      VPS: "Componentes-Bornes" (o dono cria pela tela; a escrita por SSH foi barrada nesta sessão).
    - **Prompt de mini fontes AC-DC** (`docs/prompts-descricao/fontes/01-mini-fontes-ac-dc.txt`, 27/10/2026, pedido do dono com o
      220505, Hi-Link HLK-PM01; feito a partir de 110 mini fontes de 17 lojas e do datasheet da Hi-Link): encapsuladas para placa
      (HLK-PM, 5M, 10M, 20M, IRM) e abertas; fora as de tomada, colmeia/DIN, DC-DC e carregadores. Mesmo molde dos de Componentes
      (parágrafos até 200 e 300, peso e dimensões obrigatórios). Corrente contínua e de pico separadas, tensão nominal e faixa
      separadas, a versão "L" é outro modelo. **Aprovado pelo dono em 27/10/2026**, depois de ver a descrição do 220505 e mandar
      tirar corrente de entrada e de partida, ripple, regulação de linha e de carga, pinagem, armazenamento, umidade e MTBF (o prompt
      manda não escrevê-los). **Gravado na biblioteca da VPS em 27/10/2026** como "Fontes-Mini Fontes AC-DC" (por SSH, com a
      autorização do dono; 10.988 caracteres, conferido igual ao arquivo).
    - **Origem da linha que nenhuma loja confirma** (13/10/2026, pedido do dono: "se veio pela IA, deve mostrar de onde
      veio a fonte"): antes a linha ficava sem nada ao lado. `origemSemLoja` (`divergencias.js`) diz **"Cadastro"** quando o
      valor está no título, na marca, no modelo, na descrição atual ou nas peças do kit (número solto, como "6", nunca conta),
      e **"IA"** (âmbar) quando nada traz o valor. A dica do "IA" diz isso e lista, uma por linha, as referências que a IA
      apontou sem o texto delas confirmar (`dicaDaOrigem`). **Antes de dizer "IA", o sistema procura o valor no texto de
      TODAS as referências** (`lojasQueTrazem`, valor com 4+ caracteres): a IA às vezes aponta a loja errada ou nenhuma, e o
      ADC do 100101 estava na ficha da Curto Circuito ("10-Bits"). A conferência por texto agora tolera hífen e plural
      ("10 bits" = "10-Bits" = "10 bit") e **não deixa um número casar com o fim de outro** ("2KB" não está em "32KB",
      "10 bits" não está em "110 bits"; antes confirmava a loja errada). A IA não tem fonte além das referências que recebeu: para
      ter uma fonte de verdade nessas linhas falta a conferência na internet (só pesquisada, não construída). Vai em
      `origensDasLinhas` no resultado de `gerarDescricao` (`{ "- Nome: valor;": { tipo, apontadas } }`). **Dica das lojas:**
      uma por linha ("Loja: produto"), em vez de tudo corrido com " · " (`dicaDasFontes`); vale nas opções dos quadros e no
      rótulo das lojas das linhas comuns (que é cortado em 12rem). Não há outra dica de lojas no Rise.
    - Testes: `teste:extracao` (lojas, `substituirEspecificacao`, `moverQuadroNoEstado`, o pedido com e sem referências).
  - **Quatro ajustes seguintes, também de 10/10/2026** (pedidos do dono):
    - **Referências já na primeira abertura.** A janela abria com "(0)" e o aviso de que não havia concorrente: os
      fornecedores e concorrentes SALVOS são lidos em segundo plano pelo formulário (`vinculosItens`, uns 17 s no
      servidor de desenvolvimento) e só a segunda abertura os trazia. Agora `FormularioProduto` calcula `lendoVinculos`
      (a assinatura lida difere da de agora) e passa `lendoReferencias` à janela, que mostra "Lendo fornecedores e
      concorrentes...", **desabilita o "Gerar com IA"** (com a dica) e **relê as referências sozinha** quando a lista de ids
      muda com a janela aberta (`idsLidos`, `releituraAtual`). O aviso "Nenhum concorrente ou fornecedor" só sai depois de
      a leitura terminar. A "Descrição atual" aparece logo, sem esperar as lojas.
    - **"Descrição atual" é a primeira aba e abre selecionada**; a seleção é por id (`idAtivo`), então a lista das lojas
      chegando depois não a tira dela. **Ela é a descrição do FORMULÁRIO no momento de abrir** (`descricaoDaAba`, lida do
      campo por `lerProduto().descricao`), e não a gravada do produto: o "Salvar e sair" só põe o texto no formulário, e
      reabrir a janela sem salvar o produto trazia o texto antigo (achado do dono em 10/10/2026).
    - **Lápis e lixeira em todos os campos da revisão** (pedido do dono em 10/10/2026). Além das especificações e das opções
      dos parâmetros, que já tinham: **toda linha de conteúdo** (título, parágrafo sem opções, itens inclusos, garantia) ganha
      lápis (editar, num campo de texto; Enter salva, Esc cancela) e lixeira (`substituirLinha`, `removerLinha`, em
      `revisaoDescricao.js`; excluir junta as linhas em branco que ficarem seguidas). **Os títulos das seções**
      ("Especificações técnicas:", "Itens inclusos:", "Garantia:"; `ehCabecalhoDeSecao`) e as linhas em branco **não** têm: dão a
      estrutura do texto (o "Itens inclusos" tem só o lápis do código). **Cada opção dos quadros de parágrafo** também tem
      lápis e lixeira (`editarOpcaoDeParagrafo`, `excluirOpcaoDeParagrafo`): editar a **escolhida** troca a linha do texto junto;
      excluir a escolhida passa para a primeira que sobrar; **sobrando uma opção o quadro some** e o parágrafo vira linha comum
      com lápis e lixeira; se o dono editou a linha do parágrafo à mão, não trocamos "no escuro" (a mesma regra de
      `escolherParagrafo`). Qualquer uma dessas mudanças desfaz o "finalizado" (ver abaixo). Conferido em 10/10/2026 no 100101
      (título, item incluso) e numa página de teste temporária (apagada) com as opções de parágrafo.
    - **Trava do "Salvar e sair" até finalizar** (pedido do dono em 10/10/2026): qualquer alteração (digitar, editar, mover,
      excluir, escolher uma opção, gerar, levar um texto) mostra **"Finalizar descrição"** e deixa o **"Salvar e sair"
      desabilitado**; ele só libera depois do "Finalizar". `finalizado = textoFinalizado !== null && texto ===
      textoFinalizado && pendentes === 0`: o texto na caixa é igual ao que o "Finalizar" montou e nenhum parâmetro ficou sem
      escolha. O "Salvar e sair" **deixou de finalizar sozinho**; o "Salvar" da pergunta ao fechar vale a mesma regra (e a
      pergunta diz para finalizar antes). Sem alteração depois de finalizar, o botão ao lado mostra "Editar descrição".
    - **Ao clicar numa loja, a sub-aba "Especificações" abre primeiro** (pedido do dono em 10/10/2026), e as duas sub-abas
      continuam na tela. Só para fornecedor e concorrente com ao menos uma especificação; a "Descrição atual", as peças
      do kit e a loja sem especificação abrem em "Descrição". Cada clique reinicia a escolha (o `key` da aba remonta).
    - **Dois botões, iguais para texto da IA ou não: "Editar descrição" e "Finalizar descrição".** O "Reajustar" deixou
      de existir. Texto simples (digitado, levado da esquerda ou já finalizado) mostra **"Editar descrição"**, que abre a
      revisão linha por linha (lápis, excluir, mover, arrastar); na revisão o botão é **"Finalizar descrição"**, que
      volta ao texto. Descrição da IA já finalizada **e com opções** volta aos quadros com as escolhas (e pergunta
      "Voltar às opções?" se o texto foi editado); sem opções, abre direto, sem pergunta e sem perder nada
      (`editarDescricao`).
    - **Código dos "Itens inclusos"**: a linha ganhou o lápis do código (`codigoDosItensInclusos`,
      `substituirCodigoDosItens`). O código **do produto vem sugerido** ("sugerido: 100101") quando a linha não traz
      código; editável, Enter salva. Aceita "Cod:" (geração) e "Cód:" (descrições antigas do cadastro, que também
      terminam em CRLF) e mantém a grafia da linha. Texto sem "Itens inclusos" não ganha a seção sozinho.
    - Conferido na tela em 10/10/2026 no 100101, sem gerar: a espera (mudando a lista de concorrentes e abrindo a
      janela na hora), a aba atual selecionada, digitar → Editar → editar código, linha, mover, excluir → Finalizar,
      e "Levar para edição" → Editar. O caminho da IA com opções (Finalizar → Editar volta aos quadros) é o de antes e
      segue coberto só pelo teste de renderização.

**Fotos do produto: só as validadas são salvas, o botão Baixar e a ampliada com setas** (`PainelDeImagens.jsx`,
pedidos do dono em 04/10/2026):
- **SÓ AS FOTOS VALIDADAS FICAM.** Ao salvar o produto, apenas as fotos com o **check verde** (`finalizada`,
  que o dono marca com "Escolher essa" em Melhorar) são salvas; **as demais são excluídas** (a linha, o
  arquivo no disco e, no produto novo, nunca chegam a ser gravadas). Vale para o produto novo
  (`gravarImagensDoLote`, que desde 05/10/2026 delega ao mesmo `reconciliarImagensDoProduto`) e para o existente
  (que devolve `naoValidadas`). **Exceção:** a foto que tem versão PAGA (Photoroom ou Nano Banana) e não foi
  validada não é excluída, vai para a **reserva** (ver a seção abaixo).
  - **O que decide é o `false` EXPLÍCITO; campo ausente MANTÉM a foto.** Um formulário aberto antes da regra
    salva sem o campo, e tratar a falta como "não validada" apagaria as fotos de um produto inteiro.
    Por isso `imagemParaTela` faz toda foto nova nascer com `finalizada: false`, e o formulário manda o valor
    como está (`imagem.finalizada`, sem `Boolean(...)`).
  - **SALVA = VALIDADA.** Como só a validada é salva, toda foto que já estava no produto volta **com o check**
    ao reabrir (`prepararFotosDoProduto` devolve `finalizada: true`). Sem isso, as fotos antigas (de antes da
    regra) e as importadas do Bling voltariam sem check e **seriam apagadas no próximo Salvar**; nenhum
    produto existente teve foto apagada por isto. Foto que não abriu no painel (arquivo ilegível) segue
    preservada, nunca apagada por não estar validada.
  - O painel diz o que vai acontecer: "N fotos · M validadas · K sem validar serão excluídas ao salvar", e o
    limite de 100 conta só as validadas (`FormularioProduto` confere o que está sendo enviado). O texto da tela
    é "validada"; o nome no código segue `finalizada`.
  - **A coluna `ProdutoArquivo.finalizada` (migration `20261004_arquivo_finalizada`) ficou SEM USO.** Nasceu
    na primeira versão, que gravava o check; na mesma sessão a regra virou "só validada é salva", e gravar o
    check deixou de ter função. Nada a lê nem a escreve. **A migration da reserva (`20261005_nano_banana_reserva`)
    também NÃO a removeu:** o servidor da outra frente roda com o client antigo, que a lista em toda consulta, e
    um `DROP COLUMN` o derrubaria. Fica para a próxima migration, quando as duas frentes tiverem o client novo.
  - Trocar o conteúdo da foto (Melhorar, voltar ao original) zera a validação na tela (`trocar`): a decisão do
    dono recomeça. Testado em `teste:imagens` (os três destinos, campo ausente, todas sem check).
- **As validadas formam fila à esquerda, na ordem da escolha** (pedido do dono em 13/10/2026): ao validar uma foto
  ("Escolher essa"), ela vai para logo depois da última validada; ao tirar a validação, vai para o começo das não
  validadas (`finalizar`, em `PainelDeImagens.jsx`). Como a primeira da tira é a principal, a primeira que ele escolhe
  vira a principal. Foto que já estava validada e só trocou de versão (melhorada, comprada) **não sai do lugar**
  (`manterLugar`); a que já estava no estado pedido também não. As marcadas para excluir ficam no fim e não entram.
  Arrastar continua valendo. Conferido na tela com o 100101 (desvalidar e validar em ordem inversa; Cancelar desfez).
- **O consumo do Photoroom e do Nano Banana mora na aba de cada um** (`JanelaDeFotos.jsx`, `usoDaAba`): uma linha
  discreta logo abaixo do nome da aba aberta ("Prévias hoje: 0/100 · Compras no mês: R$ 0,00" e "Gerações hoje: 0/50 ·
  Gasto no mês: R$ 0,00"). O rodapé da janela ficou só com a tira de fotos, a bolha "i" e Cancelar/Salvar.
- **Ao validar, o cursor pula para a foto à direita** (pedido do dono em 14/10/2026): depois de "Escolher essa" a foto
  vai para a fila da esquerda e o cursor passa para a que estava **logo ao lado dela, à direita, na ordem de antes**
  (mesmo que essa já esteja validada: segue a ordem original do carrossel). Na última foto não há vizinha e o cursor
  fica. Vale para os três "Escolher essa" (original, Photoroom, Nano Banana, e a compra da prévia); "Validada ✕" não
  move o cursor (`finalizar`, em `PainelDeImagens.jsx`). Conferido na tela com o 100101.
- **Anterior / próxima foto ficam logo abaixo do "Escolher essa / Excluir"** (pedido do dono em 13/10/2026, `‹ 1 / 7 ›`,
  prop `abaixo` do `Quadro` e `navegacao` da `FotoEmRevisao`): saíram das laterais da janela. As setas do teclado
  continuam valendo (o `keydown` é no `document`).
- **A foto ampliada ganhou setas** (`AmpliacaoDeFoto`, em `ImagemComZoom.jsx`): clicar na foto principal abre
  a ampliada com seta anterior/próxima, as setas do teclado e o contador "2 / 5". As setas **não dão a volta**
  (na primeira o "anterior" apaga, na última o "próxima"), e a foto do painel de trás acompanha (usa o mesmo `ir`
  das setas do painel). É opcional (`aoNavegar`): a janela de revisão, que compara original com melhorada, não
  passa nada e fica como era, com as setas do teclado engolidas.
- **Botão Baixar** entre Melhorar e Excluir (o destrutivo continua por último): baixa a foto que está na
  tela (a padronizada 1024x1024, ou a melhorada, se foi a escolhida). É um `<a download>` para o endereço do
  próprio sistema (`/api/temporarios/...`), sem rota nova. O nome do arquivo é o SKU digitado no formulário
  e a posição (`100103-2.jpg`), ou `foto-N.jpg` sem SKU: sem isso, toda foto de todo produto se chamaria
  `foto-1.jpg` e uma sobrescreveria a outra na pasta de downloads. O SKU é lido do campo na hora do clique e
  limpo (só letras, números, ponto, hífen e sublinhado). Apagado enquanto a foto está sendo ajustada.

## Produtos: Nano Banana e a reserva de imagens (05/10/2026)

Pedido do dono: gerar a foto do produto como **foto de estúdio limpa** com o Nano Banana (modelos de imagem do
Google), **dentro do Rise**, e **não perder mais** o original e as versões geradas no Salvar. Spec:
`docs/superpowers/specs/2026-10-05-nano-banana-design.md`; plano:
`docs/superpowers/plans/2026-10-05-nano-banana.md`. Foi executado inline, sem subagentes.

### Versão nomeada da foto (substituiu o booleano `melhorada`)

- `imagem.versao` é `"original" | "photoroom" | "nanobanana"` (a que está em `imagens/<base>.jpg` agora);
  `imagem.versoes` diz quais versões **geradas** existem guardadas (`{ photoroom, nanobanana }`) e `imagem.urls`
  traz os endereços. `imagemParaTela` e `versoesParaTela` moram em `src/lib/imagens/paraTela.js` (módulo comum:
  um arquivo `"use server"` só exporta função assíncrona).
- **Lote temporário** (`dados/temporarios/<lote>/`): `versoes/<base>.<versao>.jpg` (as três), `extras/<base>.<n>.<ext>`
  (até 5 imagens extras ENVIADAS para a geração) e `geracoes/<base>.json` (o último pedido: modelo, prompt e
  extras). O nome antigo `.melhorada.jpg` (lotes de antes de 05/10/2026, que vivem até 24 h) é lido como
  `photoroom`. `apagarImagem` leva as quatro grafias de versão, as extras e a geração, e nunca as de outra foto.
- "Escolher essa" copia a versão guardada para `imagens/<base>.jpg`, sem custo, para qualquer versão. O Cancelar da
  janela restaura a versão pelo **nome**. A janela confirma duas vezes a exclusão de qualquer foto com versão paga.

### A reserva (`ProdutoArquivo.papel`)

- **`papel`**: `FOTO` (carrossel e anúncios) ou `RESERVA` (guardada, escondida atrás do botão "Reserva (N)").
  `versao` e `grupo` ligam a original e as versões da mesma foto (`grupo` nulo vale "o próprio id"; as linhas
  antigas ganharam `grupo = id` na migration). Arquivos em `dados/produtos/<SKU>/reserva/<32 hex>.jpg`, servidos
  por `/api/arquivos/<sku>/reserva/<nome>` (`caminhoDaReserva`, `urlDaReserva`, `reserva.js`).
- **TODA leitura de foto do produto filtra `papel: "FOTO"`.** As 100 fotos, a foto principal, "Clonar", os
  anúncios do ML, a lista de Produtos e a abertura do painel nunca veem a reserva. Há um teste de guarda
  (`nenhuma leitura de foto sem filtrar papel`) que lê todo o `src/` e falha se uma linha nova com
  `where: { ... tipo: "IMAGEM" ... }` esquecer o `papel`. **Ao escrever uma leitura nova de foto, filtre.**
- **Regras do Salvar** (`reconciliarImagensDoProduto`, único lugar onde a reserva é decidida):
  - a foto validada fica como FOTO; o original e as outras versões do lote **descem para a reserva** no mesmo
    grupo (sha1 diferente da foto final);
  - o arquivo velho de uma foto trocada desce para a reserva quando a troca envolve uma versão gerada; a foto
    antiga só padronizada continua sendo apagada, como antes;
  - foto **paga sem validar**: nada entra no carrossel e todas as versões dela (inclusive a original) vão para a
    reserva. A geração paga nunca some em silêncio;
  - a FOTO que sai da lista mas divide o grupo com uma validada que ficou (o dono trouxe outra versão da
    reserva) vira RESERVA, na mesma linha;
  - **nunca duas imagens iguais no mesmo grupo**: a RESERVA igual à foto final é apagada, e nada novo é criado se
    o grupo já tem aqueles bytes. Candidata nunca tocada continua descartada;
  - `reservaExcluida` (ids que o dono excluiu na tela) apaga linha e arquivo, só de RESERVA deste produto, e o
    que foi excluído não é recriado pelo lote. **A exclusão só vale no Salvar do produto**: o Cancelar não grava.
  - Ordem das operações: arquivos novos entram (nome novo, nunca renomeia o do produto antes da transação),
    depois a transação, e só no fim os velhos saem.
- **Reabrir** (`prepararFotosDoProduto`): cada foto volta com `versao` e `grupo`; a RESERVA do mesmo grupo entra no
  lote como `versoes/`; **a RESERVA `original` vira o original do lote** (`definirOriginal`), então o Nano
  Banana parte da original verdadeira e não da foto atual. Reabrir e salvar sem mexer não duplica nada.
- **Tela:** botão "Reserva (N)" ao lado de "Melhorar" (só em produto que já existe; some quando N é 0). "Escolher
  essa" troca a foto do mesmo grupo na mesma posição; "Gerar com Nano Banana" (só nas `original`) traz a original
  como candidata **no fim** e abre a janela na aba Nano Banana; "Excluir" pede um segundo clique.

### Integração com o Google (`src/lib/integracoes/nanobanana.js` e `nanobananaLog.js`)

- **Modelos** (`MODELOS`, preço por imagem 1K, **conferidos em 05/10/2026** em ai.google.dev): `nano-banana-2` →
  `gemini-3.1-flash-image`, US$ 0,067 (padrão, aceita extras); `nano-banana-pro` → `gemini-3-pro-image`, US$ 0,134
  (aceita extras); `nano-banana-2-lite` → `gemini-3.1-flash-lite-image`, US$ 0,034 (**ignora as extras**). O Nano
  Banana 1 ficou fora (legado). Se o Google mudar o preço, é uma linha.
- **Sem camada gratuita nem sandbox para imagem: gerar já é pagar.** Chamada `POST .../models/<id>:generateContent`,
  chave no cabeçalho `x-goog-api-key`, só imagem, 1:1, 1K, tempo limite de 120 s, até 5 extras, prompt até 2.000
  caracteres. **O formato do corpo (clássico `contents/parts/inline_data`) foi CONFIRMADO com a chave
  real em 06/10/2026**: os dois modelos responderam HTTP 200 em 9 a 16 s, a imagem vem em `candidates[0].content.parts[0].inlineData`
  (JPEG 1024x1024, ~400 KB) e a parte traz também um `thoughtSignature` enorme (~1,4 MB de texto) que é ignorado.
  Só `montarPedido` e `lerResposta` conhecem o formato; o roteiro `scripts/teste-nano-banana.js` repete a conferência.
  Teste com a foto do produto 100104 (placa Arduino Mega 2560 com cabo): forma, cores, conectores e cabo saíram iguais;
  o texto impresso miúdo (marcação do chip, rótulos dos pinos) é **redesenhado e não copiado**, com pequenas diferenças.
- **`.env`:** `GEMINI_API_KEY=`, `NANO_BANANA_GERACAO=false` (trava, no molde de `PHOTOROOM_COMPRA`: mesmo com a chave
  colada nada é gerado) e `NANO_BANANA_TETO_DIA=50` (gerações por dia que deram certo). Mudou o `.env`, reiniciar o
  servidor (o `.env` só é relido na partida).
- **Travas, todas no servidor (`gerarComNanoBanana`, `acoes-nanobanana.js`) e antes de chamar o Google:** lote e foto
  válidos, modelo conhecido, prompt não vazio e até 2.000, configuração (chave + trava), teto do dia (sem
  conseguir ler o uso, **recusa**: o gasto é real), **uma geração por vez por foto** (clique duplo ou duas abas) e
  extras disponíveis (uma faltando recusa o pedido inteiro **antes** de cobrar).
- **Custo e auditoria:** em reais pela cotação de `cotacaoDolar.js` (fixa em R$ 6,00 por ora), com o dólar entre
  parênteses e sem IOF. `LogIntegracao` com **`servico = GEMINI`** (migration `20261005_nano_banana_reserva`): o
  modelo no `endpoint`, status e duração, e no resumo só pixels da original, quantas extras, tamanho do prompt e
  se era "gerar de novo". **Nunca a chave, a imagem nem o prompt.** Só a resposta **200** conta como gasto e no teto;
  falha de rede ou 429 entra no log mas não conta; chamada recusada antes de sair nem entra.
- **Só a ÚLTIMA geração do Nano Banana fica guardada por foto** ("gerar de novo" troca a versão `nanobanana`; nunca
  toca na original nem na do Photoroom). Para ficar com as duas, "Escolher essa" na primeira antes de gerar a
  segunda, e a segunda vai para a reserva no Salvar.
- **Erros traduzidos** (`mensagemDeErro`/`lerResposta`): chave recusada, faturamento ausente (também em HTTP 400
  `FAILED_PRECONDITION`), cota, recusa por conteúdo (`SAFETY`, `IMAGE_SAFETY`...), resposta sem imagem (mostra o
  texto que o Google devolveu) e imagem que não abre (a geração foi cobrada, e a mensagem diz isso).
- **O modelo é generativo e pode redesenhar o produto**, como o `beautify` do Photoroom fez com um Arduino. A defesa é
  o prompt (`PROMPT_PADRAO`: mesma forma, proporções e cores, sem inventar texto), as imagens extras de referência e a revisão
  lado a lado com zoom antes de escolher. **O prompt enviado à IA tem acento** (é o texto da spec, literal); o
  resto do código segue sem acento.
- **Prompt salvo por modelo** (`PromptImagem`, chave do `MODELOS`, **não** o id do Google). Salvar o texto igual ao
  padrão do código **apaga a linha** (padrão = sem linha, e uma melhoria futura do padrão chega a quem nunca mexeu).

### Tela (janela "Fotos do produto", layout B)

Quadro da esquerda com a original; o da direita tem as abas **Photoroom | Nano Banana** (lembrada por foto). A aba
Nano Banana (`PainelNanoBanana.jsx`): resultado, modelo com o preço em reais, prompt (`n/2000`, "Salvar prompt" só
acende quando difere do salvo, "Voltar ao salvo"), tira de imagens extras (outras fotos do carrossel + "Enviar"),
**confirmação amarela de preço antes de cobrar** e "Escolher essa". O estado de cada foto (modelo, prompt editado,
extras marcadas) mora em `porFoto[base].nb`, no painel: fechar a janela não perde o que o dono estava refinando.
Sem chave ou com a trava desligada, uma faixa diz o motivo e "Gerar" fica cinza; o resto funciona. O rodapé mostra
o uso do Nano Banana ao lado do Photoroom.

### Pendências

- **Chave e faturamento do Google** (aistudio.google.com) **estão feitos** (06/10/2026), e o crédito de boas-vindas de
  US$ 300 do Google Cloud **não cobre a API Gemini** (diz a própria tela): as gerações cobram no cartão. O roteiro
  `scripts/teste-nano-banana.js` já rodou (US$ 0,20) e confirmou o formato. Orçamento mensal com alerta no Google
  Cloud é opcional.
- **`NANO_BANANA_GERACAO=true` no `.env` desde 06/10/2026** (o dono mandou ligar; teto de 50 por dia). **A geração
  real de ponta a ponta na tela (produto novo e existente) NUNCA foi vista**: o dono dispensou mais testes com
  imagens, então o primeiro uso de verdade é o dele. O que foi visto na tela, sem gerar: a aba, o prompt salvo, as
  extras, a reserva. O roteiro de bancada gerou só a placa Arduino Mega, 3 vezes (US$ 0,47 no total).
- **O prompt padrão mudou três vezes em 06/10/2026**, e a versão atual (a que está em `PROMPT_PADRAO`) foi escolhida
  pelo dono: **melhorar a nitidez da foto real**, sem aspecto de desenho, reescrevendo o texto meio apagado só se
  der para ler com certeza e sem inventar nada. As anteriores ("recriar como foto de estúdio" e "digitalizar") foram
  descartadas: nos testes o texto impresso miúdo (marcação do chip, rótulos de pinos) saiu **redesenhado, não
  copiado**, e a versão "digitalizada" ficou com cara de desenho. **Um prompt não impede o modelo de errar texto
  miúdo**: a conferência lado a lado na janela, antes de "Escolher essa", é a defesa de verdade, e o texto da
  marcação do chip merece olho.
- **Pontos menores deixados de lado na revisão final** (nenhum perde dado): o teto do dia não é atômico (duas fotos
  gerando no mesmo instante passam uma acima); "Gerar com Nano Banana" na reserva traz a original no fim, e validá-la
  sem tirar a foto do mesmo grupo deixa duas FOTO do mesmo grupo; `/api/arquivos` devolve 500 para endereço malformado
  (`decodeURIComponent`, como já fazia nas outras pastas); o Salvar lê todos os arquivos da reserva para comparar os
  bytes (sem teto de reserva isso cresce). O reparo "gerar sem escolher e fechar a janela" (as versões geradas entram
  na assinatura da janela) **não tem teste automático** (é código de tela) e a geração de verdade não foi vista.
- Fora desta rodada: várias gerações por foto, prompt por produto, teto de tamanho da reserva, Nano Banana a partir
  da foto do Photoroom, 2K/4K e o Nano Banana 1.

## Produtos: edição rápida na lista (30/09/2026)

Pedido do dono, a partir de um print da lista com três células marcadas: **localização, preço e estoque
editáveis por popup**, sem abrir o cadastro. Clicar na célula abre o popup (o lápis aparece com o mouse em
cima). O esboço foi mostrado e aprovado antes de implementar.

- **Só neste sistema (a Opção 1 escolhida pelo dono):** nada é enviado ao Bling nem aos canais. A escrita
  neles está desligada, e o Mercado Livre e a Loja Integrada leem estoque e preço **pelo Bling**, então o
  número daqui pode divergir do dele. **Os popups de preço e estoque trazem esse aviso na tela.** Quando a
  escrita no Bling for ligada, o histórico de movimentos é o que há para enviar (ainda sem coluna de "enviado").
- **Estoque, três operações**, escolhidas em cartões: **Entrada** (soma), **Saída** (tira, nunca deixa
  negativo) e **Balanço** (o operador conta e informa o total; o sistema calcula a diferença). Abaixo, a
  quantidade (só inteiros, o campo recusa `e + - . ,`), a **prévia do saldo** ("5 → 8 (+3)"), o motivo e uma
  observação. Motivos por operação em `src/lib/estoque.js`.
- **Histórico:** tabela `MovimentoEstoque` (migration `20260930_movimento_estoque`), com tipo, quantidade,
  **saldo antes e depois**, motivo e observação. O balanço guarda o total contado, e a diferença sai dos dois
  saldos. Um balanço que confirma o mesmo número **também é gravado** (a contagem aconteceu). Apagar o produto
  apaga o histórico dele (`Cascade`). **Ainda não há tela para ver o histórico**: só se grava.
- **Sem corrida:** a linha do produto é travada (`FOR UPDATE`) antes de ler o saldo, dentro de uma transação
  que grava o saldo novo e o movimento juntos. Testado com 20 saídas simultâneas de 1 sobre saldo 10: passam
  exatamente 10, o estoque termina em 0 e cada saída guarda um saldo diferente.
- **Preço:** um só por produto (`Produto.precoVenda`); **não existe preço por canal** no banco. O popup mostra
  a margem líquida com o mesmo cálculo e as mesmas cores do cadastro (6% de imposto fixo; vermelho abaixo do
  custo, amarelo abaixo de 60%, verde a partir daí), via `src/lib/margem.js`. **`FormularioProduto.jsx` ainda
  tem a cópia própria** desse cálculo (arquivo da outra frente): mudar o imposto pede mudar nos dois. O
  **custo** é o do cadastro e, na falta dele, o do rascunho do Bling (`page.jsx`), porque é lá que está o custo
  de quase todos os produtos importados. Vazio não limpa o preço aqui (o cadastro completo faz isso).
- **Localização:** texto de até 40 caracteres; vazio limpa. Não vai para canal nenhum.
- **Onde mora:** a lógica de banco em `src/lib/ajusteRapido.js` e as Server Actions, finas, em
  `src/app/produtos/acoes-edicao-rapida.js` — **fora de `acoes.js`**, o arquivo de maior conflito entre as
  frentes. Separadas porque `revalidatePath` só existe dentro do Next e o teste chama a lógica direto.
  Componentes em `src/components/produtos/EdicaoRapida.jsx`.
- **O estoque da foto mensal** (`FotoMensalProduto`) passa a refletir esses ajustes, já que lê `Produto.estoque`.
- **Ficou de fora, por decisão do dono** ("as ideias não vamos implementar neste momento"): ver o histórico de
  movimentos, motivo obrigatório, alerta de estoque baixo e edição em lote.
- **A migration está aplicada no banco compartilhado, mas o código só existe na `main`:** quem for gerar
  migration nas outras worktrees precisa fazer `git merge main` antes, senão o `migrate diff` propõe apagar
  `FotoMensalColeta`, `FotoMensalProduto` e `MovimentoEstoque` (regra do schema).

## Canais de Venda: Mercado Livre (fase 1)

Pedido do dono em 30/09/2026; construído de 01 a 03/10/2026 na branch `canais-de-venda`. Spec:
`docs/superpowers/specs/2026-09-30-canais-de-venda-mercado-livre-design.md`; plano:
`docs/superpowers/plans/2026-10-01-canais-de-venda-ml-fase-1.md`. **A fase 1 só monta e salva o rascunho**:
nada escreve no Mercado Livre nem no Bling, o botão Publicar fica desabilitado com o motivo, e
`ML_PUBLICACAO`/`BLING_ESCRITA` seguem `false`. A fase 2 (inteligência do ML, só leitura) e a fase 3 (publicar) estão
nas seções seguintes.

**Onde mora cada parte**
- **Rotas** (`src/app/canais-de-venda/`): `page.jsx` (cartões de `src/lib/canaisDeVenda/catalogo.js`; Loja Integrada
  e Shopee com `emBreve`, prop nova do `CartaoDeAtalho`), `mercado-livre/` com a lista (busca, 100 por página),
  `novo/` (`?produto=<sku>`), `[id]/`, `configuracoes/` e `acoes.js` (Server Actions finas: conferem o que vem do
  navegador, chamam a lib e revalidam). No menu, só ícone e texto (`blocos.js`), como Ferramentas.
- **Componentes** (`src/components/anuncios/ml/`): `EditorAnuncioML` (estado controlado, sem `<form>`, as 7 abas
  montadas e só escondidas, uma aba por arquivo), `BlocoComposicao`, `JanelaAnuncioML` (pop-up do ícone),
  `EditorNaPagina`, `TabelaAnunciosML`, `FrasesFixas`.
- **Lib** (`src/lib/canaisDeVenda/`, funções puras sem rede, lidas pela tela, pelas ações e pelo teste):
  `composicao.js`, `custo.js` (fornecedor padrão), `frases.js`, `configuracao.js`; em `ml/`: `rascunho.js`,
  `esquema.js` (zod), `validacao.js` (`ABAS_ML`, `validarRascunhoML`), `payload.js`, `descricao.js`, `icone.js`,
  `rotulos.js` e `banco.js` (leitura e gravação no Postgres).
- **Rascunho:** `{ produtoId, titulo, familyName, tipoAnuncio, condicao, categoriaId, preco, estoque, imagens,
  descricao, atributos, envio, composicao }`. `tipoAnuncio` é `gold_special` (Clássico) ou `gold_pro` (Premium);
  `imagens` guarda só o id da foto; `atributos` tem `BRAND`, `MODEL`, `GTIN` (o SKU vai em `SELLER_SKU` no payload).
  Gravado em colunas de `Anuncio` (`produtoId`, `titulo`, `descricao`, `categoriaExternaId`, `atributos`) e no JSON
  `Anuncio.dados` (o resto). Atualizar **mescla** sobre o `dados` existente, para a fase 3 guardar a etapa ali. As
  frases fixas **não** vão no rascunho: ficam em `ConfigCanal.frasesFixas` e entram na prévia e no payload.
- **Salvar não é barrado por problema de validação** (rascunho incompleto vale; a validação só impede publicar). O
  servidor recusa o que a tela não garante: formato quebrado, produto excluído ou não Conferido, composição ruim,
  código de kit de outro anúncio e anúncio já `PUBLICADO` (só a fase 3 o altera).

**Vários anúncios por produto e o índice que só existe no SQL**
- `@@unique([produtoId, canal])` saiu de `Anuncio`: o ML aceita vários (Clássico e Premium). Bling e Loja Integrada
  seguem com um só, pelo índice único parcial **`Anuncio_um_por_produto`**, que o Prisma não descreve e **mora só
  na migration `20261001_canais_de_venda_ml`**. O próximo `migrate diff` vai propor apagá-lo, junto com
  `Job_fonte_aberta`, o índice de trigramas e `ProdutoColetado_coletadoEm_idx`: **tirar essas linhas de toda
  migration gerada** (as duas desta feature já foram editadas assim).
- **`separarCanais`** (`src/lib/canais.js`) deixava o último anúncio do canal vencer, e um rascunho listado depois
  escondia o publicado. Agora o anúncio com `idExterno` (que existe no canal) tem prioridade.
- **Ícone do ML** (`estadoDoIconeML`): **verde só com `status` PUBLICADO e `situacaoCanal` ATIVA** (o ML pausa
  sozinho, e publicado pausado não é "tudo certo"); **ponto âmbar** para qualquer outro anúncio ML do produto
  (rascunho, validado, publicando, erro, publicado pausado). Valem juntos. O texto acessível e o `title` vêm de
  `rotuloDoIconeML`: cor sozinha não chega a leitor de tela.
- **Só Produto Conferido vira anúncio, conferido no servidor** (ao abrir, ao incluir item de kit e em todo Salvar,
  no principal e em cada item). Produto que deixou de ser Conferido abre normalmente, mas o Salvar recusa com o
  motivo no topo do editor e o digitado fica. **BRAND e MODEL em MAIÚSCULAS** na tela e no payload.

**Composição / kit** (`composicao.js`, `rascunho.js`, `banco.js`)
- Existe só no anúncio: `dados.composicao = { itens: [{ produtoId, quantidade }], codigo, blingProdutoId }`. Mínimo de
  2 unidades, quantidade inteira de 1 a 9999, sem produto repetido; o produto do anúncio é o primeiro item.
- **Código:** um produto só = `{sku}_{N}` com milhar em ponto (`920302_1.000`), **sempre recalculado no servidor**;
  kit misto = **digitado**, com sugestão do próximo livre da faixa 25xxxx. `codigoEmUso` recusa código igual a SKU
  de Produto ou ao de outro anúncio **com composição diferente**; com a mesma é aceito (Clássico e Premium dividem o
  kit do Bling). Conferir o código **no Bling** é fase 3.
- **`blingProdutoId` é do servidor:** o que a tela mandar é ignorado; nasce `null` e, na atualização, só fica se o
  código do kit for o mesmo do gravado.
- **Estoque** = menor ⌊estoque do item ÷ quantidade⌋ (negativo conta 0); **custo** = soma de quantidade × custo, e
  item sem custo deixa o total `null` (um parcial pareceria margem boa).
- **`aplicarComposicao`** refaz a cada mudança nos itens: estoque, peso, fotos, código e o bloco "Itens inclusos" da
  descrição. Não toca em título, preço (o do kit nasce em branco: não é a soma das peças), categoria e medidas (nascem
  as do principal, editáveis na aba Envio). O **GTIN sai** ao virar kit e o `ean` do principal volta ao desligar a
  composição, que devolve também descrição, estoque e fotos dele.

**Editor: pop-up e página**
- **Pop-up:** o editor desenha a própria janela (Esc, "Sair sem salvar?"). Sem anúncio abre direto um novo; com
  anúncios, lista + "Novo anúncio"; não Conferido, só o aviso. Ao salvar volta à lista. O `key` do editor muda a cada
  abertura, senão o anúncio anterior vazaria para o seguinte.
- **Página:** no primeiro Salvar de um anúncio novo a URL vira `/[id]` por `router.replace` dentro de
  `useTransition`, com o editor `inert` até a navegação acabar. Isso **remonta o editor** (a aba volta para Geral).
  `history.replaceState` para mantê-lo montado **foi tentado e não serve no Next 16**: a resposta da Server Action
  (que revalida a lista) remonta o editor no meio do trabalho. **Enquanto o primeiro Salvar roda**, o editor
  (barra e painéis) fica `inert` e o botão diz "Salvando...", então nada é digitado e perdido nesse intervalo
  (`travado` em `EditorAnuncioML`; só anúncio novo na página, o pop-up e o anúncio já salvo não travam).
- **Anúncio `PUBLICADO` abre só para leitura** (barra e painéis `inert`, Salvar desabilitado com o motivo no
  `title` e em texto no rodapé; vale na página e no pop-up). Como a barra de abas também fica `inert`, só a aba Geral
  é visível: se o dono quiser ler as outras abas, deixar a barra livre e travar só os painéis.

**Frases fixas (REMOVIDAS em 22/10/2026, ver "Taxas, frete, Custos totais e Ficha técnica")** (`mercado-livre/configuracoes`): uma por linha, **até 10, de até 200 caracteres**; linha vazia sai
e repetida vira uma. As regras moram em `frases.js` (sem imports), lido pela tela e pelo servidor: copiá-las faria o
aviso e a recusa divergirem. A descrição final é a do rascunho, uma linha em branco e as frases.

**Versículo no anúncio: ideia descartada pelo dono em 03/10/2026; não há lista, tabela nem tela.** A migration
`20261001_canais_de_venda_ml` chegou a criar `Versiculo` e `ConfigCanal.versiculosUsados`; a
`20261003_remover_versiculos` os apagou (tabela em 0 linhas). Não reconstruir.

**Testes:** `npm run teste:anuncios-ml` (`scripts/teste-anuncios-ml.js`), Postgres, SEM rede. Um `try/finally` com
um bloco `{ ... }` por assunto, cada um começando em `await limpar()` (apaga produtos `ZZ-ML-*`); a linha
`ConfigCanal` real é guardada e restaurada. Bloco novo entra antes do comentário-marcador, antes do `finally`.

**Em aberto / fases 2 e 3**
- **Excluir um produto apaga em silêncio os rascunhos de ML dele, os de kit incluídos** (`Anuncio.produto` é
  `onDelete: Cascade`; `excluirProduto` só barra anúncio `PUBLICADO`), e o pop-up de exclusão da lista de Produtos
  não menciona isso. Decidir na fase 3 se o pop-up avisa (e lista os anúncios) antes de apagar.
- Investigação de leitura (03/10/2026, só GETs): `docs/superpowers/investigacoes/2026-10-01-ml-bling-para-fases-2-e-3.md`.
  Ela diz o que muda nos planos seguintes e lista **as decisões que dependem do dono** (validador do ML, criar o kit
  no Bling, logística do cálculo, o sufixo `z`, preço e medidas do kit, primeiro teste de escrita).
- O que a fase 1 deixou para a fase 2 (categoria só digitada, ficha só com `BRAND`/`MODEL`/`GTIN`, margem sem as
  taxas do ML) está feito: ver a seção seguinte.
- **Para carregar adiante:** (1) `gerarSku` (`src/app/produtos/acoes.js`) só lê `Produto.sku` e pode entregar um
  25xxxx já usado como código de kit; resolver antes de criar kit no Bling. (2) Gravar o vínculo com o Bling e a
  `etapa` tem que ser **atômico**: `salvarRascunhoML` lê e grava `dados` sem trava. (3) O vínculo do kit sobrevive a
  edição de itens com o mesmo código: a conferência no Bling deve comparar a composição (id + quantidade), não só o
  código. (4) `listarAnunciosML` carrega todos os anúncios ML em memória; com os 1.007 reais, filtrar e paginar no banco.

## Canais de Venda: Mercado Livre (fase 2, inteligência do ML)

Pedido do dono em 08/10/2026; plano: `docs/superpowers/plans/2026-10-08-canais-de-venda-ml-fase-2.md` (executado
inline na `main`). **Só leitura no Mercado Livre**: nada é publicado nem validado por POST, e as travas seguem `false`.
Conferido no navegador com dados reais (100101, `MLB99779`): o `LogIntegracao` só teve GET para o ML, mais o
`POST /oauth/token` da renovação do token que o conector sempre faz.

**Onde mora cada parte** (`src/lib/canaisDeVenda/ml/`, salvo onde dito)
- `cliente.js`: `clienteML()` = `{ get: mlGet, usuarioId: obterUsuarioId }`. **Toda leitura recebe o cliente por
  parâmetro** (molde do `clienteBling()`), e o teste passa o ML falso **`scripts/lib/mlFalso.js`** (sem rede, não
  importa nada de `src/`, caminho desconhecido LANÇA). `obterUsuarioId` (em `integracoes/mercadolivre.js`) guarda o id
  em memória e **não regrava a conexão**: o refresh token é de uso único e poderia voltar um já queimado.
- `leitura.js` (só GET): `descobrirCategoria` (`domain_discovery`), `lerCategoria` (`null` em 404; `folha`,
  `limiteTitulo`, `maxFotos`), `lerCategoriaCompleta` (com os atributos já normalizados), `lerTaxas` (`listing_prices`
  **sempre** com `logistic_type` e `shipping_mode=me2`), `lerFreteDoVendedor` (`shipping_options/free`, medidas em
  inteiros; `null` sem as quatro medidas, sem chamar o ML), `lerTendencias` (cache de 6 h em memória; 404 = lista
  vazia), `lerCustosDoAnuncio`, `precoPorMargemNoML` (recalcula, relê as taxas no preço novo e repete até 4 voltas,
  porque a tarifa fixa some acima do limite de frete grátis) e `textoDoErroML`.
- `atributos.js` (puro, sem imports): normaliza `/categories/{id}/attributes` (obrigatórios, depois o GTIN condicional,
  depois o resto; `read_only` e ocultos saem, menos `EMPTY_GTIN_REASON`), `motivoSemGtin` (acha "kit ou pack" / "não tem
  código" **pelo nome**, nunca por id fixo), `valorDeLista` (sem caixa e sem acento), `problemasDosAtributos`,
  `limparAtributosDaIA` e `montarPedidoDaFicha`. **GTIN e o motivo ficam fora da IA**: código de barras não se deduz.
- `custos.js` (puro): `custosDoAnuncio`, `precoPorMargem` (arredonda **para cima** ao centavo; `null` sem custo ou
  quando as porcentagens passam de 100%), `custosValem` (preço, categoria, tipo e logística iguais aos lidos) e
  `freteQueConta` (o frete do vendedor **só conta com frete grátis ligado**).
- `inteligencia.js`: `sugerirCategoria`, `sugerirTitulos`, `preencherFicha`, com o ML e a IA por parâmetro.
- IA em `src/lib/ia/`: `categoriaML.js`, `tituloML.js`, `fichaML.js` e `pesquisaML.js` (`chamarComPesquisa`, com a
  ferramenta `web_search_20260209` e **sem** `output_config.format`: as citações da pesquisa não combinam com ele, então
  o JSON vem no fim do texto e `jsonDoTexto` o acha; trata `pause_turn`). Usam o modelo e o registro de
  `src/lib/ia/anuncio.js`, reexportados no fim dele (`chamarIA`, `MODELO_IA`, `registrarIA`...).
- Ações (`src/app/canais-de-venda/mercado-livre/acoes.js`): `lerCategoriaML`, `sugerirCategoriaML`,
  `sugerirTitulosML`, `preencherFichaML`, `lerCustosML`, `precoPorMargemML`. Todas conferem Conferido no servidor e
  não revalidam. Não rodam no teste de Node (`next/cache`): a orquestração delas é testada em `inteligencia.js`.
- Tela: `SugestaoDeCategoria`, `SugestaoDeTitulo` (aba Geral), `CampoDeAtributo` e `SugestaoDeFicha` (Ficha técnica),
  `CustosDoML` e `CalculadoraDeMargem` (Preço e estoque; a calculadora abre num painel, porque a `ListaFlutuante` é
  interna do `FormularioProduto`), select de logística na aba Envio.

**Decisões**
- **A IA nunca inventa código de categoria**: escolhe entre as candidatas do `domain_discovery` ou devolve termos de
  busca que voltam ao ML. Toda sugestão (categoria, título, ficha) só entra com clique do dono.
- **Validador do ML (`POST /items/validate`) e `POST .../attributes/conditional` ficaram fora** (o dono escolheu em
  08/10/2026): a validação é local (categoria final, limite de título da categoria, obrigatórios, lista, GTIN ou
  motivo, fotos até `max_pictures_per_item`, aviso de arredondamento das medidas).
- **A categoria lida (`contexto.categoria`) e os custos (`contexto.custosML`) vivem no estado do editor, não no banco.**
  O editor relê a categoria 400 ms depois da última tecla no código. O rascunho ganhou só `categoriaNome` e
  `envio.logistica` (padrão `xd_drop_off`, com padrão no zod e no `carregarAnuncioML` para rascunhos da fase 1). Sem
  migration.
- **O motivo de "sem GTIN" (`EMPTY_GTIN_REASON`) é do estado**: sai junto com o GTIN ao ligar ou desligar o kit (a
  ficha põe "kit ou pack" de novo no kit), e o payload não o manda quando há GTIN. Limite de atributos no zod: 150.
- **Payload**: `SELLER_PACKAGE_HEIGHT/WIDTH/LENGTH` em cm arredondados **para cima** e `SELLER_PACKAGE_WEIGHT` em
  gramas, só com as quatro medidas, e `shipping.logistic_type`.
- A cor do lucro com as taxas do ML usa a mesma regra do Produto (vermelho com prejuízo, amarelo abaixo de 60%, verde a
  partir de 60%), mas sobre a margem **já com** as taxas; o `corDaMargem` ignoraria as taxas.

**Armadilha vista aqui:** o ESLint do projeto **não tem `no-undef`**: um import que faltou passou no lint e só quebrou
no navegador. Conferir a tela depois de mexer em componente. Aconteceu de novo e chegou à VPS (deploy 25.10.2026.32): a
`Tabela` do `RankingDosCatalogos` usava `catalogoNoML` sem recebê-la e a aba Preço e custos do editor do ML caía
(corrigido em `47b83d9`). Para achar isso antes: `npx eslint --rule '{"no-undef":"error"}' src/` (limpo em 25/10/2026).

## Canais de Venda: Mercado Livre (fase 3, publicar)

Pedido do dono em 08/10/2026; plano: `docs/superpowers/plans/2026-10-08-canais-de-venda-ml-fase-3.md` (executado inline
na `main`). **O Publicar está pronto e NUNCA foi usado de verdade**: `ML_PUBLICACAO` e `BLING_ESCRITA` seguem `false`, e
tudo foi testado contra o ML falso e o Bling falso. Conferido no navegador (100101, rascunho de teste apagado depois): a
janela mostra o resumo com leituras reais e o "Publicar no Mercado Livre" volta "Escrita bloqueada: ML_PUBLICACAO está
false", sem nenhuma escrita no `LogIntegracao`.

**Decisões do dono (08/10/2026):** o "Título" do editor vai como `family_name` (o ML não aceita `title` no modelo User
Products; o campo family_name separado saiu da tela); o validador do ML entra (etapa do Publicar e botão "Validar no ML"
na Prévia); **kit pelos dois caminhos**: (a) anúncio de um Produto com composição do cadastro publica como anúncio simples
dele, e a pré-checagem exige que ele seja kit (`formato "E"`) no Bling; (b) anúncio com composição montada no editor:
cada item Conferido, com `blingId` e produto simples no Bling, e o Rise **garante o kit no Bling** (reaproveita se as
peças e quantidades forem iguais, recusa se forem outras, cria `formato "E"`/estoque virtual se o código está livre).

**Etapas** (`ml/etapas.js`), cada uma gravada em `Anuncio.dados.publicacao.feitas` ao terminar: fotos → validar
(`POST /items/validate`) → criar pausado com preço (`POST /items`) → pausar (só se o ML criou ativo) → descrição (`POST
/items/{id}/description`) → kit no Bling (só composição) → vínculo no Bling (`POST /produtos/lojas`, loja `203593931`,
`codigo` = MLB, `preco` = do anúncio; reaproveitado quando já existe) → registrar o anúncio no Bling (`POST /anuncios`, um por MLB;
fase 3b, 08/10/2026) → ativar (`PUT /items/{id}`) → gravar (`PUBLICADO`, `situacaoCanal`, `idExterno`,
`urlExterna`, `publicadoEm`). A ordem real difere da spec §7 (fotos antes, preço na criação, descrição por POST): é o que
a documentação do ML diz hoje.

**Onde mora:** `ml/publicar.js` (`prepararPublicacaoML`, só leitura, e `publicarAnuncioML`/`validarNoML`), `ml/bling.js`
(`vinculoNoBlingML`, `vincularNoBlingML`, `conferirKitNoBling`, `criarKitNoBling`, `corpoDoKitDoAnuncio`),
`ml/respostas.js` (corpo da criação e as causas de recusa do ML), `ml/etapas.js`, `ml/banco.js` (`lerPublicacao`,
`gravarPublicacao`). Conector: `mlPost`, `mlPut`, `mlUpload` (multipart; `requisitar` aceita `FormData`), todos com
uma tentativa só. Tela: `JanelaPublicarML.jsx`, o rodapé do `EditorAnuncioML` e o "Validar no ML" da `AbaPrevia`.

**Regras que custaram pensar:**
- **As duas travas antes da primeira escrita** (`ml.exigirEscrita` e `bling.exigirEscrita` do código do anúncio): a
  recusa não deixa meia publicação. O ML falso e o Bling falso **lançam** quando alguém escreve sem ter chamado
  `exigirEscrita` antes.
- **Escrita nunca repete sozinha.** Criação sem resposta certa (rede, HTTP 5xx) marca a publicação como `incerta`;
  "Retomar" recusa até o dono conferir no ML e escolher **Criar de novo**.
- **Retomar continua da etapa que falhou:** o item não é recriado, as fotos já subidas não sobem de novo, a descrição
  e o vínculo não duplicam. Sem item criado, fotos e validação rodam de novo a cada volta (o rascunho pode ter mudado).
- **Kit que falha no Bling** deixa o anúncio `PUBLICANDO`, pausado no ML, com o rótulo "Aguardando o Bling" e o botão
  **Verificar no Bling** (repete a partir do kit). O anúncio nunca é ativado sem o vínculo no Bling.
- **Editor travado** durante a publicação e depois que o item existe no ML (o servidor recusa o Salvar com
  `PUBLICANDO` ou com `publicacao.itemId`). As gravações de `dados` (publicação e Salvar) são feitas com
  `SELECT ... FOR UPDATE`, e uma publicação por anúncio por vez neste processo (`emAndamento`).
- **`gerarSku` pula os códigos de kit dos anúncios** (o Rise vai criá-los no Bling).
- A pré-checagem relê a categoria no ML e valida no servidor; categoria que não pode ser lida **recusa** (na tela é só
  alerta).

**Primeiro Publicar real (08/10/2026, com o dono acompanhando):** 100101 como Premium, R$ 999,00, estoque 1, travas
abertas só no processo de um script (`ML_PUBLICACAO=true ML_PUBLICACAO_CODIGOS=100101 BLING_ESCRITA=true
BLING_ESCRITA_CODIGOS=100101`; o script recusava qualquer outra lista), `.env` intocado. Criou o **MLB7770989588**, que
o dono mandou **encerrar** logo depois do teste (encerrado; no Rise fica `ERRO`/`ENCERRADA`). O que foi medido:
- **O validador recusou `shipping.dimensions` com decimais** ("Dimensions do not follow the pattern 20x30x40,50") e
  avisou "User has not mode me1". Corrigido: no ME2 o campo não vai (as medidas vão nos `SELLER_PACKAGE_*`); no ME1,
  só inteiros.
- **O validador responde 400 "Validation error" mesmo quando todas as causas são `warning`** ("User has not mode me1",
  "Mandatory free shipping added"). Corrigido: 400 só com avisos não bloqueia; o `POST /items` decide.
- **O `POST /items` NÃO respeitou `status: "paused"`**: a etapa "pausar" teve de pausar o item logo depois (ele ficou
  ativo por ~0,5 s). Fica a etapa; o anúncio só é ativado depois do vínculo.
- **Título gerado pelo ML = o `family_name` em "Title Case"** ("Placa Compativel Arduino Uno R3 Smd Ch340 Com Cabo
  Usb"). Frete grátis ligado sozinho (obrigatório nesse preço). Novo `user_product_id` (MLBU5399328107), 7 fotos,
  `good_quality_thumbnail`.
- **O Bling aceita UM vínculo por produto em cada loja**: o segundo deu 400 "Para esta loja já existe um produto loja
  vinculado ao produto informado" (o 100101 já tem o MLB4165084257). O anúncio ficou pausado, sem vínculo, e foi
  encerrado. Corrigido: a pré-checagem recusa o produto que já tem outro anúncio ligado na loja do ML, antes de criar
  qualquer coisa. **Em aberto (decisão do dono): como ter Clássico e Premium do mesmo produto com o estoque no Bling.**
- **O token do Bling foi invalidado no meio do teste** (17:33, com o Rise achando que valia até 21:56); o dono
  reconectou. Suspeita: outro processo (a VPS do ensaio?) renovou o token com a mesma conta.
- O teste do `FormData` gravava um registro falso de envio de foto no `LogIntegracao` a cada rodada (33 em 08/10/2026,
  apagados); hoje ele usa um endereço `teste-rise.invalid` e apaga o registro.

**Segundo teste real, o fluxo inteiro (08/10/2026, com o dono):** ZZ-TESTE-BLING (com uma foto copiada do 100101),
Clássico, R$ 999,00, estoque 1 → **MLB7771172470**: fotos, validador, criação, pausa, descrição, **vínculo no Bling**
(`POST /produtos/lojas` 201: `codigo` MLB7771172470, preço 999, loja 203593931), ativação e gravação, tudo certo.
- **O ML recusou a descrição com `<b>tag</b>`** ("The description must be in plain text", nas posições das
  etiquetas). Corrigido: `montarDescricaoML` tira o que tem forma de etiqueta HTML (mantém "<5V", "< 3,3 V").
- Depois de ativado, **o ML pôs o anúncio em revisão** (`under_review`, `waiting_for_patch`): moderação, provavelmente
  por ser "produto de teste" com a foto de outro produto. O Rise gravou "Ativa" pela resposta do `PUT`.
- **Encerrar um anúncio em revisão devolve `inactive`, não `closed`.** No Rise ele ficou `PUBLICADO`/`ENCERRADA`. O
  vínculo dele no Bling (id 1024857128) continua lá: o dono remove no Bling se quiser.
- `situacaoDoItem` não conhece `under_review` nem `inactive` (viram `DESCONHECIDA`): fica para a tela de gerenciar.

**Vários anúncios do mesmo produto (decisão do dono em 08/10/2026):** Clássico, Premium etc., todos do mesmo produto,
com o estoque controlado pelo Bling. **O Bling aceita isso, por outro recurso:** o vínculo produto-loja
(`/produtos/lojas`) é um por produto, mas os **anúncios** são `/anuncios` (tag "Anúncios" da API v3), um por MLB, e é
essa a lista "Anúncios já exportados" da tela de produto do Bling ("Vincular estoques dos anúncios"). Medido em
08/10/2026 (ZZ-TESTE-BLING, MLB7771172470):
- `GET /anuncios?tipoIntegracao=MercadoLivre&idLoja=203593931&idProduto=<id>` lista `{ id, titulo, situacao, anuncioLoja:
  { id: "MLB..." }, preco }`; `situacao` 1 Publicado, 2 Rascunho, 3 Com problema, 4 Pausado. O vínculo `/produtos/lojas`
  sozinho **não** registra anúncio (a lista veio vazia com o vínculo já criado).
- `POST /anuncios` com `{ produto: { id }, integracao: { tipo: "MercadoLivre" }, loja: { id: 203593931 }, anuncioLoja: { id:
  "MLB..." } }` → 201 `{ data: { id } }`: **só registra, não mexe no anúncio do ML** (`last_updated` igual). Nasce com
  título vazio, preço 0 e situação 2; `PUT /anuncios/{id}` com `nome`, `preco.valor` e `mercadoLivre.modalidade` → 204
  completa o registro. A situação continuou 2 (o MLB de teste está inativo no ML; o do 100101, ativo, mostra 1):
  **presunção**: a situação espelha o ML. `/anuncios/{id}/publicar` e `/pausar` não foram chamados (podem agir no ML).
- Registro de teste criado no Bling: anúncio id **64439359** (ZZ-TESTE-BLING ↔ MLB7771172470); fica até o dono apagar.
- Consequência (fase 3b, feita em 08/10/2026): a recusa "um só anúncio por produto" da pré-checagem saiu; o Publicar
  ganhou a etapa **`registrar_bling`** (`POST /anuncios` com nome, preço e modalidade; `PUT` só se a releitura voltar
  sem título ou preço) e o vínculo produto-loja é reaproveitado quando já existe (com qualquer MLB).
- **Terceiro teste real (08/10/2026, 100101 Premium a R$ 999, estoque 1 → MLB7771491156):** fluxo inteiro ok como
  anúncio adicional: vínculo reaproveitado (o 907446191, do MLB4165084257, sem mudar), `POST /anuncios` → 201
  (id 64442771) **já com título, preço e modalidade** (o PUT não foi preciso), ativado; o Bling listou os dois
  anúncios do 100101, ambos situação 1. O ML pôs o anúncio novo no `user_product_id` MLBU5399328107 (o criado no
  primeiro teste, não o do MLB4165084257). Encerrado depois do teste, a pedido do dono (`closed` no ML); **logo depois
  do encerramento o Bling ainda mostrava o registro com situação 1**: a situação do Bling não acompanha o ML na hora.
  O registro 64442771 continua no Bling (o dono remove se quiser). **Confirmado pelo dono na tela do Bling:** o
  produto 100101 mostra "ML_4h · 2 anúncios" em "Anúncios já exportados" (MLB7771491156 Premium R$ 999 e
  MLB4165084257 Clássico), ou seja, o `POST /anuncios` do Rise é o mesmo cadastro da tela. O ZZ-TESTE-BLING, cujo
  anúncio ficou em Rascunho (MLB inativo, em revisão no ML), **não** mostra o ML_4h na tela, apesar do vínculo e do
  registro existirem na API: presunção, a tela só lista a loja com anúncio que não está em Rascunho. Não confirmado:
  se o Bling baixa o estoque pelo registro em `/anuncios` (só uma venda real mostra).

**Fora desta fase:** gerenciar anúncio publicado (editar, pausar, sincronizar preço/estoque), `hashConteudo`, aviso de
exclusão de produto com anúncios, listagem paginada no banco.

## Canais de Venda: Mercado Livre (concorrentes pelo catálogo, 21-22/10/2026)

Pedido do dono: ao criar o anúncio do ML, ver por quanto os outros vendedores vendem o mesmo produto no ML, e acompanhar
isso todo dia, "igual a coleta faz hoje". Spec: `docs/superpowers/specs/2026-10-21-concorrentes-ml-catalogo-design.md`;
plano: `docs/superpowers/plans/2026-10-21-concorrentes-ml-catalogo.md` (inline). **Só GET no ML.**

- **O que a API deixa ler (medido em 21/10/2026, conta 4HOBBY_STORE):** `/sites/MLB/search` e `/items/{id}` de OUTRO
  vendedor dão **403** (também no multiget). Respondem: `GET /products/search?status=active&site_id=MLB&q=` (produtos de
  catálogo pelo nome, com ficha e fotos), `GET /products/{id}/items?limit=&offset=` (os anúncios que competem no catálogo,
  na ordem do ML: `item_id`, `seller_id`, `price`, `original_price`, `listing_type_id`, `shipping`; **sem título nem
  vendidos**; **404 = catálogo sem anúncios**) e `GET /users/{id}` (apelido, `seller_reputation.level_id`, vendas, cidade).
  O 100101 está no catálogo MLB44072268 (9 anúncios, nós em 4º).
- **Opção 2 descartada pelo dono:** varrer a página de busca com navegador e a sessão logada (o repositório
  `ElioBonfim/Aula-Mercado-Livre-Henrique-Niada` faz assim) contraria a regra de não disfarçar navegador e arrisca a conta.
  Não há posição na página de busca, só a posição no catálogo.
- **Regra do top 10 (decisão do dono):** o dono escolhe o CATÁLOGO, não vendedores. Os 10 primeiros anúncios dele (sem os
  do dono, `TOP_DO_CATALOGO`) viram `ConcorrenteML` do Produto; a cada leitura quem entra ganha linha, quem sai fica com
  `ausenteDesde` (nunca apagado) e quem volta perde a marca. Histórico (`ConcorrenteMLHistorico`) só quando preço, preço
  cheio ou posição mudam; `PosicaoML` (a posição do dono, o total e o menor preço dos outros) só quando muda. Preço nulo ou
  zero do ML não grava histórico. Até 3 páginas (150 anúncios) por leitura; vendedores com cache de 24 h em memória.
- **Banco** (migration `20261021_concorrentes_ml`, aditiva, sem os `DROP INDEX` do diff): `Produto.mlCatalogoId`,
  `mlCatalogoNome`, `mlConcorrentesVistoEm`; `ConfigCanal.mlConcorrentesRelidosEm`; tabelas `ConcorrenteML`,
  `ConcorrenteMLHistorico`, `PosicaoML` (Cascade pelo produto).
- **Onde mora:** `ml/catalogo.js` (leitura, top, posição, vendedores), `ml/concorrentes.js` (acompanhar, reler, parar,
  tela, avisos em lote; a MESMA rotina serve o "Acompanhar", o "Reler agora" e o worker), `ml/avisosConcorrentes.js`
  (puro: avisos "caiu de 2º para 5º", "X baixou para R$ 37,90", "novo vendedor abaixo do seu preço" e a conversão para
  `posicaoDePreco`), `ml/relerCatalogo.js` (rodada diária), ações no fim de `mercado-livre/acoes.js`, tela
  `ConcorrentesDoML.jsx` na aba Preço e estoque (com o selo "Nº de M no ML" ao lado do preço; clicar num preço copia) e a
  coluna "Concorrência" da lista de anúncios. **Nada na aba Concorrentes do cadastro de Produto** (o dono não quer
  misturar com as lojas).
- **Worker:** de hora em hora (`RELER_CONCORRENTES_ML_MS`), só o normal; roda uma vez por dia de São Paulo. **429 ou 401
  param a rodada** sem gravar a data (a hora seguinte tenta de novo); outro erro conta como falha e segue.
- **Foto mensal:** as linhas do ML entram em `FotoMensalColeta` com `fonteId` fixo `"mercado-livre-catalogo"` (não há
  `FonteColeta` para o ML), `nome` "apelido · Clássico/Premium" e o id do `ConcorrenteML` em `produtoId`.
- **Avisos:** contam a partir de `mlConcorrentesVistoEm`; abrir a aba Preço e estoque do anúncio marca como visto.
  "Novo mais barato" = o menor preço do catálogo caiu e nenhum concorrente com "baixou" explica a queda.
- **O catálogo dos seus anúncios vem sugerido** (`catalogosDosMeusAnuncios`, selo "seu anúncio" no topo da lista): a
  busca pelo nome NÃO achava o catálogo do 100101 (MLB44072268) entre os 10 primeiros (medido em 22/10/2026).
  `GET /users/{id}/items/search?seller_sku=<sku>` acha os anúncios do dono (o `sku=` acha menos: 2 contra 4), e cada
  `GET /items/{id}` (próprio, responde) traz o `catalog_product_id`; encerrado fica de fora.
- **Conferido na tela em 22/10/2026** com o 100101 (dados reais, banco do PC): sugestão → prévia com 9 anúncios e "Você"
  em 4º → Acompanhar (8 concorrentes, selo "1º de 8 no ML" com o rascunho a R$ 38,90) → clicar em R$ 42,99 copiou o preço
  e o selo foi para "2º de 8 (empatado)" → Reler sem histórico novo → Parar. `LogIntegracao`: 30 GET no ML, nenhuma
  escrita. Os dados de teste foram apagados depois.
- **Número de vendedores** (pedido do dono em 22/10/2026): anúncio e vendedor não são a mesma conta (o catálogo do
  100101 tem 9 anúncios de 8 vendedores). A lista de catálogos mostra "N anúncios · M vendedores" em cada um
  (`comResumo`, uma leitura de `/products/{id}/items` por catálogo) e o cabeçalho do acompanhado também
  (`PosicaoML.vendedores` e `completo`, migration `20261022_vendedores_no_catalogo`); acima de 150 anúncios lidos vira
  "150+ anúncios · ao menos N vendedores". **"Lido em" é a última leitura**, não a última mudança de posição (sem
  mudança a `PosicaoML` não ganha linha, e o "Reler agora" parecia não fazer nada).

### Taxas, frete, Custos totais e Ficha técnica (22/10/2026)

- **Taxas do ML medidas** (pergunta do dono: "lembro do ML cobrar taxa fixa em todas as vendas"): no `listing_prices` a
  tarifa fixa é **0** em `drop_off`, `xd_drop_off`, `cross_docking` e `fulfillment` (6,65 só em `self_service`); a
  comissão real das vendas do 100101 foi 12-13%. **O que o ML cobra abaixo de R$ 79 é o FRETE**: nas vendas reais
  (`/shipments/{id}/costs`, `senders.cost`) o vendedor pagou R$ 6,85 a 8,25 por unidade sem frete grátis anunciado. De
  R$ 79 para cima o frete grátis é obrigatório (`LIMITE_DO_FRETE_GRATIS`). Por isso `freteQueConta` passou a contar o frete
  SEMPRE (antes só com frete grátis ligado, e o lucro saía ~R$ 6,85 maior) e `lerFreteDoVendedor` pergunta com
  `free_shipping=false` abaixo de R$ 79 (6,85 no 100101) e `true` dali para cima (12,95). A `fase 2` acima, que diz "só conta
  com frete grátis ligado", ficou para trás.
- **Custos totais** (pedido do dono): o campo Custo e o bloco "Custos do Mercado Livre" viraram UMA caixa
  (`CustosDoML.jsx`): custo do fornecedor (com a origem), comissão do ML, tarifa fixa (só se > 0), frete do vendedor (com o
  porquê), imposto de 6% e, no fim, o **Total dos custos**; sem custo ou sem as taxas lidas, o total diz o que falta.
- **Calculadora dentro do campo de preço** (pedido do dono, como no cadastro de Produto): o ícone mora dentro do
  `<input>` (`CalculadoraDeMargem` recebe o campo como `children`) e, embaixo do preço, a **margem em % e em R$** em
  destaque (`MargemDoPreco` em `AbaPrecoEstoque.jsx`): com as taxas lidas é o lucro de verdade; sem elas, só o imposto, e o
  rótulo diz. A conta com as taxas (`custosDoAnuncio`) é feita uma vez na aba e serve as duas. Conferido no 100101:
  30% pela calculadora deu R$ 56,95 e a margem embaixo mostrou 30,0% / R$ 17,09.
- **Ficha técnica em 2 colunas** (pedido do dono): à esquerda os atributos do ML numa caixa só, um por linha, `*` nos
  obrigatórios, com a sugestão da IA no topo (`CaixaDoML`); à direita, fixa ao rolar, o que o Rise tem do produto
  (marca, modelo, EAN, peso, medidas e as especificações da descrição, `CaracteristicasDoRise`).
- **"Não se aplica" na Ficha técnica** (pedido do dono em 25/10/2026: "marcar como não se aplica e isso ser mandado para
  ML"): caixa embaixo de cada atributo OPCIONAL (`aceitaNaoSeAplica`: nunca nos obrigatórios, nem no GTIN e no motivo de não
  ter); marcada, o campo fica cinza e o rascunho guarda `NAO_SE_APLICA` ("-1", `ml/atributos.js`). O envio
  (`atributosDaFicha`, usado pelo Publicar e pelo "Enviar mudanças ao ML") manda `{ id, value_id: "-1", value_name: null }`,
  o formato que o site do ML grava: medido nos 389 anúncios ativos da conta, 698 atributos assim. A validação aceita como
  resposta (não vira "fora da lista") e recusa no obrigatório. A proposta do ML (roteiro v6) pode mandar "-1" nos opcionais
  que o produto não tem, e o Microcontrolador é o Chip(SoC) da descrição ou, sem ele, a linha Processador/CPU (dono).
  Visto na tela do PC (marcar e desmarcar). **Medido no ML real em 25/10/2026:** o dono publicou o 170106 (MLB7885336422) com a
  EEPROM marcada, e o `GET /items` devolve `EEPROM_CAPACITY` com `value_id "-1"` e `value_name` nulo; o 170113 e o 170110 ficaram
  com a EEPROM marcada no rascunho. Prompt novo **Embarcados-ESP32-CAM** (`06-esp32-cam.txt`, `ba9e042`), **gravado na biblioteca
  da VPS em 25/10/2026** (10.307 caracteres), junto com o Embarcados-ESP32 atualizado (a câmera tem prompt próprio).
- **Fabricante = Marca** (pedido do dono em 05/11/2026: "o fabricante é o mesmo que a marca. Ajustar para as próximas"): na
  categoria que tem `MANUFACTURER`, o Fabricante vazio recebe a Marca (`completarFichaPelaDescricao`, `ml/atributos.js`), na
  proposta do ML (`gravarPropostaML`) e ao abrir a Ficha técnica de um rascunho não publicado. Preenchido ou "Não se aplica"
  fica como está. No mesmo dia e no mesmo caminho, a **temperatura mínima e a máxima de operação** (`MIN_`/`MAX_OPERATING_
  TEMPERATURE`, só onde a categoria aceita °C) saem da linha "Temperatura de Operação" das especificações
  (`temperaturaDeOperacao`: "0°C a 40°C", "-10ºC à 85ºC", "-20°C ~ 60°C"; só a faixa antes de " / "), pedido do dono para as
  fontes chaveadas, cujo prompt passou a exigir a linha (`c3cb34e`).
- **Aba "Preço e custos"** (era "Preço e estoque", pedidos do dono no mesmo dia): os Custos totais ficam à DIREITA do
  Preço de venda, no formato de campo; o campo Estoque saiu. **Estoque e descrição do anúncio são SEMPRE os do Rise**
  (`estoqueDoRise` e `descricaoDoRise` em `rascunho.js`): o do produto ou, no kit, o que as peças montam e a descrição do
  principal com o bloco "Itens inclusos" refeito pelo código e pelas quantidades. `carregarAnuncioML` relê os dois ao abrir
  (e o Publicar abre por ali) e `salvarRascunhoML` ignora o que a tela manda. A aba Descrição é só leitura, com "Editar no
  produto" (abre o cadastro em outra aba).
- **Custos relidos sozinhos:** quando preço, categoria, tipo ou logística mudam, a caixa relê as taxas no ML 0,9 s depois
  (só GET, uma tentativa por combinação; o botão "Atualizar custos" continua). A releitura vale para qualquer preço, não só
  ao cruzar R$ 79: o frete do vendedor muda com o preço também abaixo dele (6,85 a R$ 38,90; 8,15 a R$ 56,95).
- **Frete grátis obrigatório a partir de R$ 79** (`freteGratisObrigatorio`): na aba Envio a caixa fica marcada e travada;
  o payload manda `free_shipping` mesmo que o rascunho guarde outra coisa. Abaixo, é escolha do dono.
- **Frases fixas REMOVIDAS** (pedido do dono, 22/10/2026): saíram a tela `mercado-livre/configuracoes`, `FrasesFixas.jsx`,
  `frases.js`, `configuracao.js` e a ação `salvarFrasesFixas`; o texto final é só a descrição. **Ficaram de propósito:** a
  coluna `ConfigCanal.frasesFixas` (sem uso; tirar é migration) e o recurso de Acessos `tela.canaisDeVenda.mercadoLivre.frases`
  em `recursos.js`/`semeadura.js` (a sessão de Acessos tinha trabalho aberto nesses arquivos). A seção da fase 1 sobre as
  frases ficou para trás.
- **O `domain_discovery` do ML parou** (medido em 22/10/2026, a partir das 17:09 UTC): devolve 200 com `[]` para QUALQUER
  texto ("celular samsung" inclusive), com e sem token, da VPS e do PC; às 00:08 do mesmo dia a mesma busca funcionava, e o
  pedido do Rise não mudou. `/marketplace/domain_discovery/search` dá 403 ("Invalid caller.id"). **Reserva:**
  `categoriasPeloCatalogo` (`catalogo.js`) acha os catálogos pelo texto (`/products/search`) e conta o `category_id` dos
  anúncios de cada um (`/products/{id}/items` traz o campo); `sugerirCategoria` a usa quando o ML devolve vazio (origem
  `catalogo`, "A categoria que os anúncios do catálogo do ML usam") e também para os termos da IA. Conferido na tela: o
  100101 voltou a sugerir MLB99779.
- **Links de cada concorrente** (pedido do dono): o apelido abre o perfil (`perfil.mercadolivre.com.br/<apelido>`, espaço
  vira "+", como o `permalink` do ML) e o ícone ao lado abre o anúncio (`produto.mercadolivre.com.br/MLB-<número>`); vale na
  lista acompanhada e na prévia. Sem migration (o `itemId` e o apelido já estavam gravados).
- **Clonar anúncio** (pedido do dono em 22/10/2026, etapa 1 do plano de gerenciar anúncios publicados; "às vezes clono
  para transformar em composição", não só para trocar o tipo): `clonarRascunhoML` (`banco.js`) devolve um rascunho NOVO
  igual ao anúncio, do mesmo produto base, **sem gravar** (só o Salvar cria). Não leva status, MLB nem etapas da
  publicação, nem o `blingProdutoId` do kit (o Publicar reaproveita o kit do Bling com as mesmas peças); o código do kit
  fica (Clássico e Premium dividem o kit). Entradas: ícone de copiar em cada linha da lista (`/novo?clonar=<id>`, faixa
  "Clonado a partir de..."), "Clonar anúncio" no rodapé do editor (página e janela; na janela pede salvar antes) e ícone
  na lista da janela do produto. Ação `clonarAnuncioML` pede editar o canal. Próximas etapas do plano: gerenciar o
  publicado (enviar fotos, descrição, ficha e envio; título só sem vendas; preço a medir) e o "!" quando o produto muda.

### Ranking pelos catálogos de referência (23/10/2026)

Pedido do dono depois do relatório de viabilidade da busca por menor preço (a busca livre `/sites/MLB/search?q=` deu 403
de novo, com o token de produção): "várias categorias, o worker pega só o 1º anúncio do catálogo, monta um ranking e me
informa em que posição estou". Escolhas: **Opção 1** (o catálogo do anúncio continua com o top 10; os de referência guardam
só o 1º) e **Opção B** (o Publicar NÃO coloca o anúncio no catálogo; a adesão segue pelo painel do ML). Spec
`docs/superpowers/specs/2026-10-23-ranking-catalogos-referencia-ml-design.md`, plano
`docs/superpowers/plans/2026-10-23-ranking-catalogos-referencia-ml.md`. **Pronto e testado no PC, SEM deploy.**

- **Banco** (migrations `20261023_catalogos_referencia_ml` e `20261023b_referencia_meu`, só aditivas): `CatalogoReferenciaML` (o 1º lido: item,
  vendedor, preço, cheio, frete, `meu` (o 1º é anúncio do dono), `lidoEm`, `semAnuncios`, `erro`/`erroEm`; único por produto + catálogo) e o histórico
  (linha nova só quando o item, o preço ou o cheio mudam). Até 10 por produto; o catálogo do anúncio nunca é referência.
  As referências são do PRODUTO (valem para Clássico e Premium); a posição é do anúncio (depende do preço de cada um).
- **O 1º = o 1º de `/products/{id}/items`** (`lerPrimeiroDoCatalogo`, uma página de 1): medido em 23/10/2026 no
  MLB44072268, o `buy_box_winner` de `/products/{id}` veio **nulo** (o 1º da lista era o MLB4925211121 a R$ 31,99, riscado
  76,65). Preço que decide = o `price` (o que o ML cobra), como no resto do ML; o riscado só informa.
- **Onde mora:** `ml/referencias.js` (adicionar, remover, reler, a tela e `catalogosDeVariosProdutos` para a lista),
  `ml/ranking.js` (puro: `catalogosDoRanking`, `montarRanking`, `leituraAntiga`), a rodada `relerConcorrentesML` (produto só
  com referências também entra; 401/429 param; erro numa referência mantém o preço lido antes), as ações no fim de
  `mercado-livre/acoes.js` e a tela `RankingDosCatalogos.jsx` (aba Preço e custos, abaixo dos concorrentes).
- **Conta:** o 1º de cada catálogo com preço, mais o preço do anúncio ("Você"), do mais barato ao mais caro; empate deixa o
  dono na frente; o dono 1º de um catálogo não conta duas vezes (a linha "Você" o representa); sem anúncios e nunca lido
  ficam fora da conta, em cinza. Topo "Você está em Nº de M" com a diferença para o mais barato e para a média; leitura com
  mais de 48 h ganha aviso. Na lista de anúncios, a coluna Concorrência mostra "Nº de M" antes dos avisos.
- **"Sugerir catálogos"** (pedido do dono no mesmo dia, depois de perguntar por anúncios avulsos; opção 1): `sugerirCatalogos`
  (`catalogo.js`) junta os **mais vendidos da categoria** do anúncio (`GET /highlights/MLB/category/{id}`, top 20, só os do
  tipo PRODUCT; 404 = categoria sem lista) e a **busca pelo título**, sem repetir e sem os que o produto já usa, cada um com
  o 1º colocado (catálogo sem anúncios sai; um que falha sai; 401/429 avisam). Nada entra sozinho: "Adicionar" em cada um.
- **Anúncio avulso, fora do catálogo, NÃO dá** (medido em 23/10/2026 com o token de produção): `/items/{id}` (com ou sem
  `attributes`), `/items/bulk`, `/items?ids=`, `/items/{id}/prices` e `/sale_price`, `/sites/MLB/search?seller_id=` e
  `?nickname=`, `/users/{id}/items/search` ("Searching another user items is restricted.") e `/user-products/MLBU...` dão
  403. O mesmo anúncio só é lido DENTRO de `/products/{id}/items`. A página do site é scraping (Termos 7.6): fora.
- **Visto:** a página do editor e a lista respondem 200 com o bloco (curl no servidor do PC, que era de outra sessão).
  **Não visto:** o clique na tela (adicionar, digitar o preço, remover) e a primeira rodada do worker na VPS.

### Anúncio publicado acompanha o produto: o "!" e o "Enviar mudanças ao ML" (24/10/2026)

Pedido do dono (Opção 1): mudou a descrição do 100107 e o ícone do ML não avisou. Spec
`docs/superpowers/specs/2026-10-24-ml-anuncio-publicado-acompanha-produto-design.md`, plano
`docs/superpowers/plans/2026-10-24-ml-anuncio-publicado-acompanha-produto.md` (inline). **Pronto e testado no PC, SEM DEPLOY.**

- **Só o cadastro do produto acompanha** (decisão do dono): descrição, fotos validadas, peso e medidas. Preço, título, ficha,
  frete e categoria do anúncio publicado não mudam por aqui. O kit montado no editor acompanha só a descrição.
- **A impressão** (`dados.publicacao.enviado = { descricao: md5, fotos: [nomes de arquivo], pacote: {cm, g}, em }`, sem
  migration) nasce no fim do Publicar e a cada envio que deu certo, parte por parte. `conteudoAtualDoAnuncio` e
  `mudancasDoAnuncio` (`ml/acompanhar.js`, puro) comparam com o produto de agora; o md5 mora em `ml/impressao.js` (servidor).
  A comparação usa as chaves em ordem fixa (o JSONB reordena o pacote). As fotos da impressão são as do PRODUTO, sem o corte
  da categoria (senão o anúncio cortado nasceria com o "!"). Parte que o produto não tem como mandar (sem foto, sem as quatro
  medidas, produto excluído) nunca acende.
- **Ícone:** `mudancasDosAnunciosML` (`ml/banco.js`, só banco, só os anúncios da página) pendura `mudancas` em cada anúncio
  publicado (ativo ou pausado); `estadoDoIconeML` devolve `desatualizado` e o "!" aparece com o texto "publicado,
  desatualizado: descrição mudou no produto". **Anúncio publicado antes de 24/10/2026 não tem impressão: aparece com o "!"
  ("ainda não conferido com o produto") até o primeiro envio**, que manda as três partes.
- **Fotos iguais às da LI:** o anúncio simples passa a ter SEMPRE as fotos validadas do produto (`fotosDoRise`, a principal
  primeiro), no abrir, no Salvar e no Publicar (cortadas no `maxFotos` da categoria); a aba Imagens do anúncio simples virou
  só leitura. O kit continua escolhendo entre as fotos das peças.
- **Envio** (`ml/atualizar.js`, `enviarMudancasMLAcao` com a permissão do Publicar): trava `ML_PUBLICACAO` antes de escrever,
  `GET /items/{id}` (encerrado recusa), `PUT /items/{id}/description`, fotos que faltam por upload e `PUT /items/{id}` com a
  lista inteira de `pictures`, e `PUT /items/{id}` com os `SELLER_PACKAGE_*`. Para na primeira falha; nenhuma escrita repete;
  a mesma trava `emAndamento` do Publicar. Editor: faixa âmbar "O produto mudou depois de publicar: ..." com o botão e o
  popup `ConclusaoDoEnvio` no sucesso.
- **NÃO MEDIDO no ML real** (conta User Products): as três escritas num item publicado. Antes do primeiro uso, um envio de
  teste com o dono acompanhando (o 100107 é o candidato). Parte recusada sai do envio e vira só aviso.
- Conferido no navegador do PC com um anúncio de teste (apagado): a faixa, a recusa da trava e o texto do ícone na lista.

**Preço e ficha técnica editáveis no anúncio publicado (24/10/2026, pedido do dono, Opção 1; desfaz a decisão acima de
"preço e ficha não mudam por aqui"):**
- **Medido no ML real, com OK do dono, no 100107 (MLB7881142312, ativo, sem vendas, User Products):** `PUT /items/{id}`
  com **só** `{ price }` → **200** e o preço mudou (169,86 → 169,96, conferido no GET; voltou a 169,86 do mesmo jeito,
  ativo e sem revisão). A documentação (18/03/2026) diz que o PUT só com o preço dá 400 e que o preço junto com outros
  campos é IGNORADO: vale para quem usa a automatização de preços, e a conta não usa. `PUT { attributes: [{ BRAND, mesmo
  valor }] }` → 200 sem mudar o `last_updated`. `/items/{id}/prices` (do próprio item) responde com o `standard`.
- **Editor:** no anúncio publicado só as abas **Preço e custos** (preço, custos, concorrentes do catálogo e ranking) e
  **Ficha técnica** se editam (`ABAS_DO_PUBLICADO`, `inert` por aba); o resto continua travado. O Salvar chama
  `salvarPublicadoMLAcao` → `salvarPublicadoML` (`banco.js`): grava SÓ `dados.preco` e a coluna `atributos` (o resto que a
  tela mandar é ignorado), nada vai ao ML. "Enviar mudanças ao ML" fica desabilitado com alteração não salva.
- **"!" e envio:** a impressão ganhou `preco` e `ficha` (a ficha como vai ao ML, `atributosDaFicha` em `payload.js`, em ordem
  de id). `PARTES_DO_PRODUTO` (descrição, fotos, pacote) e `PARTES_DO_ANUNCIO` (preço, ficha). **Preço e ficha só contam
  quando a impressão os tem**: impressão antiga não acende o "!" sozinha; o primeiro Salvar do publicado grava, na mesma
  transação, o preço e a ficha DE ANTES como base. `naoConferido` = nenhuma parte do PRODUTO na impressão. O envio manda o
  preço num `PUT` só dele (nunca com a ficha, que o faria ser ignorado) e a ficha em outro `PUT { attributes }`. Tirar um
  atributo no Rise não o apaga no ML (não medido como apagar). Ícone: "desatualizado: descrição mudou no produto; preço e
  ficha técnica alterados, falta enviar ao ML". `mudancasDosAnunciosML` lê a coluna `atributos` sozinho (a lista de Produtos
  não a seleciona).
- **Concorrentes do catálogo e ranking** só existem no Rise: editáveis no publicado, não acendem o "!".
- **Em aberto:** o preço do anúncio registrado no Bling (`/anuncios`) não é atualizado quando o preço muda no ML; não se
  sabe se o Bling o empurra de volta ao ML. Conferir num envio real.

**Estado do anúncio no ML, relido de hora em hora (24/10/2026, pedido do dono, Opção 1; só os anúncios que o Rise
publicou, os 1.007 antigos da conta ficam de fora):**
- `relerEstadosML` (`ml/relerEstadoML.js`, no worker normal a cada hora, `RELER_ESTADO_ML_MS`): todos os `Anuncio` do ML
  PUBLICADO com `idExterno` e não ENCERRADA, 20 por chamada em `GET /items/bulk?ids=&attributes=body.id,body.status,
  body.sub_status,body.available_quantity,body.sold_quantity` (medido no 100107 em 24/10/2026: com `attributes` o ML devolve
  só o `body`; quem não responde vem com `status_code` e `error`; o `/items?ids=` sai em 25/10/2026). Só GET. 401/429 param.
- Grava `dados.publicacao.estadoML = { status, subStatus, estoque, vendidos, desde }` e a `situacaoCanal` **só quando
  muda** (a lista de anúncios ordena pelo `atualizadoEm`); `desde` = quando ficou assim. Em revisão e inativo viram
  `DESCONHECIDA` no enum (sem migration); o texto vem do `estadoML`.
- `ml/estadoNoML.js` (puro, sem imports): `textoDoEstadoML` ("Ativo no ML", "Pausado: sem estoque", "Em revisão: precisa
  corrigir", "Inativo no ML", "No ML: <status desconhecido>") e `precisaAgirNoML` (em revisão, inativo, aguardando
  pagamento, ou motivo `waiting_for_patch`/`forbidden`/`suspended`/`held`/`freezed`; sem estoque NÃO, o Bling repõe).
- Tela: o texto embaixo do selo na lista de anúncios do ML (vermelho quando pede ação), no rodapé do editor ("desde dd/mm
  hh:mm") e no ícone do ML da lista de Produtos, que ganha o "!" (`precisaAgirNoML` em `estadoDoIconeML`; o anúncio
  barrado continua contando como publicado). Corrigido junto: `ORDEM_DAS_PARTES` do ícone não tinha preço e ficha, e o
  texto do "!" desses dois saía vazio.
- **O selo da coluna Situação é o estado NO ML** (pedido do dono em 09/11/2026: "por que o rise está mostrando publicado ao
  invés de inativo (conforme está no ML)... é através dele que vou saber se algum anúncio está com problema"). Até ali o selo
  do publicado dizia sempre "Publicado" (o estado do Rise). Agora `seloDoEstadoML` (`estadoNoML.js`): "Ativo" verde,
  "Pausado" e "Pausado: sem estoque" âmbar, vermelho o que pede ação ("Inativo: ...", "Em revisão: ..."), "Encerrado"; sem
  leitura ainda, "Publicado". Na lista (`seloML` em `linhaDoAnuncio`), no popup do produto e na ordenação por Situação.
  "Reutilizado" e "Pausado: aguardando estoque" continuam vindo antes. A linha vermelha embaixo só aparece quando diz outra
  coisa que o selo.
- **Penalidade de moderação = "Inativo" do painel do ML** (medido no MLB5310914312, do 100219_5): `status` paused com
  `sub_status` VAZIO e a etiqueta `moderation_penalty` (só nos `tags`); o Rise chamava de "Pausado no ML", sem "!". A
  releitura pede `body.tags` e grava `estadoML.etiquetas` (só as que importam) e `estadoML.motivo`, a infração mais recente
  de `GET /moderations/infractions/{vendedor}?related_item_id=` (a do 100219_5: "Não tem vendas há muito tempo.", de
  09/03/2026, remédio "Inativo para revisar: verifique se está atualizado e reative"), lida uma vez quando a etiqueta
  aparece. Texto "Inativo: não tem vendas há muito tempo" e `precisaAgirNoML` verdadeiro (o "!" no ícone de Produtos).
  `/items/{id}/health` responde 404 para `buy_it_now`. Em 09/11/2026 só esse anúncio tinha a etiqueta entre os 93.
- **Catálogo do anúncio no ML (25/10/2026, pedido do dono, Opção 1):** o dono tirou o 100108 do catálogo e o Rise continuava
  dizendo "catálogo do anúncio". **O Rise não lia se o anúncio está num catálogo:** "catálogo do anúncio" no ranking era o
  catálogo ACOMPANHADO (`Produto.mlCatalogoId`), e "Você (este anúncio)" é só o preço dele. Medido no MLB5458577821 depois de
  sair: `catalog_product_id` null, `catalog_listing` false, `item_relations` [] (o `/items/bulk` com `attributes` devolve os
  três). Agora a mesma releitura do estado lê os três campos e, se o item tem anúncios ligados, os lê numa chamada a mais
  (`catalogoDoItem`: o próprio `catalog_product_id`, ou um ligado com `catalog_listing: true` ativo ou pausado; o jeito em
  que o anúncio aparece DENTRO de um catálogo ainda não foi medido). Grava `estadoML.catalogo = {id, nome}` (nome por
  `/products/{id}`, só quando muda) ou null; ausente = nunca lido. **Anúncio que está num catálogo e nunca teve aviso
  ganha o "!" "está no catálogo X"** (`catalogoAviso.inicial`; corrigido no mesmo dia: a 1ª versão só registrava a 1ª
  leitura, e o 100111, publicado já no catálogo, não acendeu nada); fora do catálogo na 1ª leitura não avisa. Entrar, sair ou
  trocar grava `estadoML.catalogoAviso = {de, para, em, visto}`: "!" no ícone do ML ("saiu do catálogo X em 25/10"),
  rodapé do editor "No catálogo: X" / "Fora do catálogo" (em âmbar com a mudança), aviso no Telegram (tipo `catalogoML`) e
  **só o botão "Marcar como revisado" da aba Divergências apaga o "!"** (pedido do dono no mesmo dia;
  `marcarCatalogoVistoMLAcao`, pede editar o canal; abrir o anúncio não basta mais). Mudança nova no ML acende de novo.
- **Aba Divergências do ML (25/10/2026, pedido do dono, no molde da LI):** a primeira aba do editor, só no anúncio
  publicado e só com algo a olhar, e abre selecionada. Lista os motivos do "!" do ícone (`divergenciasDoAnuncioML`, em
  `ml/divergencias.js`, pura): falta enviar ao ML (com o botão "Enviar mudanças ao ML"), barrado pelo ML ("Abrir no painel
  do ML"), estoque diferente do Bling em leituras seguidas, e o catálogo ("Marcar como revisado").
  `AbaDivergenciasML.jsx`. Visto no PC com um rascunho marcado como publicado (desfeito depois).
- **Ficha técnica inteira para publicar (25/10/2026, pedido do dono: "não deixar publicar o produto no ML se algum campo
  da ficha técnica não estiver preenchido"):** `problemasDosAtributos` (`ml/atributos.js`) passou a dar problema
  BLOQUEANTE também no atributo OPCIONAL vazio ("Preencha X ou marque 'Não se aplica'"), e o GTIN pede o código ou o
  motivo mesmo onde a categoria não o exige. O Salvar continua livre (só o Publicar barra). O `EMPTY_GTIN_REASON` vazio
  com GTIN preenchido não conta. A proposta do ML (roteiro v7) avisa cada campo em branco. O ranking passou a dizer "catálogo
  acompanhado" e, se o anúncio não está nele, "seu anúncio não está neste catálogo". SEM deploy.

**Loja Integrada vigiada pelo worker e estoque comparado com o Bling (25/10/2026, pedido do dono, Opção 1):**
- **Mesmo worker, rotinas separadas** (decisão do dono): `relerEstadosML` (ML) e `relerMonitorLI` (`li/monitor.js`),
  cada uma com o seu relógio e o seu log; uma falha não para a outra. Um worker só evita dois processos renovando o mesmo
  token (o refresh é de uso único).
- **Intervalo: 15 min** (pedido do dono em 25/10/2026, enquanto há poucos produtos; se pesar, volta a 60): o estoque do
  Bling, o estado no ML e a LI usam o mesmo `INTERVALO_DOS_CANAIS_MS` (`worker-processo.js`), e rodam nessa ordem na volta,
  para a comparação usar um saldo do Bling de segundos antes (com o Bling de hora em hora, uma venda acenderia o "!" à toa).
  `MONITOR_CANAIS_MINUTOS` no `.env` (5 a 1440, padrão 15) muda sem deploy; reiniciar o worker. Os comentários de
  "de hora em hora" acima valem como "a cada rodada".
- **Monitor da LI:** todo anúncio LOJA_INTEGRADA PUBLICADO com `idExterno` e produto Conferido é lido pela MESMA leitura da
  aba Divergências (`lerParaPopupLI`, 6 a 8 GET por produto, 2 s entre produtos; o limite de chamadas ou o token param a
  rodada). Grava `dados.monitorLI = { situacao, ativo, diferentes: [rótulos "diferente" + "Fotos"], estoque, estoqueBling,
  estoqueDiferenteSeguidas, desde, erro, erroEm }` e a `situacaoCanal` (ativo/PAUSADA) só quando muda. Abrir o editor da LI
  (`abrirJanelaLI`) também grava o monitor (`guardarLeituraNoMonitorLI`): resolvido, o "!" apaga na hora. `lerParaPopupLI`
  passou a devolver `estoqueNaLI` (`{ gerenciado, quantidade }`).
- **Ícone da LI:** `alertaDoMonitorLI` (`li/alertaNaLoja.js`, puro) soma ao "!" da assinatura: campo diferente na loja
  (mudado no painel), inativo, na lixeira, não encontrado, duplicado e estoque diferente; o texto vem de
  `textosDoAlertaNaLoja` ("diferente na loja: Nome", "inativo na loja", "estoque na loja 3, no Bling 5").
- **Estoque x Bling:** o ML (`estadoML.estoque` da releitura) e a LI (`monitorLI.estoque`, só com estoque gerenciado)
  comparados com `Produto.blingSaldo` (negativo vira 0; o worker o relê de hora em hora). **O "!" só na 2ª leitura seguida
  com diferença** (`LEITURAS_PARA_DIVERGIR`, `seguidasComDiferenca` em `ml/estadoNoML.js`): o Bling leva minutos para
  repassar uma venda. **O kit montado no editor do ML também compara** (pedido do dono no mesmo dia: todo kit do ML tem o
  kit de composição no Bling, criado pelo Publicar): a rodada lê o saldo do KIT no Bling (`lerSaldosDoBling` pelo
  `composicao.codigo`, casando pelo `blingProdutoId`), não o do produto principal; a dica da coluna Estoque do principal
  deixa o kit de fora. Rise x Bling já era o "!" do Bling (ajuste pendente).
- **Fiscal no "!" (opção 1 do dono, 25/10/2026):** origem e tipo de produção (só o painel da LI os grava) vazios ou
  diferentes na loja entram em `monitorLI.fiscais` (os mesmos avisos da aba Fiscal, `avisosFiscaisLI`) e acendem o "!"
  ("fiscal na loja: Origem (NF-e) sem valor (ajuste no painel da LI)"); a releitura apaga depois da correção no painel.
  Antes ficavam de fora porque o "!" só apagava num Sincronizar, que não os grava. O padrão do Rise é REVENDA: produto
  cadastrado pela API sem o tipo de produção no painel acende. Os 6 anúncios da LI da VPS conferidos em 25/10/2026:
  origem "2" e "Revenda" na loja e no Rise.
- **Coluna Estoque da lista de Produtos:** dica "Bling 5 · Rise 5 · ML 3 · LI 5" (`textoDosEstoquesNosCanais`,
  `src/lib/canaisDeVenda/estoquesNosCanais.js`), só com `dado.estoqueExato`. A tela "Divergências" (lista de todos os "!")
  foi oferecida e o dono não respondeu: não foi feita.
- **Na VPS (25/10/2026):** 6 anúncios publicados na LI e 6 no ML pelo Rise.

### Dados fiscais do ML e os outros anúncios do mesmo SKU (05/11/2026)

- **Dados fiscais** (d3a38bd, NO AR em 05.11.2026.71): o Publicar ganhou a etapa "fiscal" antes de ativar
  (`fiscalNoML.js`/`dadosFiscais.js`: NCM, origem, CSOSN 102 fixo do Simples, kit como um item); recusa produto sem NCM ou
  origem; aba Status com "Dados fiscais" e o botão. `scripts/ml-dados-fiscais.js` ajustou os 67 anúncios do Rise (todos
  faturam). Vazio no Rise não apaga CEST/EAN do ML. O ML liga o SKU fiscal pelo `seller_sku` sozinho.
- **Kit na nota = UM item** (06/11/2026, pedido do dono): de 05 a 06/11 o kit ia como `type` "bundle", e o faturador do ML
  listou as PEÇAS na nota (900808_10: "10 UN 900908 a R$ 3,50"; 192002_10: "20 UN 192002"). Agora `corpoFiscalDoKit` manda
  `single` com o título do anúncio, NCM/origem/CEST da peça de maior valor (`pecaPrincipalDoKit`), custo e peso somados, sem
  EAN; só a peça principal precisa de NCM. O PUT troca o bundle gravado por single. As notas já emitidas ficam (o total é o
  mesmo). Kit de N da mesma peça ganha "NX " no título (o título do kit no Rise é o nome do produto base; o ML põe o "10x" só
  no anúncio), e no kit o título conta na comparação (`plano.kit` → `fiscalIgual(..., { comTitulo })`). Aplicado na VPS em
  06/11/2026 (deploys 06.11.2026.73 e .74): os 14 kits do Rise regravados como "10X NOME..." e os antigos do mesmo SKU juntos.
- **Apto a faturar lido pelo worker, não mais na janela** (11/11/2026, pedido do dono, opção 1): o aviso "o ML ainda não
  marcou o anúncio como apto a faturar" saía no Sincronizar e no Publicar segundos depois de o Rise cadastrar os dados fiscais,
  antes de o ML processar (visto no 190603). Agora a releitura de hora em hora (`relerEstadosML`, rotina `estadoML`, mesma
  rodada) pergunta `/can_invoice/items/{id}` a cada anúncio publicado pelo Rise e grava `publicacao.fatura = { apto,
  naoAptoDesde }` só quando muda (404 = não apto, como o item sem dados fiscais); o apto é relido uma vez por dia (memória do
  processo), o não apto a cada hora. O envio (Publicar, Sincronizar, "Enviar dados fiscais" da aba Status) também grava o que
  leu (`faturaDepoisDoEnvio`: apto limpa na hora, não apto mantém a data antiga). **O "!" do ícone e o item "Não apto a faturar
  no ML desde dd/mm" da aba Divergências (com o link do painel) só vêm depois de 24 h não apto** (`faturaPendente`,
  `HORAS_PARA_AVISAR_FATURA` em `estadoNoML.js`). O log do worker ganhou a linha "faturamento dos anuncios do ML".
- **O "!" fiscal do kit que voltava depois do Sincronizar** (01/12/2026, print do dono no 900204_20: a aba Status dizia
  "Diferente do Rise... o Sincronizar corrige" e o Sincronizar respondia "já estavam no ML"; NO AR em 01.12.2026.160). O título do anúncio
  mora na COLUNA `Anuncio.titulo` (`salvarRascunhoML` o tira do `dados`), e os três leitores do plano fiscal (`anuncioComPlano`,
  `planoFiscalDoSku` e a `conferirFiscal` da releitura) liam `dados.titulo`, que não existe: caíam no nome do produto base,
  enquanto o Sincronizar (`carregarAnuncioML`) mandava o título do anúncio. Só aparecia no kit de título diferente de "Nx +
  nome do produto" (medido na VPS: 43 de 99 kits, 20 com o "!" aceso, todos só de título, nenhum anúncio simples); a comparação
  sem maiúsculas de 22/11 tinha escondido os outros. Agora todo leitor monta o plano pela `planoFiscalDoAnuncio(anuncio)`
  (`fiscalNoML.js`), e o `select` da `relerEstadosML` lê `titulo`. **Leitor novo de anúncio gravado usa essa função, nunca
  `dados.titulo`.** **Sobra:** dois anúncios com o MESMO código de kit e títulos diferentes (o Premium antigo reaproveitado e o
  Clássico novo de 900203_10 a 900207_10) dividem um SKU fiscal só, e um dos dois fica "título diferente" até o antigo sair. No
  `teste:anuncios-ml`, o kit de título próprio; e a asserção "o envio que deu certo apaga o aviso" passou a usar o relógio do
  teste (falhava desde 23/11/2026: o anúncio de teste fica "não apto a faturar" há mais de 24 h pelo relógio de verdade).
- **O "P" do ML que ficava preso no anúncio JÁ PUBLICADO** (01/12/2026, o 120608; "Sim, corrigir" do dono; NO AR em 01.12.2026.162). A
  proposta (`Anuncio.dados.proposta`, o "P" do ícone) só saía no Publicar de anúncio novo (`publicar.js`, `apagarProposta`).
  Desde 24/11/2026 a `fichaNoPublicado` (`propostaDeAnuncio/ml.js`) também a grava no anúncio que já está publicado (o
  reaproveitado recebe a ficha), e o envio dele, a `enviarMudancasML` (`atualizar.js`: o Sincronizar e o Publicar do
  reutilizado), nunca a apagava: o "P" não saía por mais que o dono sincronizasse. Agora o envio que dá certo apaga a proposta
  (junto do carimbo da revisão do reutilizado, ou numa gravação própria); o que falha volta antes e não apaga. Medido na VPS
  antes da correção: só o 120608 preso (proposta às 20:32, enviado às 22:20); o 930204 tinha proposta e ainda não tinha sido
  enviado. Asserção no `teste:anuncios-ml` (falha mantém, sucesso apaga).
- **Título ÚNICO da nota por código de kit** (01/12/2026, pedido do dono: "pode fazer o ajuste do título único na nota"; ele
  decidiu MANTER os 5 Premium antigos de 900203_10 a 900207_10 ao lado do Clássico novo; NO AR em 01.12.2026.161). O cadastro fiscal do ML é
  um por código, e dois anúncios do mesmo código com títulos diferentes trocavam o título da nota a cada Sincronizar e acendiam
  o "!" um do outro. Agora o título da nota do kit é o do anúncio **dono do código** (`donoDoTituloFiscal` em
  `dadosFiscais.js`, regra pura): o criado pelo Rise antes do reaproveitado da conta, o Clássico antes do Premium, e o mais
  antigo; anúncio sem título não conta. Quem aplica é a `tituloDaNotaDoKit` (`fiscalNoML.js`), dentro da
  `planoFiscalDoRascunho(rascunho, { anuncioId })`: concorrem os anúncios do Rise PUBLICADOS e não encerrados com o código e o
  próprio anúncio (pelo `anuncioId`), que pode ainda não estar publicado (o Publicar) e vale pelo título e tipo da tela. O
  Publicar, o Sincronizar e a `planoFiscalDoAnuncio` passam o `anuncioId`; a `planoFiscalDoSku` não passa (só os publicados
  decidem). **Quem monta plano fiscal de kit passa o `anuncioId`**, senão o anúncio em publicação não concorre. Uma consulta a
  mais por plano de kit (cerca de 100 por rodada da releitura). Anúncio de 1 unidade e produto com composição do cadastro não
  mudam.
- **Anúncios antigos com o mesmo SKU** (fora do Rise): `scripts/ml-igualar-antigos.js` (33800e3) iguala preço e vínculo
  fiscal ao anúncio do Rise; rodado em 05/11/2026 (48 antigos, 45 preços). Simula sem `--confirmo`.
- **Popup depois do Publicar** (pedido do dono no mesmo dia): com a publicação feita, a `JanelaPublicarML` lê os outros
  anúncios da conta com o mesmo `seller_sku` (`outrosAnuncios.js`; tira o próprio, os do Rise e os encerrados/inativos) e,
  havendo algum de preço diferente, vira "Outros anúncios deste produto": uma linha por anúncio (título, MLB com link,
  Pausado/Catálogo/Premium/vendas, preço atual → novo), todos marcados, **Manter preços** e **Igualar preço (N)**. Só o
  preço muda (variações recebem o preço em cada uma); o servidor relê e recusa id que não seja outro anúncio do SKU.
  Sucesso no `ConclusaoDoEnvio`; falha por anúncio em vermelho na linha. Sem outro anúncio, a janela fecha como antes.
  Não vale para o "Enviar mudanças" nem para preço mudado no editor depois de publicado. **Nunca visto na tela** (o PC não
  publica): o primeiro Publicar real de produto que já tem anúncio antigo é o teste.

### Anúncios do ML pelo lucro da loja (08/11/2026, SEM deploy)

Oito definições do dono, em plano de 11 tarefas (spec `docs/superpowers/specs/2026-11-08-anuncios-ml-por-lucro-da-loja-design.md`,
plano `docs/superpowers/plans/2026-11-08-anuncios-ml-por-lucro-da-loja.md`), executadas inline na main até `ee1125f`. **Nada foi
ao ar e nenhuma escrita real foi feita no ML ou no Bling.**
- **Preço = lucro da loja** (`faixas.js`, `lucroDaLojaDoRascunho`, `precoPelaFaixaNoML` em `leitura.js`): o preço do ML deixa o
  mesmo lucro em R$ que o produto deixa na loja, com as taxas reais. Botão **"Preço pelo lucro da loja"** na aba Preço
  (`precoPelaFaixaMLAcao`; o valor entra no campo e continua editável). Kit: lucro da loja × quantidade; a linha "Preço no ML
  (UN)" mostra o lucro por unidade. O "!" `precoDaLoja` só acende quando o dono muda o preço da loja (nada vai ao ML sozinho).
- **Faixas e variantes** (`VARIANTES`; **redefinido pelo dono em 08/11/2026 à noite**): abaixo de R$ 72 só o Clássico SEM frete
  (o com frete grátis saiu); de R$ 72 a 78,99, UM anúncio Clássico com frete grátis a R$ 79; de R$ 79 em diante, um. Premium
  nunca é criado sozinho. O popup de anúncios do produto mostra a
  linha **"Faltam"** e **Criar** a variante que falta (`variantes.js`: `clonarVarianteML`). Só produto NOVO entra na regra.
- **Reaproveitar** (`reaproveitar.js`, `JanelaReaproveitarML.jsx`): "Criar novo" num produto sem anúncio no Rise lista antes os
  anúncios que a conta já tem com o mesmo `seller_sku` (ordenável; janela `max-w-5xl` nessa fase); **Reaproveitar** traz o
  anúncio como PUBLICADO sem escrever no ML (abre com `reaproveitado`, o preço da loja aceso e o atacado DESLIGADO). O "Enviar
  mudanças" ganhou a parte **`titulo`** (só no reaproveitado; com vendas o ML não muda, avisa e registra) e a pergunta "Mover o
  vínculo do Bling?" por anúncio (`moverVinculoParaRiseML` em `bling.js`: ML_4h `203593931` → Rise_ML `206326819`, cria antes de
  apagar, apaga também o registro antigo em `/anuncios`, idempotente).
- **Kits do código na conta (pedido do dono em 09/11/2026, Opção 1):** o 910207 tinha o kit "20x" (MLB4074041587, código
  `910207_20`, 10 vendas) e a proposta não achou: a busca do ML por `seller_sku` só devolve o código EXATO, a leitura do kit pulava
  a conta e o Reaproveitar recusava outro código. Agora `anunciosDoSkuNaConta(ml, sku, { titulo })` busca o código, os códigos de
  kit `{sku}_{N}` das quantidades usuais (`QUANTIDADES_DE_KIT`: 2 a 100) e a pesquisa `q` pelo nome (para a quantidade fora da
  lista; só soma, falha ignorada), e guarda só o item cujo código (`codigoDoItem`: `seller_custom_field` ou o atributo
  SELLER_SKU) é o do produto ou `{sku}_{N}` (`kitDoCodigo`). Cada candidato traz `kit` (N ou null): o popup mostra o selo "Kit
  de N", o "Faltam" não conta o kit como a variante de 1 unidade, e a proposta do ML (1 unidade e kit, roteiro ML **v11**, regra
  "e)") lista os kits com "(kit de N)" na variante. O **Reaproveitar aceita o kit**: vira o Kit de N do produto base (composição
  `{ itens: [{ produtoId, quantidade: N }], codigo: "{sku}_{N}" }`, etapas do kit feitas, atacado desligado), e o "Mover" do Bling
  usa o código do kit. Custo: até 17 buscas a mais no ML por leitura. Usado de verdade em 09/11/2026: o kit 20x do 910207.
- **Anúncios antigos fora do Rise (pedido do dono em 09/11/2026):** "verifique os produtos que já foram validados, se os mesmos
  têm anúncios já no ML; caso tenha anúncios antigos deve ligar ! para eu possa reaproveitar os mesmos, pois na regra do ML não
  pode ter anúncios duplicados". Varredura provisória, sem rotina no worker (decisão do dono): o botão **"Verificar anúncios
  antigos"** no topo da lista do ML (acesso `editar`, `verificarAnunciosAntigosMLAcao`) lê a conta INTEIRA (`search_type=scan` +
  `/items/bulk` de 20 em 20; ~60 chamadas, ~1 min; medido no PC: 1.080 anúncios) e `casarAnunciosDaConta` (puro, em
  `canaisDeVenda/ml/anunciosAntigos.js`) guarda os não encerrados que o Rise não tem cujo código é o SKU de um produto
  **Conferido** (kit 1) ou `{sku}_{N}` (kit N, qualquer N >= 2). Tabela `AnuncioForaDoRiseML` (migration `20261109d`), trocada
  inteira a cada verificação; falha no meio não mexe nela. O ícone do ML na lista de Produtos acende o "!" com "N anúncios na
  conta fora do Rise" (`estadoDoIconeML(anuncios, { foraDoRise })`, o campo só existe quando há), também no "não anunciar" (o
  texto vai junto), e o filtro "!" acha (o `temSeloDeAviso` passou a usar `temProblemaNoIconeML`, que antes era uma cópia sem o
  "reutilizado"). O Reaproveitar apaga a linha do MLB na hora, e o popup do produto, que lê a conta AO VIVO, acerta as linhas
  daquele produto (`sincronizarForaDoRiseDoProduto`: o anúncio excluído no ML sai, o novo entra, e a lista de Produtos é
  revalidada; antes o "!" ficava até a próxima verificação, caso do 100110). No popup do produto, a lista ao vivo "Na conta do Mercado Livre,
  fora do Rise" marca **Duplicado** (`marcarDuplicados`) quando o Rise já tem a variante (o mesmo kit N, ou o mesmo tipo e frete;
  rascunho conta, encerrado não). Código fora do padrão `{sku}_{N}` (o 900808_10 do 900908) não é achado. **Anúncio antigo só
  com o código do vendedor** (09/11/2026, o MLB5298650152 do 100202, achado pela verificação e ausente do popup): a busca
  `seller_sku=` não acha o item que tem só o `seller_custom_field` (sem o atributo SELLER_SKU); `anunciosDoSkuNaConta` também
  busca `sku=` (o código do vendedor), e o popup completa a leitura ao vivo com as linhas gravadas pela verificação
  (`completarComLinhasGravadas`: cada uma é relida no ML e só volta se não está encerrada nem é do Rise). Desenho em
  `docs/superpowers/specs/2026-11-09-anuncios-antigos-ml-design.md`. O teste guarda e devolve as linhas dos produtos reais (a
  verificação troca a tabela inteira).
- **Preço e vendas em cada linha do popup do produto (pedido do dono em 09/11/2026):** as linhas do Rise mostram o preço e as
  vendas (`vendidos` em `linhaDoAnuncio`: o `estadoML.vendidos` da releitura de hora em hora; o reaproveitado ainda não relido
  usa `reaproveitado.vendidos`, gravado no Reaproveitar), e as de fora do Rise ganharam as vendas. Sem o dado, nada aparece.
- **Kit basta no "Faltam" (pedido do dono em 09/11/2026: "Sim, kit basta"):** o produto com kit ativo, no Rise (`codigo` !=
  `sku`, não encerrado) ou na conta (`kit`), não pede mais o anúncio de 1 unidade: `variantesDoProduto` devolve `faltam: []`. O
  kit continua sem virar variante existente e sem puxar a faixa (o `naConta` agora chega com os kits e eles são separados lá
  dentro). Caso: o 900907 e o 192002, só com kits de 10, mostravam "Faltam: Clássico sem frete".
- **A pergunta "Mover o vínculo do Bling?" vem ANTES do envio (pedido do dono em 09/11/2026: "no momento que eu publico um
  anuncio reutilizavel ele finaliza e ja fecha, nem chega mostrar a opçao de mover"):** com a lista de Produtos filtrada pelo
  "!", o Publicar do reutilizado tirava o "!", a linha sumia e levava o popup antes da pergunta (o 192002 ficou com o vínculo
  na ML_4h). Agora o `pedirEnvio` do `EditorAnuncioML` pergunta primeiro quando o reaproveitado ainda não foi movido, e a
  resposta (`moverEscolhido`) vai no mesmo `enviarMudancas`; "Agora não" segue sem mover, clicar fora cancela, e a pergunta
  não volta depois do envio (`respondeuBling`). Conferido na tela do PC com um reaproveitado de teste (nada enviado).
  **E a lista de Produtos só se atualiza quando o popup do ML fecha** (pedido do dono no mesmo dia: "a tela dos passos não vai
  mais fechar sozinha?"): as ações do ML (`acoes.js`: `revalidando`, publicar, enviar mudanças, excluir, catálogo visto e a
  leitura da conta) não revalidam mais `/produtos`; o `LinhaProduto` faz `router.refresh()` ao fechar o popup. Conferido no PC:
  a contagem "fora do Rise" da linha mudou só depois de fechar.
- **O Mover do kit reaproveitado cria o kit no Bling quando ele falta (09/11/2026):** o Mover do 100219_5 (MLB5310914312) parou
  em "O produto 100219_5 não está entre os produtos ativos do Bling": o kit reaproveitado tem a etapa `kit_bling` marcada como
  feita e nunca passou por ela. Agora `moverVinculoParaRiseML(..., { kit: { itens, envio, principal } })` cria o kit (N x as peças,
  `criarKitNoBling`, como o Publicar) antes de ligar o anúncio na Rise_ML; no `somenteLer` só avisa (`criarKit`); sem a peça no
  Bling recusa sem escrever. O `atualizar.js` passa o kit (com `fiscalDoPrincipal`, agora exportada do `publicar.js`) e grava
  `blingKitId` e `composicao.blingProdutoId`. Enquanto o kit não existia, as vendas do anúncio antigo com o código 100219_5 não
  tinham produto no Bling.
- **Publicar do reutilizado = anúncio novo (pedido do dono em 09/11/2026: "quero que mova todos os dados da tela do ML para o
  anuncio reaproveitado, inclusive dados fiscais e estoque do bling. nao precisa perguntar se deseja mover para bling, todo
  produto reaproveitado ja muda para o Rise_ml no bling, mas eu ainda devo clicar para publicar, nunca fechar popup
  automaticamente"):** o `enviarMudancasML` do anúncio ainda "Reutilizado" manda TODAS as partes da tela que ele tem
  (`PARTES_DA_TELA`: descrição, fotos, peso e medidas, preço, ficha, prazo; título, preço da loja e atacado pelas regras deles),
  depois os dados fiscais (`garantirFiscalNoML` com `planoFiscalDoRascunho`, etapa "fiscal"), o estoque do Rise no ML (`PUT
  available_quantity`, no kit o estoque ÷ N, etapa "estoque") e o Bling na Rise_ML **sem pergunta** (sempre que
  `blingMovidoEm` falta, em qualquer envio; o `moverBling` e o `pedeBling` saíram), e só então carimba a revisão. Falha em
  qualquer passo para ali e mantém o "!". O caso: o 170107_5 reaproveitado tinha estoque 19 no ML contra 1 no Bling e o ML não
  tinha os dados fiscais do SKU. As etapas novas aparecem no popup só no Publicar do reutilizado (`etapasDoEnvioML({
  comReutilizado })`). Para os reaproveitados publicados antes: `reaproveitados-acertar.mjs` (scratchpad, `APLICAR=1`).
- **Todo envio manda tudo ("Mandar tudo sempre", dono em 09/11/2026: "Haviamos combinado de sempre atualizar tudo ao
  publicar", ao ver a ficha do 900309 diferente no ML):** o que valia só para o Publicar do reutilizado (acima) passou a valer
  para TODO "Sincronizar com o ML": as `PARTES_DA_TELA` que o anúncio tem mais as do "!", os dados fiscais e o estoque, sempre
  (as etapas "fiscal" e "estoque" estão sempre no popup; `comReutilizado` ficou sem efeito). Só o Bling (uma vez) e o carimbo
  da revisão continuam só do reutilizado. Antes, o envio mandava só as partes com "!" (Rise × impressão), e o que o ML mudava do
  lado dele nunca voltava. As fotos que já estão no ML não sobem de novo (`publicacao.fotos`); só a lista vai num PUT.
- **Aviso de regra do ML na ficha e no pacote vira falha** (`atributosQueOMLTroca` em `atualizar.js`): medido no MLB5340689634
  (900309), o `PUT attributes` com UNITS_PER_PACK 25 responde **200** com `warnings[].code`
  "update.item.attribute.business_conditional.value_name" ("Attribute [UNITS_PER_PACK] ... values [(null,25)] should be
  [(null,1)]"): o ML grava e depois troca sozinho pelo valor dele (o 25 do Publicar das 06:51 virou 1 às 07:07). Com Formato de
  venda "Unidade" a quantidade tem de ser 1. O envio agora para na parte com "o Rise mandou 25 e o ML exige 1"; o ML falso
  simula com `regrasDeAtributo`.
  **O ML avisa sobre o anúncio INTEIRO em qualquer PUT de atributos**: o envio do peso e medidas do 900309 parou com o aviso
  do UNITS_PER_PACK, que ele não manda. Só conta o aviso de atributo que o próprio envio levou (`atributosQueOMLTroca(resposta,
  enviados)`).
- **"Reutilizado" até o Publicar (pedido do dono em 09/11/2026, Opção 1):** "sempre que é reutilizado um anuncio ele ja fica
  marcado publicado, mas ele deveria ficar apenas publicado apos a minha revisao e publicacao. Antes disso deveria ficar apenas com
  a tag Reutilizado. e se tem anuncio reutilizado e ainda nao pressionei o publicar deve ficar com !". No banco o anúncio
  continua **PUBLICADO** (estoque, monitor, excluir e releitura seguem iguais, porque ele já está no ML) e ganha
  `publicacao.reaproveitado.revisadoEm` (o Reaproveitar grava `null`; os reaproveitados de antes da regra não têm a chave e
  também ficam pendentes). Regra pura `reutilizadoPendente(publicacao)` e selo `REUTILIZADO` (âmbar) em `rotulos.js`:
  `seloDoAnuncioML` (lista do ML e popup do produto; a linha traz `reutilizado`, `linhaDoAnuncio`) e o editor mostram
  "Reutilizado"; o ícone do ML **não fica verde** só por ele e acende o "!" com "reutilizado da conta, esperando a sua revisão"
  (`estadoDoIconeML().reutilizado`, `temProblemaNoIconeML`, os motivos, o filtro "!" de Produtos). No editor o "Sincronizar com o
  ML" vira **Publicar** ("Publicando..."), com a faixa âmbar "Reutilizado da conta: revise e clique em Publicar." e um item só na
  aba Divergências (`divergencias.js`). O Publicar é o mesmo Enviar mudanças: o envio que **dá certo** carimba `revisadoEm`
  (`atualizar.js`, antes da pergunta do Bling, que não segura a revisão; o Mover leva o objeto carimbado). Falha não carimba.
  Conferido no PC com um produto de teste e um ML falso (lista, popup, editor, Divergências e Status); o Publicar real não.
- **Preços de atacado** (`atacado.js`, `AtacadoDoML.jsx`): o anúncio novo COM FRETE GRÁTIS nasce com 2/5/10/20 ligados e o % vazio (sem frete grátis e no kit, desligado: ver "Quem tem atacado", 09/11/2026); o % vem da
  recomendação do ML (`POST /prices-per-quantity/v1/recommendations`), nunca abaixo dela. O Publicar ganhou a etapa **`atacado`**
  entre `ativar` e `gravar`: a falha NÃO derruba a publicação (aviso, etapa feita, `publicacao.atacado.erro`, "!" aceso). O
  envio grava com `POST /items/{id}/prices/price-per-quantity` e o header `X-Version` (409 relê e tenta uma vez) e lê de volta
  (`GET /items/{id}/prices` com `show-all-prices`). **Os % que o ML gravou voltam para o rascunho** (senão rascunho e impressão
  nunca seriam iguais). Parte **`atacado`** em `PARTES_DO_ANUNCIO` (a última: a recomendação depende do preço), botão
  "Recomendação do ML" no anúncio já publicado, validação "As faixas de atacado precisam de quantidades diferentes e desconto
  crescente." (só % que cai e quantidade repetida). `mlPost(caminho, corpo, { headers })` e `mlGet(..., { comHeaders })`.
- **Pedidos do dono na noite de 08/11/2026:** (1) a proposta do ML (`gravarPropostaML`, `precoDaPropostaML`) sai sempre com a
  variante pela faixa: preço sem frete abaixo de R$ 72 = Clássico sem frete; de 72 a 78,99 sobe para R$ 79 com frete grátis
  (aviso com o lucro a 79); de 79 em diante, frete grátis; o rascunho grava o frete grátis da variante (`rascunhoDaVariante`).
  (2) Os anúncios do código que a conta do ML já tem FORA do Rise aparecem no popup do produto em âmbar ("Na conta do Mercado
  Livre, fora do Rise", com Reaproveitar), lidos a cada carga da lista (`anunciosDoSkuMLAcao`, só GET), contam nas variantes
  (`variantesDoProduto({ naConta })`, o "Faltam" não pede o que já está no ar) e seguram o popup na lista mesmo com um anúncio
  só no Rise; a proposta avisa no topo com MLB, tipo, frete, preço, vendas e estado e devolve `anunciosNaConta`. Visto na tela
  do PC no 100101 (3 anúncios da conta listados).
- **Premium e a IA pelo MCP (08/11/2026, noite, "pode seguir dessa forma"):** a partir de R$ 150 no ML o produto tem DOIS
  anúncios, Clássico + frete grátis e Premium + frete grátis (`LIMITE_DO_PREMIUM`; `variantesDoProduto` usa o MAIOR entre o
  preço da loja e o dos Clássicos já feitos). A proposta grava o Premium junto (rascunho Premium do produto, preço do mesmo lucro)
  e não cria outro Clássico quando a variante já está publicada no Rise. As regras em texto moram em `REGRAS_DAS_VARIANTES`
  (`faixas.js`): a bolha "i" do título do popup "Anúncios do Mercado Livre" e o roteiro da IA leem a mesma lista. As linhas do
  popup mostram a variante ("Clássico + frete grátis", `ROTULO_DA_VARIANTE`). **IA pelo MCP:** `lerParaPropostaML` traz
  `anunciosNaConta`, `anunciosNoRise` e `regrasDasVariantes`; a ferramenta nova `reaproveitarAnuncioML(sku, itemId)` traz o
  anúncio da conta para o Rise (só banco); o roteiro v10 manda conferir e reaproveitar ANTES de gravar a proposta e não gravar
  quando todas as variantes já existem. A bolha e as linhas foram vistas na tela do PC (100101).
- **Medido só em leitura na VPS (08/11/2026):** a versão do item NÃO vem no corpo, vem no header `x-version` de
  `GET /items/{id}/prices`; a recomendação responde 200 também em item pausado; o validador não acusou segundo anúncio do mesmo
  vendedor no mesmo catálogo (inconclusivo: o 1º Publicar real da 2ª variante é o teste).
- **Correção de 08/11/2026 (o dono viu as 4 faixas com desconto 0 no 120920):** a RECOMENDAÇÃO real vem em
  `recommendations[].discount.percentage` (e não num campo plano) e a LEITURA de volta traz as faixas dentro de `prices[]` (entrada
  com `min_purchase_unit` e `user_type_business`, `amount` já com o desconto, sem `price_per_quantity`); o código e o ML falso
  tinham um formato inventado, então todo desconto virava 0, o envio mandava lista vazia e dava "ok". Agora `lerRecomendacaoDeAtacado`
  e `faixasLidas` leem o formato real, o ML falso o imita, e o envio FALHA em voz alta quando nenhuma faixa tem desconto ou quando a
  leitura não mostra as faixas. Anúncio que já gravou 0%: use "Recomendação do ML", salve e sincronize.
- **Medido em 09/11/2026 (kit de 5 do 120920):** o PRIMEIRO envio real de atacado deu certo pelo botão "Recomendação do ML" + Sincronizar
  (Premium MLB7961930376 4,68/8,05/9,38/10,06%; Clássico MLB5530057065 4,85/8,34/9,72/10,42%, conferidos no `GET /items/{id}/prices`). No
  Publicar do Premium a sugestão veio VAZIA (o item tinha acabado de ser criado) e estava lá menos de 1 minuto depois. Anúncio SEM frete
  grátis nunca recebe sugestão: a recomendação responde **HTTP 204, sem corpo** (medido nos de R$ 27,20 e R$ 37,90), porque ela é a
  economia de frete do vendedor repassada (no kit, 4,85% = R$ 8,24 por unidade ≈ os R$ 8,23 de frete economizados em 2 unidades).
- **Pedidos do dono em 09/11/2026 (f950280):** (1) **o Publicar espera a sugestão na etapa `atacado`** quando o anúncio tem frete grátis:
  relê a cada 10 s até 90 s (`ESPERA_DA_SUGESTAO_MS`, `INTERVALO_DA_SUGESTAO_MS`, `enviarAtacadoML(..., { esperaMs, aoEsperar })`), e o popup
  de etapas mostra "aguardando a sugestão do ML (20 s de 90 s)" (`progresso.andando(id, detalhe)`); sem sugestão no fim, ou sem frete grátis
  (não espera), a etapa fica **em vermelho**, a publicação termina (o anúncio já está no ar) e o recado âmbar do fim diz o caminho a mão
  (`avisoDoAtacado`; `etapasComOResultado` mantém a etapa que falhou num envio que deu certo). Antes o aviso se perdia: a janela fechava
  sozinha no sucesso. (2) **O popup "Anúncios do Mercado Livre"** mostra o **"!"** na linha do anúncio com problema, com o motivo ao passar
  o mouse (`anunciosMLDoProduto` devolve `alerta`; `temProblemaNoIconeML` e `motivosDoProblemaML` em `icone.js`, a mesma regra do ícone da
  lista, agora com nome para título, preço da loja, prazo e atacado) e as linhas em **ordem fixa**: Clássico sem frete, Premium sem frete,
  Clássico com frete, Premium com frete, depois os kits do menor ao maior (`ordenarAnunciosDoProduto` em `faixas.js`). (3) **Botão
  "Voltar"** no rodapé do editor aberto pelo popup com mais de um anúncio (`aoVoltar`): com alteração não salva pergunta "Salvar antes de
  voltar?" (Cancelar / Salvar e voltar / Voltar sem salvar). Visto na tela do PC num produto de teste (ordem, "!" com o motivo, Voltar e a
  pergunta); o popup de etapas esperando a sugestão só foi testado pelo `teste:anuncios-ml`.
- **NÃO visto / nunca medido:** o Mover do Bling com dado real (o Reaproveitar foi usado de verdade em 09/11/2026, MLB5422680858 do 120920); o Salvar do anúncio PRESO não leva o
  atacado; anúncio antigo que já tinha atacado no ML (ex.: 220204) abre desligado e o 1º Enviar com ele ligado sobrescreve as faixas.
- Conferido na tela do PC (ZZ-TESTE-BLING, nada salvo): lista Reaproveitar, cartão de atacado (ligado, % digitado calcula o preço,
  % que cai mostra a mensagem, desligado deixa só o título).
- **Quem tem atacado (dono, 09/11/2026), REGRA DE TODA SESSÃO:**
  - **Kit no ML (todo anúncio com `composicao`) NUNCA tem atacado.** O dono viu o kit de 2 do 940502 no ar com "2 unidades R$ 75,57/un.":
    a "unidade" do ML é o kit inteiro, o cliente lia R$ 75 por peça, e o kit já é a oferta por quantidade. `atacadoPermitido(rascunho)` em
    `atacado.js`: o rascunho do kit LÊ desligado (`rascunhoDoAnuncio`), o Salvar (rascunho e publicado) grava desligado, o kit novo e o
    "Kit de N" ligado no editor nascem desligados (`rascunhoInicial`, `aplicarComposicao`), o Publicar não manda faixa e o interruptor do
    cartão trava com o motivo no `title`. O kit no ar com faixas (publicado antes) acende o "!" do atacado e o Enviar manda a lista vazia.
  - **Sem frete grátis o atacado NASCE DESLIGADO** ("quando não tem frete grátis já nascer desligado"; as propostas dos solenoides saíram
    ligadas sem frete e o Publicar dava erro). O rascunho novo nasce desligado (era ligado de 08/11 a 09/11/2026) e `rascunhoDaVariante`
    (`faixas.js`, usada pela proposta do ML e pelo "Faltam") liga as 4 faixas só na variante com frete grátis, mantendo as que o dono já
    tinha, e desliga na sem frete. O dono ainda pode ligar à mão num anúncio sem frete (o cartão não trava).
  - **Feito na VPS no mesmo dia, por script (só a parte atacado, nada mais enviado):** 8 kits publicados com faixas no ML (120919_5 x2,
    940502_2, 120920_5 x2, 940503_2, 120921_5 x2) receberam a lista vazia e a leitura de volta confirmou "nenhuma"; os 24 anúncios de kit
    ficaram desligados no Rise. O único anúncio sem frete grátis ainda ligado é o 940503 de 1 unidade (MLB7962287982, ativo), que o ML
    ACEITOU com faixas 1,28/6,17/10,6/12,85% (então o ML pode sugerir sem frete grátis, ao contrário do 204 medido no 120920): ficou como
    está, decisão do dono.

### Reclamações do Mercado Livre e a venda "Em mediação" (20/11/2026, NO AR em 20.11.2026.132)

Pedido do dono (Opção 1) ao ver uma venda com arrependimento (pacote 2000015969835717 = pedido 2000019457313352) que o Rise
mostrava "Entregue" com lucro fechado: acompanhar as reclamações, tirar a venda do faturamento e do lucro e contar quantas são
por arrependimento (não afeta a reputação) e quantas por problema no produto (afeta).
- **API (medida na conta em 20/11/2026, só GET):** `GET /post-purchase/v1/claims/search?status=opened|closed` (exige um filtro;
  `players.*` é recusado), `/claims/reasons/{reason_id}` (`name`, `detail`, `flow`), `/claims/{id}/affects-reputation`
  (`affected`/`not_affected`; 403 em algumas antigas) e `/packs/{id}` (o número que o painel do ML mostra na venda é o do
  PACOTE; o pedido está em `orders[]`). A reclamação é de um pedido (`resource: order`) ou de um envio (`shipment` → `order_id`).
- **Tabela `ReclamacaoML`** (migration `20261120c_reclamacoes_ml`) e `PedidoDeVenda.emMediacao`. Rotina **`reclamacoesML`** do
  worker a cada 15 min (`lib/pedidos/reclamacoesML.js`, linha própria na Saúde): lê as abertas, as fechadas novas e a que
  estava aberta no Rise; grava grupo do motivo (`grupoDoMotivo` em `reclamacoesTextos.js`: ARREPENDIMENTO, PRODUTO, ENTREGA,
  VENDEDOR, OUTRO) e se afeta a reputação; liga a reclamação ao pedido do Rise (também depois, se o pedido chegar depois).
- **Pedido com reclamação ABERTA:** situação nova **"Em mediação"** (depois de cancelado e devolvido na ordem; filtro e linha
  conferidos nas 144 combinações), aviso `emMediacao` grave, lucro não fecha (mesmo com a leitura de 5 min) e a venda fica
  **fora do faturamento e do lucro** (`foraDoFaturamento` em `status.js`): "Lucro no período", caixinhas por canal, resumo das
  20h do Telegram e o `relatorioDeVendas` do MCP. Fechada a mediação, o pedido volta a contar (ou vira devolvido/cancelado pela
  leitura do pedido). Aviso novo no Telegram **"Reclamação aberta no Mercado Livre"** (tipo `reclamacaoML`, já marcado por herdar o
  padrão), uma vez por reclamação aberta nos últimos 3 dias.
- **Tela `/pedidos/reclamacoes`** (botão "Reclamações" no cabeçalho de Vendas): quadro motivo × reputação (cada número filtra a
  lista), períodos 30/90 dias, 12 meses e tudo, lista com cabeçalho que ordena e o padrão de 100 por página.
- **Medido no PC (primeira carga, 162 s):** 346 reclamações na conta desde 2018; nos últimos 12 meses 80 (46 arrependimento, 11
  produto, 9 entrega, 5 loja, 9 outro), **1 que afeta a reputação** ("Diferente do anúncio") e 2 abertas.
- **Nota fiscal:** a NF-e de venda entregue não se cancela (prazo curto e a mercadoria circulou); o certo é a nota de devolução
  na chegada do produto. O aviso antigo `nfACancelar` mudou de texto em 20/11/2026 (ver "Nota de devolução", abaixo).
- **Não visto:** o pedido do Rise virando "Em mediação" com dado real (o PC não tem a venda; na VPS a primeira volta da rotina
  liga) e o aviso no celular. Testes no `teste:pedidos` (bloco "Reclamações do ML").

### Métricas de faturamento em Vendas (25/11/2026, SEM deploy)

Pedido do dono: o botão "Mostrar resumo" das caixinhas de Vendas foi para a esquerda com o nome **"Métricas de faturamento"** e,
aberto, tem o período PRÓPRIO: **"Mês anterior"**, **"Mês atual"** e duas datas; ao abrir, nasce sempre no mês atual (do dia 1
até hoje). Os números vêm da ação `metricasDeFaturamentoAcao` (`src/app/pedidos/acoes.js`: `tela.pedidos` ver, o lucro só com
`dado.custo`) e **não seguem mais os outros filtros da lista** (até ali as caixinhas seguiam busca, status e datas da lista, e a
página calculava o resumo a cada carga; agora só quando o painel abre). Datas em `src/lib/pedidos/periodoDasMetricas.js`
(`periodoDoMes`, `diasDoPeriodo` com o futuro cortado em hoje, `conferirPeriodo` com teto de 1 ano), testadas no `teste:pedidos`.
Visto no PC: abre em 01/11 a 25/11 e o Mês anterior mostra 01/10 a 31/10 (vazio: o PC só tem pedidos desde 01/11).

**Cartão MercadoLíder (03/12/2026, pedido do dono, SEM deploy; migration `20261203_meta_mercado_lider`):** abre no botão **"Reputação"**, ao lado de "Métricas de faturamento" (era um cartão na
grade delas na 1ª versão do mesmo dia), com a janela da META (3 meses) e não o período das métricas. Faturamento (sem frete e sem
as canceladas) e vendas lidos no ML pelo `/orders/search` (o Rise só tem pedidos desde 01/11/2026, então não servem para 3
meses), reputação (nível, MercadoLíder e as taxas de reclamações, cancelamentos e atrasos de 60 dias) pelo `/users/me`, e a
previsão pelo ritmo dos últimos 30 dias (`preverMeta`: o 1º dia em que a janela fecha a meta, ou "não chega" com o R$ por mês
que fecha). **A meta é digitada** (engrenagem, ação `acao.pedidos.metaMercadoLider`; `ConfigCanal.mercadoLider`): medido em
03/12/2026, a API do ML não informa a meta nem o "quanto falta" (`/users/{id}/reputation`, `/mercadolider`, `/power_seller` e
`/sites/MLB/power_seller_levels` dão 404). Padrão R$37.000 e 230 vendas em 3 meses, limites 1% / 0,5% / 6% (números de sites,
não oficiais). Só lê o ML (GET), com a leitura guardada 10 min. Regras em `src/lib/pedidos/mercadoLider.js` (testadas no
`teste:pedidos`), leitura em `mercadoLiderML.js`, tela em `CartaoMercadoLider.jsx`. Visto no PC em 03/12/2026: R$29.003,40 de
R$37.000, 374 de 230 vendas, cancelamentos 0,63% em vermelho, "não chega neste ritmo · R$12.333,33 por mês".

### Escrita do dia a dia pelo MCP (26/11/2026, NO AR em 26.11.2026.152)

**Deploy 26.11.2026.152 (commit `48e771a`), "1" do dono.** Primeiro uso, no mesmo dia, pelas mesmas funções rodadas por script na
VPS (o conector do Claude Code guardava a lista antiga de 80 ferramentas): cliente Andrelina Paula de Azevedo Ferreira
cadastrado, proposta **2039** (999906 a R$100 com 30% = R$70) aprovada e pedido de venda **27516123587** no Bling, com o contato
18543618029 criado lá.

Pedido do dono: "Análise e veja quais ferramentas mcp precisamos criar ... Para criamos tudo de 1 vez"; escolheu os 6 grupos
e "Quero que implementar tudo direto". 15 ferramentas que gravam e 2 de leitura, todas em `src/lib/mcp/`, pelas MESMAS
funções das telas e com o MESMO acesso (`pode()` do login):

- **Dois passos na mesma ferramenta** (`doisPassos.js`, Opção A): sem `confirmo` devolve a prévia (`previa: true`, nada
  gravado); com `confirmo: true` e os mesmos dados, grava. As que escrevem no Bling pedem também o que a pessoa viu:
  `totalConfirmado` no pedido de venda da proposta e `saldoVisto` no ajuste de estoque (mudou entre os passos = recusa).
- **Clientes** (`clientesEscrita.js`): `cadastrarCliente` (nome e CPF/CNPJ obrigatórios, telefone, e-mail, observações;
  só no Rise) e `editarCliente` (nome, telefone, e-mail, observações; o documento não muda por aqui).
- **Propostas** (`propostasParaClienteEscrita.js`): `gravarPropostaParaCliente` (nova ou aberta; itens pelo código com
  preço e desconto % por item; CPF/CNPJ fora do Rise vira cliente pela regra da proposta, que procura no Bling e cadastra
  no Rise e no Bling), `mudarSituacaoDaProposta` e `gerarPedidoDeVendaDaProposta` (Bling, com os impedimentos da tela).
- **Pedidos de venda** (`pedidosDeVendaEscrita.js`): `marcarPedidoEmSeparacao`, `vincularClienteAoPedido` e
  `marcarNotaDeDevolucaoEmitida` (só registra a nota; nada vai ao canal).
- **Produto** (`produtoRapido.js`): `alterarPrecoDeVenda`, `alterarLocalizacao` e `ajustarEstoque` (lê o saldo no Bling,
  grava e manda ao Bling, como o popup).
- **Licenças** (`licencas.js`): `listarLicencasDeSoftware` (leitura) e `registrarLicencaDoCliente` (o "+ Cliente").
- **Produção** (`producao.js`): `listarOrdensDeProducao` (leitura), `criarOrdemDeProducao` (só Rise),
  `darBaixaNaOrdemDeProducao` e `concluirOrdemDeProducao` (Bling). Cancelar fica na tela.
- As que gravam entram em `PROPOSTAS` do `servidor.js` (sem o lembrete de anotar); a INSTRUCOES ganhou a linha dos dois
  passos e o caminho da venda direta (cliente, proposta, aprovar, pedido). 37 asserções no `teste:mcp`; o que lê ou
  escreve no Bling só é testado até antes dele (ajuste de estoque, baixa e conclusão nunca rodaram de verdade pelo MCP).

### Produto que é Serviço (25/11/2026, NO AR em 26.11.2026.151)

Pedido do dono (Opção 2, ao registrar o serviço de configuração do LightBurn da cliente Andrelina): o Rise não tem "pedido de
serviço"; o serviço vai como item comum do pedido de venda (Proposta → pedido no Bling → Vendas), e o **produto** é que diz que é
serviço. `Produto.servico` (migration `20261125b_produto_servico`, que já marca o **999906**), chave **"Serviço"** ao lado da
Situação no cadastro (Sim/Não, com a bolha). Com ela: o item **não entra no "Aguardando peças"** (`necessidadeDoPedido` em
`lib/pedidos/pecas.js` pula, então também não reserva estoque de ninguém). **Lucro do serviço (2ª leva, mesmo dia):** o
`custoCongeladoDoProduto` dá ao serviço o custo dele ou **0** (mão de obra da casa) com `custoOrigem` **"servico"**, gravado no
item; `parcelasDaEstimativa`/`parcelasDoReal` (`ehServico` em `lib/pedidos/lucro.js`) **não cobram o imposto padrão** da linha
de serviço, porque o dono decidiu que **por enquanto todo serviço sai sem NF** ("futuramente pensamos sobre a NF"; o ISS de
Caxias para o item 1.07 é 2% fora do Simples e, no Simples, vai no DAS pelo Anexo III, o dono estimou ~10%). Nas **Métricas de
faturamento** a caixinha **Geral** mostra **"Lucro produtos"** (o lucro, o markup e o lucro médio sem a parte dos serviços; o
pedido só de serviço sai do divisor) e, na última linha, **"Serviços R$70,00 (Lucro R$70,00)"** (`resumoDosCanais().servicos`);
os canais continuam com o lucro inteiro. Não muda: o tipo do
produto no Bling (o 999906 lá é produto com estoque ~986), a nota fiscal (serviço costuma ser NFS-e, conferir com o contador) e as
licenças 999908/999911, que ficaram como produto. Teste no `teste:pedidos`.

### Nota de devolução do Mercado Livre (20/11/2026, SEM deploy)

Pedido do dono: o imposto da venda devolvida (6% de R$ 1.000 = R$ 60) volta pela **nota de devolução**, que abate a receita do
mês da devolução (Simples, Resolução CGSN 140/2018 art. 17); a NF de venda não se cancela depois que a mercadoria circulou (168 h
no RS e só sem circulação). Ele escolheu "Opção 1, mas quero gerar a nf de devolução assim que o cliente postar o produto (Mostrar !
nesse momento), pois muitos produtos nunca chegam".
- **A API do ML NÃO emite a nota de devolução** (a única emissão é `POST /users/{id}/invoices/orders`, de venda) **nem a mostra**:
  `/users/{id}/invoices/shipments/{envio de volta}` deu 404 nas 18 devoluções medidas. O operador emite no faturador do ML
  (`LINK_DO_FATURADOR_ML`) e marca no Rise. A Opção 2 (emitir pelo Bling) ficou de fora.
- **Medido em 20/11/2026 (só GET):** `/post-purchase/v2/claims/{id}/returns` traz `status` (pending, label_generated, **shipped** =
  o cliente postou e o ML devolve o dinheiro ao cliente, delivered, not_delivered, cancelled, expired, closed para o low_cost), o
  `subtype` e `shipments[]` (`type: "return"`); 404 quando a reclamação não tem devolução. As datas vêm de `/shipments/{id}`
  (`status_history.date_shipped` e `date_delivered`).
- **Banco** (migration `20261120d_nota_devolucao`): em `ReclamacaoML` a devolução (`devolucaoStatus`, `devolucaoSubtipo`,
  `devolucaoPostadaEm`, `devolucaoEntregueEm`, `devolucaoLidaEm`) e a nota (`notaDevolucaoEm`, `notaDevolucaoNumero`,
  `notaDevolucaoPor`); em `PedidoDeVenda` o `notaDeDevolucao` ("FALTA" | "EMITIDA" | nulo).
- **Rotina `reclamacoesML`** (`lerDevolucoes`): relê a devolução das reclamações dos últimos 90 dias que ainda podem mudar (nunca
  lida, aberta, devolução em andamento), porque o ML não mexe no `last_updated` da reclamação quando o cliente posta. Depois,
  `marcarNotasDeDevolucao` liga o aviso **`notaDeDevolucao`** (grave) no pedido com devolução postada sem a nota e tira o
  `nfACancelar`; o recálculo do pedido (`banco.js`) mantém os dois. O texto do `nfACancelar` virou "emita a nota de devolução".
  Regras puras `situacaoDaNota` e `situacaoDaChegada` em `reclamacoesTextos.js`.
- **Telegram:** tipo novo `notaDevolucao` ("Devolução postada: emitir a nota de devolução"), já marcado, uma vez por devolução
  postada nos últimos 3 dias.
- **Tela `/pedidos/reclamacoes`:** coluna "Devolução" (`NotaDeDevolucao.jsx`: situação, datas, "Marcar emitida" com o número,
  Desfazer e o link do faturador), filtros "Falta a nota de devolução" e "Nota emitida" (`?nota=falta|emitida`, contados em
  `resumoDasReclamacoes`) e **"Baixar devoluções do mês"** (`/api/pedidos/devolucoes?mes=AAAA-MM`, CSV com ";" e BOM para o
  contador: postada em, pedido, data e valor da venda, parcial, NF de venda, nota de devolução e número, se chegou). Ação nova em
  Acessos `acao.pedidos.marcarNotaDeDevolucao`.
- **Armadilha do teste:** com um ML falso, a leitura passava pelas reclamações de verdade do banco e as marcava "sem devolução"
  (404 do falso). `lerReclamacoesML({ prefixo })` restringe a leitura das devoluções; o teste sempre passa o prefixo dele.
- **Medido no PC (dados reais):** 9 devoluções postadas em 2026 sem nota marcada (3 em outubro, 3 em novembro, o resto antes);
  o 2000018985428974 foi postado em 14/11 e segue a caminho. Os pedidos de antes de 01/11 não estão no Rise: a planilha sai sem o
  valor e a NF de venda deles.
- **Não visto:** a tela no navegador (o servidor do PC era de outra sessão), o aviso no celular e o primeiro "Marcar emitida" real.
  Testes no `teste:pedidos` (bloco "Devoluções do ML e a nota de devolução").

### Editor do ML em cartões, aba Status, prazo e garantia (26/10/2026, SEM deploy)

Pedidos do dono (com print anotado e "usar UI/UX"):
- **Abas** (`ABAS_ML`, na ordem pedida pelo dono no mesmo dia): Divergências (quando há) · **Status** · Características (era
  "Geral") · Imagens · Descrição · Ficha técnica · Preço e custos · **Catálogo** · **Peso, dimensões e envio** (era "Envio") ·
  **Garantia**. Características, Catálogo e Garantia ele não citou: ficaram junto do assunto delas. A "Prévia e
  validação" saiu (`AbaPrevia.jsx` apagado): o "Validar no ML", o que falta para publicar e o payload (num `<details>`) foram
  para a Status.
- **Status** (`AbaStatus.jsx`): cartão "No Mercado Livre" (situação, ID do anúncio com link, catálogo, última sincronização =
  `publicacao.enviado.em`), "No Bling" (sincronizado = as etapas `vinculo` e `registrar_bling` feitas; estoque ML × Bling) e
  "Publicação" (só antes de publicar). Status e Garantia são só leitura e não travam no publicado (`ABAS_DE_LEITURA`).
- **Cartões** (`SecaoDoAnuncio.jsx`: borda, faixa de título com a bolha "i" e uma ação à direita; `LinhaDeDado` para linhas
  rótulo/valor) em todas as abas. O quadro "Produto principal" saiu: o produto base vai no subtítulo, "100101 · NOME (Produto
  base)", na página e na janela. Tipo de anúncio e categoria na mesma linha.
- **Condição saiu**: o payload manda sempre `condition: "new"`.
- **Prazo de disponibilidade** (dias, padrão 1; `prazoDisponibilidadeDias` em `dados`; 0 = pronta entrega, não vai): vai como
  `sale_terms` `MANUFACTURING_TIME` ("N dias"); a validação recusa acima de 45 (`PRAZO_MAXIMO_DIAS`).
- **Garantia** do cadastro do produto (`garantiaMeses`), só leitura: vai como `WARRANTY_TYPE` 2230280 (Garantia do vendedor) e
  `WARRANTY_TIME` "N meses"; produto sem garantia não manda nada. Ids medidos na categoria MLB99779 em 26/10/2026.
- **Peso e medidas do anúncio simples são SEMPRE os do produto** (`pacoteDoRise`, relidos ao abrir e no Salvar, como estoque,
  descrição e fotos): a aba mostra a tabela só leitura no formato da LI ("6,8 cm → 7 cm", o arredondamento do ME2) com "Editar
  no produto"; o kit continua editando as dele.
- **Janela presa no topo** (`items-start pt-[4vh]`): trocar de aba não move mais o topo.
- **Não vai a anúncio já publicado:** o "Enviar mudanças ao ML" não manda `sale_terms`; prazo e garantia valem no Publicar.
  **Os 12 anúncios que o Rise já tinha publicado (100101 a 170106) foram acertados à mão em 26/10/2026** (pedido do dono: garantia
  de 3 meses e prazo de 1 dia), pelo `scripts/ml-termos-de-venda.js` (`ler` só consulta, `aplicar [--so=SKU]` escreve; roda na VPS
  pela entrada do SSH). Medido no ML real: `PUT /items/{id}` com `sale_terms` = 200 e grava; **o `WARRANTY_TYPE` mandado só com
  `value_id` é descartado em silêncio (200 e nada gravado), com o `value_name` "Garantia do vendedor" junto grava**; o PUT troca a
  lista inteira (o script mantém os outros termos que o anúncio tem). O Publicar passou a mandar o tipo com os dois campos. Os 12
  tinham os termos vazios no ML; depois do PUT todos mostram Garantia do vendedor / 3 meses / 1 dia, e o status não mudou.
- Visto na tela do PC (100101, rascunho): as oito abas, os cartões, a tabela de medidas, a garantia vazia com o aviso e a janela
  presa no topo. **Não visto:** um Publicar real com os `sale_terms` (o ML pode recusar algum formato).
- O `next dev` desta pasta ficou servindo o editor antigo depois das mudanças (até no servidor; o vigia de arquivos parou):
  reiniciar o servidor resolveu.
- **Calculadora do preço** (`CalculadoraDeMargem.jsx`, pedido do dono no mesmo dia, "igual temos hoje em produtos"): painel
  flutuante "Margem" com o **Custo total** no topo (fornecedor + comissão + tarifa + frete + imposto, no preço da tela) e três
  campos presos entre si: Preço de venda, % de lucro (markup sobre o custo total) e Lucro (R$). Mexer em qualquer um muda o
  preço da aba NA HORA (conta local com as taxas já lidas, `precoPorMargem`/`custosDoAnuncio`; a caixa de custos relê as taxas
  sozinha depois). Sem taxas lidas para a categoria/tipo/logística, o % e o R$ vão ao servidor (`precoPorMargemML`). Clique
  fora, X e Esc fecham (o Esc não fecha o editor).
- **Aba Catálogo** (depois de Preço e custos; pedido do dono: "bem simples, mostre os catálogos que estou concorrendo e se eu
  clicar abre popup com todas as informações"): lista os catálogos em que os anúncios PUBLICADOS do produto estão no ML
  (`estadoML.catalogo`, `catalogosDosAnuncios` em `estadoNoML.js`); o clique abre a janela do catálogo com os concorrentes
  acompanhados (link do vendedor e do anúncio, preço, preço anterior, avisos, "Reler agora", clicar no preço copia) ou, num
  segundo catálogo (o "C2"), os anúncios lidos agora no ML (`preverCatalogoMLAcao`, sem gravar). **A busca de catálogo, o
  "Sugerir catálogos" e o ranking dos catálogos de referência saíram do editor** (`RankingDosCatalogos.jsx` apagado; o
  `ConcorrentesDoML.jsx` ficou só com as peças). **O Rise acompanha sozinho o catálogo do anúncio** (decisão do dono, opção
  "Lidos do ML, automático"): `seguirCatalogoDosAnuncios` (`concorrentes.js`) troca o `Produto.mlCatalogoId` para o primeiro
  catálogo em que o dono concorre quando o acompanhado não é um deles; roda no fim do `relerEstadosML` (worker, de hora em hora)
  e ao abrir a aba (`catalogosDoAnuncioMLAcao`, só quem edita o canal dispara a troca). O selo "Nº de M no ML" ao lado do
  preço (posição de preço contra os concorrentes guardados) SAIU no mesmo dia (dono, opção 2: confundia com a posição do
  catálogo); a posição fica só na aba Catálogo. **A rodada diária continua relendo as
  referências que já existiam** (a coluna "Concorrência" da lista de anúncios usa o ranking); não há mais como adicionar.
- **"Buscar no ML" da aba Catálogo** (pedido do dono: "um botão para buscar se o meu produto está em algum catálogo, mas
  preferencialmente já deve vir sem pressionar"): roda sozinho na primeira vez que a aba aparece (prop `visivel`) e pelo botão.
  `buscarCatalogosDoProduto` (`ml/catalogosDoProduto.js`): relê no ML os anúncios publicados do produto (`relerEstadosML` com
  `seguirCatalogo: false`), procura TODOS os anúncios do dono pelo SKU (`catalogosDosMeusAnuncios`, que agora entende também
  o anúncio de catálogo ligado por `item_relations`), junta (`juntarCatalogos`) e, para quem edita, passa a acompanhar.
- **Rodapé no padrão da LI e do Bling** (pedido do dono: status, "Tudo salvo", estado, catálogo e o aviso do publicado saíram):
  à esquerda "Alterações não salvas" e os links Abrir no painel do ML · Abrir no ML · Clonar anúncio; à direita **Salvar e
  fechar** e a ação principal (**Publicar** no rascunho, **Enviar ao ML** no publicado). O "Salvar" sozinho saiu: Publicar e
  Enviar com alteração na tela perguntam "Salvar antes de publicar/enviar?" (`gravar({ adiarAoSalvar })`: o anúncio novo só
  troca de endereço depois de a janela do Publicar fechar). Na página, fechar volta à lista (`aoFechar` do `EditorNaPagina`).
- **"No catálogo" exige `catalog_listing: true`** (achado do dono no 100111 em 26/10/2026, medido no ML): o MLB5461526965
  tinha `catalog_product_id` MLB49572808 com `catalog_listing: false`, ou seja, o ML só o IDENTIFICOU com aquele produto de
  catálogo (a ficha) e ele não concorre ali (o catálogo nem tinha anúncios: 404). O anúncio que concorre de verdade, o
  MLB5404254696, tem `catalog_listing: true` (catálogo MLB2038465565). `catalogoDoItem` passou a exigir isso (o anúncio
  ligado por `item_relations` continua valendo). O estado gravado pela regra antiga sai na próxima leitura SEM o aviso de
  "saiu do catálogo" (`soIdentificado` em `relerEstadoML.js`), e o acompanhado troca sozinho para o catálogo de verdade.
  **A medição de 25/10 (catalog_product_id null depois de sair) continua valendo; o erro foi supor o contrário.**
- **Linha de cada catálogo da aba Catálogo** (pedido do dono no mesmo dia, "como a aba Concorrentes do produto"; redesenhada
  depois: "deixar mais bonito, retirar o MLB"): à esquerda o nome com o selo **"29º de 79"** (`SeloDaPosicao`, o desenho e as
  cores do `SeloPosicaoDePreco` do produto: verde no 1º, âmbar no último, cinza no meio; a dica diz que é a ordem do ML no
  catálogo) e embaixo, na mesma linha, "79 anúncios · 52 vendedores · 1º colocado R$ 35,17 · Você R$ 45,90" com a etiqueta
  "▲ 30,5%" (vermelho quando você está mais caro, a cor da coluna Diferença; verde quando mais barato). Lido agora no ML pela
  busca da aba (`posicaoNoCatalogo` em `catalogo.js`). A linha com os MLB dos anúncios saiu. E o botão **Abrir no ML** em cada
  linha (fora do botão da linha: link dentro de botão é HTML inválido).
- **A aba Catálogo mostra só o catálogo do anúncio ABERTO** (decisão do dono em 26/10/2026, opção "Só deste anúncio"): no
  170113 aparecia o catálogo do MLB4340404927, um anúncio antigo dele com o mesmo código (não publicado pelo Rise), como se
  fosse o MLB5462196083 aberto (que não está em catálogo). A lista filtra pelos catálogos cujo `anuncios` tem o `idExterno`
  do editor (título "Catálogo deste anúncio"); os dos outros anúncios do produto NÃO aparecem (chegou a haver uma linha
  discreta "Outro anúncio seu…"; o dono escolheu tirar, opção 2). A busca continua lendo todos pelo SKU, e o acompanhamento do
  produto pode seguir o catálogo de outro anúncio dele.
- **O popup do catálogo lê o catálogo AO VIVO** (pedido do dono em 26/10/2026: "estou em segundo mas meu anúncio não mostra
  aqui"): a lista dos acompanhados (`ConcorrenteML`) tira os anúncios do dono por desenho, e o popup pulava as posições dele.
  Agora mostra os 10 primeiros na ordem do ML (`preverCatalogoMLAcao`, `TabelaDoCatalogoAoVivo`, `linhasDoCatalogo` em
  `catalogo.js`); **verde só na linha do anúncio aberto** (o vinculado ao Rise: "Você (este anúncio)"), e se ele estiver abaixo
  do 10º entra no fim depois de "⋯"; outro anúncio do dono no catálogo aparece como "Outro anúncio seu", sem verde. No
  acompanhado, os avisos e a seta do preço anterior vêm do guardado, e o "Reler agora" relê os dois. A lista "saíram do top
  10" saiu do popup (dono, opção 1: eram os concorrentes do catálogo acompanhado antes); o histórico fica no banco.
- **Selo "C" no ícone do ML da lista de Produtos** (26/10/2026: primeiro "C2", com a quantidade de catálogos diferentes;
  depois o dono pediu só "C"): algum anúncio publicado concorre num catálogo (`iconeML.catalogos > 0`). A quantidade fica no
  texto do ícone ("em 2 catálogos").
- **O título do anúncio publicado NÃO muda pela API, nem sem vendas** (medido em 26/10/2026 com OK do dono, no MLB7881037020
  do 100104, pausado e sem vendas): `PUT /items/{id}` com `title` → 400 "You cannot modify the title if the item has a
  family_name"; com `family_name` → 400 "The field family name is invalid". Nada mudou (`last_updated` igual). O título fica
  travado no publicado (a bolha "i" do Título diz isso: para outro título, clonar). Não testado: trocar pelo painel do ML.
- **Janela do editor sempre na altura da tela** (`h-full`, pedido do dono: a calculadora abria e ficava cortada pela rolagem).
- **Características compacta** (pedido do dono no mesmo dia, "que caiba tudo na mesma janela"): "Sugerir título" e "Sugerir
  categoria" AO LADO dos campos (`children` dos dois componentes de sugestão); cartões lado a lado Tipo de anúncio | Garantia e
  Categoria do ML | Disponibilidade; depois a Composição. **A aba Garantia saiu** (`AbaGarantia.jsx` apagado): a garantia do
  produto é o cartão `GarantiaDoProduto` dentro de Características.
- **Popup de etapas do "Sincronizar com o ML"** (o botão se chamava "Enviar ao ML" e ficava cinza sem mudança; desde o
  mesmo dia é **sempre ativo** no publicado, como o "Sincronizar com a LI", e sem mudança o popup termina em "Nada a enviar") (pedido do dono, "igual foi implementado na LI"): `AndamentoDoEnvio` com `canal="ml"`,
  etapas em `ml/etapasDoEnvio.js` (permissão, ler o anúncio, descrição, fotos, peso e medidas, preço, ficha, conferir), marcadas
  pelo `enviarMudancasML` em `ml/progresso.js` (memória do processo) e lidas pela rota `/api/mercado-livre/progresso/<anuncioId>`
  (só quem publica). Parte sem mudança fica marcada "sem mudança". Deu certo: Abrir painel do ML, Abrir anúncio no ML e Fechar
  (fecha o popup e o editor; o `AcoesDoFimDoEnvio` da LI ganhou `textos`); falhou: "Voltar à janela", com o erro na faixa. O
  `ConclusaoDoEnvio` saiu do ML. **Nada disso foi visto com clique na tela** (o painel do navegador estava escondido).

## Canais de Venda: "Não anunciar neste canal" (27/10/2026, SEM deploy)

Pedido do dono: "alguns produtos irei anunciar apenas no ML e outros apenas na LI ou Shopee; um botão para marcar um X no
ícone", com o botão "no rodapé do popup junto com os outros botões". Coluna `Produto.naoAnunciarEm Canal[]` (migration
`20261027c_produto_nao_anunciar`, só aditiva); regra pura em `lib/canaisDeVenda/naoAnunciar.js` (só ML, LI e Shopee).
- **Botão** `BotaoNaoAnunciar` ("Não anunciar no ML" / "Voltar a anunciar no ML"), grava na hora (`acoes-nao-anunciar.js`,
  pede editar `tela.produtos.cadastro`; SQL cru para não subir o `atualizadoEm`, linha travada). Mora no rodapé do popup aberto
  pela lista: editor do ML e da LI (prop `extraNoRodape`), lista de anúncios do ML e o aviso de não Conferido; a Shopee, sem
  integração, ganhou um popup só com ele (`JanelaShopee`). Na página do editor (fora da lista) não aparece.
- **Ícone:** cinza com o X vermelho (`MarcaNaoAnunciar`) e o texto "marcado para não anunciar". **Só marca:** nada é
  bloqueado (o editor abre, o Publicar e o Sincronizar seguem) nem enviado ao canal.
- Não visto na tela: o servidor da pasta era de outra sessão (com o client do Prisma antigo: o X só aparece depois de reiniciar).

## Canais de Venda: kit do ML no editor e Publicar com etapas (27/10/2026, SEM deploy)

Pedidos do dono no mesmo dia, todos no editor do anúncio do ML:
- **Conta do kit** (`ContaDoKit.jsx`, na Composição, ao lado de "Incluir"): "Custo total × % = Preço no ML". Custo dos itens
  (`custoDoAnuncio`, exportado de `AbaPrecoEstoque`) + comissão, tarifa, frete e imposto; o % é o markup sobre o custo total
  (`precoPorMargem`, as taxas de `taxasUsaveis`). Digitar o % grava o preço; mexer nos itens com o % digitado refaz o preço. Abrir
  o kit não muda nada. Sem taxas lidas, o servidor as lê (`precoPorMargemML`).
- **Descrição do kit editável** (`AbaDescricao`): `descricaoDoRise`/`camposDaComposicao` mantêm o texto do anúncio e só refazem
  o bloco "Itens inclusos"; vazio, parte da do principal. O simples continua só leitura.
- **Peso e medidas do kit pela quantidade** (`medidasDoKit` em `ml/rascunho.js`, a regra `pesoEMedidasDoKit` do kit do Rise):
  comprimento e largura da maior peça, altura somada. Só troca campo vazio, com a sugestão anterior ou com a medida de UMA unidade
  do principal (como o kit nascia antes); também ao abrir um kit não publicado.
- **Fotos próprias do kit** (`ml/fotosDoKit.js`, `acoes-fotos-do-kit.js`, seção "Fotos do kit" da aba Imagens): "Enviar fotos"
  passa pelo `padronizarImagem` (1024×1024, fundo branco) e grava na hora no produto principal como `ProdutoArquivo` de papel
  **KIT** (migration `20261027d_foto_do_kit`, enum novo), em `imagens/`; entram marcadas, na frente das dos itens. Toda leitura de
  foto filtra `papel: "FOTO"`, então não aparecem no cadastro nem nos anúncios simples. Excluir recusa se outro anúncio as usa.
- **Abrir no painel** na linha do catálogo da aba Catálogo (`linkDoPainelML` do anúncio aberto).
- **EAN interno do kit** (`eanDoKit` em `ml/payload.js`, Opção 1 do dono): medido no validador do ML em 27/10/2026, a
  categoria Conectores (MLB38172) exige GTIN mesmo com o motivo "kit ou pack" (nem "Formato de venda: Kit", "É kit: Sim" ou os
  outros motivos passam); com um GTIN passa. O kit manda no Publicar o EAN interno do código do kit (dígitos do código pela regra
  do "Gerar EAN interno": 900212_10 = **2000900212105**) no lugar do `EMPTY_GTIN_REASON`. A Ficha técnica mostra o código. Só o
  `montarPayloadML` o põe (a impressão da ficha não), então os kits já publicados não acendem o "!".
- **Preço na loja (UN) e Preço no ML (UN)** no lugar da "Soma dos preços avulsos" (kit misto: média por unidade).
- **Descrição sem caractere fora do Latin-1** (`montarDescricaoML`): o ML recusou a do kit 900212 ("must be in plain text") por
  causa de "20mΩ"; os 20 publicados tinham CRLF, acento e "°" e passaram. Ω vira "Ohm", μ vira µ, travessão e aspas curvas viram
  os simples, o resto sai. Não precisa mudar os prompts (a LI aceita o Ω).
- **Publicação parada depois de criada no ML: tudo o que o ML aceita trocar volta a se editar** (Opção 1 do dono). Só a aba
  Características fica travada (título, categoria, tipo, prazo, composição: já foram com o item). O Salvar usa `salvarPresoML`
  (preço e ficha; no kit também descrição, fotos e peso/medidas). Na criação o Publicar guarda `publicacao.criadoCom`
  (`ml/criadoCom.js`: preço, ficha, fotos, pacote) e o **Retomar** roda antes das etapas que faltam a etapa "Atualizar no ML o que
  mudou" (fora de `ETAPAS`, só com o item criado), com um PUT por parte que mudou (preço sozinho, como no Sincronizar). Anúncio
  criado antes disso (sem `criadoCom`) manda as quatro partes uma vez.
- **O que se edita no anúncio PUBLICADO (28/10/2026, "resolva de vez"):** além de preço, ficha e catálogo, o **prazo de
  disponibilidade** (parte nova "prazo": PUT `sale_terms` inteiro, garantia junto; medido 200 em 26/10), as **fotos do kit**
  (parte "fotos" do kit, só com base gravada: kit publicado antes guardou `fotos: null`), a **ordem das fotos do simples**
  (`fotosReordenadas`: as fotos continuam as do produto, a ordem é a do anúncio; "Voltar à ordem do produto") e a **descrição do
  kit**. Título (400 medido), categoria, tipo e composição ficam travados dentro da aba Características (`jaNoML`). Prazo sem base
  na impressão não acende o "!"; o primeiro Salvar do publicado grava a base. A descrição do kit **acompanha a do produto** até ser
  editada no kit (`descricaoEditada`, botão "Usar a descrição do produto").
- **Publicar salva sozinho** (sem o "Salvar antes de publicar?") e abre o **popup de etapas** (`AndamentoDoEnvio`, `tipo`
  "publicar"): `publicarAnuncioML` marca "preparar" e cada etapa em `ml/progresso.js` (`iniciarProgressoML(id, ids)`), lidas
  pela rota de sempre. Fim no padrão da LI (painel, anúncio, Fechar que fecha tudo); falha = "Voltar à janela". A criação incerta
  abre a `JanelaPublicarML` de antes, que hoje publica sozinha depois da pré-checagem (só o "Criar de novo" pede clique).
- Visto no PC (ZZ-TESTE-BLING, sem salvar): a conta (40% e quantidade 2→5), as medidas, a descrição editável e o "Enviar fotos".
  **Não visto:** o envio de uma foto e um Publicar real com o popup (só na VPS).

## Sincronização Rise <-> Bling (04 a 05/10/2026)

Pedido do dono em 04/10/2026: o Rise manda ao Bling os dados do produto (campos, fornecedores e ajustes de
estoque) e lê de lá o saldo, e a lista de Produtos ganha um **ícone** que diz se os dois lados estão iguais.
Spec: `docs/superpowers/specs/2026-10-04-sincronizacao-bling-design.md`; plano:
`docs/superpowers/plans/2026-10-04-sincronizacao-bling.md`; investigação da API (só leitura) e **resultados da
escrita real**: `docs/superpowers/specs/2026-10-04-sincronizacao-bling-investigacao.md`. **A escrita segue
travada** (`BLING_ESCRITA=false` no `.env`): só um produto de teste foi escrito no Bling de verdade (ver "Teste
real de 05/10/2026").

### O que o dono decidiu (04/10/2026)

- **O vínculo é só pelo código (SKU).** O alvo da escrita sai do código do próprio `Produto`, nunca de um id
  guardado (Emenda 11): um `blingId` velho não pode apontar a escrita para o produto errado.
- **A sincronização geral nunca envia código nem estoque.** O estoque vai só como **ajuste** (entrada, saída ou
  balanço, os mesmos movimentos da edição rápida da lista), e o código só vai no cadastro de um produto novo.
- **A descrição do Rise substitui a do Bling** (`descricaoCurta`, em HTML: texto escapado e quebra de linha
  como `<br>`).
- **Fornecedores por CNPJ, todos os vinculados.** Se o contato não existe no Bling, é criado lá. Contato
  achado **só por nome** é reaproveitado **somente se não tiver documento** (emenda 3b): na investigação, 578 dos
  603 contatos Fornecedor do Bling não têm CNPJ, e criar de novo duplicaria quase todos.
- **Ativo/inativo não é enviado.** Nem categoria, variações, campos personalizados e vídeo
  (ver "O que nunca entra no corpo"). A **composição do kit** passou a ir em 07/10/2026 (ver "Produto com
  composição (kit)").
- **As fotos vão ao Bling desde 14/10/2026** (ver "Fotos na sincronização com o Bling"). Antes ficavam para a VPS,
  porque o Bling só aceita imagem por link público; na VPS a rota de fotos é pública.
- **O estoque do Bling para o Rise só pelo botão manual** "Sincronizar estoque com Bling". O controle
  automático também fica para a VPS.
- **Conflito de estoque:** o estoque do Rise = saldo do Bling + ajustes pendentes do Rise. Os ajustes
  pendentes vão ao **depósito padrão** do Bling (ou o dono escolhe o depósito quando não há padrão).
- **Teste real com UM produto antes de qualquer produto real** (feito em 05/10/2026, abaixo).

### Onde mora cada parte

- **Lib** (`src/lib/blingSync/`): `campos.js` (campos de envio, normalização, assinatura, diferenças),
  `corpo.js` (corpo do `POST`/`PATCH`), `estoque.js` (`estoqueDoRise`), `estado.js` (o ícone; **só servidor**,
  importa `node:crypto`), `cliente.js` (o contrato `{get, post, put, patch, exigirEscrita}` e as travas),
  `leitura.js` (`lerParaPopup`), `envio.js` (`sincronizarProduto`, `cadastrarNoBling`, `enviarAjustesDeEstoque` e
  a trava por produto `umPorVez`), `saldos.js` (`sincronizarEstoqueDoBling`) e `apresentacao.js` (**puro**: o
  navegador pode importá-lo).
- **Tela:** `src/app/produtos/acoes-bling.js` (Server Actions finas), `src/components/produtos/IconeBling.jsx`,
  `JanelaBling.jsx` (o pop-up), `BotaoSincronizarEstoque.jsx`, e `LinhaProduto.jsx`/`TabelaProdutos.jsx`/`page.jsx`
  da lista.
- **"Ajustar estoque" da lista já sincroniza com o Bling (pedido do dono em 20/11/2026, NO AR em 20.11.2026.132):** o popup lê o saldo
  no Bling ao abrir (`lerSaldoDoAjuste`; o estoque do Rise é regravado por ele) e o botão **"Confirmar e sincronizar com
  Bling"** lê de novo, grava o ajuste no Rise e envia os pendentes do produto na mesma hora (`ajustarESincronizar`, em
  `src/lib/blingSync/ajusteComBling.js`, que só junta `saldos.js`, `ajusteRapido.js` e `envio.js`). Sem conseguir ler o
  Bling, o ajuste **não é feito**. Envio recusado (trava, depósito por escolher, Bling fora): o ajuste **fica gravado e
  pendente**, com o motivo em âmbar no popup, e a janela do Bling o envia depois. Deu certo: `ConclusaoDoEnvio`, e o
  estoque do Rise termina igual ao saldo relido (no balanço com reserva vale o virtual do Bling). Produto fora do Bling:
  o botão vira "Confirmar" e o ajuste fica só no Rise. A ação pede também `acao.produtos.sincronizarBling`. Motivo: dois
  ajustes esquecidos como pendentes (saída 1 e entrada 1) acenderam o "!" do 110304 com 0 e 0 dos dois lados. Compras e
  ordem de produção **não** mudaram (têm o próprio envio). **Visto na tela só no PC** (leitura real e o aviso de
  pendente, com a escrita travada); o envio de verdade só passou no teste com o Bling falso (784 asserções).
  **Frase da janela do Bling (pedido do dono em 21/11/2026, SEM deploy):** quando a única divergência é o estoque com
  ajustes por enviar, o alto da janela diz "Estoque igual (0 un.), mas 2 ajustes lançados no Rise ainda não foram enviados
  ao Bling" (ou "Estoque diferente (Rise 5, Bling 3): ..."), no lugar de "1 item(ns) diferente(s)"; nos outros casos,
  "N itens diferentes" no singular/plural certo. Regra pura `fraseDasDivergencias` em `apresentacao.js`. O rótulo do bloco
  Estoque virou "Ajustes não enviados" (era "Ajustes pendentes"). Visto na tela só o caso geral ("6 itens diferentes" no
  ZZ-TESTE-BLING, que tem outros campos diferentes); a frase do estoque só no teste.
  **Saldo líquido e o Sincronizar leva o estoque (pedido do dono em 22/11/2026, Opção 1, SEM deploy):** o 110304 travou com 4
  ajustes (saída 1, entrada 1, entrada 1, saída 1) que somavam zero: enviados um a um, a saída antiga batia no Bling em 0
  ("Saldo insuficiente no estoque") e parava os outros, inclusive os do popup novo. Agora os pendentes vão num lançamento
  SÓ (`ajusteLiquido` em `blingSync/estoque.js`): entradas menos saídas (positivo = entrada, negativo = saída), ou o ÚLTIMO
  balanço mais o que veio depois; soma zero marca todos sem chamar o Bling. A marca é de todos ou de nenhum (transação). O
  histórico do Bling passa a ter um lançamento por envio, não um por ajuste (o do Rise continua inteiro). O "Sincronizar
  com o Bling" (`sincronizarProduto`) ganhou a etapa "Enviar o estoque", depois dos fornecedores: devolve `estoque`
  ({enviados, restantes, precisaDeposito?}); recusa do estoque vira `ok: false` ("O cadastro foi enviado ao Bling, mas o
  estoque não"), sem desfazer os campos; depósito por escolher deixa `ok: true` e a janela abre a escolha no bloco Estoque. O
  botão "Enviar ajustes de estoque" saiu da janela (a escolha de depósito ainda chama o `enviarEstoqueAoBling`). O Cadastrar
  não leva estoque; o MCP `sincronizarComBling` usa o estoque do Sincronizar e só manda à parte no Cadastrar. Compras,
  Produção e o popup "Ajustar estoque" usam o mesmo `enviarAjustesDeEstoque`, então também mandam o líquido.
- **Banco:** `Produto.blingSincronizadoEm`, `blingAssinatura` e `blingSaldo`; `MovimentoEstoque.enviadoAoBlingEm`
  (nulo = ajuste pendente); `BlingCopiaProduto` (o produto do Bling como estava antes de cada sobrescrita, os 3
  mais recentes por produto).
- **Teste:** `npm run teste:bling-sync` (`scripts/teste-bling-sync.js`), 733 asserções, **SEM rede**: o Bling
  falso (`scripts/lib/blingFalso.js`) tem o mesmo formato do cliente real e **recusa escrita sem um
  `exigirEscrita` antes**. Postgres local, só escreve produtos `ZZ-BS-*`.

### Estado guardado e o ícone

- **Cor e selo são independentes.** A **cor** diz se o produto já foi sincronizado alguma vez: **cinza = nunca**,
  **verde = já**. O **selo "!"** (era "?" até 06/10/2026, troca pedida pelo dono) aparece sobre qualquer das duas e diz que o Rise e o Bling podem estar
  diferentes, por um de dois motivos: `campos` (a assinatura dos campos mudou desde o último envio; só vale
  depois de sincronizado, porque produto nunca enviado não tem "campo que mudou") e `estoque` (há ajuste de
  estoque ainda não enviado). O texto acessível e o `title` vêm de `IconeBling.jsx`.
- **O ícone sai só do banco, sem chamar o Bling** (`iconeBlingDoProduto`). A assinatura é composta do mesmo jeito
  que o envio a grava (`normalizarDoRise` + `normalizarFornecedoresDoRise`), senão o produto recém-sincronizado
  apareceria como divergente. **A assinatura só avança quando todas as etapas do envio deram certo.** A ordem dos
  vínculos de fornecedor (padrão primeiro, depois a criação) tem que ser a mesma no envio e no ícone.
- **O pop-up** (`JanelaBling`) lê o Bling na hora, a cada abertura, e mostra campo a campo o que difere. O botão
  principal do rodapé muda com o estado: "Cadastrar no Bling" (o código não existe lá), "Sincronizar com o
  Bling", ou "Ler de novo" (erro de leitura). O bloco Estoque tem "Enviar ajustes de estoque" (e "Enviar ajustes
  neste deposito" quando é preciso escolher). **Com as travas fechadas os botões continuam na tela**, e ao
  clicar o motivo da recusa aparece em vermelho: nunca um botão que some sem dizer por quê.
- **`blingSaldo` é o saldo VIRTUAL do Bling** (o que desconta reservas, como o importador sempre leu) e **pode
  ser negativo**. O `estoque` do Rise é esse saldo mais os ajustes pendentes. **Desde 09/11/2026 o negativo fica
  negativo no Rise também** (pedido do dono: "mostrar o estoque do rise igual ao bling, se está -1, deve mostrar -1 no rise
  também"; -1 é venda que saiu sem estoque, e o 0 escondia isso; eram 30+ produtos assim, o 170109 entre eles): `estoqueDoRise`
  não corta mais em 0, nem a importação do Bling. Quem manda estoque a um canal corta do seu lado (ML em `ml/rascunho.js`, LI
  em `acertarEstoqueLI`, peça de kit em `composicao.js`, a prévia do bloco Anúncios), e o Compras passa a sugerir comprar
  também o que foi vendido sem ter. Até ali, saldo negativo deixava o `estoque` em 0 e guardava o negativo só em `blingSaldo`.

### O que nunca entra no corpo (`corpo.js`)

Código (só o `POST` o leva, como identificador), situação, vídeo, `fornecedor` (só se grava
por `/produtos/fornecedores`), `actionEstoque` (o valor `Z` **zera os saldos**), categoria, variações e
campos personalizados (a `estrutura` só vai para kit, ver "Produto com composição (kit)"; as **fotos** vão num `PATCH`
só delas, `montarCorpoDeFotos`, ver "Fotos na sincronização com o Bling"). O envio é por **`PATCH`**, não `PUT`: a documentação do Bling diz que só os campos
informados mudam, e o `PUT` não diz o que faz com o campo omitido. Só vai o que **mudou**: cada grupo tocado
(`dimensoes`, `estoque`, `tributacao`) vai por inteiro, mesclado com o que o Bling já tem, e o grupo que ninguém
tocou não vai. **Campo vazio no Rise nunca apaga nada no Bling.**

### Travas de segurança

**Leia isto antes de ligar qualquer coisa.**

- **Duas travas, e as duas precisam deixar passar:** `BLING_ESCRITA` (a geral) e `BLING_ESCRITA_CODIGOS` (a
  lista de SKUs liberados, separados por vírgula, sem diferenciar caixa). `exigirTravaLiberada` barra todo verbo
  que não é `GET` (`POST`, `PUT` e `PATCH`).
- **LISTA VAZIA = TODOS OS CÓDIGOS LIBERADOS.** Variável ausente, **com o nome errado** ou só com vírgulas dá lista
  vazia, e com `BLING_ESCRITA=true` isso libera os ~1.314 produtos de uma vez, numa conta com estoque e anúncios
  reais. **Ao ligar a escrita para um teste, conferir ANTES, imprimindo
  `config.travas.blingCodigosLiberados`, que a lista é a esperada e não `[]`.**
- **As duas só são lidas UMA vez, na partida do processo** (`src/lib/integracoes/config.js`). Mudar o `.env` não
  vale para o servidor, o worker ou o script que já estão no ar: reiniciar. (O que também vale ao contrário:
  fechar a trava no `.env` não fecha um processo que já subiu aberto.)
- **O teste de escrita pode ser feito SEM editar o `.env`:** passar as duas variáveis na linha de comando do
  script, `BLING_ESCRITA=true BLING_ESCRITA_CODIGOS=ZZ-TESTE-BLING node <script>`. O `dotenv` **não sobrescreve**
  variável que já existe no ambiente, então as travas ficam abertas só naquele processo; o `.env` continua
  `BLING_ESCRITA=false` e os servidores, que leem as travas uma vez, continuam fechados. Foi assim em 05/10/2026,
  e o script se recusava a rodar se a lista não fosse exatamente `["ZZ-TESTE-BLING"]`.
- **A escrita nunca tenta de novo sozinha** (`tentativas: 1`): resposta que se perde não quer dizer que o Bling
  não recebeu, e repetir pode escrever duas vezes. A mensagem manda conferir antes de tentar de novo.
- **`exigirEscrita(codigo)` roda antes da primeira chamada de escrita**, para a recusa não deixar meia
  sincronização para trás.
- **Cópia de segurança antes de cada sobrescrita** (`BlingCopiaProduto`).
- **A trava por produto (`umPorVez`) só vale dentro de UM processo:** dois processos (o site e um script, por
  exemplo) não se enxergam.
- **Para liberar produtos reais** (decisão do dono): `BLING_ESCRITA=true` e a lista com os SKUs que ele quiser,
  de preferência poucos de cada vez. Lista vazia ou ausente libera todos.

### Teste real de 05/10/2026 (um produto, com ok do dono)

Medido contra o Bling de verdade, com as travas abertas só no ambiente de um script temporário (apagado depois).
O produto de teste é **`ZZ-TESTE-BLING`** (id no Bling 16715406765): criado no Rise com descrição contendo `<b>`,
`&`, quebra de linha e acentos, NCM 85011019, CEST 2806300, medidas, estoque mínimo e máximo e o fornecedor Fortek
(CNPJ 17.142.314/0001-21, contato que já existia no Bling, id 6674987146, achado por
`GET /contatos?numeroDocumento=17142314000121`). **Ele fica nos dois lados** (Rise e Bling): o dono apaga ou
inativa quando quiser, nada foi apagado no Bling.

- **Cadastrar:** `POST /produtos` → **201** `{data:{id, variations:null, warnings:[]}}`; depois
  `POST /produtos/fornecedores` → **201** `{data:{id}}`.
  - **O Bling reformata:** guardou o NCM como `8501.10.19` e o CEST como `28.063.00`, e a descrição como
    `Linha 1 com &lt;b&gt;tag&lt;/b&gt; &amp; e-comercial<br>Linha 2 ...` (o escape e o `<br>` foram preservados).
  - **Mesmo assim o pop-up logo depois mostrou ZERO diferenças** (a normalização iguala os formatos) e o ícone
    ficou **verde**.
  - **O Bling pôs uma categoria padrão** (`categoria.id` 962676) que o Rise não envia.
- **Sincronizar** (mudou só o preço no Rise): o ícone ganhou o selo `campos`; `PATCH /produtos/{id}` com o corpo
  `{"preco":15}` → **200**. Só o preço mudou no Bling (comparado o produto inteiro antes e depois): categoria,
  situação e o resto intactos. O ícone voltou a verde. Os fornecedores não foram reenviados (já vinculados,
  `enviados: 0`).
- **O `PATCH` de um grupo preserva os subcampos não enviados:** um `PATCH` cru `{"estoque":{"localizacao":"T-3"}}`
  (só no produto de teste) mudou apenas `estoque.localizacao`; `minimo`, `maximo` e `crossdocking` ficaram. A
  sincronização envia o grupo `estoque` completo mesclado com o do Bling, o que é redundante mas inofensivo.
- **Estoque:** `GET /depositos` devolveu 2 depósitos, um padrão (id 1423545090, o usado). `POST /estoques` →
  **201** `{data:{id}}` para `E` (entrada de 10), `S` (saída de 3) e `B` (balanço de 5).
  - **A entrada NÃO exige `preco`.**
  - Saldo no Bling: 0 → 7 → balanço 5. `saldoFisicoTotal` e `saldoVirtualTotal` ficaram **ambos em 5** (sem
    reservas, o virtual é o balanço).
  - O Rise ficou com `estoque` 7 (depois dos dois primeiros) e 5 (depois do balanço), `blingSaldo` igual e ícone
    verde. `sincronizarEstoqueDoBling` só desse produto: 1 atualizado.
- **Trava por código:** com a escrita ligada e a lista só com o código de teste, `sincronizarProduto`,
  `enviarAjustesDeEstoque` e `cadastrarNoBling` do produto **real 100103** foram **recusados** ("Escrita
  bloqueada: o codigo 100103 nao esta na lista de codigos liberados ... Nenhum dado foi enviado."), com **zero
  escritas** ao Bling.
- **Contato:** o contato do fornecedor já existia, então a criação de contato (`POST /contatos`) **não foi
  exercitada** na API real. Continua testada só contra o Bling falso.

### O botão "Sincronizar estoque com Bling" (05/10/2026, com ok do dono e backup antes)

Lê o saldo de **todos** os produtos do Rise no Bling (só leitura, em lotes de 100 códigos) e grava em cada um o
`blingSaldo` e o `estoque` recalculado. Nada é escrito no Bling, e **nada roda sozinho**: o botão avisa, antes do
clique, o que vai acontecer. Roda no servidor, e a tela mostra sempre os dois números (atualizados e falhas).

- **Resultado na tela:** "1314 atualizados, 0 sem esse codigo no Bling".
- **No banco:** os 1.314 produtos ficaram com `blingSaldo`; **50 tiveram o `estoque` alterado** (soma +6.747; os
  serviços 9999xx foram de 10 para ~1.000, igual ao Bling); os **37 produtos com saldo NEGATIVO** no Bling ficaram
  com `estoque` 0 (e o `blingSaldo` negativo guardado). **Nenhum `MovimentoEstoque` foi criado.**
- **O servidor da porta 3000 pertence a outra sessão, e as Server Actions do Next rodam uma por vez:** um pop-up
  aberto durante o botão espera a leitura em massa terminar.

### Segundo teste real (06/10/2026, só no `ZZ-TESTE-BLING`)

Mesmo esquema (travas abertas só no ambiente do script, `.env` intocado):

- **Grupo fiscal e medidas:** percentual de tributos (vazio → 12,5), tipo SPED (vazio → `00`) e altura (2 → 2,5)
  mudados no Rise; um `PATCH` → **200** com `dimensoes` e `tributacao` inteiros (mesclados com o Bling, inclusive
  `grupoProduto: {id: 0}`, NCM e CEST no formato do Bling). No Bling mudaram **só** esses 3 campos.
- **Fornecedor achado PELO NOME (o caso comum):** os fornecedores do Rise quase nunca têm o CNPJ no Bling
  (Circuitronix, Metaltex e Unitel existem lá só pelo nome, sem documento; a Metaltex tem 2 contatos com o mesmo
  nome). Com a Unitel: busca por CNPJ vazia → `pesquisa=Unitel&criterio=1` → `GET /contatos/{id}` confirmou o tipo
  Fornecedor → **reaproveitado sem escrever nele**, e só o vínculo foi criado (`POST /produtos/fornecedores` 201).
- **Fornecedor SEM contato no Bling:** `POST /contatos` → **201** com `{nome, situacao: "A", tipo: "J",
  numeroDocumento: <14 dígitos>, tiposContato: [{id}]}`; o Bling guardou como Fornecedor, a busca por CNPJ só com
  dígitos o acha, e a segunda sincronização não fez **nenhuma** escrita. O contato de teste é **"ZZ Teste
  Fornecedor Rise"** (id 18435727818, CNPJ de exemplo 11.222.333/0001-81): fica no Bling até o dono apagar.
- **Alterar um vínculo:** custo e descrição mudados no Rise → `PUT /produtos/fornecedores/{id}` → **200** (com as
  chaves extras da listagem, `precoCompra` incluído); só aquele vínculo mudou.

### O que continua SEM medida na API real

- `GET /contatos?pesquisa=` com acentos, páginas e situação E/I (o nome simples foi medido).
- Saída maior que o saldo (físico negativo).
- O campo exato do `400` "nenhum produto foi informado" de `GET /estoques/saldos` (se `description`, `message` ou
  `fields[].msg`).
- **O vídeo (`midia.video`) segue FORA do envio (Emenda 2).** Enviar vídeo obriga a mandar `midia.imagens`, e o
  produto de teste não tem fotos, então não dá para provar que isso preserva as fotos do Bling. Só entra com um
  teste que prove.

### Fotos na sincronização com o Bling (14/10/2026)

Pedido do dono: "ao sincronizar o anúncio do Rise com o Bling não está sincronizando a foto", junto com a janela do
Bling no molde da aba Divergências da LI. Até ali nenhuma foto ia, porque o Bling só aceita imagem por **link público**
(`midia.imagens.imagensURL[].link`). Na VPS `/api/arquivos/<SKU>/imagens/<arquivo>` é pública e `APP_URL_PUBLICA` tem o
endereço; o Bling baixa dali. Regras em `src/lib/blingSync/fotos.js`, envio em `envio.js` (`prepararFotos`,
`executarFotos`), corpo em `corpo.js` (`montarCorpoDeFotos`).

**Como o Bling trata foto, MEDIDO em 14/10/2026 no produto de teste ZZ-TESTE-BLING** (com OK do dono; as URLs eram
fotos públicas do 100101; o produto de teste ficou sem foto no fim):
- O `PATCH` responde **200 na hora** e o Bling baixa **em segundo plano** (alguns segundos): a leitura logo depois
  ainda mostra a lista antiga. A primeira medição ficou inconclusiva por isso (a lista vazia só apagou depois de
  eu ler); a segunda esperou o número de fotos estabilizar.
- ~~Uma lista de links **ACRESCENTA** as fotos que ele ainda não tem (`[U1,U2]` e depois `[U3]` = 3 fotos).~~ **ERRADO
  (09/11/2026): a lista TROCA as fotos pela enviada.** No 910207 o Bling tinha as 4 primeiras do Rise, recebeu só o link
  da 5ª e ficou com 1 foto (lido duas vezes, com um minuto de intervalo). A medição de 14/10 não se repetiu.
- **A mesma foto de novo não duplica** (`[U3]` outra vez e `[U1,U3]` depois: continuou 3).
- **Lista VAZIA apaga TODAS** as fotos, e é a única forma de tirar uma pelo API.
- `PATCH` **sem `midia`** não mexe nas fotos.
- O arquivo guardado no S3 é **idêntico** ao enviado (o md5 do conteúdo bate nas três fotos). Por isso dá para saber
  exatamente quais fotos o Bling já tem, e não só a quantidade.
- A documentação exige mandar `midia.video` **junto** com `midia.imagens`: vai o endereço de vídeo que o produto já tem
  (vazio se não tem), para não mexer nele. Aceito com `video.url: ""`.
- `internas[]` traz `link` e `linkMiniatura` do S3 (expiram em ~7 dias) e `validade`; `externas[]` e `imagensURL[]`
  vêm vazios.

**O que o Sincronizar faz** (`planoDasFotos`, comparando o md5 do conteúdo e a ORDEM, porque a primeira é a principal):
- fotos já iguais: **nada**;
- o Bling não tem foto, ou tem só as primeiras do Rise na mesma ordem: **acrescenta** (desde 09/11/2026, `7736212`, o
  PATCH leva a lista INTEIRA do Rise na ordem, `plano.lista`, e a conferência espera esse total; mandar só as que faltavam
  apagou as outras do 910207 e prendia o "Enviar as fotos" por 60 s). O popup continua contando só as que faltam;
- o Bling tem foto que o Rise não tem, ou a ordem difere: **troca**: manda a lista **vazia**, espera o Bling apagar
  de verdade (confere a cada 3 s, até 60 s) e só então manda as do Rise. É o único caso em que o envio apaga algo lá,
  e a janela diz "O Sincronizar troca as fotos do Bling pelas do Rise";
- **Rise sem foto: nunca mexe nas do Bling** (a mesma regra dos campos: vazio no Rise não apaga).

**Proteções** (cada uma veio de um risco real: trocar é "apagar e mandar", e o Bling pode ficar sem foto):
- **O plano sai ANTES de qualquer escrita** (`prepararFotos`): foto do Rise que não abre no disco **recusa o envio
  inteiro**, inclusive os campos, e o cadastro, sem criar nada. A memória de hash (por nome de arquivo, que nunca se
  reutiliza) poupa só o cálculo, **nunca a conferência de que o arquivo existe**: o teste achou isso (foto que sumiu
  depois de lida ainda parecia enviável).
- Se o Bling não terminar de apagar em 60 s, **para antes de mandar as novas** e diz para sincronizar de novo (o estado
  do Bling decide o plano, não uma lembrança nossa; refazer é seguro).
- Depois de mandar, se o Bling ainda não mostra todas, **não é erro**: aviso "ainda mostra X de Y... reenviar é seguro".
- **Sem `APP_URL_PUBLICA` (o Rise do PC)** o Bling não alcança as fotos: os campos vão e as fotos ficam de fora, com
  o aviso. O PC só deve sincronizar foto para teste; o envio de verdade é pela VPS.
- Cadastrar um produto novo manda as fotos **depois** do `POST` (que não leva `midia`), com os mesmos passos; se as
  fotos falharem, o resultado é `ok: false` com o `blingId` (o produto existe lá) e "Sincronizar" refaz.
- O envio de foto passa pelas mesmas duas travas de escrita e nunca repete sozinho.

**Na janela** (`JanelaBling.jsx`, agora no molde do editor da LI: `max-w-5xl`, presa no alto, cabeçalho, corpo que rola,
rodapé; diferenças no molde da aba Divergências): o bloco **Fotos** mostra miniaturas dos dois lados (as do Rise pelo
caminho relativo; as do Bling pela `linkMiniatura` do S3) e o estado: "iguais", "faltam no Bling", "diferentes" ou
"só tem no Bling" (Rise sem foto). Foto **não entra em `CAMPOS_DE_ENVIO` nem na assinatura do ícone**: quase todo
produto tem foto, e entrar lá acenderia o "!" em todo produto já sincronizado.

**"!" de fotos no Salvar (27/10/2026, pedido do dono: "cada vez que eu salvar o produto, o Rise deve verificar
divergências"; Opção 1):** o ícone do Bling e o da LI acendem o "!" ("fotos mudaram no produto") só do banco, sem ler o
canal, quando as fotos validadas (nomes dos arquivos, a principal primeiro) diferem das que o Rise mandou da última vez.
Bling: coluna `Produto.blingFotos` (migration `20261027d_bling_fotos`), gravada pelo Sincronizar e pelo Cadastrar junto
da assinatura, só quando as fotos foram conferidas ou enviadas (Rise sem foto e "pulada" sem `APP_URL_PUBLICA` mantêm o
registro); nula nos produtos sincronizados antes, que só passam a comparar depois do próximo Sincronizar
(`assinaturaDasFotos`, `FOTOS_DO_PRODUTO` e o motivo `fotos` em `blingSync/estado.js`). LI: compara com o registro que já
existia (`dados.fotosLI`, `fotosMudaramLI` em `li/fotos.js`). Produto que ficou sem foto não acende (o Sincronizar não apaga
as do canal). A lista de Produtos lê as fotos pelo `INCLUDE_DO_ICONE_BLING` (todas, a principal primeiro; a miniatura é a
primeira). O ML já acendia assim (impressão do Publicar); a Shopee não tem integração.

**Duas colunas fixas (pedido do dono em 26/10/2026: "na esquerda sempre dados do Rise e na direita dados do Bling, aumentar o
tamanho das letras"):** a janela é uma comparação com o **Rise sempre à esquerda e o Bling sempre à direita** em toda seção
(campos diferentes, Fotos, Fornecedores, Estoque), linha a linha (`Par`), com a faixa "Rise · o que está salvo / Bling · lido
agora" **presa no topo ao rolar** (`CabecalhoDasColunas`, por isso o contêiner do corpo não tem padding em cima). As células não
repetem "No Rise/No Bling" (só `sr-only`). Letras maiores: título `text-xl`, texto `text-base`, rótulos `text-sm` (eram `text-xs` e
`text-[11px]`), números do estoque `text-2xl`, miniaturas de 64 px, botões `text-base`. Estoque agora aparece dentro da mesma
comparação (também com o código fora do Bling, com "último saldo lido"). Visto na tela (1366x768, 100101, só leitura); o envio
não mudou. **Igual dos dois lados mostra SÓ a frase "Nenhuma diferença: N campos iguais no Rise e no Bling."** (e o "Ler o Bling de
novo"; pedido do dono no mesmo dia: nada de Fotos nem Estoque): só com divergência aparece a aba "Divergências (N)" (a mesma
`BarraDeAbas` do editor da LI) e, nela, os campos "diferente", as Fotos só se diferem, os Fornecedores e o Estoque só se há ajuste
pendente (`contarDivergencias`; "só tem no Bling" não conta). Avisos reais da leitura continuam aparecendo.

**Popup de etapas do Sincronizar e do Cadastrar** (pedido do dono em 26/10/2026, desenho aprovado por ele: "um popup mostrando cada
etapa e um check conforme for finalizando, no final um botão Fechar que fecha os popups"; `AndamentoDoEnvio.jsx`, o estoque segue
com o aviso `ConclusaoDoEnvio`). Etapas na ordem real do envio (`ETAPAS_DO_ENVIO`, em `apresentacao.js`): Conferir permissão de envio,
Ler o produto no Bling (no Cadastrar, "Conferir o código no Bling"), Enviar os campos (no Cadastrar, "Cadastrar o produto"), Enviar as
fotos, Enviar os fornecedores e Conferir o resultado no Bling (a releitura da tela). Check verde, círculo girando na atual, cinza nas
que esperam e X vermelho com o motivo na que falhou. **Deu certo:** título verde, as etapas com o check e **Fechar** (fecha o popup e a janela do Bling); desde 28/10/2026 **sem o
resumo do que mudou** (pedido do dono), que só aparece na falha.
**Falhou:** "Voltar à janela" fecha só o popup, e o erro continua em vermelho na janela. Enquanto roda, Esc e clique fora não fecham.
- **O andamento vem do servidor por uma ROTA, não por Server Action** (`/api/bling/progresso/<id>`, `progresso.js`): as Server Actions
  rodam uma de cada vez e a consulta esperaria o envio acabar. `sincronizarProduto` e `cadastrarNoBling` marcam cada etapa
  (`iniciarProgresso`, na MEMÓRIA do processo em `globalThis`, 15 min de validade; nada vai ao banco), e a tela consulta a cada 400 ms.
  Cada envio tem um número e a tela só confia no de número maior que o de antes de enviar (o de um envio anterior fica na memória, e uma
  ação recusada antes de começar nunca abre o dela). A rota exige `acao.produtos.sincronizarBling` em executar.
- **A ordem de "fotos" e "fornecedores" é a do envio de verdade** (fotos primeiro), e não a do desenho. Testes: 3 asserções no
  `teste:bling-sync` (andamento do sucesso, da falha e sem envio). **Visto na tela:** os três estados do popup numa página de
  demonstração (apagada depois) e a rota respondendo. **NÃO visto:** o envio de verdade pela janela (clicar em Sincronizar escreve no
  Bling; o PC tem a trava fechada, e o clique foi barrado nesta sessão): o dono vê no primeiro Sincronizar da VPS.

**Custo:** abrir a janela de um produto com foto baixa as fotos do Bling uma vez (md5; ~250 KB cada) e as do Rise
vêm do disco; depois fica na memória do processo (teto de 2.000 por lado).

**Não medido / pendente:** o limite de fotos por produto no Bling (o Rise guarda até 100 validadas); o teste de ponta a
ponta pela tela com o Rise da VPS (o PC não tem `APP_URL_PUBLICA`, então o envio real pela tela só dá na VPS).

### Limitações e pendências conhecidas

- **PENDÊNCIA REGISTRADA: estoque automático.** O **controle automático do estoque** (hoje só o botão manual)
  segue pendente. A foto deixou de ser pendência em 14/10/2026 (ver "Fotos na sincronização com o Bling").
- **"N campos iguais" no pop-up não expande:** `lerParaPopup` só devolve a contagem.
- **O "Cadastrar no Bling" do pop-up NÃO cria o `Anuncio` BLING com `idExterno`** (a importação cria). As telas de
  Anúncios podem oferecer "Cadastrar no Bling" de novo para um produto cadastrado assim.
- **Revisão final (05/10/2026), corrigido:** o cadastro procura o código também entre os **inativos**
  (`GET /produtos?codigos[]=<sku>&criterio=3`, medido: devolve só inativos) e recusa se achar, então o produto
  inativo **sem** `blingId` guardado não é mais duplicado; a busca por código que volta 200 **sem lista** falha
  fechada (não vira "não existe", que abriria o cadastro); e as buscas de contato vão com `criterio=1` (todos; o
  padrão `3` é "últimos incluídos") e **contato excluído (`situacao` "E") nunca recebe vínculo**. A busca
  `pesquisa=` pelo nome foi medida: acha o contato da Fortek com o padrão e com `criterio=1`.
- **Janela de milissegundos** entre o `POST` de estoque aceito e a marca `enviadoAoBlingEm`: um "Sincronizar
  estoque" no mesmo instante pode contar o ajuste em dobro no número LOCAL do Rise até o próximo clique (o Bling
  fica certo).
- **CNPJ alfanumérico** (o novo formato de 2026) não é tratado pela busca por CNPJ.

## Produto com composição (kit) (07/10/2026)

Pedido do dono em 07/10/2026: o Rise ganha produto do tipo **"Com composição"** (kit), feito de outros produtos do
Rise em quantidades, criado e editado no cadastro, importado do Bling com as peças e **exportado para o Bling com a
composição**. Até ali o kit só existia no anúncio do Mercado Livre (`dados.composicao` do rascunho, que continua
separado). Spec: `docs/superpowers/specs/2026-10-07-produto-com-composicao-design.md`; plano (9 tarefas, executado
inline): `docs/superpowers/plans/2026-10-07-produto-com-composicao.md`.

### O que o dono decidiu

- **Peça = produto já cadastrado no Rise, simples, Conferido e vinculado ao Bling** (`blingId`). Kit dentro de kit e
  variação ficam fora.
- **Estoque do kit calculado pelas peças** (o menor ⌊estoque da peça ÷ quantidade⌋; peça negativa conta 0), a mesma
  conta do estoque virtual do Bling.
- **Peso somado; medidas sugeridas e editáveis** (maior comprimento, maior largura, alturas somadas).
- **O kit criado no Rise vai ao Bling com a composição.**
- **Campo Tipo** (Simples / Com composição): desde 10/10/2026 **só em produto novo ou clonado**, embaixo da Unidade
  (ver "Ajustes de 10/10/2026").

### Onde mora cada parte

- **Banco** (migration `20261007_produto_composicao`, só aditiva): `enum TipoProduto`, `Produto.tipo` (padrão
  `SIMPLES`) e `ProdutoComponente` (`kitId` Cascade, `componenteId` **Restrict**, `quantidade`, `ordem`,
  `@@unique([kitId, componenteId])`).
- **Regras puras** (`src/lib/composicao.js`, sem imports): `estoqueDoKit`, `totaisDoKit`, `pesoEMedidasDoKit`,
  `ncmsDasPecas`, `validarComposicao` (lista não vazia, quantidade inteira 1..9999, total ≥ 2, sem repetir, sem o
  próprio produto).
- **Banco do kit** (`src/lib/composicaoBanco.js`): `lerPecasDoKit`, `pecasPermitidas`, `gravarComposicao` (troca a
  lista inteira e grava o estoque calculado), `recalcularKitsDasPecas`, `kitsQueUsam`, `prepararComposicaoDoCadastro`
  e `gravarComposicaoDoCadastro` (o Salvar do cadastro), `pecasParaKit` (busca da aba) e `pecaParaTela` (a peça num
  formato só, com preço, custo, peso, NCM e fornecedor padrão).
- **Tela:** `Composicao.jsx` (aba Composição: Componente, Código, Qtde, lixeira e "Adicionar outro item") e
  `AbasDoKit.jsx` (`FornecedoresDoKit` e `MedidasDoKit`), ligados em `FormularioProduto.jsx`.
- **Teste:** `npm run teste:composicao` (111) e o bloco "Composicao (kit)" do `teste:bling-sync`.

### Regras que custaram pensar

- **O estoque do kit é GRAVADO em `Produto.estoque` já calculado**, porque a lista, a foto mensal e a sincronização
  leem a coluna. É recalculado ao salvar o kit, na edição rápida de estoque de uma peça (na MESMA transação, para todo
  kit que a usa), no "Sincronizar estoque com Bling" (depois de gravar as peças; o kit guarda só o `blingSaldo`) e na
  importação. O recálculo grava por **SQL cru**, para o `atualizadoEm` do kit não subir (a lista ordena por ele e o
  envio ao Bling o usa para saber se o produto foi editado durante o envio).
- **Ajuste rápido de estoque num kit é recusado** ("calculado pelas peças"), e a célula da lista não abre o popup.
- **Peça usada em kit não é excluída**: `excluirProduto` recusa dizendo os kits, e o `Restrict` do banco é a última
  defesa. Apagar o kit leva as linhas de composição, não as peças.
- **Salvar:** a composição é conferida ANTES de gravar e gravada na mesma transação do produto. Formulário sem o campo
  `tipo` (aberto antes dele existir) mantém o tipo gravado: um padrão "SIMPLES" apagaria as peças de um kit sem
  ninguém pedir. Produto que é peça de algum kit não vira kit. Trocar um kit para Simples pede confirmação na tela e
  apaga as peças no Salvar (desde 10/10/2026 só no produto novo ou clonado: o salvo não mostra o Tipo).
- **Busca de peças:** só entra simples, Conferido e com `blingId`. Desde 10/10/2026 a lista mostra aptos e não aptos
  juntos (até 20 e 10), em ordem de código: o apto com o selo "Apto", o não apto cinza, sem clique, com TUDO o que falta
  ("Falta: validar no Rise · integrar com o Bling", ou "É um kit, não pode ser peça"; `faltasParaSerPeca`) e o link
  "Abrir". Antes os barrados só vinham quando nenhum era apto, e com o primeiro motivo.
- **Aba Fornecedores do kit é só leitura:** o fornecedor padrão de cada peça e, na falta dele, o **rascunho do Bling**
  (`fornecedorRascunho`, marcado "rascunho do Bling"; as peças importadas só têm ele). Custo total e venda total
  (valor × quantidade) ficam **incompletos**, nunca soma parcial, quando falta o valor de uma peça. A margem do
  "Preço venda" do kit usa o custo total. A tabela editável fica montada e escondida: vínculos que o kit já tinha
  continuam no envio (no produto novo ou clonado que VIRA kit ela é limpa; ver "Ajustes de 10/10/2026").
- **Peso e dimensões:** trocar as peças preenche o peso sempre e as medidas só no campo vazio ou que ainda tinha a
  sugestão anterior; **abrir o kit não muda nada gravado**. O quadro por peça mostra "sem dado" e o total diz
  "incompleto". O botão "Usar a sugestão nos campos" saiu em 10/10/2026.
- **NCM:** os NCMs das peças entram na lista do campo (cada um uma vez, com os SKUs que o usam).
- **Janela "Criar descrição" (vale para TODO produto):** usa só os fornecedores e concorrentes cadastrados na aba
  (salvos ou não) e os marcados na lupa. Até 07/10/2026 ela procurava o Nome no catálogo coletado inteiro e trazia
  concorrentes que não estavam na aba (o dono viu isso).
  - **Sem fornecedor nem concorrente, a janela funciona do mesmo jeito** (pedido do dono em 10/10/2026). A caixa da
    descrição fica aberta para digitar desde o início (é o mesmo `<textarea>` antes e depois da primeira tecla, para
    o cursor não sair dela), e o "Gerar com IA" fica liberado com o Nome preenchido. A IA recebe então os dados do
    próprio produto (`dadosDoProprioProduto`: Nome, Marca, Modelo e a descrição atual), com a regra
    `REGRA_SEM_REFERENCIAS` no pedido (fica no código, e não no prompt da biblioteca, para valer com qualquer
    prompt): especificação só a que estiver escrita nesses dados, nunca inventada. Peso e medidas da IA são
    ignorados nesse caso; valem só os do formulário. A janela avisa para conferir as especificações. A geração real
    sem referência ainda não foi vista (é paga): o primeiro uso é do dono.

### Ajustes de 10/10/2026 (18 pedidos do dono, aprovados um a um)

Plano: `docs/superpowers/plans/2026-10-10-kit-no-cadastro.md`. **Sem mudança no banco.** Conferido na tela com o
ZZ-TESTE-BLING como peça (os kits de teste foram apagados).

- **Topo do cadastro:** Unidade em cima e Tipo embaixo, ao lado da Situação; o **Tipo só aparece em produto novo ou
  clonado** (o salvo não vira kit nem volta a simples pela tela; o caminho para um kit novo é o Clonar). O link da Loja
  Integrada fica sempre na primeira coluna.
- **Virar kit** (`virarKit` em `FormularioProduto.jsx`): Unidade KIT; EAN, estoque mínimo e máximo, **fornecedores
  (a tabela escondida) e concorrentes** guardados e limpos (eram da peça: o Bling receberia o custo de uma peça como o
  do kit, e o selo de posição compararia o kit com a peça avulsa); todas as fotos passam a "não escolhida"; o preço e
  as medidas que vieram do clone contam como sugestão. **Voltar a Simples** (`voltarASimples`): Unidade UN, e tudo o
  que o kit limpou volta, inclusive código, preço, localização, peso e medidas que ainda tinham a sugestão do kit.
- **Produto de origem vira a primeira peça:** o do "Clonar" da lista e o do "Clonar a partir de um código" com
  produto do Rise (`origemId`), quantidade 1, se for apto (`pecaDeOrigemParaKit`). Senão, aviso âmbar na aba
  Composição: "O produto de origem 101010 não entrou no kit: falta validar no Rise." O "Clonar a partir de um código"
  copia o código da peça para o campo: ao virar kit ele conta como sugestão e é trocado pelo `{sku}_N`.
- **Sugestões nos campos** (`aplicarSugestoesDoKit`, regras em `textosDasSugestoes`): código `{sku}_{N}` com UMA peça e
  2+ unidades (milhar com ponto, como os kits do Bling: `codigoSugeridoDoKit`; com várias peças, vazio; só em produto
  novo); preço = venda total das peças (soma incompleta não sugere); medidas; localização. **O digitado nunca é
  apagado:** o campo só recebe a sugestão vazio ou com a última sugestão (`sugeridos`). A chave aplicada fica num ref
  (`ultimaChaveDasSugestoes`), e não numa "primeira passada": o modo estrito roda o efeito duas vezes, e abrir um kit
  não pode mudar o que está gravado.
- **Localização do kit** (`localizacaoDoKit`, regra revista na terceira rodada, abaixo): **automática e travada**, a das
  peças. Gravada pelo servidor no Salvar (`localizacaoDoKitNoSalvar`). **A peça que muda de lugar (ou de código) leva
  junto TODOS os kits que a usam** (`propagarLocalizacaoDaPeca`, SQL cru, sem mexer no `atualizadoEm` do kit): no Salvar da
  peça e na edição rápida da lista, na mesma transação. Kit gravado antes da regra fica com o texto antigo gravado até o
  próximo Salvar dele ou até uma peça mudar de lugar; a tela e a lista já mostram o texto novo (calculado das peças).
  Coluna Localização na tabela de peças.
- **Fotos das peças:** cada peça que ENTRA traz as fotos dela, todas sem check (`trazerFotosDaPeca`); a peça de origem
  já tem as fotos no painel (`daOrigem`) e não baixa de novo; peça que sai leva as fotos dela ainda sem check (as da
  origem ficam). Abrir um kit não traz nada. Teto do painel (150) com aviso.
- **Documentos das peças** (`DocumentosDasPecas` em `AbasDoKit.jsx`, `documentosDasPecas`): seção na aba Documentos
  técnicos, por peça, com baixar pelo nome real e, desde a segunda rodada, o "Anexar a este produto" (abaixo). O bloco
  "Documentos" da descrição da Loja Integrada do kit leva os do kit e os das peças, sem repetir nome
  (`documentosDoProduto`, só com `APP_URL_PUBLICA`).
- **Descrição:** as peças viram abas de referência na janela "Criar descrição" ("Peça ×5", ponto roxo, com a descrição
  do cadastro, especificações lidas dela e o link para a peça; `descricoesDasPecas`), e vão para a IA
  (`lerPecasParaDescricao` em `ia/anuncio.js`, como `<peca_do_kit>` com a quantidade). Os **"Itens inclusos" saem das
  peças**, com as quantidades, e não da IA. A geração real com peças ainda não foi vista (é paga).
- **Indicadores de estoque:** kits ficam fora do "Valor do estoque a custo" e da "Receita potencial" (o estoque deles é
  o das peças, que já estão na soma); a tela diz quantos ficaram de fora (`kitsFora`).
- **Mensagem do Salvar recusado some ao mexer no formulário** (`erroDispensado`); o próximo Salvar mostra a nova.
- **DEFEITO ACHADO E CORRIGIDO (vinha de antes):** depois de um Salvar recusado, o reset do React 19 devolve cada
  **lista** (`<select>`) ao valor de quando foi montada (mudar o `defaultValue` depois não muda isso), e uma lista
  controlada volta para a primeira opção. Um kit novo recusado (código vazio) voltava a Unidade para UN e o Tipo para
  Simples sem a tela mostrar, e o Salvar seguinte **gravava um produto simples, sem as peças**. Agora o Salvar recusado
  remonta os campos com o que foi enviado (`setVersao`, como o `aplicar`), e o Tipo é `defaultValue` + `key` (remonta a
  cada troca). Vale para as outras listas do formulário (Origem, Tipo de produção, Tipo do item).
  - **Ao testar a troca do Tipo por script ou pela ferramenta de formulário logo depois de reiniciar o servidor**, a
    troca pode não chegar ao estado: no modo de desenvolvimento a página demora a ligar o React na primeira abertura
    (compila tudo). Com a página carregada responde normal (conferido em 10/10/2026).

### Segunda rodada de 10/10/2026 (4 pedidos do dono)

- **"Anexar a este produto" só no kit**, ao lado de cada documento e certificado das PEÇAS (`anexarDocumentoDaPeca` em
  `acoes.js`): copia o arquivo para o lote do kit e ele entra como "a salvar"; só o Salvar grava. O que o kit já tem com
  o mesmo nome aparece como "Anexado". **Não existe nos documentos de fornecedor e concorrente** (decisão do dono: esses
  ele baixa e confere antes), nem no produto simples.
- **Salvar um produto NOVO volta para a lista** (`/produtos?novo=<id>`), como o existente já fazia. A lista ordena pelo
  último alterado, então ele vem no topo, com fundo verde que some sozinho (animação CSS `riseLinhaNova`, sem estado). O
  que não foi gravado (fotos, documentos, fornecedores, concorrentes) aparece num aviso no alto da lista
  (`TEXTO_DO_AVISO` em `produtos/page.jsx`); antes aparecia na tela do produto.
- **"!" no kit quando uma peça muda** (`mudancasDaPeca` em `composicao.js`, `retratoDaPeca` e `mudancasDosKits` em
  `composicaoBanco.js`; coluna `ProdutoComponente.retrato`, migration `20261010_kit_retrato_das_pecas`):
  - O retrato de cada peça é gravado em todo Salvar do kit (`gravarComposicao`): nome, md5 da descrição, preço de venda,
    peso, medidas, NCM, situação, Conferido, md5 e quantidade das fotos (só `papel: FOTO`) e nomes dos documentos.
    **Custo, estoque e localização ficam de fora** (decisão do dono).
  - Na lista, um "!" âmbar ao lado do ícone de conferido do kit, com a contagem no `title`. Ao abrir o kit, um quadro
    âmbar no topo lista o que mudou em cada peça ("Preço de venda: R$ 16,00 → R$ 17,00", "Descrição alterada",
    "Fotos: 3 → 4", "Documentos: novo X"). **Salvar o kit apaga o "!"**: não há botão "Marcar como revisado", porque
    toda mudança só vale no Salvar.
  - **A migration preencheu o retrato dos kits que já existiam**, então eles começam sem "!". O SQL repete o formato do
    `retratoDaPeca` (md5, fotos em `COLLATE "C"`, documentos em lista): **mudar um pede mudar o outro**, senão todo kit
    antigo acende o "!" sem nada ter mudado. O teste confere o md5 do código.
  - **Quebra de linha da descrição uniformizada em "\n" antes do md5** (no código e no SQL). O navegador manda o texto
    do `<textarea>` com "\r\n", e salvar a peça pelo formulário sem mexer na descrição acendia "Descrição alterada"
    (visto no teste de 10/10/2026). A migration foi corrigida antes de ir para a VPS; no PC, o registro dela em
    `_prisma_migrations` teve o `checksum` atualizado e o preenchimento foi refeito.
- **Toda mudança do produto só vale no Salvar, documentos inclusive** (pedido do dono em 10/10/2026). Fotos,
  fornecedores, concorrentes, composição e reserva já esperavam o Salvar; a exceção eram os documentos do produto JÁ
  EXISTENTE, que gravavam e apagavam na hora (`enviarArquivo`/`removerArquivo`, que o cadastro não usa mais).
  - `DocumentosDoProduto` (`FormularioProduto.jsx`) serve produto novo e existente: o gravado tem baixar e Excluir, que
    só RISCA ("excluído ao salvar", `documentosExcluidos`, com "Desfazer"); o enviado ou anexado entra no lote como "a
    salvar". Cancelar descarta tudo.
  - No Salvar do existente: `excluirDocumentosMarcados` (só documento ou certificado DESTE produto) e `gravarTemporarios`
    (agora com a ordem depois dos que já existem), **depois das fotos**: `moverTemporarios` apaga o lote inteiro no fim.
  - O "Enviar arquivo" espera as fotos do produto carregarem (`carregandoFotosDoProduto`): elas criam o lote, e um
    segundo lote, criado antes, ficaria órfão.
  - Continuam gravando na hora, por não serem dados do produto: o cadastro rápido de fornecedor e concorrente (o vínculo
    espera o Salvar), a biblioteca de prompts e as telas fora do cadastro (edição rápida da lista, Conferido, canais).

### Terceira rodada de 10/10/2026 (4 pedidos do dono)

- **Garantia (meses) sugerida em 3** (`garantiaInicial` em `FormularioProduto.jsx`): só no produto NOVO que **não veio
  de um clone**, e só no estado inicial (depois de um Salvar recusado o campo volta com o que foi enviado, e quem
  apagou os 3 não os vê de volta). **O clone traz a garantia do produto clonado, mesmo vazia** (o dono corrigiu isso no
  teste de 10/10/2026): vale para o "Clonar" da lista e para o "Clonar a partir de um código" com produto do Rise
  (`forcarOrigem` em `aplicar`, porque o `trazidos` ignora valor vazio e deixaria os 3 sugeridos); produto de
  fornecedor ou concorrente não tem garantia cadastrada e fica com os 3. **Produto já salvo com o campo vazio não
  muda**: o próximo Salvar gravaria 3 sem o dono ter escolhido.
- **Localização do kit com várias peças** (`localizacaoDoKit`): `100101(F9) / 101010(H2)`, na ordem da aba Composição;
  peça sem localização entra só com o código; **acima de 40 caracteres** (`LIMITE_DA_LOCALIZACAO`, o mesmo da edição
  rápida e uma margem para o Bling, cujo limite não foi medido) vira "Verificar a aba composição". Uma peça só continua
  sendo o lugar dela, sem o código. O campo é **travado** com 1 ou mais peças e **editável** sem nenhuma.
  - **Na lista:** a célula do kit (de uma ou de várias peças) **não tem lápis**, fica numa linha só (`max-w-44`, com
    reticências, sem expandir a coluna) e **abre o popup** `PopupPecasDoKit` (em `EdicaoRapida.jsx`) com código, peça
    (link para o cadastro), quantidade e localização de cada peça, só consulta. A página lê as peças dos kits da página
    numa consulta só e calcula o texto com a mesma regra do cadastro (não lê o gravado).
  - `gravarLocalizacao` (edição rápida) recusa **qualquer** kit ("A localização de um kit vem das peças dele"); `ehKit`
    substituiu `ehKitDeUmaPeca`.
- **Janelas só fecham com clique que COMEÇA e TERMINA no fundo** (`propsDoFundo` em `src/lib/fundoDaJanela.js`; ver
  "Padrões do projeto"): aplicado nos 22 fundos que fechavam por `target === currentTarget`, no detalhe do Mercados
  (que tinha o mesmo defeito por `stopPropagation`) e na busca por código do cadastro (que não fechava ao clicar fora).
  **Ficaram como estão**, de propósito: as camadas invisíveis dos menus, a barra lateral do celular, os visualizadores de
  foto (fecham com qualquer clique, por desenho) e os dois cadastros rápidos (fornecedor e concorrente), que são
  formulários grandes sem confirmação de saída e perderiam o que foi digitado.

### Bling

- **Importar** um kit (formato `E`) já grava as peças (`resolverPecasDoKit`: pelo `blingId` guardado ou pelo código);
  só entra se todas existem no Rise. `scripts/composicao-do-bling.js <código>` preenche as peças de um kit importado
  antes disso (rodado no 990204: 3 peças, estoque 9).
- **"Composição" é um campo da sincronização**, comparado como texto ("CÓDIGO xQTD; ..." por código, em maiúsculas).
  A `estrutura` do Bling só traz o id de cada peça: a leitura busca o código de cada uma (`GET /produtos/{id}`, até 20;
  peça que falha = erro de leitura, nunca "sem composição", senão um kit lido pela metade pareceria diferente).
- **A assinatura só leva a composição quando ela existe**: sem isso, todo produto simples já sincronizado acenderia o
  "!" sem nada ter mudado (há um teste contra a conta antiga).
- **Cadastrar um kit:** `POST /produtos` com `formato: "E"` e `estrutura: { tipoEstoque: "V", componentes: [{ produto:
  { id }, quantidade }] }`. **Sincronizar** com a composição diferente: `PATCH` com a `estrutura` inteira, mantendo o
  `tipoEstoque` que o Bling tinha.
- **Os ids das peças saem da busca por código FEITA NO ENVIO (Emenda 11)**, nunca do `blingId` guardado. Peça ausente,
  repetida ou que é kit no Bling recusa o envio inteiro antes de escrever.
- **Kit no Rise cujo código é produto SIMPLES no Bling: recusado, não convertido.** O produto do Bling tem estoque e
  anúncios próprios; virar kit pelo Rise é decisão que o dono faz no Bling.

### Teste real de 07/10/2026 (com OK do dono, só no produto de teste)

Travas abertas só no processo de um script temporário (`BLING_ESCRITA=true BLING_ESCRITA_CODIGOS=ZZ-TESTE-KIT`; o
script recusava qualquer outra lista), apagado depois.
- **Leitura do 990204** (`GET /produtos/16593700269`): `formato "E"`, `estrutura: { tipoEstoque: "V",
  lancamentoEstoque: "", componentes: [{ produto: { id }, quantidade: 1 }, ...] }`, quantidade numérica. Produto
  simples também traz `estrutura` (vazia: `tipoEstoque: ""`, `componentes: []`).
- **ZZ-TESTE-BLING foi marcado Conferido** no Rise (exigência para ser peça), e o **`ZZ-TESTE-KIT`** criado com ele ×2.
- **Cadastrar:** `POST` → 201, id **16716767841**. O Bling guardou `formato "E"`, a estrutura com a peça
  (16715406765) ×2 e calculou o saldo virtual **3** (6 ÷ 2), igual ao do Rise. O pop-up logo depois: só a Origem
  como "só no Bling" (o Bling põe 0 por padrão), nenhuma divergência.
- **Mudar para ×3 e Sincronizar:** `PATCH` só com a `estrutura` → 200. No Bling mudaram só a `estrutura` (×2 → ×3, o
  `tipoEstoque "V"` mantido) e o saldo calculado (3 → 2). O Rise ficou com estoque 2 e o pop-up sem divergência.
- **ZZ-TESTE-KIT fica no Bling e no Rise** até o dono apagar (junto do ZZ-TESTE-BLING, que agora é peça dele: no Rise
  o kit tem que sair antes da peça).
- **Pop-up real do 990204** (só leitura): "Nenhuma diferença: 19 campos iguais", composição incluída, saldo 9 nos dois.

### Pendências

- As peças do 990204 (120706, 120809, 120732) **não estão Conferidas** e só têm o fornecedor em rascunho do Bling: o
  backfill da importação não exigia isso. Ao salvar uma delas, o rascunho vira vínculo de verdade. A correia (120809)
  não tem peso nem medidas cadastrados, e a sugestão de peso/medidas do kit fica incompleta.
- Kit dentro de kit, variação e o anúncio de kit do ML (`dados.composicao`) continuam separados do produto kit.

### Kit de composição pelo cadastro, um anúncio por vários caminhos (22/11/2026, NO AR em 22.11.2026.136)

Pedido do dono ao querer anunciar 1 conector DB25 macho (901202) + 1 fêmea (901201): "o kit deve sempre ser montado no rise
antes, pois tenho que definir o código, ter as localizações para facilitar a separação do produto ... também tem que criar kit
no bling". Spec `docs/superpowers/specs/2026-11-22-kit-de-composicao-no-ml-design.md`, plano
`docs/superpowers/plans/2026-11-22-kit-de-composicao-no-ml.md` (8 tarefas, inline, commits `617a1fd`..`526553e`).

- **Por quê:** o kit de produtos diferentes montado no EDITOR do ML entrava errado nas vendas (`casarItens` casa com o produto
  principal e multiplica pela soma das quantidades: 1 macho + 1 fêmea viraria 2 machos) e não tinha código nem localização no
  Rise. **Decisão A1:** o editor só aceita o "Kit de N" do mesmo produto; `ehKitMisto`/`RECUSA_DO_KIT_MISTO`
  (`ml/kitsNaDescricao.js`) recusam na ação `salvarAnuncioML` e no "Incluir" do `BlocoComposicao`. O `salvarRascunhoML` segue
  aceitando de propósito: o legado misto continua lido, publicado e excluído, e os testes da publicação o montam por ele.
- **Cadastro do produto kit:** estoque mínimo e máximo escondidos (montados num `div hidden/contents`); **NCM = o da peça de
  maior quantidade** (`ncmDoKit` em `composicao.js`; empate, a primeira; decisão B1), sugerido pela mesma regra `sugeridos` dos
  outros campos (respeita o digitado); "Soma das peças: R$ X" embaixo do preço quando ele difere da soma; o link da peça na aba
  Fornecedores em azul, abrindo em nova aba.
- **Popup "Anúncios do Mercado Livre" em 3 blocos** (`BLOCOS_DO_POPUP` em `JanelaAnuncioML.jsx`): "Anúncio do produto",
  "Anúncios em kit" e "Anúncios com composição", cada um com título e borda, bloco vazio some. O grupo vem do servidor
  (`grupoDoAnuncioML`: tipo COMPOSICAO do produto ou misto do editor = composição). A segunda linha mostra "2 unidades" ou
  "1× 901202 + 1× 901201". **Um anúncio, vários caminhos:** `anunciosDeComposicaoDoProduto` traz os anúncios dos produtos kit
  que usam o produto como peça (e os mistos antigos do editor, pelo `array_contains` dos itens), separado de
  `anunciosMLDoProduto` para não mexer na conta das variantes nem nos duplicados do "Novo anúncio". Nessas linhas
  (`doProprioProduto: false`) não há clonar nem excluir. Lista do ML: selo "Kit de composição" e "Kit de N unidades".
- **O "!" do anúncio do kit:** `estadoDoIconeML(..., { pecasDoKit })` com as mudanças do retrato do último Salvar do produto
  kit (`mudancasDosKits`); **só o "Preço de venda" conta** (o `campo` é o rótulo do retrato, não a chave), com o antes e o depois
  no motivo ("peças do kit mudaram: 901202 (Preço de venda: R$ 14,90 → R$ 16,90)"). Vale no popup (pela peça e pelo kit), na
  lista do ML e no ícone do ML do produto kit na lista de Produtos; a peça não acende pelo kit. Salvar o kit renova o retrato.
- **Roteiro do ML v13:** kit de produtos diferentes vai para o cadastro antes da proposta.
- **Conferido no PC** (dados ZZ, apagados): o cadastro de um kit novo sem salvar, o popup em 3 blocos abrindo o anúncio do
  kit pela peça, os selos da lista e o "!" na linha do kit depois de mudar o preço da peça.
- **Revisão (code-reviewer, contexto novo) e o que entrou dela:** o popup recebia os anúncios dos kits na MESMA lista e decidia
  por `anuncios.length`/`anuncios[0]`: a peça só com kit abria direto o anúncio do kit e o "Novo anúncio" pulava a conta do ML.
  Corrigido: a ação devolve `anuncios` (do próprio produto) e `deComposicao` à parte, e a peça que está num kit com anúncio
  sempre vê a lista (conferido na tela). **Ficaram como decisão:** o Salvar do misto antigo é recusado (a spec manda; o único
  é o 258262); o "!" das peças vale também no rascunho do kit (o preço ainda não foi ao ML, mas sai da soma velha).
  **Menores adiados:** a lista do ML mostra "?" no `title` das peças do misto antigo; "Kit de N" de um produto que já é kit cai
  no bloco de composição; um item único de OUTRO produto no editor passa a trava (vira o Kit de N dele); kit antigo com mínimo
  ou máximo gravado mantém o valor escondido; a lista do ML lê as peças de todos os anúncios antes de paginar.
- **NO AR em 22.11.2026.136** (`97d4deb`); o rascunho 258262 foi excluído na VPS no mesmo dia (decisão C1, "Sobe e exclui").
  **Falta:** o primeiro uso real, que é o dono criar o kit DB25 macho + fêmea em Produtos e o anúncio do ML dele.
- **Kit DB25 criado na VPS (22/11/2026, por SSH):** `258262` (o código ficou livre depois de o rascunho ser excluído), pelas
  funções do Salvar do kit: 1× 901202 + 1× 901201, R$ 29,80, NCM do macho, localização das peças, a descrição aprovada, não
  Conferido e sem Bling. Nasceu sem fotos, categoria e SEO (o script veio antes do `criarKit`) e foi **completado depois do
  deploy 137**: as 9 fotos das peças (5 do macho, 4 da fêmea) copiadas e marcadas, a categoria `24473350` e a família da peça,
  e o SEO no padrão das peças ("KIT CONECTOR DB25 MACHO E FÊMEA PAINEL PARA CABO FLAT"). Falta o dono: foto do kit montado,
  Conferir, Cadastrar no Bling e o anúncio do ML.
- **Segunda leva (22/11/2026, NO AR em 22.11.2026.137, commits `7ca348c` e `d238134`), pedidos do dono ao ver o 258262:**
  - Aba Fornecedores do kit: colunas **"Preço venda"** (o de cada peça) e **"Link Rise"** (abre a peça já na aba
    Fornecedores/Concorrentes, em nova janela). A página do produto passou a aceitar **`?aba=`** (`abaInicial` do
    `FormularioProduto`; só ids de `ABAS` valem).
  - **Fotos das peças entram MARCADAS** no kit (`trazerFotosDaPeca`, `finalizada: true`; era sem check desde 10/10/2026). A peça
    que sai leva todas as fotos que trouxe.
  - **Categoria sugerida pela peça de maior quantidade** (`categoriasDoKit` em `composicao.js`): a faixa da aba Categorias
    (`CategoriasDaLoja`, que ganhou `rotulo`/`botao`) mostra "PEÇA DO KIT sugere: as categorias da peça X · Usar as da peça";
    a proposta continua tendo a vez.
  - **MCP `criarKit`** (`src/lib/kitDeComposicao.js` + `mcp/canais.js`): o nome, as peças com as quantidades, a descrição e o
    SEO que o Claude escreve (Opção 1 do dono). O Rise faz o resto pelas funções do Salvar: código 25xxxx, preço pela soma, NCM,
    categorias e família do estoque da peça de maior quantidade, peso, medidas, localização e estoque, "Itens inclusos" e
    "Garantia" acrescentados, as fotos das peças **copiadas para a pasta do kit e marcadas** (a primeira principal; teto de 100).
    Nasce não Conferido e sem Bling. Recusa sem editar o cadastro, peça não apta (simples, Conferida, com Bling) ou nome
    repetido. Roteiro do ML v14 manda usá-la. Conferido no PC com um kit de teste (2× 100101, apagado): as 7 fotos marcadas, o
    `?aba=`, as colunas, a faixa de categorias e o SEO.

## Canais de Venda: Loja Integrada (06 a 07/10/2026)

Pedido do dono em 06/10/2026: o Rise passa a ser a origem do **conteúdo** dos produtos da Loja Integrada (LI), na
mesma sequência do Bling e do Mercado Livre (ícone na lista, pop-up de diferenças, travas, teste com um produto, depois
liberar). A NF-e é emitida **pela própria LI**, então NCM e GTIN têm que chegar certos. Spec:
`docs/superpowers/specs/2026-10-06-loja-integrada-design.md`; plano: `docs/superpowers/plans/2026-10-06-loja-integrada.md`;
levantamento da API, da NF-e, do SEO e **das medições na loja real** (seção 8):
`docs/superpowers/investigacoes/2026-10-06-loja-integrada-levantamento.md`. **A escrita segue travada** (`LI_ESCRITA=false`).

### O que o dono decidiu (06/10/2026)

- **O Bling continua dono de ESTOQUE e PEDIDOS na LI** (canal `Loja_Integrada` 203478870, confirmado pelo dono).
  O Rise **nunca** escreve `produto_estoque`. **O PREÇO passou para o Rise em 07/10/2026** (decisão do dono: o Bling não
  mandava preço à LI, e o Sincronizar do Rise já muda o preço no Bling): o Sincronizar e o Cadastrar mandam o **preço de
  venda** (`precoVenda`, o normal) por `PUT /produto_preco/{id}`, lendo antes o que a LI tem e devolvendo `custo`,
  `promocional` e `sob_consulta` como estavam (o PUT pode zerar chave ausente; não medido). O preço entra na comparação
  (campo "Preço") e na assinatura; vazio no Rise não apaga. **Um preço só para tudo, escolha do dono:** o 100101 custava
  R$ 38,90 no Rise e R$ 49,00 na loja (o preço da loja no vínculo do Bling), e o próximo Sincronizar o leva a 38,90.
  **Medido em 07/10/2026 (ok do dono), no ZZ-TESTE-BLING (404349127):** `PUT /produto_preco/404349127` com
  `{cheio: 16, custo: null, promocional: null, sob_consulta: false}` → 200; a LI guardou `cheio` "16.0000" e o detalhe do
  produto passou a mostrar `preco_cheio` 16. Estoque (6), custo, promocional e `ativo` não mudaram. Só o preço foi enviado
  (os outros campos já estavam iguais). **Não medido:** se o Bling sobrescreve depois com o preço do vínculo (15).
- **Só Produto Conferido** vincula, cadastra e sincroniza (conferido no servidor em toda ação).
- **Fotos e documentos esperam a VPS** (a LI só aceita imagem por URL pública). O bloco "Documentos" da descrição está
  pronto e desligado enquanto `APP_URL_PUBLICA` estiver vazio.
- Os **44 produtos que só existem na LI** ficam ignorados; no NCM **o Rise vence** (77 divergentes medidos).
- **Abordagem híbrida:** editor por abas (molde do ML) + ícone com selo e pop-up de diferenças (molde do Bling).
- **Categorias ao vivo:** a lista vem da LI na hora (o dono está renovando a árvore do site), em árvore, várias por produto.

### Medido na LI real em 07/10/2026 (produto de teste `ZZ-TESTE-LI`, id 404334430, inativo; fica até o dono apagar)

- **Origem (`icms_origin_code`) e tipo de produção (`production_type`) NÃO são graváveis pela API**: o `PUT` do produto
  os ignora (200), o `PATCH` dá 405 e o `POST` do cadastro também os ignora (medido em 07/10/2026 com `ZZ-TESTE-LI-2` e
  `ZZ-TESTE-LI-3`, inativos na LI até o dono apagar). Saída prática: o padrão do emissor nas configurações de NF-e da LI. Ficaram **só leitura**: o pop-up compara com o cadastro e avisa "ajuste no painel da
  LI"; não contam como divergência (o selo nunca apagaria). `Produto.tipoProducao` existe para essa comparação.
- **SEO só pelo `PUT /v1/seo/{id}`** (o `PUT` do produto ignora `seo_title`/`seo_description`).
- **`PUT` do produto inteiro:** aceita até as chaves só de leitura, mas o Rise as tira (`CHAVES_SO_LEITURA`): devolver
  `preco_cheio`/`estoque_quantidade` lidos segundos antes desfaria o Bling. **`categorias: []` e `marca: null` explícitos
  APAGAM**; sem a chave, mantém. Lista vazia no Rise nunca entra no corpo.
- **Medidas só inteiras** (decimal = 400 com corpo vazio): o envio faz `Math.ceil`. Nome até 255. NCM guardado como
  enviado (vai `8537.10.20`). SKU repetido no `POST` = **400** com `error[].sku` (não 409). `?sku=` filtra.
- **`/alias?replace_main=true`** muda o `url` (301 do antigo) e **mantém o `apelido`**: o slug atual é o `url`.
- `descricao_completa` preserva `<h2>`, `<ul>`, `&amp;` e `<a href>` byte a byte.

### Onde mora cada parte

- **Lib** (`src/lib/canaisDeVenda/li/`): `slug.js`, `seo.js`, `descricao.js` (HTML: texto escapado, Especificações,
  Documentos, frases), `campos.js` (normalização dos dois lados, assinatura, diferenças, avisos fiscais; **só servidor**),
  `corpo.js` (POST e mesclagem do PUT), `rascunho.js`, `esquema.js` (zod), `validacao.js` (`ABAS_LI`), `banco.js`
  (rascunho, vínculo pelo SKU, lista), `cliente.js` (as duas travas), `leitura.js` (busca, detalhe, categorias, marcas,
  pop-up), `envio.js` (Sincronizar e Cadastrar), `estado.js` (ícone), `apresentacao.js` (o único que o navegador importa),
  `rotulos.js`. O cliente HTTP, a paginação e os normalizadores do handoff ficam em `src/lib/integracoes/lojaIntegrada/`.
- **Tela:** `src/app/canais-de-venda/loja-integrada/` (lista, `novo`, `[id]`, `acoes.js`),
  `src/app/produtos/acoes-li.js`, `src/components/anuncios/li/` (editor por abas, `ArvoreDeCategorias`, `JanelaAnuncioLI`)
  e `src/components/produtos/IconeLojaIntegrada.jsx`. O ícone da lista abre o editor direto (o pop-up de diferenças
  `JanelaLojaIntegrada` foi apagado em 07/10/2026: virou a aba Divergências).
- **Banco:** migration `20261006_loja_integrada` (`Produto.tipoProducao`, `CopiaProdutoCanal`). O rascunho mora em `Anuncio`
  (canal LOJA_INTEGRADA, **um por produto**, índice parcial `Anuncio_um_por_produto`): título e descrição em coluna, o resto
  (slug, marca, categorias, destaque, vídeo, SEO, especificações) em `dados`. Anúncio vinculado (PUBLICADO) **continua
  editável**: é dele que o Sincronizar lê.
- **Teste:** `npm run teste:li-sync` (LI falsa em `scripts/lib/lojaIntegradaFalsa.js`, que reproduz o medido e é **mais dura**
  que a real só em `CHAVES_SO_LEITURA`; Postgres, só escreve produtos `ZZ-LI-*`).

### Fluxos

- **Descrição (pedido do dono em 07/10/2026):** é sempre a do **cadastro do produto** (`descricaoBase`); o anúncio
  não a edita (a aba Descrição é só leitura, com "Editar no produto"). Vai com **fonte 16** e **títulos em negrito** (a
  1ª linha em maiúsculas e as linhas que terminam em dois-pontos, como "Especificações técnicas:" e "Itens inclusos:
  (Cód:...)"). A seção **"Documentos / Arquivos para download:"** entra logo abaixo de "Especificações técnicas:"; sem
  ela, acima de "Garantia:"; sem as duas, no fim (só com `APP_URL_PUBLICA`). O bloco automático de Especificações e a
  prévia separada saíram. A formatação não acende o selo (a comparação é pelo texto).
- **Editor = pop-up (07/10/2026):** ao abrir, o editor lê a loja (`abrirJanelaLI`, só leitura). Abas, nesta ordem:
  **Divergências** (só quando há campo "diferente"; "só tem na loja" não conta) / Características / Imagens / Descrição / Categorias / Peso e dimensões /
  Tributação / SEO / Prévia e sincronização (nomes iguais aos do cadastro de Produto). A comparação é do anúncio **salvo** com a loja. No rodapé, **"Sincronizar com a
  LI"** ("Cadastrar na LI" se o código não está na loja), sob as mesmas travas; com alteração na tela pergunta "Salvar e
  sincronizar" (sem opção de enviar sem salvar). "Editar produto" (Descrição, Fiscal, Envio) abre o cadastro na mesma
  aba e, com alteração não salva, pergunta (Salvar e abrir / Abrir sem salvar / Cancelar).
- **Aba Fiscal:** aviso grande do que mudar **no painel da LI** (origem e tipo de produção vazios ou diferentes; a API
  não os grava), com o link `https://app.lojaintegrada.com.br/catalogo/produto/{idExterno}/editar`. O alerta "sem
  GTIN" considera o GTIN que já está na loja (`gtinDaLI`).
- **Aba SEO:** (o Tag Title não tem ícone de lista: o dono dispensou) nomes e ordem da LI (Tag Title, Meta Tag Description, URL do produto), contador "54 de 70 caracteres".
  **Title e description são OBRIGATÓRIOS** (bloqueiam Sincronizar e Cadastrar) e travados no campo: 70 e **160** (o que o
  Google mostra; `LIMITE_DA_DESCRIPTION_SEO`, que também é o corte do envio, era 250). Sem "Usar padrão": um **ícone de
  lista** ao lado de cada campo, no molde do "Escolher o título" do cadastro, traz o nome do produto, o SEO dos
  concorrentes salvos (`seoConcorrentes.js`, de `ProdutoColetado.seo`, cortado na frase) e, na description, "Gerar com
  IA" (3 opções, pede 140-160 e aceita 130-160: `gerarDescriptionsSeo` em `ia/anuncio.js`).
- **Aba Imagens** (07/10/2026), depois de Características (a antiga Geral): marcar e ordenar as fotos validadas do
  produto (`fotosDoProduto`, só `papel: FOTO`; a capa é a primeira), guardadas em `rascunho.imagens`. Desde 21/10/2026
  o **Sincronizar e o Cadastrar enviam as fotos** (ver "Fotos na loja", abaixo); elas não entram na assinatura. **Mais tarde no mesmo
  dia o dono tirou a escolha** ("todas as fotos sempre vão para a LI"): a aba só mostra as fotos validadas, na ordem do
  cadastro, a principal como capa; `rascunho.imagens` ficou sem uso. Anúncio novo nasce
  com todas as fotos, a principal na frente.
- **Categorias pela IA** (pedido do dono em 07/10/2026): botão "Sugerir com IA" na aba Categorias. A IA recebe o nome,
  a marca, a descrição e a árvore da loja inteira ("id: caminho", uma por linha) e devolve até 3 ids com um motivo
  (`sugerirCategoriasIA` em `ia/anuncio.js`, regras puras em `li/categorias.js`). Id que não existe na árvore sai, e o
  caminho mostrado vem da árvore, nunca do texto da IA. Nada é marcado até "Marcar estas", que marca **só as sugeridas**
  (sem as categorias-pai, ver "O pai da categoria não conta") e mantém as que já estavam marcadas. Gravar continua
  sendo o Salvar. **A chamada real nunca foi vista** (é paga; o primeiro uso é do dono).
- **O pai da categoria não conta** (pedido do dono em 24/10/2026, a partir do 100105: o pop-up acusava "Categorias:
  diferente" com o Rise em "Placas Embarcadas" + "01 - Placas Arduino" e a loja só na filha). Marcar a filha no painel da
  LI **não marca o pai**, e a loja mostra o produto na página do pai sozinha (medido: "Placas Embarcadas" lista os 22
  produtos de "01 - Placas Arduino"). `semAncestraisRedundantes` (`li/categorias.js`, pura, no lugar de `comAncestrais`)
  tira da lista a categoria que é pai ou avó de outra da mesma lista (pai sozinho fica; id fora da árvore fica; a ordem
  se mantém). **Vale na comparação e no envio, nunca no rascunho:** o pop-up (`lerParaPopupLI`) e o Sincronizar
  (`sincronizarProdutoLI`) comparam os DOIS lados já sem o pai, então produto antigo da loja com pai + filha (o 100101)
  também não acusa nada e o Sincronizar não mexe; o Cadastrar e o PUT mandam só a mais específica (`contextoDoEnvio`). O
  rascunho e a **assinatura do ícone seguem com o que foi marcado**, para nenhum produto já sincronizado acender o "!".
  A sugestão da IA e a proposta de anúncio da LI (`gravarPropostaLI`) param de pôr o pai.
- **URL (slug):** produto que **já está na loja mantém a URL de hoje** (decisão do dono em 07/10/2026, que desfez a
  de trocar pela do nome: o Google já indexou). O slug saiu dos campos comparados e o Sincronizar **não chama mais o
  `/alias`**. Só o produto novo nasce com `slugDe(nome)`, como `apelido` no Cadastrar. A aba SEO mostra a URL de hoje
  (`vinculo.urlExterna`, que pode ser `/produto/<slug>.html`) ou a que vai nascer do nome.
- **MPN sempre em branco** (07/10/2026): é o código de peça do fabricante e não se aplica aos produtos da loja. O
  Rise mandava o Modelo do cadastro como MPN (o 100101 foi com "UNO R3 SMD CH340"); agora o MPN do Rise é vazio, valor
  na loja conta como diferença e o Sincronizar limpa com `mpn: ""` (`CAMPOS_QUE_LIMPAM_LI`). **Limpar com texto vazio
  ainda não foi medido na LI real.**
- **Frases fixas saíram da LI** (07/10/2026): não entram na descrição nem na assinatura, e a página de configurações
  do canal foi apagada. As do Mercado Livre continuam.
- **Vínculo:** a primeira leitura de um produto Conferido que já existe na LI grava `idExterno`, `urlExterna` e o
  link em `Produto.urlLojaIntegrada`; categorias e destaque **vêm da loja** para o rascunho (o slug não).
- **Sincronizar** (etapas: trava, leitura, marca, produto, seo, slug, gravação): só os campos diferentes; marca achada sem
  caixa e sem acento (`POST /marca` só se não houver); categoria do rascunho que sumiu da loja sai do envio
  (`categoriasIgnoradas`); cópia do GET em `CopiaProdutoCanal` (3 por produto) antes do PUT; falha depois da trava deixa o
  anúncio em ERRO com a etapa e a assinatura intacta.
- **Cadastrar:** recusa sem NCM e SKU que já existe (ou está na lixeira); cria **inativo**; o vínculo é gravado logo após o
  POST (se o SEO falhar depois, o próximo clique não duplica).
- **Ícone:** cinza = nunca sincronizado, não Conferido ou **sem vínculo com o Bling** (`blingId`; decisão do dono em
  07/10/2026: é o Bling que controla estoque e pedidos da LI, e o texto do ícone diz "sem vínculo com o Bling"); verde =
  sincronizado e no Bling; **o editor confere ao abrir** (só leitura, `blingLoja.js`) se o produto está ligado, DENTRO do
  Bling, à loja Loja_Integrada (203478870): `GET /produtos/lojas?idProduto=`, cujo `codigo` é o id do produto na LI
  (medido no 100101: "204930845", preço 49 no vínculo). Sem o vínculo, ou ligado a outro produto da LI, aviso no topo do
  editor e na Prévia, com o botão **"Ligar à Loja Integrada no Bling"** (`ligarNoBlingLI`): `POST /produtos/lojas` com
  `{codigo: id na LI, preco: o do produto NO BLING, produto.id, loja.id: 203478870}`, sob BLING_ESCRITA e
  BLING_ESCRITA_CODIGOS, conferindo antes (não duplica, não mexe em vínculo de outro produto) e relendo depois.
  **Teste real em 07/10/2026 (ok do dono):** ZZ-TESTE-BLING cadastrado inativo na LI (id **404349127**) e ligado no Bling
  (201, releitura "ligado", preço 15). **Em 10 minutos o Bling NÃO mandou estoque nem preço** à LI (preço vazio, estoque
  0, `estoque_gerenciado` false, nenhuma modificação): ligar não dispara envio. **Uma entrada de estoque de 1 unidade
  enviada pelo Rise ao Bling (5 → 6) chegou à LI em menos de 1 minuto: estoque 6 e `estoque_gerenciado` true.** O
  preço continuou vazio. **Mudar o preço do produto no Bling também NÃO chegou à LI** (medido em 07/10/2026: o
  Sincronizar do Rise mandou `PATCH` com o preço 15 → 16; 23 minutos depois a LI seguia com `preco_cheio` vazio). O preço
  do VÍNCULO com a loja (`/produtos/lojas`) é outro número e não acompanhou: continuou 15 com o produto em 16. Ainda não
  medido: se o Bling manda o preço quando o preço DO VÍNCULO muda, ou se a integração da LI no Bling está com o envio de
  preço desligado (conferir na tela de configuração da integração). Por isso o preço passou a ir pelo Rise. ZZ-TESTE-BLING
  (404349127) e o vínculo ficam até o dono apagar. selo "!" = a assinatura (Rise + rascunho +
  documentos) mudou desde o último envio. **A LI regrava `<br>` como `<br />\r\n`**: `htmlParaTexto(..., { paragrafos:
  true })` trata quebra crua do HTML como espaço, senão a descrição ficava "diferente" para sempre.

### Cadastro automático: criar pausado, ligar no Bling, estoque, ativar (24/10/2026, SEM deploy)

Pedido do dono: "Cria anúncio na LI PAUSADO, sincroniza com Bling, após sincronizar com Bling ativa o anúncio. Caso algum
passo fique falho mostra '!'". Spec `docs/superpowers/specs/2026-10-24-li-cadastro-automatico-design.md`, plano
`docs/superpowers/plans/2026-10-24-li-cadastro-automatico.md`. Decisões do dono: ativar só depois de o estoque estar na LI
(Opção 1), e o Rise grava o estoque UMA vez (Opção 3), uma exceção consciente à regra "o Rise nunca escreve estoque na LI".

- **Por quê:** ligar o produto à loja no Bling NÃO faz o Bling mandar o saldo (medido em 07/10; só um movimento dispara, e
  chega em menos de 1 min). O 100108 ficou ativo na loja sem controle de estoque (lido em 24/10, 22:20: Bling 5, LI
  `gerenciado: false`); 20 min depois a LI mostrava controle ligado com quantidade 0 (indisponível) e o Bling seguia com 5.
- **Medido na LI real em 24/10/2026** (ZZ-TESTE-LI 404334430; o ZZ-TESTE-BLING foi apagado da LI): `PUT
  /produto_estoque/{id}` com `{gerenciado, quantidade}` → 200 (a `situacao_sem_estoque` ausente fica como estava) e com
  `situacao_sem_estoque: -1` → 200 (é o valor dos produtos que o Bling abastece); `PUT /produto/{id}` inteiro com
  `ativo: true` → 200, releitura ativo. O produto de teste voltou ao que era. **Não medido:** o Bling continuar mandando o
  saldo depois de o Rise ligar o controle (presumido, porque ele manda a cada movimento).
- **Etapas** (`li/etapasCadastro.js`, puro): criar (o Cadastrar de antes, até as fotos) → `ligar_bling` (`ligarNoBlingLI`)
  → `estoque` (`lerEstoqueDaLI`; já gerenciado pula; senão `lerSaldosDoBling` do código e `PUT /produto_estoque` com
  `corpoDoEstoqueInicialLI`: saldo arredondado, negativo vira 0, `situacao_sem_estoque: -1`) → `ativar` (relê; ativo pula;
  senão o PUT inteiro com `ativo: true` e confere) → gravar (ATIVA). Cada etapa LÊ antes de escrever, por isso repetir não
  escreve duas vezes. As travas da LI E do Bling vêm antes do POST do produto.
- **Falha depois de o conteúdo ir** grava `Anuncio.dados.cadastroLI = { etapa, erro, em }` sem virar ERRO (o produto está na
  loja, pausado): o ícone ganha o "!" ("cadastro incompleto (parou em ...)") e o editor a faixa "Cadastro incompleto" com
  **"Completar o cadastro"** (`completarCadastroLI`, ação `completarCadastroNaLI`, permissão do Sincronizar). Falha ANTES de o
  conteúdo terminar (SEO, preço, fotos) continua como antes (ERRO; o Sincronizar manda o resto).
- **Produto antigo** (cadastrado antes disto): o editor lê `ativoNaLI` e `estoqueGerenciado` (`lerParaPopupLI`) e oferece
  "Completar" quando falta o vínculo no Bling ou o controle de estoque (`ofereceCompletar`). Faltar SÓ a ativação não oferece
  (o dono pode ter pausado de propósito). O botão "Ligar à Loja Integrada no Bling" saiu do editor (o Completar o cobre); a
  ação `ligarNoBlingDaLI` ficou no servidor, sem uso na tela.
- **Visto na tela do PC** (falha simulada no 100101 da cópia, desfeita): o texto do ícone, a faixa e a recusa do Completar
  pela trava do PC ("LI_ESCRITA está false"). **Não visto:** um Cadastrar ou Completar de verdade (só depois do deploy, na VPS).

### Categorias e SEO da loja são do PRODUTO (25/10/2026, SEM deploy)

Pedido do dono: "as abas Categorias e SEO também no produto base, a edição só lá, na aba da LI só visualização, e não
existirá mais a proposta para a LI, pois tudo será feito na proposta do produto". Spec
`docs/superpowers/specs/2026-10-25-li-categorias-e-seo-no-produto-design.md`, plano
`docs/superpowers/plans/2026-10-25-li-categorias-e-seo-no-produto.md` (inline; commits `fa049f6`, `60f252e`, `eb57df9`, `a78047f`).

- **Banco** (migration `20261025_loja_categorias_seo`, aditiva): `Produto.categoriasLI String[]`, `seoTituloLI`, `seoDescricaoLI`. A
  migration COPIA o que estava no rascunho dos anúncios da LI e apaga `dados.proposta` deles; o rascunho da LI não leva mais
  `categorias` nem `seo` (o esquema descarta as chaves antigas). A assinatura do ícone não muda (mesmo valor, outro lugar):
  nenhum produto já sincronizado ganha "!". **A proposta da LI que o dono ainda não revisou (ex.: 100105) se perdeu.**
- **Cadastro de produto:** as duas ÚLTIMAS abas, depois de Tributação (`CategoriasDaLoja.jsx`, `SeoDaLoja.jsx`, ações em
  `src/app/produtos/acoes-loja.js`). Categorias: árvore ao vivo da loja (lida só na 1ª vez que a aba abre), busca, "Recarregar"
  e "Sugerir com IA"; vai no Salvar por um campo oculto `categoriasLI` (JSON), até 20 ids. SEO: Tag Title (70) abre com o nome do
  produto cortado quando vazio e só vira dado no Salvar; Meta Description (160) com a lista "Escolher a descrição" (concorrentes
  e "Gerar com IA"). **Salvar sem o campo (formulário antigo, sem permissão) não zera nada.** Clone leva as categorias e NÃO
  leva o SEO. O rascunho automático do cadastro guarda e devolve os três.
- **A LI só lê:** as abas Categorias e SEO do editor da LI mostram o valor do produto, com o aviso "Edite no produto base" e o
  botão que abre o cadastro. `normalizarDoRiseLI`, a validação, o ícone, o Sincronizar e o Cadastrar leem do produto; SEO vazio
  bloqueia ("preencha no produto"). `vincularPeloSku` copia as categorias da loja para o produto SÓ se ele estiver sem. O pai
  da categoria continua não contando (`semAncestraisRedundantes`, só na comparação e no envio).
- **Proposta do produto (roteiro v9):** duas seções, `categoriasLI` (`{ escolhidas: [{ id, motivo }] }`, até 5) e `seoLI`
  (`{ description, fonte }`, 130 a 160). O Rise confere os ids na árvore AO VIVO (`gravarProposta` lê a LI, só GET; no teste vem
  por `arvoreDaLoja`), tira o pai (grava `tiradasPorSerPai`), guarda o caminho de cada uma e calcula o Tag Title
  (`tituloSeoPadrao`); o da conversa é ignorado. `lerParaProposta` ganhou `lojaIntegrada` (árvore, categorias e SEO de hoje,
  SEO dos concorrentes e os limites; loja fora do ar vira `erro`, sem derrubar a leitura). No formulário (`propostaNoFormulario`):
  a Meta Description entra POR CIMA, com o original na lista (campo trocável `seoDescricaoLI`); produto SEM categoria abre com
  as da proposta marcadas e a marca PROPOSTA, e COM categorias só ganha a faixa "Proposta sugere: ... Usar a proposta". O
  Conferido pergunta pelas duas como pelas outras seções.
- **Fim da proposta da LI:** saíram `propostaDeAnuncio/li.js`, as ferramentas `lerParaPropostaLI` e `gravarPropostaLI`, o roteiro
  `li` (o `roteiroDaProposta` do MCP só tem `produto` e `ml`), o "P" do ícone da LI e a faixa de proposta do editor da LI. O
  passo seguinte do `situacaoDoProduto` é `cadastrar-li`. As ações `sugerirCategoriasLI`, `gerarSeoIALI` e `seoConcorrentesLI`
  foram removidas (as abas do produto têm as próprias, em `acoes-loja.js`).
- **A aba Divergências abre com todo motivo do "!"** (pedido do dono em 25/10/2026, com o 100110: o ícone da LI acusava o "!" e o
  editor abria sem a aba): além dos campos "diferente" e das fotos, conta origem e tipo de produção vazios ou diferentes na loja
  (só o painel da LI os grava) e produto inativo (menos com o cadastro automático falho, que tem a faixa). Regra única em
  `resumoDasDivergenciasLI` (`li/apresentacao.js`); a aba diz "N ajuste(s) só no painel da LI" e traz o link do painel. O motivo
  "estoque diferente do Bling" entrou na aba em 05/11/2026 (linha "Estoque", Bling × loja, já na 1ª leitura; o "!" do ícone continua esperando 2 leituras do worker), e o **Sincronizar grava na loja o saldo do Bling** quando difere (etapa "Acertar o estoque pelo Bling", `acertarEstoqueLI` em `envio.js`: saldo lido na hora, negativo vira 0, só loja que controla estoque; Bling sem saldo não derruba o envio). Não visto na tela com o caso do 100110
  (o PC é cópia e esse produto está diferente lá): só nas regras puras.
  **Botão "Já ajustei no painel"** (pedido do dono no mesmo dia, para não esperar a rodada): aparece na aba quando há origem ou tipo
  de produção vazios ou diferentes; tira o "!" na hora SEM ler a loja (`confirmarAjusteFiscalLI`, grava
  `monitorLI.fiscais = []` e `fiscaisConfirmadosEm`; ação `confirmarAjusteFiscalNaLI`, precisa editar a tela da LI). A leitura do
  editor respeita a confirmação (`manterConfirmacao`); a rodada do worker a descarta e grava os avisos de verdade, então o "!"
  volta se a loja ainda estiver vazia ou diferente. Só os avisos fiscais; inativo e campos diferentes não têm o botão.
- **Visto na tela (PC, ZZ-TESTE-BLING):** ordem das abas, árvore ao vivo (113 caixas), marcar e Salvar gravou `categoriasLI`, os
  valores migrados do SEO aparecendo. **Não visto na tela:** a marca PROPOSTA nas duas abas e a faixa "Usar a proposta" (só
  testadas nas regras puras), a IA das duas abas (paga) e o Salvar recusando 21 categorias.

### Aba Características enxuta, "Ativo na loja" e rodapé no padrão do Bling (26/10/2026, SEM deploy)

Pedido do dono, com um print marcado em vermelho ("deixar apenas os campos marcados; botão liga/desliga para ativar ou
desativar o produto na loja, nasce ativado; marca só visualização") e, no meio do trabalho, o rodapé ("manter o padrão do
Bling, Fechar vira Salvar e fechar, 'Na loja' e 'Tudo salvo' saem").

- **A aba** (`AbaGeral.jsx`) tem só: a caixa do Produto, a Marca (só leitura, com a bolha "i"), o destaque, o Vídeo e o
  interruptor **Ativo na loja**. O "Nome na loja" saiu. **Nome e marca do anúncio são SEMPRE os do produto**
  (`rascunhoDoAnuncio(anuncio, produto)`, em `banco.js`, que agora recebe o produto: título = `tituloBase`, marca = a do produto,
  e só na falta dela vale a guardada), como já eram a descrição, as categorias e o SEO. Quem muda o nome ou a marca muda no
  cadastro do produto; o anúncio já sincronizado cujo nome ou marca guardados eram outros fica com o campo diferente até o
  próximo Sincronizar (no banco do PC os 2 anúncios tinham o mesmo nome e a mesma marca; na VPS não conferi). O Sincronizar
  cria a marca na loja se ela não existir (já era assim).
- **Ativo na loja** (`rascunho.ativo`, em `Anuncio.dados.ativo`, sem migration; o esquema zod põe `true`):
  - **Nasce ligado.** Anúncio de antes (sem `dados.ativo`) abre como a última situação conhecida da loja
    (`situacaoCanal` PAUSADA = desligado), para o Sincronizar não reativar o que o dono pausou lá; o vínculo de um produto que
    já está na loja (`rascunhoDaLI`) adota o estado da loja.
  - **É um campo comparado e enviado** (`CAMPOS_DE_ENVIO_LI` ganhou `ativo`, rótulo "Ativo na loja"): diferente da loja =
    linha na aba Divergências ("Ativo" / "Inativo"), conta no número da aba e no "!" do ícone (o aviso à parte "inativo na
    loja" saiu: loja inativa com o Rise DESLIGADO é escolha, não "!"). O Sincronizar manda `ativo` no PUT do produto inteiro
    (`corpo.js`, caso `ativo`). **Fica FORA da assinatura** (`FORA_DA_ASSINATURA_LI`): senão todo produto já sincronizado
    ganhava o "!" uma vez. `normalizarDaLI` devolve `ativo: null` quando a resposta não traz o campo e `diferencasLI` o pula.
  - **Cadastrar e Completar o cadastro** respeitam o interruptor: ligado, o fluxo de sempre (criar pausado, ligar no Bling,
    estoque, ativar); desligado, cria, liga no Bling e grava o estoque e **para sem ativar** (a etapa `ativar` não entra em
    `etapas`, `situacaoCanal` PAUSADA, resultado com `ativo: false`, e o popup diz "pausado (Ativo na loja desligado)").
  - **Cadastro incompleto não ativa pelo Sincronizar** (`dados.cadastroLI`): o campo `ativo` sai das diferenças, senão o
    produto iria ao ar sem o estoque na loja. Quem ativa é o "Completar o cadastro". Na aba e no monitor o `ativo` também não
    conta enquanto o cadastro está incompleto (a faixa do editor já explica).
  - **Monitor e ícone:** `monitorDaLeitura` põe "Ativo na loja" em `diferentes` (mesma regra) e `alertaDoMonitorLI` perdeu a
    chave `inativo`; monitor gravado antes disto com `ativo: false` só perde o "!" na próxima rodada do worker.
- **Rodapé** (`EditorAnuncioLI.jsx`), no desenho da `JanelaBling`: links "Abrir no painel da LI" e "Abrir no site" à esquerda
  (mesmo estilo do "Abrir no Bling"); à direita **Salvar e fechar** (contornado) e **Sincronizar com a LI / Cadastrar na LI**
  (azul, a ação principal). Saíram o selo de status ("Na loja"), o "Tudo salvo" e o botão "Salvar" (e com ele o estado
  `statusAtual` e a prop `status`). "Alterações não salvas" continua à esquerda. Salvar e fechar grava sem chamar o `aoSalvar`
  (não troca a URL), e fecha: a janela chama `aoFechar`, a página volta para `/canais-de-venda/loja-integrada`; sem alteração só
  fecha; falha ao gravar deixa o editor aberto com o erro. Quem só pode ver (Acessos) tem o botão "Fechar". A lista de marcas
  da loja não é mais lida ao abrir o editor.
- **Aba Status** (era "Prévia e sincronização", `AbaStatus.jsx`; pedido do dono no mesmo dia, "usar UI/UX"): é a primeira de
  `ABAS_LI` (id `status`), logo depois da Divergências quando ela existe, e é a que abre por padrão. Quatro cartões de relance
  (o padrão da caixa do Produto: rótulo pequeno e valor em destaque): **ID na LI** (com o ícone que abre o produto no site),
  **Situação na loja** (Ativo / Inativo, com ponto de cor), **Última sincronização** (data e hora, ou "Nunca sincronizado") e
  **Bling** ("Sincronizado" quando o produto está ligado à loja Loja_Integrada no Bling, ou o que falta; a frase inteira de
  `situacaoDoBling` vai na bolha "i"). Sem vínculo, o ID diz "Ainda não está na loja". **Só aparece mais quando há o que
  corrigir:** o erro do último envio (vermelho), "Envio bloqueado agora" (âmbar) e os problemas das outras abas, cada um com o
  botão que leva à aba. Saíram os parágrafos fixos sobre o botão do rodapé. "Sincronizado" no Bling é o VÍNCULO do canal (o
  que leva estoque e pedidos), não a comparação de campos Rise × Bling, que continua no ícone do Bling.
- **Popup de etapas do Sincronizar e do Cadastrar** (pedido do dono no mesmo dia, "como foi implementado no Bling", "usar UI/UX";
  o do Bling é o `AndamentoDoEnvio`, `65cc504`): ao clicar em "Sincronizar com a LI" ou "Cadastrar na LI" (depois do "Salvar
  antes de sincronizar?", se houver), abre o popup com as etapas e um check verde em cada uma que termina (círculo girando na atual,
  cinza nas que esperam, X vermelho e o motivo na que falhou). Nada fecha enquanto roda (Esc e fundo engolidos).
  - **Etapas** (`ETAPAS_DO_ENVIO_LI`, `li/apresentacao.js`): Sincronizar = Conferir permissão de envio · Ler o produto na loja ·
    Enviar os campos · Enviar o preço · Enviar as fotos · Conferir o resultado na loja; Cadastrar = Conferir permissão · Conferir o
    código na loja · Criar o produto pausado · Enviar as fotos · Ligar a loja no Bling · Gravar o estoque na loja · Ativar o produto ·
    Conferir o resultado na loja. A última de cada lista é da tela (a releitura da loja); as outras o servidor marca. Cada etapa
    concluída traz o que fez ("2 campo(s)", "nada mudou", "id 204930845", "5 un.", "mantido pausado").
  - **Servidor:** `li/progresso.js` (memória do processo no `globalThis`, como `blingSync/progresso.js`; `comProgresso` envolve o
    envio e marca a etapa que falhou com o `erro` de qualquer retorno `ok: false`), instrumentando `sincronizarProdutoLI`,
    `cadastrarNaLI` e `etapasDepoisDeCriar` (o "Completar o cadastro" continua sem popup, com o aviso de conclusão). A tela lê pela
    rota `GET /api/loja-integrada/progresso/<produtoId>` a cada 400 ms (recurso `acao.lojaIntegrada.sincronizar`), e só confia no
    andamento de número maior que o de antes de enviar. As contas comuns (etapas iniciais, mesclar, fechar com o resultado, ler a
    rota) foram para `lib/andamentoDoEnvio.js`, que a `JanelaBling` também usa; `AndamentoDoEnvio.jsx` ganhou `canal` ("li" muda os
    títulos), `larga` e `acoesDoFim`.
  - **O fim, quando deu certo** (`AcoesDoFimDoEnvio.jsx`): três botões que não se confundem. Dois contornados, com o ícone de "abre
    outra aba" e uma linha pequena embaixo: **Abrir painel da loja** (ajustar dados fiscais; origem e tipo de produção só o painel
    grava) e **Abrir anúncio na loja** (ver como o cliente vê; desabilitado sem endereço http(s)). O terceiro, azul e largo no pé,
    **Fechar**, que fecha o popup E a janela do editor (na página só o popup; o foco já cai nele para o Enter). Falhou: só **Voltar
    à janela**, com o erro à vista, como no Bling. O resumo do cadastro não repete as etapas (só o título). **Desde
    28/10/2026 o resumo do que mudou só aparece na falha** (pedido do dono, como no Bling): o sucesso mostra só as etapas.
  - **Visto na tela (PC):** o fim com os três botões, numa página temporária com dados de exemplo (apagada). **Não visto:** um
    Sincronizar ou Cadastrar de verdade com o popup (o clique foi barrado por escrever na loja real; só depois do deploy, na VPS) e
    a cena de falha na tela (testada pelas regras e pelo servidor).
- **Peso e medidas bloqueiam o envio** (pedido do dono em 26/10/2026: "não pode deixar sincronizar com LI se tiver faltando peso e
  dimensões"): sem peso, ou sem altura, largura ou comprimento maiores que zero no cadastro do produto, `validarRascunhoLI` dá problema
  BLOQUEANTE (aba "Peso e dimensões"; eram alertas). O Sincronizar e o Cadastrar recusam antes de escrever (`primeiroBloqueio`, em
  `envio.js`) e o botão do rodapé do editor fica desabilitado com o motivo no `title` (`primeiroBloqueioDaTela`; vale para qualquer
  problema bloqueante, não só estes). O "Completar o cadastro" não confere (o conteúdo já está na loja). O Salvar continua livre. Não
  visto na tela (o servidor da pasta era de outra sessão); coberto pelo `teste:li-sync`.
- **O Rise relê a loja depois de o dono ir ao painel da LI** (pedido do dono em 27/10/2026: ele ajustava os dados fiscais no painel,
  voltava, clicava em Fechar e o ícone seguia com o "!" até abrir o editor de novo): o editor marca quando se clica em qualquer link
  `app.lojaintegrada.com.br` (painel do rodapé, do popup de etapas e da aba Divergências) e, ao voltar para a aba do Rise
  (`focus`) ou, se o editor fechar antes disso, na saída, chama `abrirJanelaLI` (a leitura que atualiza o monitor e a lista).
  Não visto com clique na tela (depende do painel real da LI).
- **O popup de etapas abre NA HORA, não no fim** (pedido do dono em 27/10/2026: o botão girava e o popup só aparecia com tudo pronto).
  A causa: o `pedirEnvio` chamava o `enviar()` dentro de `startTransition(async ...)`, e no React 19 o que se muda dentro de uma
  transição assíncrona só aparece quando ela termina (o `isPending` é a exceção). O Bling abre o popup antes da transição. Agora o
  `enviar()` roda fora dela (`enviar().catch().finally(setQual(null))`) e `ocupado = pendente || qual !== null`. **Regra para os
  editores: estado que precisa aparecer durante uma ação longa não se muda dentro de `startTransition(async ...)`.** O caminho
  "Salvar e sincronizar" continua na transição, mas só muda o estado do popup depois de um `await`, o que o torna imediato. Não visto
  na tela (o servidor da pasta é de outra sessão e o envio real está travado no PC).
- **Testes:** `teste:li-sync` foi de 356 para 401 asserções (andamento do Sincronizar, do Cadastrar, do que falhou e do recusado;
  contas comuns do popup; liga/desliga no campo, na assinatura, no Cadastrar pausado, no
  Sincronizar ligando e desligando, na leitura, no cadastro incompleto e no nome e marca do produto); lint limpo.
- **Visto na tela (PC, servidor de outra sessão, anúncio do 100101):** a aba só com os campos marcados, a marca travada, o
  interruptor trocando e o "Alterações não salvas" aparecendo, e o rodapé com os dois botões. **Não visto:** o Salvar e fechar
  clicado (gravaria no banco do PC), um Sincronizar ou Cadastrar de verdade com o interruptor desligado (só contra a LI falsa),
  e o aviso de hidratação do console (o servidor de outra sessão renderizou o HTML antigo no servidor depois da troca; some ao
  reiniciar o `next dev`).

### Primeiro envio real (07/10/2026, produto 100101, com ok do dono)

Travas abertas só no processo de um script (`LI_ESCRITA=true LI_ESCRITA_CODIGOS=100101`), `.env` intocado.
- **A primeira tentativa recusou antes da trava, sem escrever nada:** o vínculo trouxe o slug `produto/...html`. Produto
  antigo da loja tem a URL `/produto/<slug>.html` (o novo, `/<slug>`); `normalizarDaLI` passou a tirar o `produto/`
  e o `.html`.
- **Depois:** `PUT /v1/produto/204930845` → 200 e `PUT /v1/seo/88716201` → 200. Mudaram nome, descrição (com a lista
  de Especificações), MPN, peso, medidas (7 x 6 x 1 cm) e SEO. **Preço, estoque, ativo, categorias, destaque, fotos (5),
  marca, GTIN e a URL principal ficaram iguais** (comparado com a cópia em `CopiaProdutoCanal`). A releitura mostrou só
  o GTIN como "só tem na loja" (o Rise está vazio, e vazio não apaga).
- O `apelido` voltou da LI com uma barra na frente (`/placa-...`): a LI normaliza o que recebe; a URL não mudou.

### Travas

`LI_ESCRITA` (geral) e `LI_ESCRITA_CODIGOS` (SKUs liberados; **vazia libera todos**), lidas uma vez na partida. Teste de
escrita sem editar o `.env`: `LI_ESCRITA=true LI_ESCRITA_CODIGOS=<sku> node <script>` (o `dotenv` não sobrescreve).
`exigirEscrita(sku)` antes da primeira escrita; nenhuma escrita repete sozinha.

### Pendências

- **"Especifique para melhorar resultados" (BETA da LI, Classificação de mercado e Especificações):** analisado em
  07/10/2026. Não existe na API v1 (o `GET /produto` não traz nenhum campo disso), então só se preenche no painel. A
  classificação usa a árvore de categorias do Mercado Livre, e a página pública do produto não publica GTIN, MPN nem
  especificações em dados estruturados (só nome, marca, SKU, preço, imagem e descrição em Microdata). Ganho provável:
  integrações da LI (Google Shopping / marketplaces), pouco no Google orgânico. Teste sugerido: preencher em um produto
  e conferir se a página pública ganha dados novos.
- **O servidor da porta 3000 (de outra sessão, na mesma pasta) ficou com a lib antiga da LI na memória** em 07/10/2026:
  a tela atualizou, mas as ações não (sem `fiscais`, `daLoja` e `dominioDaLoja`). Até reiniciar, a aba Fiscal diz
  "conferem" e o alerta de GTIN ignora a loja. Só um `next dev` roda por pasta.
- **Fotos na loja (21/10/2026, pedido do dono: "as fotos não foram enviadas"; opção "trocar pelas do Rise"):** regras em
  `li/fotos.js`, envio em `envio.js` (`enviarFotosLI`, etapa "fotos" depois do preço). **Medido na LI real** no ZZ-TESTE-BLING
  (404349127, com OK do dono, limpo depois): `POST /produto_imagem` (`imagem_url` pública, `produto`, `principal`, `posicao`,
  `mime`) grava na hora (~1,2 s), com a posição (volta como texto) e a capa; `PUT /produto_imagem/{id}` dá **405** (foto
  enviada não muda de capa nem de lugar); `DELETE` dá 204 e apagar a capa deixa o produto sem capa. A LI redimensiona e
  renomeia, então não dá para comparar bytes: o Rise guarda o que mandou em `Anuncio.dados.fotosLI` (`arquivo` + `liId`) e
  decide: igual = nada; loja só com as primeiras que o Rise mandou = acrescenta; qualquer outra coisa (foto que o Rise não
  mandou, outra ordem ou capa) = **apaga as da loja e manda todas as do produto na ordem do cadastro**. Anúncio sem foto marcada nunca apaga as
  da loja; sem `APP_URL_PUBLICA` (PC) nada vai. O registro é gravado a cada foto, então um envio que para no meio só
  acrescenta as que faltaram depois. A aba Divergências mostra a linha "Fotos" e ela conta no número da aba. **No 100101 o
  primeiro Sincronizar troca as 5 fotos da loja pelas marcadas na aba Imagens.**
- **Linha em branco entre as seções da descrição** (pedido do dono em 21/10/2026, como as descrições antigas da loja,
  `<div>&nbsp;</div>`): `ESPACO_ENTRE_SECOES` entre as seções em `montarDescricaoLI`. **Desde 24/10/2026 a descrição vai no
  formato "Normal (DIV)" do editor da LI** (pedido do dono: com `<p>` o tema dava espaço a mais e ele trocava à mão): cada
  linha numa `<div>` com a fonte 16, e o espaço entre seções é `<div>&nbsp;</div>`. O texto comparado não muda, então
  `marcarFormatoAntigo` (`campos.js`) marca como diferente a descrição da loja ainda com `<p>` (ou com link sem `target`),
  para o Sincronizar reenviar: **todo produto já sincronizado ganha o "!" uma vez**. Não medido: se a LI devolve as `<div>` iguais.
- Webhooks, pedidos e importação dos 44 só-LI: fora desta fase.
- `POST /marca` foi exercitado na API real em 25/10/2026: o Sincronizar do 170113 criou a marca "OEM" na loja (`marcaCriada`)
  e o produto foi gravado com ela; o 170110 e o 170106 já a acharam. Até ali só tinha rodado na LI falsa.

## Rise AI (Entrega 1)

Pedido do dono em 11/10/2026: um assistente que ajuda a esposa dele a responder as perguntas técnicas dos clientes sobre
as peças. Spec: `docs/superpowers/specs/2026-10-11-rise-ai-design.md`; plano (16 tarefas, executado inline na `main`):
`docs/superpowers/plans/2026-10-11-rise-ai-entrega-1.md`. **Pronto e testado, mas SEM DEPLOY** (a VPS segue na versão
anterior: faltam o "sobe" e o ok do dono para o que mexe na VPS, abaixo). As Entregas 2 (lista de peças do cliente,
conhecimento com versões, busca por significado) e 3 (analisador noturno, bateria de testes de modelos, assistente
público) estão na spec.

**Onde mora cada parte**
- `src/lib/riseAi/`: `modelos.js` (provedores, preços, custo), `configuracao.js` (padrão de fábrica + o salvo; as chaves
  ficam em `Conexao`), `provedores/` (adaptador OpenAI-compatível — LM Studio, Ollama, OpenAI, Gemini — e o da Anthropic,
  atrás de um contrato único), `conversa.js` (o laço `responder`), `ferramentas/` (as ÚNICAS que o modelo usa para
  alcançar o banco), `busca.js`, `conhecimento.js`, `sugestoes.js`, `revisao.js`, `consumo.js`, `prompt.js`, `mascarar.js`,
  `acesso.js`, `tunelPc.js`, `estoqueAutomatico.js`.
- Telas: `src/app/rise-ai/` (chat, `revisao/`, `configuracoes/`, `consumo/`; `administrador.js` é o invólucro de TODA ação
  de administração), `src/app/api/rise-ai/conversar/route.js` (fluxo SSE) e `src/components/riseAi/`.
- Banco (migration `20261011_rise_ai`, aditiva): `ConfiguracaoIA`, `ConversaIA`, `MensagemIA`, `ConhecimentoIA`,
  `SugestaoIA`, `Produto.blingSaldoLidoEm` e os `Servico` `LM_STUDIO`, `OLLAMA` e `OPENAI`. O índice GIN
  `ConhecimentoIA_busca_trgm` mora só no SQL (tirar do próximo `migrate diff`) e a busca de hoje não o usa (a tabela é
  pequena).

**O que o dono decidiu**
- **Quem usa:** a esposa, no computador. A resposta é o texto PRONTO para copiar e mandar ao cliente (quadro "Resposta
  pronta para o cliente", com Copiar), com o link da loja quando há.
- **Modelo:** o LM Studio do PC é o padrão; a API da Anthropic (`claude-haiku-5-5`) é a reserva. Toda resposta mostra
  QUAL modelo respondeu (selo verde = no PC, azul = API) e o custo, para comparar a qualidade e somar o gasto.
- **Estoque:** o do Rise, relido do Bling de hora em hora pelo worker (só leitura; `ESTOQUE_AUTOMATICO_BLING=false`
  desliga); a resposta diz "lido há N min" (`Produto.blingSaldoLidoEm`).
- **A IA PROPÕE e o DONO aprova, nunca a esposa:** 👎 + comentário gera, em segundo plano, uma sugestão (`SugestaoIA`);
  só "Aprovar" na Revisão do dia cria o conhecimento. O dono lê a Revisão à noite.
- **Ligação da VPS ao PC:** túnel SSH reverso que se refaz sozinho (`npm run ia:pc`).

**Regras que custaram pensar**
- O modelo nunca executa SQL: só `executarFerramenta` (zod, perfil, no máximo 8 chamadas por resposta). Os cartões de
  produto saem dos DADOS das ferramentas, nunca do texto do modelo; o texto do cliente nunca cita custo, margem,
  fornecedor nem localização.
- Telefone, e-mail, CPF e CNPJ colados no chat são MASCARADOS antes de gravar e antes de ir a qualquer provedor
  (`mascarar.js`: só o que passa na conferência, para não estragar código de produto).
- Reserva só quando o padrão falha SEM texto na tela ("nunca duas vozes numa resposta"); 45 s sem primeiro token também
  manda para a reserva. Erro vira mensagem do assistente com o aviso `erro`, não exceção. Uma resposta por vez por
  conversa e 20 perguntas por minuto por pessoa.
- Administrador = `RISE_AI_ADMINS` (nomes do Tinyauth); **na VPS, sem a variável ninguém é** (falha fechada); no PC todos.
  O servidor confere em toda ação (`executarComoAdministrador`, e um teste exige esse invólucro em toda ação). Conversa é
  de quem a criou; o administrador lê as dos outros só na Revisão.
- A chave de um provedor vai num `FormData` e nunca volta (o `next dev` imprime os argumentos de Server Action). A tela só
  diz "cadastrada em dd/mm" e de onde vem (tela ou `.env`).
- Texto para o cliente em TEXTO PURO, sem markdown: o Haiku escrevia **negrito** e no WhatsApp os asteriscos aparecem.
  O estilo (`PROMPT_ATENDIMENTO_PADRAO`) o dono edita na tela; as regras de honestidade e o formato (`SISTEMA_FIXO`) são do código.
- Sugestão ao 👎: limite próprio de 4.000 tokens (o Haiku PENSA, e com 1.200 a resposta saiu cortada); a pendente da mesma
  resposta é reaproveitada; falha marca `sugestao_nao_gerada` e o administrador pede de novo ("Pedir sugestão à IA").
- **Renovação do token do Bling sob trava do Postgres** (`integracoes/travaDeRenovacao.js`): o refresh token é de uso único
  e o site e o worker usam a mesma conexão; quem espera a trava RELÊ antes de renovar (foi o que derrubou o token no teste
  real de 08/10/2026). O conector do Mercado Livre tem o mesmo padrão SEM a trava (nenhum processo em segundo plano o chama hoje).
- `src/lib/db.js` recria o client do Prisma quando os modelos mudam (assinatura dos nomes): o dev server mantinha o client
  velho em `globalThis` depois de um `prisma generate`.
- O teste usa a reserva de fábrica com provedor falso, e o laço registrava `LogIntegracao` como se fosse real: o `limpar()`
  apaga as de duração menor que 50 ms (chamada real à API leva centenas).

**O túnel (medido em 11/10/2026):** o `sshd` da VPS está com `GatewayPorts no`, então ele ACEITA o
`-R 172.17.0.1:1234` e abre a porta só em 127.0.0.1: o `ssh` conecta, o `ExitOnForwardFailure` não dispara e o contêiner
do Rise não alcança nada. `npm run ia:pc` confere onde a porta abriu (`ss -ltn`, só leitura) e avisa; o cartão "Servidor
VPS" mostra "Túnel do Rise AI: no ar desde 14:02 / caiu às 14:40 (religando) / parado". O bind `0.0.0.0` é recusado (publicaria
o LM Studio para a internet).

**Para pôr no ar (só com o "sobe" e o ok do dono; nada foi mudado na VPS)**
1. `.env` da VPS (por SSH, arquivo temporário, nunca no texto do comando): `RISE_AI_ADMINS=<usuário do dono no Tinyauth>`,
   `ESTOQUE_AUTOMATICO_BLING=true`; o usuário da esposa em `TINYAUTH_AUTH_USERS`.
2. Deploy normal pelo cartão "Atualizar a VPS": aplica a migration (com backup antes) e o `extra_hosts` do compose.
3. Na tela Configurações da VPS, o dono escolhe a **Anthropic (`claude-haiku-5-5`) como Padrão** (decisão de 11/10/2026, abaixo).
   O padrão de fábrica do código continua "LM Studio padrão + Anthropic reserva", de propósito (o dono pediu para não mudar o
   código): sem essa escolha, toda resposta sai pela reserva, com a faixa azul.
4. No dia seguinte, conferir no `LogIntegracao` que o `POST /oauth/token` do Bling aparece no máximo uma vez por renovação.
5. **Só se um dia houver modelo local** num PC que aguente: `sshd` com `GatewayPorts clientspecified` (`sudo sshd -t && sudo
   systemctl reload ssh`) e `sudo ufw allow from 172.16.0.0/12 to 172.17.0.1 port 1234 proto tcp`; no PC, `npm run ia:pc`; na
   tela, Testar conexão do LM Studio (`http://host.docker.internal:1234/v1`), habilitar o modelo e escolhê-lo como Padrão.

**O modelo local NÃO serve no notebook do dono (medido em 11/10/2026, com o ok dele):** LM Studio 0.4.26 e o
Qwen3-4B-Instruct-2507 (Q4_K_M, 2,5 GB, 16k de contexto) num i7-1355U com vídeo integrado Iris Xe e 16 GB. O motor Vulkan
2.55 cai na GPU (`vk::Queue::submit: ErrorDeviceLost`); o 2.54 funciona, mas escreve ~3,5 tokens/s (uma frase em 11–13 s); só
o processador é pior (24–59 s para a mesma frase). Uma pergunta do tamanho do Rise (~6 mil tokens de prompt) passou de 5
minutos sem a primeira palavra, na bateria e na tomada, e o motor caiu de novo. Decisão do dono: "não vale a pena". O LM
Studio ficou instalado e desligado (não inicia com o Windows). Modelo local só num PC com placa de vídeo dedicada.

**Em aberto (decidir):** excluir uma conversa APAGA de verdade (a esposa poderia apagar o que o dono quer ler: considerar
esconder em vez de apagar); `effort: "low"` fixo no adaptador da Anthropic; o formulário de Configurações guarda valores
iguais ao padrão de fábrica ao salvar (uma melhoria futura de um limite do código não chega a quem já salvou).

### Fase 2 (specs aprovadas em 12/10/2026; Acessos lançamento 1 pronto, sem deploy)

Brainstorming de 12/10/2026 a partir de um tutorial de agente de WhatsApp. **Duas specs aprovadas pelo dono**, depois de
uma revisão de segurança e uma de arquitetura (consolidado e decisões em
`docs/superpowers/investigacoes/2026-10-12-revisao-specs-rise-ia-acessos.md`):
- `docs/superpowers/specs/2026-10-12-acessos-design.md`: **Acessos**, para o Rise inteiro: funções, usuários (login do
  Tinyauth + funções + exceções), permissões por tela, por **dado sensível transversal** (custo, margem, localização...),
  por campo (todo campo nasce "ver") e por cartão do Painel; bloco **Configurações** (cartões Usuários e funções,
  Integrações, Rise IA, como links para as rotas de hoje); tudo conferido no servidor, inclusive ações de leitura e rotas
  `/api/*`; Salvar nunca apaga campo que a pessoa não edita. Três lançamentos; o 1.º (núcleo + Rise IA) vem antes de tudo.
- `docs/superpowers/specs/2026-10-12-rise-ia-agente-design.md`: **o agente**: chat fluido com Parar e anexos (imagem,
  áudio, PDF, XLSX/CSV, DOCX; XLS fora), internet por interruptor só no chat interno, dois orçamentos (R$ 70 clientes /
  R$ 30 interno, PTAX), documentos de ensino (sem pgvector), Telegram só do dono com ações **só por botão**, WhatsApp pela
  **Evolution API** (contêiner próprio, redes separadas, serviço `ia` separado do worker, IA no primeiro atendimento 24 h,
  "Assistente 4hobby", caixa de entrada com Andrea e Maicol, a IA nunca retoma sozinha), produto e anúncio automáticos
  (revisão pendente → **Conferido** → rascunhos ML/LI → o dono publica), métricas quando o Pedidos existir. GPT-4.1 mini
  principal, Haiku 5.5 reserva. Chat na loja da LI descartado.
- **Ordem confirmada:** subir a Entrega 1 (com a Anthropic como Padrão) → Acessos lançamento 1 → A (chat) → C1 (avisos
  Telegram) → Acessos lançamento 2 (é ele que dá login à Andrea) → B (WhatsApp) → C2 (bot) → E (produto/anúncio) → D (métricas). **Pré-requisitos do dono:** conta/chave da
  OpenAI; 2.º fator do Tinyauth antes de C e B; dump do backup criptografado antes de B; ok para os contêineres `ia` e
  `evolution` e as redes separadas; desligar as mensagens automáticas do WhatsApp Business na virada.
- **Revisão 2 das specs** (12/10/2026, à noite): telas refeitas com o plugin UI/UX e 33 ajustes de segurança e código, consolidados em
  `docs/superpowers/investigacoes/2026-10-12-revisao-specs-rise-ia-acessos.md`.
- **Acessos lançamento 1 PRONTO em 12/10/2026** (seção "Acessos (lançamento 1)", abaixo) e **no ar na VPS junto com a Entrega 1
  desde 13/10/2026** (commit `7d9d806`, migrations `20261011_rise_ai` e `20261012_acessos` aplicadas). **Entrega A1 PRONTA em
  13/10/2026, sem deploy** (seção abaixo). **Mudança de rumo em 20/10/2026** (plano
  `docs/superpowers/plans/2026-10-20-mcp-rise-e-rumo-do-rise-ai.md`): o chat interno da Entrega A saiu da tela, o acesso aos dados
  é pelo Claude ou pelo ChatGPT, pelo servidor MCP (seção "Servidor MCP", abaixo), e a **Entrega E (produto e anúncio
  automáticos) foi abortada** como entrega do Rise AI: segue por outra sessão, pelo Claude desktop via SSH (a proposta
  automática de produto, `PropostaDeProduto`). Próximo: o "sobe" e depois os avisos no Telegram.

### Entrega A1: chat fluido, orçamento, internet e abas (13/10/2026)

**O chat desta entrega saiu da tela em 20/10/2026, antes de subir** (decisão do dono: item C, opção 1, do plano do MCP).
Saíram a página da conversa, as rotas `conversar` e `parar`, o `Chat`, a lista de conversas, a aba Canais (a internet), o
orçamento interno e o prompt interno. A lib (`conversa.js`, `paradas.js`, `orcamento.js`, a pesquisa na internet, o modo
cliente) ficou inteira para o WhatsApp, e o orçamento interno, a internet e o prompt interno continuam gravados (só não se
editam pela tela). O que segue descreve a entrega como foi feita; o roteiro do dono no fim é histórico.

Primeira parte da Entrega A da spec do agente. Plano (18 tarefas, executado inline na `main`, commits `c1e1ef6` a `d95b79f`):
`docs/superpowers/plans/2026-10-13-rise-ia-entrega-a1.md`. **As decisões, o que custa se estiverem erradas, a revisão final e o que
NÃO foi visto num servidor real** estão em `docs/superpowers/plans/2026-10-13-rise-ia-entrega-a1-decisoes.md`. **Pronto e testado,
SEM DEPLOY.** Ficaram para depois os anexos do chat (📎: imagem, áudio, PDF, planilha, DOCX) e as Entregas A2, B e C.

**Onde mora cada parte** (`src/lib/riseAi/`, salvo onde dito)
- `orcamento.js`: `reservarOrcamento` (trava `pg_advisory_xact_lock`; a reserva é uma linha de `ReservaDeGastoIA` que vale 10 min),
  `liquidarReserva`, `registrarGasto` (`GastoIA`), `estadoDoOrcamento` (normal, aviso a partir de 80 %, esgotado),
  `estimarCustoMaximoBrl` e `estadoDoChat`. A cotação do dia é `src/lib/cotacaoDoDia.js` (`garantirCotacaoDoDia`, nunca lança).
- `conversa.js`: o laço reserva o orçamento ANTES de cada rodada (somando o que a resposta já gastou, `jaGastoBrl`) e para com
  `OrcamentoEsgotado`; `modo` interno ou cliente; o `AbortController` do Parar (`paradas.js` e `POST /api/rise-ai/parar`); as
  `fontes` da pesquisa em `estruturado.fontes`.
- `ferramentas/internet.js` (`pesquisarNaInternet`, fora do catálogo comum) e `src/lib/ia/pesquisaGeral.js` (a chamada à Anthropic).
- `modoCliente.js` e o perfil `publico` em `ferramentas/`; `textoSeguro.js` e `src/components/riseAi/TextoDaIA.jsx`.
- Chat: `MensagemDaIA`, `BarraDaResposta`, `Chat` (Enviar e Parar no mesmo lugar, Esc para), `ControlesDaConversa`.
- Configurações: `abasDeConfiguracao.js` (`salvarAba`, `ABAS`, `RECURSO_DA_ABA`), `versoesDePrompt.js`, e em `src/components/riseAi/`
  `ConfiguracoesEmAbas`, `FormularioConfiguracao` (Modelos), `AbaOrcamentos`, `AbaCanais`, `AbaAtendimento`, `BarraDeOrcamento`
  (também no Consumo) e `salvarDaAba.jsx`. `consumo.js` ganhou `gastosOutrosPorDia` e `linhasComOutros`.
- Acessos: `riseAi.configuracoes.modelos|orcamentos|canais|atendimento` (capacidades) e `riseAi.configuracoes.promptCliente`
  (**só o Administrador**, não delegável).
- Banco: migration `20261013_rise_ia_entrega_a` (`GastoIA`, `ReservaDeGastoIA`, `VersaoDePromptIA`, `MensagemIA.interrompida`).

**Regras que custaram pensar**
- **Orçamento:** R$ 70 (clientes) e R$ 30 (interno), editáveis em Configurações › Orçamentos. Gasto do mês de São Paulo = `MensagemIA.custoBrl`
  + `GastoIA`. Aviso a partir de 80 % (chip "Orçamento interno N %" no chat); em 100 % o chat mostra o erro e o campo de texto desabilita,
  e só o administrador aumenta. Modelo local, modelo sem preço e provedor desconhecido custam zero na conta; as respostas de API
  sem preço aparecem avisadas. Dólar: PTAX do dia, com a fixa de R$ 6,00 se o Banco Central não responder (e ele responde 403 a
  pedido com `$select` a partir da VPS).
- **Parar:** motivo `interrompida` (não aciona a reserva); a resposta fica gravada com o texto parcial, o selo "interrompida" e o custo
  **estimado por caracteres** (`~`). Recarregar a página NÃO para: a resposta termina e é gravada. Só a dona da conversa para, e o
  registro é em memória do processo.
- **Texto seguro:** o que o modelo escreve nunca vira HTML; só é clicável o endereço de `linksPermitidos` (o `urlLoja` dos produtos
  citados e as fontes da pesquisa), com o domínio à vista. O botão Copiar entrega texto puro.
- **Modo cliente:** a frase "escreva a resposta para o cliente" roda com o perfil `publico` (sem custo, fornecedor, localização,
  concorrentes, margem nem saldo do Bling; estoque só em faixa; só produto ativo e publicado), sem internet e com um histórico que leva
  só as mensagens do USUÁRIO. O código não tem perfil padrão: perfil ausente é erro.
- **Internet:** um interruptor (Configurações › Canais), desligado de fábrica, só no chat da equipe. A busca é a ferramenta do servidor
  da Anthropic (até 3 buscas, US$ 0,01 cada) com o Haiku e, se a API a recusar, o Sonnet; fonte citada e **nunca `web_fetch`**. O gasto
  vai para `GastoIA` e aparece na coluna "Outros" do Consumo.
- **Abas de Configurações:** cada uma grava só os campos dela e confere o recurso dela em "editar"; orçamentos, internet e prompts entram
  na `AuditoriaDeAcesso` na mesma transação, e os dois prompts guardam as 20 versões mais recentes (a "versão anterior" aparece na aba).
  Sem permissão de editar, o `fieldset` trava os campos e o motivo vai no `title`; trocar de aba com alteração não salva pergunta.
- **Teste:** o que mexe em dinheiro usa meses falsos de 2025 (`dependencias.agoraDoOrcamento`); o gasto da pesquisa leva o id da
  conversa, então o `limpar()` o apaga por esse id (antes ele deixava R$ 0,12 de mentira por rodada no orçamento do dono).

**Para pôr no ar (só com o "sobe"):** deploy normal pelo cartão "Atualizar a VPS" (aplica a migration `20261013_rise_ia_entrega_a`,
com backup antes); nenhuma variável nova no `.env`. O passo 10 do roteiro precisa da chave da OpenAI cadastrada **na VPS** (o banco é outro).

**Roteiro do dono (no Rise do PC, depois de reiniciar o servidor):**
1. Rise AI › Configurações tem quatro abas (Modelos, Orçamentos, Canais, Atendimento). Orçamentos mostra R$ 70 e R$ 30 e as barras do mês.
2. Orçamentos: trocar o interno para `45,50` e Salvar; a barra mostra o novo teto. Digitar `abc` mostra o erro no campo e não grava.
3. No chat, perguntar "qual Arduino para acender um LED?": a resposta é texto corrido (sem quadro), com Copiar, 👍/👎, o modelo, o
   tempo e o custo. Copiar cola o texto puro.
4. Perguntar algo longo e clicar **Parar** no meio: a resposta fica com o selo "interrompida" e o custo com "~". Recarregar a página
   no meio de outra resposta: ela termina e aparece no histórico.
5. Escrever "escreva a resposta para o cliente": o texto sai puro, com o chip "texto para o cliente", sem custo nem fornecedor.
6. Canais: ligar a internet; o chip "Internet ligada" aparece no chat; perguntar um dado técnico fora do catálogo; a resposta cita a
   fonte com link; em Consumo aparece o gasto em "Outros".
7. Orçamento interno em R$ 0,01 e perguntar algo com um modelo de API: o campo de texto desabilita e a mensagem diz que só o
   administrador aumenta. Voltar o teto a R$ 30.
8. Consumo: as duas barras no topo, a coluna Outros e nenhuma coluna "Sem separação".
9. Abrir uma conversa **antiga** (da Entrega 1): a resposta aparece sem o "### Para a equipe" cru.
10. **Troca para o GPT-4.1 mini** (quando a chave da OpenAI existir na VPS): Configurações › Modelos › cartão OpenAI → colar a chave →
    Testar conexão → habilitar `gpt-4.1-mini` → Padrão = OpenAI / `gpt-4.1-mini`, Reserva = Anthropic / `claude-haiku-5-5` → Salvar →
    perguntar de novo e conferir o selo do modelo e o custo.

## Chat da loja (o Hobi), fase 1: fundação segura (19/11/2026)

Pedido do dono: um chat com IA no site da loja (Loja Integrada), no molde do Assistente Mamute, com a mesma inteligência que vai
atender o WhatsApp. O assistente se chama **Hobi** (mascote em `docs/mascote-hobi/`, só do site: no WhatsApp a foto continua o logo).
Spec `docs/superpowers/specs/2026-11-19-chat-ia-na-loja-design.md`; plano
`docs/superpowers/plans/2026-11-19-chat-da-loja-fase-1-fundacao-segura.md` (8 tarefas, inline, commits `5f0842d` a o do fechamento).
**SEM deploy, e nada visível na loja:** o chat nasce desligado. Fases 2 (janela e telas), 3 (acompanhar pedido) e 4 (ligar) sem plano.

**As duas regras do dono, que valem para toda sessão que mexer aqui:** "não pode haver vazamento de dados e não pode colocar todo o
sistema do Rise em risco". Elas são garantidas por construção, não por cuidado:

- **Usuário de banco `rise_ia`** (migration `20261120b_ia_papel_e_visoes`, gerada de `src/lib/riseAi/cliente/sqlDoPapel.js`): não lê
  tabela nenhuma do Rise. Só as visões `ia_produto_publico` (preço de venda e **faixa** de estoque, nunca a quantidade; sem custo,
  localização, fornecedor, NCM), `ia_kit_publico`, `ia_conhecimento_publico` e `ia_configuracao`; as conversas e o orçamento por linha
  (RLS: só canal `LOJA` e escopo `CLIENTES`); não apaga nem reescreve mensagem. Limite de 12 conexões e 8 s por consulta.
  **Tabela nova nasce fechada para ele; para abrir algo, mexa no `sqlDoPapel.js` e gere a migration, nunca um `GRANT` solto.**
- **Serviço `ia` separado** (`scripts/ia-processo.js`, `node:http`, sem Next): no compose tem perfil `ia`, não usa a âncora `*rise`
  (não recebe o `.env` nem monta `dados/`), é `read_only`, mora nas redes `borda_ia` e `dados_ia` e não alcança `app`, `worker` nem
  `auth`. **O processo se recusa a subir** se achar no ambiente `ENCRYPTION_KEY`, o segredo de borda ou qualquer `BLING_*`, `ML_*`,
  `LI_*` (`cliente/ambiente.js`), ou se a `DATABASE_URL` não for a do `rise_ia`.
- **Endereço `hobi.4hobby.com.br`**, irmão de `rise.4hobby.com.br` (nunca debaixo dele: o cookie do login do painel vazaria). O
  bloco do Caddy é o `deploy/caddy/assistente.modelo`, que só passa a valer quando o `deploy/preparar-ia.sh` o copia para
  `ligado-assistente.caddy` (fora do git; o Caddyfile importa `ligado-*.caddy`). Só três rotas: `GET /status`, `POST /chat` (SSE) e
  `POST /avaliar`; o resto é 404.

**O cérebro** (`src/lib/riseAi/cliente/`, o mesmo que o WhatsApp vai usar): `cerebro.js` (`responderAoCliente`: mascara a mensagem,
roda o laço com o modelo principal e a reserva, reserva o orçamento antes de cada chamada), `ferramentas.js` (8 ferramentas, todas
de leitura; `mostrarProdutos` só aceita SKU que veio de busca e relê o cartão do banco), `filtroDeSaida.js` (todo "R$" tem de ter
vindo de ferramenta; link e telefone só da loja; sem termo interno), `limites.js` (em memória), `turnstile.js`, `dados.js` (só as
visões), `segredos.js` (as duas chaves do serviço, cifradas com a chave derivada do `IA_SEGREDO`, não com a `ENCRYPTION_KEY`).

- **Ajustes de 20/11/2026 (as pendências da revisão final, pedido do dono):**
  - **Conta só pela ferramenta `calcularTotal`** (códigos que vieram de busca + quantidades → subtotais e total, em centavos): o
    valor de várias unidades e o total passam no filtro só quando saíram dela (`saida.valores`); conta de cabeça do modelo continua
    reprovada. Aceitar "múltiplo de um preço visto" no filtro foi descartado: com um resistor de R$ 0,10 na resposta, quase qualquer
    valor inventado passaria.
  - **O `IA_SEGREDO` nunca é usado direto:** `derivarChave(segredo, "segredos" | "passe")` (HKDF-SHA256, `segredos.js`) dá a chave do
    AES e a do passe do Turnstile, diferentes. **A tela da fase 2 que cifra as chaves coladas pelo dono tem de usar
    `derivarChave(IA_SEGREDO, "segredos")`**, senão o serviço não abre o que ela gravou.
  - **Histórico que volta ao modelo = só pares pergunta + resposta válida** (`historicoParaOModelo`, `conversasDoCanal.js`): a
    pergunta que ficou sem resposta (modelos fora do ar, orçamento esgotado) continua gravada para a Revisão, mas não volta ao modelo.
  - **A vaga da sessão é devolvida mesmo se abrir o fluxo de eventos falhar** (`aoChat`: o `writeHead` entrou no `try`; a porta
    responde 500 sem detalhe).
  - **Continuam abertos:** o contêiner `read_only` e o modelo do Caddy seguem sem validação no Docker do PC (Docker parado); e o
    gasto do chat em "Outros" no Consumo e o 👎 do visitante só gravado ficam para as telas da fase 2.

- **O texto NÃO sai letra a letra:** sai inteiro, uma vez, depois do filtro (a spec exige o filtro antes de qualquer texto chegar
  ao visitante). Enquanto isso saem eventos `status`.
- **Custo:** a resposta a cliente grava um `GastoIA` de tipo `CONVERSA`, escopo `CLIENTES` (é o que o orçamento dos clientes soma);
  as mensagens do canal ficam **fora** do orçamento interno (`orcamento.js`). O serviço usa a cotação fixa do dólar.
- **Configuração:** grupo `chatDaLoja` de `ConfiguracaoIA.dados` (`cliente/configuracaoDoCanal.js`); o serviço a relê a cada 30 s.
  Sem a chave da IA, sem o segredo do Turnstile ou com o banco fora do ar, `/status` responde desligado (falha fechada).
- **Diferenças da spec, decididas na execução:** não existe `deploy/ia.env`: `IA_DATABASE_URL` e `IA_SEGREDO` ficam no `.env` da VPS
  e chegam ao contêiner `ia` pela interpolação do compose (como o segredo de borda chega ao Caddy), porque um `env_file` ausente
  quebraria o deploy das outras sessões; e a revisão final foi feita pelo autor (sem subagente, escolha do dono).

**Subida na VPS (só com o ok e o "sobe" do dono):** (1) um deploy comum aplica as duas migrations e **recria uma vez os contêineres do
banco e do Caddy** (ganharam uma rede: alguns segundos fora do ar; o `deploy-vps.sh` para o worker antes, para as varreduras em
curso voltarem à fila sem gastar tentativa); o serviço `ia` não sobe; (2) com o ok do dono: registro DNS `hobi`
na Hostinger, `./deploy/preparar-ia.sh` (gera na própria VPS a senha do `rise_ia` e o `IA_SEGREDO`, com cópia do `.env`) e outro
deploy; (3) conferir `https://hobi.4hobby.com.br/status` → `{"ligado":false,…}` e qualquer outro caminho → 404. O chat só liga na
fase 2 (tela Canais, chaves coladas pelo dono) e aparece na loja na fase 4.

**Restaurar o dump num servidor novo** exige criar antes o papel (`CREATE ROLE rise_ia NOLOGIN`), senão as concessões e políticas
do dump falham. **Não visto:** nada disto rodou na VPS; o Caddyfile com o `import` e o modelo do endereço só são validados no deploy
(`caddy validate`, antes de trocar qualquer coisa); o provedor de verdade e o Turnstile de verdade nunca foram chamados (os testes
usam falsos). Até a fase 2, o gasto `CONVERSA` aparece em "Outros" no Consumo e o 👎 do visitante só fica gravado (os dois resolvidos na fase 2, abaixo).

## Chat da loja (o Hobi), fase 2: a janela do chat e as telas (20/11/2026)

Plano `docs/superpowers/plans/2026-11-20-chat-da-loja-fase-2-widget-e-telas.md` (8 tarefas, executado inline na `main`). **O código subiu
para a VPS no deploy 20.11.2026.132 (commit `11d5da9`, feito por outra sessão; esta não conferiu na VPS), com o serviço `ia` ainda
desligado (o `preparar-ia.sh` não rodou) e nada visível na loja de verdade:** a etiqueta só é colada na Loja Integrada na fase 4. Faltam a fase 3 (acompanhar pedido) e a 4
(DNS, Cloudflare, chaves, etiqueta).

**A janela (widget)** é um arquivo JavaScript só, montado de duas fontes:
- `assistente/widget/nucleo.js`: a lógica que não depende de tela (sessão, leitor do fluxo SSE, que link e que foto podem aparecer,
  endereço do carrinho, aviso de CPF/cartão, o estado da conversa). **Só `export function`/`export const`, sem `import`, sem
  `window`/`document`:** o montador tira os `export`. Testado em Node (`npm run teste:widget`).
- `assistente/widget/tela.js`: a tela em Shadow DOM (o CSS da loja não entra e o dela não sai). **Dado do servidor é sempre
  `textContent`**; link passa por `linkDaLoja`, foto por `fotoPermitida`, WhatsApp por `linkDoWhatsApp`. Tudo em `try/catch`; o
  `/status` tem 4 s; o script do Turnstile só é carregado na primeira mensagem; não roda em `body.pagina-carrinho`, `/carrinho` nem
  `/checkout`. O endereço do serviço é a origem do próprio script.
- `assistente/mascote/*.webp`: o mascote recortado de `docs/mascote-hobi/` por `npm run hobi:mascote` (fundo claro tirado a partir
  das bordas, tolerância baixa; **só fica bem sobre superfície clara**, e a janela o põe sempre sobre branco). Vai embutido no arquivo.

**Publicar uma versão da janela:** `npm run hobi:montar` grava `assistente/publicado/widget-<10 hex>.js` e o `manifesto.json`
(versão = 10 hexadecimais do SHA-256 do conteúdo; integridade `sha384`). O `teste:assistente` falha se o publicado não for o que as
fontes de agora montam. **Regras:** (1) depois de mexer em `nucleo.js`, `tela.js` ou no mascote, montar e commitar o publicado junto;
(2) **depois que a etiqueta estiver colada na loja, nunca apagar um publicado antigo** (a etiqueta antiga aponta para ele; o serviço
serve todos os arquivos da pasta); (3) versão nova só vale na loja depois de colar a etiqueta nova, que a tela Canais mostra; (4)
`assistente/publicado/** -text` no `.gitattributes` e o montador normalizando `\r\n`: a integridade é byte a byte, e o git do PC
converte fim de linha.

**O serviço** (`cliente/servidorHttp.js`) ganhou `GET /widget-<10 hex>.js` (qualquer origem, `Access-Control-Allow-Origin: *` porque
a conferência de integridade exige, cache de 1 ano) e `/status` devolve `publico`. O modelo do Caddy ganhou o matcher `@widget`, e o
`deploy-vps.sh` copia o modelo por cima do `ligado-assistente.caddy` quando eles diferem (antes do `caddy validate`).

**"Quem vê" (`chatDaLoja.publico`, nasce `false`):** `false` = só quem abre a loja com `?assistente=1` (fica lembrado na aba);
`true` = todos. É como o dono testa na loja de verdade na fase 4 sem os clientes verem.

**Carrinho da Loja Integrada, medido em 20/11/2026 no código da própria loja:** comprar é
`GET /carrinho/produto/<id da LI>/adicionar/<quantidade>` com `X-Requested-With: XMLHttpRequest` → JSON `{ status: "sucesso",
mensagem, carrinho_id, produto: { id, sku, nome, preco, quantidade } }`; a loja então faz `$("#carrinho-mini").load("/carrinho/mini")`
e `atualizarCarrinhoMini()`, e se a chamada falha navega para o endereço. A janela faz o mesmo (um item por vez, também no "Adicionar
os N itens" da lista orçada). Página de produto = `body.pagina-produto` + `[itemprop=sku]`.

**Loja de mentira:** `npm run hobi:demo` (`scripts/hobi-demo.js`, `http://127.0.0.1:8790`, configuração `hobi-demo` do preview em
`C:\00-Dev\Projeto_sistema_Rise\.claude\launch.json`, a pasta de CIMA, que é a que o `preview_start` lê). Usa o banco do PC, a chave de
teste do Turnstile (sempre passa) e respostas de ROTEIRO (sem IA e sem gasto); `-- --real` usa a chave da OpenAI do Rise do PC e
**gasta** (só com o ok do dono). "#barrada" ou "#marcacao" na mensagem pedem o roteiro do preço inventado e o da marcação HTML. As
conversas dela ficam no banco do PC e aparecem na Revisão do dia. **Depois de `hobi:montar`, reiniciar a loja de mentira** (ela lê os
publicados na partida).

**No Rise:**
- `src/lib/riseAi/canalDaLoja.js` (lado do Rise; fora de `cliente/`, que é o que o serviço público carrega): `guardarSegredoDoChat`,
  `removerSegredoDoChat`, `testarChaveDoChat`, `faltasParaLigar`, `estadoDoChatDaLoja`, `modelosDoCanal`. Segredo cifrado com
  `derivarChave(IA_SEGREDO, "segredos")`; a trilha (`rise-ai.chatDaLoja.segredo`) guarda só o nome e "cadastrado".
- Tela **Rise AI › Configurações › Canais › Chat da loja** (`CanalChatDaLoja.jsx`; a aba Canais troca Telegram | Chat da loja por
  botões, os dois montados): estado no topo, interruptor, "Quem vê" e três abas internas (Atendimento, Chaves e instalação, Limites e
  modelos). Campos `chat.*` no `salvarAba("canais")`; erro por campo com o nome da validação (`chatDaLoja.whatsapp`). **Ligar com algo
  faltando é recusado dizendo o que falta** (serviço preparado, chave do provedor principal, segredo e chave pública do Turnstile,
  WhatsApp). Sem `<fieldset disabled>`: quem só lê precisa trocar de aba interna.
- **Revisão do dia:** conversa da loja com "Visitante <6 caracteres>", selo "pela loja", e sob cada resposta os cartões, a lista
  orçada, a passagem ao WhatsApp, a nota do visitante e o quadro âmbar "Barrada pelo filtro" com o texto que o visitante NÃO viu
  (`riseAi/revisaoDaLoja.js`). O 👎 do visitante sinaliza a conversa e **não chama a IA sozinho** (qualquer pessoa gastaria o
  orçamento); sugestão de conversa de cliente leva o selo "veio de conversa com cliente" e a nota aprovada nasce interna.
- **Consumo:** `gastosOutrosPorDia` não soma o tipo `CONVERSA` (a resposta da loja já está na linha do modelo; aparecia em dobro);
  barra "Clientes (loja e WhatsApp)". **Saúde:** linha "Assistente da loja" (`avaliarAssistente`: desligado = informação; ligado
  sem sinal há 2 min = vermelho; ligado com algo faltando = amarelo; no PC, "só roda na VPS").

**Ajustes do dono de 22/11/2026** (lista em `docs/superpowers/plans/2026-11-22-chat-da-loja-ajustes-do-dono.md`, feitos juntos a pedido
dele: "anote e faça tudo no final"):
- **Chamada acima do robô** (refeita no mesmo dia a pedido do dono): balão "Hobi / Olá! Está com alguma dúvida? Me pergunte que eu te
  ajudo." e, entre ele e o robô, o símbolo de wi-fi EM PÉ (ponto e dois arcos, no desenho dos ícones que o dono mandou) logo acima da
  antena, acendendo do ponto para os arcos. Aparece **1 s** depois de a página abrir, com a janela fechada; o X e abrir o chat a
  escondem **só naquela página** (atualizar ou trocar de página mostra de novo; nada é guardado na aba).
- **WhatsApp:** os números vêm de **Configurações › Dados da empresa** (`celular` = comercial, `whatsappTecnico` = suporte técnico). A
  visão `ia_configuracao` ganhou SÓ essas duas colunas (migration `20261122_ia_whatsapp_da_empresa`, gerada por
  `sqlDaMigracaoDoWhatsappDaEmpresa`; o papel `rise_ia` continua sem concessão em `DadosDaEmpresa`, que entrou nas tabelas proibidas).
  A passagem ganhou o motivo `suporte_tecnico` → WhatsApp técnico e o botão "Falar com o suporte técnico" (`passagem.tipo`); sem
  número técnico, vai ao comercial. O campo "Link do WhatsApp" da tela Canais saiu (só mostra os dois números, com o link para Dados da
  empresa); o que falta para ligar confere o celular da empresa. A loja de mentira usa os números de verdade.
- **Saudação e atalhos:** subtítulo "Assistente virtual da 4hobby"; saudação de fábrica dizendo o que ele faz; atalhos Encontrar um
  componente · Tirar dúvida técnica sobre um produto · Colar lista de peças · Falar no WhatsApp ("Acompanhar meu pedido" na fase 3).
  **Todo atalho abre a conversa com uma fala do Hobi feita na janela** (evento `abertura`, troca `local`: sem IA, sem gasto, sem nota).
  Na dúvida técnica numa página de produto aparece o botão "O produto desta tela: <nome>" (nome de `h1.nome-produto`/`[itemprop=name]`).
- **Lista em qualquer formato:** quem separa itens e quantidades é a IA; `pareceLista` (linhas, `;`, `, ` com espaço, tabulação; 3+
  itens) só avisa o modelo. "2,2k" não separa. Fala do atalho: "Pode colar sua lista aqui. Eu analiso e te mostro em instantes o que
  temos." **Não provado com a IA de verdade** (o provedor falso não lê formato).
- **Cores:** o dono testou o tema laranja, preto e branco (logo dos Legendários) e pediu para **voltar ao verde** ("estava melhor"):
  a janela e o mascote são os verdes de antes (o recolorido saiu do `recortar-mascote.js`).
- A loja de mentira aceita `-- --porta=8791` (segunda cópia ao lado de uma aberta; preview `hobi-demo-8791`).

**Não visto:** nada disto rodou na VPS; Guardar/Remover/Testar de um segredo e o Copiar da etiqueta não foram clicados na tela (no PC
os campos ficam travados sem o `IA_SEGREDO`; a regra tem teste); IA de verdade na janela (`--real` não rodou); o desafio do Turnstile
quando ele exige clique; `/status` fora do ar na carga da página (só por teste do núcleo); leitor de tela; a janela dentro da Loja
Integrada de verdade. No painel do navegador em segundo plano as animações param (por isso a abertura anima só o deslocamento).

## Chat da loja (o Hobi), fase 3: acompanhar pedido e anexar arquivo (22/11/2026)

Plano `docs/superpowers/plans/2026-11-22-chat-da-loja-pedido-e-anexo.md` (7 tarefas; o dono aprovou com "opção 01" e acrescentou:
**limite estourado mostra um texto para falar no WhatsApp, com o link clicável**). Commits `c95e46d`..o do fechamento, na main, **SEM
deploy** (o próximo "sobe" aplica as migrations `20261122_ia_whatsapp_da_empresa` e `20261123_ia_situacao_do_pedido`).

**Acompanhar pedido** (itens 7 da lista de ajustes; o formulário da Mamute sem a linha do WhatsApp):
- **No banco:** função `ia_situacao_do_pedido(numero, prova)` (`SECURITY DEFINER`, gerada por `sqlDaMigracaoDoPedido` em
  `cliente/sqlDoPapel.js`; o `teste:ia-isolamento` confere a migration igual ao gerador). O papel `rise_ia` só ganha `EXECUTE`: continua
  sem ler `PedidoDeVenda`, `Cliente` e `Envio` (os três nas tabelas proibidas, com `TentativaDePedidoIA`). Só pedidos de `origem` LI e
  Bling, pelo `numero`, `idExterno` ou `blingNumero` (sem pontuação, maiúsculas); prova = dígitos do CPF/CNPJ (11 ou 14) ou e-mail, do
  pedido ou do cliente ligado. Devolve situação, status do envio, transportadora, rastreio (o `Envio` do Rise vence o JSON da origem),
  link, o dia da venda e o "atualizado". **"Não achei" é a mesma resposta** para número inexistente, documento errado e pedido do ML.
  Tentativas em `TentativaDePedidoIA` (número só em sha256; `hora-HH` é o teto geral): 5 erros por número no dia e 300 consultas por hora.
- **No serviço:** `POST /pedido` (`cliente/pedido.js` normaliza e monta o texto; mesma verificação de robô do `/chat`); 5 erros por
  visitante no dia e 10 consultas por IP na hora (`LIMITES_DO_PEDIDO`, fixos, a tela Canais ainda não os mostra). Todo limite = 429 com o
  WhatsApp comercial. **Nada vai à IA nem à conversa.**
- **Na janela:** atalho "Acompanhar meu pedido" (fala "Me passe o número do pedido e o CPF, CNPJ ou e-mail usado na compra." e o
  formulário com Consultar); "cadê meu pedido?" na conversa faz o modelo chamar `abrirConsultaDePedido` (ferramenta sem dado: só manda a
  janela mostrar o formulário; o prompt proíbe pedir número ou documento no texto). Cartão com a borda pela situação, linhas, "Rastreio:",
  **Rastrear** e **Ver na loja** (`/conta/pedido/listar`, medido na loja: pede o login e volta para os pedidos). O documento sai do campo
  depois da consulta e não vai ao `sessionStorage`. A saudação de fábrica passou a citar o pedido.

**Anexar arquivo** (item 10):
- **No serviço:** `POST /anexo` (`cliente/anexo.js`): corpo cru de até 5 MB só nesta rota (Caddy: bloco `@anexo` com 6 MB), sessão,
  nome e robô nos cabeçalhos (`X-Sessao`, `X-Nome`, `X-Passe`/`X-Turnstile`). **Tipo pelos bytes** (PNG, JPEG, WEBP, PDF, XLSX pelo
  `xl/workbook.xml`, texto; HTML/XML, executável e zip que não é planilha recusados). Foto regravada pelo `sharp` em JPEG de até 1280 px
  **sem EXIF** (some o GPS do celular); PDF e planilha viram texto (PDF sem texto = "escaneado"; planilha: 1ª aba com dado, 400 linhas;
  o tamanho descompactado declarado no diretório do zip passa de 25 MB = recusado sem abrir); 12.000 caracteres ao modelo; 10 s de teto.
  **Nada vai ao disco:** a guarda (`criarGuardaDeAnexos`) segura um arquivo por visitante por 10 min, e o `/chat` o usa uma vez pelo
  `anexoId`. 5 arquivos por visitante no dia (conta toda tentativa que passou pelo robô). Recusa antes de ler descarta o resto do upload
  (responder no meio dá "falha de rede" no navegador). `requestTimeout` da porta subiu de 15 s para 60 s (celular com sinal fraco).
- **No cérebro:** o texto do arquivo passa pela mesma máscara da pergunta (CPF, e-mail, telefone) antes do modelo e do banco, com
  "Arquivo enviado: nome (resumo)" e o aviso de lista; a foto vai ao modelo como parte imagem (provedores: `conteudo` em partes,
  `partesDoConteudo` no `contrato.js`; OpenAI `image_url` com data URI, Anthropic bloco `image`) e no banco fica só "[imagem enviada: nome]".
- **Na janela:** clipe à esquerda do campo e Ctrl+V de imagem; faixa com nome, tamanho e X; a pergunta mostra "nome (resumo)". Arquivo
  maior que 5 MB e limite do dia: texto + botão do WhatsApp. Sem texto, a pergunta vai como "Veja o arquivo que enviei".
- **Loja de mentira:** pedido 1001 + 123.456.789-09 acha, 9999 dá o limite do banco; o roteiro responde ao arquivo (a lista só é orçada
  quando cada linha tem a quantidade no começo, "10 resistor 10k"; a IA de verdade lê qualquer formato) e à foto sem olhar para ela.

**Não visto:** nada na VPS; a IA de verdade lendo PDF, planilha ou foto (gasta: só com o ok do dono); a função do pedido com os pedidos
reais da VPS; o Turnstile de verdade no `/anexo`; um PDF muito grande no tempo de 10 s; o "Ver na loja" logado.

## Rise AI (Entrega C1, avisos no Telegram, 23/10/2026)

Pedido do dono: "Opção 2: próxima entrega, os avisos no Telegram (C1)", com o plano aprovado ("Aprovar e executar"). Plano:
`docs/superpowers/plans/2026-10-22-rise-ia-entrega-c1-telegram.md` (8 tarefas, inline, commits `776159d` a o do fechamento); spec:
`docs/superpowers/specs/2026-10-12-rise-ia-agente-design.md` §7. **Pronta e testada no PC, SEM DEPLOY** (só com o "sobe"; leva as
migrations `20261022_servico_telegram` e `20261022t_telegram_avisos`). **Antes do deploy, do dono:** o 2º fator do Tinyauth para
Maicol e Andrea (spec §13).

- **Onde mora:** `src/lib/telegram/` (`texto.js` regras puras do texto; `cliente.js` a API do bot; `vinculo.js` o código de vínculo;
  `avisos.js` a rotina do worker; `avisosTipos.js` a lista dos cinco avisos; `estado.js` o que a aba mostra). Telas:
  `src/components/riseAi/AbaCanais.jsx` (Rise AI › Configurações › Canais) e `src/components/acessos/VinculoTelegram.jsx` (Configurações
  › Usuários › usuário › aba Dados). Banco: `Servico.TELEGRAM`, `UsuarioRise.codigoDeVinculoHash`/`codigoDeVinculoExpiraEm`, tabela
  `AvisoTelegram`; `ConfiguracaoIA.dados.telegram = { ligado, avisos: { <tipo>: bool } }` (mescla por chave, inclusive os avisos).
- **Token:** cifrado em `Conexao` (serviço `TELEGRAM`), só de escrita (vai num `FormData`, nunca volta). Ele vai no CAMINHO da URL
  (`/bot<token>/`), então `mascarar` do `httpClient.js` e o `endpoint` gravado em `LogIntegracao` trocam por `/bot***/` (vale para
  todo serviço), e todo erro que o cliente devolve passa por `mascararToken`.
- **Mensagem:** texto puro, sem `parse_mode`, no máximo 4 linhas, trecho de terceiro mascarado (`mascararDadosPessoais`) e cortado em
  120, com `@`, `://` e `/` no começo da linha neutralizados (U+FF20 e U+2215). Único botão: "Abrir no Rise" (`inline_keyboard` com
  `url`), só com `APP_URL_PUBLICA` (o PC manda sem botão). Nenhuma ação por texto recebido.
- **Vínculo sem polling:** o Administrador gera um código (12 caracteres sem `0 O 1 I L`, só o SHA-256 no banco, 10 min), a pessoa manda
  `/vincular CÓDIGO` ao bot, e "Conferir vínculo" faz UMA leitura do `getUpdates` (as 100 mais recentes, `timeout: 0`); a tela mostra
  nome e @ e só "Confirmar vínculo" grava (`telegramChatId @unique`), confirma o `update_id` lido e manda a boas-vindas. Cinco códigos
  errados de um chat anulam o código. Auditoria `telegram.vinculo.iniciar|confirmar|remover`, sem o código. `usuarioParaTela` não manda
  mais o chat nem o hash ao navegador (só `telegramVinculado`).
- **Quem recebe:** usuário ativo, com chat vinculado e com `riseAi.configuracoes.canais` (recurso NÃO delegável: o Administrador).
- **Os cinco avisos** (`rodarAvisosDoTelegram`, worker NORMAL a cada minuto, fora do "pausar a coleta"): produto ativo que zerou o
  estoque, orçamento da IA em 80% e em 100% (uma vez por mês e escopo), pedido de varredura pelo PC esperando com o Rise do PC sem
  responder (`pcSemResposta`), varredura que falhou nas últimas 24 h, e o resumo do dia a partir das 20h de São Paulo (4 linhas:
  consultas pelo MCP e anotadas, produtos que zeraram, varreduras, gasto da IA dos clientes no mês). Cada fato é uma linha de
  `AvisoTelegram` com `chave` única `<fato>:<chatId>` (nunca dois avisos do mesmo fato); até 3 tentativas, chat que bloqueou o bot
  para na hora; no máximo 10 mensagens por volta com 1 s entre elas (o resto sai no minuto seguinte).
- **Linha de base dos zerados:** na primeira volta com o aviso ligado, os produtos que JÁ estão zerados são gravados como "já
  avisados" (`chatId` "base", marca `produto-zerou-base`), sem mensagem: senão o catálogo inteiro chegaria de uma vez. Quem volta a
  ter estoque perde as linhas e avisa no próximo zero.
- **Pane do worker:** `HEALTHCHECKS_WORKER_URL` (opcional, no `.env` da VPS) recebe uma batida a cada 5 min; sem a batida, o e-mail do
  healthchecks.io avisa (o worker caído não tem como avisar pelo Telegram).
- **Ficou para a C2, de propósito:** os avisos que dependem do WhatsApp e do serviço `ia` (conversa passada a humano, cliente sem
  resposta, aguardando retorno, contato suspeito, erro no serviço `ia`/WhatsApp) e o `/status` do bot (é leitura de texto).
- **Não visto:** um envio real ao Telegram (nenhum token real entrou no PC) e a tela no navegador: o único `next dev` desta pasta era de
  outra sessão e estava preso num 500 do cache do Turbopack por um import dela. Conferir no roteiro abaixo.
- **Configurado e no uso real desde 19/11/2026:** bot `@rise4hobby_bot`, Maicol vinculado, os 9 avisos ligados. A 1ª volta gravou a
  linha de base (299 zerados, nenhum enviado) e mandou 5 de catálogo do ML e 1 da Saúde; o "Produto zerou" do 130506 chegou ao
  celular, mas **7 min depois**: a rotina rodava DENTRO da volta do worker, uma rotina depois da outra, e o `monitorLI` (99
  produtos no ritmo da API da LI) segura a volta ~8 min.
- **Relógio próprio dos avisos (19/11/2026, pedido do dono, Opção 1):** `ligarRelogioDosAvisos` (`src/lib/telegram/relogio.js`) roda
  `rodarAvisosDoTelegram` a cada minuto fora da volta, ligado na partida do worker normal (não no do PC nem no de `COLETA_FONTES`).
  A próxima rodada só é agendada depois de a anterior terminar (`setTimeout`, o molde do `sinalDeVida`): nunca duas juntas, que
  mandariam o mesmo aviso duas vezes. O `sair()` espera a rodada em curso antes de soltar o banco. 5 asserções no `teste:telegram`.
  **Não visto no worker de verdade** (o do PC varreria a fila de coleta): conferir na VPS que a linha `telegram` de `RotinaDoWorker`
  anda a cada minuto enquanto o `monitorLI` roda.
- **Nova venda com foto dos produtos (19/11/2026, pedido do dono, Opção 2 "uma foto para cada produto" + o nome do cliente; SEM
  deploy):** o aviso `novaVenda` passou a ser "Nova venda <canal> <número>", "Cliente: <nome>", uma linha por item
  ("2× 100101 Nome · R$ 25,80": a quantidade que o cliente comprou, com o Kit de 20 contando 1; nosso código quando o item casou;
  o título do anúncio; o total da linha) e "Total: R$ …". É o único aviso que passa de 4 linhas (`limiteDeLinhasDoTipo`, até 8
  itens + "e mais N itens"; nome cortado em 50 para caber nos 1.024 da legenda). **Fotos:** `fotosDaVenda` (`avisos.js`) lê na
  hora do envio a foto principal de cada produto vendido (ordem dos itens, sem repetir, até 10; reserva nunca), e
  `enviarFotos` (`cliente.js`) manda UMA por `sendPhoto` (legenda + botão) e DUAS ou mais num álbum (`sendMediaGroup`); o álbum
  não aceita botão, então o "Abrir no Rise" vai como link na última linha da legenda (`caption_entities`, sem `parse_mode`). As
  fotos sobem em multipart (o Rise fica atrás de login). Item fora do Rise, produto sem foto, arquivo que sumiu ou foto acima de
  10 MB ficam de fora; sem nenhuma foto, ou com a foto recusada pelo Telegram, sai o texto na mesma volta (chat bloqueado não
  ganha a 2ª tentativa). Sem coluna nova: a linha de `AvisoTelegram` guarda só o texto. **Só conferido contra o Telegram falso**
  (22 asserções novas); o 1º álbum de verdade é o teste. Venda cujo aviso já estava gravado sai no texto antigo.
- **Formato novo da nova venda (24/11/2026, desenho do dono, aprovado em esboço; SEM deploy):** a 1ª linha é "Canal de
  venda: <canal>": a Loja Integrada sai como "LI" e, com o Bling, leva " - Pedido: <número>" ao lado; o **Mercado Livre não
  mostra o número** ("caso for ML não precisa"). O item passou a "2× 100101 Nome - R$12,90 cada" (valor de UMA peça = total
  da linha ÷ quantidade, já com o desconto; "cada" só com mais de uma). Antes do total: na LI e no Bling, "Envio:
  <transportadora> (<serviço>)" (`envio.transportadora` e `envio.servico` do pedido; só um deles, ou os dois iguais, sai uma
  vez; nenhum, sem linha); no ML, "Enviar até: 25/11 (quarta)" (`despacharAte` no dia de São Paulo; sem data, sem linha).
  `linhaDoEnvio`, `diaComSemana` e `CANAL_NA_VENDA` em `texto.js`; o resumo das 20h segue com "Loja Integrada" por extenso.
  O limite passou a 13 linhas. **Não conferido com pedido real:** como a LI e o Bling gravam a transportadora e o serviço
  (pode sair "SEDEX (sedex)" ou só um dos dois) e se o ML já traz o `despacharAte` no minuto do aviso. Como o aviso do ML
  não tem mais o número, o teste acha as vendas do ML pelo cliente ou pelo título do item.
- **Resumo das 20h com as vendas do dia (19/11/2026, pedido do dono: "número de vendas em cada canal. Valor financeiro de venda
  e lucro do dia"; SEM deploy):** o resumo abre com "Vendas do dia: N · R$ …", uma linha por canal (Mercado Livre, Loja
  Integrada e Bling sempre, mesmo com zero; outro canal só com venda) e "Lucro do dia: R$ …", e mantém as três linhas de antes
  (consultas, varreduras, IA). `vendasDoDia` (`avisos.js`) usa a regra da tela Vendas e do `relatorioDeVendas` do MCP:
  cancelado não entra, o valor é o `total` do pedido (com o frete cobrado) e o lucro é o `lucroQueConta` (real do pedido
  fechado ou devolvido, estimado dos outros); venda sem lucro calculado fica fora da soma e o texto diz "(fora N vendas sem
  custo)". **Desde 20/11/2026 (pedido do dono: "Pode remover a varredura da mensagem. E vendas após as 20hrs contabiliza
  para o dia seguinte"; SEM deploy):** a linha "Varreduras: …" saiu (ficam consultas e IA; o aviso "Varredura falhou"
  continua existindo) e o resumo conta **das 20h da véspera às 20h do dia**, em São Paulo (`janelaDoResumo`, `avisos.js`):
  a venda das 20h30 entra no resumo do dia seguinte. A janela é fixa, não "até agora": resumo que sai atrasado conta o
  mesmo e nada se repete. Consultas e produtos que zeraram seguem a mesma janela. Até ali era o dia do calendário, e a venda
  feita depois das 20h não entrava em resumo nenhum. Limite próprio de 9 linhas (`LIMITE_DE_LINHAS_DO_RESUMO`).
- **Nova venda da Loja Integrada só com o pagamento aprovado (20/11/2026, pedido do dono: "Nos pedidos da Li apenas me enviar
  se o pagamento tiver sido aprovado"; SEM deploy):** o pedido da LI nasce "aguardando pagamento" (pix, boleto) e pode ser
  pago dias depois, ou nunca. `novasVendas` (`avisos.js`) separa a LI: avisa o pedido que já está pago ou adiante (status
  diferente de `AGUARDANDO_PAGAMENTO` e `CANCELADO`) e cujo pagamento foi nas últimas 24 h, lido do histórico de situações
  da LI (`pagoEmNoHistoricoDaLI`, `lib/pedidos/despacho.js`, a mesma conta do prazo de envio de 24 h); sem o passo no
  histórico vale a data da venda. Assim o boleto pago 3 dias depois avisa na hora do pagamento, e o pago há mais tempo (carga
  inicial, releitura) não. **Mercado Livre e Bling continuam como antes** (lido há 2 h e vendido há 24 h, pago ou não: ele
  só pediu a LI). **No resumo das 20h a LI também conta só paga, e pelo pagamento** (pedido do dono no mesmo dia: "vendas da
  li nao pagas nao devem ser contabilizda. Se for paga depois das 20hrs entra para o dia seguinte"): `vendasDoDia` soma o
  pedido da LI no período em que o pagamento caiu (`pagoEmDaLI`), não no da venda; o boleto de anteontem pago hoje é venda de
  hoje, e o pedido sem pagamento não entra em dia nenhum. Aqui o resumo se afasta da tela Vendas, que lista pela data da venda.
- **Produto zerado dentro do resumo das 20h (22/11/2026, pedido do dono: "A mensagem de produto zerado deve mostrar junto com o
  relatorio das 20hrs"; SEM deploy):** não sai mais uma mensagem por produto. A rotina continua anotando cada zerado em
  `AvisoTelegram` (`produtosZerados`: linha de base, rearme de quem voltou a ter estoque), mas a linha nasce já tratada
  (`enviadoEm` e `criadoEm` = a hora da volta, em `rodarAvisosDoTelegram`), e o resumo fecha com "Produtos que zeraram: N" e uma
  linha "• código nome" por produto (até 15, depois "e mais N produtos"; nenhum: "nenhum"), dos que zeraram na janela das 20h às
  20h **e continuam zerados** (`zeradosDaJanela`). Com "Produto que zerou" desmarcado na aba Canais o bloco some; com o **resumo
  desmarcado** o zerado volta a sair na hora (não haveria onde mostrar). Limite do resumo: 26 linhas.

**Roteiro do dono (depois do deploy, na VPS):**
1. No Telegram, abrir o @BotFather, enviar `/newbot`, escolher o nome e copiar o token.
2. Rise AI › Configurações › Canais: colar o token, **Guardar**, **Testar conexão**: aparece "Conectou: @seu_bot".
3. Configurações › Usuários e funções › seu usuário › aba Dados › Telegram: **Gerar código**. No Telegram, abrir o bot, **Iniciar** e
   enviar `/vincular <código>`. No Rise, **Conferir vínculo**: aparece seu nome e @; **Confirmar vínculo**: chega no celular "Telegram
   ligado ao Rise para Maicol".
4. Canais: ligar **Bot ligado** e **Salvar**. Zerar o estoque de um produto de teste pela lista: em até 1 minuto chega "Produto zerou:
   …" com o botão **Abrir no Rise** (leva ao cadastro). Os produtos que já estavam zerados antes de ligar NÃO chegam.
5. Às 20h chega o "Resumo de dd/mm" em 4 linhas. Desmarcar "Resumo do dia às 20h" e Salvar: no dia seguinte não chega.
6. (Opcional) Criar um check de 5 min no healthchecks.io, pôr a URL em `HEALTHCHECKS_WORKER_URL` no `.env` da VPS e recriar o worker.

## Saúde do Rise (25/10/2026)

Pedido do dono: "um cartão em Configurações chamado Saúde do Rise; ali devem ser monitorados todos os workers, banco de dados,
integrações e outros itens relevantes", com aviso no Telegram ("telegram agora") e o check "Site do Rise no ar" no
healthchecks.io. **Pronto e testado no PC, SEM DEPLOY** (leva a migration `20261025b_rotina_do_worker`, só tabela nova).

- **Tela** `/configuracoes/saude` (cartão "Saúde do Rise" em Configurações, com o detalhe vivo "Tudo certo" ou "1 em vermelho · 1
  em amarelo"). **Só o Administrador** (recurso `tela.configuracoes.usuarios`, não delegável: mostra as travas e as conexões da
  conta). Quatro grupos: Workers e rotinas, Banco e servidor, Integrações, IA e varreduras. Ponto verde/amarelo/vermelho por item
  (cinza = sem dado ou não se aplica; azul = só informação), link para a tela do item. Botões **Atualizar** e **Testar integrações
  agora** (o mesmo `testar()` de Integrações, só leitura, só nos conectores já conectados; grava em `Conexao` pelo `registrarTeste`).
- **Regras puras** em `src/lib/saude/regras.js` (sem imports); leitura em `coletar.js` (só banco, disco e `.env`; nenhuma API; cada
  parte que falha vira um item vermelho com o motivo); gravação em `registro.js`.
- **Rotinas do worker:** cada rotina do worker NORMAL passa por `rodarRotina(id, intervaloMs, fn)` (`worker-processo.js`), que grava
  em `RotinaDoWorker` a última volta boa, a última falha com o erro, o aviso de falha parcial ("2 falha(s)"), a duração e o
  intervalo. Ids em `ROTINAS_DO_WORKER`: estoqueBling, estadoML, monitorLI, concorrentesML, aguardandoEstoque, telegram,
  rotinaSemanal, fotoMensal, temporarios. Falhou na última volta = vermelho; sem volta boa em 2 intervalos = amarelo, em 3 =
  vermelho. A memória do worker (heap contra o teto do V8) vai na linha "memoria" de hora em hora (amarelo > 80%, vermelho > 92%).
  **O worker do PC não grava** (ele escreve no banco da VPS e não pode se passar pelo normal). No PC a tela mostra o worker e as
  rotinas numa linha só ("só rodam na VPS").
- **Outros itens:** worker vivo (`WorkerColeta.sinalEm`, vermelho sem sinal em 1 min), banco (latência medida depois de aquecer a
  conexão e tamanho), disco de `dados/` (amarelo < 15% livre, vermelho < 10%), backup mais novo em `dados/backup` (na VPS: amarelo >
  26 h, vermelho > 50 h; no PC só informação), batidas do healthchecks.io configuradas (só diz SE a URL existe, nunca o valor),
  travas de escrita e versão (informação), Bling/ML/LI (obrigatórias: vermelho sem conexão, expirada, com erro ou com o último
  teste falho; amarelo com 401/403 ou 429 nas últimas 24 h em `LogIntegracao`), Telegram e OpenAI (opcionais), orçamentos da IA,
  varreduras (amarelo com falha em 24 h) e o Rise do PC (vermelho com pedido esperando e o PC sem responder).
- **Telegram:** tipo novo `saudeDoRise` ("Saúde do Rise: item em vermelho", ligado de fábrica e para quem já salvou a aba Canais,
  porque a configuração mescla por chave). A rotina dos avisos lê a saúde no máximo a cada 5 min e manda UM aviso por item
  vermelho por dia de São Paulo (chave `saude:<item>:<dia>`), com o botão "Abrir no Rise" em `/configuracoes/saude`. Ficam de fora
  o pedido do PC e os orçamentos (já têm aviso próprio).
- **Site do Rise no ar:** `deploy/site-no-ar.sh`, no cron do host a cada 5 min (`deploy/crontab`, instalado pelo deploy): a mesma
  conferência do fim do deploy (foto inexistente = 404, o app respondeu; `/produtos` sem login = 401, o login respondeu e continua
  fechado) e a batida em `HEALTHCHECKS_SITE_URL` (`/fail` quando falha, com uma linha no `cron.log`). É o único aviso que chega com a
  VPS inteira fora do ar.
- **Teste:** `npm run teste:saude` (regras, gravação e a coleta nos modos PC e VPS; só escreve `zz-saude-*`). O `teste:telegram`
  desliga o aviso da saúde no bloco da rotina (ela lê o estado real do PC).
- **Visto na tela (PC, servidor de outra sessão):** a página, o cartão e o "Testar integrações agora" (Bling, ML e LI ok). **Não
  visto:** a tela na VPS com as rotinas preenchidas, um aviso real no Telegram e a primeira batida do site.

## Compras (26/10/2026)

**Voltar para rascunho (11/11/2026, pedido do dono: "tenho que alterar um parâmetro de quantidade" do PC-0024 enviado; Opção 2):**
item no menu ⋮ do pedido ENVIADO, com pergunta. `mudarStatus(id, "RASCUNHO")` recusa com estoque lançado (lançamento vivo),
pedido do AliExpress e outro rascunho aberto do mesmo fornecedor (sob a trava `compras.rascunho.<id>`, a mesma do
`rascunhoDoFornecedor`: nunca dois rascunhos do mesmo); volta com `enviadoEm` nulo, e o "Marcar como enviado" grava a data nova.
PARCIAL não volta. Testes no `teste:compras`.

**Prazo de todos e "Lançar todos" (07/11/2026, pedido do dono):** linha "Todos os itens" em cima das colunas Prazo e Chegada
(`BlocoItens`, só com 2+ itens): o campo de dias vale na hora para todas as linhas (continuam editáveis uma a uma; salvar
depois), e **Lançar todos (N)** abre `PopupLancarTodos`, que lança o que falta de cada item pelo MESMO `lancarEstoqueAcao`, um
depois do outro; o depósito que o Bling pedir é perguntado uma vez e vale para os seguintes; item que falha não para os outros
e a linha diz o motivo (com "Reenviar" na célula Chegada). Conferido no PC com dados ZZ (o Bling recusou pela trava do PC).
**Estoque virtual na lista de Produtos:** ao passar o mouse no estoque, `DicaRapida` (150 ms, `src/components/ui/`) mostra
"Estoque virtual: N un. a caminho" (o que falta lançar dos pedidos ENVIADOS/PARCIAIS, caixas × fator) e "Previsão de
entrega: Em 10 dias (17/11) · PC-0002" (envio + prazo; "Amanhã", "Hoje", "Atrasada N dias"; um pedido por linha quando há
vários), com os estoques nos canais embaixo (`estoqueVirtualDosProdutos` em `lib/compras/estoqueVirtual.js`; só com o
estoque exato).


**Comprovantes de pagamento (09/11/2026, pedido do dono: "fazer upload do comprovante de pagamento"; Opção: vários arquivos):** no
bloco Pagamento do editor do pedido de compra, `ComprovantesDePagamento.jsx` anexa (vários de uma vez) e exclui (com a janela que
mostra o nome) NA HORA, sem o Salvar e em qualquer situação do pedido, porque o pagamento costuma vir depois de enviado. Tabela
`ComprovanteDePagamentoCompra` (migration `20261109e`, apaga junto com o pedido), arquivo em `dados/compras/<id>/comprovantes/` com
nome gerado e formato conferido pelos BYTES (PDF, JPG, PNG, até 20 MB; `guardarComprovante` em `lib/compras/arquivos.js`), download
em `/api/compras/<id>/comprovantes/<comprovanteId>` (login e `tela.compras.pedidos` ver). Testes no `teste:compras`.
Pedido do dono (ditado em partes, com prints do pedido de compra do Bling). Spec `docs/superpowers/specs/2026-10-26-modulo-compras-design.md`,
plano `docs/superpowers/plans/2026-10-26-modulo-compras.md` (12 tarefas, inline). **Pronto e testado no PC, SEM DEPLOY** (leva a migration
`20261026_compras`, só aditiva, que semeia os Dados da empresa).

- **Onde mora:** `src/lib/compras/` (`regras.js` puro: totais, `lerDesconto`, `aCaminho`, `estadoDoCarrinho`, `precoInicialDoItem`,
  situações; `banco.js`; `esquema.js` zod; `lancamento.js`; `arquivos.js`; `pdf.js`; `empresa.js`; `projecao.js`), telas em
  `src/app/compras/` (cartões, `estoque-minimo/`, `pedidos/`, `pedidos/[id]/`, `acoes.js`), rotas `src/app/api/compras/[id]/pdf` e
  `/proposta`, componentes em `src/components/compras/`, e `src/app/configuracoes/empresa/`. Banco: `PedidoDeCompra`,
  `ItemDoPedidoDeCompra`, `LancamentoDoItemDeCompra`, `DadosDaEmpresa`. Acessos: `tela.compras` (+ `estoqueMinimo` e `pedidos`) e
  `acao.compras.lancarEstoque`; preço de compra é `dado.custo` (sem ele o servidor corta os preços e o Salvar não os apaga); a lista do
  mínimo exige `dado.estoqueExato`.
- **Estoque a caminho NÃO é coluna:** é a soma, na leitura, do que falta lançar dos itens de pedidos ENVIADO e PARCIAL. Rascunho não
  conta (o produto continua na lista, com o carrinho azul); cancelado e finalizado deixam de contar.
- **Lista do mínimo:** conferido, ativo, SIMPLES (kit fora) e com mínimo; `estoque + a caminho < mínimo`. "Adicionar ao pedido" põe o item
  no rascunho aberto do fornecedor (um por fornecedor, sob `pg_advisory_xact_lock`; o número `PC-0001` sai de outra trava). A
  quantidade sugerida é o **máximo cheio** (decisão do dono).
- **Preço do item:** o `precoFornecedor` do vínculo já vem COM impostos da varredura; quando a coleta traz IPI, o item parte do preço SEM
  imposto da coleta e guarda o IPI % (senão o IPI seria cobrado duas vezes). Lançar não mexe no custo de nada.
- **Situação:** pela tela só RASCUNHO→ENVIADO/CANCELADO, ENVIADO→FINALIZADO/CANCELADO e PARCIAL→FINALIZADO; ENVIADO↔PARCIAL só pelo
  lançamento. Enviado trava quantidade, preço, IPI, totais e pagamento (o PDF já foi); continuam prazo, frete, rastreio, proposta e
  observações. Enviar recusa item sem preço citando o SKU.
- **Lançar estoque:** item e pedido travados (`FOR UPDATE`) e a quantidade que ainda cabe lida depois da trava (o clique duplo cai na
  recusa); a entrada é um `MovimentoEstoque` pelo `ajustarEstoqueNaTransacao` (extraído de `gravarAjusteDeEstoque`, mesmas mensagens) e o
  lançamento guarda o `movimentoId` único. Um item aceita vários lançamentos (remessas). Depois do commit, `enviarAjustesDeEstoque` de
  sempre (depósito padrão, travas, uma tentativa): Bling que recusa deixa a entrada no Rise como ajuste pendente, aviso âmbar com
  "Reenviar" na linha, e o "!" do Bling na lista de Produtos. Desfazer (só em PARCIAL) é a SAÍDA do último lançamento e recusa se o
  estoque já saiu ("Já saíram unidades...").
- **Proposta:** arquivo conferido pelos BYTES (PDF, JPEG, PNG, 20 MB), num lote temporário até o Salvar (`dados/compras/<pedidoId>/proposta/`).
- **PDF:** só o que interessa ao fornecedor (código e nome DELE, nunca o SKU do Rise), gerado na hora pelo pdfkit; rota exige ver pedidos E custo.
  **Logo inteiro (07/11/2026, pedido do dono):** enviado em Configurações → Dados da empresa (cartão Logo, envia na hora;
  `lib/compras/logoDaEmpresa.js`), gravado em `dados/empresa/logo.png` (PNG, margem branca cortada com `trim`, até 1600 px;
  sem coluna no banco). O PDF usa ele (lido a cada PDF) e, sem ele, a engrenagem do `public/marcas/4hobby.svg`; o logo largo
  cabe em 46 pt de altura e até 170 pt de largura, na proporção.
  **Refeito em 06/11/2026 (pedido do dono, "isso será enviado ao fornecedor"):** cabeçalho só com o **logo** da 4hobby
  (`public/marcas/4hobby.svg` em PNG pelo sharp; os dados da empresa saíram); do fornecedor, só o **nome e o "A/C:" com o
  contato**; tabela com **separador entre todas as colunas** e o mesmo respiro (5 pt) em cada lado; coluna **Foto** à esquerda
  do Código (a miniatura da lista do fornecedor, achada como na aba Fornecedores do produto: link, código ou descrição;
  `dadosDoPdf.js`, JPEG de 96 px, foto que não baixa fica em branco). **Duas observações** (migration
  `20261106_obs_para_fornecedor`, Opção "dois campos" do dono): "Para o fornecedor" (`observacoesFornecedor`, a única que vai
  no PDF) e "Internas" (`observacoes`, nunca mais impressa). **Fornecedor estrangeiro** (`moedaLista` ≠ BRL, NexMind): PDF em
  **inglês**, em **US$ sem o fator** (`dolarSemFator`: o preço em reais do item ÷ cotação × fator da linha da lista; preço
  não mexido devolve o dólar da lista; sem a lista, cotação do dia e o fator do cadastro), **sem IPI nem impostos** (só do
  estrangeiro, escolha do dono); frete, desconto em R$ e entrada voltam pela cotação, sem fator. Testado no `teste:compras`.
- **Observação por item, "+Obs."** (pedido do dono em 07/11/2026): botão ao lado da Descrição fornecedor (só no rascunho)
  abre a janela "Observação do item" (`JanelaObsDoItem` em `BlocoItens.jsx`, moldura `Janela` com "Sair sem salvar?",
  Aplicar/Remover; grava no Salvar do pedido). O texto fica embaixo da descrição em âmbar (clique edita). Coluna
  `ItemDoPedidoDeCompra.observacao` (migration `20261107d_obs_do_item_de_compra`, até 1.000 caracteres; ausente no Salvar
  mantém a gravada). **No PDF** vira uma faixa logo abaixo da linha do item, do Código ao Total, com "Obs.:" ("Note:" no
  estrangeiro); o "#" e a Foto ocupam a linha e a faixa juntas, para ficar claro de que item ela é. O MCP devolve
  `observacao` em `lerPedidoDeCompra`.
- **Link público do pedido** (pedido do dono em 07/11/2026, "o Bling já tem isso"; Opção 1 SEM baixar PDF e SEM trocar
  link): botão **Link público** ao lado do Baixar PDF (`LinkPublico.jsx`, mesma exigência do PDF: ver pedidos e custo) copia
  `<APP_URL_PUBLICA>/p/compra/<chave>`. A chave (`PedidoDeCompra.linkPublico`, migration
  `20261107e_link_publico_do_pedido_de_compra`, 32 bytes base64url = 43 caracteres) nasce no 1º clique e nunca muda
  (`linkPublicoDoPedido`, `src/lib/compras/linkPublico.js`). A rota `src/app/p/compra/[chave]/route.js` lê o pedido do banco a
  cada visita (o Salvar já aparece) e devolve HTML inteiro, **sem script e sem `/_next`** (o `/_next` fica atrás do login):
  CSS em linha, logo e fotos em data URI, CSP fechada, `no-store`, `noindex`, `Referrer-Policy: no-referrer`. O conteúdo é
  o MESMO do PDF: `conteudoDoPedido.js` monta textos, células, totais e condições para os dois (`pdf.js` e
  `paginaPublica.js`), inclusive inglês/US$ no estrangeiro e a faixa da Obs. do item. Cancelado mostra "Pedido cancelado".
  **Caddy:** `@pedidoPublico` (só GET/HEAD e só `^/p/compra/[A-Za-z0-9_-]{43}$`) sem o forward_auth; o guarda do
  `teste:acessos` aceita a rota por `pedidoPelaChavePublica(`. Só funciona na VPS depois do deploy (o Caddy recarrega).
- **Ajustes de tela de 07/11/2026 (pedidos do dono):** rascunho em **laranja** (selo `SeloDoStatus`, que ignora a fase no
  rascunho, e a linha da lista com fundo laranja claro e borda à esquerda: "sei que preciso fechar esse PC"); **filtro de
  coluna** na lista (`CabecalhoOrdenavel` em todas as colunas; `listarPedidos({ ordenar, direcao })` com
  `COLUNAS_DOS_PEDIDOS`: com coluna escolhida lê o filtro inteiro, ordena em memória, vazio no fim, e só então pagina);
  **prazo com dias que faltam** ("10 dias (21/11)", "Hoje", "2 dias atrasado" em vermelho; `diasAte` pelo dia de São Paulo,
  só em Enviado/Parcial); **foto com lupa** (`FotoComLupa`) na janela "Produtos de PC-…"; no editor, a **linha do tempo
  subiu** para a linha do título (`TrilhaDoStatus compacta`) e os botões (Link público, Baixar PDF, Salvar, Cancelar, ⋮ e a
  ação da situação) **desceram** para o cartão; o cartão **Fornecedor saiu** (o nome no título leva ao cadastro; o resumo do
  AliExpress ficou num cartão "AliExpress"). PDF: coluna "#" com 30 pt e texto pela `paraFonteDoPdf` (NFKC; "（）" saía "ÿ").
- **Busca dentro do pedido** (pedido do dono em 07/11/2026, pedido de 141 itens): campo "Buscar no pedido" no título de
  Itens do pedido; todas as palavras, sem acento, no nome, SKU, descrição e código do fornecedor e na observação. Só esconde
  linhas (`hidden`), então os índices do formulário e o "Todos os itens" do prazo continuam valendo para todos.
- **Visto no navegador do PC:** lista do mínimo, popup e carrinho, novo pedido, busca de item, salvar com desconto, recusa de envio sem
  preço, enviar, lançar 4 de 10 (o Bling do PC recusou pela trava: aviso âmbar) e desfazer, proposta (anexada por script: o navegador
  embutido não envia arquivo), Dados da empresa e o PDF renderizado. **Não visto:** o envio real ao Bling (só contra o Bling falso), o
  clique em "Enviar arquivo" da proposta, e a tela com login sem custo.
- **Ajustes do dono no mesmo dia:** Salvar e Cancelar no topo do editor, no padrão do cadastro de Produto (Salvar fica na página e
  mostra "Pedido salvo."; Cancelar volta à lista e pergunta "Sair sem salvar?"), e a ação da situação (Marcar como enviado / Finalizar
  pedido) no outro extremo da linha da trilha; o rodapé saiu. O cartão Fornecedor mostra só o nome. Na busca de item a linha inteira
  adiciona (sem botão "Adicionar"). A coluna "Chegada" só aparece depois de enviado. Totais em uma linha: Impostos (IPI calculado e ICMS ST), Frete, Desconto, Preço dos
  produtos e o Total num verde suave; "Nº de itens" e "Soma das qtdes" saíram (pedido do dono). **Entrada** no Pagamento (coluna
  `PedidoDeCompra.entrada`, migration `20261026b_compras_entrada`): o que já foi pago ao fazer o pedido, muda até o pedido fechar, mostra
  "Falta pagar" (`totaisDoPedido` devolve `entrada` e `faltaPagar`) e vai no PDF como "Entrada paga". **Desde 10/11/2026 a Forma e as
  Parcelas também mudam até o pedido fechar** (pedido do dono: um pedido saiu do rascunho sem a forma marcada e ficou sem como
  preencher; "Sim, liberar"): `salvarPedido` grava as duas fora do `if (rascunho)` e o `BlocoPagamento` recebe `editar={!fechado}`;
  desconto, frete e ICMS ST continuam só do rascunho, e o PDF, montado na hora, passa a trazer a condição nova. O campo **Frete** (transportadora,
  CIF/FOB) saiu do PDF; o valor do frete continua nos totais. **Lixeira** na lista de pedidos (nível excluir da tela): só Rascunho e
  Cancelado (`PODE_EXCLUIR`); enviado pede cancelar antes, parcial e finalizado guardam o histórico do estoque lançado.
- **Pendências menores:** excluir produto ou fornecedor que está num pedido cai no erro de chave estrangeira com mensagem genérica.
- **Compras pelo MCP (26/10/2026, pedido do dono; escolheu "Rascunho + situação"):** `src/lib/mcp/compras.js`. Leitura:
  `produtosAbaixoDoMinimo` (a lista da tela com a quantidade sugerida, os pedidos abertos e os fornecedores vinculados com o
  código no fornecedor; exige `tela.compras.estoqueMinimo` ver e `dado.estoqueExato`), `listarPedidosDeCompra` (filtro de
  situação e fornecedor/número, contagem por situação) e `lerPedidoDeCompra` (por "PC-0012", "12" ou id; sem `dado.custo`
  preços e totais vêm "[restrito]"). Escrita: `montarPedidoDeCompra` cria ou completa o RASCUNHO único do fornecedor
  (`colocarItensNoRascunho` em `banco.js`): fornecedor pelo nome (igual, ou contendo se for um só) ou CNPJ; item pelo SKU do
  Rise ou pelo código no fornecedor (o do vínculo); **um item que não se acha, kit ou repetido recusa o pedido inteiro antes
  de gravar**; sem preço vale o do vínculo (como o popup); item que já estava troca a quantidade e só troca o preço se vier;
  o cabeçalho (frete, ICMS ST, desconto, entrada, pagamento, CIF/FOB, transportadora, proposta, observações) passa pelo
  mesmo `conferirPedido` da tela antes de gravar; preço só com `dado.custo`. `mudarSituacaoDoPedidoDeCompra` usa o
  `mudarStatus` da tela (enviar exige preço em todos os itens). Ambas pedem `tela.compras.pedidos` editar, sem o lembrete
  de `anotarDuvida`. **Lançar estoque NÃO existe no MCP** (escreve no Bling real; só na tela).

### Vincular Fortek e Nightech aos não conferidos (05/11/2026)

Pedido do dono: uma página para marcar, produto a produto, os itens da Fortek e da Nightech, e eu gravar tudo no Rise
depois (spec `docs/superpowers/specs/2026-11-05-vincular-fornecedores-fortek-nightech-design.md`). Dois scripts, que rodam
na VPS pela entrada do `docker compose exec -T app node --input-type=module -` (comandos no cabeçalho de cada um):
- `scripts/vincular-fornecedores-gerar.js` lê os `ativo` e não `conferido` e escreve `dados/vincular-fornecedores/index.html`
  + `fotos/` (sharp, 120 px). Candidatos: vínculo existente (travado), o código do rascunho do Bling quando existe na fonte
  (marcado; "Benser" conta como Fortek; `02-268-A` acha o `02-268`), os parecidos pela regra da lupa (até 4 por fonte) e,
  sem nenhum, até 2 "parecidos fracos" (30% do peso). Só lê o banco. Na VPS, 05/11/2026: 1.251 não conferidos, 858 com
  candidato, 393 sem, em 19 s.
- A página guarda as marcas no `localStorage` e salva `vinculos-fortek-nightech.json`; `scripts/vincular-fornecedores-aplicar.js`
  (sem `--confirmo` só lista) chama `marcarReferencias` por produto: nunca padrão, custo não muda, nada vai ao Bling/LI/ML.
- Teste puro: `node scripts/teste-vincular-fornecedores.js`. **Armadilha vista na tela:** `display:grid` vence o atributo
  `hidden`; a página precisa de `[hidden]{display:none!important}` para o filtro esconder a linha.
- **Aplicado na VPS em 06/11/2026** (o dono: "Salvei, pode gravar"): o arquivo trouxe 375 produtos e 477 vínculos (329 que o
  dono revisou e 148 só do código do Bling pré-marcado, que ele não tocou; a página salva o pré-marcado mesmo sem clique).
  Gravou **476 novos** (Fortek 358, Nightech 118), 1 já existia, 0 recusados, nenhum padrão. 40 entraram sem preço (item sem
  pronta entrega: só a chegar, em montagem ou fora da lista); `atualizarCustosDosVinculos` (`banco.js`) põe o preço na
  varredura que o trouxer. Os ids das linhas novas estão em `/app/dados/vincular-fornecedores/gravados-2026-11-06T11-14-35-000Z.json`
  na VPS: desfazer é apagar esses `ProdutoFornecedor`.

## Análise de lista de fornecedor: roteiro e modelo padrão (07/11/2026)

Pedido do dono, depois da análise da NexMind: "padronizar essas etapas e padronizar o formato do arquivo gerado ... isso deve
ficar descrito no rise pois posso usar outra LLM para fazer essa mesma analise"; **sem tela nova no Rise** (decisão dele) e
para **qualquer fornecedor, com lista em R$ ou US$**. O que existe:

- **Roteiro e formato:** `src/lib/analiseFornecedor/roteiro.js` (`ROTEIRO_ANALISE` com os 7 passos e o NUNCA, `ESQUEMA_ANALISE`
  com o formato dos dados versão 1, `VERSAO_ROTEIRO_ANALISE`). Mudou o roteiro: suba a versão.
- **Ferramenta do MCP `roteiroDaAnaliseDeFornecedor`** (`src/lib/mcp/analiseFornecedor.js`, só leitura, acesso
  `tela.compras.pedidos` ver, no grupo sem o lembrete de anotar, como o `roteiroDaProposta`): devolve o roteiro e o formato;
  com `parte: "modelo"`, o HTML do modelo. As instruções do servidor mandam chamá-la primeiro. É assim que o ChatGPT (ou outro
  assistente conectado ao Rise) segue o mesmo padrão.
- **Modelo da página:** `src/lib/analiseFornecedor/modelo.html` (nasceu da página "NexMind × concorrentes"): um cartão por item
  (foto com lupa | item da lista | Rise | concorrentes | fornecedores | ganho | compra), faixas pelo MENOR concorrente (ótimo
  ≥100%, bom ≥60%, apertado ≥30%, não compensa <30%, sem concorrente), filtros (busca, Rise, fornecedor, ordem). Custo em R$ =
  preço da lista × câmbio (só US$) × fator; preço no pedido com 4 casas. Nome, apelido, moeda, câmbio, fator e pedido vêm dos
  dados; o rascunho do navegador é por fornecedor (`analise-fornecedor:<slug>:escolhas`).
  - **No claude.ai** (artefato com as capacidades `mcp` — Rise: lerPedidoDeCompra, consultarProduto, montarPedidoDeCompra — e
    `db`): os botões gravam no rascunho do fornecedor e nas listas "criar" (`criar/n<item>`) e "vincular" (`vincular/n<item>`,
    desde o roteiro v2), como na página da NexMind.
  - **Fora dele** (HTML no chat de outra LLM): a página só mostra; os botões ficam desligados com o motivo, e **"Copiar
    escolhas"** gera o texto (PEDIDO DE COMPRA: código; quantidade; preço / CRIAR NO RISE: item; nome; quantidade; preço) para
    colar na conversa. Sem área de transferência, o texto abre numa janela para copiar à mão.
- **Montagem:** `src/lib/analiseFornecedor/montar.js` (`problemasDosDados`, `montarPagina`, `lerModeloDaAnalise`) e
  `scripts/analise-fornecedor-montar.js --dados= --fotos= --saida=` (fotos a 300 px pelo sharp). Conferido com os 528 itens
  reais da NexMind (5,9 MB, 521 fotos).
- **Criar produtos e Bling (só com a permissão do dono; o MCP não cria produto):** `scripts/analise-fornecedor-criar-produtos.mjs`
  (código 25xxxx, nome em português, SIMPLES/UN, foto da lista pelo `anexarImagens`, fornecedor padrão com o custo da lista;
  item achado na lista gravada pelo código do fornecedor ou, sem código, pelo nome) e `scripts/analise-fornecedor-cadastrar-bling.mjs`
  (preço de venda aprovado + `cadastrarNoBling`; `--somente=` para fazer um primeiro), os dois NA VPS pela entrada padrão, com o
  plano embutido por `scripts/analise-fornecedor-embutir.js`. Sem `--confirmo` só conferem. Primeiro uso: os 38 da NexMind
  (258207 a 258244, criados e cadastrados no Bling em 07/11/2026, venda = custo × 2).
- **Item que entra no pedido SEM vínculo com o fornecedor (roteiro v2, 07/11/2026, pedido do dono: "Sim, acertar o modelo"):**
  o Adicionar da página só põe o produto no pedido (`montarPedidoDeCompra`), que NÃO cria vínculo; a linha saía sem o nome do
  fornecedor no PDF (aconteceu com 941108, 239905 e 990203 da NexMind, acertados à mão). Agora a página lê o
  `semVinculoComOFornecedor` que o Rise devolve em `itensDestaVez`: mensagem âmbar, o item vai para a lista **"vincular"** do
  banco da página (`vincular/n<item>` = { n, nome, codigo, sku, fornecedor, preco, moeda, precoUnitario, em }), o cartão avisa
  "Sem vínculo com <fornecedor> no Rise" e o cabeçalho conta "Para vincular: N". Sem o banco, a mensagem manda pedir na
  conversa. O passo 7 do roteiro manda ler a lista e, com a permissão do dono, criar o vínculo (código do fornecedor ou, sem
  código, descrição = nome na lista; NÃO padrão) e pôr o nome na linha do pedido: `scripts/analise-fornecedor-vincular.mjs`
  (NA VPS, plano `{ fornecedor, itens: [{ n, nome, codigo, sku }] }` pelo `analise-fornecedor-embutir.js`; sem `--confirmo`
  só confere, e para em produto inexistente, item fora da lista gravada ou vínculo que já existe). Conferido na VPS só sem
  gravar (os 3 já acertados param em "já está vinculado"). O `Copiar escolhas` não mudou: a LLM que grava vê o aviso na
  resposta do `montarPedidoDeCompra`.
- **Testes:** `npm run teste:analise-fornecedor` (73, com `scripts/fixtures/analise-fornecedor/`) e o `teste:mcp`.
- **NO AR na VPS desde 07.11.2026.76** (commit `588682c`, 07/11/2026): a ferramenta foi conferida dentro do contêiner do app
  (roteiro v1 com os 7 passos, modelo de 53 KB com os 3 marcadores, recusa sem `tela.compras.pedidos`). **Não verificado:** a
  página aberta num navegador de verdade fora do claude.ai (só o DOM falso) e a ferramenta chamada pelo ChatGPT (a lista de
  ferramentas do conector é lida ao conectar: uma conversa já aberta não vê a nova).

## Compras do Mercado Livre, busca pelo rastreio e nota fiscal (11/11/2026)

Pedido do dono: "criar uma extensão igual foi feita para o AliExpress mas agora para puxar minhas compras feitas no Mercado
Livre", depois "encontrar pelo rastreio" e "upload da nota fiscal". Spec `docs/superpowers/specs/2026-11-11-compras-do-mercado-livre-design.md`.

- **Sem extensão:** as compras são feitas pela conta da loja (4HOBBY_STORE), e a API lista o lado de quem compra
  (`GET /orders/search?buyer=<conta>`, medido em 11/11/2026: 24 compras num ano). `lerComprasDoML`
  (`src/lib/compras/mercadoLivre/compras.js`, regras puras em `regras.js`) roda no worker a cada 30 min (rotina `comprasML`
  na Saúde do Rise) e no botão **"Ler compras do ML"** da lista de Pedidos de compra (`tela.compras.pedidos` editar). Lê as
  compras dos últimos 120 dias e o envio (`/shipments/{id}`) das ainda abertas no Rise; sem cursor.
- **Mesmas tabelas do AliExpress** (`PedidoAliExpress`/`LinhaAliExpress`/`PacoteAliExpress`), com `PedidoDeCompra.origem`
  = `MERCADO_LIVRE` (migration `20261111_compras_ml_e_notas`). Mapa: `externoId` = pack (carrinho do mesmo vendedor = um
  pedido) ou a compra; `loja` = vendedor; `productId` = MLB; `skuId` = variação; um pacote por envio com `codigo` = rastreio
  (ou "envio <id>" até ele aparecer, renomeado depois) e `ultimoCodigo` = `ML_<status>[_<substatus>]`. O casamento
  (`candidatosDaLinha` ganhou `fornecedorId`/`origem`; regra 2 do ML = o MLB, com ou sem hífen, no link/código/descrição de
  um vínculo ou no rascunho do Bling), o Virtual, a chegada, o custo do vínculo, as fases (`FASE_POR_CODIGO` com os `ML_*`;
  `ML_not_delivered` não conta como entregue) e a tela são os do AliExpress, com `canal` = "Mercado Livre" nos textos.
- **Decisões do dono:** fornecedor = o "ML" que ele cadastrou (marca `Fornecedor.mercadoLivreCompras`, índice único parcial
  só no SQL da migration; a migration marcou o de nome "ML"); 1ª leitura = em andamento + 30 dias; **aguardando pagamento
  entra como RASCUNHO** (sem Virtual) e vira ENVIADO ao pagar; casamento, Virtual e fases iguais ao AliExpress. O rascunho
  importado fica fora da reposição automática (`rascunhoDoFornecedor` e o "Voltar para rascunho" só olham `origem` RISE).
  Pedido importado não se apaga (servidor e lista). Frete e cupom: do pagamento aprovado, uma vez (`detalheLidoEm`).
- **Compra não vira venda:** `lerPedidoML` devolve null quando o `seller` não é a conta (aviso de webhook de uma compra), e
  a fila, a rotina e as releituras ignoram.
- **Busca da lista de Pedidos de compra** acha também pelo rastreio (o digitado, os pacotes do AliExpress e do ML, parte do
  código) e pelo número ou chave da nota fiscal.
- **Nota fiscal** (bloco próprio ao lado de Pagamento, Opção 1 do dono; `NotasFiscais.jsx`, tabela `NotaFiscalCompra`):
  várias por pedido, em qualquer situação, PDF/XML/JPG/PNG conferidos pelos bytes, em `dados/compras/<pedidoId>/notas/`. O
  XML da NF-e é lido na hora (`notaFiscalXml.js`: número, série, chave, emissão, valor, emitente); XML que não é NF-e e a
  mesma chave duas vezes no pedido são recusados. O XML baixa como anexo em texto puro (aberto no domínio do Rise, um XML de
  fora poderia rodar script). Sem `dado.custo`, o valor da nota não chega à tela. **A API do ML não entrega a nota da compra**
  (medido em 3 compras: `/packs/{pack}/fiscal_documents` 404, `/users/{id}/invoices/orders/{id}` "Invoice not found"): a do ML
  entra por upload. Ideia não pedida: baixar da SEFAZ (Distribuição DF-e com o A1) toda nota contra o CNPJ.
- **Não visto ainda:** a 1ª leitura real na VPS e os substatus do envio além de `delivered` e `pending/waiting_for_payment`.

## Rastreio da J&T nos pedidos de compra (23/11/2026, NO AR em 23.11.2026.145)

Pedido do dono: "Faço algumas compras pela JT Express. É possível fazer o rastreio pela API da JT Express ou criar uma extensão
no Chrome...?". Escolheu a **Opção 1** (API do **PacoteVício**) e aprovou o desenho; spec
`docs/superpowers/specs/2026-11-23-rastreio-jt-nas-compras-design.md`.

- **Por que o PacoteVício:** a OpenAPI da J&T é só para remetente com contrato; o site público pede o CPF/CNPJ de quem recebe e
  tem captcha de arrastar (o Rise não passa por captcha). `GET api.pacotevicio.dev/v1/track/jtexpress/{codigo}` com
  `X-API-Key` e `X-Tracking-Document` (só dígitos). Plano Básico: 1.000 consultas/mês grátis, **o evento de atribuição
  "Rastreio fornecido por PacoteVicio.dev" não pode ser escondido** e o link do PacoteVício fica embaixo do rastreio.
  Cobradas: a resposta 200, o `tracking_not_found` e o `invalid_document`; chave errada, 5xx e limite por minuto não.
- **Quem é da J&T** (`ehDaJT` em `lib/compras/rastreioJT/regras.js`): pedido de compra **origem RISE**, ENVIADO ou PARCIAL, com
  código de 15 dígitos começando com 888 ou transportadora (cadastro ou digitada) com "J&T"/"JT". O do AliExpress e o do ML
  têm rastreio pela origem e não passam por aqui.
- **Documento:** o CNPJ de Dados da empresa e, se a J&T não achar, o **CPF alternativo** de Configurações › Envios
  (`ConfigDeFrete.documentoRastreioJT`, gravado formatado; salvar sem o campo não apaga). O que achou fica em
  `RastreioDaCompra.documento` ("CNPJ"/"CPF") e é o primeiro da próxima vez; **o número nunca vai ao banco do rastreio, à
  tela, ao MCP nem ao log**.
- **Gravação** (`lib/compras/rastreioJT/banco.js`, tabela `RastreioDaCompra`, migration `20261123d_rastreio_jt`): um por
  pedido, eventos do mais recente (até 50, "Cidade (UF)"), `proximaLeituraEm` 6 h depois (não achado: 24 h; fora do ar: 1 h;
  entregue ou devolvido: para). Código trocado no pedido recomeça a linha. Leitura que falha não apaga o que se sabia.
- **Rotina `rastreioCompras`** no worker (confere a cada 30 min quem venceu), linha na Saúde do Rise. **Teto automático de 900
  consultas no mês** (`PACOTEVICIO_LIMITE_MES`), contado em `ConfigDeFrete.rastreioMes/rastreioConsultasNoMes` (mês de São
  Paulo); o botão continua consultando. **Sem `PACOTEVICIO_API_KEY` no `.env` nada é consultado.**
- **Tela:** no bloco Frete do pedido, abaixo do código (`RastreioDaJT.jsx`, só com o código SALVO): situação com a data,
  "lido em", **"Atualizar rastreio"** (gasta 1 consulta; editar pedidos de compra; com o código mudado e não salvo fica
  desabilitado), a linha do tempo inteira e "Rastreio por PacoteVício". O botão tem estado próprio e não reaplica o pedido (não
  apaga o digitado). **Lista:** a Situação segue o rastreio (Postado, Em trânsito, Saiu para entrega; entregue com itens a lançar
  = "Aguardando conferência"); **o "!" só em problema** (falha na entrega, devolução), não no entregue (regra do dono de
  04/11/2026; o desenho aprovado dizia "! quando entregue" e foi ajustado a ela). `aliexpress/regras.js` continua sem imports
  (a extensão lê o arquivo): `faseDoPedido` recebe `faseJT` e `alertasDoPedido` recebe `alertaJT` prontos de `compras/banco.js`.
- **MCP:** o `lerPedidoDeCompra` traz `frete.rastreioJT` (situação, entregue, eventos, a fonte), sem documento.
- **Chave na VPS desde 23/11/2026** (conta do dono no plano Básico). **1º teste real, 23/11/2026, com o 888031051753987:** o
  CNPJ da empresa deu `tracking_not_found` (cobrado) e o **CPF alternativo achou** (entregue em 18/11/2026 em Caxias do Sul,
  10 eventos com a atribuição, cidade e UF): as compras da J&T vêm no nome do dono, e o `documento` "CPF" guardado faz a
  próxima consulta ir direto nele. Esse código não está em nenhum pedido de compra; 2 consultas gastas no mês.

## AliExpress no Compras (28/10/2026)

Pedido do dono: "vincular o AliExpress via API para pegar minhas compras". A API oficial não lista os pedidos do comprador
(é de dropshipping/vendedor) e os e-mails não trazem rastreio nem id do produto, então o caminho escolhido (Opção 1) é uma
**extensão própria do Chrome** que lê a página "Meus pedidos" com o login do dono. Spec
`docs/superpowers/specs/2026-10-28-aliexpress-em-compras-design.md`, plano `docs/superpowers/plans/2026-10-28-aliexpress-em-compras.md`.

- **Decisões do dono:** um clique por semana; a conta é só da loja (sem triagem); casamento por **anúncio + opção** (o mesmo link
  com opções para produtos diferentes); **fator** de embalagem ("kit de 100 pçs" = 100 no Rise: quantidade × fator, preço ÷ fator);
  entregue no AliExpress **só avisa** (lançar continua no clique); 1ª importação = em andamento + 30 dias; o fornecedor é o **"Ali"**
  já cadastrado; a compra entra no **depósito Virtual do Bling** na importação e sai dele na chegada (Opção 1), e o comprado conta
  como a caminho na lista do mínimo (já conta: pedido ENVIADO).
- **Extensão** (`extensao-aliexpress/`, MV3 sem build, instala por "Carregar sem compactação"; `LEIAME.md`): `pagina.js` roda na
  página (world MAIN), usa a `lib.mtop` do próprio site e **dirige a página** (aba Processando, Processado e Ver tudo, "Ver mais
  pedidos"): a lista só responde quando é a página que pede (chamada montada por fora volta vazia, medido). Detalhe
  (`mtop.aliexpress.trade.buyer.order.detail`) e rastreio (`mtop.ae.ld.querydetail`) por chamada direta, até 80 por clique. Só o
  `fundo.js` (service worker) fala com o Rise, só nos dois caminhos, com a chave do `chrome.storage.local`. Nunca manda endereço,
  telefone, destinatário ou pagamento. Ensaio no Chrome do dono em 28/10: 40 pedidos, 2 detalhes e 2 rastreios lidos.
- **Rise:** `src/lib/compras/aliexpress/` (`regras.js` puro, `esquema.js` zod, `chave.js` hash sha256 na Conexao ALIEXPRESS,
  `fornecedor.js`, `virtual.js`, `casamento.js`, `importacao.js`); rotas `/api/compras/aliexpress/estado` e `/importar` pela chave
  (sem sessão; o guarda do `teste:acessos` aceita `conferirChaveDaExtensao(`). Banco (migration `20261028_compras_aliexpress`):
  `PedidoAliExpress`, `LinhaAliExpress` (`itemId` nulo = sem produto, `virtualQuantidade`/`virtualErro`), `PacoteAliExpress`;
  `PedidoDeCompra.origem`/`imposto`, `ProdutoFornecedor.fator`, `Fornecedor.aliexpress` (índice único PARCIAL só no SQL: o
  `migrate diff` vai propor apagá-lo). A migration marca o "Ali" ou cria um.
- **Casamento:** (1) vínculo do fornecedor marcado com `codigo` "anúncio:opção"; (2) link `/item/<id>` num vínculo ou no
  `fornecedorRascunho` do Bling, se der UM produto; (3) "!" e o dono escolhe produto e fator ("Casar"), e o Rise lembra. Kit não
  casa. Duas linhas no mesmo produto somam (preço médio). Custo só vai ao vínculo novo quando o produto não tinha custo.
- **Situação:** pedido novo nasce ENVIADO (visto já **entregue** na 1ª vez nasce FINALIZADO, sem Virtual: o dono já lançou à mão);
  cancelado/reembolsado vira CANCELADO se nada foi lançado (e sai do Virtual), senão só avisa; entregue grava `entregueEm` e avisa.
  Pedido do AliExpress não vai para a lixeira. A busca da lista aceita o número do AliExpress (e não estoura mais o Int com número
  longo).
- **Chegada:** o "Lançar estoque" de item do AliExpress faz o de sempre no Físico e tira a mesma quantidade do Virtual (Desfazer
  devolve), limitado ao que as linhas puseram lá.
- **Telas:** cartão AliExpress em Integrações (gerar chave, mostrada uma vez; fornecedor marcado; última importação), selo laranja
  e "!" na lista, resumo do AliExpress no cartão Fornecedor, avisos âmbar com "Reenviar ao Virtual", linhas sem produto no topo dos
  itens, colunas Opção e Rastreio (só quando há dado), imposto do AliExpress nos totais.
- **Ajustes do dono em 29/10/2026:**
  - Colunas "Descrição Rise" e "Descrição fornecedor" nos itens (eram Produto e Nome no fornecedor), em todo pedido de compra.
  - Bloco **Frete** do pedido do AliExpress só leitura: transportadora (só o nome, sem cadastro), código de rastreio clicável
    (abre o rastreio no site), status do frete (último evento com a data) e previsão de entrega em datas, pelos horários do
    AliExpress (`previsaoEmDatas`; o texto "Nov 09 - 18" era de outro fuso). Um grupo por pacote; a coluna Rastreio dos itens
    só aparece com mais de um pacote.
  - **Fator editável** no item já casado (coluna Fator, "× N"): refaz quantidade e preço pelo mesmo Casar e acerta o Virtual.
    Só no item que veio de uma linha e sem estoque lançado.
  - Botões **Detalhes do pedido** e **Site do produto** (com vários produtos, uma lista) no cartão Fornecedor.
  - **Custo do vínculo do Ali** = total pago (produtos + frete + imposto − desconto) ÷ peças, rateado pelo valor de cada item
    (`custoPorPeca`, `atualizarCustoDosVinculos`): acompanha o pedido mais recente; vínculo de outro fornecedor não muda. A
    **Obs** do vínculo recebe a opção comprada (sem apagar Obs já escrita).
  - Lista de pedidos: coluna **Produtos** (nome e código; com vários, "N produtos" abre a janela) e a **busca** acha pelo código
    ou nome do produto nos itens, pelo nome/código no fornecedor e pelo título do item do AliExpress sem produto.
  - Lista de pedidos sem "Enviado em" e "Atualizado"; coluna **Prazo de entrega** (`prazoDoPedido`: previsão dos pacotes do
    AliExpress; no do Rise, envio + maior prazo dos itens) e **Situação** à direita com o **"!"** (`alertasDoPedido`, um motivo
    por linha no `title`): passou da previsão sem entregar (conta pela data, sem reenviar), problema no último evento do
    rastreio (`problemaNoRastreio`: palavras e pedaços de código, nenhuma falha real vista ainda, afinar com casos reais;
    "fiscalização aduaneira" é passo normal), situação no AliExpress (disputa, reembolso), sem produto e entregue sem lançar.
    Os mesmos motivos viram os avisos âmbar da tela do pedido. Problema no rastreio só aparece depois de um "Enviar ao Rise".
  - MCP: `comprasACaminhoDoProduto` (o que está a caminho de um produto, com status e previsão do pacote) e o
    `lerPedidoDeCompra` traz o bloco do AliExpress.
  - **Saída do Virtual vai como BALANÇO, nunca "S"** (29/10/2026, erro real no PC-0015 ao trocar o fator: HTTP 400 "Alguns dados
    informados não são válidos"): o Bling barra saída maior que o saldo DISPONÍVEL do depósito, e no Virtual o disponível fica
    negativo com as reservas de venda (medido no 120740: físico 4, disponível −135). `saidaDoVirtual` lê o físico do Virtual em
    `GET /estoques/saldos?codigos[]=` e grava `operacao: "B"` com o novo físico (`virtual.js`); o `motivo()` do erro traz o
    detalhe por campo (`error.fields`). "Reenviar ao Virtual" acerta uma entrada antiga (tira a velha, põe a esperada).
  - Lista de pedidos com as colunas **Código, Produto e Quantidade** (um produto: os três; vários: "Diversos" no código e na
    quantidade e "N produtos" no nome), e clicar em qualquer uma abre a janela com os três em colunas (`CelulaDoProduto` e
    `JanelaProdutosDoPedido` em `ProdutosDoPedido.jsx`). A coluna Itens e a etiqueta AliExpress saíram: só o nome "Ali" (a loja
    fica no `title`).
  - **O Virtual do Bling das compras antigas NÃO se mexe (decisão do dono em 30/10/2026):** ele não entra no estoque de venda
    (`desconsiderarSaldo`) nem na lista do mínimo, que soma `Produto.estoque` (o disponível do Bling) + o "a caminho" dos pedidos
    ENVIADO/PARCIAL (`aCaminho` em `lib/compras/regras.js`); o Rise guarda por linha o que pôs lá (`virtualQuantidade`,
    `virtualLancadoEm`, `virtualErro`). O dono planeja sair do Bling e controlar o estoque só pelo Rise; quando isso vier, a
    única peça que lê o Bling é o `Produto.estoque`. Reservas do Bling ficam intactas.
- **04/11/2026, extensão 1.0.2 ("A lista de pedidos não respondeu"):** a página ganhou o título "Encomendas", mas a API
  continua `mtop.aliexpress.trade.buyer.order.list` pelo `lib.mtop.request` (medido). A causa era a busca da aba: um pedido com
  a situação "Processando" põe o mesmo texto no cartão, e `acharPorTexto` (que fica com o último) clicava no rótulo do pedido.
  `acharAba` procura primeiro na barra (`[role=tab]`, `[class*=tabs-nav-item]`) e, sem ela, fica com o PRIMEIRO na ordem da
  página. O erro agora diz a aba clicada e as APIs que a página chamou (`apisChamadasDesde`, pela lista de recursos do
  navegador). Ensaio na conta real: Processando 1 pedido, Processado e Ver tudo 10 por página com mais páginas.
- **04/11/2026, entregue pelo rastreio e a fase na Situação (bf5ae23, SEM deploy):** o PC-0015 tinha "Pacote entregue."
  em 26/10 e a lista acusava atraso, porque a entrega só valia quando o PEDIDO no AliExpress virava "Concluído" (só muda
  quando o comprador confirma ou o prazo vence; até lá fica "Aguardando a entrega"). `entregueNoRastreio` (texto "entregue",
  sem "não", "tentativa", "transportadora", "centro"...; código DELIVERED) e `entregaPeloRastreio` (todos os pacotes) contam
  como entregue no atraso e no aviso âmbar da tela do pedido ("Entregue em 26/10, aguardando conferência para lançar o
  estoque."). O "entregue, falta lançar" saiu do "!" da lista: a coluna Situação mostra a fase (`faseDoPedido`, só pedido do
  AliExpress em Enviado/Entrega parcial): **Aguardando envio** (sem pacote: o vendedor não despachou) e **Aguardando
  conferência** (chegou e falta lançar), com o status do Rise no `title`; o filtro do topo continua pelo status do Rise.
  As outras fases propostas ao dono (Postado, Em trânsito, Na alfândega, No Brasil, Saiu para entrega e os problemas)
  esperam a aprovação da lista. Eventos reais vistos: "Pacote saiu das instalações da transportadora", "Desembaraço
  aduaneiro iniciado", "Pacote saiu para entrega", "Pacote entregue." (fase "Entregue" na página de rastreio).
- **04/11/2026, a lista inteira de fases (Opção 1 do dono, 93f8e96, SEM deploy):** `faseDoEvento` lê o CÓDIGO do evento
  (medido na conta do dono no mesmo dia, 16 pedidos abertos e 3 entregues; o texto só na falta do código): `AE_GWMS_ACCEPT/
  PACKAGE` = Aguardando envio; `AE_GWMS_OUTBOUND/JIT`, `AE_PICK_UP`, `AE_CW_`, `AE_SC_`, `AE_CC_EX_`, `AE_LH_HO_` = Postado
  (ainda na China); `AE_LH_DEPART/ARRIVE` = Em trânsito; `AE_CC_IM_START` = Na alfândega; `AE_CC_IM_SUCCESS`, `AE_GTMS_*`,
  `AE_TD_*` = No Brasil (o `AE_TD_TRANS_ARRIVE` e o `AE_GTMS_ACCEPT` vêm ANTES da alfândega); `AE_GTMS_DELIVERING` = Saiu
  para entrega; `AE_GTMS_SIGNED` = Entregue. Falha real vista: `AE_GTMS_DEL_FAILURE` ("A entrega não foi possível").
  `faseDoPedido` decide nesta ordem: chegou (Aguardando conferência), problema no último evento de algum pacote (Falha na
  entrega, Retido ou taxa a pagar, Devolvido), Em disputa, Atrasado, Sem atualização (o último evento tinha mais de 10 dias
  NA LEITURA do rastreio, `rastreioLidoEm`; não conta por hoje), Recebido em parte, Aguardando envio (sem pacote) e a fase
  do pacote menos adiantado. Fornecedor sem rastreio: Aguardando entrega, Recebido em parte ou Atrasado. A cor vem do `tom`
  e o `title` do selo lista cada pacote e o status do Rise. O "!" ganhou "Rastreio sem atualização desde dd/mm".
- **Não visto:** a extensão instalada de verdade (o ensaio injetou os scripts na página), uma importação contra o Rise real, o
  Gerar chave por clique. A escrita real no Virtual já aconteceu na VPS (entradas das importações de 28 e 29/10 e o 400 do PC-0015); a saída por balanço ainda não foi vista contra o Bling real.

## Pedidos de venda (04/11/2026, fase 1, NO AR na VPS desde 04.11.2026.60)

**Envio do ML entregue na agência (11/11/2026, o dono: "mostrando atrasado no Rise ... no Mercado Livre mostra a caminho"):** no
envio por agência (`xd_drop_off`) o ML mantém `status: ready_to_ship` depois de o pacote ser entregue; só o `substatus` muda.
Medido na VPS: 18195, 18196 e 18201 em `in_packing_list` (o ML diz "a caminho"), o 18223 em `printed`. `SUBSTATUS_ML_JA_SAIU`
(`dropped_off`, `picked_up`, `in_hub`, `in_packing_list`, em `lib/pedidos/status.js`) faz o envio virar POSTADO e o pedido pago
ENVIADO, e o "Atrasado"/"Enviar hoje" some. `ready_to_print` e `printed` continuam a postar. Teste no `teste:pedidos`.

Spec `docs/superpowers/specs/2026-11-04-modulo-pedidos-de-venda-design.md`, plano `docs/superpowers/plans/2026-11-04-modulo-pedidos-de-venda.md`.

**Pedido antigo sai do aviso quando o produto muda (09/11/2026, o dono: o 910207 ficou conferido e o pedido seguiu "produto não
  conferido" e sem lucro).** A rotina só lê o que mudou na origem; `pedidosParaReconferir` (`lib/pedidos/banco.js`) refaz o casamento só no
  banco e acha o pedido com `semCusto`, `produtoNaoConferido`, `produtoForaDoRise` ou `semEstimativa` (esta só nos 30 dias) que já melhorou, e
  `reconferirPedidosPendentes` (`leitura.js`, no fim de cada volta, até 40) relê da origem e refaz custo, aviso e lucro (o lucro fechado sem custo
  é reaberto). O custo congelado só é preenchido onde era vazio. O aviso "Sem estimativa" virou "Lucro estimado indisponível: o Rise não conseguiu
  ler as taxas do anúncio no Mercado Livre". Coluna Pedido de Vendas: "ML" antes do número; Total e Lucro alinhados à esquerda; **só o nome abre o pedido (a linha e o código não navegam) e o código tem o botão Copiar** (`CopiarCodigo`, também na aba Itens do pedido, onde o código deixou de abrir o produto). Teste em `teste:pedidos`.
  **Item sem anúncio nem produto com o código casa pelo "BASE_N"** (09/11/2026, o dono: o 910207_20 vendido no ML seguia sem produto e sem lucro
  com o 910207 conferido e com custo): `casarItens` (`lib/pedidos/itens.js`) lê `910207_20` como 20 unidades do produto `910207` (N de 2 a 9999,
  só depois do anúncio, do blingId e do SKU exato), e o custo congelado é o da unidade. Código `_1` ou com sufixo de letra não vira kit.
  **A 1ª versão da releitura (deploys .88 e .89) chamava `lerPedidoDaOrigem` sem o número do pedido** e o erro sumia no `catch`: nenhum pedido
  foi relido (o dono viu o 120920 conferido e o pedido ainda "não conferido"). Corrigido; os erros da releitura vão para o log do worker
  ("reconferir falhou") e o `teste:pedidos` passa pela releitura inteira contra o ML falso (`idsExternos` restringe a lista no teste).
  **Lucro conferido no Mercado Pago (09/11/2026, pedido do dono: "pegar de forma concreta o que sobrou da venda"; "se os valores
  batem mostrar apenas o lucro sem o ~, se há divergência mostra com ~ e liga o !"; mensagem só ao passar o mouse ou clicar no
  lucro).** A leitura do pedido do ML (`lerMercadoPago` em `leitura.js`) lê com o MESMO token do ML (`mpGet` em
  `integracoes/mercadolivre.js`, `clienteML().mp`) o `GET api.mercadopago.com/v1/payments/{id}` de cada pagamento e o pagamento do
  frete do comprador (`/v1/payments/search?external_reference=<id do envio>`, `description: "marketplace_shipment"`: o
  `shp_cross_docking` da venda cobra o frete inteiro e o do comprador volta nesse 2º pagamento). `resumoDoMercadoPago` e
  `conferirComMercadoPago` (`lib/pedidos/mercadoPago.js`, puras) guardam na coluna nova `PedidoDeVenda.mercadoPago` (migration
  `20261109_mercado_pago_do_pedido`) o líquido, as cobranças da loja, a liberação e a conferência: líquido do Mercado Pago contra
  receita − comissão − tarifa fixa − frete do Real, tolerância de 1 centavo. **Bate:** o lucro real aparece sem "~" na lista e a aba diz
  "Real (conferido)". **Diverge:** "~", aviso `lucroDiferenteDoMercadoPago` (o "!") e o real em âmbar. **Não compara** (`estado:
  "sem"`): estorno, cancelado, devolvido, frete ou comissão ainda estimados e carrinho com MAIS de um pedido (o ML põe `pack_id` até
  na venda de um pedido só; conta-se `packId` no banco). O detalhe (creditado, a conta do Rise, a diferença, a liberação) é a
  `BolhaDeAjuda` com o próprio valor como gatilho (prop `children` nova). Falha na leitura do Mercado Pago mantém o guardado.
  **A releitura** (`conferirMercadoPagoPendentes`, no fim de cada volta, 10 por volta) pega os pedidos do ML sem o Mercado Pago ou de
  dinheiro não liberado, pela data da ÚLTIMA LEITURA do Mercado Pago (`mercadoPago.lidoEm`, SQL cru). O `atualizadoEm` não serve: na VPS o recálculo das peças regravava os 19 pedidos pagos a cada leitura de estoque ("19 de 19 mudaram": o JSONB reordena as chaves e o `JSON.stringify` dizia que mudou), e os pedidos sem o Mercado Pago nunca entravam na fila; o recálculo agora compara com `jsonEstavel`. A venda sem o Mercado Pago entra na próxima volta e a lida com o dinheiro não liberado a cada 6 h, até 60 dias. A falha (o pedido no ML, erro ou 404 em todos os pagamentos) vai ao log do worker e grava a tentativa (`marcarFalhaDoMercadoPago`), que volta em 6 h. `npm run pedidos:conferir-mp` relê tudo agora, em lotes de 20 (na VPS: `docker compose exec -T worker npm run pedidos:conferir-mp`). Medido em 3 pedidos
  reais (2000019290718804, 2000019325604738, 2000019330097440): bate ao centavo. Sem `dado.custo`, o Mercado Pago sai da projeção.
  **Kit (mesmo dia, o dono: o 910207_20 com R$ 243,60 de lucro numa venda de R$ 23,90):** a estimativa multiplicava o preço do kit
  pelas 20 unidades. O item guarda `quantidadeDoKit` (migration `20261109b_kit_no_item_do_pedido`), a estimativa é por kit vendido
  (`porKit` em `lucro.js`, marca `porKit: true`) e a estimativa de kit sem a marca é refeita na próxima leitura (`estimativaValida`).
  A coluna Qtd. de Vendas e a aba Itens mostram kits (as unidades na dica e embaixo), e o **código mostrado é o vendido** (`codigoVendido`, `lib/pedidos/codigo.js`: no kit, o do anúncio, 910207_20, com o produto base na dica da aba Itens; o filtro da coluna Código segue a mesma regra; o dono viu o 2000019308589680 com 910207). Testes no `teste:pedidos`.

**Lista de Vendas e pedido, 8 tarefas do dono (09/11/2026, todas com a escolha dele):** (1) o kit mostra só "1x", sem o "N un."
embaixo, na lista e na aba Itens ("Kit de N unidades" no `title`); (2) código e localização viraram uma linha embaixo do nome do
produto, e as colunas Código e Local saíram COM os filtros delas (a busca do topo acha por código; o servidor ainda aceita
`?codigo=`/`?local=` de link antigo); (3) coluna Cliente logo depois da foto (o cadastrado, senão o comprador; fora da aba Pedidos
do cadastro do cliente, `ordenavel={false}`); (4) Data com a data em cima e a hora embaixo (`hora` em `formato.js`); (5) o lucro sem
"~" e sempre o REAL (o estimado só sem real), com o "!" ao lado na divergência; (6) o nome do cliente abre o pedido em
`?aba=geral` e o do produto em `?aba=itens` (a página passa `abaInicial` ao `PedidoDeVenda`); (7) o "!" ao lado do nome da aba
de cada aviso (`ABA_DO_AVISO` em `textos.js`: Dados do cliente, Itens, Lucro, Nota fiscal) e, na aba Lucro, o botão "Aceitar
divergência" (`AceitarDivergencia.jsx`, o mesmo código do Conferido, agora em `lib/codigoDeConferencia.js`; acesso novo
`acao.pedidos.aceitarDivergencia`): `aceitarDivergenciaDoLucro` grava `PedidoDeVenda.divergenciaAceita` (quem, quando, lucro
estimado, real e líquido do Mercado Pago) e apaga `lucroDivergente`/`lucroDiferenteDoMercadoPago`; o recálculo só os acende de novo
se um dos três valores mudar (`divergenciaAceitaVale`); (8) **a estimativa do ML é a CONTA DO EDITOR guardada**
(`ContaDoEditorML`, migration `20261109c_conta_do_editor_ml`; `guardarContaDoEditor` em `canaisDeVenda/ml/contaDoEditor.js`, no fim
do Publicar, no Reaproveitar e no "Enviar mudanças" que mandou o preço): preço, comissão, tarifa fixa e frete lidos como o editor lê
e o custo de um kit. O pedido usa a última conta antes da venda, ligada pelo PRODUTO e pelo TAMANHO DO KIT (Opção 1 do dono); sem
nenhuma antes, a primeira depois. Achada, congela. Venda sem conta fica com "—" e SEM aviso (o `semEstimativa` não é mais gerado),
e ganha a estimativa quando o produto é publicado (`preencherEstimativasDoProduto`, chamada depois de guardar a conta). A taxa do
anúncio relida no dia da venda (`custosMLDaEstimativa`) saiu. LI e Bling seguem com o "Lucro na loja". Testes no `teste:pedidos`;
o `teste:anuncios-ml` grava contas pelos três caminhos e as apaga no fim.

**Tela "Vendas" (07/11/2026, pedido do dono):** o bloco e a lista se chamam **Vendas** (menu, título, acesso; a rota segue
`/pedidos` e o recurso `tela.pedidos`). Período padrão de **1 mês com as duas pontas preenchidas** (`umMesAntes`; o "até" ficava em
branco) e os atalhos **Hoje** e **7 dias** ao lado do calendário (o ativo marcado; clicar de novo volta ao mês). A coluna
**Status junta o do pedido (em cima) e o do envio** (embaixo, com o serviço; desde 08/11/2026 é um status único, abaixo). **Código, Local e Status filtram por um menu de
marcar** (`FiltroDaColuna`, portal no `<body>`, `?codigo=`/`?local=`/`?status=`/`?envio=` repetidos; valem para QUALQUER item do
pedido; as opções saem dos itens da lista em `opcoesDasColunas`). A busca acha também pelo **nome do produto do Rise** e pelo
**código ou nome das peças** (do kit e as peças próprias, inclusive as digitadas). Tabela com largura mínima de 66rem (a 1366 px
cabe sem rolar; mais estreito rola de lado em vez de sumir com a Descrição). Testes no `teste:pedidos`.

**Status único, prazo de envio e Aguardando peças (08/11/2026, pedido do dono, Opção 1 nos dois):**
- **Status único** ("em vendas o status tem 02 informações. Quero apenas 1"): a coluna mostra UMA situação calculada do `status` e
  do `statusDoEnvio` (`situacaoDoPedido` em `status.js`): Aguardando pagamento, Aguardando peças, **A enviar** (pago + em separação +
  retirada), **Em trânsito** (enviado, postado ou em trânsito), Entregue (+ finalizado), Não entregue, Devolvido, Cancelado. O filtro
  da coluna e os chips usam `?situacao=` com `condicaoDaSituacao` (o `where` do Prisma da mesma regra; o teste confere as 72
  combinações). O status do pedido, o do envio com o serviço, o rastreio, as peças em falta e a situação do canal vão para a dica.
  `?status=`/`?envio=` continuam valendo para link antigo. As colunas gravadas não mudaram.
- **Pedido só de serviço (04/12/2026, pedido do dono: "ou ele está aberto ou ele está fechado", commit `003806fe`):** quando TODOS
  os itens são serviço (`custoOrigem` "servico" ou produto com a chave Serviço; `ONDE_SO_SERVICO` e `ehPedidoSoDeServico` em
  `status.js`), a situação é **Em aberto** (aguardando pagamento) ou **Concluído** (pago em diante); cancelado e devolvido seguem
  iguais. Detectado sozinho pelos itens, sem botão nem coluna (o dono recusou). Sai do "Enviar hoje", não mostra prazo de envio e a
  tela do pedido fica sem a aba Envio. Pedido misto (produto + serviço) segue a regra de envio. O `teste:pedidos` confere as 288
  combinações (com `soServico`).
- **Prazo de envio embaixo do status** ("quero que mostre [na coluna] de status"), só para o pedido pago ainda não enviado
  (`situacaoDoDespacho` com o `status`): ML pelo `sla` (já existia, 56ddd72); **LI = 24 h depois do pagamento** (1ª situação paga do
  histórico; sem histórico, a data da venda, estimado; retirada e a combinar não têm; `prazoDeDespachoLI`); **Bling = a
  `dataPrevista` do pedido de venda** (só o dia, gravado 23:59 e mostrado sem hora; `prazoDeDespachoBling`). "Enviar hoje" conta os
  três (pago/em separação/aguardando peças, a postar ou sem envio). **Pedido já gravado só ganha o prazo quando for relido** (o
  canal mudou algo): logo depois do deploy os abertos da LI e do Bling ficam sem prazo até a próxima mudança.
- **Prazo em dia útil (pedido do dono em 22/11/2026: "não fizemos envio no sábado, domingo e feriados ... deve saber os feriados
  regionais para o endereço da loja, no caso Caxias do Sul"):** `src/lib/diasUteis.js` (puro) conhece os nacionais fixos (o 20/11
  incluso), a Sexta-feira Santa pela Páscoa, o 20/09 do RS, o 01/06 de Caxias do Sul e, como dia sem envio, Carnaval (seg e ter)
  e Corpus Christi (ponto facultativo); feriado de um ano só entra em `FERIADOS_AVULSOS`. **LI:** as 24 h viram "a mesma hora no
  1º dia útil depois do pagamento" (`prazoDeUmDiaUtil`: pago quinta 19/11 22:18, com a sexta feriado, vence segunda 23/11 22:18).
  **Bling:** data prevista em dia sem envio vale até o fim do dia útil seguinte. **ML:** o `sla` do ML fica como vem (é ele que conta
  na reputação); só a estimativa pelo `buffering` vai para o dia útil. Os já gravados: `node scripts/recalcular-prazo-de-despacho.js
  --simular | --confirmo` (relê o histórico da LI; repetir dá o mesmo). Testes no `teste:pedidos`.
- **"Diário" nas caixinhas de Vendas** (pedido do dono em 22/11/2026, Opção 1: dias corridos): na mesma linha, "Vendas
  R$18.195,36 (139 vendas) (Diário=R$568,60/4,3 vendas)" e "Lucro R$5.494,07 (59%) * (Diário=R$171,69)", o total dividido
  pelos dias do filtro de datas com as duas pontas (`diasDoPeriodo` em `app/pedidos/page.jsx`; "até" no futuro conta até hoje;
  some no "Enviar hoje"). Corta em vez de arredondar (centavo e 1 casa das vendas). Para caber numa linha, as caixinhas ficam
  em 2 colunas até 2040 px de tela (4 colunas só acima; medido: a linha de Vendas pede ~420 px).
- **Aguardando peças pela venda da última peça** (pergunta do dono: "a venda pode ter sido justamente da última peça, aí você olha
  que está zerado o estoque, mas é que foi dado baixa da última peça devido à última venda"): o estoque do Rise é o saldo do Bling
  lido de hora em hora, e o Bling baixa na venda; a conta antiga descontava o pedido de novo. `calcularPecas` agora devolve ao saldo o
  que o Bling já tirou pelos pedidos abertos (pedido com cópia no Bling, ou digitado lá, e saldo lido depois da venda, ou do
  `criadoEm` no do Bling; só o produto simples e as peças do kit, a peça própria o Bling não baixa. **Até 22/11/2026 exigia o
  saldo lido 15 min depois da venda**, e a leitura que caía nesse intervalo dava alarme falso: o pedido 2000019705429742, última
  célula de carga vendida às 05:14, teve o saldo lido aos 12 min e avisou "falta 1" no Telegram às 05:26. Agora basta o saldo
  lido depois da venda, e o aviso `aguardandoPecas` do Telegram só sai 15 min depois da venda, tempo de o Rise ver a cópia no
  Bling e refazer a conta; o erro contrário, saldo lido antes de a cópia chegar ao Bling, conta uma unidade a mais por no máximo
  uma leitura do estoque. SEM deploy), usa o saldo
  **negativo** do Bling (`saldoSemCorte`: -2 = duas vendidas sem ter) e reparte do pedido mais antigo ao mais novo (empate pelo id).
  O worker refaz as peças e o status dos abertos depois de cada leitura do estoque (`recalcularPecasDosPedidosAbertos`). **Não
  medido:** se o Bling baixa o saldo virtual de um pedido do ML/LI na entrada ou só no "Atendido" (a regra segue o que o dono
  disse); kit de estoque próprio (o Bling baixa o kit, não as peças) segue a conta pelas peças.

Tabelas `PedidoDeVenda` (único por origem + `idExterno`) e `ItemDoPedidoDeVenda`; `Cliente.nivel`; `ConfigCanal.taxas`. Código em
`src/lib/pedidos/` (um normalizador por origem para o formato comum de `normalizado.js`, depois `banco.js` grava tudo numa
transação Serializable), telas em `src/app/pedidos/` e `src/components/pedidos/`.

- **Corte:** só pedidos vendidos desde `PEDIDOS_DESDE` (padrão `2026-11-01`, 00:00 de São Paulo). Pedido anterior é ignorado,
  inclusive uma alteração dele.
- **Sem duplicar com o Bling:** o Bling copia as vendas do ML (lojas `206326819` Rise_ML e `203593931` ML_4h) e da LI (`203478870`).
  Pedido do Bling dessas lojas NÃO vira pedido: só preenche o espelho (`blingPedidoId`/`blingNumero`) no pedido do ML/LI pelo
  `numeroLoja`; o que chega antes do pedido do canal fica em `espelhosPendentes` e casa na volta seguinte. Loja do Bling sem `loja.id`
  (0) é venda digitada no Bling e vira pedido BLING. Qualquer outra loja (Shopee) é contada em `ignoradosPorLoja` e não entra.
  Pedido do ML/LI sem cópia no Bling depois de 1 h ganha o "!" `espelhoNoBlingAusente` (o estoque não baixou).
- **Rotina `pedidos` do worker (5 min, só o worker normal):** um cursor por origem em `RotinaDoWorker.dados.cursores`; o cursor só
  avança quando a origem inteira foi lida sem falha (o pedido que falhou volta na próxima). Carga inicial por data de criação;
  depois ML `date_last_updated` − 10 min, LI `since_atualizado` − 10 min, Bling `dataAlteracaoInicial` − 1 dia (o filtro é por dia).
  Falha num pedido vira o aviso `leituraFalhou` e "N falha(s)" amarelo na Saúde do Rise.
- **Frete da LI pelo Enviali:** `GET /enviali/v2/postage?search=<numero>` na raiz (fora do `/v1`, header `x-correlation-id`), em
  centavos; vale a etiqueta mais recente não cancelada, `postage.price` depois de postada, `estimate.price` antes.
- **Lucro:** estimativa congelada na 1ª leitura (ML: as taxas do anúncio lidas do ML com o `lerCustosDoAnuncio` do editor, sobre o
  preço vendido; LI/Bling: o "Lucro na loja"); o real é refeito a cada leitura até fechar (ENTREGUE/FINALIZADO sem parcela
  "estimado"). Custo do item congelado no dia (fornecedor padrão > rascunho do Bling > cadastro; kit soma as peças) e nunca
  recongelado. Bling: o frete é digitado na aba Envio. LI: comissão das Taxas de venda (botão no topo da lista da LI).
- **Devolução no ML (regra do dono, 04/11/2026):** a venda sai do balanço (receita, comissão, imposto e custo zerados), o frete de
  retorno pago fica como prejuízo, o lucro reabre, e com NF autorizada o "!" `nfACancelar` pede para cancelar a NF (some quando a
  NF aparece cancelada). Só no ML.
- **Status e peças:** tabelas por origem em `status.js` (código desconhecido mantém o anterior e avisa `statusDesconhecido`);
  AGUARDANDO_PECAS quando o estoque, descontados os pedidos abertos mais antigos, não cobre o pedido (desde 08/11/2026 com o
  que o Bling já baixou devolvido e o saldo negativo; ver "Status único, prazo de envio e Aguardando peças"); previsão pela compra
  enviada (+ prazo) ou pela ordem de produção. "Marcar em separação" é a única ação de estado do operador.
- **Fase 2 (04/11/2026, no GitHub, SEM deploy; plano `docs/superpowers/plans/2026-11-04-pedidos-de-venda-fase-2.md`):**
  - **Webhooks:** rota PÚBLICA `POST /api/webhooks/[origem]` (`mercado-livre`, `bling`, `loja-integrada`; exceção `@webhooks` no
    Caddyfile, só `/api/webhooks/*`). Confere quem mandou em `src/lib/pedidos/webhooks.js` (ML: `user_id` = vendedor conectado e
    `application_id` = `ML_CLIENT_ID`, tópicos `orders_v2`/`shipments`; Bling: `X-Bling-Signature-256` = HMAC-SHA256 do corpo cru
    com o client secret, sem conferir `companyId`; LI: o token que o Rise gerou, em `token`/`x-token`/`x-webhook-token`/
    `Authorization`/`x-li-token`) e só grava a linha em `NotificacaoDePedido` (teto 256 KB; 400 não-JSON, 401 conferência, 404
    canal). Nada é lido na rota (o ML exige resposta em menos de 500 ms).
  - **Fila:** o worker normal chama `processarNotificacoes` (`leitura.js`) a cada volta; agrupa pelo recurso (dez avisos do mesmo
    pedido = uma leitura), ML `/orders/{id}` e `/shipments/{id}` (pelo `order_id`), Bling `order.*` (pela loja: digitado vira
    pedido, cópia do ML/LI só espelha, `.deleted` é ignorado) e `invoice.*` (relê o pedido BLING da NF), LI `pedido:<numero>` ou
    `pedido:?` (lê só a LI pelo cursor). Falha soma tentativa e desiste na 5ª; a rotina de 5 min continua cobrindo tudo.
  - **"Ligar notificações" da LI** (cartão da LI em Integrações; desligado sem `APP_URL_PUBLICA`, "Só na VPS"): `PUT
    /webhooks/v1/pedido` na raiz com `{ notifyUrl, token }`; o token novo vai para o segredo cifrado da Conexao (`webhookToken`,
    `webhookLigadoEm`) só depois de a LI aceitar.
  - **O que o DONO cadastra:** no DevCenter do ML, "Notificações" com `https://rise.4hobby.com.br/api/webhooks/mercado-livre` e os
    tópicos `orders_v2` e `shipments`; no app do Bling, aba "Webhooks", `https://rise.4hobby.com.br/api/webhooks/bling` com os
    eventos de pedido de venda e de NF-e; a LI pelo botão.
  - **Medir na 1ª notificação real:** o corpo e o header do token da LI, e o corpo do Bling (`event`, `data.id`, `companyId`).
  - **Baixar NF e XML** (aba Nota fiscal, `GET /api/pedidos/[id]/nf?tipo=pdf|xml`, acesso `acao.pedidos.baixarNF`): ML passa pelo
    Rise com o token (`destinoDaNF` só aceita caminho da API, nunca URL absoluta); LI e Bling redirecionam para o link `https`.
    **Medido no ML real (04/11/2026):** a fatura NÃO traz `pdf_url`/`xml_url`; os caminhos são `attributes.danfe_location`
    (`/users/{id}/invoices/sites/MLB/documents/danfe/{nf}`, PDF) e `attributes.xml_location`, e a chave é
    `attributes.invoice_key`. Pedido do ML gravado antes disso fica sem os caminhos até ser relido.
  - **NF da LI:** `lerPedidoLI` procura `/api/v1/pedido_nf/(\d+)` no JSON do pedido e lê `GET /pedido_nf/{id}` (campo real ainda
    não visto: medir na 1ª NF da LI).
  - **Telegram:** avisos `novaVenda` (pedido lido há até 2 h e vendido há até 24 h, não cancelado) e `aguardandoPecas` (vendido
    nos últimos 7 dias), botão para `/pedidos/<id>`; nascem ligados. Desde 19/11/2026 a `novaVenda` lista os itens e o cliente
    e leva a foto de cada produto (ver "Nova venda com foto dos produtos" na Entrega C1).
  - **No ar desde 04.11.2026.65**; o dono cadastrou ML, Bling e LI no mesmo dia, e os 7 pedidos do ML com NF foram relidos na VPS.
- **Vendas pelo MCP (04/11/2026, pedido do dono, Opção 1 "relatório + consulta de pedidos"; SEM deploy):** `src/lib/mcp/pedidosDeVenda.js`,
  três ferramentas de leitura com o acesso `tela.pedidos` (lucro, comissão e custo só com `dado.custo`): `relatorioDeVendas`
  (período em dias de Brasília, padrão 30 dias; pedidos, faturamento com e sem frete, ticket médio, lucro pela regra da coluna
  Lucro, `lucroQueConta` em `banco.js`; cancelados à parte; por canal, status e dia; os 15 mais vendidos, o item fora do Rise pelo
  código da origem), `listarPedidosDeVenda` e `lerPedidoDeVenda` (pelo número, id na origem ou número no Bling). **Dado pessoal do
  comprador nunca sai pelo MCP**, nem para quem o vê na tela: só o nome e a cidade (UF). Teste na seção "MCP" do `teste:pedidos`.
- **Fase 3:** emitir NF pelo Rise (trava `NFE_EMISSAO`, botão "Criar NF" desligado).
- **Primeira leitura real (VPS, 04/11/2026), o que ela corrigiu (b1e9901):** a busca de pedidos da LI recusa `limit` acima de
  50 ("entre 0 e 50"); o Bling tem a loja ativa **MercadoShops (`203901506`, tipo MercadoShopsML)** que também recebe vendas do
  ML (7 das 15); e o `numeroLoja` das cópias do ML no Bling é o **pack** do pedido (14 de 15), não o número do pedido. Depois da
  correção o cursor do Bling foi apagado à mão para reler desde 01/11: os 15 pedidos do ML ficaram com o espelho, sem falha.
  A LI não teve venda de 01 a 04/11 (a última é a 1408, de 31/10). 13 dos 15 têm "sem estimativa": vendas de anúncios que o
  Rise não criou (não há `Anuncio` dele). **Ainda não medido:** pedido da LI, etiqueta real do Enviali e pedido digitado no Bling.
- **Armadilha de dev:** arquivo reescrito por script (Python) às vezes não é recompilado pelo `next dev`; o servidor desenha a
  versão antiga e o navegador acusa erro de hidratação. Uma edição pelo editor resolve.
- **Carrinho do ML = UMA venda (04/12/2026, "Sim, seguir" do dono, SEM deploy; spec `docs/superpowers/specs/2026-12-04-carrinho-ml-uma-venda-design.md`):**
  o comprador que fecha o carrinho gera N pedidos no ML com o mesmo `pack_id` e UM envio. O Rise gravava uma venda por pedido e
  descontava o frete inteiro em cada uma (Thiago, 900211_10 + 900211_20: lucro −1,58 e 1,47; o certo é 13,60). Agora a leitura
  (`lerPedidoML` em `pedidos/leitura.js`) lê `GET /packs/{id}` (medido: `orders[]`, `shipment.id`; `/orders/{pack}` dá 404) e,
  com 2+ pedidos, junta tudo numa venda (`mesclarCarrinhoML`, `src/lib/pedidos/carrinhoML.js`): `idExterno` = `numero` = packId,
  itens e totais só dos pedidos ATIVOS (cancelado/devolvido fica fora da conta e aparece riscado na aba Itens), frete cobrado e
  envio UMA vez, pagamentos do Mercado Pago somados com o do frete uma vez. Colunas `pedidosDoCarrinho` (os ids dos pedidos) e
  `carrinho` (JSON por pedido), migration `20261205c_carrinho_ml`. O ML põe `pack_id` até em venda de um pedido só: só 2+ conta.
  - **Linhas antigas:** `juntarCarrinhoNoBanco` (no `aplicarPedidoLido`) absorve as vendas já gravadas do carrinho na MAIS ANTIGA
    (o id dela fica, então o Telegram não avisa "nova venda" de novo): itens, envio, licenças, reclamações e atendimento passam
    para ela, Bling/cliente/separação vêm junto, a estimativa e o lucro são refeitos. As de antes de hoje: `scripts/carrinho-ml-juntar.js
    --simular | --confirmo` (na VPS, depois do deploy e só com o ok do dono).
  - **Busca pelo número de um pedido do carrinho** acha a venda (`ondeEstaOPedidoML`: reclamações do ML e do atendimento, MCP e a
    busca da lista). A lista mostra o selo "Carrinho (N)" embaixo do número.

## Mapa do estoque (12/11/2026)

Pedido do dono: desenho interativo "tipo Minecraft" das prateleiras e caixinhas dos três estoques, com a foto do produto na
caixinha, para girar e trocar de estoque. Spec `docs/superpowers/specs/2026-11-12-enderecamento-de-estoque-design.md` (o
plano anterior do mesmo dia, rua-prateleira-nível-posição, foi DESCARTADO pelo dono). **Fase 1 de 3, SEM deploy.**

- **O lugar do produto é a `localizacao` que já existe** ("M2" = coluna M, prateleira 2; 1.218 produtos no PC): o mapa a lê
  na hora (`lerLocalizacao`). Não há chave produto → prateleira: a edição rápida, o cadastro e o Bling escrevem a
  localização, e uma chave ao lado ficaria velha. "CHAO" e outros textos que não são coluna vão para a lista "Localização que
  não é coluna"; só a letra ("X") fica em "Fora das prateleiras" do estoque da coluna.
- **Tabelas** (migration `20261112_mapa_do_estoque`): `LocalDeEstoque` (os 3, semeados: 1 = container inferior, sem regras;
  2 = porão e 3 = container superior, `aplicaRegras`), `ColunaDeEstoque` (a letra, ÚNICA no sistema porque a localização
  não diz o estoque; medidas do vão opcionais; `xCm/zCm/giroGraus` para pôr no ambiente), `ModeloDeCaixinha` (medidas de
  fora, `fatorUtil` 0,70 porque a caixinha é afunilada, cor do desenho), `HistoricoDeLocal` (para a fase 2). No Produto:
  `modeloCaixinhaId`, `pecasPorCaixinha` (digitado; vence a estimativa) e `ordemNaPrateleira` (da esquerda; virá das fotos
  do dono). `primeiraEmbaixo` no estoque: o dono ainda não disse se a prateleira 1 é a de baixo (padrão: de cima).
- **Contas** (`src/lib/estoque3d/regras.js`, puras): peças na caixinha = arrumação em bloco (fileiras × colunas × camadas
  na melhor das 6 posições da peça, cada medida dela + 2 mm, `FOLGA_DA_PECA_CM`), × `fatorUtil` sem as medidas de dentro;
  ao menos 1 quando a peça passa em alguma rotação (as medidas do produto são as de ENVIO: é estimativa). **Até 18/11/2026
  era volume × `fatorUtil` × 0,85 ÷ volume da peça**: enchia como areia (21 UNO R3 na N3, onde arrumados cabem 18) e o dono
  achou demais; escolheu a Opção 1 (fileiras com 2 mm). Caixinha certa = o menor modelo
  em que cabe o Estoque máximo (uma caixinha por código, decisão do dono: não coube, modelo maior). Caixinhas lado a lado
  pela largura do modelo; sem modelo, o desenho divide o vão. Sem medidas da coluna, o desenho usa `PADRAO` (90×40 cm,
  20 cm de altura livre) e põe as colunas em filas de 8.
- **Tela** `/estoque/mapa` (cartão no bloco Estoque, acesso `tela.estoque.mapa`; sem `dado.localizacao` não vê): aba Mapa
  (Estoque 1/2/3, busca que esmaece o resto, 3D com three.js e vista "De frente" por coluna, painel da caixinha com lugar,
  estoque, quanto cabe, peso e avisos), Colunas ("Criar N pela Localização" cria no Estoque 1 uma coluna por letra usada,
  com a maior prateleira vista; foi usado no PC: A a Y, 25 colunas) e Caixinhas. O 3D desenha só quando algo muda e pede as
  fotos ao otimizador do Next em 128 px, 6 por vez.
- **Cadastro do produto**, aba Peso e dimensões: bloco "Caixinha do estoque" que grava NA HORA pelo próprio botão, fora do
  Salvar (sem `name`, eventos não sobem, e o UPDATE é SQL direto para não mexer no `atualizadoEm` que o rascunho automático
  compara). Só no produto existente e para quem vê o mapa.
- **Conferido no PC** (1366×768): 1.087 caixinhas no Estoque 1, busca do 100225 até J3, vista de frente, criar modelo e
  escolher a caixinha no produto. **Não visto:** celular/toque, colunas com medidas reais, Estoques 2 e 3 com colunas.
- **Fase 2 (12/11/2026, mesmo dia, SEM deploy):** regras, "Onde guardar", Mover, avisos e a ordem pelas fotos.
  - **Família** = `Produto.familiaEstoque` ("Topo > Folha"), carregada de `docs/categorias-4hobby-mapeamento.csv` (o trabalho de
    categorias de 06-21/10/2026, que foi à LI mas nunca entrou no produto: só 100 de 1.377 têm `categoriasLI` na VPS) por
    `scripts/familias-do-estoque.js --simular | --confirmo` (PC: 1.303 de 1.320, 97 famílias; migration `20261112b`). **Na VPS
    rodar o `--confirmo` depois do deploy.** Produto sem família (cadastrado depois de 20/10) cai na semelhança do nome.
  - **Regras** (`src/lib/estoque3d/arrumacao.js`, `LIMITES` ajustáveis): parecido = mesma família, ou (sem família) nome
    semelhante por trigramas ≥ 0,45 sem palavras genéricas; vizinho = ao lado ou na prateleira de cima/baixo com sobreposição
    na largura; pesado em cima = ≥ 1 kg a mais e a de baixo < metade (peso da caixinha CHEIA pelo Estoque máximo). Só nos
    estoques com `aplicaRegras` (2 e 3); o Estoque 1 só ganha "não cabe" (conferido: 0 avisos de regra nas 1.087 do PC).
  - **"Onde guardar"** (`sugerirLugar`): tira o produto do lugar de hoje ANTES de conferir (as caixinhas da prateleira dele
    deslizam: bug achado na tela), cabe por largura/altura/peso, descarta parecido vizinho e pesado em cima, e ordena pela
    altura (pesado embaixo, leve em cima; cada nível vale mais que a ocupação) e depois o aproveitamento. 3 sugestões, uma
    por prateleira; coluna sem largura do vão não entra.
  - **Mover** (`src/lib/estoque3d/mover.js`): grava a `localizacao`, renumera a prateleira de destino INTEIRA na ordem do
    desenho (somar 1 a quem tinha posição ≥ N errava com buracos; bug achado na tela) por SQL direto (o `atualizadoEm` dos
    vizinhos não muda) e anota `HistoricoDeLocal`. Acesso: mapa editar + `dado.localizacao` editar. A Localização vai ao Bling
    pelo Sincronizar de sempre. **Nunca roda sozinho**: o Estoque 1 só muda pelo Mover do dono (decisão de 12/11/2026).
  - **Tela:** "Guardar produto" (pelo código) na barra do mapa, "Mover" no painel da caixinha, janela com Estoque 1/2/3,
    as 3 sugestões, o lugar à mão e o histórico; lista "Fora da regra" embaixo do mapa (só 2 e 3); selo no canto da caixinha
    (vermelho = regra, âmbar = o resto). **Não há "Onde guardar" no cadastro do produto** (era o plano): o formulário aberto
    tem a Localização e o Salvar gravaria por cima do lugar dado pelo Mover.
  - **Ordem pelas fotos** (`src/lib/estoque3d/fotos.js` + `scripts/ordem-pelas-fotos.js --arquivo=<json> [--confirmo]`): a
    sessão lê as fotos e escreve `{coluna, prateleiras: {"1": [códigos da esquerda para a direita, "?" = ilegível]}}`; grava
    só `ordemNaPrateleira` de quem está mesmo naquela prateleira; o resto vira dúvida, e lista os da coluna não vistos.
  - **Conferido no PC** com uma coluna ZK de teste no Estoque 2 (apagada): avisos, Guardar, Mover e renumeração.
- **MCP do estoque (15/11/2026, pedido do dono para a Andrea; spec `docs/superpowers/specs/2026-11-15-mcp-do-estoque-design.md`):**
  13 ferramentas em `src/lib/mcp/estoque.js`, todas sobre o MESMO `lib/estoque3d` da tela e sem o lembrete de anotar:
  `roteiroDoMapaDoEstoque`, `lerMapaDoEstoque` (resumo / estoque / coluna com as prateleiras na ordem), `lerCaixinhaDoProduto`,
  `sugerirLugarNoEstoque`, `moverProdutoNoEstoque` (histórico com o login da conexão), `gravarOrdemPelasFotos` (simula sem
  `confirmar`; grava só a posição de quem já está na prateleira), `salvarColunaDeEstoque` (manda só o que muda; a nova pede
  estoque e prateleiras), `excluirColunaDeEstoque`, `salvarModeloDeCaixinha` (pelo nome; `volumeUtil` = `fatorUtil`),
  `excluirModeloDeCaixinha` (as duas de excluir exigem `confirmo: true`), `definirCaixinhaDoProduto` (modelo pelo nome),
  `configurarEstoque` (`primeiraEmbaixo`) e `criarColunasPelaLocalizacao`. **A foto não vai ao Rise:** o Claude da pessoa lê
  os códigos e manda só eles (decisão do dono). Acesso igual ao das ações da tela: ler = mapa ver + `dado.localizacao` ver;
  mover e fotos = os dois em editar; colunas, modelos, caixinha e estoque = mapa editar. Testes no `teste:mcp` (coluna ZW,
  produtos ZZ-MCP-E*). A Andrea perde o Administrador em 17/11/2026: a função dela precisa desses acessos.
- **Medidas de DENTRO da caixinha (18/11/2026, pedido do dono com a N3 da Siplas):** `ModeloDeCaixinha` ganhou
  `larguraInternaCm`, `alturaInternaCm` e `profundidadeInternaCm` (opcionais, migration `20261118_caixinha_medida_interna`).
  Com as três, `pecasQueCabem` confere se a peça passa pelas de dentro e arruma nelas, **sem o `fatorUtil`** (as de dentro já
  descontam parede e afunilado; usar os dois descontaria duas vezes); sem elas, arruma nas de fora × `fatorUtil`. As de fora continuam valendo para o desenho, a largura na prateleira e a escolha da menor caixinha.
  O Salvar recusa uma ou duas soltas e interna maior que a de fora. Tela: grupos "Medidas de fora" e "Medidas de dentro" na
  janela, coluna "Interna L×A×P" só quando algum modelo a tem e "interna" no lugar do %; MCP `salvarModeloDeCaixinha` aceita as
  três (null nas três apaga). **A N3 da Siplas:** fora 10,2 × 7,5 × 18 cm (o site escreve "cm" e são mm), dentro 9 × 7 × 14,5
  (913 ml; o fabricante diz 900 ml), 82 g; o UNO R3 (5,3 × 1 × 6,8) dá 14 por caixinha (em pé, 7 lado a lado × 2 de fundo).
  **NO AR desde 18.11.2026.129** (`bca65ec`, com a conta por fileiras).
- **Dados gravados no PC e na VPS em 18/11/2026 (pedidos do dono, sem mudar código):**
  - 9 modelos Siplas pelas fotos do site (A × L × P em mm): N3, N4, N5, N6, N7, "N8 Nacional", N9, AF20 e AF50, com as
    medidas de fora e de dentro e o peso; cor azul ou preta como na foto. A abertura da frente da AF20/AF50 não é guardada.
  - A estante das colunas A a F tem um padrão só: prateleiras 1-6 = N5, 7-9 = N7, 10-12 = N8 Nacional (só o
    `modeloCaixinhaId` dos produtos, por SQL). Fica no lado DIREITO do Estoque 1, A perto da entrada e F no fundo:
    `xCm` 864, `zCm` 0, −(largura + 3), …, giro 270. **No 3D, +z é a entrada** (a câmera começa lá) e +x a direita; com giro
    270 a frente olha para o meio e a largura do vão corre para a entrada.
  - Vão de A a F DEDUZIDO das caixinhas (o dono pediu "ajustar os vãos para caber"), não medido: largura = a prateleira
    mais cheia de 5 em 5 cm (PC 125 cm, D4 com 8 N5; VPS 130 cm, C12 com 4 N8), fundo 45 (a N8 tem 44), altura livre 20.
  - Na VPS as colunas B a Y foram criadas pelo "Criar pela Localização" (só a A existia). G a Y seguem sem posição.
- **Próximo:** as fotos da coluna A; medidas reais dos vãos, onde ficam G a Y, colunas dos Estoques 2 e 3. Fase 3:
  reorganizar em lote.

## Etiquetas de estoque (02/12/2026, NO AR na VPS desde 03.12.2026.170)

Pedido do dono: etiquetar cada saquinho zip do estoque, para depois conferir a venda bipando (fase 2) e imprimir a etiqueta
do ML pelo Rise (fase 3). Spec `docs/superpowers/specs/2026-12-02-etiquetas-de-estoque-design.md` e plano
`docs/superpowers/plans/2026-12-02-etiquetas-de-estoque.md` (aprovados: "Sim", "Ok"). Código em `src/lib/etiquetas/`,
migration `20261202_etiquetas_de_estoque` (tabelas `LoteDeEstoque`, `Saquinho`, `TrabalhoDeImpressao`, `ConfigDeEtiquetas`).

- **A etiqueta** (50×30 mm, 2 colunas, C3Tech IT-200 de térmica direta; desenho aprovado em seis rodadas): Code 128 com
  `<código vendido>-<lote>-<nº>` (`100101_5-3-1`; hífen porque o leitor em ABNT2 troca a barra), nome até 3 linhas (60
  caracteres cabem, a letra encolhe só naquela etiqueta), `100101_5 = 5un` em negrito, localização em caixa preta (some
  sem localização), "Lote 3 - 1" e o QR com "Saiba mais sobre o produto". Barras que não cabem em 44 mm viram a forma
  compacta de 16 dígitos ou, com letra no SKU, `S<sequencial>` (`codigo.js`). O desenho é **uma imagem montada no servidor**
  (`desenho.js`: fonte Inter embutida em contorno, barras e QR módulo a módulo pelo `bwip-js`), a mesma para a impressora
  (bitmap em TSPL ou ZPL, `linguagem.js`) e para o PDF; o `opentype.js` está em `serverExternalPackages` (no Turbopack a
  rota dava 500).
- **QR:** `https://rise.4hobby.com.br/q/<sku do produto>` (sem kit, lote nem saquinho, "na loja vendo apenas produto
  único"). A rota pública `/q/[codigo]` só redireciona (302, `no-store`) para a página da LI ou para o endereço fixo de
  Configurações › Etiquetas (`destinoDoQr.js`); entrada própria no Caddyfile. Risco conhecido: o ML pede para não mandar no
  pacote material que leve o comprador para fora; trocar o destino não exige reimprimir.
- **Lote = chegada**, numerado por produto, nunca reaproveitado (`lotes.js`): a chegada de compra (dentro de
  `lancarEstoqueDoItem`, em peças), a ordem de produção concluída e o "Novo lote manual" da janela. Desfazer o lançamento
  marca o lote desfeito e cancela os saquinhos dele. Ajuste, balanço e venda não mexem em lote. **O estoque antigo é o lote
  1**: `scripts/etiquetas-lote-inicial.js` cria o lote INICIAL de quem tem estoque e nenhum lote (fora serviço e kit), e tem
  de rodar na VPS **logo depois do deploy** (uma chegada antes pegaria o número 1).
- **Saquinhos** (`saquinhos.js`): numerados dentro do lote, nascem no "Imprimir", o Reimprimir mantém o número e conta.
  **Não mexem no estoque** (a fase 1 não dá baixa: "com etiqueta" é quanto foi impresso e passa do estoque com o tempo).
- **Telas:** Estoque › Etiquetas (`/estoque/etiquetas`: produtos com estoque, ordem de prateleira A1, M2, M10, "Com
  etiqueta" cinza/âmbar/verde) e a janela `JanelaEtiquetas` (aba Imprimir com o lote, os tamanhos sugeridos pelos kits do ML
  e "Outro tamanho"; aba Saquinhos com Reimprimir e Cancelar; Baixar PDF; "Sair sem imprimir?"). A janela abre também pelo
  botão **Etiquetas** na célula Chegada do item do pedido de compra (no lote do último lançamento vivo do item, pelo
  `lancamentoId`) e pelo menu ⋮ da lista de Produtos (no lote mais novo); os dois só para quem vê `tela.estoque.etiquetas`
  (editar = imprimir, reimprimir, cancelar, lote manual e o PDF). Configurações › Etiquetas: medidas do rolo, linguagem,
  impressora, destino do QR, a chave do programa e "Imprimir teste". Linha "Impressora de etiquetas" na Saúde.
- **Impressão direta (escolha do dono) pela fila** (`fila.js`): cada Imprimir grava um trabalho com os bytes prontos; o
  programa do PC (`npm run impressao:pc`, `scripts/impressao-pc.js`) manda sinal a cada 2 s, pega o próximo e escreve os
  bytes crus pelo spooler (`imprimir-cru.ps1`, tipo RAW). As três rotas `/api/impressao/*` ficam fora do login, pela chave
  (só o hash no banco), com entrada no Caddyfile. **Nunca reimprime sozinho:** trabalho pego e sem resposta em 2 min vira
  "sem confirmação" e a tela oferece Reimprimir. "Baixar PDF" de um lote ainda na fila tira o trabalho da fila antes
  (`retirarDaFilaAcao`), para não sair duas vezes.
- **Não medido:** nada foi testado na IT-200 (não chegou): o bitmap em TSPL/ZPL, a escrita crua pela USB, o sensor e o vão
  do rolo de 2 colunas (o GAP usa 3 mm), a leitura do Code 128 de 6,5 mm e do QR com celular de verdade. O programa foi
  conferido gravando em arquivo (`--arquivo`) e o PDF pela rota. A tarefa do Agendador "Sistema Rise - Impressão" (subir o
  programa com o Windows) não foi criada: pede o ok do dono.
- **NO AR desde 03.12.2026.170** (deploy de outra sessão), com o lote 1 gravado na VPS no mesmo dia ("pode rodar" do dono):
  1.115 lotes INICIAL, 76.534 peças. O 100101 já tinha um lote 1 manual de teste (1 peça); virou o INICIAL de 37 peças.
- **Impressora com ribbon (03/12/2026, pedido do dono: "Irei mudar a impressora para usar a impressora com Ribbon, para que
  não saia a impressão"; o modelo ainda não foi escolhido):** Configurações › Etiquetas ganhou **Tipo de impressão**
  (Ribbon ou Térmica direta), **Contraste** e **Velocidade** (migration `20261203b_etiquetas_modo_de_impressao`, colunas
  `modoDeImpressao` com padrão RIBBON, `contraste` e `velocidade`; vazio = o que está gravado na impressora). Os bytes
  levam o modo sempre (`SET RIBBON ON/OFF` no TSPL, `^MTT`/`^MTD` no ZPL; impressora de ribbon em modo direto sai em
  branco, sem erro), o contraste (`DENSITY` 0-15 no TSPL; `~SD` 0-30 no ZPL, uma vez antes da 1ª etiqueta) e a velocidade
  (`SPEED`/`^PR`, 1 a 6 pol/s) só quando preenchidos (`impressaoDaConfig` em `config.js`, `bytesDaLinguagem` em
  `linguagem.js`). **Só o modelo decide** se falta uma linguagem: a escolhida tem de falar TSPL ou ZPL (Argox só com
  PPLA/PPLB exigiria acrescentar a dela) e ter largura útil acima de 100 mm para o rolo de 2 colunas. Nada foi medido numa
  impressora de ribbon. **NO AR no deploy 03.12.2026.171** (commit `48da6c8`, "Sim, subir" do dono; 516 s, backup antes da
  migration, a VPS ficou com RIBBON e contraste e velocidade vazios). A SSH do comando caiu no meio do build ("Connection
  reset by peer") e o script seguiu sozinho na VPS até o fim; a tela não foi vista (pede login).

## Insumos (03/12/2026, NO AR desde 04.12.2026.172)

**Deploy 04.12.2026.172 (commit `31ab1953`, 04/12/2026, "Pode subir" do dono):** levou a migration `20261203c_insumos` e,
logo depois, a carga inicial na VPS (`--simular` e `--confirmo`): os 7 insumos criados com estoque 0 e o formato da etiqueta
de envio marcado como Térmica 10×15 (estava vazio). Levou também um commit só de `docs/` de outra sessão (desenho da Central de
promoções). Conferido: as 6 respostas de fora e os contêineres de pé. **Falta o dono:** informar o estoque contado e o mínimo
de cada insumo e ligar cada caixa ao seu insumo. O aviso "Insumo abaixo do mínimo" só sai com mínimo preenchido.

Pedido do dono: "cadastrar esses itens de insumo como saquinhos, caixas, Etiquetas e etc no rise para o rise me avisar
quando tenho que comprar". Spec `docs/superpowers/specs/2026-12-03-insumos-design.md` e plano
`docs/superpowers/plans/2026-12-03-insumos.md` ("Sim, como insumo", "Só no Rise", "Pode seguir com a 1", "Sim, aprovo").
Código em `src/lib/insumos/`, migration `20261203c_insumos` (aditiva: sem insumo cadastrado nada muda), commits `9f69402e` a
`36e771d6`.

- **Insumo = Produto com a chave "Insumo"** (ao lado de "Serviço", Opção 1 do dono): `Produto.insumo`, `insumoTipo`
  (SAQUINHO_ZIP, ETIQUETA_DE_ESTOQUE, RIBBON, ETIQUETA_DE_ENVIO, CAIXA_DE_ENVIO, OUTRO), medidas do saquinho em cm,
  `insumoRendimento` (etiquetas por rolo do ribbon), `insumoUsado` (etiquetas do rolo atual) e `insumoDesde`. Herda
  cadastro, foto, fornecedor com fator, mínimo, reposição, pedido de compra e Ajustar estoque. Só produto Simples, sem
  peças próprias, não Serviço, sem anúncio nem Bling; etiqueta de estoque, ribbon e etiqueta de envio: **um ativo de cada**
  (`TIPOS_UNICOS`); caixa de envio: um por caixa (`CaixaDeEnvio.insumoId`). Regras em `conferirInsumoNoSalvar`
  (`cadastro.js`). Estoque sempre na unidade de uso (saquinhos, etiquetas, caixas); **o ribbon conta em rolos**.
- **Telas:** Estoque › Insumos (`/estoque/insumos`, acesso `tela.estoque.insumos`: os abaixo do mínimo primeiro com o ponto
  vermelho, "A caminho", link de compra do fornecedor padrão, ribbon "2 (62%)" com **Troquei o ribbon** e Desfazer; o
  clique no estoque dos outros abre o Ajustar estoque), o campo **Saquinho** no cadastro (o saquinho padrão,
  `Produto.saquinhoId`), o seletor **Saquinho zip** por linha na janela de etiquetas (`Saquinho.insumoId`; só aparece com
  saquinho cadastrado), o **formato da etiqueta de envio** (Térmica 10×15 ou A4) em Configurações › Envios e a coluna Insumo
  nas caixas. **A lista de Produtos não mostra insumo.**
- **Baixa automática, um caminho só** (`consumirInsumo`, `consumo.js`; gatilhos em `gatilhos.js`): chave única por fato
  (`ConsumoDeInsumo.chave`; o mesmo fato nunca desconta duas vezes), **nunca derruba quem chamou** (erro vira log), não deixa
  negativo, grava `MovimentoEstoque` "Consumo"/"Devolução de consumo" já marcado como tratado para o Bling. Gatilhos: a
  impressão confirmada das etiquetas desconta as **físicas** (`ceil(n/colunas)×colunas`, conta reimpressão e teste) e, no
  modo Ribbon, soma no contador do rolo (a cada `insumoRendimento` vira 1 rolo); a **primeira** impressão de cada saquinho
  desconta 1 saquinho zip (desde 04/12/2026 numa baixa só por insumo, `consumirInsumoEmLote`: uma linha de consumo por
  saquinho, com a chave dele, e UM movimento com a soma; antes 500 saquinhos eram 500 baixas); a compra da etiqueta de frete desconta 1 da caixa (cancelar devolve) e, com o formato Térmica, 1
  etiqueta 10×15 (cancelar não devolve); a venda lida do ML/LI/Bling que chega a POSTADO ou adiante desconta 1 etiqueta
  10×15 por pacote (`pack:<id>` no carrinho do ML), fora venda sem envio, Full e o pedido com envio do Rise comprado, e **só
  vendas depois do `insumoDesde`** (o 1º deploy não desconta o passado).
- **Reposição e aviso:** `listarAbaixoDoMinimo` aceita `conferido OU insumo`; aviso **"Insumo abaixo do mínimo"** no Telegram
  (estoque + a caminho < mínimo, um por queda, botão "Abrir reposição"); insumo fica fora do "Produto que zerou" e do resumo
  das 20h. **Chegada** (`lancarEstoqueDoItem` e o Desfazer): soma só no Rise, sem Bling, sem lote de etiquetas e sem depósito
  Virtual.
- **Fora de tudo que é venda** (`SO_MERCADORIA = { insumo: false }` em `regras.js`, `RECUSA_DO_INSUMO`): lista de Produtos,
  ícones, editores e Publicar/Cadastrar/Sincronizar do ML e da LI, Bling, etiquetas e lote inicial, `/q/`, chat da loja (visões
  do `rise_ia`), Painel, Indicadores, Métricas, relatório, foto mensal e a busca de peças de kit.
- **MCP:** `listarInsumos` (só leitura, `tela.estoque.insumos` ver); `produtosAbaixoDoMinimo` marca `insumo: true`;
  `ajustarEstoque` num insumo grava **só no Rise** (dois passos, `tela.estoque.insumos` editar), e `alterarLocalizacao` num
  insumo pede o mesmo acesso (não o de Produtos); `alterarPrecoDeVenda` recusa insumo (não é vendido); `sincronizarComBling`, a
  proposta de anúncio e `situacaoDoProduto` recusam ou dizem que é insumo; `consultarProduto`/`consultarEstoque` respondem
  com `insumo: true`.
- **Implantação, só com o ok do dono:** deploy com a migration; depois, na VPS,
  `node scripts/insumos-carga-inicial.js --simular | --confirmo` (os 7 com estoque 0: N1 5×7, N2 6×9, N4 8,5×12, N6 12×17,3,
  ETQ-50X30, RIBBON-110X65 com 3.900 por rolo e ETQ-10X15; pula SKU ou tipo único que já existe; marca o formato Térmica
  só se estiver vazio). Depois o dono informa o estoque contado, o mínimo de cada um e liga cada caixa ao seu insumo.
  Modelos novos de saquinho: só anotar (pedido do dono).
- **Fora desta entrega:** custo do insumo no lucro da venda, saquinho sugerido pela medida, fita e plástico bolha automáticos,
  insumo como peça de kit, esconder do cadastro as abas de canal.
- **Testes:** `npm run teste:insumos` e asserções no etiquetas, frete, pedidos, compras, telegram, mcp, ia-isolamento e
  acessos. Conferido no PC em 1366 px; nada foi impresso de verdade (a impressora não chegou).

## Estudo de viabilidade de produto (12/11/2026, fase 1: Mercado Livre, NO AR na VPS desde 12.11.2026.112)

Pedido do dono: mandar produtos do Scraper para uma lista e saber se vale a pena trabalhar com cada um (preço e vendas no
mercado, custo nos fornecedores, veredito e quanto comprar). Spec `docs/superpowers/specs/2026-11-12-estudo-de-viabilidade-design.md`.
**Quem estuda é o Claude Desktop** (decisão do dono): lê a fila pelo MCP, abre o Mercado Livre pelo Claude no Chrome (login e
CAPTCHA o dono resolve; o Claude para e avisa) e devolve o relatório, que fica no Rise como histórico. Shopee, Amazon,
AliExpress, Alibaba, extensão própria e estudo automático ficaram para depois.

- **Scraper:** caixa de marcação por linha (e "marcar todos" da página) e o botão **"Enviar para estudo (N)"** acima da tabela;
  só para quem edita `tela.compras.estudos` e vê custo e concorrentes (`enviarParaEstudoAcao` em `app/mercados/acoes.js`).
  Sucesso no `ConclusaoDoEnvio`; produto já na fila não entra de novo.
- **Tabela `EstudoDeViabilidade`** (migration `20261112c_estudo_de_viabilidade`): cópia da origem SEM chave estrangeira (apagar
  a fonte não leva o estudo), `situacao` NA_FILA/CONCLUIDO, o que o Claude leu (`anunciosML`, `fornecedores`, `parecidos`), as
  `contas` do Rise e o fechamento (`veredito`, `confianca`, `quantidadeInicial`, `conclusao`). Estudar de novo cria OUTRA linha.
- **As contas são do Rise, não do Claude** (`lib/estudos/regras.js`, puras; `lib/estudos/banco.js`): preço de referência =
  mediana do preço POR UNIDADE dos anúncios marcados `mesmoProduto`; custo = o menor `custoDoFornecedor` entre os produtos
  coletados apontados (lidos do banco, nunca digitados); lucro no Clássico com as taxas e o frete REAIS do ML
  (`lerCustosDoAnuncio`, categoria pelo `domain_discovery` quando o Claude não a traz; sem medidas, frete pelo pacote estimado
  5×12×16 cm, 200 g, e o relatório diz); preço mínimo para 30% (`precoPorMargemNoML`); demanda pela soma dos vendidos (piso da
  faixa: "+500" = 500; Forte ≥ 1.000, Média ≥ 200); quantidade = mediana das vendas mensais dos parecidos da 4hobby no ML
  (últimos 90 dias, sem cancelados/devolvidos) × 2 meses, no múltiplo do fornecedor; sem parecidos com venda, 20/10/5 pela
  demanda. Vendas por mês do mercado só comparando com um estudo anterior de 7+ dias (mesmos MLB).
- **Veredito pelas regras** (`vereditoPelasRegras`, com os motivos): Vale / Vale com ressalva / Não vale (limites em `LIMITES`).
  O Claude pode gravar outro só com `motivoDaDiferenca`, que vai junto na conclusão. Não vale zera a quantidade.
- **MCP** (`lib/mcp/estudos.js`, sem o lembrete de anotar): `roteiroDoEstudoDeViabilidade` (roteiro v1 em `lib/estudos/roteiro.js`),
  `listarEstudosDeViabilidade`, `lerParaEstudoDeViabilidade`, `calcularEstudoDeViabilidade` (grava e calcula; pode repetir) e
  `gravarEstudoDeViabilidade` (fecha). Acesso: `tela.compras.estudos` (ver/editar) + `dado.custo` + `dado.concorrentes`.
- **Telas:** cartão em Compras (detalhe "N na fila · N concluídos"), lista `/compras/estudos` (chips de situação, busca,
  cabeçalhos que ordenam, 100 por página, lixeira com pop-up) e o relatório `/compras/estudos/[id]` (veredito, confiança,
  quantidade e conclusão no topo; abas Resumo, Mercado Livre, Custo e Histórico; "Estudar de novo").
- **Testes:** `npm run teste:estudos`. **Falta:** o 1º estudo real de ponta a ponta com um produto escolhido pelo dono.

## Propostas para cliente (12/11/2026, fase 1, SEM deploy)

**Ajustes do PDF e do link público em 17/11/2026 (lista do dono, 10 tarefas):** o logo termina na linha azul dupla e o
número/data ficam embaixo de "PROPOSTA"; o cabeçalho tem três colunas com título ("Dados da empresa" com o nome na 1ª linha,
"Dados para contato" e "Dados bancários", esta lida de `DadosDaEmpresa.bancoNome/bancoCodigo/agencia/conta/chavePix`, migration
`20261117d`, cartão "Dados bancários" em Configurações > Dados da empresa; sem dado a coluna some; **o dono digita os dados
bancários**), uma linha fina separa o cabeçalho do cliente, mais espaço entre os blocos (`ENTRE_BLOCOS`), fontes das tabelas e
foto maiores, a tabela de itens toda à esquerda, a coluna **Código sempre** (`sku`, senão o `codigoInterno`, senão "-"), a
linha Frete do total diz o tipo ("CIF (Incluso)" diluído, "CIF (Grátis)" sem valor, "CIF R$ 30,00" à parte, "FOB") e as
observações ao cliente numa caixa com o título "Observações" (`conteudo.observacoes`, fora dos `blocos`). Na mesma leva: o
faturamento mínimo "50,00" era gravado como 0 (regex `/./g` apagava tudo; corrigido em `compras/empresa.js`).

Pedido do dono em 12/11/2026, decidido no brainstorming do mesmo dia: spec `docs/superpowers/specs/2026-11-12-propostas-para-cliente-design.md`,
plano `docs/superpowers/plans/2026-11-12-propostas-para-cliente.md`. Menu **Propostas** (logo depois de Vendas), acesso
`tela.propostas` (ver = lista e PDF; editar = criar e mudar; excluir = só o rascunho) e `acao.propostas.pedidoDeVenda`
(executar).

- **Vive só no Rise** (nada em `/propostas-comerciais` do Bling). Numeração **2026, 2027…** sem prefixo, sob trava do
  Postgres (`proximoNumero` em `lib/propostas/banco.js`). Tabelas `PropostaParaCliente`, `ItemDaPropostaParaCliente`,
  `ContatoDaProposta`, `AnexoDaProposta` (migration `20261112d`) e `Cliente.blingContatoId` (o id do contato no Bling).
- **Cliente** (`lib/propostas/cliente.js`): uma busca só, Rise primeiro e depois o Bling (`GET /contatos` com
  `numeroDocumento` ou `pesquisa`, `criterio=1`, nunca excluído). **Sem CPF/CNPJ o cliente é PROVISÓRIO e fica só na
  proposta** (regra do dono: não entra no cadastro); **com documento válido, o Salvar cadastra NA HORA no Rise e no
  Bling** (`POST /contatos` com o tipo Cliente lido de `GET /contatos/tipos`). Falha do Bling nunca perde a proposta: o
  cliente fica no Rise e volta o aviso, com o "Enviar ao Bling" no cartão. A trava é a `BLING_ESCRITA` (o
  `exigirEscrita(codigo)` do cliente do Bling é por código de produto, que contato não tem).
- **Itens:** produto do Rise (cópia de código, nome, foto, preço de venda e custo) ou **avulso**; a **descrição do
  cliente** (obrigatória para o PDF, "!" na linha) e o **código do cliente** são o que o PDF mostra; o mesmo produto pode
  entrar duas vezes. Quantidade com 3 casas, unidade da lista `UNIDADES_DA_PROPOSTA`, desconto % por item, prazo "Pronta
  entrega" ou "N dias úteis" (o geral é o maior), "+Obs." que sai no PDF e custo/lucro (markup) só para `dado.custo`.
  Quem não vê custo salva sem ele e o custo gravado fica (`manterCusto`).
- **Regras** (`lib/propostas/regras.js`, sem banco, as mesmas na tela, no PDF e no teste): frete soma no total **só no
  CIF**; desconto geral % ou R$ (o `lerDesconto` de Compras); impostos inclusos. Situações Rascunho → Enviada → Em
  negociação → Aprovada / Recusada (com motivo) / Vencida; "aberta" = as três primeiras. **"!" de contato** com a aberta e
  `proximoContato <= hoje` (São Paulo), filtro "Contatar hoje"; **Registrar contato** grava o histórico e a próxima data.
  **Validade de 15 dias** que **vence sozinha** (rotina horária `propostas` do worker e também antes de toda leitura da
  lista); salvar uma vencida com a validade no futuro reabre. Aprovada e Recusada ficam só leitura (Reabrir).
- **PDF, link e WhatsApp** (`conteudo.js` decide o que o cliente lê; `pdf.js` e `paginaPublica.js` só desenham):
  logo e dados de `DadosDaEmpresa`, cliente com endereço e A/C, descrição e código do cliente, totais, prazo, pagamento,
  frete com a explicação, "Para a nota fiscal" (OC + texto), observações e garantia. **Nunca** nosso código, custo,
  lucro nem as internas (o teste confere). Link público `/p/proposta/<43>` sem login (Caddy `@propostaPublica`, só GET e
  HEAD); o WhatsApp abre `wa.me` com o link, pelo telefone do A/C ou do cliente. Gerar PDF, link ou WhatsApp de um
  Rascunho a marca Enviada; com alteração não salva, salva antes.
- **Cabeçalho no molde da cotação da Hope Industrial** (pedido do dono em 13/11/2026, com print): o logo INTEIRO (o enviado em
  Dados da empresa; sem ele, a engrenagem) em cima à esquerda; ao lado "4hobby Indústria, Comércio e Importação"
  (`NOME_NO_CABECALHO`, a fonte encolhe para caber numa linha) e "PROPOSTA", com a linha azul dupla; embaixo, três colunas:
  endereço/CNPJ/IE e o site como link; fixo, WhatsApp comercial (`celular`) e técnico (`whatsappTecnico`) com o balão verde e
  o e-mail com envelope, cada um com link (`tel:`, `wa.me`, `mailto:`; ícones do lucide desenhados por `desenharIcone`); e o
  quadro Número/Data ("nº" vira "no" na fonte do PDF). Depois "Cliente:" e "Entregar em:" lado a lado (endereço de Entrega do
  cadastro, senão o Geral; quem retira, "Retirada pelo cliente na 4hobby"; sem endereço, "A combinar") e a **faixa** Validade
  | Condições de pagamento | Prazo de entrega | Método de envio (o frete por conta CIF/FOB com a explicação, a transportadora,
  o valor no FOB e o prazo de transporte; o dono concordou em juntar) | Vendedor (quem fez). Prazo, pagamento e frete saíram
  dos blocos de baixo. Dados da empresa ganhou **WhatsApp técnico** e **Site** (migration `20261113_empresa_site_whatsapp`,
  já preenchida: (54) 99605-0390 e www.4hobby.com.br; "Celular / WhatsApp" virou "WhatsApp comercial"). A página do link
  público segue o mesmo desenho.
- **A/C só com o nome e Vendedor editável** (pedidos do dono em 13/11/2026, na proposta 2027 da Coppetec): o A/C do PDF e
  do link é só "A/C: <nome>" (`contatoDoCliente` em `conteudo.js`; cargo, telefone e e-mail do contato saíram). O Vendedor da
  faixa é a coluna nova `PropostaParaCliente.vendedor` (migration `20261113d_proposta_vendedor`), editada na aba "Observações
  para o cliente" com a lista dos usuários ativos do Rise ou outro nome digitado; vazia = `criadoPorNome`.
- **Cartão Cliente do editor igual ao PDF, A/C livre e padrão no título** (pedidos do dono em 17/11/2026, na proposta 2030 da
  Exxer): o cartão mostra os dados completos (documento e IE, endereço Geral, telefone e e-mail) e o "Endereço de entrega" com
  as MESMAS linhas do PDF (`linhasDoCliente` e `linhasDaEntrega`, exportadas de `conteudo.js`; a entrega acompanha o frete do
  formulário); `clienteParaPropostaAcao` passou a trazer `enderecos` e a IE. O **A/C** virou campo de texto com lista
  (`CampoAC` em `CartaoCliente.jsx`): a seta abre os contatos do cliente, digitar filtra, e o nome digitado que não é contato
  fica só na proposta (`contatoNome`, sem `contatoId`) e **não** entra nos contatos do cliente; nome igual ao de um contato
  (sem caixa nem espaços) liga a ele no Salvar (`salvarProposta`). O **"Padrão do cliente"** saiu de "Validade e contato" e
  foi para o cabeçalho do cartão, ao lado do título (`aoLadoDoTitulo` do `SecaoDoAnuncio`); a opção vazia chama-se
  **"Cliente comum"** e aplica as regras do padrão `padrao-cliente-comum`, mas a proposta fica sem padrão (o PDF só mostra o
  faturamento mínimo a quem tem padrão), por isso esse padrão não aparece de novo na lista. O "Sem padrão" do cadastro do
  Cliente (`FormularioCliente.jsx`) ficou como estava.
- **Itens com o produto do Rise, fator, estoque, pagamento e frete** (pedidos do dono em 17/11/2026, migrations `20261117` e
  `20261117b`):
  - **Campo principal = nome do produto do Rise** (`CampoDoProduto` em `ItensDaProposta.jsx`): digitar busca no Rise pelo
    código ou por palavra do nome; escolher troca foto, código, marca, modelo, unidade, preço e custo. Sem produto, o nome
    digitado fica no `nomeInterno` (item sem cadastro); "+ Adicionar item" já abre a linha com o campo em foco. Foto do item
    com produto = SEMPRE a 1ª do cadastro de hoje (`fotoDe` em `banco.js`).
  - **PDF/link (decisão do dono): a descrição do cliente quando preenchida, senão o nome do Rise, e SEMPRE o código do Rise**
    (`nomeDoItemParaOCliente` em `regras.js`; coluna "Código"). Até ali eram a descrição e o código do cliente e nunca o
    nosso; o `codigoCliente` continua no banco e não aparece mais. "+ Descrição do cliente" e "+Obs." embaixo do nome, e a
    marca e o modelo (vêm do Rise, editáveis) lado a lado embaixo. Item sem nome nenhum recusa ("Informe o produto.").
  - **Fator** (`ItemDaPropostaParaCliente.fator`, ao lado da descrição, só com produto do Rise): "kit espaçador 10 unidades"
    = 10. Quantidade, preço e custo da linha são do KIT (o que sai no PDF); ao escolher o produto e ao mudar o fator (ao
    sair do campo) preço e custo vão na proporção (`fatorBase`, só na tela). Estoque e pedido de venda do Bling usam
    quantidade × fator (o Bling recebe o valor ÷ fator, 4 casas).
  - **Unidades com o significado** ("UN (unitário)", `UNIDADE_POR_EXTENSO`); **Custo (lucro)** numa coluna só; cabeçalhos
    todos à esquerda, linha entre as colunas e `table-fixed` (cabe sem rolagem em tela de 1600 px).
  - **"i" de estoque no fim da linha** (`EstoqueDoItem`, `BolhaDeAjuda` com a prop nova `cor`): verde quando o disponível
    cobre, vermelho quando falta; o mouse mostra em estoque, reservado em pedidos abertos, disponível, nesta proposta,
    comprar e a compra a caminho. Reaproveita `calcularPecas` dos Pedidos de venda (`lib/propostas/estoque.js`, a proposta
    é o pedido mais novo; o kit abre nas peças), que passou a devolver `estoque` e `reservado`.
  - **Pagamento pela condição** (`planoDaCondicao`, lido do NOME: "30/60/90 dias" = 3, "28/56" = 2, "N% de entrada" = a
    entrada, "Nx" = N, o resto 1; "A combinar" não mexe): escolher a condição preenche Parcelas e Entrada, e ao lado vai o
    valor em R$ com a entrada descontada (`valoresDoPagamento`). O resumo do PDF ganhou os valores ("3x de R$ 394,00",
    "entrada de 50% (R$ 591,00) · saldo de R$ 591,00").
  - **Frete**: transportadora e A/C usam o mesmo `CampoComLista` (lista OU digitado; o digitado fica só na proposta,
    `transportadoraNome` sem id); "Prazo de transporte" virou "Prazo de entrega" na tela (no PDF segue "Transporte: N
    dia(s)", porque "Prazo de entrega" já é a coluna do prazo dos itens). No CIF, o interruptor **Diluir nos produtos**
    (`PropostaParaCliente.freteDiluido`) põe o frete no preço de cada item, proporcional ao total do item
    (`itensComFreteDiluido`), no PDF, no link (o quadro diz "Incluso nos produtos") e no pedido do Bling (que vai sem frete);
    o total não muda e a tela do editor mostra os preços sem o frete.
  - **Card "Condições da proposta"** (no molde do Pagamento, ao lado dele; o Frete fica embaixo): Validade da cotação
    (5/10/15/30 dias ou digitado; grava a data de hoje + N e mostra "(até dd/mm/aaaa)"), Garantia (90 dias ou 6 meses, ou
    digitada), Próximo contato (5/10/15/30 dias ou digitado) e Vendedor (Andrea ou Maicol, ou digitado), todos com o
    `CampoComLista` (`CampoDeDias` em `BlocosDaProposta.jsx`). Substituiu o card "Validade e contato" (o Cliente ocupa a
    largura toda) e tirou a garantia e o vendedor da aba "Observações para o cliente"; a lista de usuários do Rise como
    vendedor saiu. **Proposta nova nasce com garantia "90 dias", vendedor "Andrea", próximo contato em 10 dias** e validade
    de 15 (`criarProposta`; até ali a garantia padrão era "Garantia de 90 dias contra defeito de fabricação.").
  - **Card "Notas e anexos"** (o bloco de abas de baixo virou um card, migration `20261117c`): abas Dados para NF (OC e
    Observações da NF), Observações para a proposta, Observações internas, Anexos e Contatos (o histórico do Registrar
    contato, que ficou no fim). Anexos em duas listas pelo `AnexoDaProposta.tipo`: **OC do cliente** ("OC") e **Geral**
    (conversas, e-mails, cotação; os anexos antigos viraram Geral), `AnexosDaProposta` em `JanelasDaProposta.jsx`. O Geral
    aceita também e-mail (.eml, .msg) e texto (.txt) (`prepararArquivo(..., { textos: true })`; .txt/.eml sem byte nulo,
    .msg pelo formato OLE e o nome), que baixam (`attachment`) em vez de abrir. A ficha do cliente segue sem texto.
  - **Os 4 cards** (Condições da proposta, Pagamento, Frete, Notas e anexos) numa grade 2 × 2 do mesmo tamanho
    (`lg:auto-rows-fr` + `h-full`; 637 × 305 px em tela de 1600 px).
  - **Mais ajustes de 17/11/2026** (migrations `20261117d`, `e` e `f`): colunas **Código** (sempre o do Rise; digitar busca e
    troca o produto, `CampoDoProduto modo="codigo"`) e **Marca / Modelo** ("Marca:" e embaixo "Modelo:"); a lixeira foi para
    baixo da foto e o "i" de estoque para a célula da Qtd. (na última coluna sumiam na rolagem lateral; a tabela tem 1440 px
    e rola de lado em tela menor); a lista da busca abre fixa no `<body>` (dentro da tabela ficava cortada). **"+ Link de
    compra"** do item (`linkDeCompra`, só http(s), só no Rise). **Garantia curta** (`garantiaCurta` em `regras.js`: o
    padrão aplica só "90 dias"; a migration `e` trocou o texto longo nos padrões e nas propostas). Botões do frete na tela
    "CIF" e "FOB (Cliente paga)" (`ROTULO_DO_FRETE`; o PDF segue com `TEXTO_DO_FRETE`). A aba Contatos saiu do "Notas e
    anexos" (o Registrar contato continua gravando). **Frete diluído visível no editor**: embaixo do Unitário "c/ frete R$ X",
    o Total do item com o frete e os Totais com "Subtotal (com frete)"; o preço digitado continua sem o frete. **Entrada em
    R$ ou %** (`entradaTipo`, `entradaValor`; trocar converte o digitado; `valoresDoPagamento` e `textoDoPagamento` seguem o
    tipo; a condição com "% de entrada" volta para %). Folga de 45vh no fim da página, para o Frete chegar ao meio da tela.
  - **Tabela de itens sem rolagem lateral** (último ajuste de 17/11/2026, substitui o desenho acima): colunas Foto, Produto,
    Código, Qtd., Un. (só a sigla; o significado no `title`), Preço de lista (era "Unitário"), Desc. %, Total, Prazo, Lucro
    (R$ só de leitura com a % embaixo; o custo vem do Rise e aparece no mouse; não se edita mais o custo na tabela) e, no
    fim, o estoque (caixas empilhadas do lucide `Boxes`, como o ícone do Bling; verde atende, vermelho falta) em cima da
    lixeira. `table-fixed` sem largura mínima: o Produto fica com o resto (391 px em 1600 px). A coluna Marca / Modelo saiu;
    marca e modelo vêm do Rise e só aparecem como campos dentro do Produto quando o padrão exige (SENAI).
  - **Prazo para todos os itens** (17/11/2026, "igual foi feito na seção de compras"): com 2 itens ou mais, a linha "Todos os
    itens" em cima da coluna Prazo (Pronta entrega / Dias úteis e os dias; "Vários" quando diferem) muda todas as linhas,
    que seguem editáveis uma a uma. As larguras da tabela moram num `<colgroup>`: com `table-fixed` o navegador mede pela
    1ª linha, e a "Todos os itens" (colSpan) espremia o Produto. O "Prazo de entrega (dias)" saiu do card Frete (a coluna
    `prazoTransporteDias` fica no banco, sem uso; o PDF já não mostrava os dias desde c88c8ba). Os campos abertos do item
    têm o nome em cima ("Descrição do cliente (sai no PDF)", "Fator", "Observação (sai no PDF)", "Link de compra (só no
    Rise)") e os botões "+" ficam embaixo deles.
  - **Coluna "Preço" com o frete diluído** (17/11/2026; era "Preço de lista"): com o frete diluído o campo mostra o preço com
    frete (fundo verde e "com frete diluído" embaixo); clicar para editar mostra e grava o preço SEM o frete ("preço sem o
    frete"), e volta ao sair. **O preço com frete é em centavos** (`itensComFreteDiluido`; era 4 casas, "R$ 41,888") e o
    total da proposta é a soma das linhas (`totaisDaProposta({ freteDiluido })`): o frete embutido pode diferir uns centavos do
    digitado (30 viram 30,01 no teste), mas tela, PDF e pedido do Bling fecham iguais.
  - **Custo do item sem cadastro e histórico de contatos** (17/11/2026, recomendação aceita pelo dono): o item sem produto no
    Rise ganhou o campo Custo na coluna Lucro (o do Rise segue só leitura), senão o lucro dele e o da proposta ficavam em
    branco; e a janela "Registrar contato" mostra os contatos anteriores (o mais novo primeiro), já que a aba Contatos saiu.
  - **"Prazo de entrega" da faixa do PDF com prazos diferentes** (17/11/2026, Opção 2 do dono): "Varia por item" e embaixo
    "Veja a coluna Prazo" (`prazoDaFaixa` em `regras.js`); com todos iguais, o prazo deles. Até ali mostrava o maior. O card
    Totais da tela segue com o maior (`prazoGeral`).
  - **Melhorias 1 a 8 do PDF aprovadas em 17/11/2026** (a 6, dados bancários, já existia: a coluna aparece quando os dados
    estão em Dados da empresa): validade com a data embaixo ("15 dias / até 02/12/2026"); método de envio sem "A combinar"
    quando não há transportadora; coluna Prazo só com prazos diferentes; "O mesmo do cliente" quando a entrega é o endereço
    do cliente; CEP da 4hobby numa linha própria (o `paraFonteDoPdf` normaliza com NFKC e troca o espaço que não quebra por
    espaço comum, então não dá para segurar a quebra assim); condição em dias com "após a emissão da nota fiscal"
    (`textoDoPagamento`, vale também no resumo da tela); "Total" sem "(R$)"; e as áreas da empresa e do cliente com a mesma
    fonte (títulos 10,5, nomes 9,5 e dados 8,5; a da empresa era 7,8).
  - **Caixas "4hobby" e "Cliente" no PDF** (17/11/2026, sugestão aprovada pelo dono): cada área numa caixa com faixa de
    título cinza (o estilo da faixa de condições), no lugar da linha fina; colunas da caixa 4hobby em 37/33/30%; o nome
    no cabeçalho virou "4hobby Indústria e Comércio" (sem "Importação", para caber numa linha).
  - **Mais ajustes do PDF em 17/11/2026:** as caixas se chamam "Dados da 4hobby" e "Dados do cliente" (sem os títulos repetidos
    dentro); o A/C saiu da caixa do cliente e fica embaixo de "PROPOSTA COMERCIAL"; "Condições de pagamento" em duas linhas,
    "7 dias após emissão da NF" e "Método: Transferência" (`textoDoPagamento({ formaNaLinhaDeBaixo })`; a faixa com larguras
    medidas no pdfkit, `PESOS_DA_FAIXA` 102/152/83/81/55/50); "CNPJ:", "CPF:", "IE:" e "CEP:" com dois pontos; a coluna
    "Código 4hobby" e o item sem código com "—" centralizado. No mesmo dia o A/C virou **"Aos cuidados de:"** (rótulo em negrito,
    nome normal) e foi para **logo abaixo do logo**, à esquerda (`contatoDoCliente` em `conteudo.js`; o link público segue
    com ele na área do cliente). Depois, em evidência ("o cliente deve bater o olho e saber para quem é"): 12 pt, o nome em
    negrito azul, e 12 pt de espaço em cima (até o logo) e embaixo (até a caixa "Dados da 4hobby").
  - **Tela igual ao PDF (17/11/2026):** no card Cliente do editor, "Aos cuidados de:" fica no topo com o campo do contato ao
    lado (`CartaoCliente.jsx`; a coluna "A/C" saiu); o endereço da tela usa as mesmas linhas do PDF ("CNPJ:", "CEP:") e a
    entrega igual ao endereço do cliente mostra "O mesmo do cliente" (`entregaParaMostrar` em `conteudo.js`, usada pelo PDF,
    pelo link e pela tela).
- **Assinatura digital do PDF (17/11/2026, SEM deploy; spec `docs/superpowers/specs/2026-11-17-assinatura-digital-proposta-design.md`):**
  um cliente pediu a proposta "assinada digitalmente (certificado com token ou Gov.br)"; o dono escolheu o **e-CNPJ A1 da
  4hobby**, **só nas propostas marcadas** e **assinando na hora** (Opção 1).
  - **Certificado:** Configurações › Dados da empresa › "Certificado digital" (só o Administrador; `CertificadoDigital.jsx`,
    `acoes-certificado.js`): envia o `.pfx`/`.p12` (até 50 KB) e a senha; a `Conexao` CERTIFICADO_DIGITAL guarda os dois
    cifrados (`src/lib/propostas/certificado.js`; `contaExterna` = "RAZÃO|cnpj", `expiraEm` = validade). Senha errada, sem
    chave ou vencido é recusado. A Saúde do Rise avisa 30 dias antes de vencer (`avaliarCertificado`). **O banco do PC não
    sobe: na VPS o certificado é enviado de novo pela tela de lá.**
  - **Proposta:** chave "Assinar digitalmente" no card "Condições da proposta" (coluna `assinarDigitalmente`, migration
    `20261117g_assinatura_digital`); sem certificado fica desligada com o motivo no `title`; marcada com o certificado
    vencido mostra o aviso âmbar. O MCP não lê a marca.
  - **PDF:** `pdfParaEnviar` (`src/lib/propostas/pdfParaEnviar.js`) gera com o selo verde no fim ("Documento assinado
    digitalmente", razão social, CNPJ, data de Brasília, "Verifique em validar.iti.gov.br") e assina; qualquer falha devolve o
    PDF de sempre, sem selo. A rota do Rise (`/api/propostas/N/pdf`) usa ele (nome do arquivo com "-assinada").
  - **Assinatura** (`src/lib/propostas/assinatura.js`): `@signpdf/placeholder-plain` põe o espaço no PDF pronto (o
    `placeholder-pdfkit` exige pdfkit < 0.16) e o CMS é montado à mão com o `node-forge` (PAdES `ETSI.CAdES.detached` com
    signing-certificate-v2, que o `P12Signer` não grava); a hora vai no /M. Conferido com `openssl cms -verify`. O motivo
    da assinatura é só ASCII ("Proposta comercial 2026"). Senha com acento funciona (o forge usa BMPString, como o Windows).
  - **Link público:** a proposta marcada ganha "Baixar PDF assinado" (`/p/proposta/<chave>/pdf`, 404 nas outras); o
    Caddyfile aceita `^/p/proposta/[A-Za-z0-9_-]{43}(/pdf)?$` e o guarda do `teste:acessos` reconhece
    `propostaPelaChavePublica(`.
  - **Medido com o certificado real (17/11/2026):** o dono enviou o A1 da 4hobby no Rise do PC, assinou a proposta 2026 e o
    **validar.iti.gov.br aprovou** o PDF, sem a política ICP-Brasil (sigPolicyId) no CMS.
  - **Padrão que já assina** (pedido do dono em 17/11/2026, padrão FUNPEC; migration `20261117h_padrao_assinar_digitalmente`):
    `PadraoDeProposta.assinarDigitalmente`, caixa "Assinar digitalmente as propostas" na janela do padrão e coluna
    "Assinatura" na lista de Padrões. `camposDoPadrao` só LIGA a marca da proposta (escolher o padrão ou ligar o cliente
    com ele); padrão sem a marca não desmarca, como os outros campos vazios do padrão. Na VPS o padrão FUNPEC fica sem a
    marca até o dono marcar na tela (o dono pediu para não mexer nos dados).
- **"Data da proposta" no dia de Brasília** (17/11/2026): o PDF e o link mostravam o dia da última alteração em UTC, e a
  proposta salva depois das 21h saía com o dia seguinte (a 2031 da FUNPEC, salva às 21h, mostrou 18/11). `dataDaProposta`
  em `conteudo.js` usa `hojeEmSaoPaulo`, e o `validadeEmDias` conta a partir dela.
- **Foto do item avulso** (pedido do dono em 13/11/2026, na proposta da Fundação Coppetec: itens comprados no ML só para o
  cliente): no editor, a caixa da foto do avulso é um botão (ícone de imagem) que envia JPG/PNG/WebP na hora para
  `dados/propostas/<propostaId>/fotos/<32 hex>.jpg` (`gravarFotoDoItem`, reduzida a 600 px sobre branco); o "x" tira. O
  item guarda o nome na coluna `foto` só no Salvar, e o Salvar só aceita nome que existe na pasta DESTA proposta
  (`fotosDaProposta`). A tela lê pela rota `/api/propostas/<numero>/fotos/<nome>` (acesso `tela.propostas` ver); o PDF e o
  link público leem o arquivo direto (`fotoDoItem` em `pdf.js`). Item com produto continua com a foto do cadastro.
- **Cotação anexada** (`lib/propostas/arquivos.js`): PDF, imagem ou planilha conferidos pelos bytes, até 20 MB, em
  `dados/propostas/<id>/cotacao/`; download em `/api/propostas/anexos/<id>`.
- **Pedido de venda no Bling** (`lib/propostas/pedidoDeVenda.js`), só na Aprovada: exige cliente cadastrado e todo item
  com produto que tenha `blingId` (avulso recusa com o motivo); `POST /pedidos/vendas` com contato, itens (desconto do
  item em %), desconto geral em R$, frete (`fretePorConta` 0/1/9), OC em `numeroPedidoCompra`, obs. da NF em
  `observacoes` e pagamento/prazo/internas em `observacoesInternas`. **As parcelas não vão** (id da forma é da conta e a
  soma teria de bater). Marca "em envio" antes do POST (clique duplo não duplica). **O corpo nunca foi medido no Bling
  real: o 1º envio é no ZZ-TESTE-BLING, com o OK do dono.** O pedido volta sozinho para Vendas pela leitura de 5 min.
- **MCP** (só leitura): `listarPropostasParaCliente` e `lerPropostaParaCliente`, com `tela.propostas`; custo só com
  `dado.custo`; do cliente só o nome (nunca documento, telefone, e-mail ou endereço, como nos pedidos de venda).
- **(SUBSTITUÍDO em 24/11/2026 pelas Condições comerciais do cliente, logo abaixo: a tabela, a tela e o seletor dos padrões
  saíram.)** Padrões de proposta por tipo de cliente (pedido do dono em 13/11/2026, na cotação do SENAI São Bernardo do Campo: "um
  padrão para o Senai ... para Instituto Federal ... e o padrão para cliente comum"; commit 08e0dfb, migration `20261113b`,
  aditiva). `PadraoDeProposta` (nome, validade em dias, forma e texto do pagamento, frete, garantia, observações, **exige
  marca/modelo** e as **exigências** do cliente, uma por linha), tela `/propostas/padroes` (botão "Padrões" na lista, mesmo
  acesso `tela.propostas`; padrão em uso por cliente não sai, só desativa). `Cliente.padraoPropostaId` (aba Dados adicionais
  do cliente): ligar o cliente à proposta aplica o padrão dele se a proposta ainda não tem um; o select "Padrão do cliente"
  no editor aplica na hora (`camposDoPadrao` em `regras.js`: validade = hoje + dias, pagamento, frete, garantia, observações;
  campo vazio do padrão não apaga). As exigências aparecem num quadro âmbar no editor e **nunca vão ao PDF**. O item ganhou
  **marca e modelo** (copiados do produto, editáveis): coluna "Marca / Modelo" no PDF **só quando o padrão exige** (regra do dono em 17/11/2026, na 2032: "apenas quando o cliente solicitar"; até ali saía também quando algum item tinha marca),
  e o "Gerar PDF" trava com item sem marca ou modelo quando o padrão exige. A coluna "Cód. cliente" some sem código.
  **Faturamento mínimo** em Dados da empresa (`faturamentoMinimo`, R$ 50,00 pela migration, dono: "Nosso faturamento mínimo
  é R$50"): bloco "Faturamento mínimo" ("Valor para faturamento mínimo: R$ 50,00") **só na proposta com padrão personalizado** (SENAI); cliente comum, sem padrão, não vê (dono em 13/11/2026). A migration semeia os
  padrões **SENAI** (30 dias, transferência, "depósito bancário, 15 dias da entrega, excluindo 10, 20 e 30", CIF, marca e
  modelo, as 15 instruções do e-mail) e **Cliente comum**; o de Instituto Federal o dono cria quando tiver as regras.
- **Condições comerciais no cadastro do cliente** (24/11/2026, dono: "cada cliente muda mesmo sendo SENAI ... os dados devem
  ficar no cadastro do cliente junto com suas peculiaridades"; desenho e plano `2026-11-24-condicoes-comerciais-do-cliente`,
  commits 94a29293..). Aba **"Condições"** do cliente (`CondicoesComerciais.jsx`): Proposta (validade em dias, condição,
  forma e texto do pagamento, frete e "diluir", transportadora, garantia, A/C, caixas Marca/Modelo no PDF, Assinar
  digitalmente e Faturamento mínimo no PDF, observações do PDF e exigências só da tela), Faturamento (e-mails da NF e
  observação padrão da NF), Entrega (e-mails do rastreio) e Portal de compras (link, usuário, senha, observação). Colunas
  `proposta*`, `notaFiscalObservacao`, `emailsRastreio`, `portal*` no `Cliente`; **Contribuinte de ICMS** (`indicadorIe`,
  igual ao do Bling: 1, 2, 9) no lugar da caixa "IE isenta" (o `ieIsento` segue gravado por ele). A barra de abas do
  cliente é `compacta` (px-3): com 7 abas ela rolava em 1366 px.
  - **Ligar o cliente aplica as condições** (`camposAoLigarCliente` em `regras.js`, a MESMA regra na tela e no
    `salvarProposta`): pela busca, pelo CPF/CNPJ digitado ao sair do campo (`clientePeloDocumentoAcao`, só no Rise), no
    Salvar e nos scripts. Aplica uma vez por cliente (`PropostaParaCliente.condicoesDoClienteId`); depois os campos são
    editáveis e o Salvar seguinte não desfaz (a tela sempre manda o marcador; o script que não manda vale o gravado).
    Cliente sem condições (só transportadora/condição não contam) não mexe; trocar de um cliente com condições para um sem
    volta a `CONDICOES_GERAIS` (15 dias, A combinar, 90 dias). Selo "Condições do cadastro" no editor; as exigências vêm
    do cliente, ao vivo. O PDF lê as caixas da PROPOSTA (`mostrarMarcaModelo`, `mostrarFaturamentoMinimo`), e as
    propostas de antes guardaram o que o padrão mostrava (migrations `20261124_condicoes_do_cliente` e
    `20261124b_sem_padroes_de_proposta`, no mesmo deploy).
  - **Senha do portal** (Opção 1 do dono: cifrada no Rise): `Cliente.portalSenhaCifrada` com o `cifrar` de
    `src/lib/crypto.js` (uma por cliente, por isso não mora na `Conexao`, que é uma por serviço). Nunca vai à tela, ao
    MCP, ao PDF nem ao Histórico; "Mostrar" (`senhaDoPortalAcao`: `tela.cadastros.clientes` editar + `dado.pessoalDoCliente`
    ver) decifra e mostra por 30 s, e a vista e a troca ficam no Histórico (`cliente.portal.verSenha`/`trocarSenha`/
    `apagarSenha`, sem o valor). Cifra de outra chave dá aviso, não erro. Portal, rastreio e obs. da NF são dado pessoal.
  - **Bling:** o contato novo leva `indicadorIe` e `emailNotaFiscal` (e-mails juntos por ","); o que já existe é lido e
    devolvido INTEIRO com os dois campos (`atualizarFiscalDoContatoNoBling`; o PUT do Bling substitui o contato) quando o
    Salvar do cliente os muda. **Nunca medido num contato real:** o 1º envio é num contato ZZ com o OK do dono, e o
    separador de vários e-mails ainda não foi conferido.
  - **Rastreio:** o aviso de envio vai aos `emailsRastreio` do cliente antes do e-mail do comprador (`destinatarioDoPedido`).
- **Ficha cadastral do cliente** (mesmo pedido: "criar o campo no cadastro do cliente para fazer o upload da ficha
  cadastral"): `ArquivoDoCliente` (tipo FICHA_CADASTRAL ou OUTRO) em `dados/clientes/<clienteId>/`, conferido pelos bytes
  (`prepararArquivo`, o mesmo da cotação anexada), enviado na hora no cadastro do cliente (aba Dados adicionais, só na
  edição), download em `/api/clientes/arquivos/<id>` com `tela.cadastros.clientes` + `dado.pessoalDoCliente` (a ficha traz
  dado pessoal); excluir o cliente apaga a pasta. Testes no `teste:propostas` (123).
- **Fase 2 (não feita):** duplicar e revisões, aviso no Telegram no dia do contato e buscar dados pelo CNPJ.

## Peças próprias e ordem de produção (26/10/2026)

Pedido do dono (prints da aba Fornecedores / Concorrentes e da dica de estoque do Bling): produto que ele mesmo monta ganha a
lista de peças próprias e a produção em duas etapas. **Na tela o botão e as mensagens se chamam "Lista personalizada"** (nome pedido pelo dono em 27/10/2026); o código
continua `pecasProprias`. **Adicionar item** cria uma linha vazia com uma lupa no fim do nome: a lupa (ou o Enter) busca o produto do Rise, com
a miniatura, e o escolhido toma o lugar da linha; sem a lupa a linha fica como item manual, com o custo digitado. Só a ÚLTIMA linha tem a lupa: ao
adicionar outra, a de cima fica como item manual. A quantidade segue a unidade do produto (27/10/2026): UN e KIT de 1 em 1,
MT e HR (e o item manual) com até 2 casas; o servidor confere no Salvar (`casasDaUnidade`, `quantidadeCabe`). A linha
ainda vazia não vai no Salvar. O Produzir desabilitado diz o motivo na bolha "i" do canto (lista vazia ou não salva; 27/10/2026). Coluna **Fornecedor** e **Código** (27/10/2026): no produto do Rise, o fornecedor padrão (ou o rascunho do Bling) e o SKU, só
leitura; no item manual, campos digitados (`codigoManual`, `fornecedorManual`, migrations `20261027_pecas_codigo_fornecedor` e
`20261027b_pecas_foto_manual`). **Foto do item manual:** o botão da câmera na coluna Foto envia a imagem na hora
(`enviarFotoDaPecaManualAcao`), o sharp a confere pelos bytes e a regrava como JPEG de até 600 px em `dados/pecas-manuais/`
(`fotosManuais.js`, nome de 32 hex que o Salvar confere), servida por `/api/producao/foto-manual/<nome>` só com o cadastro em ver;
a linha só passa a citá-la no Salvar (foto enviada e não salva fica órfã na pasta, sem limpeza). A ordem copia o fornecedor da peça
(`ItemDaOrdemDeProducao.fornecedor`) e o código manual vira o `sku` do item. Spec `docs/superpowers/specs/2026-10-26-producao-pecas-proprias-design.md`,
plano `docs/superpowers/plans/2026-10-26-producao-pecas-proprias.md` (inline). **Pronto e testado no PC, SEM DEPLOY** (migration
`20261026c_producao_pecas_proprias`, só aditiva).

- **Decisões do dono:** Opção 3 (custo + baixa de estoque), abordagem A (ordem em 2 etapas: "Dar baixa nas peças" quando ele
  mandar, o produto final só entra no "Concluir"). Aprovou as propostas: cada peça é produto simples do Rise OU item manual (nome,
  custo, quantidade); o custo total vira o custo do produto; ícone de estoque como o do Bling; ordens no bloco Estoque; a ordem copia
  as peças do momento; baixa recusa inteira se faltar uma peça; o produto não aceita ENTRADA manual.
- **Decisões minhas (a conferir):** quantidade da peça com até 3 casas, total da ordem arredondado para cima; peça não precisa ser
  Conferida nem estar no Bling; fornecedores e concorrentes ficam GUARDADOS (escondidos) com o botão ligado; produto com peças
  próprias sai da lista do mínimo de Compras (as peças ficam); o custo das peças não vai ao Bling; sem cascata de produção; peça sem
  mínimo só fica vermelha (zero) ou verde.
- **Banco:** `Produto.pecasProprias`; `PecaPropriaDoProduto` (componente Restrict, Cascade no produto); `OrdemDeProducao` (OP-0001,
  número sob `pg_advisory_xact_lock`, produto Restrict) e `ItemDaOrdemDeProducao` (cópia: sku, descrição, custo, quantidade por
  unidade e total, os ids dos movimentos de saída e de devolução).
- **Onde mora:** `src/lib/producao/` (`regras.js` puro; `pecas.js` leitura, busca, `prepararPecasDoCadastro`, `gravarPecasProprias`,
  `recalcularCustoDosProdutosQueUsam`; `banco.js` a ordem). Tela: `PecasProprias.jsx` e `IconeDeEstoque.jsx` (`components/produtos/`),
  `components/producao/` (ordem, Produzir, selo), `src/app/estoque/producao/` (lista, ordem, ações). Acessos: `tela.estoque.producao`
  (editar = criar ordem) e `acao.producao.movimentar` (baixa, concluir, cancelar, reenviar).
- **Custo:** com as peças ligadas, `Produto.custo` é o total das peças, gravado no Salvar (nulo se alguma peça não tem custo: nunca
  soma parcial); `custoDoProduto` devolve a origem "peças próprias" e não cai no fornecedor; `recalcularCusto` (fornecedor padrão) não
  sobrescreve. O Salvar de uma peça recalcula quem a usa (SQL cru, sem subir o `atualizadoEm`). **A varredura que muda o custo de uma
  peça NÃO recalcula** o produto montado: só no próximo Salvar da peça ou do produto.
- **Trava:** `ajustarEstoqueNaTransacao` recusa ENTRADA em produto com peças próprias ("A entrada deste produto vem da ordem de
  produção."), a menos que venha da ordem (`ordemDeProducao: true`). Saída e balanço continuam. Motivos novos: "Produção" e "Produção
  cancelada".
- **Ordem:** a ordem é travada (`FOR UPDATE`) e as peças também, em ordem de id; recusa no meio é `throw` (desfaz tudo); o Bling recebe
  depois do commit pelo `enviarAjustesDeEstoque`, e o que ele recusa vira aviso âmbar com "Reenviar ao Bling" (o ajuste fica pendente,
  com o "!" do Bling). Kit que usa a peça é recalculado na mesma transação.
- **Visto na tela (PC, produto de teste apagado depois):** ligar, buscar, item manual, custo total, dica do estoque, Salvar, popup
  "Desligar peças próprias?", Produzir → OP-0001, baixa recusada por falta, baixa com o aviso do Bling travado, Concluir 1 de 2 (perda
  1), lista e cartão do Estoque. **Não visto:** o envio real ao Bling (só contra o falso); a escolha de depósito quando o Bling não tem
  padrão (o "Reenviar" usa o padrão).

## Servidor MCP (20/10/2026)

Mudança de rumo do Rise AI pedida pelo dono: a equipe (a Andrea primeiro) consulta o Rise pelo **claude.ai, no plano grátis**, ou
pelo **ChatGPT**, com um conector só e sem custo de API para o Rise. Plano: `docs/superpowers/plans/2026-10-20-mcp-rise-e-rumo-do-rise-ai.md`
(as respostas do dono às 7 dúvidas estão nele); decisões da execução, o que custa se estiverem erradas e o que não foi visto num
servidor real: `docs/superpowers/plans/2026-10-20-mcp-rise-e-rumo-do-rise-ai-decisoes.md`. **Pronto e testado no PC, SEM DEPLOY.**

- **O endereço:** `https://rise.4hobby.com.br/mcp` (a rota é `/mcp`, não `/api/mcp`). Ferramentas só de leitura, as mesmas do
  Rise AI: `buscarProdutos`, `consultarProduto`, `consultarEstoque`, `consultarPreco`, `compararProdutos`, `buscarProdutosSimilares`,
  `buscarConhecimento`, mais as só do MCP: `buscarNoMercado`, `filtrarProdutos`, `anunciosDoProduto`, `historicoDePreco`,
  `listarFornecedores`, `listarConcorrentes`, `listarTransportadoras`, `listarMarcas`, `listarClientes` e `anotarDuvida` (17 no total).
  Desde 21/10/2026 há também as cinco da **proposta de produto** (`lerParaProposta`, `baixarCandidatas`, `folhaDeContato`,
  `gravarSecao`, `lerProposta`; ver "Preencher produto pelo servidor"), que escrevem só na proposta.
  **Fora:** `pesquisarNaInternet` e qualquer escrita de dado. **O `/mcp` nunca chama provedor de IA.**
- **`buscarNoMercado`** (pedido do dono em 20/10/2026, depois do primeiro teste real: o R13-507 não estava no catálogo e o MCP não
  via os 60 anúncios dele na coleta): pesquisa os produtos COLETADOS de fornecedores e concorrentes pela mesma busca do Scraper
  (`listarProdutos`: todas as palavras, como trecho, com o índice de trigramas; "vermelh" acha vermelho e vermelha, e "r13-507" não
  acha "R 13-507", o que a descrição da ferramenta manda tentar). Mora em `src/lib/mcp/mercado.js` e existe **só no MCP** (fora do
  catálogo do Rise AI, como o `anotarDuvida`: o perfil do WhatsApp nunca a vê). Fornecedores só com `dado.custo`, concorrentes só
  com `dado.concorrentes` (o lado sem acesso vem "[restrito]"; sem os dois, recusa sem ler o banco). Preço: no concorrente o NORMAL
  (o promocional só informa); no fornecedor o que se paga (`precoQueSePaga` = com impostos quando a lista traz, senão o normal).
  Cada lado vem do menor para o maior, com `menorFornecedor` e `menorConcorrente`, a fonte e quando foi visto. Medido no PC: ~0,5 s.
- **Os dados principais do Rise** (pedido do dono em 20/10/2026, "quero ter acesso aos principais dados do Rise" e "todas as opções
  de Cadastros"), todas só de leitura e só no MCP (`SO_DO_MCP` em `servidor.js`):
  - `src/lib/mcp/catalogo.js`: **`filtrarProdutos`** (o catálogo por situação, os filtros valendo juntos: semEstoque, abaixoDoMinimo,
    semAnuncioML, semAnuncioLI, semBling, naoConferidos, semFoto, kits, inativos; com o total), **`anunciosDoProduto`** (ML com
    Clássico/Premium, preço, situação e link; Loja Integrada; Bling vinculado e se o Rise está diferente, pelo mesmo
    `iconeBlingDoProduto` da lista) e **`historicoDePreco`** (pelo SKU: a foto mensal e a série de `PrecoHistorico` de cada concorrente
    ligado; pela fonte e o código: a série de um produto coletado).
  - `src/lib/mcp/cadastros.js`: **`listarFornecedores`** (só `dado.custo`), **`listarConcorrentes`** (só `dado.concorrentes`),
    **`listarTransportadoras`**, **`listarMarcas`** e **`listarClientes`**. Do cliente, nome, tipo, cidade e transportadora vão para
    todos; documento, telefones, e-mails, endereço, contatos e observações só com `dado.pessoalDoCliente` (sem ele, "[restrito]", e a
    busca não olha documento nem contato, para não confirmar que um CPF existe). **Decisão do dono:** dar os clientes ao MCP sabendo
    que esses dados vão para a nuvem do Claude ou do ChatGPT de quem pergunta.
  - Estoque exato só com `dado.estoqueExato` (sem ele, a faixa; e o filtro abaixoDoMinimo é recusado). Medido no PC: 4 a 470 ms.
- **As horas saem no horário de Brasília** (pedido do dono em 20/10/2026: o claude.ai mostrava "21:51" para uma leitura de estoque
  das 18:51, porque recebia UTC). `src/lib/mcp/horario.js` (`horasDeBrasilia`, pura) troca toda hora UTC (texto `...Z` ou `Date`) do
  resultado de qualquer ferramenta pela de São Paulo com o fuso escrito (`2026-10-20T18:51:02-03:00`), na `resposta` do
  `servidor.js`, e as instruções dizem para mostrar como veio. Data sem hora fica como está. **Só no MCP:** as telas e o WhatsApp
  seguem com UTC.
- **"Sempre salvar o histórico"** (pedido do dono em 20/10/2026: o claude.ai da Andrea consultou 5 vezes e nunca chamou o
  `anotarDuvida`; as INSTRUÇÕES do servidor não bastam). Três partes:
  - **Lembrete:** toda resposta de consulta traz um segundo texto ("quando terminar, chame anotarDuvida...") e a descrição de cada
    ferramenta de consulta termina lembrando o mesmo (`LEMBRETE`/`NA_DESCRICAO` em `servidor.js`). O modelo sempre lê o resultado.
  - **Aba Consultas na Revisão do dia** (`src/lib/mcp/consultas.js`, `ConsultasDoDia.jsx`): o registro `ChamadaMcp` do dia por
    pessoa e cliente, com o que foi pesquisado (`resumoDaChamada`) e se ficou **anotada** (a regra do `chamadasRecentes`: a anotação
    cobre as consultas desde a anterior, até 30 min antes dela). **A garantia de verdade:** o Rise só recebe a pergunta e a resposta
    quando o modelo anota; a consulta, sempre.
  - **Conexões da equipe** na aba Conexões, só para o Administrador (`tela.configuracoes.usuarios` editar): as conexões das outras
    pessoas com o login, e o Desconectar delas (`conexoesDaEquipe`, `desconectarDaEquipe`, `desconectarDaEquipeAcao`).
- **Onde mora:** `src/lib/mcp/` (`oauth.js`: as regras puras do OAuth, Host e Origin; `oauthBanco.js`: clientes, códigos, tokens,
  rotação, revogação por família e conexões; `portao.js`: `exigirTokenMcp`; `autorizacao.js`: a tela Autorizar; `servidor.js`: o
  `McpServer` e as ferramentas; `registro.js`: `ChamadaMcp`; `anotacoes.js`: `anotarDuvida`; `conexoes.js`: a aba Conexões). Rotas
  `src/app/mcp/route.js` (só POST), `src/app/mcp/oauth/register` e `token`, a tela `src/app/mcp/oauth/authorize/` e os metadados em
  `src/app/.well-known/`. Banco: migration `20261020_mcp_rise` (aditiva: `ClienteMcp`, `CodigoMcp`, `TokenMcp`, `ChamadaMcp`,
  `enum CanalIA` e `ConversaIA.canal`). Teste: `npm run teste:mcp`.
- **SDK `@modelcontextprotocol/server` 2.3.1, sem `mcp-handler`**, sem estado: a revisão 2026-07-28 do protocolo (o SDK não a
  exporta; mandar a `LATEST_PROTOCOL_VERSION` dele, que é a última da era antiga, dá 400) e os clientes de 2025 pelo `initialize`.
  GET, DELETE, PUT e PATCH dão 405. Modo de resposta "auto" (o "json" imprime um aviso a cada handler).
- **OAuth 2.1 com o Rise como servidor de autorização:** só registro dinâmico (DCR), cliente público, PKCE S256, `resource` (RFC
  8707) e `iss` (RFC 9207). **Lista FECHADA de retorno:** `https://claude.ai/api/mcp/auth_callback`,
  `https://chatgpt.com/connector_platform_oauth_redirect`, `https://chatgpt.com/connector/oauth/<id>` e `localhost`/`127.0.0.1`
  `/callback` em qualquer porta (Claude Code). Código de uso único (reusar derruba a família), acesso de 1 h, renovação de 30 dias
  com rotação (renovação reusada derruba a família; renovar invalida também o acesso antigo). **Todo segredo fica só como hash
  SHA-256 no banco**; o texto existe só na resposta que o entrega.
- **Cada pessoa entra com o login dela.** A tela "Autorizar" (`/mcp/oauth/authorize`) fica ATRÁS do Tinyauth e exige
  `riseAi.chat` em editar; o token leva o login, e a cada chamada o portão monta a sessão de Acessos dele (`permissoesDoLogin`):
  perfil `admin` com o `pode()` do login. **O MCP confere só os `dado.*`** (custo, margem, fornecedores, concorrentes, financeiro),
  não as telas. Usuário desativado, sem `riseAi.chat` editar ou token revogado cai no pedido seguinte (401 ou 403); erro de banco
  no portão é 503 com `Retry-After` (um 401 faria o Claude pedir o login de novo).
- **Caddy:** o matcher `@mcp` (os caminhos EXATOS `/mcp`, `/mcp/oauth/token`, `/mcp/oauth/register` e os dois `/.well-known`) vai
  direto ao app, sem `forward_auth` e sem o `X-Rise-Borda`, antes do `handle` com login. O resto de `/mcp/*` (a tela Autorizar)
  continua atrás do login. O app confere o Host (421, contra DNS rebinding) e recusa Origin de outro site (403).
- **Toda chamada fica registrada** em `ChamadaMcp` (quem, cliente, ferramenta, argumentos mascarados e cortados em 2.000
  caracteres, ok ou erro, duração). Argumento que o zod do SDK recusa não chega ao registro.
- **`anotarDuvida`** (decisão A, opção 1): as instruções do servidor pedem ao modelo que a chame no fim de cada resposta; o
  registro de toda chamada é a garantia. Grava na conversa "Dúvidas pelo Claude · dd/mm" (canal MCP, uma por pessoa, cliente e
  dia de São Paulo): a pergunta mascarada (telefone, e-mail, CPF), a resposta com provedor `mcp`, o cliente no `modelo`, custo 0 e
  as consultas dos últimos 30 minutos. **Arquivos só como o texto que o modelo extraiu** (decisão B, opção 1), até 5 de 20.000
  caracteres; nunca os bytes. A Revisão do dia mostra o chip "pelo Claude", o selo verde "conta própria" e o anexo expansível.
- **Aba Conexões** (`/rise-ai`, `Conexoes.jsx`): o endereço com "Copiar endereço", os passos na bolha "i" e as conexões vivas da
  própria pessoa (cliente, conectado em, vale até) com Desconectar atrás de confirmação. O id `riseAi.chat` ficou (trocar apagaria a
  permissão em silêncio); o rótulo virou "Rise AI › Acesso pelo Claude e ChatGPT".

**Para pôr no ar (só com o "sobe"):** deploy normal pelo cartão "Atualizar a VPS" (leva junto as migrations pendentes das outras
frentes, com backup antes; o deploy valida e recarrega o `Caddyfile`). Conferir de fora: `GET
/.well-known/oauth-protected-resource/mcp` devolve o JSON e `POST /mcp` sem token dá 401 com `WWW-Authenticate`. Antes da Andrea
(passos do dono): o usuário dela no Tinyauth; o usuário `andrea` no Rise com a função Atendimento; e tirar da Atendimento custo,
margem, concorrentes e financeiro.

**Roteiro do dono (depois do deploy):** (1) claude.ai › Configurações › Conectores › Adicionar conector personalizado, colar
`https://rise.4hobby.com.br/mcp` e conectar: abre o login do Rise e a tela Autorizar; Autorizar volta ao claude.ai conectado. (2)
Perguntar o preço do 100101: a resposta traz o preço do Rise. (3) Rise AI › Revisão do dia: "Dúvidas pelo Claude · dd/mm" com a
pergunta e a resposta. (4) Rise AI › Conexões: a conexão aparece; Desconectar faz o Claude pedir a conexão de novo.

**Sincronizar com o Bling e com a Loja Integrada pelo MCP (10/11/2026, NO GITHUB, SEM deploy):** pedido do dono depois de a Andrea ver
o chat dela responder "nenhuma das ferramentas do Rise sincroniza com o Bling ou cadastra na Loja Integrada" ("pode criar"). O chat
só enxerga as ferramentas publicadas no `/mcp`; quem tem terminal (o Claude Code do dono) roda o código direto, e essa diferença não
é permissão. `sincronizarComBling` e `sincronizarComLojaIntegrada` (`src/lib/mcp/canais.js`) são as **únicas ferramentas do MCP que
escrevem em sistema de fora** (as outras leem ou gravam rascunho no Rise).
- **Mesmas bibliotecas dos ícones B e LI da lista de Produtos:** as travas de escrita (`BLING_ESCRITA`, `LI_ESCRITA` e as listas de
  códigos) e o `pode()` do login (`acao.produtos.sincronizarBling` e `acao.lojaIntegrada.sincronizar`) são os de lá. A ferramenta só
  faz a escolha que o operador faz a olho: fora do canal = cadastrar; cadastro parado numa etapa (`faltaNoCadastroLI` +
  `ofereceCompletar`) = completar; o resto = sincronizar. O resultado diz a `acao` (`cadastrou`, `completou`, `sincronizou`), o que
  foi enviado (`camposEnviados`, `etapas`) e devolve a `situacao` nova com o `proximoPasso`.
- **Regras:** só produto **Conferido**; a da Loja Integrada exige também o **Bling verde** (`exigirProdutoPronto`, o Bling vem antes);
  a do Bling **lê antes de escrever** (código repetido no Bling recusa sem tocar em nada); os ajustes de estoque pendentes vão junto
  (sem eles o Bling não fica verde); com 2 depósitos e nenhum padrão o estoque fica para a tela (`estoque.escolherDepositoNaTela`:
  o Claude não escolhe depósito).
- **Falha no meio:** volta `ok: false` com `aviso` de conferir o produto no Bling ou na loja antes de repetir (o canal pode ter
  gravado e a resposta se perdido), e a descrição manda o modelo NÃO tentar de novo; a chamada seguinte, depois da conferência,
  completa o que faltou. Recusa antes de escrever (sem acesso, não Conferido, Bling repetido) volta como erro.
- **`criarProduto` (10/11/2026, mesmo arquivo, pedido do dono "também crie ferramenta para permitir criar produto no Rise"):** cria um
  produto SIMPLES só com o básico (nome, e se vier, código, marca, modelo e unidade); nasce NÃO Conferido, sem preço, fotos nem
  fornecedor (o resto vem pela proposta de cadastro e pelo dono). Exige editar `tela.produtos.cadastro`. Sem `sku` usa o próximo livre
  da faixa 25xxxx (`proximoCodigoLivre`); com `sku`, valida como a tela (`skuValido`) e recusa o que já existe, sem diferenciar caixa.
  Marca e modelo em maiúsculas. Não cria kit nem escreve no Bling ou nas lojas.
- **Roteiro do ML v12** e motivos do próximo passo (`situacao.js`) citam as ferramentas e mandam chamá-las só quando a pessoa pedir.
- **Testes:** blocos novos no `teste:bling-sync` e no `teste:li-sync` (Bling e LI falsos, injetados por `contexto.mcp.clienteBling` e
  `clienteLI`) e o registro e o acesso no `teste:mcp`. **Não conferido de verdade:** nenhuma chamada real ao Bling nem à loja; o 1º uso
  da Andrea é o teste. Quem perde a ação (a função "Visibilidade Andrea", depois de 17/11/2026) volta a receber a recusa de antes.

## Acessos (lançamento 1, 12/10/2026)

Pedido do dono na fase 2 do Rise AI. Spec: `docs/superpowers/specs/2026-10-12-acessos-design.md` (revisão 2); plano (18 tarefas,
executado inline na `main`): `docs/superpowers/plans/2026-10-12-acessos-lancamento-1.md`; as decisões que tomei na execução e a
revisão final estão em `docs/superpowers/plans/2026-10-12-acessos-lancamento-1-decisoes.md`. **Pronto e testado, SEM DEPLOY.** O
lançamento 2 (o resto do Rise sob o invólucro, Painel e menu filtrados, tela em `ver`, "Ver como", Histórico) é o que dá login à
Andrea; o 3 é a permissão por campo.

**Onde mora cada parte**
- `src/lib/acessos/`: `recursos.js` (o catálogo, sem imports: uma tela de entrada por bloco do menu, sub-telas, cartões do Painel,
  ações, capacidades do Rise AI e os sete dados sensíveis; "Usuários e funções" não delegável), `resolucao.js` (o nível efetivo,
  puro), `sessao.js` (login da requisição, segredo de borda, quebra-vidro, PC simulado; puro), `servidor.js` (`sessaoDeAcessos`
  com `cache()` por requisição, `exigirAcesso`, `exigirAcessoNaPagina` = 404, `recusarRota` = 403 sem corpo, `executarComAcesso`),
  `involucro.js`, `semeadura.js`, `banco.js` (leitura e gravação com auditoria), `validacao.js` e `matriz.js`.
- Telas: `src/app/configuracoes/` (os cartões, `usuarios`, `usuarios/novo`, `usuarios/[id]`, `funcoes/nova`, `funcoes/[id]` e
  `acoes.js`) e `src/components/acessos/` (`UsuariosEFuncoes`, `FormularioFuncao`, `MatrizDePermissoes`, `SeletorDeNivel`,
  `FormularioUsuario`).
- Banco: migration `20261012_acessos` (só aditiva): `UsuarioRise`, `FuncaoRise`, `PermissaoDaFuncao`, `UsuarioFuncao`,
  `ExcecaoDoUsuario`, `AuditoriaDeAcesso` e `SemeaduraDeAcessos`.
- Teste: `npm run teste:acessos`, com o **guarda estático**: toda página, layout, rota e arquivo `"use server"` de `src/app` confere o
  acesso, salvo `SEM_RECURSO` (o layout raiz e o `/api/sair`) e `EXCECOES_DO_LANCAMENTO_1` (54 arquivos do resto do Rise). **A
  lista só encolhe** (o teste falha se um arquivo dela já conferir) e deve esvaziar no lançamento 2.

**Regras que custaram pensar**
- **Segredo de borda:** na VPS o `Remote-User` só vale com o `X-Rise-Borda` igual a `RISE_SEGREDO_DE_BORDA` (em tempo constante).
  O Caddy apaga o cabeçalho que vem de fora e o grava só no ramo com login; o contêiner `caddy` recebe só essa variável. **Sem ela
  ninguém entra**, e o `deploy-vps.sh` recusa subir sem ela (32+ caracteres) e recusa um `.env` com `RISE_SIMULAR_LOGIN`.
- **PC:** administrador por ambiente (sem `RISE_PRODUCAO`) e sem ler o banco, então abre mesmo com o Postgres fora do ar. O `next
  dev` passa a escutar só em `127.0.0.1` (`--hostname`; vale no próximo reinício). `RISE_SIMULAR_LOGIN=<login>` no `.env` do PC
  mostra o Rise como outra pessoa (o rodapé do menu diz "simulando <login>").
- **Quebra-vidro:** `RISE_AI_ADMINS` vale sempre. O login dali aparece com o selo "Administrador pelo .env" e, pela tela, não fica
  inativo, não perde a função fixa e não troca de login. A **semeadura** roda no `register()` do `instrumentation.js`, nos dois
  ambientes, e só cria o que falta: a função Administrador, a Atendimento **uma vez só** (marca em `SemeaduraDeAcessos`, para não
  renascer depois de excluída) e o usuário de cada login do `.env` que ainda não existe. `npm run acessos:admin -- <login>` é o
  caminho de volta.
- **Último administrador ativo** não fica inativo nem perde a função fixa: conferido em `salvarUsuario` com as funções fixas
  travadas (`FOR UPDATE`). Não existe Excluir usuário, só Desativar (revisão 2).
- **Rise AI:** toda ação passa por `executarComAcesso` com o recurso dela (`riseAi.chat`, `riseAi.revisao`, `riseAi.conhecimento`,
  `riseAi.configuracoes`); as páginas dão 404 sem o recurso; a rota `conversar` dá 403 sem `riseAi.chat` editar. O `administrador`
  da sessão do Rise AI passou a ser `pode("riseAi.revisao", "ver")`. Saíram `src/app/rise-ai/administrador.js` e
  `src/lib/riseAi/acesso.js`. As ferramentas recebem `pode`: sem `dado.custo`, custo e fornecedores vêm `"[restrito]"`; sem
  `dado.estoqueExato`, o estoque vira a faixa (disponível, poucas unidades, em falta) e o saldo do Bling sai.
- **Menu:** Integrações saiu do menu e virou cartão; Configurações é o último item e acende também em `/integracoes` e em
  `/rise-ai/configuracoes` (`rotasExtras` em `blocos.js`). Neste lançamento só o Rise AI e Configurações somem do menu de quem não
  os vê; os outros blocos são do lançamento 2.
- **Gravação:** a auditoria vai na mesma transação (antes e depois; `Prisma.DbNull` para o nulo); funções e exceções são trocadas por
  inteiro; recurso não delegável é recusado na validação **e** ignorado na resolução.

**Para pôr no ar (só com o "sobe" do dono):** no `.env` da VPS, por SSH (arquivo temporário, nunca no texto do comando),
`RISE_SEGREDO_DE_BORDA=<openssl rand -hex 32>` e `RISE_AI_ADMINS=<login do dono no Tinyauth>`; deploy pelo cartão "Atualizar a VPS"
(aplica `20261011_rise_ai` e `20261012_acessos`); conferir que o dono entra e aparece como "Administrador pelo .env". A Andrea **não**
ganha login no Tinyauth ainda (lançamento 2).

**Roteiro do dono (no Rise do PC):**
1. O menu termina em Configurações; Integrações saiu do menu. A página Configurações tem três cartões com o detalhe vivo.
2. Usuários e funções › Funções: Administrador (cadeado, só leitura, "29 de 29") e, depois do próximo reinício do servidor, a
   Atendimento.
3. Criar a função "Teste": marcar Cadastros com "Todos desta lista" em ver; o trilho mostra o ponto e o rodapé conta as alterações;
   Salvar abre a página da função; excluir pelo "⋯" mostra quem perde a função.
4. Pôr `RISE_AI_ADMINS=maicol` no `.env` do PC e reiniciar: em Usuários aparece `maicol` com "Administrador pelo .env" e o Ativo
   travado.
5. Criar o usuário `andrea` com a Atendimento. Pôr `RISE_SIMULAR_LOGIN=andrea` e reiniciar: o rodapé diz "simulando andrea",
   Configurações some do menu, `/configuracoes` e `/rise-ai/revisao` dão 404, o chat abre sem os links de administração.
6. Tirar a Atendimento da `andrea` (sem a simulação), simular de novo: o Rise AI some do menu e `/rise-ai` dá 404.
7. Tirar `RISE_SIMULAR_LOGIN` e reiniciar: tudo volta.

### Cadastro de Produto por poder de edição (20/10/2026)

Pedido do dono: algumas ferramentas do cadastro só para quem edita ("administrador" = Editar em Produtos › cadastro), e a
margem atrás de um olho para quem só vê. **Primeiro pedaço do Lançamento 2** (Produtos entra no controle; o resto do Rise
segue na lista de exceções). Regra única em `src/lib/acessos/produto.js` (`acessosDoCadastro`, pura, testada em
`teste:acessos`), usada pelas páginas, pelas ações e pela tela:

- `editar` = `tela.produtos.cadastro` em Editar. Sem ele o formulário abre **somente leitura** (selo "Somente leitura"
  no título, sem Salvar, "Cancelar" vira "Voltar", `fieldset disabled` nos painéis; as abas e os links de download seguem
  funcionando).
- `referencias` = editar **E** `dado.custo` **E** `dado.concorrentes` (a lupa mostra custo e preço de concorrente, não há como
  entregar metade): lupa do Nome, "$", listas de escolha de marca/modelo/homologação/EAN/peso/medidas/NCM, "Escolher o
  título" das referências, "Clonar a partir de um código" e documentos das referências.
- `ia` = editar **E** `acao.produtos.gerarTextoComIA` em Executar: "Criar descrição" e o bloco "Com IA" da lista de títulos.
- `margem` = `nenhuma` sem `dado.margem` ou sem `dado.custo`; `sempre` com Editar (indicador e calculadora); `olho` só com Ver:
  o olho (`span role="button"`, **não** `button`, porque o fieldset desabilitado não deixaria clicar) mostra
  `(39.0% / R$ 13,41)` ao clique e some ao recarregar.
- A **aba Fornecedores / Concorrentes** segue a matriz: a seção de fornecedores exige `dado.custo` e a de concorrentes
  `dado.concorrentes`; sem os dois a aba fica só com o estoque mínimo e máximo. A varinha do código só aparece com Editar.
- **Esconder na tela não basta.** `projetarParaAcessos` (`produtoParaFormulario.js`) tira do que sai do servidor os
  fornecedores, o rascunho do Bling, o custo das peças do kit e os concorrentes; o formulário não manda as listas escondidas
  e `salvarProduto`/`gravarFornecedoresRascunho`/`gravarConcorrentesRascunho` **não mexem no que a pessoa não via**.
  `/produtos/novo` dá 404 sem Editar; `/produtos/[id]` dá 404 sem Ver.
- **Todas as ações de `produtos/acoes.js` conferem na 1ª linha** (`negarSemAcesso`, `negarSemReferencias`, `negarSemIA`,
  `podeAgora` em `src/lib/acessos/servidor.js`), mantendo o formato de retorno de cada uma; as de lista devolvem `[]`.
  Exceção consciente: `excluirProdutos` delega a `excluirProduto`, que confere `tela.produtos` em Excluir. O teste-guarda
  confere **função a função** (`cadaExportConfere`).
- `sessaoDeAcessos` tolera a falta de requisição (script/teste): no PC vira administrador, na VPS falha fechada.
- **O que tinha ficado de fora entrou no lançamento 2 (22/10/2026, seção seguinte)**, menos: `dado.localizacao` e
  `dado.estoqueExato` não foram aplicados ao CADASTRO (só à lista); no modo leitura o painel de fotos aparece com os botões
  desabilitados (as miniaturas não navegam).
- Conferido na tela com login simulado (`RISE_SIMULAR_LOGIN`, usuário e função de teste apagados depois): só leitura (sem
  Salvar, olho funcionando, abas desabilitadas) e "edita sem custo nem concorrentes" (sem lupa, "$", calculadora, Criar
  descrição; aba Fornecedores só com o estoque).

### Acessos (lançamento 2, 22/10/2026)

Pedido do dono: "pode continuar para lancamento 02" (opção 1, inline, sem subagentes). Plano:
`docs/superpowers/plans/2026-10-21-acessos-lancamento-2.md` (9 tarefas, commits `21864db` a `7bffa5a` e o do fechamento). **Pronto e
testado no PC, SEM DEPLOY** (deploy só com o "sobe"; nenhuma migration). É o lançamento que dá login à Andrea.

- **O Rise inteiro confere o acesso.** A lista `EXCECOES_DO_LANCAMENTO_1` esvaziou e saiu do `teste:acessos`: toda página, layout, rota
  e arquivo `"use server"` de `src/app` fora de `SEM_RECURSO` confere (página = 404, rota = 403 sem corpo, ação = `{ ok: false, erro:
  "Sem permissão para <rótulo>." }` ou o vazio do formato dela). Ação nova sem conferência faz o teste falhar.
- **Menu, Painel e rodapé** (`src/lib/acessos/painel.js`): o menu esconde os blocos sem `ver`; o Painel conta só os cartões liberados e,
  sem nenhum, mostra o aviso (login não cadastrado, nada liberado, Rise sem administrador, banco fora do ar); o rodapé do menu mostra a
  função da pessoa.
- **Tela em `ver`:** selo "Somente leitura" no título (`SeloSomenteLeitura`, prop `somenteLeitura` do `PageHeader`) e nenhum botão de
  escrita desenhado: Cadastros (formulários com `fieldset disabled`, Cancelar vira Voltar), editores do ML e da LI (painéis `inert`, abas
  navegáveis, sem Salvar, Publicar e Sincronizar), Fontes do Scraper e Integrações (cartões sem Conectar, Testar, Desconectar e chaves).
  O recurso "Mercado Livre › Frases fixas" ficou no catálogo sem tela (as frases saíram do ML em 22/10/2026, commit `70dad2e`, de outra
  sessão): tirá-lo pede limpar as permissões gravadas com ele.
- **Dados sensíveis cortados no servidor** por projeções puras (`src/lib/acessos/projecoes.js`, todas testadas): lista de Produtos
  (custo sem Margem, localização, estoque em faixa; a ordem por um campo escondido volta à padrão), Clientes sem
  `dado.pessoalDoCliente` (documento, telefones, e-mails, endereços, contatos e observações não saem; a busca não olha CPF nem e-mail; o
  Salvar mantém o que está no banco: `pessoalPreservado`; cliente novo exige o dado), contexto do editor do ML sem o custo
  (`projetarContextoML`), custos/calculadora/margem do ML só com Custo e Margem, concorrentes do catálogo e SEO dos concorrentes só com
  Concorrentes, abas do Scraper e de Fontes (`abasDoScraper`: fornecedores com Custo, concorrentes com Concorrentes; o detalhe e a
  miniatura só da aba liberada), Indicadores (`cartoesDosIndicadores`: "Valor do estoque a custo" com Custo e Financeiro, "Receita
  potencial" com Financeiro).
- **Cadastro rápido de fornecedor e concorrente dentro de Produtos** só abre com editar a seção do tipo em Cadastros
  (`acessosDoCadastro` ganhou `cadastrarFornecedor` e `cadastrarConcorrente`); sem ele o recado diz a quem pedir.
- **Rotas públicas de `/api/arquivos`** (imagens, documentos, certificados que o Bling e a LI baixam) continuam sem login; a pasta `reserva`
  e as outras pedem o cadastro. `/api/mercados/documento` e `miniatura` aceitam o Scraper OU o cadastro de Produto (a lupa usa).
- **"Ver como"** (`src/lib/acessos/verComo.js`, `JanelaVerComo.jsx`): no cabeçalho do usuário e da função, a janela "O que <nome> vê"
  (menu com sub-telas e o nível, cartões do Painel, dados sensíveis, ações, capacidades), calculada do que está SALVO pela mesma
  `montarSessao`/`resolverPermissoes` do `pode()`. Com alteração não salva o botão fica desabilitado ("Salve para calcular"). **Nunca
  troca a sessão.** O Painel aparece sempre no menu; a janela só o lista quando a função libera `tela.painel`.
- **Aba Histórico** do usuário salvo (`HistoricoDoUsuario.jsx`, `historicoDoUsuario` em `banco.js`): a `AuditoriaDeAcesso` dele (alvo = o id
  ou o login, que é como a senha e o login de entrada são gravados), 100 por página: Quando · Quem · O quê · Antes → Depois, as funções
  pelo nome de hoje e os campos em ordem fixa (o JSONB embaralha as chaves).
- **Conferido na tela (PC, administrador):** todas as telas tocadas abrem (200), "Ver como" da Andrea e a aba Histórico, e o botão
  desabilitado com alteração. **Não visto:** a mesma conferência com `RISE_SIMULAR_LOGIN` (o servidor do PC era de outra sessão e não foi
  reiniciado) e a Revisão 4 do plano (tirar a permissão com a página aberta e clicar Salvar: o esperado é o erro vermelho de hoje).
  Fazer no roteiro abaixo, na VPS.

**Roteiro do dono (depois do deploy, na VPS):**
1. Configurações › Usuários e funções › função Atendimento: marcar o que a Andrea vê (sugestão: Produtos e Cadastros em `ver`, sem
   custo, margem, concorrentes e financeiro) e Salvar.
2. Abrir o usuário `andrea` › "Ver como": a janela lista só esses blocos. A aba Histórico mostra a mudança de agora.
3. A Andrea entra: o menu tem só esses blocos; o Painel só os cartões dela; o rodapé diz "Atendimento".
4. Ela abre um produto: selo "Somente leitura", sem Salvar e sem a margem; a lista de Produtos sem lápis.
5. Ela digita `rise.4hobby.com.br/mercados` à mão: página não encontrada.

## Relatório semanal da coleta (20/10/2026)

Pedido do dono: varrer **todo sábado às 00:00** e, no fim, um relatório com **erro de leitura por loja**, **produtos novos dos concorrentes com o link** e **os 10 mais vendidos** dos concorrentes que informam estoque, **em Relatórios e em PDF para baixar**. **Pronto e testado, SEM DEPLOY.**

- **Gatilho:** o worker normal (o da VPS) chama `conferirRotinaSemanal` a cada minuto (`worker-processo.js`; `RELATORIO_SEMANAL=false` desliga). No sábado 00:00 de São Paulo (`rodadaDevida`, `src/lib/relatorios/semana.js`) ele abre a rodada (`RelatorioSemanal`, uma por semana: `semana` = o sábado, única; migration `20261020_relatorio_semanal`, só tabela nova) e enfileira as fontes **ativas, liberadas pelo robots e que a VPS alcança** (as marcadas "Varrer pelo PC" ficam de fora e saem no relatório como "só varrida pelo PC"). **Janela de 48 h:** worker desligado no sábado, a rodada sai na primeira volta até o fim do domingo; ligar o worker numa quarta **não** dispara varredura. Coleta pausada na tela: a rodada não abre (tirar a pausa no sábado ainda a abre).
- **Fechamento:** sem varredura aberta das fontes da rodada (ou passadas 48 h, e então o PDF diz "a rodada não terminou"), `fecharRodadasProntas` gera o PDF (`pdfkit` 0.17.2, fonte Helvetica, em `serverExternalPackages`) e o guarda em `RelatorioSemanal.pdf` (bytes no banco, entra no backup). Uma rodada com a geração falha fica em ERRO com o motivo.
- **Conteúdo** (`dados.js`, `pdf.js`): (1) **leitura das lojas**: o último job de cada fonte na rodada (concluído = "lida sem erro", falhou = a mensagem do erro, não terminou = aberta); (2) **produtos novos dos concorrentes**: criados desde o início da rodada, por loja, com código, preço normal e link (até 100 por loja; a loja cadastrada na rodada só aparece na lista de lojas novas); (3) **10 mais vendidos = ESTIMATIVA**, só dos concorrentes que informam quantidade: a queda do saldo **de sábado para sábado** (`QuantidadeSemanal`, migration `20261020_quantidade_semanal`: uma linha por produto e rodada, `produtoId` + `semana` únicos, sem chave estrangeira, guarda 26 semanas). Ao fechar a rodada, `fotografarEstoque` grava o saldo de cada produto de concorrente **lido nela** (`vistoEm` desde o início; loja que falhou não grava saldo velho como de hoje); a estimativa compara com a rodada anterior guardada (a varredura manual no meio da semana não atrapalha). Produto **sem sábado anterior** (as primeiras semanas) usa a queda que a própria coleta registrou na rodada (`quantidadeAnterior`). O "Gerar agora" compara o saldo de agora com o último sábado guardado e **não** fotografa. O PDF avisa que reposição na semana faz a estimativa ficar abaixo do real. No banco do PC (23 mil produtos de concorrente com saldo) a foto de uma rodada leva uma consulta só.
- **Tela:** `/relatorios` (recurso `tela.relatorios`: ver lista e baixar; editar = "Gerar agora") com a tabela das rodadas e o botão **Baixar**; "Gerar agora" monta o relatório dos **últimos 7 dias com o que já está no banco, sem varrer**. Download em `/api/relatorios/<id>/pdf` (403 sem acesso, `no-store`).
- **Não visto:** a rodada de sábado de verdade (só o "Gerar agora" no PC e o PDF com dados simulados foram vistos), o PDF com centenas de produtos novos (paginação do pdfkit sem teste de volume) e o primeiro sábado na VPS.

## Decisões de arquitetura

- **Produtos é o cadastro base.** Todo anúncio deriva dele. O `Anuncio` guarda só o que é
  específico do canal.
- **Dois estados por anúncio:** `status` (interno) e `situacaoCanal` (no marketplace). Eles
  divergem — o ML pausa anúncios sozinho por falta de estoque.
- **Conectores não assumem OAuth.** Bling e ML usam OAuth2, a LI usa chaves estáticas, a
  Shopee assina com HMAC. O gancho `autorizarRequisicao` é onde a diferença cabe.
- **Segredos cifrados** (AES-256-GCM) na tabela `Conexao`, num único JSON por serviço.
  Sem a `ENCRYPTION_KEY` os tokens viram lixo — **leve a chave junto do dump**.
- **Arquivos em `dados/produtos/<SKU>/<tipo>/`**, fora de `public/` (que não sobrevive a
  deploy com Docker). O SKU é validado como nome de caminho; a pasta acompanha quando ele
  muda; o endereço é **calculado na leitura**, nunca gravado.
- **Custo do produto vem do fornecedor padrão.**
- **O custo do fornecedor é o valor COM impostos e SEGUE A VARREDURA** (pedido do dono em 23/10/2026, Opção 1; até ali o
  custo do vínculo era fixo, gravado quando o fornecedor entrava, e a lupa copiava o preço SEM o IPI que a Fortek e a
  Santana cobram por fora: R$ 31,90 em vez de R$ 32,54).
  - A lupa entrega para fornecedor o `custoDoFornecedor` (`coleta/impostos.js`: com impostos, senão calculado pelas
    alíquotas, senão o normal, senão o promocional), no custo do vínculo e na lista "$" do preço. Concorrente segue no normal.
  - Ao FECHAR a coleta de uma fonte (`gravarColeta` com `fecharColeta`, não nos lotes), `atualizarCustosDosVinculos`
    (`coleta/banco.js`) põe o custo da varredura em todo vínculo cujo Fornecedor está ligado à fonte (`fonteId`) e cujo
    código existe na lista (sem diferenciar caixa). **Custo digitado à mão em vínculo com código da lista é sobrescrito**
    na próxima varredura; vínculo sem código ou de fornecedor sem fonte continua manual.
  - **O custo novo vai ao Bling sozinho** (pedido do dono no mesmo dia, Opção 1: "para não ficar ! no Bling"). Antes de o
    custo mudar, `gravarColeta` confere quem estava EM DIA com o Bling (`produtosEmDiaComOBling`, `blingSync/custosDaVarredura.js`:
    ícone verde e sem diferença de campos); depois, fora da transação, manda a esses SÓ os vínculos de fornecedor
    (`enviarCustoDoFornecedor` em `blingSync/envio.js`: busca pelo código, `enviarFornecedores`, sem PATCH de produto nem
    fotos) e regrava a assinatura. Produto que já tinha outra diferença pendente NÃO vai: fica com o "!" para o dono
    decidir no Sincronizar. Falha do Bling nunca desfaz a coleta; o produto fica com o "!" e o motivo vai ao log
    (`[custos ao Bling]`). Passa pelas travas de escrita: no `worker:pc` (travas do `.env` do PC fechadas) nada vai, e os
    produtos ficam com o "!". Testes: `teste:coleta` ("custo..."), `teste:bling-sync` ("custo ao Bling...") e
    `teste:extracao` ("custo:...").
- **Custo adicional na linha do fornecedor** (pedido do dono em 24/10/2026: "às vezes meu fornecedor vende arduino sem
  cabo, mas eu vendo apenas com cabo"; opção 1, sem coluna nova, mais "vincular um código do Rise... ao alterar o custo do
  cabo no Rise automaticamente já ajusta o preço de custo do arduino + cabo"). Migration `20261024_custo_adicional_fornecedor`
  (só aditiva): `ProdutoFornecedor.precoFornecedor` (o que o fornecedor cobra; a varredura escreve nele), `adicionais` (JSON,
  até 10: `{descricao, valor}` fixo ou `{produtoId, quantidade}` de um produto do Rise) e `adicionaisValor` (a soma da última
  conta). **`precoCusto` continua sendo o TOTAL** que o Rise inteiro lê (margem, proposta, Bling, indicadores, foto mensal).
  - Regras puras em `src/lib/custoAdicionalRegras.js` (a tela e o servidor fazem a mesma conta); banco em
    `src/lib/custoAdicional.js`. O produto vinculado conta pelo custo de HOJE (`custoDoProduto`: fornecedor padrão, rascunho do
    Bling, cadastro); sem custo conta 0 e a tela avisa "(sem custo)".
  - **O servidor refaz a conta no Salvar** (`gravarFornecedoresRascunho` → `recalcularVinculos`); o total do navegador é só
    tela. Tela aberta antes disso (sem `precoFornecedor`) não dobra o adicional; produto que não existe sai; vincular A em B
    e B em A é recusado ("criaria um ciclo").
  - **Quem usa o produto como adicional acompanha** (`recalcularQuemUsa`, até 5 níveis, cada rodada com tudo o que mudou):
    no Salvar do cabo (`ajustarQuemUsa`) e no fechamento da varredura (`gravarColeta`). Quem estava em dia com o Bling recebe
    o custo novo lá, como na varredura; falha do Bling só deixa o "!".
  - **Tela:** a célula "Preço de custo" mostra o total e, embaixo, "R$ 20,89 + R$ 2,50" (cada adicional na dica). Na edição,
    o campo é o preço do fornecedor e o link "Custo adicional" abre a janela (código do Rise com quantidade, ou valor fixo;
    Fornecedor + adicionais = total; OK/Cancelar). Só grava no Salvar do produto. Ação `custoParaAdicional` (código exato).
  - Testes no `teste:coleta` ("adicional...": regras, recálculo, cadeia de três produtos e a varredura).
  - **No ar na VPS desde 24/10/2026** (versão 24.10.2026.27, commit `71606d4`): a migration deu aos 23 vínculos o
    `precoFornecedor` igual ao custo de antes. A tela com login não foi vista depois do deploy (o login é do dono).
- **Coluna "Estoque fornecedor" = a regra da coluna Estoque dos concorrentes** (pedido do dono em 24/10/2026):
  `situacaoDeEstoque` (`estoqueDoConcorrente.js`), "Em estoque" com a quantidade, "Sem estoque" (zero vale mesmo com a loja
  dizendo disponível), "Fora da coleta" e "Não informado". O "—" aparece enquanto a leitura não volta (no `next dev` as ações
  rodam uma por vez e levam segundos).
- **O mesmo fornecedor pode entrar mais de uma vez no produto** (pedido do dono em 23/10/2026; migration
  `20261023c_fornecedor_varios_e_obs` tirou o unique(produtoId, fornecedorId)): dois códigos da Fortek, por exemplo. A
  identidade da linha é o `id` (`gravarFornecedoresRascunho`: id do produto atualiza, id do navegador cria), e a sugestão
  da lupa só some quando fornecedor E código já estão na aba. **O Bling recebe um vínculo por CNPJ** (é o que ele aceita:
  `normalizarFornecedoresDoRise` fica com o primeiro, o padrão na frente); a segunda linha do mesmo fornecedor fica só no
  Rise. Na mesma leva: coluna **Obs** (`ProdutoFornecedor.observacao`, até 500 caracteres, não vai ao Bling) e a lupa
  marca até **30** (eram 20; `MAXIMO_MARCADOS` e `MAXIMO_REFERENCIAS` andam juntos). **DEFEITO de 23 a 29/10/2026, corrigido:**
  a linha do rascunho do Bling (`fornecedoresComRascunho`) não traz `observacao`, a cópia local de `opcional` em
  `produtos/acoes.js` recusa campo ausente ("expected string, received undefined"), e `gravarFornecedoresRascunho`
  DESCARTAVA a linha em silêncio: o Salvar seguia, apagava o vínculo que ela representava e, sem erro, limpava o
  `fornecedorRascunho`. Todo produto importado do Bling perdia o fornecedor no primeiro Salvar (o dono viu como "marco o
  fornecedor na lupa e não salva": a lupa mostrava o da Fortek como "Salvo na aba", nada era acrescentado, e o Salvar
  zerava). Hoje o esquema é `FornecedorDoProdutoSchema` em `lib/validacao.js` (o `opcional` de lá trata ausente como nulo)
  e linha recusada é ERRO (aviso "fornecedores não foram atualizados", rascunho mantido, nada apagado). Na VPS, 4 produtos
  salvos no período ficaram sem fornecedor (100115, 100207, 100114, 930113); os rascunhos conhecidos: 100115 Fortek 64-682
  R$ 23 e 100207 Fortek 64-230 R$ 38. Teste no `teste:cadastros` ("Vinculo com fornecedor: esquema do Salvar"). **Obs em janela na edição** (24/10/2026,
  pedido do dono: "fica difícil de saber o que está escrevendo"): na linha em edição a Obs é um campo de 10rem com o
  texto cortado (`CampoObs`, `Fornecedores.jsx`); o clique abre a janela "Obs do fornecedor" (caixa de 6 linhas, contador
  /500, OK e Cancelar; Ctrl+Enter confirma, Esc e clique fora descartam). A primeira tentativa (célula `min-w-64` com
  `<textarea>`) estourou a largura da tabela, e o dono pediu "um pop para o campo OBS". Só grava no Salvar do produto.
- **Ordem dos documentos e do certificado** (pedido do dono em 24/10/2026: setas e "clicando e arrastando", no padrão de
  mover as características): `DocumentosDoProduto` (`FormularioProduto.jsx`) junta gravados e enviados numa lista, com
  alça, setas e arrastar (HTML5). A ordem vai no campo oculto `ordemDosArquivos` (`{ DOCUMENTO: ["id:<id>",
  "tmp:<nome>"], CERTIFICADO: [...] }`) e só vale no Salvar: `aplicarOrdemDosArquivos` (`produtos/acoes.js`, depois de
  `gravarTemporarios`) regrava `ProdutoArquivo.ordem` só das linhas do produto e do tipo. A descrição da Loja Integrada já
  lê os documentos por essa ordem. O rascunho automático não guarda a ordem.
  **Depois de uma migration que só acrescenta coluna, reiniciar o servidor do PC**: o `db.js` só recria o client quando
  muda o nome dos modelos, e o client antigo grava sem a coluna nova em silêncio (visto no teste: o Salvar passava e a
  linha nova não aparecia).
- **Concorrente vinculado ao produto (`ProdutoConcorrente`, migration `20260918_produto_concorrente`)
  não guarda cópia do preço quando vem da lupa do Nome — só a referência**
  (`produtoColetadoId`). A tela lê o preço de HOJE em `ProdutoColetado` toda vez que abre o
  produto, decidido com o dono em 18/09/2026: ele quer acompanhar a próxima varredura sem
  precisar remover e adicionar de novo. (O custo do Fornecedor era fixo até 23/10/2026; hoje segue a varredura, ver o
  item anterior.) Concorrente digitado à mão (sem produto coletado
  por trás) usa os campos `*Manual`, fixos — não há varredura para seguir.
  Adicionar pela lupa manda **todas as chaves do schema explícitas, nunca omitidas**
  (`fonteManual: null` em vez de ausente): o schema é `nullable`, não `optional`, e chave
  ausente falha a validação **em silêncio** — foi o que aconteceu na primeira versão, sem
  lançar exceção nem aparecer no log, e o concorrente simplesmente não entrava na lista.
- **Marcar referências pelo MCP (`marcarReferencias`) e o roteiro de escolha** (pedido do dono em 25/10/2026, depois do
  teste de precisão no 170113): a LLM acha fornecedores e concorrentes no acervo e os deixa VINCULADOS, para o dono
  conferir na lupa (que marca sozinha quem está vinculado na 1ª busca). Regras em `src/lib/referencias/roteiro.js`,
  servido pela `roteiroDaProposta` com `canal: "referencias"` (cada correção do dono vira regra lá, com a versão
  subida; inclui "pergunte e espere" quando a foto não deixa claro, ex.: Tipo C ou Micro USB). A gravação mora em
  `src/lib/referencias/marcar.js`: item por fonte + código (ou URL), concorrente só de fonte CONCORRENTE com cadastro,
  fornecedor só de fonte FORNECEDOR com cadastro, custo = `custoDoFornecedor` (com imposto, como a lupa), **fornecedor
  NUNCA padrão** e o padrão não sai pelo MCP; nada vai ao Bling. Acesso: o da proposta + editar o cadastro de Produtos.
  - **Regra nova do rascunho do Bling (`src/lib/fornecedorRascunho.js`)**: `fornecedorRascunho` VALE enquanto não há
    fornecedor PADRÃO de verdade (antes: enquanto não havia NENHUM vínculo; um vínculo não padrão escondia a SAMIORE do
    170113, que nem cadastro tem). A aba mostra o rascunho na frente, como padrão, e os vínculos atrás
    (`fornecedoresComRascunho`, também no clone); `custoDoCadastro` dos indicadores segue a mesma regra (o custo.js, a
    composição e a foto mensal já liam só o padrão). E o Salvar só limpa o rascunho se os fornecedores foram gravados
    (`!avisoFornecedores`): antes, uma falha (fornecedor sem cadastro) apagava o único registro dele.
- **Concorrentes e Fornecedores entram sozinhos na aba ao fechar a janela da lupa**
  (`sincronizarSugestoes`, via `ref` em `Fornecedores.jsx`/`Concorrentes.jsx`), pedido do dono
  em 18/09/2026: sem precisar clicar em "Adicionar" para cada um. Fechar é o momento em que o
  operador termina de escolher — sincronizar a cada marcação dentro da janela criaria linha a
  cada clique, antes da escolha estar pronta. Fornecedor exclui candidato repetido pelo NOME
  (é o `Fornecedor` real, único por loja); Concorrente exclui pela referência
  (`produtoColetadoId`), porque duas linhas do mesmo concorrente com produtos diferentes são
  legítimas — o Fornecedor é único por loja, o concorrente não.
- **Coluna "Diferença" da lista de Concorrentes** (`Concorrentes.jsx`, 18 e 19/09/2026): o número é
  `(nosso preço − preço normal do concorrente) ÷ preço normal do concorrente`, e **a seta e a cor
  dizem onde está o CONCORRENTE em relação a nós**: mais barato = seta para baixo em **vermelho**
  (o caso ruim para quem vende), mais caro = seta para cima em verde, igual = "Igual". A primeira
  versão apontava para o nosso preço; o dono pediu a inversão em 19/09/2026 e o **número ficou o
  mesmo** (39,90 contra 49,00 dá 22,8%). Como a coluna é medida vai numa bolha "i" no cabeçalho.
  Se um dia a base passar a ser o NOSSO preço, o mesmo exemplo dá 18,6%: é uma linha em `Diferenca`.
- **Posição de preço "2º de 10"** (pedido do dono em 06/10/2026): selo ao lado de "Preço venda" e do título
  "Concorrentes" (`SeloPosicaoDePreco.jsx`). O cálculo é de `posicaoDePreco` (`src/lib/posicaoDePreco.js`, função
  pura): o Preço venda que está no campo AGORA contra a lista de concorrentes da tela (`concorrentesRascunho`,
  salva ou não), e atualiza enquanto o dono digita.
  - **1º = o mais barato.** O total é "lojas com preço + o produto".
  - **Cada loja conta uma vez, pelo menor preço dela** (o nome é comparado sem caixa e sem espaço nas pontas).
  - **Empate** (mesmo preço em centavos) fica na mesma posição, com "(empatado)".
  - Concorrente sem preço ou com preço zero fica de fora. Sem preço do produto, ou sem concorrente com preço,
    não há selo.
  - **Concorrente sem estoque também fica de fora** (pedido do dono em 07/10/2026): `estoqueStatus`
    `OUT_OF_STOCK`, ou produto que saiu da loja (`ausenteDesde`). A loja sai da conta só se todos os produtos
    dela estiverem assim, e a dica diz quantas saíram. O formulário lê o estoque pela ação
    `consultarSituacaoConcorrentes`, porque a aba Concorrentes só lê o dela quando abre. No 100103 o selo foi
    de 7º de 14 para 6º de 11.
  - **Na aba Concorrentes eles continuam, por último** (pedido do dono em 07/10/2026: ele usa outros dados
    desses concorrentes). A ordem é: com estoque ou sem informação primeiro, sem estoque depois, fora da coleta
    por último; dentro de cada grupo, do mais barato ao mais caro. `ordenarConcorrentes` e `situacaoDeEstoque`
    (`src/lib/estoqueDoConcorrente.js`) são a regra única da ordem, da coluna Estoque e da posição de preço, que
    antes tinham cada uma a sua. A quantidade manda: zero é "sem estoque" mesmo que a loja diga disponível.
  - **Cor:** verde quando é o 1º, âmbar quando é o último, cinza no meio. Não usa vermelho, porque ser o mais
    caro pode ser estratégia.
  - **A dica (mouse) mostra a distância:** o mais barato e a loja, "para ser o 1º: abaixo de R$ X", e os
    vizinhos logo abaixo e logo acima.
  - **Não é gravado no banco.** Uma coluna na lista de produtos ficaria para um segundo passo, que pede mudança no
    banco. Testes em `teste-extracao` ("Posição de preço").
- **Manual e ficha técnica são um tipo só, `DOCUMENTO`** ("Documentos técnicos", pasta
  `documentos/`), desde 16/09/2026, decidido com o dono. Nada no sistema tratava um diferente do
  outro, e o mesmo PDF de fabricante costuma ser as duas coisas. **O certificado de
  homologação continua separado** (`CERTIFICADO`): anda com o número, e o Mercado Livre o pede
  em algumas categorias. A migration `20260916_documentos_tecnicos` recria o enum, porque o
  Postgres não remove valor de enum. Não havia nenhum arquivo dos tipos antigos.
- **Documentos técnicos aceitam `.zip`** (pedido do dono em 04/10/2026; o certificado continua só
  PDF/imagem). O Windows manda `application/x-zip-compressed`, então os dois tipos entram, e o
  servidor só aceita se o conteúdo começar com `PK` (o tipo vem do navegador). Limite de 50 MB, o
  mesmo dos PDFs (o `bodySizeLimit` é 55 MB; eram 20 e 24 até 30/10/2026). A rota `/api/arquivos` serve `.zip` como download.
- **O arquivo baixado leva o NOME REAL, e não o hash** (pedido do dono em 05/10/2026: baixava como
  `d408461a…pdf` em vez de `Datasheet ATmega328P.pdf`). O arquivo mora no disco com nome gerado por nós (32
  hexadecimais), mas a lista já mostrava `ProdutoArquivo.nomeOriginal`; a rota `/api/arquivos` não o informava
  ao navegador. Agora ela busca o nome no banco e manda `Content-Disposition` (`cabecalhoDeArquivo`, em
  `arquivos.js`): PDF e imagem continuam **abrindo na página** (`inline`, e o "Salvar como" já sugere o nome
  certo) e ZIP **baixa** (`attachment`).
  - **O nome real é texto de terceiro** (vem do navegador de quem enviou) e vai para um cabeçalho HTTP:
    saem quebra de linha (injeção de cabeçalho), aspas, barras e dois-pontos, e vai em duas formas, a ASCII e
    a `filename*` UTF-8 (RFC 5987), para "Manual técnico.pdf" não virar "Manual t_cnico.pdf".
  - **A busca do nome não derruba o download**: se o banco falhar, o arquivo sai com o nome do endereço, como
    antes. Sem nome real (foto importada) também.
  - **`urlDe` acrescenta `?v=2` a documento e certificado** (imagem não). A rota guarda a resposta por um
    ano (`immutable`), e as respostas já guardadas no navegador não têm o nome real; mudar o endereço faz buscar
    de novo. A rota ignora o parâmetro, e o endereço é calculado (nunca gravado). Testado em `teste:extracao`.
  - **Clicar no documento BAIXA, não abre janela** (pedido do dono em 05/10/2026). O link da lista (documentos
    e certificado, em `FormularioProduto.jsx`) perdeu o `target="_blank"` — com ele o ZIP abria uma aba em
    branco e o PDF abria no navegador — e ganhou `download` com o nome real. O **ícone e o nome ficam dentro do
    mesmo link** (o ícone virou o de download), então clicar em qualquer um baixa. Quem quiser só ver o PDF
    perde essa saída pela lista; a rota continua servindo `inline`, então o endereço aberto direto ainda mostra.
- **Fotos do produto: até 100** (`MAXIMO_IMAGENS`, pedido do dono em 04/10/2026; eram 9), e o painel
  do cadastro novo guarda 150 candidatas (`MAXIMO_FOTOS_NO_PAINEL`, sempre acima do limite do
  produto). Os canais aceitam menos (Shopee 9, Mercado Livre 12): cada anúncio escolhe as suas, e o
  envio da fase 3 precisa cortar nesse número. O rascunho do ML guarda até 100 ids de foto.
- **Descrição com IA: as opções candidatas (linhas roxas com "?") são editáveis antes da escolha**
  (lápis + Salvar por linha, `LinhasDescricao` → `editarOpcao` em `JanelaDescricao`). O texto
  salvo é o que entra na descrição se a opção for a selecionada.
- **Ordem das medidas: Peso, Comprimento, Largura, Altura** (pedido do dono em 04/10/2026), no
  cadastro do produto e na aba Envio do anúncio do ML.
- **Documentos e certificado podem ser enviados no cadastro NOVO** (pedido do dono em
  16/09/2026). Vão para `dados/temporarios/<lote>/`, onde o lote é um UUID criado no primeiro
  envio, e são **movidos** para `dados/produtos/<SKU>/` no Salvar (`moverTemporarios`). **Desde 10/10/2026 vale também
  para o produto já existente**, e excluir só vale no Salvar (ver "Segunda rodada de 10/10/2026", na seção do kit).
  - O lote nasce no clique, e não na montagem: gerado na renderização, o valor do servidor e o
    do navegador divergiriam.
  - Passa pela **mesma validação** do envio normal (`validarEGravar`, extraída de
    `salvarArquivo`).
  - A lista (`arquivosTemporarios`) vem do navegador, mas **só entra o que existe no lote com
    nome gerado por nós**. Tamanho e formato são lidos do disco. Testado: `../../../.env` na
    lista é ignorado.
  - **Limpeza dos temporários** (`limparTemporariosAntigos`, em `arquivos.js`): lote com mais de 24 h (cadastro abandonado) é
    apagado. O lote some na hora ao **Salvar** (produto novo ou existente) e ao **Cancelar**; o que sobra (aba fechada, saída pela
    seta ou pelo menu) sai pela idade. **Quando roda:** a cada foto ou documento enviado **e, desde 10/10/2026, de hora em hora no
    worker** (`LIMPA_TEMPORARIOS_MS`; só o worker normal, e já na primeira volta ao ligar). Antes só rodava com o envio, e sem
    envio a pasta de um cadastro abandonado ficava no disco da VPS. A idade é a **atividade mais recente entre a pasta do lote e as
    subpastas** (`ultimaAtividadeDoLote`): a data da pasta do lote só muda quando entra um item direto nela, e um cadastro aberto
    havia mais de um dia, com fotos entrando, parecia parado. **Abrir a tela de um produto que já existe copia as fotos dele para
    um lote novo a cada vez** (`prepararFotosDoProduto`): é a maior fonte de sobra (média de 1,8 MB por lote medida no PC em
    10/10/2026). A pasta **não entra** no backup do R2 (só `dados/produtos` e `dados/coleta`). Testes: `teste:imagens` ("Temporarios").
  - Sem link de abrir antes de salvar: a pasta temporária não tem rota pública, de propósito.
  - **Falha ao gravar os documentos não derruba o Salvar.** Em 16/09, com o servidor sem
    reiniciar após a migration, o produto foi criado e o registro dos arquivos falhou. A ação
    devolvia erro, a tela ficava em "Novo produto" e o segundo Salvar daria "SKU já existe".
    Agora o Salvar segue para o produto, com o aviso `?documentos=falhou`.
- **Exclusão de produto: "Excluir" nos 3 pontinhos de cada linha da lista** (pedido do dono em
  09/10/2026). De 18/09 a 09/10/2026 era em lote, por caixa de seleção e uma lixeira fixa ao lado da
  busca; a lixeira e as caixas saíram, e os "Cadastrar no Bling/LI/ML/Shopee" desabilitados que moravam
  no menu também. O menu tem só **Clonar** e **Excluir**. **Ele é `fixed`, posto pelo botão na hora do clique, e abre PARA CIMA quando não cabe embaixo** (pedido do dono em 28/10/2026: na última linha o menu `absolute` aumentava a rolagem da tabela e aparecia uma barra); fecha ao rolar ou redimensionar. **A confirmação continua sendo o popup com
  nome e SKU**, não o `confirm()` nativo: um erro real de teste (excluído o produto errado por
  reordenação da lista) mostrou que "Excluir estes 2 produtos?" não deixa ver o que está marcado.
  Produto com anúncio publicado ou que é peça de kit continua recusado, com o motivo no aviso.
- **Clonar** (pedido do dono em 09/10/2026): o item do menu abre `/produtos/novo?clonar=<id>`, o mesmo
  cadastro novo já preenchido, com a faixa "Clonado a partir de <código> · <nome>". Nada é gravado até o
  Salvar. Decisões do dono: **código (SKU) vazio**; copia campos, **fotos (já validadas), documentos e
  certificado, fornecedores, concorrentes e a composição do kit**; **EAN copiado**. Não copia localização
  nem link da Loja Integrada (são daquela peça), e o clone nasce sem estoque, sem Conferido, sem vínculo
  com o Bling e sem anúncio.
  - O produto é lido por `carregarProdutoParaFormulario` (`src/lib/produtoParaFormulario.js`), o MESMO da
    tela de edição; `dadosParaClone` tira o que é do original e dá **ids novos** às linhas de fornecedor e
    concorrente (o concorrente digitado à mão é reconhecido pelo id no Salvar).
  - Fotos: `importarImagensDaOrigem(lote, "rise:<id>")` com `finalizada: true` (só a validada é salva).
    Documentos: `copiarDocumentosParaClone` copia para o lote com nome novo (`copiarParaTemporario`), e o
    Salvar os move para o clone; o original fica intacto. Conferido em 09/10/2026 com o 100101: o clone
    saiu com 7 fotos, 3 documentos, 3 fornecedores e 12 concorrentes, e foi excluído pelo menu depois.
- **O mesmo GTIN/EAN em dois produtos é recusado no Salvar** (pedido do dono em 09/10/2026, junto do
  Clonar). Conferido em `salvarProduto`, não por índice único: em 09/10/2026 já havia **5 EAN repetidos**
  no banco (14 produtos: 1208030000000 em 120808/09/10/12/13, 1210490000001 em 121058/63/70, e os pares
  130502/130506, 121000/121049, 200302/258199). Esses produtos passam a pedir a correção no próximo Salvar.
  A importação do Bling não confere.
- **Imagem principal é uma marca (`principal`), não a posição 0.** Reordenar a cada clique
  fazia as miniaturas dançarem e custava até 3s por clique.
- **Toda chamada externa é auditada** em `LogIntegracao`, com credenciais mascaradas.
- **Ajuda de campo é bolha "i" no hover, não texto sempre visível embaixo do campo**
  (`BolhaDeAjuda.jsx`, `src/components/ui/`), padrão adotado em 18/09/2026 a partir do Bling,
  "para deixar a tela mais limpa" (pedido do dono). Convenção para telas novas ou mexidas a
  partir de agora — **não foi varrida em telas que não usam `Campo`/`CampoComIcone` deste
  arquivo** (Mercados, por exemplo, ainda usa `title` nativo do navegador).
  - Duas variantes: `"canto"` (padrão) para botão-ícone (lupa, Buscar por código, ✦) — bolinha
    desprendida no canto **superior** direito, fora da borda. `"inline"` para o rótulo de um
    campo comum — ao lado do texto, no lugar do parágrafo de ajuda.
  - **O "i" é um SVG desenhado** (19/09/2026, pedido do dono): círculo cheio + glifo branco de "i"
    itálico com serifa no alto e rabo curvo embaixo, no lugar do texto "i". O círculo usa
    `currentColor` (`text-acento`), então **segue a cor de destaque da loja** e o anel branco
    (`ring-superficie`) e a sombra de antes. Tamanho e posição não mudaram (`h-4 w-4`).
  - **O texto sempre abre para CIMA**, nunca para baixo — pedido explícito do dono depois de
    ver a primeira versão abrindo para baixo.
  - **Quando o ícone também tem um número** (`Contador`), o número vai para o canto
    **inferior** direito, no MESMO `right` da bolha de ajuda — os dois alinhados na mesma
    borda, nunca disputando o canto.
  - Grupo `group/ajuda` **nomeado**, não `group` liso: vários botões da tela já vivem dentro
    de outro `group` (imagem, linha de tabela), e um grupo sem nome acionaria a bolha errada
    no hover de quem está em volta.
  - `onClick` da bolha para a propagação — quando ela mora dentro de um botão maior (a lupa),
    clicar em cima do "i" não pode disparar a ação do botão por baixo.
  - **O texto zera a caixa herdada** (`normal-case tracking-normal font-normal`): dentro de um
    `<th>` de tabela (`uppercase`, espaçamento largo) a explicação inteira saía em MAIÚSCULAS.
  - **Bolha em cabeçalho de tabela é CORTADA por `overflow-x-auto`.** Qualquer `overflow` diferente
    de `visible` prende também o eixo Y, e a bolha abre para cima, fora da caixa da tabela: no hover
    não aparecia nada (conferido com `elementFromPoint`). Em `Concorrentes.jsx` o wrapper usa
    `md:overflow-visible`, e a rolagem lateral fica só nas telas estreitas.

## Cadastros: clientes, fornecedores, concorrentes, transportadoras, produtos e marcas

Pedido do dono em 18/09/2026: uma seção no menu para cadastrar fornecedores, concorrentes,
produtos e o que mais fizesse falta. **Item de menu logo abaixo do Painel** (`blocos.js`),
com as seções como **CARTÕES na própria página `/cadastros`** (desde 21/09/2026, pedido do dono, no
desenho de Ferramentas; até ali eram subitens em cascata no menu). Ordem: Clientes, Fornecedores,
Concorrentes, Transportadoras, Produtos, Marcas. A lista mora em `src/lib/secoesDeCadastros.js`; cada
tela tem um link "← Cadastros" (`LinkDeVolta`, em `src/components/ui/`, usado também em Ferramentas).
**Condições de pagamento saiu** (ver abaixo).

- **A primeira versão tinha abas dentro da tela** (`?aba=`, no desenho de Fontes) e o item
  ficava acima de Mercados. O dono desenhou o pedido de novo no mesmo dia: subiu o item e
  moveu as abas para o menu. As abas **saíram da tela**.
- **Cada seção tem rota própria:** `/cadastros/clientes|fornecedores|concorrentes|transportadoras|produtos|marcas`
  (`[tipo]/page.jsx`), e `/cadastros` mostra os cartões (até 21/09/2026 só redirecionava para
  Clientes). É o que deixa o item ativo sair de `ehRotaAtiva(pathname, href)`,
  sem `useSearchParams` na barra lateral (que está no layout de todas as páginas e exigiria
  `Suspense`). Formulário: `[tipo]/novo` e `[tipo]/[id]`, só para clientes, fornecedores,
  concorrentes e transportadoras (marcas e produtos dão 404: marcas
  edita na linha, produtos usa a tela de Produtos; `/cadastros/condicoes` também dá 404).
- **Fornecedores, concorrentes e transportadoras são UMA tela** (`PARCEIROS` em
  `src/lib/cadastros.js`, `TabelaParceiros`, `FormularioParceiro`, `salvarParceiro`), e o que
  muda vem da configuração: `tiposDeFonte` vazio esconde a ligação com fonte de Mercados
  (transportadora não tem site varrido), `usos` dá o nome da coluna ("Produtos" do fornecedor,
  "Clientes" da transportadora), `artigo`/`novo` acertam o gênero ("Ja existe uma
  transportadora", "Nova transportadora"). **Marcas** usa a `TabelaSimples` (nome +
  observação, edição na linha), que continua genérica para o próximo cadastro simples.
- **CNPJ é conferido pelos dígitos verificadores** (`src/lib/documentos.js`, sem imports, usado
  pela ação, pelo formulário e pelo teste) e guardado **formatado**, para "11222333000181" e
  "11.222.333/0001-81" não virarem dois textos. Vale para fornecedor, transportadora e cliente.
  Antes só se contava 14 dígitos no fornecedor.
- **Fornecedor: CNPJ obrigatório, salvo o ESTRANGEIRO** (pedido do dono em 04/10/2026). Coluna
  `Fornecedor.estrangeiro` (`Boolean @default(false)`, migration `20261004_fornecedor_estrangeiro`). Botão
  **Estrangeiro** ao lado do CNPJ (`CampoCnpjFornecedor`): ligado, o campo fica desabilitado e vazio e só o
  nome é obrigatório. O navegador não envia campo desabilitado, então a marca vai num campo oculto
  `estrangeiro=on`; o **servidor zera o CNPJ** de quem chega marcado (`exigirCnpjSalvoEstrangeiro`, em
  `src/lib/validacao.js`, testado em `teste:cadastros`) e recusa a falta dos dois com o erro no campo `cnpj`.
  - **O componente vale para os DOIS formulários de fornecedor**: o completo e o cadastro rápido dentro de
    Produtos (`CadastroRapidoFornecedor`), que chama a mesma `salvarParceiro`. Sem o botão ali, não haveria
    como cadastrar um estrangeiro por aquele popup depois de o CNPJ virar obrigatório.
  - **Fornecedor criado pela fonte de Mercados** (`garantirCadastroDaFonte`) nasce sem CNPJ e sem a marca,
    porque grava direto no banco, sem passar pelo formulário. O formulário passa a exigir um dos dois no
    próximo Salvar. Os 6 existentes em 04/10/2026 já tinham CNPJ.
- **Lista de fornecedores** (`TabelaParceiros`): coluna **CNPJ** logo depois do Nome (flag `cnpj` em
  `PARCEIROS`; o estrangeiro mostra o selo "Estrangeiro"). **"Produtos" = produtos COLETADOS da fonte ligada**
  (`_count` de `ProdutoColetado`, feito no banco; travessão quando não há fonte), e não mais os vínculos com
  produtos cadastrados na Rise: a Fortek mostrava 3 contra 1.979 coletados, e o dono estranhou. Os vínculos
  continuam na trava de exclusão (`recadoDeUso`) e no rodapé do formulário. Enquanto uma varredura corre, o
  número sobe junto e pode passar do "coletados" da tela Fontes, que só avança quando a coleta fecha.
- **Site do cadastro** (`CampoSite`): botão **Abrir site** ao lado do campo, que abre o endereço digitado em
  outra aba. O campo continua de digitar (clicar dentro dele para corrigir não pode sair da tela); o botão só
  acende com http/https válido, porque `javascript:` num `href` executaria código. Vale para fornecedor e
  concorrente (mesmo formulário) e para o cadastro rápido.
- **Cascata (`blocos.js` → `filhos`, `SidebarItem.jsx`) — hoje NENHUM bloco a usa**, mas o código do menu
  continua suportando (Cadastros a usou até 21/09/2026): um nível, cada filho é um link. A
  seta é um botão **irmão** do link, não filho (botão dentro de `<a>` é HTML inválido e o clique
  navegaria junto). Sem escolha do operador, a cascata **segue a rota** (aberta dentro do
  bloco, fechada fora); depois de abrir/fechar na seta, vale a escolha, só até recarregar. Clicar
  no **nome** do bloco reabre uma cascata fechada; clicar num **subitem** não grava escolha
  (senão ela ficaria aberta depois de sair de Cadastros). Pesquisar no menu abre a cascata e
  mostra só os filhos que casaram ("marc" acha Cadastros > Marcas). **Barra recolhida:** sem
  seta, mas os filhos aparecem como ícones com tooltip, senão Marcas ficaria inalcançável.
- **`revalidatePath("/cadastros", "layout")`**, e não `"/cadastros"`: a raiz agora só mostra os cartões, e o
  path simples não alcança as rotas de baixo.

- **A EMPRESA é uma coisa e o SITE que o worker varre é outra.** `Fornecedor` e `Concorrente`
  guardam contato, CNPJ, prazo, condições; `FonteColeta` continua sendo só o site. Há fornecedor
  sem site e site sem negociação, então a ligação é opcional (`fonteId`, `onDelete: SetNull`) e
  **a coleta não muda**. Excluir a fonte não apaga o cadastro: ele guarda a negociação.
- **Salvar uma fonte em Mercados já cria o cadastro** (`garantirCadastroDaFonte`,
  `src/lib/cadastros.js`), na **mesma transação** do `fonteColeta.create`. Nome que já existe
  **só liga, nunca sobrescreve** (o fornecedor pode ter nascido no cadastro de um produto, ou o
  operador já ter preenchido o contato), e cadastro ligado a outra fonte não é roubado. Tipo
  `OUTRO` não gera cadastro. Renomear a fonte depois **não** renomeia o cadastro.
- **`scripts/cadastros-das-fontes.js`** faz a carga das fontes que já existiam (repetível).
  Rodada em 18/09/2026: 11 cadastros novos e a Fortek ligada ao que já existia.
- **Produto NÃO tem formulário aqui, de propósito** (pedido do dono): a aba Produtos leva a
  `/produtos/novo`, o mesmo `FormularioProduto`. Duas telas para o mesmo cadastro acabariam
  divergindo. Um catálogo manual de produtos por fornecedor foi cogitado e descartado.
- **Fornecedor usado por produto não é excluído** (`ProdutoFornecedor` é `Restrict`): a ação
  conta os vínculos e devolve o recado em vez de deixar o banco estourar um erro de chave.
- **Marca é sempre MAIÚSCULAS**, como o campo Marca do produto. O cadastro ainda **não** alimenta
  esse campo (segue texto solto); é o próximo passo, junto de `ProdutoConcorrente.concorrenteId`
  — ambos mexem em arquivos com trabalho não commitado.
- **`opcional`, `decimal`, `ehUrlSegura`, `errosPorCampo`, `lerCampos`, `cnpjOpcional`** moram em
  `src/lib/validacao.js` (arquivo `"use server"` só exporta função assíncrona, então
  `produtos/acoes.js` não tinha como emprestá-los). `produtos/acoes.js` ainda tem a cópia dele.
  **`opcional` trata `""` E campo ausente como nulo:** campo desabilitado (a Inscrição Estadual
  com "IE isento" marcada) o navegador simplesmente não envia, e sem isso o formulário inteiro
  era recusado com "expected string, received undefined".
- **As migrations `20260918_tabelas_cadastros` e `20260918_tabelas_clientes` foram editadas à
  mão:** o `migrate diff` propôs `DROP INDEX` do índice de trigramas e de
  `ProdutoColetado_coletadoEm_idx`, que só existem no SQL, **nas duas vezes**. Aplicar o diff cru
  derrubaria a busca de Mercados de 15 ms para 600 ms. O sufixo `t` mantém a ordem depois de
  `20260918_produto_concorrente`.
- Depois de migrar, `npx prisma generate` **e reiniciar o servidor** (a armadilha de sempre).
- **Formulários daqui enviam a mão (`onSubmit` + `startTransition(() => acao(dados))`), não com
  `<form action>`.** O React 19 limpa o formulário depois de uma action de formulário e devolve
  cada campo ao valor inicial. Achado no primeiro teste do Cliente: num Salvar recusado (CNPJ
  inválido) a lista "Tipo da Pessoa" voltava sozinha para "Física" enquanto a tela seguia
  mostrando os campos de Jurídica — e reenviar gravaria o tipo errado. O truque do
  `FormularioProduto` (guardar o enviado como valor inicial) não alcança lista nem caixa de
  marcação. Também corrigido no `FormularioParceiro`, onde a lista de fonte de coleta voltava
  ao valor salvo depois de um erro.

### Clientes

Pedido do dono em 18/09/2026, desenhado a partir da tela "Cliente ou Fornecedor" do Bling com
caixas vermelhas no que aproveitar. **Cliente é só cliente, pessoa física OU jurídica — não se
mistura com fornecedor** (o Bling junta os dois numa tela).

- **Campos** (`Cliente`, `ClienteEndereco`, `ClienteContato`): Nome, Tipo da Pessoa, CPF ou CNPJ
  (um campo só, rótulo e validação trocam com o tipo), Cliente desde (hoje por padrão),
  telefones, e-mails (vários, ver "Reorganização" abaixo), observações, situação. **Só pessoa física:** Sexo e Naturalidade. **Só
  pessoa jurídica:** Fantasia, Código de regime tributário (1, 2, 3 da NF-e; nulo = "Não
  definido"), Inscrição Estadual, IE Isento e Inscrição Municipal. O campo **Contribuinte** do
  Bling estava fora das caixas e **não entrou**.
- **Os campos dos dois tipos ficam montados e só ocultos (`hidden`)**: trocar de tipo e voltar não
  perde o digitado. **O servidor zera o que não é do tipo salvo**, então nada de jurídica fica
  gravado num cliente que virou física (conferido no banco). IE Isento marcada limpa a
  Inscrição Estadual.
- **Documento único por cliente** (`documento @unique`, guardado formatado). **Obrigatório no
  cadastro desde 19/09/2026**, assim como o nome: CPF para pessoa física e CNPJ para jurídica, e o
  recado diz qual (`Informe o CPF.`). A regra é do formulário e da ação; a **coluna continua aceitando
  nulo**, então um cliente antigo sem documento não quebra a leitura — só não salva de novo sem
  preenchê-lo. CPF e CNPJ inválidos, e sequência repetida (111.111.111-11), são recusados.
- **Endereço em duas abas, Geral e Entrega** — o dono trocou a "Cobrança" do Bling porque o
  endereço do cliente nem sempre é o de entrega. **"Mesmo endereço do Geral" vem marcada e, marcada,
  NÃO se grava linha de Entrega** (uma cópia ficaria velha quando o Geral mudasse); desmarcada,
  grava; marcar de novo e salvar apaga a linha. As duas abas ficam montadas, e um ponto vermelho
  no título avisa de erro numa aba escondida.
- **Lupa do CEP = ViaCEP** (`buscarCep` em `acoes-clientes.js`). **Só o CEP sai daqui.** O valor
  vem do navegador, então é reduzido a 8 dígitos ANTES de entrar na URL (a base é fixa). É
  auditado em `LogIntegracao` (`Servico.VIACEP`), **sem o CEP no log** — o endpoint gravado é o
  modelo `/ws/{cep}/json/`. O ViaCEP responde 200 com `{"erro": true}` para CEP que não existe.
  Falha nunca trava o cadastro: devolve o recado e o operador digita. Preenche UF, cidade,
  bairro e endereço; **número e complemento ficam** com o operador.
- **Contatos ficam dentro do cliente** (sem item de menu): a lista mora no estado da tela e vai
  num campo oculto JSON; o servidor troca a lista inteira numa transação. **Contato digitado e
  não incluído entra junto no Salvar** (com aviso na tela) — descartar em silêncio perderia o que
  acabou de ser escrito.
- **Reorganização do formulário, 19/09/2026 (pedido do dono, feito pela frente Agente 1):**
  - **Quatro abas** — Dados cadastrais, Endereço, Contato, Dados adicionais —, no lugar dos quatro
    cartões empilhados (ver "Abas para agrupar um formulário", em "Padrões do projeto").
  - **Tipo da Pessoa** saiu da grade e virou **duas opções lado a lado no fim da barra das abas**
    (`EscolhaDoTipo`), visíveis em todas elas: o tipo decide o que aparece em três abas (Fantasia e IE
    na primeira, Sexo e Pessoas de contato em Contato). Foi pedido "ao lado do título" quando eram
    cartões; com abas, a barra é o título. São `<input type="radio" name="tipoPessoa">` de verdade,
    escondidos (`sr-only`), então entram no envio como o `<select>` entrava.
  - **"Cliente desde"** foi para "Dados adicionais".
  - **Vários telefones e e-mails** (`ListaDeValores`): um `<input>` por linha, todos com o mesmo
    `name`, lidos com `formData.getAll`. **O primeiro é o principal** e continua em
    `Cliente.telefone`/`email`; os demais vão para `telefonesAdicionais`/`emailsAdicionais`
    (`String[]`, migration `20260919_cliente_telefones_emails`). **Aditiva de propósito:** a outra
    frente usa o mesmo banco com o client antigo, e coluna nova com padrão não a quebra. Linha em
    branco sai, e-mail repetido (sem diferenciar caixa) vira um só, e o limite é 10 de cada.
    **Telefone segue o padrão de "Padrões do projeto"** (grava só dígitos, mostra `(54) 98899-0008`),
    e vale também para o telefone da pessoa de contato.
  - **Sexo e Naturalidade** foram para a seção **Contato** e só aparecem para pessoa física.
  - **"Pessoas de contato" só existe para pessoa jurídica.** Fica montada e oculta na física, mas
    **o servidor nem lê a lista e apaga a gravada** quando o tipo é física, como faz com os demais
    campos do outro tipo. Trocar para física e salvar por engano perde os contatos.
- **Transportadora preferida** é UMA, do cadastro de Transportadoras (`Restrict`). **Transportadora
  em uso por cliente não é excluída**, e o recado diz quantos clientes usam. Editar um cliente
  mantém na lista a transportadora que ele já tem mesmo se estiver inativa — senão salvar apagaria
  uma preferência que a tela nem mostrou.
- **Condições de pagamento VOLTARAM em 13/11/2026** (pedido do dono ao ver a Condição da proposta só com "Sem condição da
  lista"): cartão "Condições de pagamento" em Cadastros (`/cadastros/condicoes`, `TabelaSimples` com edição na linha, recurso
  `tela.cadastros.condicoes`), ações `salvarCondicao`/`excluirCondicao` (recusa a condição usada em proposta, que ficaria sem
  condição em silêncio) e o campo **"Condição de pagamento preferida"** (UMA, select) na aba Dados adicionais do Cliente, que a
  proposta já usava (`condicoesPreferidas`, primeira). A lista de clientes de antes deixou de ser lista na tela: o Salvar grava
  `set` com a escolhida (só quando o formulário traz o campo). Migration `20261113c_condicoes_de_pagamento_iniciais` (só dados,
  `ON CONFLICT DO NOTHING`) traz 11 condições sugeridas. Ordem pelo número ("7 dias" antes de "14 dias"): `ordenarCondicoes`
  (`src/lib/condicoesDePagamento.js`) em toda lista. O texto abaixo é o da remoção de 21/09.
- **Condições de pagamento REMOVIDAS em 21/09/2026 (pedido do dono: "a seção pode ser removida").**
  Saíram o cartão, a rota, a tabela, as ações `salvarCondicao`/`excluirCondicao` e **o campo "Condições
  de pagamento preferidas" do cliente** (sem cadastro, ele ficaria com uma lista vazia para sempre). **O
  banco NÃO mudou**: a tabela `CondicaoPagamento` e a relação `Cliente.condicoesPreferidas` continuam no
  schema, sem uso, porque apagá-las é migration (regra do schema). **`salvarCliente` não toca mais na
  relação**: gravar `set: []` apagaria em silêncio o que já estivesse ligado. Limpar o schema fica para a
  próxima migration de quem mexer nele. **O campo de TEXTO "Condições de pagamento" do fornecedor
  (`Fornecedor.condicoesPagamento`, o que ele negociou) é outra coisa e ficou.**
- **Dado pessoal (LGPD):** CPF, endereço e telefone ficam só no Postgres local e entram nos
  dumps do `npm run backup` (que ficam em `dados/`, fora do git). Nada vai a marketplace ou ERP.
- `npm run teste:cadastros`: 88 asserções (CPF, CNPJ, CEP, telefone, CNPJ obrigatório do fornecedor, a ligação fonte → cadastro e as
  indicações dos vínculos salvos; a parte
  do banco usa fontes de teste e as apaga).

**Pendências combinadas com o dono (não implementadas):**

- **Sintegra para pessoa jurídica** ("faremos essa integração depois"): puxar os dados da
  empresa pelo CNPJ. Encaixe pensado: botão ao lado do CNPJ (como a lupa do CEP), ação
  `buscarCnpj` no molde de `buscarCep` (validar antes com `validarCnpj`, base fixa, teto de tempo,
  `LogIntegracao` com um novo `Servico`, só o CNPJ sai daqui). **A decidir na hora:** qual
  serviço (o Sintegra é por estado e, até onde se sabe, não tem API pública única; pode ser
  preciso intermediário, com custo ou limite) e se o retorno sobrescreve ou só completa vazios.
- **Cobrança como terceira aba de endereço**, se ele quiser; **Contribuinte**; e as ideias que
  ficaram de fora do menu: Vendedores, Categorias de produto, Naturezas de operação (fiscal) e
  Depósitos.

## Ferramentas: imagem para SVG

Pedido do dono em 20/09/2026: bloco novo no menu, `/ferramentas`. **A barra lateral só tem o ícone e
o texto "Ferramentas", SEM cascata; as ferramentas aparecem como CARTÕES na própria página**
(`src/lib/ferramentas/catalogo.js` é a lista; `CartaoDeAtalho`, em `src/components/ui/`, desenha o
cartão, no desenho da grade "Personalizar" do Claude que o dono mostrou). É um **teste de desenho**:
**se ficar bom, vira o padrão das páginas de bloco do sistema** (**o dono aprovou e Cadastros passou a usar o mesmo desenho em 21/09/2026**; os outros blocos não têm telas
internas).
Sem submenu, a tela de cada ferramenta tem um link "← Ferramentas" para voltar.

O motivo imediato foi o **logo real do Mercado Livre**: `public/marcas/mercado-livre.svg` era um
marcador (as letras "ML" sobre um quadrado amarelo, 349 bytes). Foi substituído pelo logo gerado
**pela própria ferramenta**: 447×447, **fundo transparente** (o quadrado amarelo da imagem foi
removido; sobra o oval com o aperto de mãos), 5 caminhos, 7,6 KB, cores exatas `#2D3277 #FFD100
#FFFFFF`, erro médio de pixel 2,01 de 255. O `canais.js` o mostra via `next/image` a 22 e 16 px.

**O que o dono decidiu (20/09/2026) — só para LOGOS:**
- **Sem campos na tela.** Saíram o "Tipo de imagem" (logo, ilustração, foto, preto e branco), as
  "Opções avançadas" (cores fixas, limite de cores, transparência) e o botão "Converter": a conversão
  **começa ao escolher a imagem**. Só existe a receita de logo (`OPCOES_LOGO`).
- **Fundo sempre transparente** e **cores exatas**, os dois automáticos (ver "Como é montado").
- **Sem "Trocar cores"** e **sem redimensionar**. Só duas aparências: as **cores originais** e a
  **fosca** (cinza + 50% de opacidade, um filtro CSS sobre o mesmo arquivo, sem segundo SVG), com um
  botão "Cores originais | Fosco" na prévia. `LogoSvg` (`src/components/ui/`) tem o `estado`.
  **Quando usar o fosco (por exemplo o logo do Bling com o canal em falha) o dono ainda vai decidir:
  nenhuma tela existente o usa.** Quem já tem `<img>` ou `next/image` soma `CLASSE_LOGO_FOSCO`.
- **Salvar no banco: implementar o resto e ESPERAR O AVISO DO DONO** ("quando tiver tudo pronto e
  testado, eu te aviso"). Desenho combinado: tabela no Postgres com o texto do SVG (nome + busca,
  **sem tipo/categoria**), biblioteca listada em Ferramentas, rota que serve o SVG por nome e
  download. **Ainda NÃO existe** a tabela, a migration, o botão "Salvar" nem a biblioteca. **A
  migration segue a regra do schema** (uma sessão por vez, `git merge main` antes, e o dono ainda
  não confirmou que o Agente 1 não tem migration pendente).

**O dono indicou três repositórios; nenhum serve** (GitHub API e npm, 20/09/2026). Nenhum tem script de
instalação suspeito nem chamada de rede: o problema é utilidade e manutenção, não malícia.
- `ialoig/nodejs-png2svg`: **não vetoriza**. Compacta o PNG em RLE e gera um retângulo de 1 px por
  sequência de pixels iguais. Sem licença, 8 commits, parado desde set/2023.
- `kagof/pixel-perfect-svg`: **não vetoriza**, troca cada pixel por um retângulo (é para pixel-art).
  MIT, 5 commits, parado desde out/2021, dependências de 2021.
- `rameez543/png-to-svg`: só uma **interface React sobre `potrace-wasm`**, que é **GPL-2.0** e de
  **uma cor só** (silhueta): perderia as 4 cores do logo. Sem licença, sem testes, 9 commits. Exibe o
  SVG com `dangerouslySetInnerHTML`.

**Motor: `@visioncortex/vtracer` (WASM, sem binário nativo), no servidor.** Repositório oficial com
7 mil estrelas e push do próprio dia; MIT OR Apache-2.0. Escolhido por benchmark (20/09/2026,
rasterizando o SVG de volta contra o original com o `sharp`):

| Amostra | VTracer | imagetracerjs (Unlicense, JS puro, parado desde nov/2023) |
| --- | --- | --- |
| Logo do ML, 447×447 | **8 KB, 6 a 8 caminhos**, erro 3,2 (**2,0 com paleta fixa**) | padrão: 72 KB, 490 caminhos, erro 3,0; detalhado: 489 KB, 3.444 caminhos |
| Foto de produto, 700×700 | 3,6 a 4,5 s, 0,6 a 1,3 MB | 2,4 a 2,9 s, 1,9 a 7,3 MB |
| Ícone com degradê e sombra translúcida | **pior**: erro ~11 (cores chapadas) | melhor: erro 2 a 4 |

- **Limite conhecido:** degradê e sombra translúcida saem achatados (cores chapadas), porque a receita
  é só a de logo e a paleta é fixada. Se um dia isso doer, o plano B é o `imagetracerjs` (**não instalado**).
- **O pacote npm é ALFA** (`1.0.0-alpha.4`, 4 versões em jul-ago/2026, **sem atestado de procedência**).
  Por isso: versão **exata**, sem `^`, instalada com `--ignore-scripts`; lidos os 8 arquivos
  publicados. O JS só lê o próprio `.wasm`, e o WASM só importa funções de conferência de tipo
  (nada de arquivo, rede, relógio ou aleatoriedade): fica isolado. **Ao atualizar, reler o que mudou.**
- **Cores exatas: o vtracer sozinho as aproxima** (`#FEE500` em vez de `#FFE600`, `#FCFCFD` em vez de
  branco, `#313676` em vez de `#2D3277`), e uma marca tem cor definida. A opção `palette` dele resolve, e
  a ferramenta a alimenta **sozinha**, detectando as cores da própria imagem (`coresDaImagem`, em
  `src/lib/ferramentas/pixels.js`). Descobertas que custaram caro:
  - **Cada balde de 6 bits guarda a cor exata mais votada** (voto de maioria), e não a média: a média de
    um balde que mistura `#FFFFFF` com pixels de borda daria um quase-branco.
  - **Mistura de anti-aliasing não é cor** (`ehMistura`): a borda de um logo de 3 cores gera dezenas de
    misturas, e no logo do ML seis delas (`#D7D8E4`, `#A5A7C4`, `#E3BC21`...) passaram como cor e o SVG saiu
    com uma camada lilás fantasma. Descarta-se a cor que fica a até 40 da reta entre duas aceitas e tem
    menos de 8% dos pixels da menor das pontas (o limite protege um laranja de detalhe entre amarelo e vermelho).
  - **Tom parecido não é ruído** (`ehRuido`): até 16 de distância é a mesma cor; entre 16 e 48 só é ruído se
    tiver menos de 10% dos pixels da vizinha. Uma regra só de distância engolia o dourado `#FFD100`, que fica a
    21 do amarelo `#FFE600`.
- **Fundo transparente** (`pixels.js`): se a imagem já tem transparência, nada é apagado. Se a **borda** é de
  uma cor só (85% dos pixels da borda a até 36 da mais comum), apaga-se a região dessa cor **que toca a
  borda**: o branco DENTRO de um contorno é da arte e fica. Fundo em degradê ou foto **não é apagado às
  cegas** (apagar comeria o logo); a tela avisa "o fundo não é de uma cor só, então foi mantido".
  - **A borda do anti-aliasing é desmisturada** (`refinarBorda`), e não apagada em camada fixa: o pixel entre
    o fundo e o desenho é `fundo + p·(cor − fundo)`; acha-se a cor da paleta que melhor o explica e, se
    `p ≥ 0,5`, ele fica com essa cor, senão vira transparente. Sem isso, um pixel meio azul e meio
    amarelo-de-fundo caía no dourado e o logo de contorno azul ganhava um **filete dourado**; e uma camada
    fixa de halo afinava o contorno.
  - Imagem de uma cor só (tudo seria fundo) dá o recado "toda transparente".

**Como é montado**
- `src/lib/ferramentas/presetsSvg.js` (constantes e a receita de logo, sem imports: tela e servidor o
  leem), `src/lib/ferramentas/pixels.js` (fundo e cores, sem imports, testável sozinho) e
  `src/lib/ferramentas/imagemParaSvg.js` (só servidor: `sharp` e o WASM). A Server Action
  (`src/app/ferramentas/acoes.js`) só confere o envelope; a tela é `src/components/ferramentas/ImagemParaSvg.jsx`.
- **O vtracer nunca recebe o arquivo do usuário.** Quem decodifica é o `sharp` (libvips), que reduz o
  lado maior a 2048 px (o WASM roda **na thread do servidor** e bloqueia durante a conversão: um logo leva
  menos de 1 s, mas uma foto de 700 px levou 4 s) e aplica a orientação do EXIF. O WASM só vê RGBA.
- **Tipo pelos BYTES** (PNG, JPEG, WebP), nunca pelo `type` do navegador nem pela extensão. Limite de
  10 MB (o corpo de Server Action aceita 24 MB), conferido na tela, na action e na lógica.
- **Teto de pixels (40 milhões) conferido pelo cabeçalho, ANTES de decodificar.** O `sharp` lê as
  dimensões de um PNG falso de 50.000×50.000 sem reclamar e só recusa no decodificador, com um "arquivo
  corrompido" que não diz o que houve. A bomba real do teste é um PNG **válido** de 7000×6000 que
  comprime a 40 KB.
- **O SVG de saída é conferido** (`motivoDeSvgInseguro`: sem `<script>`, `<foreignObject>`, `<image>`,
  `<use>`, `on...=`, `href`, DOCTYPE) e mostrado só por `<img src="blob:...">`, **nunca**
  `dangerouslySetInnerHTML`. Nada é gravado em disco nem no banco, e o download é um `Blob` no navegador.
- **`sharp` e `@visioncortex/vtracer` estão em `serverExternalPackages`** (`next.config.mjs`): o pacote do
  wasm-pack lê o próprio `.wasm` do disco, e empacotado o caminho se perde (o mesmo defeito do `pdf-parse`).
- **`sharp` agora é dependência DECLARADA.** Antes só existia como opcional transitiva do `next` e
  sumiria num deploy Linux/VPS. Fixado em **0.35.5** desde 07/10/2026: a 0.35.3 tinha aviso ALTO (libheif) e a
  0.35.4 outro (librsvg, GHSA-wq5f-xc86-pv6w).
- **Testes:** `npm run teste:svg`, 60 asserções, sem rede e sem banco, com as imagens geradas pelo
  próprio `sharp`. Cobre a bomba de descompressão, SVG e HTML disfarçados de imagem, PNG truncado,
  foto girada por EXIF, fundo transparente (amarelo, branco, já transparente, degradê), o branco de
  dentro do logo preservado, ausência de filete dourado na borda, cores exatas e SVG de saída perigoso.

**`npm audit` (20/09/2026) acusou avisos que JÁ existiam, fora desta feature** (o `sharp` e o VTracer
não aparecem): **`next` 16.3.1 com dois avisos CRÍTICOS de execução remota** (um específico de servidor
Windows; correção 16.3.5, sem mudança de versão maior), `image-size` (alto, usado no upload de imagens de
produto) e outros menores. **Resolvido em 07/10/2026** (Task 1 da migração para a VPS): `next` e
`eslint-config-next` 16.3.8 (o audit daquele dia já estendia a faixa crítica até 16.3.7), `sharp` 0.35.5 e
`image-size` 2.0.4; lint e os testes extracao, svg, cotacao, loja-integrada, cadastros, imagens e li-sync
passaram. Os avisos que sobraram são de ferramentas de desenvolvimento (`prisma` CLI, `eslint`), que não rodam
no site. **O dev server também escuta na rede local** (`Network: https://<ip>:3001`).

## Ferramentas: cotação do dólar

Pedido do dono em 21/09/2026: uma tela em Ferramentas (`/ferramentas/cotacao-dolar`, cartão em
`src/lib/ferramentas/catalogo.js`) que coleta o dólar do dia e o mostra em gráfico, para uso no sistema
interno. **Por que interessa à loja:** o custo dos fornecedores (a "reserva" da Fortek é o que ainda vai
chegar) e os preços dos concorrentes seguem o câmbio, e o sistema só tem valores em reais. **Bitcoin e
euro ficaram de fora** (o dono ficou só com o dólar; bitcoin não tem ligação com o custo da loja).

**O que o dono decidiu:** só o dólar; **não guardar no banco agora** (o BC guarda o histórico inteiro;
sem migration e sem tocar no schema); **gráfico em SVG próprio, sem biblioteca** (nenhuma dependência
nova). Guardar a cotação e usá-la em outras telas (custo do fornecedor, margem) fica para quando houver
uma tela que a use.

**Fontes (conferidas em 21/09/2026, todas sem chave):**
- **PTAX do Banco Central** (Olinda, `CotacaoDolarPeriodo`): o dólar oficial, **um valor por dia útil**
  (fecha por volta das 13h), com o histórico inteiro. Alimenta o gráfico (a **venda**) e a tabela dos
  últimos dias. **A data na URL é `MM-DD-AAAA`**; fim de semana e feriado não têm linha, e por isso o
  gráfico espaça os dias úteis por igual, sem eixo de calendário.
- **AwesomeAPI** (`/json/last/USD-BRL`): a cotação de **agora**, em tempo real. **Passou a recusar com
  429 (`QuotaExceeded`) depois de poucas consultas sem chave** — medido no mesmo dia em que a tela foi
  feita, e o aviso de limites dela nem abre. Com chave gratuita (cadastro em awesomeapi.com.br) são 100 mil
  consultas por mês, enviada no header `x-api-key`. **O token vai na linha `AWESOMEAPI_TOKEN` do `.env`** (ver
  "O token da AwesomeAPI" abaixo).
- **Reserva do "agora": o último boletim do PTAX** (`CotacaoMoedaPeriodo`, moeda USD). O BC divulga de hora
  em hora, das 10h às 13h. Quando a AwesomeAPI falha, o cartão "Dólar agora" mostra o boletim e diz isso
  ("boletim do BC de 21/09 13:06"), e a AwesomeAPI fica **10 minutos de lado** em vez de gastar 2 s de
  espera a cada clique. **Depois das 13h o "agora" do boletim é igual ao PTAX do dia**: o tempo real só vem
  com a chave. O boletim não traz máxima, mínima nem variação do dia, e o cartão não as mostra.

**Como é montado**
- `src/lib/ferramentas/cotacao.js` (**sem imports**, lido pela tela, pela Server Action e pelo teste):
  períodos (7 dias, 30 dias, 90 dias, 1 ano), URLs, leitura das respostas, variação e a conta do gráfico.
  **Linha do PTAX fora do formato é descartada** (zero, negativo, texto no lugar de número, data ruim), e
  resposta sem nenhuma linha boa vira erro: nunca gráfico com lixo. `Number("")` é 0, então
  `numeroPositivo` recusa vazio e espaço antes de converter.
- `buscarCotacaoAcao(periodo, forcar)` em `src/app/ferramentas/acoes.js`. **Do navegador só vem o período**,
  conferido contra a lista (`intervaloDoPeriodo`); os endereços são fixos. Tempo limite de 8 s e teto de
  2 MB por resposta. As duas consultas são independentes: uma falhar não derruba a outra, e só as duas
  juntas dão erro. **Memória de 1 h para o PTAX e de 60 s para o "agora"**, só de resposta boa (falha de rede
  não fica grudada); o botão Atualizar ignora a memória. **A "data de hoje" é a de `America/Sao_Paulo`**:
  perto da meia-noite o UTC já é o dia seguinte.
- **A primeira carga vem pronta do servidor** (`page.jsx` chama a ação e passa o resultado): sem tela vazia
  e sem `setState` em efeito. Depois só se consulta ao trocar o período ou apertar Atualizar.
- **Sobe é vermelho, desce é verde**: é o que importa a quem compra em dólar (a alta encarece o custo do
  fornecedor). O inverso de um gráfico de bolsa, e a tela diz isso.
- **O gráfico é desenhado na largura real do quadro** (`ResizeObserver`), não num `viewBox` que encolhe:
  no celular o texto dos eixos ficaria ilegível. **O eixo Y não começa do zero** (o dólar varia centavos e
  a linha ficaria reta). Valor e data do ponto aparecem numa linha **acima** do gráfico, não num balão:
  serve igual ao mouse e ao teclado (setas percorrem os dias, Esc volta ao último).
- **O token da AwesomeAPI vai SÓ no `.env`** (`AWESOMEAPI_TOKEN=`, linha já criada vazia no `.env` e no
  `.env.example`). **Pedido do dono em 21/09/2026**: ele pediu a linha no `.env`, e uma primeira versão
  criou por engano um cartão na tela para colar o token, guardado cifrado em `dados/config/`; foi **removida**
  a pedido dele, para não haver dois lugares onde o token possa estar. `buscarAgora` lê
  `process.env.AWESOMEAPI_TOKEN` a cada consulta, mas **o `.env` só é relido na partida do servidor**:
  depois de colar o token, reiniciar. Sem token (ou com token recusado), o "agora" cai no boletim do BC.
  - **Lição que ficou da versão removida:** o `next dev` **imprime no terminal os argumentos de toda Server
    Action** (`salvarTokenAcao("...")`), então segredo passado a uma ação sai inteiro no log. Mandar num
    `FormData` faz o log mostrar só `({})`. Vale para qualquer segredo, em qualquer tela.
- **`Card className="p-0"` NÃO zera o padding**: a classe `p-5` do próprio `Card` também vale e vence.
  Para uma caixa sem padding (a tabela dos últimos dias), usar um `<div>` com as mesmas classes de borda.
- **Sem `LogIntegracao`.** O enum `Servico` não tem valor para o BC nem para a AwesomeAPI, e acrescentar é
  migration (o dono pediu sem schema). A regra "toda chamada externa é auditada" fica **em aberto** aqui e
  entra junto com o banco, se um dia a cotação for guardada. Falha vai para o log do servidor
  (`[cotacao] ...`).
- **Testes:** `npm run teste:cotacao`, 86 asserções, sem rede e sem banco: datas (virada de mês e de ano,
  bissexto, meia-noite em São Paulo), período fora da lista recusado, PTAX e boletim com resposta boa, fora
  de ordem, repetida, com lixo e vazia, "agora", variação e as coordenadas do gráfico (um ponto só, série
  reta, série vazia, 250 dias, quadro minúsculo).

## Ferramentas: Licenças Softwares (06/11/2026, NO AR na VPS desde 06.11.2026.72)

Pedido do dono (spec `docs/superpowers/specs/2026-11-05-licencas-softwares-design.md`, plano
`docs/superpowers/plans/2026-11-05-licencas-softwares.md`): tirar das planilhas do Google o controle das licenças que a
4hobby revende (LightBurn por chave, Mach3 por arquivo) e saber, na hora de vender, **qual chave tem vaga livre**. Tela
`/ferramentas/licencas` (cartão em Ferramentas, recurso `tela.ferramentas.licencas`; baixar o arquivo pede
`acao.ferramentas.licencas.arquivo`; excluir pede o nível `excluir`). Linha-guia: o operador vê primeiro as vagas livres e
se a leitura do portal é recente; a ação principal é **Vincular cliente**.

- **Onde mora:** migration `20261105_licencas_softwares` (Software, Licenca, LinhaDeLicenca, AtivacaoDeLicenca,
  ArquivoDeLicenca, LeituraDoPortal; `Servico.LIGHTBURN`; semeia LightBurn e Mach3 com ids fixos `lightburn`/`mach3`);
  regras puras em `src/lib/ferramentas/licencas/regras.js`, banco em `banco.js`, zip em `arquivos.js`, leitura do portal
  em `portal.js` + `esquema.js` + `chave.js`, importação em `importacao.js`; tela em `src/components/ferramentas/licencas/`;
  aba "Licenças (N)" no cadastro do Cliente; cartão "LightBurn" em Integrações (gera a chave da extensão).
- **Vaga livre só pelo portal:** `permitidas − PCs ativos` lidos da Cryptlex. Licença nunca lida mostra "não lida",
  nunca "3 livres" (vender vaga ocupada é o pior erro da tela). As "3 linhas" vazias são desenho: a linha só existe no
  banco com cliente.
- **Casamento linha ↔ PC pelo nome do PC** (sem caixa, sem `\t\r`). Dois PCs com o mesmo nome, ou duas linhas com o mesmo
  nome de PC, viram **empate e ninguém casa** (o "!" diz "Nome de PC repetido"); PC sem linha aparece em "PCs sem
  cliente" com "Atribuir à linha…".
- **Arquivo do Mach3 em `Bytes` no banco, com versões que nunca são apagadas** (o dump vai ao R2, a pasta não). Upload
  aceita o `.dat` solto ou um `.zip` com um único arquivo (zip escrito à mão, sem dependência); sha256 conferido no
  upload e no download (soma que não confere: a rota recusa com 500 e o texto). Arquivo novo vira a versão seguinte e a
  atual; na importação, um arquivo diferente entra como versão nova SEM virar a atual.
- **Leitura incompleta não marca sumido:** a extensão manda `completa: false` quando uma página do portal falha; só a
  leitura completa marca PC e chave sumidos, **inclusive a chave da planilha que o portal nunca trouxe** (é assim que o
  dono vê as chaves mortas: a planilha tem 81, o portal 78). A leitura nunca toca linhas, renovação, observações nem arquivos; o
  Core/Pro não existe no portal (medido) e fica o que o dono digitou ou a planilha trouxe.
- **Extensão "Rise LightBurn"** (`extensao-lightburn/`, molde da do AliExpress): lê a API que a página do portal usa
  (`api.cryptlex.com/v3/me/licenses` e `/v3/me/activations`, token `localStorage.CTX_AT`, que vale 1 hora e se renova
  ao recarregar a página), **só GET**, e manda ao Rise pelas rotas `GET/POST /api/licencas/lightburn/{estado,importar}`,
  autenticadas pela chave `rise_lb_…` (só o hash no banco) e liberadas no Caddyfile fora do Tinyauth, caminhos exatos.
  Nunca manda e-mail/nome de quem está logado nem a localização dos PCs. Medição em `extensao-lightburn/MEDICAO.md`.
  Leitura real conferida em 06/11/2026 rodando o código na aba do portal: 78 chaves, 102 PCs, 4 chamadas, 53 s.
- **Depois de uma ação a tela chama `router.refresh()`** (padrão das telas do Rise): o `revalidatePath` sozinho não
  redesenhou a lista no Next 16. O menu ⋮ das linhas abre em posição fixa (dentro da tabela com rolagem ele ficava
  cortado). A coluna Chave mostra o começo da chave (o resto ao passar o mouse; o Copiar leva inteira).
- **Importação (uma vez, idempotente):** `scripts/importar-licencas.js` lê as abas "Licencas em geral" e "Licencas
  maquinas 4hobby" (nunca a "Link controle licencas", que guarda a senha do portal) e a "Página1" do Mach3, com as
  mesclas preenchidas para baixo, mais a pasta de clientes do Mach3 e o PDF de instruções. Linhas idênticas entram todas;
  documento inválido ou ausente vira `nomeAnotado` com o motivo na observação; arrastão do Excel (CPF que só muda no último
  dígito, mesmo nome) usa o primeiro válido. **Rodada na cópia do PC em 06/11/2026:** 89 licenças (81 LightBurn, 8 Mach3),
  131 linhas, 72 clientes criados, 8 arquivos (download conferido idêntico ao original), 46 linhas sem cliente (43 sem
  CPF, 3 com CPF inválido). Arquivos em `dados/licencas-importacao/` (fora do git). **Na VPS** (deploy 06.11.2026.72, a
  pedido do dono: "Subir"): a mesma importação, com o mesmo resultado (os arquivos foram por `tar` na conexão SSH e ficaram
  em `/srv/rise/app/dados/licencas-importacao/`); 2ª passada sem nada novo; download do ALTAVE pelo site idêntico ao
  original; a rota da extensão responde 401 em JSON sem a chave (fora do Tinyauth) e o download continua atrás do login.
- **Não medido:** a extensão instalada de verdade no Chrome do dono enviando ao Rise (o lado do Rise está testado e a
  leitura do portal foi conferida à parte).
- **Testes:** `npm run teste:licencas` (109) e `npm run teste:extensao-lightburn` (13).

## Rodar na VPS (migração de 08/10/2026)

O Rise de produção roda numa VPS da Hostinger (KVM 2, Ubuntu 26.04), em **https://rise.4hobby.com.br**, com login na
frente de tudo. Spec: `docs/superpowers/specs/2026-10-07-migracao-vps-hostinger-design.md`; plano:
`docs/superpowers/plans/2026-10-07-migracao-vps-hostinger.md`. **A virada aconteceu em 09/10/2026 (06:25 a 07:25): o banco de verdade é o da VPS.** O PC recebeu o dump final, e hoje o
  banco e `dados/` do PC são uma CÓPIA para desenvolver: o que se muda lá se perde na próxima `copia:atualizar`. **Nunca
  ligue o worker NORMAL no PC** (coletar nos dois lados duplicaria a varredura; quem coleta é o worker da VPS). A única
  exceção é `npm run worker:pc`, restrito às fontes marcadas e apontado para o banco da VPS (ver "Fonte que bloqueia a VPS"). Janela de volta
  atrás até 11/10/2026: na VPS ficam `dados/produtos.antes` e `dados/coleta.antes` (as pastas do ensaio) e os dumps
  `ensaio-antes-da-virada.dump` e `pc-final-da-virada.dump` em `dados/backup/`; **apagar tudo isso depois da janela**. O
  snapshot da Hostinger de 09/10 06:25 expira em 10/10.

- **O que a virada ensinou** (09/10/2026): (1) o Git Bash do PC **não tem `rsync`**: arquivos vão por `tar` dentro do
  `ssh` para pastas `.novo`, conferidas por contagem e bytes e trocadas com a VPS parada; (2) `pg_dump`/`pg_restore` recusam o
  `?schema=public` do `DATABASE_URL` do Prisma: dentro do contêiner use `"${DATABASE_URL%%\?*}"`; (3) `docker compose
  run/exec` sem `-T` ou sem `< /dev/null` engole o resto de um script passado ao `ssh bash -s`; (4) o dump do PC traz os
  tokens dos apps do PC: depois do restore, apagar as `Conexao` do ML e do Bling e **conectar de novo pela tela**
  (a Loja Integrada, de token fixo, fica); (5) **o Banco Central (Olinda) responde 403 a qualquer pedido com `$select` a
  partir da VPS** (IP de datacenter; um campo só e a vírgula codificada também), e 200 ao mesmo pedido sem ele, por isso a
  cotação do dólar não usa `$select`; (6) para rodar um script do projeto dentro do contêiner, registrar o resolvedor
  (`register(new URL("file:///app/scripts/resolver-alias.js"), pathToFileURL("/app/"))`) antes de importar `@/lib/...`.
  A primeira varredura na VPS (Easytronics, 356 produtos) levou 13 min sem bloqueio, e nenhuma das 23 fontes bloqueou o IP.
- **Outra sessão do Claude pode religar o PC.** Em 09/10/2026 a sessão `Rise_Manager` subiu servidor e worker no PC no meio
  da virada (06:47 e 06:48) e o `copia:atualizar` recusou, corretamente. Quem religar o PC: servidor sim, **worker normal nunca**.
- **Fonte que bloqueia a VPS: "Varrer pelo PC"** (decidido com o dono em 09/10/2026, a pedido: a Oceantech, cuja
  Cloudflare desafia o IP de datacenter e deixa passar o de casa; outros virão). Em vez de copiar dados entre os bancos,
  **o worker do PC grava direto no banco da VPS**, então não há merge e os produtos aparecem na VPS na hora.
  - **DESDE 11/10/2026 a marca nasce na tela de testar fonte** (caixa "Varrer pelo PC", `FormularioFonte.jsx`, param `varridaNoPc` de `salvarFonteInterna`; fonte testada, robots lido, nasce pausada) ou no botão "Cadastrar para varrer pelo PC" quando o teste falha. **O botão "Varrer pelo PC" em toda linha da lista SAIU** (pedido do dono: aparecia para todos). Fontes marcadas hoje: Oceantech e Policomp (marcar a Policomp na VPS depois do deploy, se ainda não estiver).
  - **PEDIDO PELA VPS (11/10/2026, pedido do dono: "só subir o Rise do localhost e fazer o resto na VPS"):** na VPS, a fonte marcada mostra o botão **"Varrer pelo PC"**, que abre a janela "Procedimento" (Continuar/Cancelar; textos em `procedimentoPeloPc.js`, os mesmos da bolha "i" da caixa em Testar fonte) e, no Continuar, `pedirVarreduraPeloPc` põe um job PENDENTE na fila da VPS (o worker da VPS ignora fonte marcada). O Rise do PC, enquanto aberto, **pergunta à VPS a cada 15 s** (e deixa o sinal dele em `WorkerColeta` id `vigia-pc`, que `workerNoAr` ignora) (`src/instrumentation.js` → `vigiaDoPc.js`: um `count` por SSH dentro do contêiner `db`; não abre túnel sem pedido; `RISE_VIGIA_PC=0` desliga) e, se há pedido e o worker do PC não roda, liga `worker-pc.js --pedidos` (`COLETA_PC_SO_PEDIDOS=1`: **não enfileira** as outras fontes marcadas, só atende o que já está na fila). PC desligado = o pedido espera. **O vigia só liga na partida do servidor do localhost: reiniciar o `npm run dev` depois de atualizar o código.** Fonte do PC ainda precisa estar ATIVA (Retomar).
  - **Erro na VPS (11/10/2026):** pedido PENDENTE de fonte do PC há mais de 3 min e sem sinal do `vigia-pc` nesse tempo mostra, na linha da fonte, "O Rise do seu PC não responde desde…" (`avisoDoPedidoPeloPc`, `fila.js`; o pedido continua na fila); com o PC vivo e o pedido há mais de 6 min, "a varredura não começou" (túnel SSH ou chave). Não dá para o worker iniciar "já varrendo": a VPS não alcança o PC, a latência é o intervalo do vigia.
  - **Sem botão de varredura no localhost (11/10/2026):** "Varrer fontes do PC" saiu a pedido do dono; o pedido é feito na VPS e o localhost só atende. Reserva para emergência: `npm run worker:pc` no terminal. **Receita para fonte nova que só varre pelo PC:** (1) VPS: Testar fonte, caixa "Varrer pelo PC", Salvar; (2) VPS: Retomar; (3) VPS: "Varrer pelo PC" na linha, Continuar; (4) PC: deixar o Rise em localhost aberto e sem suspender.
  - **A marca:** `FonteColeta.varridaNoPc` (migration `20261009_fonte_varrida_no_pc`), ligada pelo botão **"Varrer pelo
    PC"** na linha da fonte (tela Fontes, na VPS) ou pelo botão "Cadastrar para varrer pelo PC" do formulário (abaixo).
    Marcada, o worker normal (o da VPS) a **ignora** (pega, recolhe e fecha só as outras). **Na VPS, o botão "Varrer
    agora" dela some e dá lugar ao rótulo "Varredura só pelo PC"** (pedido do dono: a VPS não alcança o PC, que está na
    rede de casa), e o botão "Varrer pelo PC" some (o "Devolver à VPS" saiu a pedido do dono em 09/10/2026: um clique
    por engano mandaria a fonte de volta à VPS que ela bloqueia; desmarcar, se o site parar de bloquear, é
    `definirVarridaNoPc(id, false)` por script). `varrerFonteAgora` recusa a fonte do PC, e o "Atualizar
    dados" da VPS a pula. O interruptor só aparece na VPS: no PC a marca iria para a cópia, que a `copia:atualizar` apaga.
    O texto de `src/lib/coleta/soLocalhost.js` (a lista de sites que a Cloudflare barra, medida em 09/10/2026) continua
    sendo só o aviso; quem decide é a marca.
  - **Como varrer: "Varrer agora" no Rise do PC** (pedido do dono em 09/10/2026: "abrir o Rise no meu PC e clicar em
    Varrer agora desse concorrente, e todo o processo se inicia sozinho"). No Rise do PC (sem `RISE_PRODUCAO`), a fonte
    marcada mostra "Varrer agora", que chama `varrerPeloPcAgora` → `iniciarWorkerPc` (`src/lib/coleta/workerPc.js`): liga
    `scripts/worker-pc.js --fonte=<id>` **destacado** (sobrevive a um reinício do `next dev`, sem janela de console), que
    varre **só aquela fonte**, grava direto na VPS e termina sozinho. A fonte tem que estar marcada e ativa **no banco da
    VPS** (o id é o mesmo da cópia): se não estiver, o worker sai com 5 e a tela diz por quê. O andamento não vem da fila
    da cópia, e sim de `dados/worker-pc.estado.json` (o botão grava o começo; o `worker-pc.js`, o fim com código e motivo):
    a linha mostra "Varrendo pelo PC" e "Pelo PC desde 16:16", e depois "Pelo PC (16:40): Concluída." ou o motivo em
    vermelho. Um worker do PC por vez (o botão recusa e a porta 55432 também). Saída do script em
    `dados/logs/worker-pc-botao.log`. **Limite:** a fonte só aparece no PC depois de a cópia ser atualizada
    (`copia:atualizar`). O supervisor do PC **desiste depois de 3 quedas seguidas** (ex.: a VPS sem a coluna nova), em vez
    de religar para sempre com o túnel aberto.
  - **Pelo terminal** (continua valendo): `npm run worker:pc` (`scripts/worker-pc.js`) põe na fila TODAS as fontes
    ativas marcadas (`enfileirarFontesDoPc`), varre e **termina sozinho quando não sobra job aberto delas** (código 6, que
    o supervisor trata como sucesso); `npm run worker:pc -- --ficar` o mantém no ar. Por dentro: lê o `DATABASE_URL` da
    VPS por SSH **só em memória**, abre um túnel SSH na porta local **55432** (nunca a 5432 do Postgres do PC, para um engano de porta não
    apontar o PC para a VPS) e sobe o supervisor com `COLETA_SO_PC=1` e esse endereço **só no ambiente do filho**. A senha do
    banco da VPS nunca vai para o `.env` nem para o disco. `Ctrl+C` encerra e devolve as varreduras à fila; o túnel só fecha
    depois (`detached`, para o Ctrl+C não derrubá-lo antes). Log em `dados/logs/worker-pc-AAAA-MM-DD.log`.
  - **Três modos, três travas do Postgres** (`travaDoWorker`): o normal, o de teste (`COLETA_FONTES`) e o do PC
    (`COLETA_SO_PC=1`) convivem no mesmo banco. O do PC **não tira a foto mensal** (é do worker da VPS) e nunca se
    combina com `COLETA_FONTES`. **Ele recusa subir contra um banco do Windows** (a cópia local): a varredura iria para uma
    cópia que a próxima `copia:atualizar` apaga (`SAIDA_CONFIGURACAO` = 5, que o supervisor não religa).
  - **O PC desligou no meio da varredura:** o job fica sem sinal, e depois de 2 minutos o worker da VPS o recolhe e a tela
    deixa de dizer "varrendo". Na PARTIDA o worker da VPS não recolhe job de fonte do PC (pode ser de um worker vivo).
  - **A `copia:atualizar` só aceita o Postgres do Windows.** Conferir só o nome do host não bastava: o túnel aparece como
    `localhost`, e a cópia apagaria o banco da VPS. Hoje ela lê `SELECT version()` (`servidorEhWindows`) e recusa o resto.
    Provado com um túnel de verdade em 09/10/2026: recusou no primeiro passo e o banco da VPS ficou intacto. Fecha a
    pendência de segurança 5.
  - **Cadastrar a fonte:** o formulário **esconde o Salvar quando o teste falha**, e o teste da VPS é barrado pelo site.
    Por isso, na falha, aparece **"Cadastrar para varrer pelo PC"** (só site: nunca arquivo nem portal com login): grava a
    fonte **sem teste**, já marcada e **ativa**, sem ler o robots.txt daqui (`soNoPc` em `salvarFonteInterna`). A extração se
    confere com "Buscar dados" na tela do PC, que passa do IP de casa. O robots.txt é conferido a cada visita, em qualquer
    lugar, e o worker do PC o confere de casa. Dado de teste: domínio `.invalid` é
    tratado como "só arquivo" e não vale como site de teste. O user-agent e o ritmo continuam os de sempre: **nada de disfarce**, e a regra
    "desafio anti-bot não se contorna" continua valendo para quem barra também o IP de casa (Makerhero).
- **Código novo que muda o banco chega à VPS pelo deploy, nunca pela cópia do banco.** A migration é um arquivo SQL em
  `prisma/migrations/` que vai no commit. O `deploy-vps.sh` roda `prisma migrate status` na VPS e, se há migration
  pendente, **tira um backup antes** e aplica só as que faltam (`migrate deploy`), em ordem, **sem tocar nos dados**. Fluxo:
  mexer no `schema.prisma`; gerar o SQL com `migrate diff` (tirando as linhas que apagam os índices que só existem no SQL);
  aplicar no banco do PC; commitar a pasta; push; deploy. **Migration não tem volta** (só pelo backup tirado antes), então
  deve ser aditiva (coluna nova com padrão, tabela nova); renomear ou apagar coluna em dois passos, para o código antigo
  não quebrar nos segundos entre a migration e a troca dos contêineres. Depois de uma `copia:atualizar` o banco do PC volta
  ao estado da VPS: migration criada no PC e ainda não deployada precisa de `npx prisma migrate deploy` de novo.
- **Subir o banco do PC para a VPS apagaria tudo o que a VPS gravou** (restore = apagar e recriar; não existe merge):
  coleta, histórico de preço, fotos mensais, ajustes de estoque, tokens. Só se fez na virada, uma vez. Dado criado no PC
  que precise ir para a VPS: refazer pela tela da VPS, ou um script que envia só aquela tabela.
- **Acesso:** `ssh -i ~/.ssh/rise_vps rise@179.199.150.221` (só chave; root e senha desligados; firewall 22/80/443). O
  projeto fica em `/srv/rise/app` (clone deste repositório), com o `docker-compose.yml`: `db` (Postgres 17, porta só em
  127.0.0.1), `app`, `worker` (mesma imagem), `auth` (Tinyauth, o login) e `caddy` (HTTPS e roteamento). O `.env` da VPS
  é um arquivo à parte, nunca passa pelo git: chave nova ou trava mudada se grava lá por SSH (arquivo temporário lido
  por um script, **nunca no texto de um comando**) e depois `docker compose up -d --force-recreate app worker`.
- **MUITAS CONEXÕES SSH SEGUIDAS BLOQUEIAM A INTERNET DA CASA DO DONO** (23/10/2026, pedido do dono: "anotar para não
  acontecer mais"). Numa sessão com dezenas de `ssh` curtos (consultas uma atrás da outra), a VPS passou a recusar o IP da
  casa (179.189.0.88) em **todas as portas**: SSH, o site e o login (o dono, no celular pela mesma rede, também ficaria
  fora). Liberou sozinho em minutos e voltou a falhar com novas conexões, e depois de 30 min **também não respondia de
  fora** (uma busca web sem cache deu tempo esgotado; uma anterior, que parecia responder, era cópia em cache: **busca
  web com cache não prova que o site está no ar**, mude a URL com `?x=...`). A causa **não foi confirmada**: proteção
  contra força bruta, firewall da Hostinger ou a VPS caída. Regras: (1) **juntar tudo numa conexão só** (um `ssh` com vários comandos ou um script pela entrada), nunca
  um `ssh` por consulta; (2) espaçar as conexões; (3) se o SSH der "Connection timed out", **parar** e conferir de fora
  (uma busca web na página de login) antes de tentar de novo: repetir só estende o bloqueio. **Pendente:** quando a
  VPS voltar, conferir o que bloqueou (`sudo fail2ban-client status`, `sudo ufw status`, painel da Hostinger) e pôr o IP
  da casa na lista de liberados.
- **Login do Tinyauth (criar, trocar a senha, remover):** `deploy/usuario-tinyauth.sh` (20/10/2026, Opção 3 do dono, até o Rise ter
  a tela "Definir senha"). O dono roda pelo SSH com terminal, e a senha é digitada escondida (vai ao `htpasswd -iB` pela entrada,
  nunca num argumento): `ssh -t -i ~/.ssh/rise_vps rise@179.199.150.221 "cd /srv/rise/app && git fetch -q origin && git show
  origin/main:deploy/usuario-tinyauth.sh | bash -s -- andrea"`. Também `--remover <login>` (nunca o último), `--listar` (só nomes),
  `--renomear <atual> <novo>` (só a escrita do nome, mantendo a senha; ex.: andrea → Andrea) e `--simular` na frente de qualquer
  modo (numa cópia, sem mudar nada). **O Tinyauth diferencia maiúsculas no nome** (quem entra digita exatamente como está), e o Rise
  não (põe em minúsculas o login que chega: "Andrea" no Tinyauth é o usuário `andrea` do Rise). Grava só a linha `TINYAUTH_AUTH_USERS` (com `$$`), copia o
  `.env` antes para `~/.env.antes-tinyauth-*`, recria só o contêiner `auth`, confere e diz se o usuário do Rise existe. Trocar a
  senha mantém o nome como estava ("Maicol"). Sem mínimo de tamanho (decisão do dono em 20/10/2026); só a vazia é recusada. O
  código bcrypt do `htpasswd` foi conferido com o
  `tinyauth user verify`. A sessão do Claude não digita a senha de ninguém.
- **Senha pelo próprio Rise** (Opção 1 do dono, 20/10/2026; o script acima fica para o login do `.env`): em Configurações › Usuários
  › [usuário] › aba Dados, a seção **Entrada no Rise** mostra como a pessoa entra e tem **Definir senha / Trocar senha** e **Remover
  login**, só para o Administrador (`tela.configuracoes.usuarios`, não delegável) e só na VPS. Regras em `src/lib/acessos/loginTinyauth.js`:
  - O Rise grava `dados/tinyauth/usuarios` (`nome:código bcrypt`, uma linha por pessoa, `bcryptjs` 3.0.3; a senha nunca é gravada nem
    volta), que o Tinyauth lê por `TINYAUTH_AUTH_USERSFILE` (pasta montada só para leitura no `auth`), JUNTO com o `TINYAUTH_AUTH_USERS`
    do `.env`. **O login do `.env` (o do dono) não se edita pela tela**: é a reserva de emergência e muda só pelo script.
  - O "Nome para entrar" é o login com outra caixa, se quiser ("Andrea" para `andrea`). Senha sem mínimo (decisão do dono), até 72
    bytes (o bcrypt ignora o resto). Desativar o usuário ou trocar o login dele tira o login do arquivo. Toda mudança vai para a
    `AuditoriaDeAcesso` (`acessos.login.senha` / `acessos.login.remover`), sem a senha nem o código.
  - **Medido num Tinyauth v5 descartável:** ele só lê o arquivo na partida, junta arquivo e `.env`, sobe com o arquivo vazio e CAI sem
    ele; `restart` mantém as sessões e recriar o contêiner as perde. Por isso: o deploy cria o arquivo antes de subir (pela imagem
    do app, não pelo host), o Rise nunca o apaga, e o vigia **`deploy/aplicar-logins.sh`** (cron do host, a cada minuto) confere o
    formato e faz `docker compose restart auth` quando o arquivo muda (marca em `~/logs/tinyauth-usuarios.sha256`). Arquivo fora
    do formato não reinicia (avisa uma vez no `cron.log`). O app não tem acesso ao Docker, de propósito.
  - **O primeiro deploy com isso recria o `auth`** (a configuração mudou): todo mundo entra de novo uma vez.
- **Deploy só quando o dono disser "sobe":**
  `ssh ... "cd /srv/rise/app && git fetch -q --tags origin && git checkout -q --detach origin/main && ./deploy/deploy-vps.sh"`
  (baixar antes de rodar, porque o próprio script pode ter mudado). Ele valida o Caddyfile, constrói a imagem com o site
  no ar, tira backup e aplica migrations só se houver pendência, troca os contêineres, recarrega o Caddy, confere o site
  por dentro e **o login por fora com falha de verdade** (6 respostas, no fim do script), e só então guarda a imagem como
  `rise:bom`, grava `~/logs/deploy.log` (no host, fora de `dados/`), reinstala o crontab e **limpa o Docker** (cache de
  montagem com mais de 7 dias e imagens sem nome; desde 27/10/2026, quando o disco de 96 GB encheu com 57 GB de cache e
  36 GB de imagens velhas e o deploy parou com "no space left on device"). Se parar no meio, o `trap` diz o passo e os comandos
  de volta. **Volta atrás:** `docker image tag rise:anterior rise:latest && docker compose up -d app worker` (a anterior
  é a do último deploy que passou em tudo). Migration não tem volta: só pelo dump tirado antes dela.
- **Cartão "Servidor VPS" em Integrações** (pedido do dono em 09/10/2026): os dois caminhos acima por botão, **só no Rise
  do PC aberto em localhost** (`ehOPcDeDesenvolvimento`: nunca na VPS, que tem `RISE_PRODUCAO`, nem pela rede local; a
  página só mostra o cartão nesse caso, e as ações em `src/app/integracoes/acoes-vps.js` conferem de novo). Regras puras em
  `src/lib/vps/regras.js` (teste `npm run teste:vps`), conversa com git, SSH e processos em `src/lib/vps/executar.js`, estado
  da operação em `dados/vps-operacao.json`. **É um cartão da grade, no desenho dos conectores** (pedido do dono no mesmo
  dia): mostra selo, versão no ar, o que falta subir e as varreduras; **clicar abre a janela com tudo** (os dois botões, as
  confirmações e o andamento). O estado mora no cartão, então o selo diz "Atualizando" com a janela fechada. Aparece
  mesmo com o banco do PC fora do ar (é quando trazer o da VPS resolve).
  - **"Atualizar a VPS"** = o "sobe" do dono. Mostra o que está no ar (versão e commit do `~/logs/deploy.log`), os commits
    da origin/main que a VPS ainda não tem, as migrations entre os dois e as varreduras rodando. Liga o deploy NA VPS em
    segundo plano (`setsid nohup`, log em `~/logs/deploy-botao-AAAAMMDD-HHMMSS.log` com a linha final `== FIM codigo=N`),
    baixando o código antes de rodar o script, e a tela acompanha os passos (`== ...` do `deploy-vps.sh`) e mostra o
    resultado ou o passo que parou com os comandos de volta. **Arquivo sem commit e commit não enviado são AVISO**, não
    bloqueio: várias sessões trabalham nesta pasta, e o que é só do PC não sobe (o aviso diz isso). Bloqueiam: VPS sem
    resposta, deploy já rodando, outra operação, e a VPS já no commit do GitHub. A situação é lida de novo no clique.
  - **"Atualizar banco do PC"** liga o ajudante destacado `scripts/vps-copiar-banco.js`: tira um dump de AGORA do banco da
    VPS pela saída do SSH (`pg_dump` dentro do contêiner `db`, `< /dev/null`; nada fica na VPS; 84 MB em ~20 s, medido),
    para os servidores de desenvolvimento das portas 3000/3001/3002 (a cadeia inteira do `npm run dev`, subindo pelos pais
    `node`/`cmd` com next/npm no comando; nunca o Claude, o terminal, o próprio ajudante nem um `worker*.js`, que pode estar
    varrendo para a VPS), roda o `copia:atualizar --dump=<arquivo>`, aplica as migrations deste código que a VPS ainda não
    tem (`prisma migrate deploy`) e religa o servidor DESTA pasta (o das outras pastas fica parado, e a tela diz). O dump
    sai em `dados/backup/vps-agora-*.dump` e é apagado no sucesso. Log em `dados/logs/vps-copia-botao.log`; o servidor
    religado escreve em `dados/logs/servidor-dev-botao.log` (ele roda sem janela; para pará-lo, o Gerenciador de Tarefas
    ou um novo clique).
- **Nome do usuário e "Sair" no menu** (pedido do dono em 10/10/2026, desenho aprovado): no rodapé, acima da versão, a
  inicial, o nome e o botão **Sair** (recolhido: só a inicial e o ícone). O nome é o `Remote-User` que o `forward_auth` grava
  (o Caddy apaga qualquer Remote-* de fora), lido pelo layout em `sessaoDoRise` (`src/lib/sessao.js`) **só na VPS**; no PC
  aparece "PC de desenvolvimento · sem login", sem Sair. O Sair é um **formulário POST** para `/api/sair`
  (`src/app/api/sair/route.js`), que só aceita o envio do próprio Rise (`Origin` igual ao `Host`), repassa o cookie ao
  `POST http://auth:3000/api/user/logout` do Tinyauth (o caminho medido em 10/10/2026; `/logout` é só a página dele, mais
  um clique) e devolve o `Set-Cookie` que apaga a sessão, com `303` para `/`, que sem sessão cai no login. No topo do menu:
  o ícone da 4hobby (`public/marcas/4hobby.svg`, vetorizado do logo do dono) abre www.4hobby.com.br em aba nova, e o "R" e
  o nome Rise levam ao Painel.
- **Versão no pé do menu:** mostrada como `22.10.2026 (build 21) - 5d22216` (pedido do dono em 23/10/2026; `rotuloDaVersao` em `src/lib/versao.js` só troca o texto da tela: o gravado e a tag continuam `DD.MM.AAAA.NN`). Na VPS é a data e o NÚMERO do deploy (`DD.MM.AAAA.NN`, desde 22/10/2026, pedido do dono; contador único que nunca recomeça: as linhas de `~/logs/deploy.log` + 1, em `deploy-vps.sh`; até ali era a hora) e o commit; no PC é `dev` mais a hora do
  último commit (`+` se há alteração não commitada). **Mesmo commit nos dois = mesmo código**; a hora só dá a ordem.
- **Dois apps de OAuth por plataforma:** o app do PC (redirect em `localhost`/`localtest.me`) e o da VPS (redirect em
  `rise.4hobby.com.br`), cada um com as chaves no `.env` do seu ambiente. O token gravado leva o `clientId` do app, e o
  `copia:atualizar` só devolve ao PC o token do app do PC. **Na virada, o dump traz os tokens do app do PC:** conectar o
  ML e o Bling de novo na VPS (tela Integrações).
- **Travas:** o `.env` da VPS tem as mesmas do PC (`BLING_ESCRITA` só para o 100101; `PHOTOROOM_COMPRA` e
  `NANO_BANANA_GERACAO` ligadas); `ML_PUBLICACAO` e `LI_ESCRITA` desligadas.
- **Backups, 3 camadas:** (1) 03:00, `deploy/backup-diario.sh` = `npm run backup` dentro do `app` (guarda 4,
  `BACKUP_MANTER`); (2) 03:30, `deploy/backup-externo.sh` copia o dump e espelha `dados/produtos` e `dados/coleta` para o
  Cloudflare R2 (bucket `rise-backup`: `banco/diario` 30 dias, `banco/mensal` 12 meses, o primeiro do mês que der certo,
  e `apagados/<AAAAMMDD>` 30 dias **pela data da pasta**, não pela data do arquivo); (3) o backup semanal da Hostinger e
  um snapshot manual na véspera da virada. As duas primeiras avisam o healthchecks.io (e-mail se falharem ou não
  rodarem). `npm run copia:atualizar` traz o dump do R2 para o banco do PC.
- **Superfície pública, o que NÃO se afrouxa** (revisão de segurança de 08/10/2026):
  - Só `GET`/`HEAD` de `/api/arquivos/<SKU>/<imagens|documentos|certificados>/<32 hex>.<ext>` passam sem login
    (`deploy/caddy/Caddyfile`); o resto cai no Tinyauth, a pasta `reserva` inclusive (só a tela, que tem login, a usa).
    O Caddy tira `Remote-*` de fora em todos os ramos (os níveis de acesso vão ler esses cabeçalhos) e registra os
    acessos do host do Rise (`log`, no log do Docker, com o `code` e o `state` do retorno do OAuth trocados por
    `REDACTED` e o IP mascarado em /24 e /48: o IP inteiro de quem abre uma foto da loja é dado pessoal).
  - **Todo pedido do servidor a um endereço que veio de texto de terceiro** passa pelo filtro de rede pública
    (`src/lib/redePublica.js`): documento de referência, foto de concorrente **e a coleta inteira** (link de página,
    `<loc>` de sitemap, `Sitemap:` do robots.txt, redirecionamento). O filtro mora no **`obter` de `coleta/http.js`**:
    `lookupPublico` no agente (confere o IP quando a conexão é criada, e o socket reaproveitado já foi conferido) e
    `validarEnderecoPublico` (documento, sem porta) ou `validarEnderecoDeBusca` (foto e coleta, portas 80, 443, 8080 e 8443)
    em cada salto. **É o padrão**: `obter` sem opções já filtra. Só o teste do worker, que varre uma loja falsa em
    127.0.0.1, o desliga com `COLETA_PERMITIR_REDE_LOCAL=1` (lida a cada chamada; nunca desliga o que um chamador pediu
    explicitamente; **a imagem de produção a ignora**, porque carrega `RISE_PRODUCAO=1` (fixo no Dockerfile, não depende
    de build-arg), e o `deploy-vps.sh` recusa um `.env` que a contenha; por isso o `teste:worker` não roda dentro da
    imagem de produção). Nunca `fetch` direto: o servidor alcança `app`, `auth` e `db` pela rede do Docker (provado em
    produção: os quatro nomes são recusados). IPv6 por **lista permitida** (só 2000::/3, menos documentação, Teredo,
    6to4 e 3fff::/20), e o ponto final do nome (`localhost.`) é tirado antes das regras de nome interno.
    `http://[::1]/` passava no filtro antigo, porque o `URL` devolve o host de IPv6 com colchetes. Link de página só é
    seguido se for da **mesma origem** (`mesmaOrigem` em `coleta/descobrir.js`): com `startsWith`, a origem
    `https://loja.com.br` aceitava `https://loja.com.br.atacante.com`.
  - O Next já entrega os segmentos de rota **decodificados**: decodificar de novo lança `URIError` (500 numa rota
    pública).
  - **Arquivo de `dados/` numa `Response` sai por `fluxoDeArquivo` (`src/lib/arquivos.js`), nunca por
    `createReadStream` direto.** O Next não lê nem cancela o corpo de um HEAD, e o `createReadStream` abre o arquivo na
    construção: 300 HEAD deixaram 300 descritores abertos em produção (medido), e o Caddy deixa HEAD passar sem login.
    O fluxo é preguiçoso (abre na primeira leitura; precisa de `highWaterMark: 0`, senão o `ReadableStream` já faz um
    `pull` na criação) e o `teste:imagens` confere.
- **Pendências de segurança que dependem do dono** (nenhuma bloqueia a virada): (1) segundo fator (TOTP do Tinyauth) e
  senha de 16+ caracteres: o login é o único portão, e atrás dele estão tokens com escrita em 1.007 anúncios reais e CPF
  e endereço de clientes; (2) **guardar a `ENCRYPTION_KEY` num cofre de senhas**: sem ela os tokens do dump viram lixo;
  (3) criptografar o dump antes de ir ao R2 (`rclone crypt`): ele leva CPF e endereço de clientes, hoje protegidos só
  pelo token do bucket; (4) endurecer os contêineres depois da virada: rodam como root e `app`/`worker` recebem o `.env`
  inteiro; `USER node` exige `chown` de `dados/`, e `cap_drop: ALL` sem isso impediria gravar; as imagens `caddy:2`,
  `tinyauth:v5` e `postgres:17` têm tag flutuante; (5) **RESOLVIDA em 09/10/2026:** a `copia:atualizar` agora exige que o
  servidor do banco seja o Postgres do Windows (`servidorEhWindows`), porque o túnel do `worker:pc` aparece como
  "localhost"; (6) o app não confere o login sozinho (sem
  `proxy.js`): entra com os níveis de acesso; (7) sem limite de taxa na rota pública (o Caddy puro não tem; o fluxo em
  disco já tirou o risco de memória, e o `log` do Caddy dá a trilha de quem pede o quê, mas gira em 5 arquivos de 10 MB:
  quem varre a rota expulsa a trilha em minutos; para guardar mais, `output file` com `roll_keep`); (8) o mapa de
  apelidos do OAuth (`bling`/`mercadolivre`) está copiado em 3 lugares; (9) **o dump nasce dentro do contêiner e o
  `copia:atualizar` o restaura no PC com o superusuário do Postgres**: um dump forjado por quem controlasse o contêiner
  rodaria SQL arbitrário na máquina do dono. Hoje o risco depende de o contêiner já estar comprometido; o caminho é
  restaurar com um papel sem superusuário.
- **O host não escreve onde o contêiner escreve.** O contêiner roda como root e `dados/` é de escrita para ele: quem o
  controlasse trocaria um arquivo dali por um link, e um `>>` do host (o cron roda como `rise`, que tem sudo) escreveria
  onde não deve. Por isso os logs do HOST (`deploy.log`, `cron.log`) ficam em `/home/rise/logs/` (o deploy cria a
  pasta), e não em `dados/logs/`, onde ficam só os que o contêiner escreve (`worker-*.log`, `backup.log`). Escrita nova
  do host dentro de `dados/` não entra.

## Preencher produto pelo servidor (script por SSH)

Pedido do dono em 14/10/2026: ele faz a varredura dos concorrentes e passa um código (ex.: 100101); a sessão lê o que há
no banco da **VPS** e, com **plano aprovado por ele**, grava o cadastro do produto (fotos, descrição, EAN, NCM...) com
as mesmas funções do Rise, sem passar pela tela. O produto fica **não Conferido** (o portão é do dono) e nada é enviado
a Bling, Mercado Livre ou Loja Integrada.

- **Script:** `scripts/preencher-produto.js`, no repositório (revisável). Roda na VPS pela **entrada do comando**, sem
  deixar arquivo lá, **dentro do contêiner `app`** (que já tem o banco e as chaves no ambiente; a sessão nunca lê nem
  imprime segredo):
  `ssh -i ~/.ssh/rise_vps rise@179.199.150.221 "cd /srv/rise/app && docker compose exec -T app node --input-type=module - <comando> <args>" < scripts/preencher-produto.js`
  No PC: `node scripts/preencher-produto.js <comando> <args>` (usa o `.env`). O Postgres da VPS não aceita conexão de
  fora (porta só em 127.0.0.1): o caminho é sempre SSH + contêiner.
- **Comandos hoje:** `ler <sku>` (só consulta: produto, arquivos com tamanho no banco e no disco, fornecedores,
  concorrentes, peças, anúncios) e `clonar <sku> <novo> [--simular]` (produto de teste copiado, como o "Clonar" da tela:
  campos, fotos e documentos, fornecedores, concorrentes e peças; **não** leva estoque, localização, Conferido, Bling, link
  da LI, anúncios nem a reserva de imagens; o **EAN fica vazio**, porque o Salvar recusa o mesmo GTIN em dois
  produtos). Arquivos entram antes do banco, e se o banco falhar a pasta nova é apagada. Recusa SKU existente (sem
  diferenciar caixa), pasta existente e arquivo da origem que falta no disco. Não cita colunas recentes: a VPS pode
  estar com o banco atrás do PC (o código lá é o do último deploy).
  - `ofertas <sku>` (só consulta): concorrentes e fornecedores vinculados com preço normal, estoque, EAN, NCM, marca,
    modelo, medidas, ficha, descrição, documentos e as URLs das fotos.
  - `descricao <sku> --prompt=<nome> [--modelo=<id>]`: gera a descrição pela **API paga do Rise** e só imprime. Fora do
    fluxo da proposta (o dono não quer pagar a API nisso); fica para comparar.
  - `gravar <plano.json>`: grava descrição e fotos **direto no produto** (o ensaio manual de 16/10/2026 no
    `100103-teste`), imprimindo os valores antigos em `ANTES`; recusa produto Conferido e produto com proposta aberta.
    As fotos que saem vão para a reserva.
  - `proposta <sku> --plano=<json>` e `proposta <sku> --ler`: a **proposta automática** (item abaixo).
- **Proposta automática de produto** (spec `docs/superpowers/specs/2026-10-16-proposta-automatica-de-produto-design.md`,
  plano `docs/superpowers/plans/2026-10-19-proposta-automatica-de-produto.md`): a sessão, **sem a API do Rise**, segue o
  roteiro fixo `docs/superpowers/roteiros/proposta-de-produto.md` (descrição, títulos, fotos, campos, preço, EAN,
  documentos, relatório) e grava cada seção em `PropostaDeProduto` (uma por produto, JSON por seção) e em
  `dados/produtos/<SKU>/proposta/` (fotos candidatas padronizadas e PDFs, rota só com login). **Nada muda no produto**
  até o dono aplicar e salvar; o **Conferido** é a aprovação e apaga a proposta. Regras puras em `src/lib/proposta/`
  (`regras.js`: preço por margem com a posição, medidas com a Usinainfo primeiro, NCM com a Fortek primeiro, origem fiscal;
  `plano.js`: validação; `aplicadas.js`: o que ainda não foi aplicado; `banco.js`: gravação). Teste `npm run teste:proposta`.
  **Pronta em 20/10/2026 (as 10 tarefas do plano), SEM deploy.** Ensaio no `100103-teste` do banco do PC.
  - **DESDE 24/10/2026 a proposta ESCREVE POR CIMA, com o original na lista** (pedido do dono: "Proposta escrita direto
    no campo, com o original na lista"; roteiro **v7**). Nos `CAMPOS_QUE_A_PROPOSTA_TROCA` (`aplicar.js`: descrição, preço,
    EAN, unidade, marca, modelo, garantia, homologação, peso e medidas e toda a aba Tributação: origem, tipo de produção,
    NCM, CEST, % tributos, tipo do item) o valor da proposta entra no campo com a marca PROPOSTA mesmo que o produto já
    tenha outro, e o valor de antes vai para o topo da lista do ícone com a etiqueta cinza **"Original"** (escolher volta
    a ele). O original fica em `PropostaDeProduto.aplicadas.originais`, gravado no Salvar a partir do produto ANTES da
    gravação (`registrarDecisoesDoSalvar(id, preenchidos, anterior)`; `valoresSimples` tira o Decimal), e nunca é trocado
    pelo valor que a própria proposta pôs. **A marca continua depois do Salvar** (`marcados` de `propostaNoFormulario`; o
    dono reclamou que "ao salvar some a tag"): só sai do campo que ele mexer; Conferido apaga tudo. Campo que o dono
    editou continua fora (a proposta vai para a lista com a etiqueta "Proposta"). Código só no produto sem SKU; título
    nunca. Pendência do Conferido (`secoesNaoAplicadas`): o que a proposta ainda trocaria no produto salvo. **Origem 2 e
    tipo do item 00 com fornecedor** (vinculado ou rascunho do Bling) são do Rise, por cima da conversa, na seção
    `campos` (`gravarProposta`). `plano.js` aceita os campos novos e confere as listas fechadas (unidade, tipo de
    produção, tipo do item, origem 0-8, CEST com 7 dígitos, % de 0 a 100). A descrição tem o ícone "Original" ao lado do
    olho, e o `IconeDaProposta` escreve pelo setter nativo (a descrição é `<textarea>` controlado).
  - **Preço recomendado: abaixo da Usinainfo, entre os 5 primeiros, piso de 30% de markup** (pedido do dono em 25/10/2026: "o valor
    tem que ficar abaixo da Usinainfo; depois entre os top 5, com mínimo de 30% de markup, se possível manter 60%"; `opcoesDePreco` em
    `regras.js`). É o MENOR de dois tetos, cada um R$ 0,10 abaixo e arredondado PARA BAIXO aos 5 centavos: o da Usinainfo (só se ela
    vende e tem preço; com vários produtos dela vale o de menor preço; reconhecida pelo nome com "usinainfo") e o do 5º concorrente
    mais barato (cada loja uma vez, sem as indisponíveis; com menos de 5 lojas, abaixo da MAIS CARA). **Piso `MARKUP_MINIMO` = 30%**:
    se o menor teto der menos, a recomendada sobe ao preço de 30% (para cima aos 5 centavos) e o `aviso` diz o piso, o teto que seria,
    "fica acima da Usinainfo (R$ x)" e/ou "fica em Nº de M (fora dos 5 primeiros)". Entre 30% e 60% o preço fica e o aviso diz
    "markup abaixo de 60%": **o 60% nunca puxa o preço**. Só sem custo não há recomendada (concorrente barato já não tira). A
    `referencia` traz a loja, o preço e a regra ("Usinainfo", "5º concorrente", "concorrente mais caro (menos de 5)" ou "piso de 30% de
    markup"). Roteiro v11; **só vale na VPS depois do deploy**. Histórico: até 23/10 a margem subia de 1 em 1%; em 24/10 era R$ 0,10 abaixo
    do 5º, sem piso (decisão 3 = opção 1) e sem a Usinainfo. A proposta de anúncio do ML (`propostaDeAnuncio/preco.js`,
    `ABAIXO_DO_TETO`) usa a mesma distância: R$ 0,10 abaixo do teto, nunca empatando.
  - **DESDE 22/10/2026 a proposta vai DIRETO NO FORMULÁRIO** (pedido do dono; plano
    `docs/superpowers/plans/2026-10-22-proposta-no-formulario.md`, decisões A-D = 1). O quadro com "Aplicar escolhidos"
    descrito abaixo SAIU. Regra pura `propostaNoFormulario` (`aplicar.js`): campo VAZIO no produto abre preenchido com a
    marca âmbar "PROPOSTA" embaixo (some quando o dono edita; contexto `PropostaNosCampos` no `FormularioProduto`);
    campo PREENCHIDO com outro valor recebe a sugestão no TOPO da lista do ícone, com a etiqueta "Proposta" (marca,
    modelo, NCM, peso, medidas, EAN, o "$" do preço; garantia, unidade, origem e código ganham um ícone de lista só com
    ela, `IconeDaProposta`); a descrição troca sempre que difere da salva; o título nunca (as 3 opções seguem em
    "Escolher o título"). Preencher conta como alteração ("Sair sem salvar?"), mas NÃO para o rascunho automático
    (`mexeuDepoisDeAbrir`). Topo: selo "Proposta" + botão Relatório ao lado do Cancelar (`PropostaNoTopo`); olho na aba
    Descrição (`OlhoDaProposta`, a janela de detalhe de antes); aba Documentos técnicos com a seção "Da proposta"
    (`DocumentosDaProposta`). Conferido (regra B, `secoesNaoAplicadas`): só pergunta pelo que preencheria campo VAZIO no
    produto salvo (ou descrição diferente) e pelas fotos; o título nunca. Lista de Produtos: "P" âmbar no canto superior
    esquerdo do ícone R quando a proposta tem a seção relatorio ("Proposta pronta, aguardando aprovação").
  - (ATÉ 21/10/2026) **Tela (cadastro do produto):** quadro **"Proposta"** no topo (`QuadroDaProposta.jsx`, só com proposta), uma linha
    por seção com estado (pendente, falta salvar, aplicada), "Ver" (janela com opções, lojas, links, descartados) e a
    ação principal **"Aplicar escolhidos ao formulário"** (`camposDoFormularioDaProposta` em `aplicar.js`), que só
    preenche os campos; o **Salvar** grava e marca as seções aplicadas (campo oculto `propostaAplicada` →
    `marcarSecoesAplicadas`, assinatura do produto GRAVADO: mexer no campo depois volta a pendente). As 3 opções de
    título entram na lista "Escolher o título" (bloco "Da proposta", tag IA, recomendada).
  - **Fotos (aba Imagens):** botão **"Proposta (N)"** ao lado de "Reserva" abre `FotosDaProposta.jsx` (candidatas com
    check e ordem); **"Aplicar fotos"** traz as baixadas para o lote validadas (`trazerFotosDaProposta`, em
    `acoes-imagens.js`) e monta a lista (`fotosDoPainelComAProposta`): escolhidas primeiro, na ordem; as **fotos atuais
    que saem levam `paraReserva`** e o Salvar as desce para a **reserva** (`reconciliarImagensDoProduto`), nunca apaga.
  - **Conferido (`ConferidoProduto.jsx` → `alternarConferido` → `conferirComProposta`, `conferir.js`):** com seção
    não aplicada, devolve `pendentes` e a janela pergunta **"Há N itens da proposta não aplicados"** (Voltar /
    Conferir e apagar); sem pendência, confere direto. Conferir apaga a linha e a pasta `proposta/`.
  - **"Tem o que aplicar?" é uma regra só** (`temOQueAplicar`): EAN vazio, preço sem opção e campos vazios não ficam
    pendentes (o Conferido não pergunta por seção impossível de aplicar). Fotos sempre conta.
  - **O ESLint não acusa variável inexistente** (sem `no-undef`): edição de tela barrada pelo GateGuard no meio de um
    lote deixa função faltando e o lint passa. Conferir na tela, sempre.
- **Proposta pelo MCP (21/10/2026, o caminho do dia a dia; o SSH virou reserva)** (spec
  `docs/superpowers/specs/2026-10-21-proposta-pelo-mcp-design.md`, plano `docs/superpowers/plans/2026-10-21-proposta-pelo-mcp.md`):
  cinco ferramentas em `src/lib/mcp/proposta.js` (`FERRAMENTAS_DA_PROPOSTA`, registradas no `servidor.js` SEM o lembrete do
  `anotarDuvida`), com a lógica em `src/lib/proposta/`:
  - `lerParaProposta` (`leitura.js`, o mesmo que o comando `ofertas` imprime): produto, fornecedores com o NCM da lista, concorrentes
    com as fotos, cada uma com o id `<produtoColetadoId>:<indice>`, descrição da oferta cortada em 3.000, agregado e prompts;
  - `baixarCandidatas` (`candidatas.js`): até 20 ids por vez, só os de `fotoDaOferta` (nunca endereço da conversa), por `bytesDe`,
    padronizadas em `proposta/` com o índice `candidatas.json`; **teto de 100 por produto** (o dono trocou 60 por 100);
  - `folhaDeContato` (`folha.js`): as atuais (borda verde) e as candidatas numa imagem MCP, 24 por página; **o número é desenhado
    em 7 segmentos porque o contêiner da VPS não tem fonte** (texto em SVG sairia em branco);
  - `gravarSecao`: o `gravarProposta` de sempre; a seção `fotos` cita o `arquivo` baixado, e as baixadas não citadas saem;
  - `lerProposta`: as seções e as não aplicadas.
  Acesso: a ação **`acao.produtos.proporCadastro`** (delegável; o Administrador tem) + `dado.custo` + `dado.concorrentes`; produto
  Conferido é recusado ("já aprovado: nada a propor"). Na Revisão do dia, as chamadas da proposta aparecem como "proposta" e não
  contam como "sem anotação". PDFs ficam fora do MCP. Instrução do Projeto do claude.ai:
  `docs/superpowers/roteiros/instrucao-projeto-claude-ai-proposta.md`.
- **Roteiro único da proposta (21/10/2026, pedido do dono: "posso mudar de LLM e deve funcionar igual")** (plano
  `docs/superpowers/plans/2026-10-21-roteiro-unico-da-proposta.md`): as regras moram SÓ em `src/lib/proposta/roteiro.js`
  (`ROTEIRO` + `VERSAO_DO_ROTEIRO`, hoje "17"), entregues pela ferramenta `roteiroDaProposta` do MCP; cada seção gravada
  carimba `PropostaDeProduto.versaoDoRoteiro`. A instrução do Projeto (claude.ai, ChatGPT) é um bloco fixo de 3 linhas que
  só manda ler o roteiro; o `docs/superpowers/roteiros/proposta-de-produto.md` ficou só com a reserva por SSH. **Mudar
  regra = editar `roteiro.js`, subir a versão e fazer deploy.** O que é conta ou checagem é do Rise, ao gravar: o PREÇO (de 5 em 5 centavos, arredondado para cima, desde 22/10/2026: `precoParaMargem` em `regras.js`)
  (`src/lib/proposta/preco.js`: custo do fornecedor padrão ou rascunho do Bling, concorrentes com preço normal, sem os sem
  estoque e sem a 4hobby; os números da LLM são ignorados, fica a `observacao`), o próximo 25xxxx (`codigo.js`,
  `proximoCodigoLivre`, a mesma regra do `gerarSku`, que vem em `lerParaProposta.proximoCodigo`) e a recusa do EAN de outro
  produto. A seção `fotos` exige EXATAMENTE 6 escolhidas (o dono mudou de 6 a 8) e o roteiro manda NÃO escolher foto com mão ou moeda (servem
  para comparar o tamanho; pedido do dono em 25/10/2026, versão 10; o Rise não confere, é o julgamento da LLM na folha de contato), o relatório é em tópicos e os links
  dos documentos são testados ao gravar.
- **Conferido em 14/10/2026:** `ler 100103` e `clonar 100103 100103-teste` na VPS (24 campos, 5 fotos, 3 documentos, 2
  fornecedores, 13 concorrentes; original intacto, cópia com todos os arquivos no disco). **A cópia `100103-teste` fica
  na VPS até o dono apagar** (menu do produto).

## Correções da descrição (07/11/2026)

Pedido do dono: "Seria possivel criar um RAG no rise para descrição e eu alimentar esse RAG com os detalhes que tem que
ajustar e assim melhorar a descriçao cada vez mais? ex: a IA escreve tensao=5 V, eu corrijo dizendo tensao=5V" (Opção 1: lista
estruturada, sem vetores; Opção 3: alimentar pelo chat e pelo Salvar). Desenho
`docs/superpowers/specs/2026-11-07-correcoes-da-descricao-design.md`, plano `docs/superpowers/plans/2026-11-07-correcoes-da-descricao.md`.
**SEM deploy** (migration `20261107_correcoes_da_descricao`, aditiva).

- **Tabela `CorrecaoDaDescricao`**: TROCA (errado → certo: o Rise troca no texto) ou REGRA (instrução que vai para a IA e para o
  Claude). `promptNome` null = todas as descrições; senão o NOME exato de um prompt (texto, sem chave estrangeira: o prompt
  renomeado ou apagado deixa a correção valendo só para o nome antigo, e a tela mostra "(não existe)"). `origem` CHAT, CADASTRO
  ou TELA, `produtoSku`, `usos` (quantas vezes a TROCA trocou texto), `criadoPor`. Repetida (o mesmo errado sem caixa, ou a mesma
  regra, no mesmo escopo, ligada ou não) é recusada dizendo qual. Desligar não apaga.
- **O casamento** (`src/lib/ia/correcoes.js`, puro): fronteira de palavra só nas pontas que são letra ou número ("voltagem" não
  casa em "voltagens"; "+5V" casa em qualquer lugar); número solto vira curinga quando os dois lados têm os mesmos números ("5 V →
  5V" vale para "3,3 V" e "12 V"; "90 dias → 3 meses" e "3.3V → 3,3V" ficam literais); a caixa segue o texto (Voltagem → Tensão,
  VOLTAGEM → TENSÃO; uma letra maiúscula sozinha é primeira letra); a mais longa primeiro e cada trecho uma vez; caractere de regex
  é literal. **Onde o texto já está como o certo, não troca**: o Salvar reaplica a lista a cada gravação, e "ESP32 → ESP32-S3" ou
  "Arduino → Placa Arduino" acumulariam.
- **Onde vale**, sempre depois das regras fixas e uma vez só: na IA do Rise (`montarDescricaoComUsos` no texto final; o bloco
  "Correções do dono" depois do prompt por `instrucoesComCorrecoes`; as chaves das lojas de origem passam por `chaveDaLinha`, senão
  a linha corrigida perdia a loja; escopo = o prompt escolhido na janela); na proposta do Claude (`gravarProposta`, seção descricao,
  escopo = `conteudo.prompt`; `lerParaProposta` devolve `correcoes: { itens, instrucao }`; roteiro v17); no Salvar do produto (SÓ as
  de todas as descrições: o Salvar não sabe que prompt escreveu o texto). A lista é lida com cache de 60 s por processo
  (`src/lib/ia/correcoesBanco.js`; a escrita deste processo limpa o cache). Falha ao ler não derruba a geração nem o Salvar.
- **Teto da instrução: 6.000 caracteres.** Passando, as mais antigas ficam de fora, e a tela avisa em âmbar ("N correções fora da
  instrução por tamanho; consolide ou desligue"), somando todas as ligadas.
- **Chat (MCP)**: `gravarCorrecaoDaDescricao` (só o que o dono DITOU; devolve um ensaio do que a TROCA mudaria em até 3 descrições
  recentes), `listarCorrecoesDaDescricao` e `desligarCorrecaoDaDescricao`, com o acesso de editar (ou ver) o cadastro de
  Produtos; sem o lembrete de anotar; contam como "proposta" na Revisão do dia; uma linha nova nas `INSTRUCOES` do servidor.
- **Popup "O que mudou na descrição"** (`JanelaOQueMudou.jsx`, por portal no `<body>`): o formulário guarda o texto que a máquina
  escreveu (`descricaoDaMaquina`: o que abriu, ou o que a IA, a proposta ou a busca trouxe; acompanha a troca do Nome; vai no
  rascunho). No Salvar, `candidatosDoDiff` compara com o campo: só linha mudada no lugar (mesmo número de linhas), o menor trecho
  esticado até a fronteira da palavra, até 60 caracteres por lado, `\r\n` normalizado. Com pares, o `onSubmit` segura o envio (o
  `preventDefault` cancela a action do React 19) e abre o popup: caixas desmarcadas, "Vale para" (todas ou o prompt da última
  escolha da janela, ou o padrão), "Por quê"; Salvar reenvia por `requestSubmit` com o campo escondido `correcoesDaDescricao`; Esc e
  o fundo voltam ao cadastro sem salvar. O servidor cria as marcadas DEPOIS de gravar o produto (repetida ou falha vai só ao log).
- **Tela**: Configurações › Correções da descrição (`/configuracoes/correcoes-da-descricao`, acesso `tela.produtos.cadastro`: ver
  lê, editar muda): lista, busca, Nova correção, liga/desliga, lápis, lixeira com pergunta; atalho (ícone) na barra da janela
  "Criar descrição".
- **Testes**: `teste:extracao` (regras puras, montar, rascunho), `teste:proposta` (banco, cache, ensaio, Salvar, popup do cadastro,
  proposta e leitura; só `zz-corr-teste` e `ZZ-CORR-*`), `teste:mcp` (as três ferramentas), `teste:acessos` (o cartão). Conferido
  na tela num servidor de uma cópia de trabalho (o da porta 3000 era de outra conversa e não via a tabela nova): o popup, o Esc,
  a correção criada pelo Salvar, o Salvar sem mudança, a TROCA no parágrafo e a página inteira.
- **Não medido**: o efeito do bloco na qualidade do texto da IA (nenhuma geração real foi feita) e o Claude seguindo a regra nova
  do roteiro numa proposta de verdade.

## Proposta automática de anúncio: Loja Integrada e Mercado Livre (23/10/2026)

**Atualização de 25/10/2026: a proposta da LI deixou de existir** (categorias e SEO são do produto e vêm na proposta do produto, roteiro
v9; ver "Categorias e SEO da loja são do PRODUTO"). O que esta seção diz da LI (ferramentas, roteiro v2, "P" do ícone) ficou para
trás; o do ML continua valendo.

Pedido do dono: criar os anúncios da LI e do ML "igual a proposta do produto", pelo claude.ai/ChatGPT, com a IA da própria
LLM (nunca a paga do Rise). Spec `docs/superpowers/specs/2026-10-23-proposta-de-anuncio-li-ml-design.md` (abordagem 1: a
proposta mora no rascunho do `Anuncio`), plano `docs/superpowers/plans/2026-10-23-proposta-de-anuncio-li-ml.md` (inline).
**NO AR NA VPS** (sem migration: `Anuncio.dados.proposta` é JSON); a regra do título (roteiro do ML v4) subiu em 24/10/2026, versão
24.10.2026.29 (commit `5ede491`), e o `roteiroDaProposta` do MCP já devolve a versão 4. **Proposta do 100105 gravada em 24/10/2026
com o roteiro v2** (título inventado no rascunho do ML): refazer a proposta do ML dele leva o rascunho de volta ao nome do produto.

- **Caminho do dono:** Rise Conferido e Bling verde, proposta da LI, ele revisa e sincroniza, pede de novo, proposta do ML
  (sempre um Clássico), ele revisa e publica. LI antes do ML é só ordem preferida ("pule a LI" vale: a gravação do ML não
  exige a LI). A LLM diz no chat o próximo passo antes de agir.
- **Onde mora:** `src/lib/propostaDeAnuncio/` (`situacao.js`: `proximoPasso`, pura, `lerSituacaoDoProduto`,
  `exigirProdutoPronto`, que recusa sem Conferido ou com o Bling sem sincronizar ou com "!"; `preencher.js`: a regra de
  preenchimento, pura, também lida pela tela; `li.js`; `ml.js`; `preco.js`; `roteiros.js`). Ferramentas MCP em
  `src/lib/mcp/propostaDeAnuncio.js`: `situacaoDoProduto`, `lerParaPropostaLI`, `gravarPropostaLI`, `lerParaPropostaML`,
  `lerCategoriaML`, `gravarPropostaML`; `roteiroDaProposta` ganhou `canal` (`produto`, `li`, `ml`). Sem o lembrete de
  `anotarDuvida`; na Revisão do dia contam como "proposta".
- **Acesso:** a ação nova `acao.canaisDeVenda.proporAnuncio` (delegável), mais editar a tela do canal; no ML também
  `dado.custo` e `dado.concorrentes`. `situacaoDoProduto` pede só ver Produtos.
- **Preenchimento** (`aplicarProposta`): campo vazio recebe o valor (marca âmbar "PROPOSTA" no editor, que some quando o
  dono edita); campo com outro valor fica e o proposto vira a linha "Proposta: ... Usar". Na LI, a description padrão do
  rascunho novo conta como vazia; marca igual sem caixa não vira sugestão. No ML, o rascunho que a proposta CRIA aceita tudo.
  `dados.proposta` guarda `campos`, `valores`, `sugestoes`, `relatorio`, `avisos` e a versão do roteiro.
- **LI:** categorias (ids da árvore, as mais específicas; **o pai não é marcado** e, se a LLM mandar pai + filha, o Rise
  guarda só a filha; roteiro da LI na versão "2" desde 24/10/2026), marca (casada com a da loja), Meta Tag Description de
  130 a 160 (recusa fora disso). O Tag Title não entra. O botão "Gerar com IA" (IA paga) já existia dentro da lista da description.
- **ML:** categoria folha, **título = o nome do produto base** (o Rise o põe sozinho; só o produto com composição, `tipo`
  COMPOSICAO, aceita o título que a LLM mandar; nos demais o que ela manda é ignorado e avisado, e um rascunho antigo da proposta
  volta ao nome do produto; nome acima do limite da categoria grava inteiro e avisa para encurtar no cadastro; pedido do dono em
  24/10/2026, roteiro v4; **o campo Título do editor do ML continua editável**), ficha só com atributos da categoria (GTIN e o motivo ficam fora), até 10
  catálogos lidos pelo 1º colocado (fica só o de 5 ou mais anúncios; 401/429 param a leitura e avisam). Sem catálogo, até 5
  links com preço, guardados só em `dados.proposta.links`. **Nada entra em `CatalogoReferenciaML`**: o editor mostra
  "Sugeridos pela proposta" no ranking com Adicionar. Atualiza o Clássico ainda não publicado; nunca mexe no publicado.
  `sugerirCategoria` roda com uma IA vazia (nunca a paga).
- **Microcontrolador no "Preencher com IA" (11/11/2026, o dono no 200301 reaproveitado: "não está preenchendo o campo
  microcontrolador ... chip, microcontrolador ou microprocessador"):** `preencherFicha` (`ml/inteligencia.js`) junta às
  sugestões da IA o `completarFichaPelaDescricao` (Modelo, Microcontrolador, tensão limite, temperatura, Fabricante), que vence a
  IA no mesmo atributo e nunca toca o preenchido. Até ali a regra só rodava ao abrir a aba Ficha técnica de rascunho nunca
  publicado. "Microprocessador" entrou nos nomes da descrição, e o valor vai também ao atributo de outro id chamado
  "Microcontrolador"/"Microprocessador".
- **Preço FECHADO em todo preço calculado do ML (11/11/2026, pedido do dono: "arredondar o preço. Sempre deixar número
  fechado. Por exemplo, 5,90, 5,80. Não deixar 5,83"):** `precoFechado` (`ml/custos.js`) sobe ao próximo múltiplo de R$ 0,10,
  nunca para baixo (o lucro nunca fica menor que o pedido). Vale no `precoPorMargem` (calculadora, markup alvo, conta do kit,
  proposta do ML) e no "Preço pelo lucro da loja" (`precoPelaFaixa`, que até ali terminava em 9: 72,99). O piso de R$ 79 segue.
  **"Abrir o ganhador"** (mesmo dia): o antigo "Abrir no ML" da aba Catálogo e da janela do catálogo trocou de nome e abre a
  página do catálogo (`urlDoCatalogo`), que o ML mostra na oferta que está ganhando.
- **Lucro mínimo de R$ 5 no "Preço pelo lucro da loja" (11/11/2026, pedido do dono: "O lucro mínimo que eu desejo por venda é
  R$ 5,00 ... deixar um aviso"):** o lucro da loja abaixo de R$ 5 vira R$ 5 (`lucroComMinimo` e `LUCRO_MINIMO_ML` em
  `ml/faixas.js`, usados no `precoPelaFaixaMLAcao`); a ação devolve `minimoAplicado` e `lucroDaLoja`, e a tela mostra em âmbar
  "Lucro da loja R$ 1,79 abaixo do mínimo: preço ajustado para lucro de R$ 5,00". Só o botão: a proposta do ML e as variantes
  (`variantes.js`) seguem o lucro da loja como está. **No mesmo dia** a linha "Preço na loja" (e a "(UN)" do kit) ganhou o %
  de lucro ao lado do R$: "(Lucro = R$ 1,79 · 43,5%)", o markup do cadastro (`calcularMarkup`, sem o imposto; o R$ é líquido).
- **"Desconto adicional" ao lado do "Preço pelo lucro da loja" (20/11/2026, pedido do dono: "uma caixinha escrito desconto
  adicional que deve ser sobre o preço de venda e deve nascer em 0%"; ele pensa em 7%):** caixinha em % (uma casa decimal, teto
  `DESCONTO_ADICIONAL_MAXIMO` = 90) guardada no anúncio (`dados.descontoAdicional`, 0 no anúncio de antes do campo; os três
  Salvar gravam). O desconto sai do preço que o lucro da loja deu (`precoComDescontoAdicional` em `ml/faixas.js`, chamado pelo
  `precoPelaFaixaNoML` com o `desconto` do rascunho), fechado em 0 centavo (`precoFechado`, para cima: 7% de R$ 55,30 dá R$ 51,50).
  **Dois limites**, porque o desconto no preço pesa mais no lucro do que parece (só a comissão e o imposto caem junto: 7% no
  preço tirou 19% do lucro no 901202): o preço que está em R$ 79 ou mais **não atravessa os R$ 79** (o frete e a tarifa
  mudariam de regime; abaixo de R$ 79, mesmo com frete grátis por escolha, desconta normal) e o desconto **não deixa o lucro
  abaixo dos R$ 5** do mínimo do ML (para no preço do lucro mínimo; este limite vence o do frete). A ação devolve `desconto:
  { percentual, precoSemDesconto, lucro, limite }` e a tela diz "Com o desconto: de R$ 55,30 para R$ 51,50 (lucro R$ 12,67)",
  com o limite em âmbar. **Sair do campo (ou Enter) com outro valor já refaz o preço**; com o botão desligado (sem custo, preço
  da loja ou categoria) o valor só fica guardado. O desconto vale no botão e no clone de variante (`clonarVarianteML` herda o %
  da origem e o preço já sai com ele); digitar o preço à mão, a calculadora e a proposta do ML não o aplicam. Conferido no PC
  no rascunho do 100101 (sem salvar). Testes no `teste:anuncios-ml`.
- **Descrição do ML no formato 2 e o bloco "Compre em kit e economize" (20/11/2026, pedido do dono; spec
  `docs/superpowers/specs/2026-11-20-compre-em-kit-na-descricao-ml-design.md`):** o texto que vai ao ML
  (`montarDescricaoCompletaML`, `ml/descricao.js`) é as **boas-vindas** (`BOAS_VINDAS_ML`, fixas no código: mudar o texto
  muda a descrição de todo anúncio já convertido), a descrição **sem a seção "Garantia:"** (`semGarantia`; o ML já a mostra;
  o cadastro e a LI não mudam) e, quando há kit maior do mesmo produto no ML, o **bloco dos kits** (`blocoDosKits`: "Kit com
  3 unidades por R$60,00 (R$20,00 por unidade) + frete grátis" e o link embaixo; só Latin-1, preço sem espaço depois do R$).
  **Ajustes do dono em 22/11/2026, NO AR em 22.11.2026.134 (`42e9595`):** "nota fiscal" virou **"NF"** nas boas-vindas; a
  linha tracejada tem **70 hífens** (era 40; medido no print do app num Samsung S24, cabem ~80 numa linha do celular e 120
  quebravam em duas); o bloco dos kits **fecha com uma linha embaixo** (separa da "Garantia do vendedor" que o ML escreve
  depois) e termina com a frase **"Não conseguiu abrir o link? Peça pelo campo de perguntas que enviamos o anúncio do kit."**
  (uma vez só, depois de todos os kits): no app do ML o link da descrição não é clicável. Anúncio já convertido não acende o
  "!" por isso: pega o texto novo no próximo Sincronizar.
  - **Quais kits** (`ml/kitsNaDescricao.js`, puro): os anúncios do mesmo produto base com MAIS unidades (simples = 1; kit
    `{sku}_{N}` = N; kit misto fica de fora), publicados e ativos ou pausados (encerrado sai; a pausa por estoque não tira,
    senão o "!" piscaria), um por quantidade (o mais barato entre Clássico e Premium), pelo preço que ESTÁ no ML
    (`publicacao.enviado.preco`), e **só o que sai mais barato por unidade** que o próprio anúncio e que o kit anterior
    listado. O Rise nunca mexe no preço: o kit que perde fica fora e o editor dele avisa em âmbar (`kitForaDoBloco`, aba
    Preço e custos); o dono acerta pelo "Desconto adicional".
  - **O "!":** a impressão ganhou `kits` (as linhas do bloco), `formato` (2) e `formatoEm`. `mudancasDoAnuncio` devolve a
    parte **`kits`** ("kits da descrição") quando a lista muda (kit novo publicado, preço de kit enviado, kit encerrado), **só
    no anúncio cuja impressão já tem a chave**. O `descricao` da impressão continua o md5 do texto BASE
    (`montarDescricaoML`), então o anúncio publicado antes **não acende** por causa do formato novo (decisão C do dono). Os
    irmãos vêm de `irmaosDosProdutosML` (`banco.js`) e entram no `conteudoAtualDoAnuncio(rascunho, produtos, irmaos)`, no
    `contexto.kitsDoProduto` do editor, no Publicar e no Sincronizar (que sempre manda a descrição, então qualquer envio
    converte o anúncio). `comChavesEmOrdem` passou a ordenar as chaves dentro de listas (sem isso o "!" dos kits não apagava).
  - **"Salvo de onde começamos"** (pedido do dono): a lista do ML tem o filtro **"Descrição no formato antigo (N)"**
    (`?formato=antigo`, `descricaoNoFormatoAntigo`), que some quando zera; a aba Descrição do publicado antigo diz "No ML ainda
    está o formato antigo: sincronize para enviar este texto".
  - **Não confirmado:** se o ML aceita link para outro anúncio próprio na descrição (o link não é clicável, é texto). O
    primeiro envio real é no 901202, antes de converter outros. Conferido no PC só o rascunho do 100101 (boas-vindas e
    garantia fora; não há kit publicado no PC para ver o bloco). Testes no `teste:anuncios-ml`.
- **Preço do ML** (`precoDaPropostaML`), **regra desde 05/11/2026** (pedido do dono ao ver o MQ-4 100253 a R$ 27,50 no ML com R$ 6,34
  de lucro contra R$ 4,93 na loja a R$ 14,90: "o valor de venda deve respeitar para que o lucro no ML seja similar ao lucro na LI, não
  olhar mais para regra de % no ML"): o preço é o que deixa no ML, com as taxas relidas no próprio preço (comissão, tarifa, frete do
  vendedor e imposto de 6%), **o mesmo lucro em R$ que o produto dá na loja** (`lucroLiquido(precoVenda, custo)`, a conta do "Preço na
  loja (Lucro = ...)" do editor), arredondado para cima aos 5 centavos e conferido de novo (pode cruzar R$ 79 e ligar o frete grátis; aí
  refaz com ele). A procura começa no preço da loja, então acha a solução mais barata (abaixo de R$ 79 quando existe). No kit no ML o
  preço da loja é o das N unidades e o custo o das N (o lucro de vender as N na loja; `precoNaLojaDoAnuncio` em `ml.js`). **Sem regra de
  %** e **o ranking só informa a posição**: fora dos 5 primeiros vem o aviso "fica em Nº de M"; concorrente mais caro não sobe o preço
  (o lucro passaria o da loja). Sem custo, sem preço de venda ou com a loja sem lucro: sem preço, com aviso. A proposta guarda `lucro`,
  `lucroNaLoja` e `precoNaLoja`, e o editor mostra "Proposta: lucro de R$ x (na loja R$ y), Nº de M". Roteiro do ML v9. **De 25/10 a
  05/11/2026** valia: piso de 30% de markup, teto R$ 0,10 abaixo do 5º do ranking, 40% desejado (só aviso) e mirado sem concorrente.
  A Usinainfo NÃO entra no ML (preço de site). **Só vale na VPS depois do deploy.**
- **Kit no ML (28/10/2026, roteiro do ML v8):** pedido do dono: "crie um anúncio no ML com 10 peças do 900211, não quero que você
  crie kit no Rise, apenas no ML vinculando o kit ao produto base para controle de estoque". `lerParaPropostaML` e `gravarPropostaML`
  aceitam `quantidade` N (2 a 9999, a regra de `errosDaComposicao`): o Clássico é o do PRÓPRIO produto com a composição do anúncio
  (um item, ele, N unidades; código `{sku}_{N}`), como o editor monta (`novoRascunhoML(produtoId, { composicao })` →
  `rascunhoInicial`): fotos, descrição com os itens inclusos, estoque = estoque ÷ N, peso e medidas do kit. O custo da conta do
  preço é N × o do produto (`custoDaComposicao`, a mesma da aba Preço), o título é da LLM (sem ele, o de partida do editor,
  `tituloDoKit` exportado; desde 28/10/2026 "10x BARRA DE PINOS ..." no kit de um produto só, pedido do dono, era "KIT COM 10 ...",
  e vale também para o kit montado à mão no editor) e a ficha é conferida como kit (GTIN = o EAN interno do kit). A proposta atualiza só o rascunho do
  MESMO formato (`mesmoFormato`: simples sem composição; kit com o mesmo produto e a mesma N), então o simples e cada kit são
  anúncios separados. Produto que já é Composição com `quantidade` é recusado (o kit no ML é do produto base). Nenhum produto novo
  no Rise. `teste:anuncios-ml` +10 asserções. **NO AR NA VPS desde 28.10.2026.49** (095ab47: a `quantidade` do MCP aceita número ou texto,
  porque o cliente com a lista de ferramentas antiga a manda como "10"). 1º uso real: o kit de 10 do 900211 (R$ 22,25, 40% de markup).
- **O "P" some** no envio que deu certo: na LI dentro do `gravarSucesso` (um Sincronizar sem nada a enviar também conta);
  no ML na etapa "gravar" do Publicar (`gravarPublicacao` com `apagarProposta`). Envio barrado ou que falha mantém a
  proposta. Na lista, `iconeLI.proposta` e `iconeML.proposta` (só o booleano; o relatório nunca vai à lista).
- **Visto na tela (servidor do PC):** o "P" nos dois ícones, a faixa com o Relatório (o Esc fecha só o relatório), as
  marcas e a linha "Usar". **Não visto:** uma proposta de verdade pelo claude.ai, o bloco "Da proposta" das categorias da
  LI e o Adicionar dos catálogos sugeridos.

## Módulo de frete (18/11/2026)

Spec `docs/superpowers/specs/2026-11-18-modulo-de-frete-design.md` (aprovada pelo dono), plano da fase 1
`docs/superpowers/plans/2026-11-18-modulo-de-frete-fase-1.md`. **Fase 1 (cotação) NO AR na VPS desde o deploy 19.11.2026.130 (commit `b7af093`, 19/11/2026,
migrations `20261118b_frete_fase_1` e `20261118c_cliente_emails_nota_fiscal`).** Sem o aplicativo do Melhor Envio no `.env` da VPS
(`MELHOR_ENVIO_CLIENT_ID`, `_SECRET`, `_CONTATO` e `MELHOR_ENVIO_SANDBOX=false`, depois `docker compose up -d --force-recreate app
worker`) o cartão fica "não configurado" e a cotação responde "não conectado". O Mercado Livre
continua no Mercado Envios e a Loja Integrada no Enviali (a etiqueta do Enviali só existe para pedido da loja).

- **Melhor Envio, medido na documentação em 18/11/2026:** OAuth por aplicativo (`/oauth/authorize`, `POST /oauth/token`
  com corpo JSON), token de 30 dias e renovação de 45 (uso único: renova sob a trava do banco, `conexao:MELHOR_ENVIO`,
  com 5 dias de folga); `User-Agent` obrigatório com nome e e-mail (`MELHOR_ENVIO_CONTATO`); cotação em
  `POST /api/v2/me/shipment/calculate` (é LEITURA: não passa pela trava), saldo em `GET /api/v2/me/balance`. Os escopos da
  fase 1 a 3 já são pedidos na primeira conexão. `MELHOR_ENVIO_SANDBOX` nasce `true`: na VPS, pôr `false`.
- **Resposta medida na calculadora pública:** lista de `{ id, name, price, custom_price, delivery_time,
  custom_delivery_time, company }`; o serviço que não atende traz só `error`; CEP inválido = HTTP 422
  `{ errors: { postal_code } }`. O Rise usa `custom_*` (o preço com as regras da conta).
- **Provedor trocável:** `src/lib/frete/provedores/registro.js` (lista e `obterProvedor`), `melhorEnvio.js` (o único, com
  `integracoes/melhorenvio.js`, que conhece campo do Melhor Envio) e `erro.js` (`ErroDoProvedor` com o código e a frase da
  tela). A SuperFrete entra como outro arquivo com a mesma forma. Comprar, imprimir, rastrear, cancelar e reverso lançam
  "Disponível na fase 2" por enquanto.
- **Regras puras** (`src/lib/frete/regras.js`): nome da caixa pela medida (`CX 16x11x3`), interna = externa − 0,5 cm de
  cada lado sem a cadastrada, peso = (itens + caixa vazia) × (1 + peso extra %) subindo no grama, caixa sugerida = a menor
  ativa em que cada item cabe e o volume não passa de 70% do interno, valor a cobrar = cotado + acréscimo de embalagem.
  Ponto flutuante: 6 casas antes do arredondamento final (0,15 × 1,1 dava 0,166).
- **Tabelas** (migration `20261118b_frete_fase_1`, os DROP INDEX do `migrate diff` tirados): `CaixaDeEnvio` (semeadas as
  três do dono com o peso vazio ESTIMADO: 35, 45 e 70 g), `ConfigDeFrete` (id "frete": R$ 1,00 e 10%), `Envio` (inteiro;
  na fase 1 só `RASCUNHO`), `PropostaParaCliente.cotacaoDoFrete` e `MELHOR_ENVIO` no enum `Servico`.
- **Telas:** Cadastros › Caixas de envio, Configurações › Envios, Ferramentas › Cotar frete (com Copiar para o WhatsApp),
  "Cotar frete" no frete CIF da Proposta (a cotação some se o frete for trocado a mão ou sair do CIF; regra no servidor,
  `conferirProposta`) e "Envio pelo Rise" na aba Envio do pedido do Bling (o rascunho `ENV-0001`, sob trava: dois cliques,
  um envio; "Comprar etiqueta" desabilitado até a fase 2). O cotador é um só (`CotadorDeFrete`, na `JanelaDeCotacao`).
- **Acessos:** `tela.cadastros.caixasDeEnvio`, `tela.ferramentas.frete`, `tela.configuracoes.envios` e
  `acao.envios.cotarNoPedido`; cotar aceita quem vê a Proposta, o Pedido ou a ferramenta (não grava nem gasta).
- **Conferido na tela** (cópia em worktree na porta 3006 contra o Melhor Envio falso, `teste:frete -- --servir`): as quatro
  telas e as janelas, a proposta 2026 do PC sem salvar e o pedido de teste ZZ-PED-24. **Não conferido:** o Melhor Envio de
  verdade (falta o aplicativo do dono: `MELHOR_ENVIO_CLIENT_ID`, `_SECRET` e `_CONTATO`), o "Conectar" pelo OAuth real e
  um pedido do Bling real.
- **Falta do dono:** criar o aplicativo no painel do Melhor Envio (produção e teste) com o retorno
  `https://rise.4hobby.com.br/api/oauth/melhorenvio/callback` (e o do PC), pesar as três caixas e decidir os tamanhos novos
  (115 produtos não cabem em nenhuma: 68 numa 30×20×15 e 38 com um lado maior que 30 cm).

**Melhor Envio de produção conectado em 19/11/2026.** Aplicativo "Rise 4hobby" no painel de produção; as 5 linhas no `.env` da VPS
(`MELHOR_ENVIO_CLIENT_ID`, `_SECRET`, `_CONTATO`, `MELHOR_ENVIO_SANDBOX=false` e **`MELHOR_ENVIO_REDIRECT_URI`**, que sem ela
cai no padrão do PC e o Conectar falha). O aplicativo nasce só com os Correios: as outras transportadoras (e a agência de
postagem da Jadlog, Azul e LATAM) se ligam no painel do ME, em Integrações › Catálogo › Integrações ativas › engrenagem do
Rise 4hobby. Jadlog, Azul e LATAM postam na agência escolhida lá; Correios, Loggi e J&T em qualquer ponto deles.

### Fase 2: etiqueta, rastreio e aviso (19/11/2026, SEM deploy)

Plano `docs/superpowers/plans/2026-11-19-modulo-de-frete-fase-2.md`, commits `862e5d8..fc13b67` (com commits de outra sessão no
meio), migration `20261119_frete_fase_2` (`COMPRANDO` no enum `StatusDoEnvioRise`), dependência `nodemailer` **10.3.1** fixa (a
7.x tinha 20 alertas de segurança).

- **Melhor Envio, documentação lida em 19/11/2026:** carrinho `POST /api/v2/me/cart` (`products` obrigatório, a DC-e vai à
  SEFAZ; com NF-e, `options.invoice.key` e `from.state_register` = inscrição estadual da empresa; com declaração,
  `non_commercial: true` e sem inscrição; **sem `agency`**: na integração por aplicativo vale a do painel), pagamento
  `/shipment/checkout`, geração `/shipment/generate` (20 dias para postar), impressão `/shipment/print` com `mode: "public"`
  (o Rise abre o link a cada clique e não guarda), rastreio `/shipment/tracking` (só datas, sem eventos: a linha do tempo sai
  delas, horário de Brasília), pedido `GET /orders/{id}` (para retomar), cancelamento `/shipment/cancel` (`reason_id: "2"`,
  estorno em 12 h). **Azul Cargo não se compra pela API** (só cota): o botão Comprar fica desabilitado com o motivo. Link de
  rastreio `https://melhorrastreio.com.br/rastreio/{codigo}`. Carrinho, pagamento, geração e cancelamento passam pela trava
  `FRETE_COMPRA` (`mePost`); rastreio e impressão são leitura (`meLer`).
- **Compra sem dobra** (`comprarEtiqueta` em `lib/frete/envios.js`): confere a trava, o saldo e os motivos
  (`motivosParaNaoComprar` em `regras.js`), passa `RASCUNHO → COMPRANDO` numa escrita condicional (o segundo clique não acha
  a linha), grava o `idNoProvedor` ANTES do pagamento; a falha volta a `RASCUNHO` com o id e a próxima tentativa continua pelo
  pedido do ME, sem outro carrinho. `COMPRANDO` parado há mais de 2 min é retomado ("Tentar de novo"). Antes, `conferirPacote`
  cota de novo o MESMO serviço com a caixa e o peso medidos e o documento (NF-e com a chave de `pedido.nf.chave`, ou
  declaração com os itens do pedido).
- **Custo no lucro:** `custoDaEtiquetaDoPedido` (`lib/frete/lucro.js`) entra em `parcelasDoReal` do Bling e **vence o frete
  digitado** (fonte "etiqueta"); vale na leitura do Bling a cada 5 min e em `recalcularLucroDoPedido` (`pedidos/banco.js`),
  chamado ao comprar e ao cancelar (refaz mesmo com o lucro fechado). O campo "Custo real do frete" some com a etiqueta.
- **Rotina `envios` do worker** (`lib/frete/rastreio.js`, a cada 15 min, na Saúde do Rise): grava só o que mudou (os
  outros ganham só `ultimaConsultaEm` numa escrita), `A_POSTAR` vencido vira `EXPIRADO`, status desconhecido fica como estava
  com `ultimoErro`, provedor fora do ar não mexe em nada. Na passagem para `POSTADO`, o aviso.
- **Aviso** (`lib/frete/aviso.js`, e-mail por `lib/email/enviar.js`): uma vez só (a marca `avisoEmailEm` é posta antes de
  mandar, numa escrita condicional; falha devolve a nula com o motivo e o "Reenviar e-mail" tenta de novo). SMTP do Google
  (`smtp.gmail.com:465`, `EMAIL_SMTP_USUARIO`/`EMAIL_SMTP_SENHA` = senha de aplicativo), remetente `4hobby
  <contato@4hobby.com.br>`, trava **`EMAIL_ENVIO`** (fechada: "Não enviado: trava EMAIL_ENVIO fechada."). Botão do WhatsApp com
  o texto pronto (o link é montado no servidor; o clique marca `avisoWhatsappEm`). Textos em Configurações › Envios, com os
  marcadores `{cliente} {pedido} {transportadora} {servico} {rastreio} {link}` (vazio usa o padrão de `regras.js`).
- **Telas:** `PainelDoEnvio` (um passo por status) no pedido e no detalhe, `JanelaDeCompra` (pacote medido → confirmação
  com saldo antes e depois → `ConclusaoDoEnvio`), `JanelaDeCancelamento`; bloco **Envios** (`/envios`: chips de situação,
  busca por número/rastreio/nome sem acento/serviço/pedido, cabeçalho que ordena, 25/100, saldo no topo, "!" do postado sem
  aviso), `/envios/novo` (avulso: destinatário do cliente, do fornecedor ou digitado, itens da declaração, cotar e escolher)
  e `/envios/[id]`. Acessos novos: `tela.envios`, `acao.envios.comprarEtiqueta` (comprar, cancelar e criar avulso) e
  `acao.envios.avisarCliente`.
- **Quadro "Envio" da aba Envio do pedido (20/11/2026):** com a etiqueta comprada pelo Rise, o quadro da esquerda mostra
  ela (situação, transportadora e serviço, rastreio com link, prazo, "Melhor Envio" e a linha do tempo comprada/postado/
  entregue), no lugar dos dados do Bling, que não sabe da etiqueta e dizia "Sem envio" com o pacote postado
  (`quadroDoEnvio` em `regras.js`; rascunho, comprando, cancelado ou expirado deixam o do Bling). Só a tela: o
  `statusDoEnvio` gravado no pedido (que decide a situação da lista de Vendas) continua o do Bling.
- **Conferido** com o Melhor Envio falso no navegador (cotar, comprar, a postar, cancelar, postado com aviso e WhatsApp, lista,
  avulso com declaração) e em `teste:frete`. **Não conferido de verdade:** nenhuma compra real (a primeira compra, num pedido
  escolhido pelo dono, é o teste do carrinho, da geração e da impressão em produção), o formato da página de impressão do ME
  (10×15 ou A4 se escolhe lá), o rastreio real e o e-mail real (falta a senha de aplicativo).
- **Para o deploy:** `FRETE_COMPRA=true` no `.env` da VPS (com o OK do dono) e, quando houver a senha de aplicativo,
  `EMAIL_SMTP_USUARIO`, `EMAIL_SMTP_SENHA` e `EMAIL_ENVIO=true`.
- **Pedido do dono (19/11/2026), para logo depois:** MCP do frete (cotar, gerar etiqueta, rastreio do pedido e outras). Feito
  em 20/11/2026 (abaixo).

### MCP do frete (20/11/2026, SEM deploy)

Spec `docs/superpowers/specs/2026-11-20-mcp-do-frete-design.md` (aprovada pelo dono; muda a 5.10 da spec do frete, que dizia
"nenhuma ferramenta compra etiqueta"), plano `docs/superpowers/plans/2026-11-20-mcp-do-frete.md`, commits `c0d1780..c7d9638`.
Arquivo `src/lib/mcp/frete.js`, registrado em `servidor.js` (leituras com o lembrete de anotar, escritas como trabalho).

- **Leituras** (`tela.envios` ou `tela.pedidos` em ver): `cotarFrete` (CEP, caixa pelo NOME ou medidas, peso, valor),
  `cotarFreteDoPedido` (pacote da chamada, do envio, da proposta de origem ou sugerido pelos itens; `pacoteDe` diz qual),
  `lerEnvio` (por ENV-0012, rastreio, pedido ou número puro, nessa ordem: número puro é antes pedido que envio),
  `listarEnvios` (com o saldo da carteira) e `imprimirEtiqueta` (link do ME).
- **Escritas:** `prepararEtiqueta` (grava o rascunho e `conferirPacote` com o pacote MEDIDO; NF-e usa `pedido.nf.chave`
  quando não vem; devolve preço, saldo antes e depois e motivos; não compra), `comprarEtiqueta` (só com `confirmo: true`, o
  `valorConfirmado` igual ao preço preparado e a preparação com menos de 30 min; a compra pela metade, com carrinho criado,
  retoma sem o prazo), `cancelarEtiqueta` (`confirmo: true`) e `reenviarAvisoAoCliente`. Comprar, preparar e cancelar exigem
  `acao.envios.comprarEtiqueta`; reenviar, `acao.envios.avisarCliente`; valem as travas `FRETE_COMPRA` e `EMAIL_ENVIO`.
  Compra e cancelamento refazem o lucro do pedido (`recalcularLucroDoPedido`).
- **Dado pessoal:** do destinatário só saem o nome e a cidade; o erro do e-mail sai com o endereço mascarado ("[e-mail]");
  o link do WhatsApp fica só na tela. Só pedido do Bling (ML e LI recusam).
- **Testado** no `teste:frete` contra o Melhor Envio falso e no `teste:mcp` (lista de ferramentas). **Não testado de
  verdade:** nada pelo Claude conectado; a primeira compra real pelo chat depende do deploy e de `FRETE_COMPRA=true` na VPS.

## Atendimento do Mercado Livre (24/11/2026)

Pedido do dono: "Gostaria de responder às perguntas do ML via rise e via telegram. Ao clicar para responder deve usar a IA
que tem todas informacoes da loja para formular uma resposta. Após eu aprovar responde no ML." Spec:
`docs/superpowers/specs/2026-11-24-atendimento-ml-design.md` (três fases); plano da fase 1:
`docs/superpowers/plans/2026-11-24-atendimento-ml-fase-1-perguntas.md` (11 tarefas, inline, commits `cc4fcf6a` a `1873df34`).
**Fase 1 pronta e testada no PC, SEM DEPLOY.** Fases 2 (mensagens de pós-venda, limite de 350 caracteres) e 3 (mensagens das
reclamações) estão na spec e não foram feitas.

**Decisões do dono:** a IA só redige quando ele pede (botão "Sugerir com IA"); no Telegram ele escreve e edita respondendo
à mensagem do bot; só ele responde ("Apenas eu"; pelo MCP, "apenas Maicol e futuramente a Andrea"); a resposta aceita link,
mas só do Mercado Livre, e a IA monta o link certo do kit pedido.

- **Onde mora:** `src/lib/atendimentoML/` (`filtro.js` e `etiquetas.js` puros; `perguntas.js` a chegada; `banco.js` lista,
  rascunho, ignorar; `enviar.js` o ÚNICO `POST /answers` do Rise; `contexto.js`, `prompt.js`, `sugerir.js` a IA;
  `telegram.js` o aviso e os tratadores), `src/lib/telegram/entrada.js` (o bot que escuta), `src/lib/mcp/atendimentoML.js`,
  `src/app/atendimento/` e `src/components/atendimento/`. Banco: `AtendimentoML`, `EstadoDoBotTelegram`,
  `ComandoDeVinculoTelegram` e o valor `ATENDIMENTO_ML` em `TipoDeGastoIA`.
- **Chegada:** o tópico `questions` entra na fila de notificações que já existia (`/questions/{id}`, `tratarRecurso`), e a
  rotina `atendimentoML` do worker (5 min, linha na Saúde) busca as sem resposta e relê as abertas que sumiram da busca: é
  assim que a resposta dada pelo app do ML fecha a linha (`FECHADA_FORA`). **Do dono:** marcar **Questions** nas notificações
  do aplicativo do Rise no painel de desenvolvedor do ML; sem isso as perguntas ainda chegam, em até 5 min.
- **Envio único (`enviarResposta`):** linha ABERTA com rascunho → filtro de novo → trava `ML_RESPONDER_PERGUNTAS` (nasce
  `false`; lida de `process.env` na hora) → marca `enviandoDesde` de forma atômica (só quem marcou segue; trava com mais de
  2 min é tratada como solta) → relê a pergunta no ML (respondida ou apagada fora: fecha, nada sai) → `POST /answers`, uma
  tentativa. O `post` do cliente do ML também exige `ML_PUBLICACAO=true`. A resposta do ML não pode ser editada depois.
- **Filtro:** texto da IA (e o preparado pelo MCP) só leva link vindo da troca de etiqueta; texto digitado pelo dono leva
  qualquer `https://` em mercadolivre.com.br e subdomínios; telefone, e-mail, CPF/CNPJ e link de fora barram. O que barra
  não é consertado: volta o trecho. A janela roda o mesmo filtro enquanto se digita; o servidor confere de novo no envio.
- **Link do kit:** a IA nunca escreve endereço. Ela escreve `[ANUNCIO:MLB123]` e o código troca pelo `Anuncio.urlExterna`.
  `outrosAnuncios` = anúncios ML do mesmo produto, PUBLICADO e ATIVA no Rise **e** ativos com `available_quantity > 0` no
  ML agora (multiget); sem a conferência no ML nenhum é oferecido.
- **O que a IA recebe (`montarContexto`):** a pergunta mascarada, o anúncio como está no ML (título, preço, disponível
  sim/não, ficha, descrição), o produto só com os campos públicos (os da visão `ia_produto_publico`), os outros anúncios e
  até 10 respostas anteriores. Nunca custo, fornecedor, margem, localização nem quantidade em estoque (o teste varre as
  chaves). Uma chamada, sem ferramentas, orçamento INTERNO, modelo padrão e reserva da configuração; gasto `ATENDIMENTO_ML`.
- **Tela `/atendimento`** (bloco "Atendimento ML", com o número de abertas no menu): chips de situação, cabeçalho que ordena,
  a janela da pergunta (Sugerir com IA, Ignorar, Enviar ao ML com confirmação, "Inserir o link de"). **Ajustes da IA** (o
  prompt do ML e o limite de caracteres, `ConfiguracaoIA.dados.atendimentoML`) ficam num botão desta tela, não em Rise AI ›
  Configurações como a spec dizia.
- **O bot passou a ESCUTAR** (`rodarEntradaDoTelegram`, relógio próprio no worker, espera longa de 15 s, `offset` no banco;
  a leitura não grava `LogIntegracao`). **Só com `RISE_PRODUCAO`** (a VPS) ou `TELEGRAM_ESCUTAR=1`: o PC é cópia do banco e
  dois leitores do mesmo bot roubam mensagens um do outro. Só é ouvido o chat vinculado de quem tem
  `acao.atendimentoML.responder`; o resto é descartado em silêncio. Texto recebido nunca é comando: só vale respondendo ao
  pedido "Escreva a resposta" de uma pergunta aberta, e é sempre o conteúdo da resposta.
- **Vínculo do Telegram mudou por dentro:** com um ouvinte vivo (`EstadoDoBotTelegram` tocado há menos de 2 min), a tela
  "Conferir vínculo" lê os `/vincular` que o ouvinte guardou (`ComandoDeVinculoTelegram`, só o hash); sem ouvinte (PC, worker
  parado), segue o caminho antigo (uma leitura do `getUpdates`). A tela não mudou e o `teste:telegram` segue igual.
- **Aviso `perguntaML`** (ligável na aba Canais): mandado por `avisarPerguntasNovas`, e não pela rotina comum, porque tem
  botões próprios (Sugerir com IA, Escrever / Editar, Ignorar, Abrir no Rise). A linha de `AvisoTelegram` só nasce quando a
  mensagem saiu: a rotina comum reenviaria a pendente como texto sem botões. Pergunta que fecha por qualquer caminho tem o
  aviso editado e perde os botões (`atualizarAvisoFechado`).
- **MCP:** `listarAtendimentosML`, `lerAtendimentoML`, `prepararRespostaML`, `enviarRespostaML`, `ignorarAtendimentoML`.
  Quem redige é o assistente do dono (não gasta a IA do Rise). O envio é em dois passos: o preparo devolve o texto final e um
  código (HMAC do id, do texto e da hora, com a `ENCRYPTION_KEY`; 10 min; não é gravado), e o envio só sai com ele. As
  ferramentas aparecem na lista para todo login e recusam quem não tem a permissão (o padrão do servidor).
- **Acessos:** `tela.atendimento`, `acao.atendimentoML.responder` (tela e Telegram) e `acao.atendimentoML.mcp`. Delegáveis,
  fora da função Atendimento: liberar a Andrea é marcar na função dela. **Atenção:** enquanto ela estiver como Administrador
  temporário (até 30/11/2026), ela vê e pode responder.
- **Não visto:** nenhuma pergunta real do ML, nenhum `POST /answers` real, nenhuma sugestão com IA paga, nenhum clique real
  no Telegram e nada pelo Claude conectado. A tela foi conferida no navegador com 3 perguntas de teste (lista, janela,
  trecho barrado ao digitar, trava). O limite de 2000 caracteres da resposta não está na documentação do ML: conferir no
  primeiro envio real.

### Roteiro do dono para ligar

1. "sobe" (deploy, com backup antes: há duas migrations).
2. Painel de desenvolvedor do ML › aplicativo do Rise › Notificações: marcar **Questions**.
3. Rise AI › Configurações › Canais: conferir o aviso "Pergunta nova no Mercado Livre" marcado.
4. Abrir **Atendimento ML**: as perguntas sem resposta aparecem em até 5 min. Testar "Sugerir com IA" (gasta centavos).
5. No `.env` da VPS, `ML_RESPONDER_PERGUNTAS=true` e reiniciar: só então o "Enviar ao ML" publica.

**Feito em 24/11/2026:** deploy 24.11.2026.147 (commit `60ab6ca`), Questions marcado pelo dono, sugestão com IA testada
por ele ("Funcionou") e `ML_RESPONDER_PERGUNTAS=true` na VPS (cópia `.env.bak-*` ao lado; só `app` e `worker` recriados).
A chave da Anthropic cadastrada em Rise AI › Configurações tinha caído (HTTP 401, "invalid x-api-key"); o dono a removeu e
o Rise AI passou a usar a `ANTHROPIC_API_KEY` do `.env` da VPS, que funciona. **O guarda estático do `teste:acessos`
reprovava `src/app/atendimento/acoes.js` desde a fase 1** (as ações conferiam a permissão por um ajudante que o guarda não
reconhecia; não havia ação sem conferência): corrigido na fase 2 com o nome `negarSemAcessoOuFazer`.

### Fase 2: mensagens de pós-venda (24/11/2026, pronta, SEM deploy)

Plano: `docs/superpowers/plans/2026-11-24-atendimento-ml-fase-2-pos-venda.md` (8 tarefas, inline, commits `0b21c33a` em
diante). Pedido do dono: "Tambem quero responder mensagens de posição compra". Tudo o que vale para as perguntas vale
aqui (IA só no botão, só ele responde, filtro, envio único, Telegram por resposta ao bot, MCP em dois passos); o que muda:

- **Uma linha por conversa** (`AtendimentoML` com `tipo: POS_VENDA`; `idExterno` = o pack do ML, ou o pedido quando não há
  pack). Colunas novas (migration `20261124e_atendimento_pos_venda`): `pedidoId` (o `PedidoDeVenda`, sem chave
  estrangeira), `conversa` (o retrato: mensagens da mais antiga para a mais nova, `de` "C" ou "V"), `ultimaDoClienteId`,
  `bloqueio` e `limite`. Tudo em `src/lib/atendimentoML/posVenda.js`; a janela em `janela.js`.
- **Medido na conta em 24/11/2026:** `GET /messages/packs/{pack}/sellers/{vendedor}?tag=post_sale&mark_as_read=false`
  devolve `messages[]` **da mais nova para a mais antiga**, 10 por página, `conversation_status { status, substatus,
  claim_ids }` e `seller_max_message_length: 350`. Em 60 pedidos, 57 vieram `blocked /
  blocked_by_conversation_initiated_by_seller_limited` sem mensagem (ninguém escreveu), 2 `blocked_by_cancelled_order` e 1
  `active` com conversa. `GET /messages/unread?role=seller&tag=post_sale` devolve `{ total, results }` (vazio na hora).
- **O Rise só responde a quem já escreveu:** a linha nasce quando a ÚLTIMA mensagem da conversa é do comprador. Última da
  loja com a linha aberta = respondida pelo app do ML (`FECHADA_FORA`). Comprador que escreve de novo numa linha
  respondida, ignorada ou fechada **reabre a mesma linha**, sem o rascunho velho. Conversa vazia devolvida pelo ML para
  uma linha que existe não fecha nada.
- **Chegada:** tópico `messages` na fila (o ML manda só o id da mensagem; a fila guarda `/messages/{id}` e o pack sai de
  `message_resources`), mais a rotina `atendimentoML`, que depois das perguntas lê as não lidas e relê as abertas
  (`rodarPosVendaML`). A rotina só fica verde na Saúde quando as duas leituras deram certo. Toda leitura vai com
  `mark_as_read=false`; **o Rise só marca a conversa como lida depois que o dono responde ou ignora**.
- **Envio (`enviarMensagemDePosVenda`, chamado por `enviarResposta`):** filtro → trava **`ML_RESPONDER_MENSAGENS`** (nasce
  `false`) → `enviandoDesde` → relê a conversa e recusa quando está bloqueada (com a frase de `textoDoBloqueio`), foi
  respondida fora ou **ganhou mensagem nova do comprador** (a tela relê e mostra) → `POST
  /messages/packs/{pack}/sellers/{vendedor}?tag=post_sale` com `from`, `to` e `text`, uma tentativa → marca como lida.
- **Limite:** o `seller_max_message_length` da conversa, guardado na linha (`limiteDoAtendimento` em `banco.js`); nunca
  fixo. **A sugestão da IA e o texto preparado pelo MCP não levam link** na mensagem de pós-venda; o dono pode colar link
  do Mercado Livre.
- **O que a IA recebe (`montarContextoDePosVenda`):** a conversa mascarada, o número, a data e a situação do pedido, os
  itens com a quantidade e o envio (situação, transportadora, serviço e código de rastreio). Nunca nome, CPF, e-mail,
  telefone, endereço, custo, lucro, frete pago pela loja nem o link do rastreio. "Aguardando peças" vira "Pago, em
  preparação". O prompt (`REGRAS_DE_POS_VENDA`) proíbe prometer reembolso, troca, devolução ou data, e admitir culpa.
- **Tela:** abas **Perguntas | Mensagens** em `/atendimento` (`?tipo=mensagens`), cada uma com o número de abertas. A
  janela é a mesma (`JanelaDaPergunta.jsx`), com a conversa em balões, o pedido no cabeçalho (situação, envio, rastreio,
  "Pedido no Rise" e "Abrir no ML") e o contador pelo limite. Conversa bloqueada mostra o motivo e só oferece Ignorar.
  Mensagem só com arquivo aparece como "[anexo]" com o link para abrir no ML; enviar anexo ficou de fora.
- **Telegram:** aviso `mensagemML` ("Mensagem de comprador no Mercado Livre", interruptor próprio na aba Canais, nasce
  marcado), pelo mesmo `avisarPerguntasNovas`. A chave do aviso leva a última mensagem do comprador: mensagem nova é aviso
  novo. A prévia mostra "N de 350". Conversa bloqueada sai só com Ignorar e Abrir no Rise.
- **MCP:** as mesmas cinco ferramentas. `listarAtendimentosML` ganhou `tipo` (todos, perguntas, mensagens).
- **Decisões minhas:** a janela não foi separada em dois componentes como o plano previa (ficou uma só, com o tipo); as
  tarefas 1 a 3 saíram num commit; o aviso do Telegram da mensagem não leva foto.
- **Não visto de verdade:** nenhuma mensagem real chegando (não havia pendente), o corpo da notificação `messages`, o
  formato de `results[]` do `unread` com item, nenhum `POST` de mensagem e nenhuma sugestão paga. A tela foi conferida no
  navegador com duas conversas de teste. Mensagem automática do próprio ML dentro da conversa (se existir) seria lida como
  do comprador: conferir no primeiro caso real.

**Roteiro do dono para ligar a fase 2:** "sobe" (uma migration, com backup); marcar **Messages** nas notificações do aplicativo (no
painel de desenvolvedor do ML); conferir o aviso "Mensagem de comprador no Mercado Livre" na aba Canais; esperar a
primeira mensagem real e conferir a aba Mensagens; só então `ML_RESPONDER_MENSAGENS=true` no `.env` da VPS.

### Fase 3: mensagens das reclamações (25/11/2026, SEM deploy)

Plano em `docs/superpowers/plans/2026-11-25-atendimento-ml-fase-3-reclamacoes.md`, aprovado pelo dono ("Aprovo, pode
implementar"). Código em `src/lib/atendimentoML/reclamacoes.js`; o resto é o das fases 1 e 2 escolhendo pelo `tipo`.

- **Medido na conta (25/11/2026, só GET):** 1 reclamação aberta e 346 fechadas. `GET /post-purchase/v1/claims/search`
  devolve cada reclamação com `players[]` e as `available_actions` do vendedor (`role: respondent`); a documentação
  pede `players.role=respondent` e `players.user_id` na busca. `GET .../claims/{id}/messages` devolve uma lista solta,
  da mais nova para a mais antiga, com `sender_role`/`receiver_role` (complainant | respondent | mediator), `stage`,
  `message_moderation` e `hash` (o identificador; não há `id`). `GET .../claims/{id}/detail` responde 200 ou 206 com
  `title`, `description`, `problem`, `due_date` e `action_responsible`. Mensagem de 1 caractere existe e é texto de
  verdade (letra ou número). **O ML não informa limite de caracteres** (nem na resposta nem na documentação).
- **Uma linha de `AtendimentoML` (`tipo: RECLAMACAO`) por reclamação `mediations` aberta que espera resposta**
  (`idExterno` = id da reclamação). `cancel_purchase` e os outros tipos nunca têm mensagem e ficam fora. Colunas novas:
  `reclamacaoId`, `etapa` (claim | dispute), `destinatario` (complainant | mediator | nulo) e `prazoEm`. A conversa usa
  `conversa.mensagens` com `de`: "C" comprador, "V" loja, "M" mediador. `ReclamacaoML` e a rotina `reclamacoesML`
  (motivo, reputação, devolução, "Em mediação") **não mudaram**: a linha do atendimento só aponta para ela.
- **Só mensagens.** Reembolsar, abrir mediação e aceitar devolução continuam no ML: a tela, o bot e o MCP só CITAM as
  outras ações liberadas (`acoesEmTexto`), sem botão. O destinatário é o que a ação liberada diz
  (`send_message_to_complainant` → comprador, `send_message_to_mediator` → mediador); sem ação, bloqueio "sem-acao".
- **Teto de 1.000 caracteres do Rise** (`LIMITE_DA_RECLAMACAO`, decisão desta sessão aceita pelo dono); a recusa do ML,
  se vier antes, aparece como veio.
- **Chegada:** a rotina `atendimentoML` (5 min) roda a terceira leitura (`rodarReclamacoesML`: 1 busca das abertas, as
  mensagens e o detalhe de cada uma, e a releitura das linhas abertas que saíram da busca). O erro de UMA reclamação não
  derruba as outras, mas a rotina fica com erro na Saúde. Tópico `post_purchase` aceito na fila (vira `/claims/{id}`);
  é só para apressar.
- **Envio único** (`enviarMensagemDeReclamacao`, pelo `enviarResposta`): filtro → trava `ML_RESPONDER_RECLAMACOES` →
  trava da linha → relê a reclamação → recusa se fechou, se foi respondida fora, se não há ação, se o destinatário
  mudou ("etapa-mudou") ou se chegou mensagem nova → um `POST .../actions/send-message` com `{ receiver_role, message }`.
  **O envio também confere "o que a pessoa viu"** (`visto`: destinatário e última mensagem): a tela manda o que a
  janela mostrou, o MCP assina os dois no código de confirmação e o Telegram tira o destino da prévia clicada. Sem
  isso, a rotina atualizava a linha com a janela aberta e a mensagem escrita para o comprador ia ao mediador.
- **IA:** prompt próprio (`REGRAS_DE_RECLAMACAO`): nunca oferece reembolso, troca, devolução, reenvio, desconto nem
  compensação, não admite culpa, e a sugestão volta com o lembrete "O mediador do ML lê esta mensagem.".
- **Telegram:** o aviso da reclamação com conversa sai pelo atendimento, com botões, pelo interruptor `reclamacaoML` que
  já existia (chave `reclamacao-conversa:`, com a última mensagem e o destino: mensagem nova ou ida para a mediação =
  aviso novo). O aviso antigo sem botões (`reclamacoesAbertas`) não sai para a reclamação que tem linha no atendimento,
  e a `mediations` recém-aberta espera 10 min por essa linha.
- **Tela:** terceira aba (`/atendimento?tipo=reclamacoes`), a etapa na coluna do pedido, e a janela com a fala do
  mediador em âmbar, "Sua mensagem para o comprador / mediador do Mercado Livre", prazo, motivo, reputação e devolução.
  Conferida no navegador com duas reclamações de teste (`--manter`).
- **Desvios do plano:** a lista não ganhou colunas próprias de motivo e etapa (a etapa vai como selo na coluna do
  pedido); o link da linha de Vendas › Reclamações para a conversa **não foi feito**; o link "Abrir no ML" leva à venda
  (`/vendas/{pedido}/detalhe`) e não existe quando o Rise não tem o pedido; os testes das tarefas 5 a 7 e do reforço do
  Telegram foram escritos junto com o código, não antes.
- **Não visto de verdade:** nenhum `POST` de mensagem de reclamação, a recusa do ML por texto longo, o corpo da
  notificação `post_purchase` e a etapa `dispute` aberta na conta (só fechadas). A sugestão paga não foi rodada.

**Roteiro do dono para ligar a fase 3:** "sobe" (uma migration, com backup); marcar **Post Purchase** (claims e
claims_actions) nas notificações do aplicativo no painel do ML (opcional: só apressa); abrir a aba Reclamações e conferir
a reclamação aberta; só então `ML_RESPONDER_RECLAMACOES=true` no `.env` da VPS.

**Envio ligado e produto na reclamação (04/12/2026, "Aprovado" do dono no plano de 5 passos):** `ML_RESPONDER_RECLAMACOES=true`
no `.env` da VPS (cópia `.env.bak-20261204-133514`; só `app` e `worker` recriados). O caso que puxou: a reclamação 5626817950 abriu
como "Venda fora do Rise" porque o atendimento chegou ANTES da rotina `reclamacoesML` gravar a `ReclamacaoML` (a linha só copiava o
pedido dela); na volta seguinte se ligou sozinha (pedido 2000019457313352, Módulo Interface ESP32). Agora a `aplicarReclamacaoLida`
acha o pedido pela PRÓPRIA reclamação (`pedidoDaReclamacao`: `resource` order, ou o envio → `order_id`) e, fora do Rise, lê o
`/orders/{id}` UMA vez (itens, MLB e quantidade em `conversa.pedidoNoML`); `ligacoesDaReclamacao` preenche `itemId`, `anuncioId` e
`produtoId` da linha pelo 1º item (do pedido do Rise ou pelo MLB), sem nunca apagar uma ligação. A lista de reclamações ganhou a foto
(`FotoComLupa`), a janela a foto, o código do produto (link) e "Abrir reclamação no ML", que é o detalhe da venda
(`/vendas/{pedido}/detalhe`: pela ajuda do ML para vendedores, as ações e as mensagens da reclamação ficam lá), agora também fora do
Rise. Aviso novo `pedido-so-no-ml`. **Opção 1 do passo 5:** botão "Reclamações" com o número de abertas no cabeçalho de Canais de
Venda › Mercado Livre (só com `tela.atendimento`), e o link "Conversa" em Vendas › Reclamações
(`/atendimento?tipo=reclamacoes&status=todas&q=<id>&abrir=<id>`; o `?abrir=` abre a janela da linha). O `teste:atendimento-ml` fixa o
relógio do aviso do Telegram na época dos falsos (`AGORA_DOS_FALSOS`): com o relógio de verdade ele falhava desde 28/11/2026.
**Não visto de verdade:** a janela com foto na tela (o PC não tem reclamação no Atendimento) e o 1º POST real de mensagem.

### Pós-venda (04/12/2026, SEM deploy)

Spec `docs/superpowers/specs/2026-12-04-pos-venda-design.md`, plano `docs/superpowers/plans/2026-12-04-pos-venda.md`, aprovados pelo
dono (nome do canal: **Loja 4hobby**). Seis partes:

- **Linha do tempo do pedido na janela da reclamação do ML** (`lib/atendimentoML/linhaDoTempo.js`, `LinhaDoTempo.jsx`): as
  reclamações antigas do mesmo pedido em cinza, a atual em destaque. "Reembolsar o dinheiro" e "Falar com o Mercado Livre" ficam
  desabilitados com o motivo (essas ações só existem no painel do ML).
- **"Atendimento ML" saiu do menu** e virou o cartão **Pós-venda** de Canais de Venda, com abas Mercado Livre / Loja 4hobby / Shopee
  (`/atendimento?canal=ml|loja|shopee`; sem `canal` = ml, então os links antigos do Telegram e de Vendas continuam valendo). O
  recurso `tela.atendimento` passou a filho de `tela.canaisDeVenda`; o contador do menu e do cartão soma as do ML e as abertas da Loja.
- **Reclamações do cliente somadas em todos os canais** (`lib/clientes/reclamacoes.js`, aba Reclamações do cadastro do Cliente,
  `?aba=reclamacoes`): conta só reclamação ligada a pedido que o Rise já leu. **Com 2 ou mais** (`LIMITE` em
  `reclamacoes-regras.js`) aparece **Bloquear** (`acao.clientes.bloquear`), que bloqueia no Rise e, com `Cliente.mlCompradorId`,
  no ML (`POST /users/{seller}/order_blacklist` `{user_id}`; Desbloquear faz o `DELETE` só se o bloqueio lá deu certo,
  `bloqueioMl = "ok"`). **Nunca medido no ML de verdade**: o 1º bloqueio real é o teste. Venda NOVA de cliente bloqueado acende o
  "!" vermelho em Vendas e o aviso `clienteBloqueado` no Telegram. Migration `20261204b_cliente_bloqueio`.
- **Reclamação da Loja 4hobby** (pedidos do Bling e da LI; a do ML nasce no ML): "Abrir reclamação" no rodapé do pedido, conversa
  "O cliente disse / Nós respondemos" com notas, Encerrar e Reabrir (`lib/posVenda/reclamacoesLoja.js`, `acoes-loja.js`,
  `JanelaReclamacaoLoja.jsx`; migration `20261204c_reclamacao_loja`; recurso `acao.posVenda.reclamacaoLoja`). Também conta no
  cliente.
- **Bloco do domingo** (`lib/clientes/blocoDoDomingo.js`, `blocoClientesComReclamacoes`): "Clientes com 2 ou mais reclamações",
  com até 5 botões "Abrir cadastro: <nome>" para a aba Reclamações. **Ainda não ligado ao relatório de domingo 20h**: espera o
  relatório da sessão da Central de promoções (`produtosParados`). Ao ligar, o `tecladoDe` quer linhas (`botoes.map(b => [b])`).
- **Implantação na VPS:** as migrations sobem junto das da Central de promoções (20261204b, 20261204c, 20261205, 20261205b) e o
  Pós-venda usa o `mlDelete` do commit dela: as duas features sobem juntas. Reiniciar o app depois do `migrate` (Prisma velho
  dá 500 na tela do cliente). Depois, com o ok do dono, `node scripts/clientes-comprador-ml.js --simular` e `--confirmo` para
  gravar o comprador do ML nos clientes dos pedidos já lidos (sem flag sai com código 1).

### Central de promoções (04/12/2026, PRONTA, SEM deploy)

Pedido do dono: achar os produtos parados há mais de 3 meses e usar promoções para vender, numa tela só em Canais de Venda. Plano de
14 tarefas na main (commits `293ad2ad` a `67dd7992`, mais o fechamento), cada uma revisada. Desenho em
`docs/superpowers/specs/2026-12-04-central-de-promocoes-design.md`, plano em `docs/superpowers/plans/2026-12-04-central-de-promocoes.md`.

**Regras que não se quebram**
- **Promoção nunca muda o `precoVenda`.** O preço que vale hoje é o **preço em vigor** (`precoEmVigor`, `src/lib/promocoes/regras.js`): o
  da promoção LOJA_BALCAO ATIVA, senão o de tabela. Quem lê preço para fora usa ele: o Sincronizar com o Bling (sem "!" falso e sem
  empurrar a tabela por cima; a assinatura do ícone grava sempre a tabela), as propostas (preço sugerido e a busca do "+ Adicionar
  item") e a visão do Hobi (migration `20261205b_preco_em_vigor_hobi`, `ia_produto_publico.preco`). Se o dono muda o preço de tabela
  no meio da promoção, `acompanharPrecoDeTabela` atualiza só o `precoAntes.bling` na mesma transação, para a devolução não voltar o
  preço velho.
- **Parado** = conferido, nem Serviço nem Insumo, estoque acima de 0 e `Produto.ultimaVendaEm` (e `ultimaVendaCanal`) há mais de 90
  dias ou nula. Gravada em `aplicarPedidoLido` a cada pedido com item casado (kit conta nas peças e no kit). **Dinheiro parado** =
  estoque × custo (o mesmo custo do lucro: peças próprias, fornecedor padrão, rascunho do Bling, cadastro). Carga única dos 12 meses
  anteriores: `scripts/ultima-venda-carga-inicial.js`.
- **Kit de composição entra pela peça parada** (pedido do dono em 04/12/2026, Opção 1: "os kits de composição entram na promoção, pois é
  uma forma de vender o item parado que compõe o kit"): o kit com estoque e com alguma peça parada é parado, com o R$ parado DESSAS
  peças e a linha "Kit · peça parada: X" (a ordem o põe ao lado delas); o topo não o soma (nem no R$ nem na contagem) e mostra "N kits
  com peça parada" à parte. A linha da peça tem "em N kits", que abre a lista só dos kits dela (`?kitsDe=<id>`, fora do filtro
  Parados). A conta das peças corre no catálogo todo, antes da busca (`listarParaCentral`). O relatório de domingo não lista kits
  (`kits: false`: repetiriam o R$ das peças nos 10 de maior R$).
- **Piso = lucro zero, nunca prejuízo** (o piso de R$5 do preço do ML não vale na promoção). Produto sem custo é recusado ("sem custo
  para conferir o piso"). Loja e balcão: o piso é o maior entre o do Bling (balcão) e o da LI (meio de pagamento mais caro das Taxas).
  ML: `pisoML` lê `listing_prices` e o frete do vendedor em poucas amostras de preço e depois consulta em memória; o ML que banca parte
  do desconto soma `mlBancaPercentual` à receita (convite co-financiado).
- **Máximo de 14 dias, de calendário** (`fimDaPromocao`: 00:00 de São Paulo do 15º dia). A promoção nasce AGENDADA; a que passa do fim
  sem ser aplicada vira CANCELADA.
- **O mínimo de 5% vale só para o PRICE_DISCOUNT do próprio vendedor.** Convite de campanha segue a faixa do convite (mín. e máx. que o
  ML manda); convite SMART ou PRICE_MATCHING com **só preço sugerido aceita só aquele preço** (campo travado).
- **Cada anúncio do ML (o de 1 un. e cada kit) tem a sua `Promocao`** (pedido do dono: vale para a unidade e para os kits; desmarcar um
  é exceção). O desconto digitado vale para todos, o preço é editável um a um. Kit fora da Loja e balcão. Uma promoção aberta por
  lugar (índice único).
- **Promoção criada no painel do ML é espelhada** (origem `ML_PAINEL`) e **só se encerra lá**: o Sair do Rise recusa ("encerre por lá"),
  porque o Rise só apaga o que ele criou (origem RISE). O espelho **só lê o ML**; leitura com erro não muda nada, e a promoção RISE
  ATIVA só encerra quando o reconhecimento não acha a nossa (dúvida não mexe). Reconhecer: mesmo id basta; sem id, preço exato e datas
  pelo dia de São Paulo.
- **Preço que não volta é o fracasso.** Aplicar e devolver gravam os passos por lugar (`passos.bling|li|ml`, `precoAntes`), cada passo lê
  antes de escrever (repetir continua de onde parou) e as travas de escrita são conferidas antes de qualquer escrita. Falha de lugar:
  3 tentativas, 10 min entre elas, e então FALHOU com aviso `promocaoFalhou` no Telegram dizendo onde o preço ficou. **FALHOU com lugar
  ainda no preço da promoção ganha desfazer** (Sair leva a DEVOLVENDO) e **bloqueia nova promoção** do produto. Conferência diária das
  ENCERRADA dos últimos 7 dias: o preço que não voltou vira FALHOU. Toda ação com Sair. **A CANCELADA tem Reabrir** (pedido do dono em
  04/12/2026: "pode ter a opção de reabrir"): `reabrirPromocao` (`banco.js`) cria uma NOVA AGENDADA pelo `criarPromocao` com o mesmo
  lugar, preço e fim (início = o antigo ou agora, o que for mais tarde), então o piso, os 14 dias e o kit são conferidos de novo; a
  cancelada fica como está, com `passos.reabertaComo`. Só a do Rise (a do painel do ML reabre lá), uma vez só, e antes do fim. Na
  tabela a célula mostra "cancelada" com o link Reabrir (recusa em vermelho na própria célula).
- **Lucro de hoje na janela Promoção** (Opção 1 do dono em 04/12/2026): embaixo do lucro da promoção, em cinza, "hoje R$X" = o
  lucro no preço atual sem promoção, pela mesma conta (`lucroML` no anúncio do ML, `lucroLojaBalcao` no preço de tabela na Loja
  Integrada e no balcão; `LucroDeHoje` em `JanelaPromocao.jsx`). Aparece mesmo antes de digitar o preço.
- **Aba Mercado Livre da janela Promoção** (pedido do dono em 04/12/2026): janela mais larga (`max-w-5xl`), o título do anúncio e
  o nome de cada campanha inteiros (sem cortar), o MLB ao lado do código e os botões **Ver no ML** e **Painel do ML** embaixo de
  cada anúncio (`linkDoAnuncioML`/`linkDoPainelML` de `canaisDeVenda/ml/rotulos.js`).
- **Janela da campanha do ML abre na hora, 10 por página** (Opção 1 do dono em 04/12/2026: a 12.12, com 198 anúncios, levava ~6
  min lendo ~14 preços de cada um no ML). `lerParaCampanha` devolve a lista só do banco; `lerTaxasDaCampanha` (ação
  `lerTaxasDaCampanhaAcao`, no máximo 10 por pedido) lê o custo e as taxas dos anúncios da PÁGINA aberta, e a janela guarda o que
  já leu. A janela tem busca (código, MLB, nome) e ‹ ›; o anúncio ainda sem taxa fica desmarcado com "Calculando o lucro…", então
  "Entrar com os marcados" leva só os já vistos. **Os preços lidos no ML começam no menor preço possível** (`precosDasAmostras` em
  `promocoes/ml.js`: o mínimo do convite ou o sugerido na campanha, o preço da promoção no `criarPromocao`): abaixo dele a conta
  usa a amostra seguinte (frete e tarifa maiores), então o piso nunca sai abaixo do real e o lucro no próprio preço é exato.
- **Enviar mudanças do ML que SOBE o preço** de um anúncio com promoção ativa **pergunta antes** ("Subir o preço tira o anúncio da
  promoção ..."), pelo `confirmarPromocao`; comparado com o `original_price` lido do item. Leitura que falha também pergunta.

**Rotinas do worker (sem `await`, uma por vez, como o `monitorLI`)**
- **`promocoes`**, a cada 5 min: aplica as AGENDADAS que chegaram na data, devolve as que acabaram (ou pelo Sair), fecha as
  esgotadas, expira as agendadas vencidas e faz a conferência diária. Gravada em `RotinaDoWorker` (aparece na Saúde).
- **`promocoesML`**, de hora em hora, junto da releitura do estado dos anúncios (`relerEstadoML`): espelha as promoções de cada anúncio
  conferido (só GET). Abrir o editor do anúncio também espelha o dele, de propósito.
- **`promocoesCampanhasML`**: a leitura das campanhas da conta (convites) fica numa linha própria de `RotinaDoWorker` (a Saúde ignora),
  feita na releitura geral e não na de um anúncio só.

**Telegram:** relatório `produtosParados` **todo domingo às 20h** (São Paulo): quantos produtos e quanto dinheiro parado, novos da
semana, os maiores valores (com ✉ onde há convite) e os que terminaram promoção sem venda. **Segunda a partir das 08h recupera** o do
domingo que não saiu (chave `produtos-parados:<domingo>`, uma vez só). "Sem venda" conta o fim efetivo da promoção, nunca o
`atualizadoEm`. Botão "Abrir no Rise" para a Central.

**Tela** (`src/app/canais-de-venda/promocoes`, acesso próprio `tela.canaisDeVenda.promocoes`, ver e editar; a role Atendimento não o
ganhou na semeadura, o dono dá na matriz): abas **Produtos** e **Campanhas do ML** (`?aba=campanhas`). Produtos: o resumo (dinheiro
parado em primeiro), filtros Parados +90 dias (ligado), Em promoção e Com convite ML, 100 por página, cabeçalho que ordena, a coluna
por canal com o estado da promoção (falhou em vermelho com o motivo no `title`). A janela Promoção tem as abas Loja e balcão e
Mercado Livre (atalhos 5, 10, 15 e 20% e "no piso", lucro em R$ por lugar, Aplicar desabilitado com o motivo); a conclusão passa pelo
`ConclusaoDoEnvio`. Campanhas: janela com a caixa por anúncio, preço editável e o lucro com a banca do ML; quem daria prejuízo, fica
fora da faixa ou tem menos de 5% (no desconto do vendedor) vem desmarcado e desabilitado; a recusa de um não desfaz os outros. Em
Produtos, o preço de tabela **riscado** com o da promoção embaixo e "até dd/mm" (Loja e balcão), e a linha "ML: R$X até dd/mm"; no
cadastro, "Em promoção: R$X até dd/mm" abaixo do preço, que segue editável (`vitrine.js`).

**O que foi MEDIDO (04/12/2026)**
- **Loja Integrada**, no produto de teste inativo 405665318 (ZZ-TESTE-PROMO-LI, hoje na lixeira da LI, `removido: true`):
  `PUT /produto_preco/{id}` com `{cheio, custo, promocional, sob_consulta}` dá 200; o promocional relido vem como a string `"45.0000"`
  (4 casas); `promocional: null` tira. **`DELETE /produto/{id}` dá 405 (a API da LI não apaga)**; `PUT /produto/{id}
  {removido:true}` dá 200 e manda para a lixeira. Script: `dados/diag/medir-promocao-li-produto-teste.mjs`. No Bling, o `PATCH
  /produtos/{id} {preco}` no ZZ-TESTE-BLING deu 200 sem mexer nos vínculos das lojas nem no item do ML (por isso o Rise troca o
  preço do Bling na promoção e devolve no fim).
- **Mercado Livre, só leitura** (40 anúncios Conferidos da VPS): item sem promoção responde `HTTP 200 []`; a maioria tem um candidato
  PRICE_DISCOUNT com preço 0 e candidatos DEAL com ids como `P-MLB18377236`. **NÃO medido ao vivo: o POST de uma promoção** (formato
  da data, `start_date` no passado e o id da resposta). As datas vão em ISO com `-03:00`, como na documentação, e o `start_date` de uma
  promoção que o worker aplica depois da hora vai a agora + 1 min. **A 1ª promoção real do ML é o teste**: se o ML recusar, vira
  FALHOU na hora, visível, com a mensagem dele.
- **Carga inicial da última venda** rodada com `--simular` na VPS: 1.457 pedidos em 13 meses, 107 cancelados, 1.350 lidos, 37 sem
  produto do Rise; 460 produtos tiveram venda e 459 ganham data. Nada gravado. **O `--confirmo` só roda depois do deploy e com o ok do
  dono.**

**Para subir:** duas migrations, `20261205` (Promocao, CampanhaML, enums, `ultimaVendaEm`/`ultimaVendaCanal`) e `20261205b` (a visão do
Hobi, `CREATE OR REPLACE`): **backup antes**. Depois: `--simular` e `--confirmo` da carga, conferir a rotina `promocoes` na Saúde e a
1ª promoção do ML com um produto só. A trava de escrita do ML (`ML_PUBLICACAO`) e a do Bling e da LI valem para a promoção igual a
qualquer escrita; o PC segue com tudo fechado.

**Fica para depois (minors aceitos, não são recurso):** kits entram nos parados com R$0; CANCELADA sem Reabrir; Sair em promoção ML
ATIVA depende do `DELETE` real; a janela lê as tarifas do ML a cada abertura (lenta com muitos kits); `riseAi/busca.js` filtra
`precoMaximo` pelo `precoVenda`; promoção ML cujo id o ML normaliza sem id e fora da tolerância de datas encerra sem aviso. Lista
completa no ledger `.superpowers/sdd/2026-12-04-central-de-promocoes/progress.md`.

## Trabalho em paralelo: worktrees

**As worktrees `sistema-rise-agente-1` e `sistema-rise-agente-2` foram removidas em 12/10/2026** (pedido do dono: não
usa mais as duas frentes "Agente 1" e "Agente 2"). Os branches `agente-1` e `agente-2` foram apagados aqui e no GitHub;
todo o trabalho deles já estava na `main`. O `dados/` de cada uma era um atalho (junction) para o `dados/` desta pasta:
**o atalho foi tirado antes de apagar as pastas**, e os arquivos de verdade ficaram (1.567 antes e depois). As duas
entradas `agente-*` do `launch.json` da pasta de cima também saíram.

Hoje há **uma pasta só** (`sistema-rise`, branch `main`), e várias sessões do Claude podem trabalhar nela ao mesmo tempo:

- **Cada sessão commita só os próprios arquivos**, depois de conferir o `git status` (outra sessão pode ter o mesmo
  arquivo alterado; no `CLAUDE.md`, commitar só o próprio trecho e conferir o HEAD depois).
- **Regra do schema:** o banco é um só e o `migrate diff` compara o banco VIVO com o schema; **só uma sessão mexe no
  schema por vez**, e depois de uma migration o `db.js` recria o client sozinho (reiniciar o servidor se a tela disser
  "banco indisponível").
- **Worker: um por vez** (a trava do Postgres garante; o segundo sai com código 3).
- Se um dia voltar a trabalhar com worktrees, o desenho antigo está no histórico deste arquivo (antes de 12/10/2026):
  `.env` e `certificates/` copiados, `dados/` como atalho para o mesmo `dados/`, porta 3000 para quem refaz OAuth, e
  **tirar o atalho antes de apagar a pasta** (apagar a pasta com o atalho dentro pode apagar o `dados/` de verdade).

## Trabalhando neste projeto

- Verifique com evidência: consulte a API real (leitura é segura), meça nos logs, teste o
  caminho de erro — não só o feliz.
- Prefira `Edit` a reescrever arquivo inteiro com `Write`.
- Antes de commitar: `npm run lint`, e confira que `.env`, `certificates/` e `dados/` ficam
  de fora.
