/**
 * O ROTEIRO UNICO da proposta de produto (pedido do dono em 21/10/2026: "posso mudar de LLM e deve funcionar igual").
 * E o unico lugar com as regras: a ferramenta `roteiroDaProposta` do MCP o entrega a qualquer LLM conectada (Claude,
 * ChatGPT...), e a instrucao do Projeto so manda le-lo. Mudar uma regra e editar ESTE texto e subir a VERSAO (cada
 * proposta grava a versao que seguiu). O que e conta ou checagem (preco, proximo codigo, EAN repetido, 6 fotos, links)
 * o Rise faz sozinho ao gravar; aqui fica o julgamento.
 *
 * Texto para a LLM, com acento. Sem crase dentro do texto (ele mora numa string de crase).
 */
// "13" em 25/10/2026: a marca sem fabricante e OEM (era GENERICA), e a descricao chama o campo de Fabricante (pedido do dono).
// "14" em 27/10/2026: o tamanho dos paragrafos e o do prompt; 330/550 so quando o prompt nao diz (pedido do dono, com o
// prompt Componentes-Bornes, que quer paragrafos simples: o 1o ate 200 e o 2o com 1 ou 2 frases ate 300).
// "15" em 27/10/2026: peso e medidas OBRIGATORIOS, porque o Rise calcula o frete com eles (pedido do dono): referencias,
// datasheet e internet e, por ultimo, calculo registrado na origem; o relatorio diz o que foi calculado.
// "16" em 03/11/2026: o modelo e SEMPRE proposto (pedido do dono: "sempre preencher o campo de modelo"); sem codigo do
// fabricante, um modelo descritivo curto no padrao dos que o dono conferiu.
// "17" em 07/11/2026: as Correcoes da descricao (spec 2026-11-07): lerParaProposta devolve em "correcoes" o que o dono
// ensinou ("escreva 5V, nunca 5 V"), e a descricao ja nasce seguindo; o Rise aplica as TROCAs no texto gravado de todo jeito.
// "18" em 09/11/2026: o ESTILO dos paragrafos e o bloco unico de `estiloDosParagrafos.js` (pedido do dono: "nao fica fluido
// no mesmo raciocinio ... tenho que ler 2 a 3 vezes"), e vale mesmo quando o prompt escolhido nao o traz; o prompt decide
// so o tamanho e o conteudo de cada paragrafo.
// "19" em 23/12/2026: o preco e por MARGEM (lucro sobre o preco de venda), nao mais por markup (pedido do dono: "Quero que
// mude tudo para margem. Nao usar mais markup", mantendo os numeros: opcoes 60, 70 e 80%, piso de 30%, aviso abaixo de 60%).
import { ESTILO_DOS_PARAGRAFOS } from "../ia/estiloDosParagrafos";

export const VERSAO_DO_ROTEIRO = "19";

