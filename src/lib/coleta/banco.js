import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";

import { normalizar } from "@/lib/texto";
import { EXPRESSAO_AMPLA_COLETADO, ondeAchou, padraoLike, palavrasDaBusca, textoDaFicha, todasAsPalavrasOuTambem } from "@/lib/buscaAmpla";

import { chaveSemColisao, linhaDePreco, linhaDoProduto, mudouPreco, produtoDaLinha } from "./linha";

/// Decimal do Prisma vira numero: a tela compara e formata precos.
const numeroDoBanco = (valor) => (valor === null || valor === undefined ? null : Number(valor));

/**
 * Gravacao e leitura da coleta no Postgres.
 *
 * Substituiu os dados/coleta/<dominio>/produtos.json em 15/09/2026. A regra que
 * sustenta a estrutura: SO ESCREVE O QUE MUDOU. O produto tem uma linha so,
 * atualizada no lugar; o preco tem serie propria, que ganha registro apenas
 * quando o valor muda.
 */

/// Linhas por insercao. O Postgres aceita 65.535 parametros por comando, e a
/// linha tem uns 35 campos: 500 fica longe do teto.
const LOTE = 500;

/// Campos Json da linha. O Prisma recusa `null` puro neles — exige dizer se e
/// NULL do banco ou o valor JSON null —, e o que se quer e NULL do banco.
const CAMPOS_JSON = [
  "impostos",
  // undefined (lista em reais) tambem vira NULL: a fonte que deixar de mandar em dolar perde o original velho.
  "precoOriginal",
  "precosPorQuantidade",
  "imagens",
  "especificacoes",
  "documentos",
  "variantes",
  "seo",
  "plataforma",
  "origens",
];

function paraGravar(linha) {
  const dados = { ...linha };
  for (const campo of CAMPOS_JSON) {
    if (dados[campo] === null || dados[campo] === undefined) dados[campo] = Prisma.DbNull;
  }
  // Fora da assinatura quando ausente (ver linha.js), mas no banco a ausencia
  // precisa APAGAR o valor antigo: undefined num update deixaria o multiplo velho.
  if (dados.multiploVenda === undefined) dados.multiploVenda = null;
  for (const campo of ["precoMontagem", "emMontagem", "aChegarPrevisao"]) {
    if (dados[campo] === undefined) dados[campo] = null;
  }
  return dados;
}

function emLotes(itens, tamanho = LOTE) {
  const lotes = [];
  for (let i = 0; i < itens.length; i += tamanho) lotes.push(itens.slice(i, i + tamanho));
  return lotes;
}

/**
 * Grava uma coleta inteira de uma fonte.
 *
 * Produto que nao veio nesta coleta NAO e apagado nem alterado: na lista do
 * fornecedor quem marca ausente e a conciliacao, antes de chegar aqui; na
 * vitrine, ficar fora de uma amostra de 20 nao prova que o produto saiu do ar.
 *
 * @param {object} entrada
 * @param {{id: string}} entrada.fonte
 * @param {object[]} entrada.produtos   na forma de normalizar.js
 * @param {"site"|"arquivo"} entrada.origem
 * @param {string} [entrada.resumo]
 * @param {number} [entrada.duracaoMs]
 * @param {Date}   [entrada.coletadoEm] quando a coleta aconteceu (a carga dos
 *   JSON antigos passa a data deles, e nao a de hoje)
 * @param {boolean} [entrada.fecharColeta] false grava so os produtos, sem mexer
 *   na "ultima coleta" da fonte — e o lote gravado no meio da varredura
 * @param {Date}   [entrada.inicioDaColeta] data que vale como ultima coleta. A
 *   varredura gravada em lotes passa o INICIO: a lista da tela mostra quem tem
 *   `vistoEm` a partir dela, e com a data do fim os lotes anteriores sumiriam
 * @param {number} [entrada.totalDaColeta] produtos da varredura inteira, somados
 *   os lotes (sem ele, valeria so o ultimo lote)
 */
