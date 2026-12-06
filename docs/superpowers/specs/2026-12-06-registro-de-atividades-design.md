# Registro de atividades dos usuários (desenho)

06/12/2026. Pedido do dono: "um sistema de log completo das tarefas relevantes feitas pelos usuários".

## Para que serve

O dono quer entender que erros os funcionários cometem no Rise, para ajustar o sistema ou instruir a pessoa. Ele vai
perguntar pelo chat (Claude ligado ao MCP do Rise) coisas como "o produto 101001 foi excluído, me mostre o que
aconteceu", e a resposta precisa contar o fluxo: quem fez, quando, o que veio antes e depois.

Usuários: Maicol, Andrea e Ana. A Ana ainda não existe; o dono cria em Configurações › Usuários (a senha é dele).
Cada pessoa precisa entrar com o próprio login, senão o registro não distingue quem fez.

## Objetivos

- Toda ação relevante feita por uma pessoa (pela tela ou pelo Claude/MCP) vira uma linha: quem, quando, o que, em
  qual produto/pedido/compra/anúncio, o antes e o depois do que mudou, e se deu certo.
- As tentativas recusadas pelo Rise também entram ("tentou excluir o 101001; barrado: tem anúncio publicado"). É onde
  o erro do funcionário aparece.
- Consulta pelo chat: uma ferramenta de leitura no MCP devolve a linha do tempo de um código, de uma pessoa ou de um
  período.
- Consulta pela tela: Configurações › Atividades, só para o Administrador.
- Exclusão guarda uma cópia do que foi apagado.

## Fora do escopo

- Páginas abertas, buscas e leituras (só o que grava ou envia).
- Rotinas automáticas (coleta, sincronização de estoque, webhooks, worker). Só ações de pessoas.
- Entrada e saída do login (o Tinyauth cuida; `ultimoAcessoEm` continua).
- Desfazer pela tela de atividades. É só leitura.
- Juntar a `AuditoriaDeAcesso` e a `ChamadaMcp` antigas na tabela nova. Elas continuam como estão.
- Lixeira de produto (restaurar excluído).

## O que seria um fracasso

- O registro derrubar ou atrasar uma ação: falha ao registrar nunca impede o trabalho (vai para o log do servidor).
- Guardar segredo (senha, token, chave) ou dado pessoal aberto (CPF, telefone, e-mail vão mascarados).
- Linha que não diz em qual código mexeu: sem isso a pergunta do dono não tem resposta.
- A tabela crescer sem limite.

## Caminhos considerados

1. **Registro por ação, com detalhe (escolhido pelo dono).** Cada ação relevante chama um registrador com o alvo e o
   antes/depois. Trabalhoso (passar ação por ação), mas é o único que responde "o que aconteceu com o 101001".
2. **Gatilhos no banco.** Pega tudo sozinho, mas o banco não sabe o login de quem clicou e as rotinas automáticas
   enchem de ruído. Descartado.
3. **Registro raso nos pontos de acesso.** Só "fulano usou a área tal". Não diz o código nem o que mudou. Descartado.

## Desenho

### Tabela `Atividade` (migration nova)

| Campo | O que guarda |
|---|---|
| `id`, `quando` | cuid e a hora |
| `login`, `nome` | quem fez (o nome copiado na hora; sobrevive ao usuário apagado). No PC sem simulação: "pc" |
| `origem` | `tela` ou `mcp` |
| `acao` | `produto.excluir`, `compra.lancarEstoque`, `mcp.ajustarEstoque`... |
| `resultado` | `ok`, `recusado` (o Rise barrou) ou `erro` (falhou) |
| `mensagem` | a frase que a pessoa viu quando foi recusado ou deu erro |
| `alvoTipo`, `alvoId`, `alvoCodigo` | o alvo principal: `produto` + id + SKU; `pedidoDeVenda` + id + número... |
| `relacionados` | lista de marcas `tipo:codigo` (ex.: `produto:101001`) de tudo o que a ação tocou, o alvo incluído |
| `resumo` | uma frase em português: "Excluiu o produto 101001 (Arduino Uno R3)" |
| `antes`, `depois` | JSON só com os campos que mudaram; na exclusão, `antes` é a cópia do que foi apagado |

Índices: `relacionados` (GIN), `(login, quando)`, `(quando)`. Sem chave estrangeira.

`relacionados` existe porque uma ação toca vários códigos: lançar uma compra mexe no estoque de 10 produtos, e a
pergunta "o que aconteceu com o 101001" precisa achar essa linha.

Limites por linha: texto longo (descrição) cortado em 300 caracteres por campo; o JSON de `antes` + `depois` limitado
a 8 KB (acima disso, só os nomes dos campos que mudaram). Dados pessoais mascarados com o mesmo `mascararDadosPessoais`
do registro do MCP. Campos de segredo nunca entram: a linha diz "trocou a chave", sem o valor.

### Registrador (`src/lib/atividades/`)

- `registrarAtividade({ acao, alvo, relacionados, resumo, antes, depois, resultado, mensagem })`: lê o login da
  `sessaoDeAcessos()`, monta a linha e grava. Nunca lança.