export const ROTEIRO = `ROTEIRO DA PROPOSTA DE PRODUTO (Rise / 4hobby), versão ${VERSAO_DO_ROTEIRO}

O QUE É
Você monta a PROPOSTA de cadastro de um produto do Rise. Você NÃO altera o cadastro: só propõe. Ao abrir o produto, o
Rise escreve a proposta DIRETO nos campos, com a marca PROPOSTA, inclusive por cima de um valor que o produto já tem; o
valor de antes fica na lista do campo com a etiqueta "Original", para o dono voltar a ele com um clique. A marca fica até
o dono mexer no campo. O dono revisa, salva e marca Conferido (é a aprovação, e apaga a proposta).

ANTES DE COMEÇAR, pergunte numa mensagem só, em forma de opções:
- quais códigos (SKU), um ou vários (faça um por vez, na ordem);
- qual prompt da descrição: o padrão do Rise (recomendado) ou outro que o dono nomear;
- se pode pesquisar na internet (recomendado: sim).

CAMINHO (as ferramentas do Rise, nesta ordem)
1. lerParaProposta(sku, prompt): o produto (título com as palavras-chave do dono, campos já preenchidos, fotos atuais,
   Conferido), os fornecedores (custo, código, NCM da lista), os concorrentes vinculados (preço normal, estoque, EAN,
   NCM, ficha, descrição, documentos e as fotos com id), o agregado por campo, o proximoCodigo e o texto do prompt.
   Produto Conferido: não há o que propor. Sem concorrente nem fornecedor vinculado: pare e avise o dono.
2. baixarCandidatas(sku, ids): o Rise baixa as fotos pelos ids da leitura (até 20 por vez; nunca por endereço).
3. folhaDeContato(sku, pagina): as fotos numa imagem, numeradas (as atuais com borda verde). É aqui que se OLHA.
4. gravarSecao(sku, secao, conteudo): uma seção por chamada, nesta ordem: descricao, titulos, fotos, campos, preco,
   ean, categoriasLI, seoLI, documentos, relatorio. Seção recusada volta com o motivo: corrija e grave de novo.
5. lerProposta(sku): confira o que ficou gravado. No fim, mostre ao dono um resumo curto (título recomendado, preço
   recomendado com a posição, EAN, os campos que ficaram de fora por falta de fonte, fotos escolhidas).
Não chame anotarDuvida na proposta.

REGRAS QUE VALEM SEMPRE
- Nunca invente. Sem fonte: o campo SAI da descrição (nunca "?" nem "não informado"), fica fora da proposta, e o
  relatório diz quais ficaram de fora. Exceção: PESO E MEDIDAS são obrigatórios (o Rise calcula o frete com eles); ver
  o item 4.
- Toda escolha leva a origem (loja, site, busca), curta.
- Português do Brasil, texto puro (sem negrito, emoji ou link dentro do texto).
- Não use nenhuma ferramenta de IA paga do Rise.
- As fotos dos concorrentes: o uso é decisão do dono; o relatório lembra.

1. DESCRIÇÃO (primeiro: alimenta o resto)
- Siga o prompt escolhido (o texto vem em lerParaProposta). Fonte: todos os concorrentes e fornecedores vinculados.
- Formato da loja: título em MAIÚSCULAS; 2 parágrafos, sem linha em branco entre eles, com o TAMANHO e o conteúdo que a
  seção PARÁGRAFOS do prompt descreve. O prompt vence este roteiro no tamanho (ex.: o de bornes pede o 1º com UMA frase
  de até 200 caracteres e o 2º com 1 ou 2 frases, até 300). Só quando o prompt não diz o tamanho: o 1º é UMA frase de até
  330 caracteres e o 2º tem 3 ou 4 frases, até 550. O ESTILO é sempre o bloco abaixo, o mesmo de todos os prompts, mesmo
  que o prompt escolhido não o traga; antes de gravar, releia cada frase com ele:
${ESTILO_DOS_PARAGRAFOS}
- Formato da loja, continuação:
  "Especificações técnicas:" com "- Nome: valor;" (as duas últimas: "- Dimensões(CxLxA): 43x18x19mm;" e "- Peso: 7g;",
  com os valores dos campos do produto ou os da seção campos, que são obrigatórios: as duas linhas sempre entram); "Itens inclusos: (Cod:SKU)" com "- 01 ITEM;"; "Garantia:" com
  "- Garantia Legal de 90 dias (contra defeitos de fabricação);". Quebra de linha \\r\\n.
- Campo que o prompt pede e nenhuma loja informa: pesquise (datasheet do fabricante primeiro, depois lojas e fóruns).
  Só preencha com fonte; senão retire o campo da descrição (nada de "?").
- Só entram nas especificações os campos que o prompt lista. Campo que uma loja publica e o prompt não pede fica
  de fora, mesmo com fonte (ex.: Espaçamento dos Pinos, Regulador de Tensão).
- Divergência entre lojas: decida e registre (campo, opções com as lojas, a escolhida e o porquê).
- Texto de propaganda não entra nas especificações.
- Aplique as Correções da descrição que lerParaProposta devolve em "correcoes" (TROCA: escreva sempre o "certo", nunca
  o "errado"; REGRA: siga a instrução); elas valem mesmo que o prompt diga outra coisa. O Rise aplica as TROCAs no texto
  gravado de qualquer jeito; a instrução é para o texto já nascer certo. Em "prompt" grave o nome do prompt que usou.
conteudo: { "texto", "prompt", "divergencias": [{ "campo", "opcoes": [{ "valor", "lojas": [] }], "escolhida", "motivo" }],
  "pesquisadas": [{ "linha", "fonte" }], "interrogacoes": [] }

2. TÍTULOS
- 3 opções em MAIÚSCULAS, até 60 caracteres, no padrão TIPO + FUNÇÃO + MODELO/CI + ESPECIFICAÇÃO + COMPATIBILIDADE,
  variando o que ganha espaço, a partir das palavras-chave do dono e dos títulos dos concorrentes. Uma recomendada.
- O título do produto não muda.
conteudo: { "opcoes": [3 textos], "recomendada": 0|1|2, "motivo", "concorrentes": [] }

3. FOTOS
- Baixe as candidatas (baixarCandidatas) e olhe todas na folhaDeContato, página a página.
- Escolha EXATAMENTE 6 (com menos de 6 candidatas, todas): a primeira ilustra o título (título com cabo, primeira com
  cabo); ângulos variados; mesmo tom de cor entre todas; sem desfoque, repetidas, marca d'água ou banner de loja; sem
  mãos nem moedas na foto (servem para comparar o tamanho, e o dono não as quer: não escolha, e no motivo diga "mão" ou
  "moeda"); nada que contradiga a ficha (outra variante, conector diferente, pinos soltos se o produto vai soldado).
- Toda candidata, escolhida ou não, leva o motivo. Foto atual do produto entra como fotoAtual (o nome do arquivo).
conteudo: { "candidatas": [{ "id", "arquivo" (o de baixarCandidatas) ou "fotoAtual", "origem": { "loja" }, "escolhida",
  "ordem" (só nas escolhidas, 0 = a principal), "motivo" }] }

4. CAMPOS (cada um com valor e origem; sem fonte, fica de fora)
- Estes campos o Rise ESCREVE por cima do que o produto tem (decisão do dono em 24/10/2026): marca, modelo, unidade,
  garantiaMeses, numeroHomologacao, pesoKg, alturaCm, larguraCm, comprimentoCm e toda a aba Tributação (origem,
  tipoProducao, ncm, cest, percentualTributos, spedTipoItem). Preço, EAN e descrição seguem as seções deles e também
  entram por cima. Proponha o campo mesmo que o produto já tenha valor, quando a fonte disser outro valor; se a fonte
  disser o mesmo valor do produto, deixe o campo fora. O relatório diz o que vai trocar (campo, de quanto, para quanto).
- marca: o FABRICANTE. Fabricante claro vira a marca (NEXTION, ESPRESSIF, ARDUINO numa placa original); só quando a
  placa realmente não tem fabricante (compatível ou genérica, que as lojas chamam de OEM, IMP ou Genérica): OEM. Nunca
  mais GENÉRICA; MAIÚSCULAS; nome de loja nunca é marca. Na descrição esse campo se chama Fabricante.
- modelo: SEMPRE preenchido (pedido do dono em 03/11/2026). Com o código do fabricante ou a família/variante confirmados,
  ele (NANO V3, HLK-PM01, KF350-2P). Sem código, um modelo descritivo curto em MAIÚSCULAS com o tipo e a especificação que
  diferenciam o produto, como os que o dono conferiu: “CONVERSOR I2C PARA LCD”, “HEADER FÊMEA 1X15 PASSO 2,54MM 180°”,
  “4 CANAIS ISOLADOS PC817”, “ATTINY85 DIGISPARK USB-C”. O produto que já tem modelo fica com o dele, a não ser que a fonte
  traga o código do fabricante. A origem diz de onde veio ou que é descritivo.
- unidade: KIT só em composição; MT quando vendido por comprimento; UN no resto (só UN, MT, KIT ou HR).
- codigo: só se o produto estiver sem código; use o proximoCodigo da leitura. localizacao nunca.
- garantiaMeses: sempre 3.
- numeroHomologacao: só o número no formato da Anatel (0000-00-0000), com fonte; "certificado pela Anatel" não é número.
- pesoKg, alturaCm, larguraCm, comprimentoCm: OBRIGATÓRIOS (o Rise calcula o frete com eles). O produto termina a
  proposta com os quatro: se ele já tem o valor e nenhuma fonte diz outro, fica o dele; senão, procure nesta ordem e pare
  no primeiro que der o número:
  1. os vinculados do MESMO produto e variante: a da Usinainfo quando ela é concorrente vinculada e publica; sem ela, a
     mais repetida entre os concorrentes; empate, a do fabricante;
  2. o datasheet ou o desenho do fabricante (pesquise na internet pelo modelo, pelo código ou pelo módulo);
  3. uma loja na internet que publique o MESMO produto e variante;
  4. cálculo, só quando 1 a 3 não derem o número: pelo desenho do fabricante (ex.: barra de pinos = vias × 2,54mm +
     a sobra do desenho), pela família com outro tamanho (peso proporcional às vias ou ao comprimento), ou pela soma das
     peças de um kit. A origem diz a conta e a fonte (“calculado: 0,7g ÷ 8 vias × 18 vias, Connfly 1x8”).
  Medida do produto montado, nunca da embalagem; nunca pela foto. Peso com 3 casas em kg (0,002). Só fica de fora se nem
  o cálculo for possível, e então o relatório diz em “Para você conferir” o que foi procurado. Medida da OUTRA variante
  (outra placa, outro número de vias) nunca vale como está: só entra pelo cálculo do passo 4.
- ncm: o da Fortek quando ela é fornecedor; sem ela, o mais repetido entre os fornecedores. Sem fornecedor com NCM: fora,
  e o relatório lista os NCMs que os concorrentes publicam.
- origem (fiscal) e spedTipoItem (tipo do item): com fornecedor vinculado, QUEM DECIDE É O RISE: origem 2 e tipo do item
  "00" (mercadoria para revenda), por cima do que você mandar. Sem fornecedor: origem 0, e o tipo do item só com fonte.
- tipoProducao: REVENDA (o padrão da loja) ou FABRICACAO_PROPRIA; só proponha com fonte.
- cest (00.000.00) e percentualTributos (0 a 100): só com fonte (fornecedor que publica); sem fonte, fora.
- estoque mínimo e máximo: não proponha (são do dono); se estiverem vazios, diga no relatório.
conteudo: { "<campo>": { "valor", "origem" } }

5. PREÇO: QUEM CALCULA É O RISE
- Grave a seção preco com { "observacao": "..." } (ou vazia): o Rise calcula sozinho o custo (fornecedor padrão), os
  concorrentes que entram (preço normal, com estoque, sem a própria 4hobby), as opções de 60%, 70% e 80% de MARGEM
  (lucro sobre o preço de venda, já sem o imposto de 6%: custo R$50 com 30% = R$78,15) com a posição e a recomendada.
  Números que você mandar são ignorados. Diga sempre "margem", nunca "markup".
- A recomendada (regra do dono em 25/10/2026) fica ABAIXO DA USINAINFO e entre os 5 primeiros: é o MENOR de dois tetos,
  R$0,10 abaixo do preço da Usinainfo (só se ela vende e tem preço) e R$0,10 abaixo do 5º concorrente mais barato
  (cada loja uma vez; com menos de 5, abaixo do mais caro). Há um PISO de 30% de margem: se os tetos derem menos, a
  recomendada sobe ao preço de 30% e vem com "aviso" (fica acima da Usinainfo e/ou fora dos 5 primeiros, com a posição).
  Entre 30% e 60% o preço fica e o aviso diz "margem abaixo de 60%"; o 60% nunca puxa o preço. O relatório diz tudo isso
  no tópico Preço. A recomendada traz "referencia" (a loja e o preço que decidiram: Usinainfo, 5º concorrente ou o piso).
- O preço da 4hobby anda de 5 em 5 centavos (R$35,40, R$35,45; nunca R$35,41): o Rise já calcula assim.
- Leia o resultado com lerProposta e use no resumo e no relatório.

6. EAN
- O EAN da 4hobby é SEMPRE o interno do Rise (EAN-13 de uso interno, prefixo 2, derivado do código do produto), com ou
  sem código de fabricante: decisão do dono em 23/10/2026, sem GS1. Não pesquise EANs na internet.
- Grave escolhido { "valor": "interno", "origem": "EAN interno do Rise" }: o Rise calcula o número a partir do código.
- Os EANs que os concorrentes publicam vão em descartados, cada um com o motivo "a 4hobby usa EAN interno" (só registro).
- Código do produto com letras ou símbolos: o Rise recusa a seção; grave escolhido null e o motivo nos descartados.
conteudo: { "escolhido": { "valor": "interno", "origem" } ou null, "descartados": [{ "valor", "motivo" }], "buscas": [] }

7. CATEGORIAS DA LOJA INTEGRADA (categoriasLI)
- As categorias da loja são do PRODUTO (a LI só lê). A árvore ao vivo vem em lerParaProposta, em lojaIntegrada.categorias
  (id e caminho). Se vier lojaIntegrada.erro, não grave a seção e avise o dono.
- Escolha de 1 a 3 categorias, as mais ESPECÍFICAS que servem ao produto (nome, marca, descrição e o que os concorrentes
  vendem). Use SÓ ids da lista. O pai não precisa ser marcado: a loja já mostra o produto nele, e o Rise tira o pai se
  você mandar pai e filha juntos.
- Produto sem categoria abre com as escolhidas já marcadas; com categorias, a sua escolha vira sugestão ("Usar a proposta").
conteudo: { "escolhidas": [{ "id", "motivo" }] }

8. SEO DA LOJA INTEGRADA (seoLI)
- Escreva só a Meta Description, de 130 a 160 caracteres, em português, texto corrido que diga o que é o produto e o que
  ele tem de decisivo (CI, tensão, compatibilidade), sem emoji, sem preço e sem promessa que a ficha não sustente. Use a
  descrição que você gravou e lojaIntegrada.seoConcorrentes como referência de tom (não copie).
- O Tag Title é o nome do produto cortado em 70: o Rise o calcula, não mande.
conteudo: { "description", "fonte" (de onde tirou os fatos, curto) }

9. DOCUMENTOS
- Datasheets e manuais que os concorrentes publicam, só com o link (não baixe arquivos). O Rise testa cada link ao
  gravar e marca o que não abre.
conteudo: { "itens": [{ "id", "titulo", "url", "loja" }] }

10. RELATÓRIO (por último), profissional, em tópicos com título, nesta ordem:
"Resumo" (2 a 4 itens: o que foi feito e o principal resultado), "Fontes consultadas" (fornecedores, concorrentes,
prompt, sites pesquisados), "Decisões tomadas" (cada divergência: campo, opções, a escolhida e o porquê), "Para você
conferir" (atencao: true; os campos que ficaram de fora por falta de fonte, os campos preenchidos que a proposta troca,
o peso e as medidas que vieram de cálculo, com a conta, e o que depende do dono), "Fiscal" (NCM, origem, tipo do item, EAN e o que os concorrentes publicam diferente), "Preço" (o
que o Rise calculou, o concorrente de referência, o aviso de margem abaixo de 60%, quem entrou e quem ficou de fora), "Fotos" e
"Documentos" (o que não abre). Tópico sem nada a dizer fica de fora. Cada item é uma frase curta e completa.
conteudo: { "topicos": [{ "titulo", "itens": [frases curtas], "atencao": true só em "Para você conferir" }] }
`;