export async function gravarColeta({
  fonte,
  produtos,
  origem,
  resumo = null,
  duracaoMs = null,
  coletadoEm = new Date(),
  fecharColeta = true,
  inicioDaColeta = null,
  totalDaColeta = null,
  // Manda ao Bling o custo atualizado dos produtos que estavam em dia (23/10/2026); o teste troca por um falso.
  enviarCustos = null,
}) {
  // Quem chega primeiro vence, a mesma regra de juntarListas: a pronta entrega
  // antes da reserva, o site antes da planilha.
  const porChave = new Map();
  let semChave = 0;

  const linhasDoLote = [];
  for (const produto of produtos) {
    const linha = linhaDoProduto(produto, { origem });
    if (!linha.chave) {
      semChave++;
      continue;
    }
    linhasDoLote.push(linha);
  }

  // CODIGO REPETIDO EM PRODUTOS DIFERENTES (Kalatec): quem ja ocupa a chave `codigo:X` e o dono dela; o produto
  // diferente que chega depois ganha `codigo:X#<trecho do endereco>`. O dono vem do lote (quem chegou primeiro) ou do
  // banco. Ver `chaveSemColisao`.
  const chavesDeCodigo = [...new Set(linhasDoLote.map((linha) => linha.chave).filter((chave) => chave.startsWith("codigo:")))];
  const donosDoBanco = chavesDeCodigo.length
    ? new Map(
        (
          await prisma.produtoColetado.findMany({
            where: { fonteId: fonte.id, chave: { in: chavesDeCodigo } },
            select: { chave: true, url: true, nome: true },
          })
        ).map((dono) => [dono.chave, dono]),
      )
    : new Map();
  const donosDoLote = new Map();
  for (const linha of linhasDoLote) {
    const base = linha.chave;
    linha.chave = chaveSemColisao(base, linha, donosDoLote.get(base) ?? donosDoBanco.get(base));
    if (base.startsWith("codigo:") && linha.chave === base && !donosDoLote.has(base)) {
      donosDoLote.set(base, { url: linha.url, nome: linha.nome });
    }
    if (!porChave.has(linha.chave)) porChave.set(linha.chave, linha);
  }

  /*
    SO AS CHAVES DESTE LOTE, e nao a fonte inteira (17/09/2026).

    Lia todos os produtos da fonte a cada gravacao, e a varredura grava de 10 em
    10: na Mamute, 17.153 linhas relidas a cada dez produtos, durante horas. O
    banco ficava ocupado com isso e as telas demoravam a responder enquanto
    qualquer loja era varrida. O resto da funcao so consulta `guardadaPorChave`
    para as chaves que vieram — o que estava fora do lote nunca era usado.
  */
  const guardadas = await prisma.produtoColetado.findMany({
    where: { fonteId: fonte.id, chave: { in: [...porChave.keys()] } },
    select: {
      id: true,
      chave: true,
      hashConteudo: true,
      precoNormal: true,
      precoPromocional: true,
      precoReserva: true,
      precoMontagem: true,
      // A serie de preco compara pelo valor ORIGINAL quando a moeda e estrangeira (`mudouPreco`).
      precoOriginal: true,
      estoqueStatus: true,
      ausenteDesde: true,
      quantidade: true,
      vistoEm: true,
    },
  });
  const guardadaPorChave = new Map(guardadas.map((guardada) => [guardada.chave, guardada]));

  const novas = [];
  const alteradas = [];
  const inalteradas = [];

  for (const linha of porChave.values()) {
    const guardada = guardadaPorChave.get(linha.chave);

    if (!guardada) {
      novas.push(linha);
      continue;
    }

    /*
      AUSENTE DESDE A PRIMEIRA LISTA EM QUE FALTOU, nao desde a ultima.

      A conciliacao carimba a data da lista de agora em todo ausente. Sem guardar
      a primeira, um produto fora da lista ha dois meses apareceria como "ausente
      desde a semana passada" — e a data e o que diz se vale cobrar o fornecedor.
    */
    if (linha.ausenteDesde && guardada.ausenteDesde) {
      linha.ausenteDesde = guardada.ausenteDesde;
      linha.hashConteudo = linhaDoProduto(
        { ...produtoDaLinha(linha), ausente: { desde: guardada.ausenteDesde, motivo: linha.ausenteMotivo } },
        { origem },
      ).hashConteudo;
    }

    if (guardada.hashConteudo === linha.hashConteudo) inalteradas.push(guardada.id);
    else alteradas.push({ guardada, linha });
  }

  let precosMudaram = 0;
  // Vinculos produto-fornecedor que ganharam o custo desta varredura (so ao fechar a coleta).
  let custosAtualizados = 0;
  let produtosComCustoNovo = [];
  // Quem estava EM DIA com o Bling ANTES de o custo mudar: so esses recebem o custo no Bling sozinhos (os outros
  // ficam com o "!" para o dono decidir). Conferido antes da transacao, que e quando o custo muda.
  const emDiaAntes = fecharColeta ? await produtosEmDiaDaFonte(fonte.id) : new Set();

  await prisma.$transaction(
    async (tx) => {
      const serie = [];

      for (const lote of emLotes(novas)) {
        const criadas = await tx.produtoColetado.createManyAndReturn({
          data: lote.map((linha) => ({
            ...paraGravar(linha),
            fonteId: fonte.id,
            vistoEm: coletadoEm,
          })),
          select: { id: true, chave: true },
        });

        // A primeira linha da serie e a base: sem ela, a primeira mudanca de
        // preco nao teria com o que ser comparada.
        for (const criada of criadas) {
          serie.push({
            produtoId: criada.id,
            coletadoEm,
            ...linhaDePreco(porChave.get(criada.chave)),
          });
        }
      }

      for (const { guardada, linha } of alteradas) {
        const dados = { ...paraGravar(linha), vistoEm: coletadoEm };
        // NCM que a loja nao publica nao apaga o guardado (pedido do dono em 22/11/2026): o da Nightech veio da NF,
        // gravado a mao, e o site dela nao traz NCM.
        if (!dados.ncm) delete dados.ncm;

        /*
          O SALDO ANTERIOR, com a data em que ele foi visto.

          E a base do historico de venda: sem a data, "de 20 para 10" nao diz se
          saiu em uma semana ou em seis meses. So se escreve quando o numero
          MUDOU e os dois lados existem — saldo nao informado (o produto que nao
          veio na lista do fornecedor) nao apaga o que ja estava guardado, pela
          mesma razao de sempre: "nao veio" nao e uma quantidade nova.
        */
        if (
          linha.quantidade !== null &&
          guardada.quantidade !== null &&
          linha.quantidade !== guardada.quantidade
        ) {
          dados.quantidadeAnterior = guardada.quantidade;
          dados.quantidadeAnteriorEm = guardada.vistoEm;
        }

        await tx.produtoColetado.update({ where: { id: guardada.id }, data: dados });

        if (mudouPreco(guardada, linha)) {
          precosMudaram++;
          serie.push({ produtoId: guardada.id, coletadoEm, ...linhaDePreco(linha) });
        }
      }

      for (const lote of emLotes(serie)) {
        await tx.precoHistorico.createMany({ data: lote });
      }

      // Sem mudanca, so a data de "visto" avanca — um comando por lote, e nao
      // uma escrita por produto.
      for (const lote of emLotes(inalteradas, 5000)) {
        await tx.produtoColetado.updateMany({
          where: { id: { in: lote } },
          data: { vistoEm: coletadoEm },
        });
      }

      if (fecharColeta) {
        await tx.fonteColeta.update({
          where: { id: fonte.id },
          data: {
            ultimaColetaEm: inicioDaColeta ?? coletadoEm,
            ultimaColetaOrigem: origem,
            ultimaColetaTotal: totalDaColeta ?? porChave.size,
            ultimaColetaDuracaoMs: duracaoMs,
            ultimaColetaResumo: resumo,
          },
        });
        produtosComCustoNovo = await atualizarCustosDosVinculos(tx, fonte.id);
        custosAtualizados = produtosComCustoNovo.length;
      }
    },
    // A lista da Fortek na primeira carga sao 1.911 insercoes com foto em
    // base64; o padrao de 5 s do Prisma derrubaria a transacao no meio.
    { maxWait: 30 * 1000, timeout: 10 * 60 * 1000 },
  );

  // O custo novo destes produtos muda o de quem os usa como adicional (o Arduino que soma o cabo; 24/10/2026). Fora da
  // transacao, e uma falha aqui nunca desfaz a coleta.
  if (produtosComCustoNovo.length > 0) {
    try {
      const { recalcularQuemUsa } = await import("@/lib/custoAdicional");
      produtosComCustoNovo = [...produtosComCustoNovo, ...(await recalcularQuemUsa(produtosComCustoNovo))];
    } catch (erro) {
      console.error(`[custo adicional] nao recalculado: ${erro.message}`);
    }
  }

  // Fora da transacao: o Bling e rede, e uma falha dele nunca desfaz a coleta.
  const paraOBling = [...new Set(produtosComCustoNovo)].filter((produtoId) => emDiaAntes.has(produtoId));
  let custosNoBling = null;
  if (paraOBling.length > 0) {
    try {
      const enviar = enviarCustos ?? (await import("@/lib/blingSync/custosDaVarredura")).enviarCustosAoBling;
      custosNoBling = await enviar(paraOBling);
    } catch (erro) {
      console.error(`[custos ao Bling] envio nao feito: ${erro.message}`);
    }
  }

  return {
    gravados: porChave.size,
    novos: novas.length,
    atualizados: alteradas.length,
    inalterados: inalteradas.length,
    precosMudaram,
    semChave,
    custosAtualizados,
    custosNoBling,
  };
}