- `mudancas(antes, depois, campos)`: devolve só o que mudou, já cortado e mascarado.
- `comAtividade(...)`: invólucro para ações que devolvem `{ ok, erro }`; registra sozinho o `recusado` com a frase do
  erro, para não repetir código em cada `return { ok: false }`.
- No MCP: um ponto só. Depois de cada ferramenta que não é de leitura e que gravou (`confirmo: true`, ou as de gravar
  direto), o servidor grava a `Atividade` com `origem: "mcp"`, `acao: "mcp.<ferramenta>"` e os `relacionados` tirados
  dos argumentos (código, número do pedido). A `ChamadaMcp` continua igual.

### O que entra (por entrega)

**Entrega 1: base + Produtos**
- Tabela, registrador, limpeza, ferramenta do MCP, tela.
- Produtos: salvar (campos que mudaram), excluir um e vários (cópia: código, nome, EAN, estoque, preços, localização,
  fornecedor padrão, anúncios), preço e localização pela edição rápida, ajuste de estoque, fornecedores e concorrentes
  do produto, remover arquivo/imagem, imagem principal, conferido, não anunciar, enviar/sincronizar com Bling e LI.
- Tudo o que grava pelo MCP.

**Entrega 2: vendas, compras e estoque**
- Pedidos: em separação, folha, observações, frete manual, vínculo de cliente, aceitar divergência, nota de devolução.
- Conferência: abrir, aceitar/desfazer linha, reabrir, embalagem, nota (emitir, informar), etiqueta. Bipe: só o bipe
  ERRADO vira linha (o bipe certo seria volume sem valor).
- Envios: comprar, cancelar e imprimir etiqueta, envio avulso, recarga.
- Compras: criar, salvar, mudar status, reabrir, lançar e desfazer estoque, excluir, comprovantes e notas, AliExpress.
- Estoque: mover no mapa, colunas e modelos, insumos, ribbon, produção, etiquetas de saquinho.

**Entrega 3: canais, atendimento e cadastros**
- Mercado Livre: salvar, publicar, enviar mudanças, clonar, variante, excluir anúncio, dados fiscais, igualar preço.
- Loja Integrada, Promoções, Taxas.
- Atendimento: enviar, ignorar, reabrir; reclamações da loja.
- Propostas: criar, salvar, situação, excluir, gerar pedido.
- Cadastros: clientes, fornecedores/concorrentes, marcas, condições, transportadoras, caixas.
- Licenças, Importação, Estudos, Fontes da coleta (salvar, excluir, pausar).
- Configurações e Integrações: salvar e desconectar (sem valores de chave).

Cada entrega tem um guarda estático no teste: uma lista "estas ações precisam registrar" conferida contra o código,
para ação nova não nascer sem registro.

### Consulta pelo chat (MCP)

`consultarAtividades`, só leitura. Argumentos: `codigo` (SKU, número de pedido ou compra), `tipo`, `login`, `acao`,
`de`, `ate`, `resultado`, `limite` (padrão 100). Devolve as linhas em ordem de tempo com data e hora de São Paulo,
quem, resumo, resultado, mensagem e o antes/depois. Com `codigo`, procura em `relacionados`. Acesso: recurso novo
`tela.configuracoes.atividades`, não delegável (só Administrador).

### Tela Configurações › Atividades

```
Atividades                                                     [100 por página] ‹ 1 de 12 ›
Quando ▾          Quem ▾    Ação ▾              Onde ▾           Resumo                         Resultado ▾
06/12 10:02:11    Andrea    Excluir produto     101001           Excluiu o produto 101001 ...   ok
06/12 10:01:40    Andrea    Excluir produto     101001           Tentou excluir o 101001        recusado
06/12 09:58:03    Andrea    Ajustar estoque     101001           Estoque de 12 para 0           ok
```

Cabeçalho com filtro em toda coluna, 100 por página com a navegação no canto direito (padrões do Rise). Clicar na
linha abre o antes e o depois e a mensagem. "Onde" é link para o produto/pedido quando ele ainda existe.

### Limpeza

Guarda 12 meses. Uma rotina diária apaga o que passou disso e aparece em Saúde do Rise como as outras rotinas.

## Carga

- Memória: nada fica em memória; cada linha vai direto ao banco.
- Por ação: uma gravação a mais (poucos milissegundos, estimado).
- Banco: cerca de 1 KB por linha (medido na `LogIntegracao`: 30.524 linhas em 34 MB). Com 300 a 1.000 linhas por dia,
  120 a 400 MB por ano; a limpeza de 12 meses trava nesse tamanho.
- Antes de implementar: conferir o disco livre da VPS.

## Decisões minhas (o dono pode mudar)

- Guardar 12 meses.
- Bipe certo da conferência não entra; só o errado.
- Rotinas automáticas ficam de fora.
- O PC também registra (login "pc"), para dar para testar.
- Três entregas, cada uma com deploy próprio.

## Para o construtor

- Onde ler o estado "antes" em cada ação (a maioria já lê o registro para validar).
- O texto de cada `resumo`.
- Como a rotina de limpeza entra no worker e na Saúde do Rise (seguir as rotinas existentes).
- Teste novo `npm run teste:atividades` (Postgres local, sem rede, só dados `ZZ-AT-*`).