/** Os produtos com vinculo a esta fonte (pelo codigo, ou pelo nome na lista sem codigo) que estao em dia com o Bling agora. */
async function produtosEmDiaDaFonte(fonteId) {
  const vinculos = await prisma.produtoFornecedor.findMany({
    where: {
      fornecedor: { fonteId },
      OR: [{ codigo: { not: null } }, { descricao: { not: null } }],
      produto: { blingSincronizadoEm: { not: null } },
    },
    select: { produtoId: true },
  });
  if (vinculos.length === 0) return new Set();
  const { produtosEmDiaComOBling } = await import("@/lib/blingSync/custosDaVarredura");
  // Quem usa estes produtos como adicional tambem pode mudar de custo (24/10/2026): entra na mesma conferencia.
  const { produtosQueDependem } = await import("@/lib/custoAdicional");
  const ids = vinculos.map((vinculo) => vinculo.produtoId);
  return produtosEmDiaComOBling([...ids, ...(await produtosQueDependem(ids))]);
}

/**
 * O custo da varredura em SQL, a mesma ordem de `custoDoFornecedor`: o preco com impostos gravado, o normal (pronta
 * entrega) e, na falta dele, o da Lista de Reserva ou de Montagem COM os impostos por cima (Fortek, 09/11/2026: o item que
 * so esta em montagem ficava sem custo na lupa e na aba), e so entao o promocional. Alias `p` = "ProdutoColetado". A soma das
 * aliquotas ignora o que nao e numero, para uma ficha estranha nunca derrubar o UPDATE inteiro.
 */
const CUSTO_DA_VARREDURA = Prisma.sql`COALESCE(p."precoComImpostos", p."precoNormal",
  ROUND(COALESCE(p."precoReserva", p."precoMontagem") * (1 + COALESCE((
    SELECT SUM(CASE WHEN jsonb_typeof(e->'percentual') = 'number' THEN (e->>'percentual')::numeric ELSE 0 END)
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p."impostos") = 'array' THEN p."impostos" ELSE '[]'::jsonb END) AS e
  ), 0) / 100), 2),
  p."precoPromocional")`;

/**
 * O CUSTO DO FORNECEDOR SEGUE A VARREDURA (pedido do dono em 23/10/2026, Opcao 1; ate ali o custo do vinculo era um
 * numero fixo, gravado quando o fornecedor entrava no produto). Ao fechar a coleta de uma fonte, todo vinculo
 * produto-fornecedor cujo Fornecedor esta ligado a esta fonte e cujo CODIGO existe na lista dela passa a ter o custo da
 * varredura, COM os impostos (o que se paga: com impostos, senao o normal, senao o promocional; a mesma ordem de
 * `custoDoFornecedor`). Vinculo de fornecedor sem fonte ou com codigo fora da lista continua como esta.
 *
 * LISTA SEM CODIGO (NexMind, 06/11/2026, pedido do dono: "Sim, fazer" o custo seguir a lista pelo nome): o vinculo sem
 * codigo (vazio ou "N/A") casa com o item SEM codigo ("N/A") da mesma fonte cujo NOME e igual a descricao do vinculo
 * (a descricao e gravada com o nome da lista; repetido na lista ganha " (2)"). Nunca casar "N/A" com "N/A" pelo codigo:
 * todo vinculo pegaria o preco do ultimo item visto. Item com codigo nao casa pelo nome, e nome que mudou na lista nova
 * deixa o vinculo com o custo que estava.
 * So escreve o que mudou. Roda dentro da transacao da gravacao.
 *
 * @returns {Promise<string[]>} o produto de cada vinculo atualizado
 */
export async function atualizarCustosDosVinculos(tx, fonteId) {
  // Desde 24/10/2026 o custo da varredura e o PRECO DO FORNECEDOR, e o custo do vinculo e ele mais os adicionais (o
  // cabo que a Fortek nao manda junto): `adicionaisValor` guarda a soma de agora, entao o total sai aqui mesmo, em SQL.
  const linhas = await tx.$queryRaw`
    UPDATE "ProdutoFornecedor" v
       SET "precoFornecedor" = alvo.custo, "precoCusto" = ROUND(alvo.custo / v.fator + COALESCE(v."adicionaisValor", 0), 4),
           "atualizadoEm" = (NOW() AT TIME ZONE 'UTC')
      FROM (
        SELECT DISTINCT ON (v2.id) v2.id, v2."precoFornecedor" AS antigo,
               ${CUSTO_DA_VARREDURA} AS custo
          FROM "ProdutoFornecedor" v2
          JOIN "Fornecedor" f ON f.id = v2."fornecedorId"
          JOIN "ProdutoColetado" p ON p."fonteId" = f."fonteId" AND (
                 (upper(COALESCE(v2.codigo, '')) NOT IN ('', 'N/A') AND lower(p.codigo) = lower(v2.codigo))
              OR (upper(COALESCE(v2.codigo, '')) IN ('', 'N/A') AND p.codigo = 'N/A' AND p.nome = v2.descricao))
         WHERE f."fonteId" = ${fonteId}
           AND ${CUSTO_DA_VARREDURA} IS NOT NULL
         ORDER BY v2.id, p."vistoEm" DESC
      ) alvo
     WHERE v.id = alvo.id AND v."precoCusto" IS DISTINCT FROM ROUND(alvo.custo / v.fator + COALESCE(v."adicionaisValor", 0), 4)
    RETURNING v."produtoId", v.id AS "vinculoId", alvo.antigo, alvo.custo`;
  await atualizarRascunhosDeCompra(tx, linhas);
  return linhas.map((linha) => linha.produtoId);
}

/**
 * O FATOR DE IMPORTACAO NOVO SEM RELER A LISTA (pedido do dono em 06/12/2026, Opcao 1: "apenas atualize os custos
 * atuais, mas nao faria a releitura das lista ou site do fornecedor"). O fator so entrava quando a lista era lida
 * (`converterParaReais` em moeda.js), e a NexMind foi de 2,2 para 3,2 com os custos parados no 2,2. Aqui o preco com
 * impostos de cada item ja convertido e refeito no banco pela MESMA conta (`normal x fator`, centavos; fator 1 = sem
 * preco com impostos), com o imposto "Importacao" e o fator guardados, e em seguida o custo dos vinculos e os rascunhos
 * de compra acompanham (`atualizarCustosDosVinculos`), como no fim de uma varredura. A cotacao continua a da ultima
 * leitura. A fonte e a do fornecedor (a ligada, ou a de mesmo nome, a regra de `cambioDoFornecedor`).
 *
 * @returns {Promise<{ itens: number, custosAtualizados: number }>}
 */
export async function aplicarFatorNaLista(fornecedor, { enviarCustos = null } = {}) {
  const fator = Number(fornecedor.fatorImportacao ?? 1) > 0 ? Number(fornecedor.fatorImportacao ?? 1) : 1;
  const fontes = await prisma.fonteColeta.findMany({
    where: fornecedor.fonteId ? { id: fornecedor.fonteId } : { nome: fornecedor.nome },
    select: { id: true },
  });
  let itens = 0;
  let produtosComCustoNovo = [];
  const emDiaAntes = new Set();
  for (const fonte of fontes) {
    for (const id of await produtosEmDiaDaFonte(fonte.id)) emDiaAntes.add(id);
    await prisma.$transaction(
      async (tx) => {
        itens += await tx.$executeRaw`
          UPDATE "ProdutoColetado"
             SET "precoComImpostos" = CASE WHEN ${fator}::numeric = 1 THEN NULL ELSE ROUND("precoNormal" * ${fator}::numeric, 2) END,
                 "impostos" = CASE WHEN ${fator}::numeric = 1 THEN '[]'::jsonb
                   ELSE jsonb_build_array(jsonb_build_object('nome', 'Importação', 'percentual', ROUND((${fator}::numeric - 1) * 100, 2))) END,
                 "precoOriginal" = jsonb_set("precoOriginal", '{fator}', to_jsonb(${fator}::numeric)),
                 "origens" = CASE WHEN jsonb_typeof("origens"->'price') = 'string'
                   THEN jsonb_set("origens", '{price}', to_jsonb(
                     regexp_replace("origens"->>'price', ' × fator [0-9.,]+$', '')
                     || CASE WHEN ${fator}::numeric = 1 THEN '' ELSE ' × fator ' || replace((${fator}::numeric)::text, '.', ',') END))
                   ELSE "origens" END
           WHERE "fonteId" = ${fonte.id}
             AND "precoNormal" IS NOT NULL
             AND jsonb_typeof("precoOriginal") = 'object'
             AND jsonb_typeof("precoOriginal"->'cotacao') = 'number'
             AND ("precoOriginal"->>'fator')::numeric IS DISTINCT FROM ${fator}::numeric`;
        produtosComCustoNovo.push(...(await atualizarCustosDosVinculos(tx, fonte.id)));
      },
      { maxWait: 30 * 1000, timeout: 5 * 60 * 1000 },
    );
  }
  const custosAtualizados = produtosComCustoNovo.length;

  // Os mesmos passos do fim da gravacao: quem usa estes produtos como adicional e o custo ao Bling de quem estava em dia.
  if (produtosComCustoNovo.length > 0) {
    try {
      const { recalcularQuemUsa } = await import("@/lib/custoAdicional");
      produtosComCustoNovo = [...produtosComCustoNovo, ...(await recalcularQuemUsa(produtosComCustoNovo))];
    } catch (erro) {
      console.error(`[custo adicional] nao recalculado: ${erro.message}`);
    }
  }
  const paraOBling = [...new Set(produtosComCustoNovo)].filter((produtoId) => emDiaAntes.has(produtoId));
  if (paraOBling.length > 0) {
    try {
      const enviar = enviarCustos ?? (await import("@/lib/blingSync/custosDaVarredura")).enviarCustosAoBling;
      await enviar(paraOBling);
    } catch (erro) {
      console.error(`[custos ao Bling] envio nao feito: ${erro.message}`);
    }
  }
  return { itens, custosAtualizados };
}

/**
 * O pedido de compra ainda em RASCUNHO segue o preco novo da lista (pedido do dono em 06/12/2026, Opcao 1: o fator de
 * importacao da NexMind foi de 2,2 para 3,2 e o PC-0027 ficou com os precos do fator antigo). So muda o item cujo preco
 * AINDA E o da lista de antes (o `precoFornecedor` do vinculo antes desta gravacao, em 4 casas) e sem IPI: preco
 * digitado a mao fica, e o item com IPI guarda o preco sem imposto, que o fator nao mexe. Enviado em diante nao muda:
 * o fornecedor ja recebeu aquele preco. Roda dentro da transacao da gravacao.
 */
export async function atualizarRascunhosDeCompra(tx, linhas) {
  const trocas = linhas.filter((linha) => linha.antigo !== null && linha.antigo !== undefined && linha.custo !== null);
  for (const { vinculoId, antigo, custo } of trocas) {
    await tx.$executeRaw`
      UPDATE "ItemDoPedidoDeCompra" i
         SET "precoUnitario" = ROUND(${custo}::numeric, 4)
        FROM "PedidoDeCompra" pc
       WHERE pc.id = i."pedidoId" AND pc.status = 'RASCUNHO'
         AND i."vinculoId" = ${vinculoId} AND i."quantidadeLancada" = 0 AND i."ipiPercentual" = 0
         AND i."precoUnitario" = ROUND(${antigo}::numeric, 4)
         AND i."precoUnitario" IS DISTINCT FROM ROUND(${custo}::numeric, 4)`;
  }
}

/**
 * O MESMO acerto de custo, para UM produto, chamado em todo Salvar do cadastro (23/10/2026). O dono salvou o 100103 com a
 * pagina aberta desde antes da correcao, e o formulario regravou os custos SEM imposto (18,90 no lugar de 19,28). Agora,
 * depois de gravar os fornecedores, o custo de cada vinculo cujo codigo esta na lista do fornecedor volta a ser o da
 * ultima varredura, com impostos. Vinculo de fornecedor sem fonte, ou sem codigo e sem item de mesmo nome na lista sem codigo
 * (a regra de `atualizarCustosDosVinculos`), fica com o que foi digitado.
 *
 * @returns {Promise<number>} vinculos acertados
 */
export async function atualizarCustosDoProduto(produtoId, cliente = prisma) {
  // O preco do fornecedor vem da varredura; o total soma os adicionais (24/10/2026, ver `atualizarCustosDosVinculos`).
  return cliente.$executeRaw`
    UPDATE "ProdutoFornecedor" v
       SET "precoFornecedor" = alvo.custo, "precoCusto" = ROUND(alvo.custo / v.fator + COALESCE(v."adicionaisValor", 0), 4),
           "atualizadoEm" = (NOW() AT TIME ZONE 'UTC')
      FROM (
        SELECT DISTINCT ON (v2.id) v2.id,
               ${CUSTO_DA_VARREDURA} AS custo
          FROM "ProdutoFornecedor" v2
          JOIN "Fornecedor" f ON f.id = v2."fornecedorId"
          JOIN "ProdutoColetado" p ON p."fonteId" = f."fonteId" AND (
                 (upper(COALESCE(v2.codigo, '')) NOT IN ('', 'N/A') AND lower(p.codigo) = lower(v2.codigo))
              OR (upper(COALESCE(v2.codigo, '')) IN ('', 'N/A') AND p.codigo = 'N/A' AND p.nome = v2.descricao))
         WHERE v2."produtoId" = ${produtoId}
           AND ${CUSTO_DA_VARREDURA} IS NOT NULL
         ORDER BY v2.id, p."vistoEm" DESC
      ) alvo
     WHERE v.id = alvo.id AND (v."precoFornecedor" IS DISTINCT FROM alvo.custo OR v."precoCusto" IS DISTINCT FROM ROUND(alvo.custo / v.fator + COALESCE(v."adicionaisValor", 0), 4))`;
}

/**
 * Enderecos dos produtos desta fonte gravados a partir de uma data: o que uma
 * varredura interrompida ja tinha salvo nos lotes. E a base da retomada.
 */
export async function enderecosGravadosDesde(fonteId, desde) {
  const linhas = await prisma.produtoColetado.findMany({
    where: { fonteId, vistoEm: { gte: desde }, url: { not: null } },
    select: { url: true },
  });
  return linhas.map((linha) => linha.url);
}

/** Todos os produtos guardados de uma fonte, na forma de normalizar.js. */
export async function lerProdutosDaFonte(fonteId) {
  const linhas = await prisma.produtoColetado.findMany({
    where: { fonteId },
    orderBy: { criadoEm: "asc" },
  });
  return linhas.map(produtoDaLinha);
}

/**
 * A lista para a tela, SEM os campos pesados.
 *
 * Fica fora: galeria, descricao, ficha, documentos, SEO — e ate a miniatura,
 * que vem so para as cem linhas da pagina (`miniaturas`). Filtrar e ordenar
 * alguns milhares de linhas leves em memoria responde em milissegundos, e
 * mantem a busca por todas as palavras que a tela ja fazia.
 *
 * MOSTRA TODOS OS PRODUTOS DO BANCO (pedido do dono em 07/10/2026). De 15/09 a 07/10/2026 a lista mostrava so
 * a ultima coleta de cada fonte, para nao misturar preco de hoje com preco antigo. O efeito colateral foi
 * esconder sem aviso tudo o que uma varredura deixava de ver: o ESP32-S3-WROOM-1 da Usinainfo estava no banco e
 * sumiu da lista, junto de outros 106 produtos dela. Agora todos aparecem, e o que a ultima varredura da loja
 * nao viu vem com `naoVistoDesde` (quando foi visto pela ultima vez), para a tela marcar.
 *
 * Quem passava `{ incluirIds }` (os concorrentes ligados, que podiam estar fora da ultima coleta) continua
 * funcionando: agora todos ja vem, e o parametro e ignorado.
 */
/**
 * `onde` (opcional, 16/11/2026): um filtro do Prisma para ler so parte do acervo (a busca dos vinculos le so os produtos
 * ligados). Sem ele, o acervo inteiro, como sempre.
 */
export async function produtosParaLista(onde = undefined) {
  const fontes = await prisma.fonteColeta.findMany({
    select: { id: true, ultimaColetaEm: true },
  });

  if (fontes.length === 0) return [];
  const ultimaColeta = new Map(fontes.map((fonte) => [fonte.id, fonte.ultimaColetaEm]));

  const linhas = await prisma.produtoColetado.findMany({
    ...(onde ? { where: onde } : {}),
    select: {
      fonteId: true,
      id: true,
      origem: true,
      codigo: true,
      nome: true,
      marca: true,
      modelo: true,
      mpn: true,
      ean: true,
      url: true,
      precoNormal: true,
      precoPromocional: true,
      precoComImpostos: true,
      impostos: true,
      estoqueStatus: true,
      quantidade: true,
      aChegar: true,
      buscaTexto: true,
      vistoEm: true,
      fonte: { select: { nome: true, tipo: true, dominio: true } },
    },
  });

  return linhas.map((linha) => ({
    id: linha.id,
    origem: linha.origem,
    name: linha.nome,
    code: linha.codigo,
    brand: linha.marca,
    model: linha.modelo,
    mpn: linha.mpn,
    ean: linha.ean,
    url: linha.url,
    prices: {
      normal: linha.precoNormal === null ? null : Number(linha.precoNormal),
      promotional: linha.precoPromocional === null ? null : Number(linha.precoPromocional),
      comImpostos: linha.precoComImpostos === null ? null : Number(linha.precoComImpostos),
    },
    taxes: linha.impostos ?? [],
    stock: { status: linha.estoqueStatus, quantity: linha.quantidade, aChegar: linha.aChegar },
    buscaTexto: linha.buscaTexto ?? "",
    coletadoEm: linha.vistoEm.toISOString(),
    naoVistoDesde: naoVistoDesde(linha.vistoEm, ultimaColeta.get(linha.fonteId)),
    fonte: linha.fonte,
  }));
}

/**
 * Quando o produto foi visto pela ultima vez, SE a ultima varredura da loja nao o viu; senao `null`. A varredura
 * fecha com a data do INICIO (`ultimaColetaEm`), entao "visto antes dela" e "fora da ultima varredura". Loja que
 * nunca fechou varredura nao tem com que comparar: nada e marcado.
 */
function naoVistoDesde(vistoEm, ultimaColetaEm) {
  if (!vistoEm || !ultimaColetaEm) return null;
  const visto = new Date(vistoEm);
  return visto < new Date(ultimaColetaEm) ? visto.toISOString() : null;
}

/** A primeira foto de cada produto pedido, para as linhas da pagina atual. */
export async function miniaturas(ids) {
  if (ids.length === 0) return new Map();

  const linhas = await prisma.produtoColetado.findMany({
    where: { id: { in: ids } },
    select: { id: true, miniatura: true },
  });
  return new Map(linhas.map((linha) => [linha.id, linha.miniatura]));
}

/**
 * A plataforma de cada fonte (Loja Integrada, Tray, Shopify...), pela leitura
 * do produto coletado MAIS RECENTE dela que reconheceu uma.
 *
 * Nao ha campo de plataforma na FonteColeta: quem identifica e a coleta de
 * CADA produto (`identificarPlataforma`, no teste de fonte e na varredura), e
 * o resultado fica em `ProdutoColetado.plataforma`. Como todo produto de uma
 * mesma fonte vem do mesmo site, o mais recente que reconheceu algo vale para
 * a fonte inteira — sem duplicar a deteccao nem mexer no schema.
 *
 * `DISTINCT ON` escolhe uma linha por fonte; sem produto reconhecido (fonte
 * nova, ou plataforma nao catalogada), a fonte simplesmente nao entra no mapa.
 */
export async function plataformasPorFonte() {
  const linhas = await prisma.$queryRaw`
    SELECT DISTINCT ON ("fonteId") "fonteId", plataforma
    FROM "ProdutoColetado"
    WHERE plataforma IS NOT NULL
    ORDER BY "fonteId", "vistoEm" DESC`;

  return new Map(linhas.map((linha) => [linha.fonteId, linha.plataforma]));
}

/**
 * Um produto completo, com a fonte e o preco anterior.
 *
 * O PRECO ANTERIOR e o ultimo DIFERENTE do atual, e nao a penultima linha da
 * serie: a serie tambem ganha linha quando so o estoque muda, e a penultima
 * pode ter o mesmo preco — a seta diria "sem variacao" com o preco tendo caido
 * na semana anterior.
 */
export async function detalheDoProduto(id) {
  const linha = await prisma.produtoColetado.findUnique({
    where: { id },
    include: {
      fonte: { select: { nome: true, tipo: true, dominio: true } },
      precos: { orderBy: { coletadoEm: "desc" }, take: 50 },
    },
  });
  if (!linha) return null;

  const atual = linha.precoNormal === null ? null : Number(linha.precoNormal);
  const indice = linha.precos.findIndex(
    (preco) => (preco.precoNormal === null ? null : Number(preco.precoNormal)) !== atual,
  );

  return {
    id: linha.id,
    origem: linha.origem,
    fonte: linha.fonte,
    vistoEm: linha.vistoEm,
    produto: produtoDaLinha(linha),
    precoAnterior:
      indice > 0 && linha.precos[indice].precoNormal !== null
        ? Number(linha.precos[indice].precoNormal)
        : null,
    // A mudanca aconteceu na linha MAIS NOVA que ainda tinha o preco atual.
    mudouEm: indice > 0 ? linha.precos[indice - 1].coletadoEm : null,
  };
}

/**
 * Guarda quantos produtos cada categoria do portal declarou na ultima varredura.
 * A tela de Categorias mostra o numero ao lado do link. So escreve quando o
 * portal respondeu o total: `null` apagaria o numero bom da vez anterior.
 */
export async function atualizarTotaisDasCategorias(fonteId, porCategoria) {
  const fonte = await prisma.fonteColeta.findUnique({ where: { id: fonteId }, select: { categorias: true } });
  const atuais = Array.isArray(fonte?.categorias) ? fonte.categorias : [];
  const medidos = new Map((porCategoria ?? []).map((item) => [item.url, item]));

  const categorias = atuais.map((categoria) => {
    const medido = medidos.get(categoria.url);
    if (typeof medido?.total !== "number") return categoria;
    return { ...categoria, total: medido.total, lidos: medido.lidos, varridaEm: new Date().toISOString() };
  });

  await prisma.fonteColeta.update({ where: { id: fonteId }, data: { categorias } });
}

/**
 * A LISTA DA TELA, filtrada, ordenada, contada e paginada NO BANCO.
 *
 * Antes a tela lia a lista inteira e fazia tudo em memoria. Funcionava com dois
 * mil produtos; com 35.226 (a Mamute sozinha tem 17.153) eram 20 MB montados em
 * ~2,3 s A CADA clique — marcar uma fonte, trocar de aba, limpar filtro. Agora
 * o Postgres devolve as 100 linhas da pagina e as contagens.
 *
 * SQL cru porque a ordenacao nao cabe no Prisma: o preco que ordena e o
 * promocional OU o normal (COALESCE), com os sem preco sempre no fim, e a ordem
 * padrao poe o disponivel na frente.
 *
 * @param {object} opcoes
 * @param {""|"CONCORRENTE"|"FORNECEDOR"} [opcoes.tipo]
 * @param {string[]} [opcoes.fontes]   nomes marcados no filtro; vazio = todas
 * @param {string} [opcoes.busca]      todas as palavras sao exigidas
 * @param {""|"menor"|"maior"} [opcoes.ordem]  forma antiga da ordem pelo valor (o MCP e os testes usam)
 * @param {""|"nome"|"codigo"|"estoque"|"valor"|"atualizado"} [opcoes.ordenar]  coluna clicada na tela
 * @param {"asc"|"desc"} [opcoes.direcao]
 * @param {number} [opcoes.pagina]
 * @param {number} [opcoes.porPagina]
 */
export async function listarProdutos({
  tipo = "",
  fontes = [],
  busca = "",
  ordem = "",
  ordenar = "",
  direcao = "asc",
  pagina = 1,
  porPagina = 100,
  // BUSCA AMPLA (09/10/2026): procura tambem na descricao, ficha, categoria e SEO, e diz onde achou.
  ampla = false,
} = {}) {
  const todasAsFontes = await prisma.fonteColeta.findMany({
    select: { id: true, nome: true, tipo: true, ultimaColetaEm: true, dominio: true },
  });

  // A aba manda no conjunto: "OUTRO" fica com os concorrentes, como na tabela.
  const doTipo = todasAsFontes.filter((fonte) =>
    !tipo ? true : tipo === "FORNECEDOR" ? fonte.tipo === "FORNECEDOR" : fonte.tipo !== "FORNECEDOR",
  );

  if (doTipo.length === 0) {
    return { linhas: [], total: 0, contagemPorFonte: [], fontesValidas: [] };
  }

  /*
    MOSTRA TODOS OS PRODUTOS DAS FONTES (pedido do dono em 07/10/2026; de 15/09 a 07/10 era so a ultima coleta de
    cada fonte, e o que a varredura deixava de ver sumia sem aviso) — ver `produtosParaLista`. O que a ultima
    varredura da loja nao viu vai por ULTIMO em qualquer ordem, e a linha leva `naoVistoDesde` para a tela marcar.
  */
  const daColeta = Prisma.sql`"fonteId" IN (${Prisma.join(doTipo.map((fonte) => fonte.id))})`;
  const comColeta = doTipo.filter((fonte) => fonte.ultimaColetaEm);
  const foraDaUltima =
    comColeta.length === 0
      ? Prisma.sql`0`
      : Prisma.sql`CASE WHEN ${Prisma.join(
          comColeta.map((fonte) => Prisma.sql`("fonteId" = ${fonte.id} AND "vistoEm" < ${fonte.ultimaColetaEm})`),
          " OR ",
        )} THEN 1 ELSE 0 END`;

  // Todas as palavras sao exigidas, a mesma regra de `combina` — aqui contra o
  // `buscaTexto`, que ja foi normalizado na gravacao. Com a BUSCA AMPLA ligada (09/10/2026), contra a expressao
  // que junta tambem descricao, ficha, categoria e SEO, que tem indice proprio (ver lib/buscaAmpla.js).
  const palavras = palavrasDaBusca(busca);
  // A BUSCA AMPLA tambem acha pelo NOME DA FONTE (pedido do dono em 11/10/2026): digitar "4hobby" traz todos os
  // produtos da 4hobby. Cada palavra vale se esta no texto OU no nome de uma fonte da aba; o OR e sobre `fonteId`
  // (poucos ids, ja resolvidos aqui), entao o indice de trigramas continua atendendo o resto. A busca normal
  // continua so no texto.
  const ouNaFonte = (palavra) => {
    if (!ampla) return Prisma.empty;
    const ids = doTipo.filter((fonte) => normalizar(fonte.nome).includes(palavra)).map((fonte) => fonte.id);
    return ids.length === 0 ? Prisma.empty : Prisma.sql` OR "fonteId" IN (${Prisma.join(ids)})`;
  };
  // `Prisma.join` de lista vazia da erro: sem palavras nao ha condicao.
  const peloNome =
    palavras.length === 0
      ? null
      : Prisma.join(
          palavras.map((palavra) => Prisma.sql`("buscaTexto" LIKE ${padraoLike(palavra)}${ouNaFonte(palavra)})`),
          " AND ",
        );
  const filtroDaBusca =
    palavras.length === 0
      ? Prisma.empty
      : ampla
        ? Prisma.sql` AND ${todasAsPalavrasOuTambem(EXPRESSAO_AMPLA_COLETADO, palavras, ouNaFonte)}`
        : Prisma.sql` AND ${peloNome}`;
  // Na busca ampla, o achado pelo NOME vem antes do achado so no texto da loja, em qualquer ordem pedida.
  const primeiroPeloNome =
    ampla && palavras.length > 0 ? Prisma.sql`CASE WHEN ${peloNome} THEN 0 ELSE 1 END ASC, ` : Prisma.empty;

  // O filtro de fontes NAO entra na contagem: o seletor precisa mostrar quantos
  // cada fonte tem mesmo com outra marcada.
  const semFonte = Prisma.sql`(${daColeta})${filtroDaBusca}`;

  const escolhidas = doTipo.filter((fonte) => fontes.includes(fonte.nome));
  const filtroDeFonte =
    escolhidas.length === 0
      ? Prisma.empty
      : Prisma.sql` AND "fonteId" IN (${Prisma.join(escolhidas.map((fonte) => fonte.id))})`;
  const onde = Prisma.sql`${semFonte}${filtroDeFonte}`;

  // Ordena pelo preco NORMAL, e o promocional so na falta dele (regra do dono
  // em 19/09/2026): o desconto a vista e temporario, e a ordem por ele mudaria
  // a cada campanha da loja.
  /*
    ORDEM PELO CABECALHO DA COLUNA (pedido do dono em 23/10/2026, "como em Produtos"): Nome, Codigo, Estoque, Valor e
    Atualizado. Vazio, sem codigo ("N/A") e sem quantidade vao sempre para o fim, nos dois sentidos, para a primeira
    pagina mostrar o que tem o dado. O valor segue a regra do preco NORMAL, como o "menor/maior" de antes.
  */
  const sentido = direcao === "desc" ? Prisma.sql`DESC` : Prisma.sql`ASC`;
  const porColuna = {
    nome: Prisma.sql`lower(nome) ${sentido} NULLS LAST`,
    codigo: Prisma.sql`NULLIF(NULLIF(codigo, 'N/A'), '') ${sentido} NULLS LAST`,
    estoque: Prisma.sql`quantidade ${sentido} NULLS LAST, ("estoqueStatus" IN ('AVAILABLE', 'IN_STOCK')) DESC`,
    valor: Prisma.sql`COALESCE("precoNormal", "precoPromocional") ${sentido} NULLS LAST`,
    // A coluna "Atualizado" da tela mostra o coletadoEm (a ultima vez que o conteudo foi lido), entao ordena por ele.
    atualizado: Prisma.sql`"coletadoEm" ${sentido} NULLS LAST`,
  }[ordenar];
  const ordenacao = porColuna
    ? Prisma.sql`${primeiroPeloNome}${foraDaUltima} ASC, ${porColuna}, id ASC`
    : ordem === "menor"
      ? Prisma.sql`${primeiroPeloNome}${foraDaUltima} ASC, COALESCE("precoNormal", "precoPromocional") ASC NULLS LAST`
      : ordem === "maior"
        ? Prisma.sql`${primeiroPeloNome}${foraDaUltima} ASC, COALESCE("precoNormal", "precoPromocional") DESC NULLS LAST`
        : Prisma.sql`${primeiroPeloNome}${foraDaUltima} ASC, ("estoqueStatus" = 'AVAILABLE') DESC, "coletadoEm" DESC NULLS LAST`;

  // O acervo inteiro, sem filtro nenhum: e o segundo numero do "20 de 100" da
  // tela, que diz se o filtro escondeu muita coisa.
  const todosOsIds = Prisma.sql`"fonteId" IN (${Prisma.join(todasAsFontes.map((fonte) => fonte.id))})`;

  /*
    CADA CONTAGEM E UMA VARREDURA DA TABELA, entao so se conta o que nao da para
    somar. O total filtrado sai da contagem por fonte (que ja respeita aba e
    busca), e o acervo inteiro so precisa de consulta quando ha aba ou busca —
    sem elas, ele E o total.
  */
  const [contagens, geral, linhas] = await Promise.all([
    prisma.$queryRaw`
      SELECT "fonteId", COUNT(*)::int AS quantos
        FROM "ProdutoColetado" WHERE ${semFonte} GROUP BY "fonteId"`,
    tipo || palavras.length > 0
      ? prisma.$queryRaw`SELECT COUNT(*)::int AS total FROM "ProdutoColetado" WHERE (${todosOsIds})`
      : Promise.resolve(null),
    prisma.$queryRaw`
      SELECT id, origem, codigo, nome, marca, mpn, url, "precoNormal", "precoPromocional",
             "precoReserva", "precoMontagem", "precoComImpostos", impostos, "precoOriginal", "precosPorQuantidade", "estoqueStatus",
             quantidade, "aChegar", "aChegarPrevisao", "emMontagem", "coletadoEm", "vistoEm", "fonteId", "buscaTexto"
        FROM "ProdutoColetado"
       WHERE ${onde}
       ORDER BY ${ordenacao}
       LIMIT ${porPagina} OFFSET ${Math.max(0, (pagina - 1) * porPagina)}`,
  ]);

  // ONDE a busca ampla achou cada linha DA PAGINA (o selo "achado na descrição"). Le o texto da loja so das
  // cem linhas mostradas, e nao do acervo: e o que pesa.
  const achadoEm = new Map();
  if (ampla && palavras.length > 0 && linhas.length > 0) {
    const textos = await prisma.produtoColetado.findMany({
      where: { id: { in: linhas.map((linha) => linha.id) } },
      select: { id: true, fonteId: true, buscaTexto: true, descricao: true, especificacoes: true, seo: true, categoria: true },
    });
    const nomeDaFonte = new Map(doTipo.map((fonte) => [fonte.id, fonte.nome]));
    for (const texto of textos) {
      achadoEm.set(
        texto.id,
        ondeAchou(
          // O nome da fonte conta como "o nome": palavra achada so por ele nao ganha selo (a loja ja esta na linha).
          `${texto.buscaTexto ?? ""} ${nomeDaFonte.get(texto.fonteId) ?? ""}`,
          [
            ["descrição", texto.descricao],
            ["ficha técnica", textoDaFicha(texto.especificacoes)],
            ["SEO", [texto.seo?.title, texto.seo?.description, texto.seo?.keywords].filter(Boolean).join(" ")],
            ["categoria", texto.categoria],
          ],
          palavras,
        ),
      );
    }
  }

  const porId = new Map(doTipo.map((fonte) => [fonte.id, fonte]));
  const quantosPorFonte = new Map(contagens.map((linha) => [linha.fonteId, linha.quantos]));

  const somar = (ids) =>
    [...quantosPorFonte].reduce(
      (soma, [id, quantos]) => soma + (ids === null || ids.has(id) ? quantos : 0),
      0,
    );
  const total = somar(escolhidas.length === 0 ? null : new Set(escolhidas.map((f) => f.id)));

  return {
    total,
    totalGeral: geral ? (geral[0]?.total ?? 0) : somar(null),
    // TODA fonte cadastrada da aba aparece no filtro, com 0 quando ainda nao tem
    // produto (pedido do dono em 09/10/2026: a Oceantech, recem-cadastrada, sumia
    // da lista e parecia nao existir). Ate ali so entrava fonte com produto.
    contagemPorFonte: doTipo
      .map((fonte) => ({ nome: fonte.nome, quantidade: quantosPorFonte.get(fonte.id) ?? 0 }))
      .sort((a, b) => a.nome.localeCompare(b.nome)),
    linhas: linhas.map((linha) => ({
      id: linha.id,
      origem: linha.origem,
      name: linha.nome,
      code: linha.codigo,
      brand: linha.marca,
      mpn: linha.mpn,
      url: linha.url,
      prices: {
        normal: numeroDoBanco(linha.precoNormal),
        promotional: numeroDoBanco(linha.precoPromocional),
        reserva: numeroDoBanco(linha.precoReserva),
        montagem: numeroDoBanco(linha.precoMontagem),
        comImpostos: numeroDoBanco(linha.precoComImpostos),
        original: linha.precoOriginal ?? null,
      },
      taxes: linha.impostos ?? [],
      precosPorQuantidade: linha.precosPorQuantidade ?? [],
      stock: {
        status: linha.estoqueStatus,
        quantity: linha.quantidade,
        aChegar: linha.aChegar,
        aChegarPrevisao: linha.aChegarPrevisao,
        emMontagem: linha.emMontagem,
      },
      coletadoEm: linha.coletadoEm,
      naoVistoDesde: naoVistoDesde(linha.vistoEm, porId.get(linha.fonteId)?.ultimaColetaEm),
      // Busca ampla: onde a palavra estava, quando nao estava no nome ([] = achado pelo nome, ou busca normal).
      achadoEm: achadoEm.get(linha.id) ?? [],
      fonte: {
        nome: porId.get(linha.fonteId)?.nome ?? "?",
        tipo: porId.get(linha.fonteId)?.tipo ?? "OUTRO",
        // So para o link de fallback, quando o produto nao tem URL propria
        // (a Fortek/Benser e portal fechado: nenhum produto tem pagina publica).
        dominio: porId.get(linha.fonteId)?.dominio ?? null,
      },
    })),
  };
}
