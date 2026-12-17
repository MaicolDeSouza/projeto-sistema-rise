import "dotenv/config";

/**
 * Testes da sincronizacao Rise <-> Bling (plano de 04/10/2026): o estado de
 * sincronizacao no banco e, nas tarefas seguintes, as regras puras e as acoes, sempre
 * contra um Bling FALSO em memoria. Usa o Postgres, SEM rede: nenhum teste fala com o
 * Bling real.
 *
 *   npm run teste:bling-sync
 *
 * Os produtos de teste levam SKU "ZZ-BS-..." e os fornecedores "ZZ Teste BS...";
 * tudo e apagado no comeco de cada bloco e no fim (os movimentos e as copias de
 * seguranca saem junto com o produto, por Cascade).
 *
 * Como ampliar: cada tarefa acrescenta UM bloco `{ ... }` dentro do try, antes do
 * comentario "Blocos das tarefas seguintes". O bloco abre com um console.log do titulo
 * e, se mexe no banco, com `await limpar()`.
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const { prisma } = await import("../src/lib/db.js");
const {
  CAMPOS_DE_ENVIO,
  assinaturaDoRise,
  contarDivergencias,
  diferencas,
  fornecedoresSemCnpj,
  normalizarDoBling,
  normalizarDoRise,
  normalizarFornecedoresDoRise,
} = await import("../src/lib/blingSync/campos.js");
const { montarCorpoDeCadastro, montarCorpoParcial, textoParaHtml } = await import("../src/lib/blingSync/corpo.js");
const { estoqueDoRise } = await import("../src/lib/blingSync/estoque.js");
const { INCLUDE_DO_ICONE_BLING, depositoIdValido, estadoDoIconeBling, iconeBlingDoProduto, produtoIdValido } = await import("../src/lib/blingSync/estado.js");
const { gravarAjusteDeEstoque } = await import("../src/lib/ajusteRapido.js");
const { config, separarLista } = await import("../src/lib/integracoes/config.js");
const { blingDelete, blingGet, blingPatch, blingPost, blingPut, urlDoBling } = await import("../src/lib/integracoes/bling.js");
const { clienteBling, exigirCodigoLiberado } = await import("../src/lib/blingSync/cliente.js");
const { lerProgresso } = await import("../src/lib/blingSync/progresso.js");
const { buscarNoBling, lerParaPopup, lerProdutoDoRise } = await import("../src/lib/blingSync/leitura.js");
const { cadastrarNoBling, enviarAjustesDeEstoque, enviarCustoDoFornecedor, sincronizarProduto } = await import("../src/lib/blingSync/envio.js");
const { produtosEmDiaComOBling, enviarCustosAoBling } = await import("../src/lib/blingSync/custosDaVarredura.js");
const { sincronizarEstoqueDoBling } = await import("../src/lib/blingSync/saldos.js");
const { ajustarESincronizar, lerSaldoParaAjuste } = await import("../src/lib/blingSync/ajusteComBling.js");
const { LIMITE_DE_FALHAS_VISIVEIS, fraseDasDivergencias, mudouNoBling, resumirEnvio, resumirEstoqueDaLista, valorParaTela } = await import("../src/lib/blingSync/apresentacao.js");
const { consultaDaChamada, criarBlingFalso } = await import("./lib/blingFalso.js");

let falhas = 0;
function conferir(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(
    `${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`,
  );
}

async function limpar() {
  // Produto primeiro: leva junto os vinculos, os movimentos de estoque e as copias
  // de seguranca (Cascade). O fornecedor so pode sair depois dos vinculos (Restrict).
  // Os kits saem antes das pecas: a peca usada em kit e Restrict.
  await prisma.produto.deleteMany({ where: { sku: { startsWith: "ZZ-BS-" }, tipo: "COMPOSICAO" } });
  await prisma.produto.deleteMany({ where: { sku: { startsWith: "ZZ-BS-" } } });
  await prisma.fornecedor.deleteMany({ where: { nome: { startsWith: "ZZ Teste BS" } } });
}
await limpar();

try {
  // -------------------------------------------------------------------------
  // A diferenca de texto das divergencias (22/11/2026, Opcao 2 do dono: uma coluna, "-" vermelho sai, "+" verde entra,
  // como o GitHub; vale na janela do Bling e na aba Divergencias da LI). Puro.
  // -------------------------------------------------------------------------
  {
    console.log("\nDiferenca de texto (estilo GitHub)");
    const { diferencaDeTexto } = await import("../src/lib/diferencaDeTexto.js");
    // Cada linha em texto: " " igual, "-" sai, "+" entra; as palavras trocadas entre [colchetes].
    const emTexto = (linhas) => linhas.map((l) => (l.tipo === "igual" ? " " : l.tipo === "sai" ? "-" : "+") + l.partes.map((p) => (p.mudou ? `[${p.texto}]` : p.texto)).join(""));
    const marcadas = (linhas, tipo) => linhas.filter((l) => l.tipo === tipo).flatMap((l) => l.partes.filter((p) => p.mudou).map((p) => p.texto.trim())).filter(Boolean);
    const nome = diferencaDeTexto("CONECTOR DB25 FÊMEA PAINEL PARA CABO FLAT CABLE", "CONECTOR DB25 FÊMEA PAINEL PARA FLAT CABLE");
    conferir("nome: uma linha sai e uma entra, e so a palavra que saiu e marcada", [nome.map((l) => l.tipo), marcadas(nome, "sai"), marcadas(nome, "entra")], [["sai", "entra"], ["CABO"], []]);
    const descricao = diferencaDeTexto("TITULO\n\nLinha um.\nLinha dois antiga.\nLinha tres.", "TITULO\n\nLinha um.\nLinha dois nova.\nLinha tres.");
    conferir("descricao: as iguais ficam, so a linha trocada vira - e +", emTexto(descricao), [" TITULO", " ", " Linha um.", "-Linha dois [antiga.]", "+Linha dois [nova.]", " Linha tres."]);
    const varias = diferencaDeTexto("a\nb\nc", "a\nx\ny\nc");
    conferir("bloco trocado: primeiro todas as que saem, depois todas as que entram", varias.map((l) => l.tipo), ["igual", "sai", "entra", "entra", "igual"]);
    conferir("igual (com \\r\\n de um lado): nada muda", diferencaDeTexto("a\r\nb", "a\nb").map((l) => l.tipo), ["igual", "igual"]);
    conferir("um lado vazio: tudo sai ou tudo entra", [diferencaDeTexto(null, "a\nb").map((l) => l.tipo), diferencaDeTexto("a", "").map((l) => l.tipo)], [["entra", "entra"], ["sai"]]);
    conferir("numero vira texto e compara inteiro", emTexto(diferencaDeTexto("R$ 14,90", "R$ 16,90")), ["-R$ [14,90]", "+R$ [16,90]"]);
  }

  // -------------------------------------------------------------------------
  // Banco: estado do Bling
  // -------------------------------------------------------------------------
  {
    console.log("\nBanco: estado do Bling");
    await limpar();

    const produto = await prisma.produto.create({
      data: { sku: "ZZ-BS-1", tituloBase: "Produto de teste da sincronizacao com o Bling", estoque: 5 },
    });
    const id = produto.id;
    const ler = () => prisma.produto.findUnique({ where: { id } });

    const novo = await ler();
    conferir("produto novo nasce nunca sincronizado", novo.blingSincronizadoEm, null);
    conferir("produto novo nasce sem assinatura", novo.blingAssinatura, null);
    conferir("produto novo nasce sem saldo do Bling", novo.blingSaldo, null);

    // O ajuste de estoque nasce pendente: so a sincronizacao o marca como enviado.
    const movimento = await prisma.movimentoEstoque.create({
      data: { produtoId: id, tipo: "ENTRADA", quantidade: 3, saldoAnterior: 5, saldoNovo: 8 },
    });
    conferir("movimento novo nasce pendente (enviadoAoBlingEm nulo)", movimento.enviadoAoBlingEm, null);
    const lido = await prisma.movimentoEstoque.findUnique({ where: { id: movimento.id } });
    conferir("e continua pendente ao ler do banco", lido.enviadoAoBlingEm, null);

    // O saldo do Bling e virtual (com reservas) e pode ser negativo.
    await prisma.produto.update({ where: { id }, data: { blingSaldo: -2 } });
    conferir("blingSaldo aceita negativo", (await ler()).blingSaldo, -2);

    // Copias de seguranca: uma por envio, ligadas ao produto.
    for (let i = 1; i <= 4; i++) {
      await prisma.blingCopiaProduto.create({
        data: {
          produtoId: id,
          conteudo: { nome: `Copia ${i}`, preco: i },
          // So as copias pares trazem o resumo "campo: de -> para"; as outras ficam sem.
          ...(i % 2 === 0 ? { alteracoes: [{ campo: "preco", de: i - 1, para: i }] } : {}),
        },
      });
    }
    const copias = await prisma.blingCopiaProduto.findMany({ where: { produtoId: id } });
    conferir("4 copias de seguranca gravadas", copias.length, 4);
    conferir("a copia guarda o conteudo em JSON", copias.map((c) => c.conteudo.nome).sort(), ["Copia 1", "Copia 2", "Copia 3", "Copia 4"]);
    // O JSONB do Postgres reordena as chaves do objeto, entao se compara campo a campo.
    const semResumo = copias.find((c) => c.conteudo.nome === "Copia 1");
    const comResumo = copias.find((c) => c.conteudo.nome === "Copia 2");
    conferir("alteracoes e opcional: nula na copia sem resumo", semResumo.alteracoes, null);
    conferir(
      "alteracoes guarda o resumo campo: de -> para",
      comResumo.alteracoes.map((a) => [a.campo, a.de, a.para]),
      [["preco", 1, 2]],
    );
    conferir("a copia tem data de criacao", copias.every((c) => c.criadoEm instanceof Date), true);

    // Apagar o produto leva as copias e os movimentos (Cascade).
    await prisma.produto.delete({ where: { id } });
    conferir("apagar o produto apaga as copias de seguranca", await prisma.blingCopiaProduto.count({ where: { produtoId: id } }), 0);
    conferir("e apaga os movimentos", await prisma.movimentoEstoque.count({ where: { produtoId: id } }), 0);
  }

  // -------------------------------------------------------------------------
  // Regras puras: normalizacao, assinatura e diferencas
  // -------------------------------------------------------------------------
  {
    console.log("\nNormalizacao e assinatura");
    await limpar();

    // Fabricas, para cada caso partir de um objeto novo (nenhum teste muta o do outro).
    const umRise = () => ({
      tituloBase: "Motor JGY370",
      descricaoBase: "Linha 1\nLinha 2",
      precoVenda: 90,
      marca: "Generica",
      unidade: "UN",
      pesoKg: 0.25,
      alturaCm: 3,
      larguraCm: 4.5,
      comprimentoCm: 10,
      ncm: "85011019",
      origem: 0,
    });
    const umBling = () => ({
      nome: "Motor JGY370",
      descricaoCurta: "<p>Linha 1<br>Linha 2</p>",
      preco: 90,
      marca: "GENERICA",
      unidade: "Un",
      pesoBruto: 0.25,
      dimensoes: { altura: 30, largura: 45, profundidade: 100, unidadeMedida: 2 },
      tributacao: { ncm: "85011019", origem: 0 },
      estoque: { minimo: 0, maximo: 0, localizacao: "" },
    });
    const lista = (rise, bling) => diferencas(normalizarDoRise(rise), normalizarDoBling(bling));
    const resumo = (diferenca) => ({ campo: diferenca.campo, tipo: diferenca.tipo, rise: diferenca.rise, bling: diferenca.bling });

    // --- Os campos de envio ---
    const ids = CAMPOS_DE_ENVIO.map((campo) => campo.id);
    conferir("os campos de envio, na ordem", ids, [
      "nome", "descricao", "preco", "marca", "ean", "unidade", "peso", "altura", "largura",
      "comprimento", "estoqueMinimo", "estoqueMaximo", "localizacao", "origem", "ncm", "cest",
      "spedTipoItem", "percentualTributos", "composicao",
    ]);
    conferir("todo campo tem rotulo para a tela", CAMPOS_DE_ENVIO.every((c) => typeof c.rotulo === "string" && c.rotulo.length > 0), true);
    // Emenda 2: o video fica fora. Codigo, saldo e situacao nunca sao enviados.
    conferir("video, sku, estoque e ativo nao sao campos de envio", ["video", "sku", "estoque", "ativo"].filter((id) => ids.includes(id)), []);

    // --- Normalizacao: o mesmo produto lido dos dois lados ---
    const normalizadoDoRise = normalizarDoRise(umRise());
    conferir("Rise normalizado: uma chave por campo, na ordem, vazio vira null", normalizadoDoRise, {
      nome: "Motor JGY370", descricao: "Linha 1\nLinha 2", preco: 90, marca: "GENERICA", ean: null,
      unidade: "UN", peso: 0.25, altura: 3, largura: 4.5, comprimento: 10, estoqueMinimo: null,
      estoqueMaximo: null, localizacao: null, origem: 0, ncm: "85011019", cest: null,
      spedTipoItem: null, percentualTributos: null, composicao: null,
    });
    conferir("Bling normalizado no mesmo formato (HTML, mm, 'Un', marca em maiusculas, zero vira null)", normalizarDoBling(umBling()), normalizadoDoRise);
    conferir("Rise e Bling iguais nao tem diferenca", lista(umRise(), umBling()), []);

    // --- Diferencas ---
    const bling95 = umBling();
    bling95.preco = 95;
    const diferencaDePreço = lista(umRise(), bling95);
    conferir("preco diferente aparece", diferencaDePreço.map(resumo), [{ campo: "preco", tipo: "diferente", rise: 90, bling: 95 }]);
    conferir("a diferenca traz o rotulo da tela e as chaves na ordem do contrato", Object.keys(diferencaDePreço[0]), ["campo", "rotulo", "rise", "bling", "tipo"]);
    conferir("rotulo sem acento", diferencaDePreço[0].rotulo, "Preço");
    conferir("preco diferente conta como divergencia", contarDivergencias(diferencaDePreço), 1);

    const riseSemMarca = umRise();
    riseSemMarca.marca = null;
    const blingComMarca = umBling();
    blingComMarca.marca = "X";
    const diferencaDeMarca = lista(riseSemMarca, blingComMarca);
    conferir("Rise vazio e Bling com valor: vazioNoRise", diferencaDeMarca.map(resumo), [{ campo: "marca", tipo: "vazioNoRise", rise: null, bling: "X" }]);
    conferir("vazioNoRise nao conta como divergencia", contarDivergencias(diferencaDeMarca), 0);
    conferir("so os 'diferente' contam", contarDivergencias([...diferencaDeMarca, ...diferencaDePreço]), 1);
    conferir("lista vazia nao tem divergencia", contarDivergencias([]), 0);

    const blingSemMarca = umBling();
    blingSemMarca.marca = "";
    conferir("Rise com valor e Bling vazio: diferente (o Rise vai preencher)", lista(umRise(), blingSemMarca).map(resumo), [{ campo: "marca", tipo: "diferente", rise: "GENERICA", bling: null }]);
    conferir("os dois vazios nao aparecem", lista({ ...umRise(), marca: "" }, blingSemMarca), []);

    // --- Normalizacao: texto ---
    conferir(
      "texto e aparado, vazio e so espaco viram null",
      (({ nome, marca, ean, localizacao }) => ({ nome, marca, ean, localizacao }))(
        normalizarDoRise({ tituloBase: "  Motor  ", marca: "   ", ean: "", localizacao: undefined }),
      ),
      { nome: "Motor", marca: null, ean: null, localizacao: null },
    );
    conferir("marca em maiusculas dos dois lados (pt-BR)", [normalizarDoRise({ marca: "ação" }).marca, normalizarDoBling({ marca: "ação" }).marca], ["AÇÃO", "AÇÃO"]);
    conferir("EAN do Rise contra o gtin do Bling", [normalizarDoRise({ ean: " 7891234567895 " }).ean, normalizarDoBling({ gtin: "7891234567895" }).ean], ["7891234567895", "7891234567895"]);
    conferir("localizacao do Bling vem de estoque.localizacao", normalizarDoBling({ estoque: { localizacao: " A-01 " } }).localizacao, "A-01");
    conferir(
      "NCM e CEST: so os digitos, com ou sem pontuacao",
      [normalizarDoRise({ ncm: "8501.10.19", cest: "01.001.00" }), normalizarDoBling({ tributacao: { ncm: "85011019", cest: "0100100" } })].map((c) => [c.ncm, c.cest]),
      [["85011019", "0100100"], ["85011019", "0100100"]],
    );
    conferir("tipo SPED e texto aparado", [normalizarDoRise({ spedTipoItem: " 00 " }).spedTipoItem, normalizarDoBling({ tributacao: { spedTipoItem: "00" } }).spedTipoItem], ["00", "00"]);

    // --- Normalizacao: descricao ---
    conferir(
      "descricao do Rise: \\r\\n vira \\n, espacos e quebras sobrando saem, aparada",
      normalizarDoRise({ descricaoBase: "  Linha 1\r\nLinha 2  \r\n\r\n\r\n\r\nLinha  3 " }).descricao,
      "Linha 1\nLinha 2\n\nLinha 3",
    );
    conferir("descricao vazia do Rise vira null", normalizarDoRise({ descricaoBase: " \r\n " }).descricao, null);
    // O Bling guarda o texto em <p>; um \r\n entre dois <p> soma uma quebra e vira linha em branco.
    conferir(
      "descricao do Bling vem de descricaoCurta, do HTML para texto",
      [normalizarDoBling({ descricaoCurta: "<p>A</p><p>B</p>" }).descricao, normalizarDoBling({ descricaoCurta: "<p>A</p>\r\n<p>B</p>" }).descricao, normalizarDoBling({ descricaoCurta: "" }).descricao],
      ["A\nB", "A\n\nB", null],
    );
    // O Rise guarda texto puro e o envio o escapa (Tarefa 4): o que volta do Bling e HTML
    // com entidades, e tem que dar o mesmo texto.
    conferir(
      "descricao com < & > : o texto do Rise e o HTML escapado do Bling sao iguais",
      lista({ ...umRise(), descricaoBase: "Tensao < 5V & corrente > 1A" }, { ...umBling(), descricaoCurta: "<p>Tensao &lt; 5V &amp; corrente &gt; 1A</p>" }),
      [],
    );
    conferir(
      "descricao com espacos duplos no Rise nao diverge para sempre do Bling",
      lista({ ...umRise(), descricaoBase: "Linha 1  com  espaco\n\n\n\nLinha 2" }, { ...umBling(), descricaoCurta: "<p>Linha 1 com espaco</p><p></p><p>Linha 2</p>" }).map((d) => d.campo),
      [],
    );

    // --- Normalizacao: numeros ---
    conferir("preco em 2 casas", [normalizarDoRise({ precoVenda: 19.999 }).preco, normalizarDoBling({ preco: 19.999 }).preco], [20, 20]);
    conferir("preco zero ou negativo vira null", [normalizarDoRise({ precoVenda: 0 }).preco, normalizarDoRise({ precoVenda: -5 }).preco, normalizarDoBling({ preco: 0 }).preco], [null, null, null]);
    conferir("peso em 3 casas", [normalizarDoRise({ pesoKg: 1.23456 }).peso, normalizarDoBling({ pesoBruto: 1.23456 }).peso], [1.235, 1.235]);
    conferir("peso do Bling: o bruto vale, e o liquido so na falta dele", [
      normalizarDoBling({ pesoBruto: 0.3, pesoLiquido: 0.5 }).peso,
      normalizarDoBling({ pesoBruto: 0, pesoLiquido: 0.5 }).peso,
      normalizarDoBling({ pesoLiquido: 0.5 }).peso,
      normalizarDoBling({ pesoBruto: 0, pesoLiquido: 0 }).peso,
    ], [0.3, 0.5, 0.5, null]);
    conferir("medidas em 2 casas", normalizarDoRise({ alturaCm: 3.456, larguraCm: 4.5, comprimentoCm: 10 }).altura, 3.46);
    conferir("medida zero vira null dos dois lados", [normalizarDoRise({ alturaCm: 0 }).altura, normalizarDoBling({ dimensoes: { altura: 0, unidadeMedida: 1 } }).altura], [null, null]);
    conferir(
      "medidas do Bling por emCm: metros, centimetros e milimetros chegam em cm",
      ["0", "1", "2"].map((unidade, i) => normalizarDoBling({ dimensoes: { altura: [0.03, 3, 30][i], largura: 1, profundidade: 1, unidadeMedida: Number(unidade) } }).altura),
      [3, 3, 3],
    );
    conferir("estoque minimo e maximo: zero do Bling vira null", [normalizarDoBling({ estoque: { minimo: 0, maximo: 0 } }).estoqueMinimo, normalizarDoBling({ estoque: { minimo: 0, maximo: 0 } }).estoqueMaximo], [null, null]);
    conferir("estoque minimo e maximo com valor", lista({ estoqueMinimo: 2, estoqueMaximo: 20 }, { estoque: { minimo: 2, maximo: 20 } }).filter((d) => d.campo.startsWith("estoque")), []);
    conferir("percentual de tributos em 2 casas", [normalizarDoRise({ percentualTributos: 12.5 }).percentualTributos, normalizarDoBling({ tributacao: { percentualTributos: 12.499 } }).percentualTributos], [12.5, 12.5]);
    conferir(
      "origem 0 e valor, nao vazio; ausente e null",
      [normalizarDoRise({ origem: 0 }).origem, normalizarDoBling({ tributacao: { origem: 0 } }).origem, normalizarDoRise({ origem: null }).origem, normalizarDoBling({}).origem, normalizarDoBling({ tributacao: { origem: "x" } }).origem],
      [0, 0, null, null, null],
    );
    conferir("unidade: o Bling 'PÇ' ou 'Un' vira UN, e 'M' vira MT", [normalizarDoBling({ unidade: "Un" }).unidade, normalizarDoBling({ unidade: "PÇ" }).unidade, normalizarDoBling({ unidade: "M" }).unidade, normalizarDoRise({ unidade: "MT" }).unidade], ["UN", "UN", "MT", "MT"]);
    conferir("Bling quase vazio nao quebra", normalizarDoBling({ nome: "X" }), { ...normalizarDoRise({ tituloBase: "X", unidade: "UN" }) });

    // --- O Decimal do Prisma ---
    // A coluna Decimal volta do banco como objeto, nao como numero: a normalizacao converte.
    const produtoDoBanco = await prisma.produto.create({
      data: {
        sku: "ZZ-BS-2", tituloBase: "Produto Decimal", precoVenda: "90.50", pesoKg: "0.250",
        alturaCm: "3.00", larguraCm: "4.50", comprimentoCm: "10.00", percentualTributos: "12.50",
        estoqueMinimo: 2, estoqueMaximo: 20, origem: 0, ncm: "85011019", unidade: "UN",
      },
    });
    const lidoDoBanco = await prisma.produto.findUnique({ where: { id: produtoDoBanco.id } });
    conferir("o preco vem do banco como objeto Decimal, nao como numero", typeof lidoDoBanco.precoVenda, "object");
    conferir(
      "normalizarDoRise converte o Decimal em numero",
      (({ preco, peso, altura, largura, comprimento, percentualTributos, estoqueMinimo, estoqueMaximo, origem }) => ({ preco, peso, altura, largura, comprimento, percentualTributos, estoqueMinimo, estoqueMaximo, origem }))(normalizarDoRise(lidoDoBanco)),
      { preco: 90.5, peso: 0.25, altura: 3, largura: 4.5, comprimento: 10, percentualTributos: 12.5, estoqueMinimo: 2, estoqueMaximo: 20, origem: 0 },
    );

    // --- Fornecedores ---
    const vinculo = (cnpj, nome, extra = {}) => ({ fornecedor: { cnpj, nome }, codigo: null, descricao: null, precoCusto: null, padrao: false, ...extra });
    const a = vinculo("12.345.678/0001-95", "Fornecedor A", { codigo: "A1", descricao: "https://exemplo.com/a", precoCusto: 12.5, padrao: true });
    conferir("CNPJ formatado vira so os 14 digitos", normalizarFornecedoresDoRise([a]), [
      { cnpj: "12345678000195", nome: "Fornecedor A", codigo: "A1", descricao: "https://exemplo.com/a", precoCusto: 12.5, padrao: true },
    ]);
    conferir(
      "codigo e descricao vazios viram null, custo ausente tambem, padrao e booleano",
      normalizarFornecedoresDoRise([vinculo("00.000.000/0001-91", "B", { codigo: " ", descricao: "", precoCusto: null, padrao: undefined })]),
      [{ cnpj: "00000000000191", nome: "B", codigo: null, descricao: null, precoCusto: null, padrao: false }],
    );
    const treze = vinculo("1234567800019", "Fornecedor Treze");
    const estrangeiro = vinculo(null, "Fornecedor Estrangeiro");
    const vazio = vinculo("", "Fornecedor Vazio");
    conferir("CNPJ de 13 digitos, nulo e vazio sao descartados", normalizarFornecedoresDoRise([treze, estrangeiro, vazio, a]).map((f) => f.nome), ["Fornecedor A"]);
    conferir("os descartados vao para o aviso, na ordem de chegada", fornecedoresSemCnpj([treze, a, estrangeiro, vazio]), ["Fornecedor Treze", "Fornecedor Estrangeiro", "Fornecedor Vazio"]);
    conferir("quem tem CNPJ valido nao entra no aviso", fornecedoresSemCnpj([a]), []);
    // CNPJ invalido conta como sem CNPJ (Review Focus 4): 14 digitos nao bastam. Fora da lista
    // e no aviso, em vez de seguir ate o POST /contatos e ser recusado no meio do envio.
    const digitoErrado = vinculo("12345678000196", "Fornecedor Digito Errado");
    const todosZeros = vinculo("00000000000000", "Fornecedor Zeros");
    const todosUns = vinculo("11.111.111/1111-11", "Fornecedor Uns");
    conferir("CNPJ de 14 digitos com digito verificador errado fica fora da lista", normalizarFornecedoresDoRise([digitoErrado, a]).map((f) => f.nome), ["Fornecedor A"]);
    conferir("CNPJ de sequencia repetida fica fora da lista", normalizarFornecedoresDoRise([todosZeros, todosUns, a]).map((f) => f.nome), ["Fornecedor A"]);
    conferir(
      "CNPJ invalido cai no aviso 'sem CNPJ', na ordem de chegada",
      fornecedoresSemCnpj([digitoErrado, a, todosZeros, treze, todosUns]),
      ["Fornecedor Digito Errado", "Fornecedor Zeros", "Fornecedor Treze", "Fornecedor Uns"],
    );
    conferir("so o invalido: lista vazia e aviso com ele", [normalizarFornecedoresDoRise([digitoErrado]), fornecedoresSemCnpj([digitoErrado])], [[], ["Fornecedor Digito Errado"]]);
    const repetido = vinculo("12345678000195", "Fornecedor A repetido", { codigo: "A2" });
    conferir("o mesmo CNPJ em dois vinculos vira um, e fica o primeiro", normalizarFornecedoresDoRise([a, repetido]).map((f) => [f.nome, f.codigo]), [["Fornecedor A", "A1"]]);
    conferir("CNPJ repetido nao e 'sem CNPJ'", fornecedoresSemCnpj([a, repetido]), []);
    const b = vinculo("00.000.000/0001-91", "Fornecedor B");
    conferir("ordenado por CNPJ, qualquer que seja a ordem de chegada", [normalizarFornecedoresDoRise([a, b]), normalizarFornecedoresDoRise([b, a])].map((l) => l.map((f) => f.cnpj)), [["00000000000191", "12345678000195"], ["00000000000191", "12345678000195"]]);
    conferir("lista vazia", [normalizarFornecedoresDoRise([]), fornecedoresSemCnpj([])], [[], []]);

    // Os vinculos de verdade: precoCusto e Decimal, e o fornecedor vem junto.
    const fornecedorComCnpj = await prisma.fornecedor.create({ data: { nome: "ZZ Teste BS Com CNPJ", cnpj: "12.345.678/0001-95" } });
    const fornecedorSemCnpj = await prisma.fornecedor.create({ data: { nome: "ZZ Teste BS Sem CNPJ" } });
    await prisma.produtoFornecedor.create({ data: { produtoId: produtoDoBanco.id, fornecedorId: fornecedorComCnpj.id, codigo: "FC-1", precoCusto: "12.50", padrao: true } });
    await prisma.produtoFornecedor.create({ data: { produtoId: produtoDoBanco.id, fornecedorId: fornecedorSemCnpj.id, codigo: "FS-1", precoCusto: "9.00" } });
    const vinculosDoBanco = await prisma.produtoFornecedor.findMany({
      where: { produtoId: produtoDoBanco.id },
      include: { fornecedor: { select: { cnpj: true, nome: true } } },
    });
    conferir(
      "vinculos lidos do banco (custo Decimal): so quem tem CNPJ, com o custo em numero",
      normalizarFornecedoresDoRise(vinculosDoBanco),
      [{ cnpj: "12345678000195", nome: "ZZ Teste BS Com CNPJ", codigo: "FC-1", descricao: null, precoCusto: 12.5, padrao: true }],
    );
    conferir("o sem CNPJ do banco cai no aviso", fornecedoresSemCnpj(vinculosDoBanco), ["ZZ Teste BS Sem CNPJ"]);

    // --- Assinatura ---
    const campos = normalizarDoRise(umRise());
    const assinatura = assinaturaDoRise(campos, []);
    conferir("a assinatura e um SHA-256 em hexadecimal", /^[0-9a-f]{64}$/.test(assinatura), true);
    conferir("a assinatura e estavel", assinaturaDoRise(normalizarDoRise(umRise()), []), assinatura);
    conferir("mesma assinatura com as chaves do objeto em outra ordem", assinaturaDoRise(Object.fromEntries(Object.entries(campos).reverse()), []), assinatura);
    conferir("o nome diferente muda a assinatura", assinaturaDoRise({ ...campos, nome: "Outro motor" }, []) !== assinatura, true);
    conferir("o preco diferente muda a assinatura", assinaturaDoRise({ ...campos, preco: 91 }, []) !== assinatura, true);
    conferir(
      "cada campo de envio muda a assinatura",
      CAMPOS_DE_ENVIO.filter((campo) => assinaturaDoRise({ ...campos, [campo.id]: "mudou" }, []) === assinatura).map((campo) => campo.id),
      [],
    );
    // Codigo, saldo e situacao nunca vao ao Bling: nao podem acender o selo de "mudou".
    conferir(
      "sku, estoque e ativo diferentes nao mudam a assinatura",
      assinaturaDoRise(normalizarDoRise({ ...umRise(), sku: "ZZ-BS-OUTRO", estoque: 99, ativo: false }), []),
      assinatura,
    );
    conferir("nem se chegarem junto dos campos", assinaturaDoRise({ ...campos, sku: "X", estoque: 7, ativo: false }, []), assinatura);

    const comA = assinaturaDoRise(campos, normalizarFornecedoresDoRise([a]));
    conferir("ter fornecedor muda a assinatura", comA !== assinatura, true);
    conferir("o precoCusto de um fornecedor muda a assinatura", assinaturaDoRise(campos, normalizarFornecedoresDoRise([{ ...a, precoCusto: 13 }])) !== comA, true);
    conferir("o codigo, a descricao e o padrao do vinculo mudam a assinatura", [{ codigo: "A9" }, { descricao: "outro" }, { padrao: false }].map((troca) => assinaturaDoRise(campos, normalizarFornecedoresDoRise([{ ...a, ...troca }])) !== comA), [true, true, true]);
    conferir("a ordem de chegada dos vinculos nao muda a assinatura", assinaturaDoRise(campos, normalizarFornecedoresDoRise([b, a])), assinaturaDoRise(campos, normalizarFornecedoresDoRise([a, b])));
    // O que nao pode ser enviado nao pode deixar o selo aceso para sempre.
    conferir("fornecedor sem CNPJ nao entra na assinatura", assinaturaDoRise(campos, normalizarFornecedoresDoRise([a, treze, estrangeiro])), comA);
    conferir("nem o de CNPJ invalido", assinaturaDoRise(campos, normalizarFornecedoresDoRise([a, digitoErrado, todosZeros])), comA);
    // O vinculo enviado e CNPJ, codigo, descricao, custo e padrao; o nome so serve para
    // achar o contato no Bling, e renomear o fornecedor nao muda o que vai.
    conferir("o nome do fornecedor nao entra na assinatura", assinaturaDoRise(campos, normalizarFornecedoresDoRise([{ ...a, fornecedor: { ...a.fornecedor, nome: "Renomeado" } }])), comA);
  }

  // -------------------------------------------------------------------------
  // Regras puras: corpo do envio
  // -------------------------------------------------------------------------
  {
    console.log("\nCorpo do envio");

    // A ordem das chaves de um objeto nao e contrato (o Bling as devolve numa ordem e o corpo
    // as monta noutra), entao os objetos se comparam com as chaves ordenadas.
    const ordenado = (valor) => {
      if (Array.isArray(valor)) return valor.map(ordenado);
      if (valor && typeof valor === "object") {
        return Object.fromEntries(Object.keys(valor).sort().map((chave) => [chave, ordenado(valor[chave])]));
      }
      return valor;
    };
    const chaves = (objeto) => Object.keys(objeto).sort();
    // null ou undefined em qualquer profundidade: "campo vazio no Rise nunca vai ao Bling".
    const temVazio = (valor) => valor === null || valor === undefined || (typeof valor === "object" && Object.values(valor).some(temVazio));

    // O produto como o GET /produtos/{id} o devolve (so o que importa aqui), e o Rise ja
    // normalizado, que e o que as funcoes recebem. Fabricas: cada caso parte de um objeto novo.
    const umBlingAtual = () => ({
      id: 1001, nome: "Motor antigo", codigo: "ZZ-BS-1", preco: 80, tipo: "P", situacao: "A", formato: "S",
      descricaoCurta: "<b>velha</b>", marca: "X", unidade: "UN", pesoLiquido: 0.2, pesoBruto: 0.2, gtin: "",
      actionEstoque: "", categoria: { id: 7 }, linhaProduto: { id: 3 }, variacoes: [{ id: 1 }],
      midia: { video: { url: "https://exemplo.com/v" }, imagens: { internas: [{ link: "https://s3/foto.jpg" }] } },
      fornecedor: { id: 5, contato: { id: 6, nome: "F" }, codigo: "F1", precoCusto: 10 },
      estrutura: { tipoEstoque: "", lancamentoEstoque: "", componentes: [] },
      camposCustomizados: [{ idCampoCustomizado: 1, valor: "x" }],
      dimensoes: { largura: 4, altura: 3, profundidade: 9, unidadeMedida: 1 },
      estoque: { minimo: 1, maximo: 5, crossdocking: 2, localizacao: "A1", saldoVirtualTotal: 8 },
      tributacao: { origem: 0, ncm: "85011019", cest: "", spedTipoItem: "00", percentualTributos: 10, nFCI: "N1", grupoProduto: { id: 9 } },
    });
    const umRiseNormalizado = (extra = {}) => ({ ...normalizarDoRise({}), ...extra });

    // --- textoParaHtml ---
    conferir("textoParaHtml: &, <, aspas e \\r\\n", textoParaHtml('a<b & "c"\r\nd'), "a&lt;b &amp; &quot;c&quot;<br>d");
    conferir("textoParaHtml: nunca deixa uma tag crua (script)", textoParaHtml("<script>x</script>").includes("<script"), false);
    conferir("textoParaHtml: o script escapado", textoParaHtml("<script>x</script>"), "&lt;script&gt;x&lt;/script&gt;");
    conferir("textoParaHtml: > e apostrofo", textoParaHtml("a > b, it's"), "a &gt; b, it&#39;s");
    conferir("textoParaHtml: \\r sozinho e \\r\\n valem uma quebra cada, \\n tambem", [textoParaHtml("a\rb"), textoParaHtml("a\r\nb"), textoParaHtml("a\nb")], ["a<br>b", "a<br>b", "a<br>b"]);
    conferir("textoParaHtml: linha em branco vira duas quebras", textoParaHtml("a\n\nb"), "a<br><br>b");
    conferir("textoParaHtml: o & vai primeiro (uma entidade digitada vira texto, nao some)", textoParaHtml("&lt; &amp;"), "&amp;lt; &amp;amp;");
    conferir("textoParaHtml: vazio, null e undefined dao texto vazio", [textoParaHtml(""), textoParaHtml(null), textoParaHtml(undefined)], ["", "", ""]);

    // --- Ida e volta da descricao (Review Focus 2 e 5) ---
    // O Rise guarda texto puro, o envio o escapa e o Bling o devolve como HTML: lido de volta
    // tem que dar o MESMO texto, senao a segunda sincronizacao acha diferenca onde nao ha.
    const textos = [
      "Tensao < 5V & corrente > 1A",
      "Disse \"oi\" e 'tchau'",
      "Linha 1\r\nLinha 2",
      // \r sozinho (CR de planilha, PDF ou formato antigo de Mac): vale uma quebra dos dois lados.
      "a\rb",
      "a\r\n\rb",
      "A\n\n\n\nB",
      "Linha 1  com  espaco",
      "a b  c",
      "<script>alert(1)</script>",
      "&amp; &lt; &#65; &nbsp; &quot;",
      "  Inicio e fim  \n\n  ",
      "a\n \n b",
      "<br> literal e <p>x</p> e </p>",
      "R$ 5,00 > 3 && x<y",
      "Acentuacao: ação, Ñ, ü, 4,5\" e 3/4'",
      "Pronto \u{1F600} ok",
      "\tTab\taqui\t",
      " ",
      "",
    ];
    for (const original of textos) {
      const esperado = normalizarDoRise({ descricaoBase: original }).descricao;
      const direto = normalizarDoBling({ descricaoCurta: textoParaHtml(original) }).descricao;
      // O caminho real: o corpo leva o texto JA normalizado do Rise, e o Bling pode embrulhar em <p>.
      const enviado = montarCorpoParcial({}, normalizarDoRise({ descricaoBase: original }), ["descricao"]).descricaoCurta;
      const pelaMontagem = normalizarDoBling({ descricaoCurta: enviado ?? "" }).descricao;
      const embrulhado = normalizarDoBling({ descricaoCurta: `<p>${enviado ?? ""}</p>\r\n` }).descricao;
      // O espaco sem quebra (NBSP) nao se distingue do comum no terminal: aparece escrito.
      const rotulo = JSON.stringify(original).replace(/ /g, "\\u00a0");
      conferir(`ida e volta da descricao ${rotulo}`, [direto, pelaMontagem, embrulhado], [esperado, esperado, esperado]);
    }

    // --- Corpo parcial: so o que mudou, grupos por inteiro ---
    const riseNovo = umRiseNormalizado({ nome: "Motor novo", descricao: "nova\nlinha", altura: 3.5 });
    const parcial = montarCorpoParcial(umBlingAtual(), riseNovo, ["nome", "descricao", "altura"]);
    conferir("parcial: so nome, descricaoCurta e o grupo dimensoes", chaves(parcial), ["descricaoCurta", "dimensoes", "nome"]);
    conferir("parcial: nome e descricao (a quebra vira <br>)", [parcial.nome, parcial.descricaoCurta], ["Motor novo", "nova<br>linha"]);
    conferir("parcial: dimensoes vai INTEIRO, a altura do Rise e o resto do Bling", ordenado(parcial.dimensoes), { altura: 3.5, largura: 4, profundidade: 9, unidadeMedida: 1 });
    conferir(
      "parcial: nao leva categoria, variacoes, situacao, codigo, marca, estoque nem midia",
      ["categoria", "variacoes", "situacao", "codigo", "marca", "estoque", "midia"].filter((chave) => chave in parcial),
      [],
    );

    // Nada que nao seja do Rise, nem com todos os campos mudando de uma vez.
    const riseCheio = umRiseNormalizado({
      nome: "N", descricao: "D", preco: 99.9, marca: "M", ean: "7891234567895", unidade: "UN", peso: 0.5,
      altura: 1, largura: 2, comprimento: 3, estoqueMinimo: 4, estoqueMaximo: 40, localizacao: "Z9",
      origem: 1, ncm: "12345678", cest: "0100100", spedTipoItem: "04", percentualTributos: 12.5,
    });
    const todos = CAMPOS_DE_ENVIO.map((campo) => campo.id);
    // O corpo e montado numa copia profunda dos grupos: tirar o saldo do estoque nao pode tirar do objeto lido.
    const blingRecebido = umBlingAtual();
    montarCorpoParcial(blingRecebido, riseCheio, todos);
    conferir("parcial: nao muda o blingAtual recebido (o saldo e as medidas ficam)", ordenado(blingRecebido), ordenado(umBlingAtual()));
    const cheio = montarCorpoParcial(umBlingAtual(), riseCheio, todos);
    conferir(
      "parcial com todos os campos: so as chaves de envio",
      chaves(cheio),
      ["descricaoCurta", "dimensoes", "estoque", "gtin", "marca", "nome", "pesoBruto", "pesoLiquido", "preco", "tributacao", "unidade"],
    );
    conferir(
      "parcial com todos os campos: nunca codigo, situacao, midia, fornecedor, actionEstoque, categoria, variacoes, estrutura nem campos personalizados",
      ["id", "codigo", "tipo", "formato", "situacao", "midia", "fornecedor", "actionEstoque", "categoria", "linhaProduto", "variacoes", "estrutura", "camposCustomizados", "imagemURL"].filter((chave) => chave in cheio),
      [],
    );
    conferir("parcial com todos os campos: raiz", [cheio.nome, cheio.descricaoCurta, cheio.preco, cheio.marca, cheio.gtin, cheio.unidade, cheio.pesoLiquido, cheio.pesoBruto], ["N", "D", 99.9, "M", "7891234567895", "UN", 0.5, 0.5]);
    conferir("parcial com todos os campos: dimensoes (comprimento e profundidade)", ordenado(cheio.dimensoes), { altura: 1, largura: 2, profundidade: 3, unidadeMedida: 1 });
    conferir("parcial com todos os campos: estoque, sem o saldo, com o que o Rise nao envia", ordenado(cheio.estoque), { crossdocking: 2, localizacao: "Z9", maximo: 40, minimo: 4 });
    conferir(
      "parcial com todos os campos: tributacao com o resto do grupo como veio do Bling",
      ordenado(cheio.tributacao),
      { cest: "0100100", grupoProduto: { id: 9 }, nFCI: "N1", ncm: "12345678", origem: 1, percentualTributos: 12.5, spedTipoItem: "04" },
    );

    // Estoque: o grupo vai inteiro, sem o saldo (somente-leitura).
    const parcialEstoque = montarCorpoParcial(umBlingAtual(), umRiseNormalizado({ estoqueMaximo: 9 }), ["estoqueMaximo"]);
    conferir("estoque: so o grupo estoque", chaves(parcialEstoque), ["estoque"]);
    conferir("estoque: sem saldoVirtualTotal, o resto como esta no Bling", ordenado(parcialEstoque.estoque), { crossdocking: 2, localizacao: "A1", maximo: 9, minimo: 1 });
    conferir("estoque: localizacao e minimo mudam sozinhos", ordenado(montarCorpoParcial(umBlingAtual(), umRiseNormalizado({ localizacao: "B2", estoqueMinimo: 3 }), ["localizacao", "estoqueMinimo"]).estoque), { crossdocking: 2, localizacao: "B2", maximo: 5, minimo: 3 });
    conferir("estoque: grupo ausente no Bling vira so o que o Rise manda", montarCorpoParcial({}, umRiseNormalizado({ localizacao: "B2" }), ["localizacao"]), { estoque: { localizacao: "B2" } });

    // Tributacao: o grupo inteiro, e a origem 0 e valor.
    const parcialTributacao = montarCorpoParcial(umBlingAtual(), umRiseNormalizado({ origem: 0, ncm: "99999999" }), ["ncm"]);
    conferir("tributacao: so o grupo, so o NCM trocado, o resto como no Bling", ordenado(parcialTributacao), { tributacao: { cest: "", grupoProduto: { id: 9 }, nFCI: "N1", ncm: "99999999", origem: 0, percentualTributos: 10, spedTipoItem: "00" } });
    conferir("tributacao: origem 0 e valor, nao vazio", montarCorpoParcial({ tributacao: { origem: 1 } }, umRiseNormalizado({ origem: 0 }), ["origem"]), { tributacao: { origem: 0 } });

    // Peso: os dois campos do Bling, iguais.
    conferir("peso: pesoLiquido e pesoBruto saem iguais ao peso do Rise", montarCorpoParcial(umBlingAtual(), umRiseNormalizado({ peso: 0.75 }), ["peso"]), { pesoLiquido: 0.75, pesoBruto: 0.75 });
    conferir("preco, marca, EAN e unidade: um campo da raiz cada", montarCorpoParcial(umBlingAtual(), umRiseNormalizado({ preco: 91, marca: "NOVA", ean: "7891234567895", unidade: "MT" }), ["preco", "marca", "ean", "unidade"]), { preco: 91, marca: "NOVA", gtin: "7891234567895", unidade: "MT" });
    conferir("so entra o que esta em camposAlterados: o Rise tem mais coisa que nao entra", chaves(montarCorpoParcial(umBlingAtual(), riseCheio, ["preco"])), ["preco"]);

    // Vazio no Rise nunca apaga nada no Bling.
    conferir("campo null no Rise nao entra, mesmo em camposAlterados (marca)", montarCorpoParcial(umBlingAtual(), umRiseNormalizado({ marca: null, nome: "Novo" }), ["marca", "nome"]), { nome: "Novo" });
    conferir("grupo cujos campos alterados estao todos vazios no Rise nao vai", montarCorpoParcial(umBlingAtual(), umRiseNormalizado(), ["altura", "estoqueMaximo", "ncm"]), {});
    conferir("camposAlterados vazio devolve {}", montarCorpoParcial(umBlingAtual(), riseCheio, []), {});
    conferir("camposAlterados ausente devolve {}", montarCorpoParcial(umBlingAtual(), riseCheio), {});
    conferir("campo desconhecido em camposAlterados e ignorado (video, sku, estoque)", montarCorpoParcial(umBlingAtual(), riseCheio, ["video", "sku", "estoque", "saldo"]), {});
    conferir("o corpo parcial nunca tem null nem undefined", temVazio(cheio), false);
    conferir("blingAtual ausente nao quebra: o grupo nasce so com o que o Rise manda", montarCorpoParcial(null, umRiseNormalizado({ altura: 2 }), ["altura"]), { dimensoes: { altura: 2, unidadeMedida: 1 } });

    // --- Dimensoes: as tres medidas na mesma unidade ---
    // O Bling em mm: se so a altura muda e o grupo vai com unidadeMedida 1, as outras duas
    // medidas (que estavam em mm) tem que ir em cm, senao 45 mm viraria 45 cm.
    const blingEmMm = () => ({ ...umBlingAtual(), dimensoes: { largura: 45, altura: 30, profundidade: 100, unidadeMedida: 2 } });
    conferir(
      "dimensoes: o Bling em mm, so a altura muda, as outras vao convertidas para cm",
      ordenado(montarCorpoParcial(blingEmMm(), umRiseNormalizado({ altura: 3.5 }), ["altura"]).dimensoes),
      { altura: 3.5, largura: 4.5, profundidade: 10, unidadeMedida: 1 },
    );
    conferir(
      "dimensoes: o Bling em metros",
      ordenado(montarCorpoParcial({ dimensoes: { largura: 0.045, altura: 0.03, profundidade: 0.1, unidadeMedida: 0 } }, umRiseNormalizado({ altura: 3.5 }), ["altura"]).dimensoes),
      { altura: 3.5, largura: 4.5, profundidade: 10, unidadeMedida: 1 },
    );
    conferir(
      "dimensoes: se uma medida muda, as tres vao do Rise quando ele tem valor (mesmo as que nao mudaram)",
      ordenado(montarCorpoParcial(blingEmMm(), umRiseNormalizado({ altura: 3.5, largura: 4.5, comprimento: 10 }), ["altura"]).dimensoes),
      { altura: 3.5, largura: 4.5, profundidade: 10, unidadeMedida: 1 },
    );
    conferir(
      "dimensoes: o que o Rise nao tem fica o do Bling (convertido)",
      ordenado(montarCorpoParcial(blingEmMm(), umRiseNormalizado({ altura: 3.5, comprimento: 12 }), ["altura", "comprimento"]).dimensoes),
      { altura: 3.5, largura: 4.5, profundidade: 12, unidadeMedida: 1 },
    );
    conferir(
      "dimensoes: medida zero no Bling continua zero, sem virar null",
      ordenado(montarCorpoParcial({ dimensoes: { largura: 0, altura: 30, profundidade: 0, unidadeMedida: 2 } }, umRiseNormalizado({ altura: 3.5 }), ["altura"]).dimensoes),
      { altura: 3.5, largura: 0, profundidade: 0, unidadeMedida: 1 },
    );
    conferir(
      "dimensoes: o Bling em cm nao tem medida refeita (3,456 fica 3,456)",
      ordenado(montarCorpoParcial({ dimensoes: { largura: 3.456, altura: 3, profundidade: 9, unidadeMedida: 1 } }, umRiseNormalizado({ altura: 5 }), ["altura"]).dimensoes),
      { altura: 5, largura: 3.456, profundidade: 9, unidadeMedida: 1 },
    );

    // --- A segunda sincronizacao nao acha diferenca (Review Focus 5) ---
    // Simula o PATCH: os campos soltos trocam o valor e cada grupo e trocado por inteiro. Depois
    // le o Bling de novo, como a tela faz, e compara.
    const aplicarPatch = (bling, corpo) => ({ ...bling, ...corpo });
    const riseDoCaso = normalizarDoRise({
      tituloBase: "Motor JGY370 novo", descricaoBase: "Tensao < 5V & \"ok\"\r\nLinha 2", precoVenda: 99.9, marca: "generica",
      ean: "7891234567895", unidade: "UN", pesoKg: 0.5, alturaCm: 3.5, larguraCm: 4.5, comprimentoCm: 10,
      estoqueMinimo: 4, estoqueMaximo: 40, localizacao: "Z9", origem: 1, ncm: "8501.10.19", cest: "01.001.00", spedTipoItem: "04", percentualTributos: 12.5,
    });
    for (const [nome, bling] of [["Bling em cm", umBlingAtual()], ["Bling em mm", blingEmMm()]]) {
      const antes = diferencas(riseDoCaso, normalizarDoBling(bling));
      const alterados = antes.filter((d) => d.tipo === "diferente").map((d) => d.campo);
      const depois = diferencas(riseDoCaso, normalizarDoBling(aplicarPatch(bling, montarCorpoParcial(bling, riseDoCaso, alterados))));
      conferir(`segunda sincronizacao sem diferenca (${nome}): havia ${alterados.length} campo(s) a enviar`, [alterados.length > 0, depois], [true, []]);
    }
    // So a altura difere e o Bling esta em mm: as medidas que nao mudaram nao podem passar a divergir.
    const riseSoAltura = normalizarDoRise({ tituloBase: "Motor antigo", unidade: "UN", alturaCm: 3.5, larguraCm: 4.5, comprimentoCm: 10 });
    const blingSoAltura = { nome: "Motor antigo", unidade: "UN", dimensoes: { largura: 45, altura: 30, profundidade: 100, unidadeMedida: 2 } };
    const corpoSoAltura = montarCorpoParcial(blingSoAltura, riseSoAltura, ["altura"]);
    conferir(
      "mm no Bling, so a altura difere: depois do envio nenhuma medida diverge",
      [diferencas(riseSoAltura, normalizarDoBling(blingSoAltura)).map((d) => d.campo), diferencas(riseSoAltura, normalizarDoBling(aplicarPatch(blingSoAltura, corpoSoAltura)))],
      [["altura"], []],
    );

    // --- Corpo de cadastro (POST /produtos) ---
    const cadastro = montarCorpoDeCadastro("ZZ-BS-9", riseCheio);
    conferir("cadastro: codigo, tipo P, formato S e situacao A", [cadastro.codigo, cadastro.tipo, cadastro.formato, cadastro.situacao], ["ZZ-BS-9", "P", "S", "A"]);
    conferir("cadastro: os campos de envio, com o mesmo mapeamento do parcial", [cadastro.nome, cadastro.descricaoCurta, cadastro.preco, cadastro.marca, cadastro.gtin, cadastro.unidade, cadastro.pesoLiquido, cadastro.pesoBruto], ["N", "D", 99.9, "M", "7891234567895", "UN", 0.5, 0.5]);
    conferir("cadastro: dimensoes em cm", ordenado(cadastro.dimensoes), { altura: 1, largura: 2, profundidade: 3, unidadeMedida: 1 });
    conferir("cadastro: estoque so com minimo, maximo e localizacao (sem saldo)", ordenado(cadastro.estoque), { localizacao: "Z9", maximo: 40, minimo: 4 });
    conferir("cadastro: tributacao", ordenado(cadastro.tributacao), { cest: "0100100", ncm: "12345678", origem: 1, percentualTributos: 12.5, spedTipoItem: "04" });
    conferir("cadastro: nao tem midia, saldo nem categoria", ["midia", "categoria", "variacoes", "fornecedor", "estrutura", "actionEstoque", "id"].filter((chave) => chave in cadastro).concat("saldoVirtualTotal" in cadastro.estoque ? ["estoque.saldoVirtualTotal"] : []), []);
    conferir("cadastro: nenhuma chave null nem undefined", temVazio(cadastro), false);

    const cadastroMinimo = montarCorpoDeCadastro("ZZ-BS-8", umRiseNormalizado({ nome: "So o nome" }));
    conferir("cadastro de um Rise quase vazio: so codigo, nome e os fixos, sem grupo vazio", ordenado(cadastroMinimo), { codigo: "ZZ-BS-8", formato: "S", nome: "So o nome", situacao: "A", tipo: "P" });
    conferir("cadastro: grupo so com o que tem valor (a unidade de medida acompanha as medidas)", ordenado(montarCorpoDeCadastro("ZZ-BS-7", umRiseNormalizado({ nome: "X", altura: 2, origem: 0, localizacao: "A1" })).dimensoes), { altura: 2, unidadeMedida: 1 });
    conferir("cadastro: origem 0 entra, estoque so com a localizacao", [montarCorpoDeCadastro("ZZ-BS-7", umRiseNormalizado({ nome: "X", origem: 0, localizacao: "A1" })).tributacao, montarCorpoDeCadastro("ZZ-BS-7", umRiseNormalizado({ nome: "X", origem: 0, localizacao: "A1" })).estoque], [{ origem: 0 }, { localizacao: "A1" }]);
    conferir("cadastro: sem medidas nao ha dimensoes", "dimensoes" in cadastroMinimo, false);
    conferir("cadastro: a descricao vai escapada", montarCorpoDeCadastro("ZZ-BS-6", umRiseNormalizado({ nome: "X", descricao: "a<b & c\nd" })).descricaoCurta, "a&lt;b &amp; c<br>d");
    conferir("cadastro de um Rise de verdade (normalizado do produto do banco): sem null", temVazio(montarCorpoDeCadastro("ZZ-BS-5", normalizarDoRise({ tituloBase: "Produto", precoVenda: "10.50", unidade: "UN" }))), false);
  }

  // -------------------------------------------------------------------------
  // Regras puras: estoque do Rise e estado do icone
  // -------------------------------------------------------------------------
  {
    console.log("\nEstoque e estado");

    const entrada = (quantidade) => ({ tipo: "ENTRADA", quantidade });
    const saida = (quantidade) => ({ tipo: "SAIDA", quantidade });
    const balanco = (quantidade) => ({ tipo: "BALANCO", quantidade });

    // --- Estoque do Rise = saldo do Bling + ajustes pendentes, aplicados na ordem ---
    conferir("estoque: sem pendentes e o saldo do Bling", estoqueDoRise(10, []), 10);
    conferir("estoque: a entrada soma", estoqueDoRise(10, [entrada(3)]), 13);
    conferir("estoque: entrada e saida, na ordem", estoqueDoRise(10, [entrada(3), saida(1)]), 12);
    // Desde 09/11/2026 (dono: "mostrar o estoque do rise igual ao bling, se esta -1, deve mostrar -1 no rise tambem") nao ha corte em 0.
    conferir("estoque: saida maior que o saldo fica negativo, como no Bling", estoqueDoRise(10, [saida(20)]), -10);
    conferir("estoque: o balanco define o saldo, e o que vem depois parte dele", estoqueDoRise(10, [entrada(3), balanco(7), saida(2)]), 5);
    // A ordem importa: o balanco no fim apaga o que veio antes, no comeco ele e o ponto de partida.
    conferir("estoque: a mesma lista em outra ordem da outro resultado", [estoqueDoRise(10, [balanco(7), entrada(3), saida(2)]), estoqueDoRise(10, [entrada(3), saida(2), balanco(7)])], [8, 7]);
    conferir("estoque: balanco 0 zera", estoqueDoRise(10, [balanco(0)]), 0);

    // Emenda 6: o saldo virtual do Bling pode ser negativo (reservas). Os pendentes se aplicam
    // sobre o valor cru e so no fim se corta em 0: cortar antes esconderia a entrada.
    conferir("estoque: saldo negativo do Bling, sem pendentes, fica igual ao Bling", estoqueDoRise(-8, []), -8);
    conferir("estoque: saldo negativo + entrada (-8 + 3 = -5)", estoqueDoRise(-8, [entrada(3)]), -5);
    conferir("estoque: saldo negativo + entradas que passam do zero (-8 + 12 = 4)", estoqueDoRise(-8, [entrada(12)]), 4);
    conferir("estoque: saldo negativo, balanco define o saldo", estoqueDoRise(-8, [balanco(5)]), 5);
    conferir("estoque: o meio da conta pode ficar negativo (10 - 20 + 15 = 5, e nao 0 + 15)", estoqueDoRise(10, [saida(20), entrada(15)]), 5);

    // Entrada ruim comum nao quebra a tela: conta como zero e segue.
    conferir("estoque: quantidade nao numerica conta 0", estoqueDoRise(10, [entrada("abc"), saida(undefined), entrada(null), entrada(NaN), saida(Infinity)]), 10);
    conferir("estoque: quantidade em texto numerico vale o numero", estoqueDoRise(10, [entrada("3")]), 13);
    conferir("estoque: tipo desconhecido e ignorado", estoqueDoRise(10, [{ tipo: "OUTRO", quantidade: 5 }, entrada(1)]), 11);
    conferir("estoque: pendentes ausentes, saldo ausente ou nao numerico", [estoqueDoRise(10), estoqueDoRise(10, null), estoqueDoRise(null, [entrada(2)]), estoqueDoRise("x", []), estoqueDoRise(undefined)], [10, 10, 2, 0, 0]);
    conferir("estoque: item nulo na lista de pendentes e ignorado", estoqueDoRise(10, [null, entrada(1), undefined]), 11);
    const listaDePendentes = [entrada(3), saida(1)];
    estoqueDoRise(10, listaDePendentes);
    conferir("estoque: nao muda a lista recebida", listaDePendentes, [entrada(3), saida(1)]);

    // --- Estado do icone: cor e selo sao independentes ---
    const estado = (extra) => estadoDoIconeBling({ sincronizadoEm: null, assinaturaGuardada: null, assinaturaAtual: "a", pendentes: 0, ...extra });
    const sincronizadoEm = new Date("2026-10-04T12:00:00Z");

    conferir("icone: nunca sincronizado e sem pendente = cinza, sem selo", estado({}), { cor: "cinza", divergente: false, motivos: [] });
    conferir("icone: nunca sincronizado com 1 pendente = cinza com selo de estoque", estado({ pendentes: 1 }), { cor: "cinza", divergente: true, motivos: ["estoque"] });
    conferir("icone: sincronizado e assinaturas iguais = verde, sem selo", estado({ sincronizadoEm, assinaturaGuardada: "a", assinaturaAtual: "a" }), { cor: "verde", divergente: false, motivos: [] });
    conferir("icone: sincronizado e assinaturas diferentes = verde com selo de campos", estado({ sincronizadoEm, assinaturaGuardada: "a", assinaturaAtual: "b" }), { cor: "verde", divergente: true, motivos: ["campos"] });
    conferir("icone: sincronizado, diferentes e 2 pendentes = campos e estoque, nesta ordem", estado({ sincronizadoEm, assinaturaGuardada: "a", assinaturaAtual: "b", pendentes: 2 }), { cor: "verde", divergente: true, motivos: ["campos", "estoque"] });
    conferir("icone: sincronizado, assinaturas iguais e 1 pendente = verde com selo de estoque", estado({ sincronizadoEm, assinaturaGuardada: "a", assinaturaAtual: "a", pendentes: 1 }), { cor: "verde", divergente: true, motivos: ["estoque"] });
    // Nunca sincronizado nao tem o que comparar: a assinatura guardada vazia nao e "campos".
    conferir("icone: nunca sincronizado, mesmo com assinaturas diferentes, nao tem selo de campos", estado({ assinaturaGuardada: "a", assinaturaAtual: "b" }), { cor: "cinza", divergente: false, motivos: [] });
    conferir("icone: sincronizado sem assinatura guardada conta como campos diferentes", estado({ sincronizadoEm, assinaturaGuardada: null, assinaturaAtual: "b" }), { cor: "verde", divergente: true, motivos: ["campos"] });
    conferir("icone: pendentes ausente ou nao numerico conta 0", [estado({ pendentes: undefined }), estado({ pendentes: "x" }), estado({ pendentes: NaN })].map((e) => e.divergente), [false, false, false]);
    conferir("icone: pendentes negativo nao e pendente", estado({ pendentes: -1 }).divergente, false);
    // Fotos (27/10/2026): so com o registro do ultimo Sincronizar; produto sem foto nao acende.
    conferir("icone: fotos iguais as do ultimo envio = sem selo", estado({ sincronizadoEm, assinaturaGuardada: "a", fotosGuardadas: "f1|f2", fotosAtuais: "f1|f2" }).motivos, []);
    conferir("icone: fotos diferentes do ultimo envio = selo de fotos", estado({ sincronizadoEm, assinaturaGuardada: "a", fotosGuardadas: "f1|f2", fotosAtuais: "f1|f3" }), { cor: "verde", divergente: true, motivos: ["fotos"] });
    conferir("icone: sem registro de fotos (sincronizado antes de 27/10) = sem selo de fotos", estado({ sincronizadoEm, assinaturaGuardada: "a", fotosGuardadas: null, fotosAtuais: "f1" }).motivos, []);
    conferir("icone: produto que ficou sem foto nao acende (o Sincronizar nao apaga as do Bling)", estado({ sincronizadoEm, assinaturaGuardada: "a", fotosGuardadas: "f1", fotosAtuais: "" }).motivos, []);
    conferir("icone: nunca sincronizado nao tem selo de fotos", estado({ fotosGuardadas: "f1", fotosAtuais: "f2" }).motivos, []);
  }

  // -------------------------------------------------------------------------
  // Cliente do Bling, trava por codigo e Bling falso
  // -------------------------------------------------------------------------
  {
    console.log("\nCliente e trava");

    // A mensagem do que a funcao lanca (ou null): o teste so quer o texto do erro.
    const mensagemDe = (fn) => {
      try {
        fn();
        return null;
      } catch (erro) {
        return erro.message;
      }
    };
    const rejeicaoDe = async (promessa) => {
      try {
        await promessa;
        return null;
      } catch (erro) {
        return erro.message;
      }
    };
    const casa = (texto, regex) => typeof texto === "string" && regex.test(texto.normalize("NFD").replace(/\p{M}/gu, ""));

    // --- Segunda trava: a lista de codigos liberados ---
    conferir("codigos liberados: lista vazia libera qualquer codigo", mensagemDe(() => exigirCodigoLiberado("100246", [])), null);
    conferir("codigos liberados: o codigo esta na lista, sem diferenciar caixa", mensagemDe(() => exigirCodigoLiberado("ZZ-TESTE", ["zz-teste"])), null);
    conferir("codigos liberados: a lista em maiuscula e o codigo em minuscula tambem passa", mensagemDe(() => exigirCodigoLiberado("zz-teste", ["ZZ-TESTE"])), null);
    conferir("codigos liberados: espaco em volta do codigo nao o tira da lista", mensagemDe(() => exigirCodigoLiberado(" ZZ-TESTE ", ["ZZ-TESTE"])), null);
    const recusa = mensagemDe(() => exigirCodigoLiberado("100246", ["ZZ-TESTE"]));
    conferir("codigos liberados: fora da lista lanca 'nao esta na lista de codigos liberados'", casa(recusa, /nao esta na lista de codigos liberados/), true);
    conferir("codigos liberados: a mensagem diz qual codigo foi recusado", String(recusa).includes("100246"), true);
    conferir(
      "codigos liberados: com varios na lista, so passa quem esta nela",
      ["ZZ-A", "zz-b", "ZZ-C"].map((codigo) => mensagemDe(() => exigirCodigoLiberado(codigo, ["ZZ-A", "ZZ-B"])) === null),
      [true, true, false],
    );
    conferir(
      "codigos liberados: codigo vazio ou ausente nao passa quando ha lista",
      [mensagemDe(() => exigirCodigoLiberado("", ["ZZ-TESTE"])) !== null, mensagemDe(() => exigirCodigoLiberado(undefined, ["ZZ-TESTE"])) !== null],
      [true, true],
    );
    // Uma trava de seguranca nao pode se abrir por descuido: sem lista de verdade, falha alto.
    conferir("codigos liberados: sem lista (undefined) lanca em vez de liberar", casa(mensagemDe(() => exigirCodigoLiberado("100246", undefined)), /lista/), true);

    conferir("BLING_ESCRITA_CODIGOS: separado por virgula, aparado, sem vazios", separarLista(" ZZ-A, zz-b ,,ZZ-C ,"), ["ZZ-A", "zz-b", "ZZ-C"]);
    conferir("BLING_ESCRITA_CODIGOS: ausente ou vazio vira lista vazia", [separarLista(""), separarLista(undefined), separarLista("  , ,")], [[], [], []]);
    conferir(
      "config.travas.blingCodigosLiberados e uma lista de textos",
      Array.isArray(config.travas.blingCodigosLiberados) && config.travas.blingCodigosLiberados.every((codigo) => typeof codigo === "string" && codigo.length > 0),
      true,
    );

    // --- Parametros em lista (Emenda 7) ---
    const base = "https://api.bling.com.br/Api/v3";
    conferir("urlDoBling: valor em lista repete a chave, com o [] no nome", urlDoBling("/estoques/saldos", { "codigos[]": ["a", "b"] }), `${base}/estoques/saldos?codigos%5B%5D=a&codigos%5B%5D=b`);
    conferir("urlDoBling: parametro simples como sempre, na ordem (o importador)", urlDoBling("/produtos", { pagina: 2, limite: 100, criterio: 5 }), `${base}/produtos?pagina=2&limite=100&criterio=5`);
    conferir("urlDoBling: zero e valor, vazio/null/undefined nao vao, nem de dentro da lista", urlDoBling("/produtos", { pagina: 0, a: "", b: null, c: undefined, "codigos[]": ["x", "", null, undefined, "y"] }), `${base}/produtos?pagina=0&codigos%5B%5D=x&codigos%5B%5D=y`);
    conferir("urlDoBling: lista vazia nao deixa a chave nem o '?'", urlDoBling("/produtos", { "codigos[]": [] }), `${base}/produtos`);
    conferir("urlDoBling: sem parametros", [urlDoBling("/depositos"), urlDoBling("/depositos", {})], [`${base}/depositos`, `${base}/depositos`]);
    conferir("urlDoBling: lista e valor simples juntos", urlDoBling("/estoques/saldos", { "codigos[]": ["a"], limite: 100 }), `${base}/estoques/saldos?codigos%5B%5D=a&limite=100`);
    conferir("urlDoBling: o codigo com espaco e barra e escapado", urlDoBling("/produtos", { "codigos[]": ["A B/1"] }), `${base}/produtos?codigos%5B%5D=A+B%2F1`);

    // --- O cliente real: contrato e trava de escrita (SEM rede) ---
    const cliente = clienteBling();
    // O delete entrou em 28/10/2026, para a exclusao do anuncio do ML (registro em /anuncios e vinculo em /produtos/lojas).
    conferir("clienteBling: get, post, put, patch, delete e exigirEscrita, e nada mais", Object.keys(cliente).sort(), ["delete", "exigirEscrita", "get", "patch", "post", "put"]);
    conferir(
      "clienteBling liga cada verbo a blingGet, blingPost, blingPut, blingPatch e blingDelete",
      [cliente.get === blingGet, cliente.post === blingPost, cliente.put === blingPut, cliente.patch === blingPatch, cliente.delete === blingDelete, typeof cliente.exigirEscrita],
      [true, true, true, true, true, "function"],
    );
    // So com a trava desligada: com ela ligada no .env estas chamadas sairiam de verdade, e
    // nenhum teste escreve no Bling. A recusa vem de exigirTravaLiberada, antes do token e da rede.
    if (config.travas.blingEscrita === false) {
      conferir("blingPut com a trava desligada rejeita 'Escrita bloqueada', sem rede", casa(await rejeicaoDe(blingPut("/produtos/1", {})), /Escrita bloqueada/), true);
      conferir("blingPost com a trava desligada rejeita 'Escrita bloqueada', sem rede", casa(await rejeicaoDe(blingPost("/produtos", { nome: "x" })), /Escrita bloqueada/), true);
      conferir("blingPatch com a trava desligada rejeita 'Escrita bloqueada', sem rede", casa(await rejeicaoDe(blingPatch("/produtos/1", { nome: "x" })), /Escrita bloqueada/), true);
      conferir("cliente.put, post e patch passam pela mesma trava", [
        casa(await rejeicaoDe(cliente.put("/contatos/1", {})), /Escrita bloqueada/),
        casa(await rejeicaoDe(cliente.post("/estoques", {})), /Escrita bloqueada/),
        casa(await rejeicaoDe(cliente.patch("/produtos/1", {})), /Escrita bloqueada/),
      ], [true, true, true]);
      conferir("cliente.exigirEscrita com a trava desligada lanca, qualquer que seja o codigo", casa(mensagemDe(() => cliente.exigirEscrita("100246")), /Escrita bloqueada/), true);
    } else {
      console.log("AVISO: BLING_ESCRITA esta ligada no .env, entao o teste da trava de escrita do cliente real foi PULADO (nenhuma escrita e tentada).");
    }

    // --- O Bling falso: o contrato do cliente ---
    const umProduto = (extra = {}) => ({
      id: 111,
      codigo: "ZZ-F-1",
      nome: "Motor falso",
      preco: 80,
      descricaoCurta: "<p>x</p>",
      dimensoes: { largura: 4, altura: 3, profundidade: 9, unidadeMedida: 1 },
      estoque: { minimo: 1, maximo: 5, localizacao: "A1" },
      tributacao: { origem: 0, ncm: "85011019" },
      ...extra,
    });
    const umFornecedorDoBling = (extra = {}) => ({ id: 8001, nome: "Fornecedor Com Documento", numeroDocumento: "12345678000195", tiposContato: [{ descricao: "Fornecedor" }], ...extra });
    const id = (resposta) => resposta.dados.data.id;

    {
      const falso = criarBlingFalso();
      conferir(
        "falso: tem o mesmo contrato do cliente (4 verbos e exigirEscrita) e a lista de chamadas",
        [...Object.keys(cliente)].every((chave) => typeof falso[chave] === "function") && Array.isArray(falso.chamadas),
        true,
      );
      const ler = await falso.get("/depositos");
      conferir("falso: responde no formato do requisitar", [ler.ok, ler.status, typeof ler.duracaoMs, Array.isArray(ler.dados.data)], [true, 200, "number", true]);
    }

    // --- Falso: produtos ---
    {
      const falso = criarBlingFalso({
        produtos: [
          umProduto(),
          umProduto({ id: 112, codigo: "ZZ-F-2", nome: "Outro motor" }),
          umProduto({ id: 113, codigo: "ZZ-F-3", nome: "Motor inativo", situacao: "I" }),
          umProduto({ id: 114, codigo: "ZZ-F-DUP", nome: "Duplicado A" }),
          umProduto({ id: 115, codigo: "zz-f-dup", nome: "Duplicado B" }),
        ],
        saldos: { "ZZ-F-1": 10 },
      });

      const porCaminho = await falso.get("/produtos?codigos[]=ZZ-F-1");
      conferir(
        "falso: GET /produtos?codigos[]= devolve o produto cadastrado por codigo",
        [porCaminho.ok, porCaminho.status, porCaminho.dados.data.map((p) => [p.id, p.codigo, p.nome, p.preco])],
        [true, 200, [[111, "ZZ-F-1", "Motor falso", 80]]],
      );
      conferir("falso: a listagem traz so as chaves da listagem do Bling (sem dimensoes) e o saldo", [
        "dimensoes" in porCaminho.dados.data[0],
        "tributacao" in porCaminho.dados.data[0],
        porCaminho.dados.data[0].estoque,
        porCaminho.dados.data[0].situacao,
      ], [false, false, { saldoVirtualTotal: 10 }, "A"]);
      const porParametro = await falso.get("/produtos", { "codigos[]": ["ZZ-F-1", "ZZ-F-2"] });
      conferir("falso: a mesma busca com a lista em params (a chave repetida)", porParametro.dados.data.map((p) => p.codigo), ["ZZ-F-1", "ZZ-F-2"]);
      const emCaminhoEParams = await falso.get("/produtos?codigos[]=ZZ-F-1", { "codigos[]": ["ZZ-F-2"] });
      conferir("falso: a consulta pode vir metade no caminho e metade em params", emCaminhoEParams.dados.data.map((p) => p.codigo), ["ZZ-F-1", "ZZ-F-2"]);
      const codificado = await falso.get("/produtos?codigos%5B%5D=ZZ-F-1");
      conferir("falso: o [] escapado (como o cliente real o manda) vale igual", codificado.dados.data.map((p) => p.codigo), ["ZZ-F-1"]);
      conferir("falso: codigo sem produto da data vazio, com ok", [(await falso.get("/produtos?codigos[]=NADA")).ok, (await falso.get("/produtos?codigos[]=NADA")).dados.data], [true, []]);
      conferir("falso: o codigo casa sem diferenciar caixa e devolve o codigo como o Bling o guarda", (await falso.get("/produtos?codigos[]=zz-f-1")).dados.data.map((p) => p.codigo), ["ZZ-F-1"]);
      conferir("falso: produto inativo nao aparece na busca por codigo (o criterio padrao e so ativos)", (await falso.get("/produtos?codigos[]=ZZ-F-3")).dados.data, []);
      conferir("falso: dois produtos com o mesmo codigo voltam os dois (o Bling nao impede)", (await falso.get("/produtos?codigos[]=ZZ-F-DUP")).dados.data.map((p) => p.id), [114, 115]);

      const completo = (await falso.get("/produtos/111")).dados.data;
      conferir("falso: GET /produtos/{id} traz o produto inteiro, com os grupos e o saldo no estoque", [
        completo.id, completo.dimensoes, completo.estoque, completo.tributacao, completo.tipo, completo.formato,
      ], [111, { largura: 4, altura: 3, profundidade: 9, unidadeMedida: 1 }, { minimo: 1, maximo: 5, localizacao: "A1", saldoVirtualTotal: 10 }, { origem: 0, ncm: "85011019" }, "P", "S"]);
      // Medido no Bling real em 04/10/2026 (um GET so de leitura, Step 0 da Tarefa 7): id que nao
      // existe da 404 com este corpo, e NAO 200 com `data: []` (esse e o formato de /estoques/saldos).
      const inexistente = await falso.get("/produtos/999999");
      conferir("falso: GET /produtos/{id} de id que nao existe da 404 RESOURCE_NOT_FOUND, como o Bling real", [inexistente.ok, inexistente.status, inexistente.dados], [
        false,
        404,
        {
          error: {
            type: "RESOURCE_NOT_FOUND",
            message: "Não encontrado.",
            description: "O recurso requisitado não foi encontrado. Verifique se o endpoint solicitado está correto ou se o ID informado realmente existe no sistema.",
          },
        },
      ]);

      // O que o chamador recebe e uma copia: mexer nela nao pode mudar o Bling falso.
      completo.nome = "Mudei fora";
      completo.dimensoes.altura = 999;
      const relido = (await falso.get("/produtos/111")).dados.data;
      conferir("falso: a resposta e uma copia (mudar o que veio nao muda o falso)", [relido.nome, relido.dimensoes.altura], ["Motor falso", 3]);
    }

    // --- Falso: PATCH (so os campos informados; cada grupo informado e SUBSTITUIDO) ---
    {
      const falso = criarBlingFalso({ produtos: [umProduto(), umProduto({ id: 112, codigo: "ZZ-F-2" })], saldos: { "ZZ-F-1": 10 } });
      falso.exigirEscrita("ZZ-F-1");
      const patch = await falso.patch("/produtos/111", { preco: 95, dimensoes: { altura: 7 }, estoque: { localizacao: "B2", saldoVirtualTotal: 999 } });
      conferir("falso: PATCH responde 200", [patch.ok, patch.status], [true, 200]);
      const depois = (await falso.get("/produtos/111")).dados.data;
      conferir("falso: PATCH muda so o campo informado da raiz", [depois.preco, depois.nome, depois.descricaoCurta, depois.codigo], [95, "Motor falso", "<p>x</p>", "ZZ-F-1"]);
      // Nao esta confirmado na API que o Bling real substitui o grupo (a Tarefa 12 mede isso no
      // produto de teste); o falso assume que sim, o pior caso para quem envia so parte do grupo.
      conferir("falso: PATCH substitui o grupo informado por inteiro (dimensoes ficou so com a altura)", depois.dimensoes, { altura: 7 });
      conferir("falso: PATCH no estoque troca o grupo e nao mexe no saldo, que e somente-leitura", [depois.estoque, falso.saldo("ZZ-F-1")], [{ localizacao: "B2", saldoVirtualTotal: 10 }, 10]);
      conferir("falso: grupo que nao veio no PATCH fica como estava", depois.tributacao, { origem: 0, ncm: "85011019" });
      conferir("falso: o outro produto nao foi tocado", (await falso.get("/produtos/112")).dados.data.preco, 80);
      await falso.patch("/produtos/111", { id: 5, fornecedor: { id: 1 }, imagemURL: "x" });
      const somenteLeitura = (await falso.get("/produtos/111")).dados.data;
      conferir("falso: PATCH nao troca o id nem grava fornecedor e imagemURL (somente-leitura)", [somenteLeitura.id, "fornecedor" in somenteLeitura, "imagemURL" in somenteLeitura], [111, false, false]);
      const naoHa = await falso.patch("/produtos/999999", { preco: 1 });
      conferir("falso: PATCH em id que nao existe da 404", [naoHa.ok, naoHa.status, naoHa.dados.error.type], [false, 404, "RESOURCE_NOT_FOUND"]);
    }

    // --- Falso: POST /produtos ---
    {
      const falso = criarBlingFalso();
      falso.exigirEscrita("ZZ-F-9");
      const criado = await falso.post("/produtos", { nome: "Novo", codigo: "ZZ-F-9", tipo: "P", formato: "S", situacao: "A", preco: 10, estoque: { minimo: 2, saldoVirtualTotal: 77 } });
      conferir("falso: POST /produtos devolve 201 e data.id", [criado.ok, criado.status, typeof id(criado)], [true, 201, "number"]);
      const achados = (await falso.get("/produtos?codigos[]=ZZ-F-9")).dados.data;
      conferir("falso: o produto criado passa a ser achado pelo codigo, com o mesmo id", achados.map((p) => [p.id, p.nome, p.preco]), [[id(criado), "Novo", 10]]);
      conferir("falso: o saldo nao entra pelo POST (somente-leitura): nasce em 0", [falso.saldo("ZZ-F-9"), (await falso.get(`/produtos/${id(criado)}`)).dados.data.estoque], [0, { minimo: 2, saldoVirtualTotal: 0 }]);
      const outro = await falso.post("/produtos", { nome: "Outro", codigo: "ZZ-F-10", tipo: "P", formato: "S", situacao: "A" });
      conferir("falso: cada produto criado tem um id novo", id(outro) !== id(criado), true);
      const semNome = await falso.post("/produtos", { codigo: "ZZ-F-11", tipo: "P", formato: "S", situacao: "A" });
      conferir(
        "falso: POST sem nome da 400 VALIDATION_ERROR e aponta o campo",
        [semNome.ok, semNome.status, semNome.dados.error.type, semNome.dados.error.fields.map((f) => f.element)],
        [false, 400, "VALIDATION_ERROR", ["nome"]],
      );
      conferir("falso: o POST recusado nao criou nada", (await falso.get("/produtos?codigos[]=ZZ-F-11")).dados.data, []);
    }

    // --- Falso: fornecedores do produto ---
    {
      const falso = criarBlingFalso({ produtos: [umProduto()], contatos: [umFornecedorDoBling()] });
      falso.exigirEscrita("ZZ-F-1");
      conferir("falso: produto sem vinculo de fornecedor tem data vazio", (await falso.get("/produtos/fornecedores", { idProduto: 111 })).dados.data, []);
      const vinculo = await falso.post("/produtos/fornecedores", { descricao: "https://exemplo.com/a", codigo: "F1", precoCusto: 5.9, padrao: true, produto: { id: 111 }, fornecedor: { id: 8001 } });
      conferir("falso: POST /produtos/fornecedores devolve 201 e data.id", [vinculo.ok, vinculo.status, typeof id(vinculo)], [true, 201, "number"]);
      const lista = (await falso.get("/produtos/fornecedores?idProduto=111")).dados.data;
      conferir(
        "falso: o vinculo volta no formato do relatorio (idProduto no caminho)",
        lista.map((v) => [v.id, v.descricao, v.codigo, v.precoCusto, v.padrao, v.produto.id, v.fornecedor.id]),
        [[id(vinculo), "https://exemplo.com/a", "F1", 5.9, true, 111, 8001]],
      );
      conferir("falso: e tambem com idProduto em params (numero ou texto)", [
        (await falso.get("/produtos/fornecedores", { idProduto: "111" })).dados.data.length,
        (await falso.get("/produtos/fornecedores", { idProduto: 222 })).dados.data.length,
      ], [1, 0]);

      const atualizado = await falso.put(`/produtos/fornecedores/${id(vinculo)}`, { descricao: "https://exemplo.com/b", codigo: "F2", precoCusto: 7, padrao: true, produto: { id: 111 }, fornecedor: { id: 8001 } });
      conferir("falso: PUT /produtos/fornecedores/{id} responde 200", [atualizado.ok, atualizado.status], [true, 200]);
      const depois = (await falso.get("/produtos/fornecedores", { idProduto: 111 })).dados.data;
      conferir("falso: o PUT atualiza o MESMO vinculo (nao cria outro)", depois.map((v) => [v.id, v.codigo, v.precoCusto, v.descricao]), [[id(vinculo), "F2", 7, "https://exemplo.com/b"]]);

      const semFornecedor = await falso.post("/produtos/fornecedores", { produto: { id: 111 } });
      conferir("falso: POST de vinculo sem fornecedor.id da 400", [semFornecedor.ok, semFornecedor.status, semFornecedor.dados.error.type], [false, 400, "VALIDATION_ERROR"]);
      const contatoInexistente = await falso.post("/produtos/fornecedores", { produto: { id: 111 }, fornecedor: { id: 424242 } });
      conferir("falso: POST de vinculo com um contato que nao existe da 400", [contatoInexistente.ok, contatoInexistente.status], [false, 400]);
      const produtoInexistente = await falso.post("/produtos/fornecedores", { produto: { id: 999999 }, fornecedor: { id: 8001 } });
      conferir("falso: POST de vinculo de um produto que nao existe da 400", [produtoInexistente.ok, produtoInexistente.status], [false, 400]);
      const putSemProduto = await falso.put(`/produtos/fornecedores/${id(vinculo)}`, { codigo: "F3" });
      conferir("falso: PUT de vinculo sem produto.id da 400 (e o unico obrigatorio da documentacao)", [putSemProduto.ok, putSemProduto.status], [false, 400]);
      conferir("falso: PUT em vinculo que nao existe da 404", (await falso.put("/produtos/fornecedores/999999", { produto: { id: 111 } })).status, 404);
      const comVinculoPronto = criarBlingFalso({
        produtos: [umProduto()],
        contatos: [umFornecedorDoBling()],
        vinculos: [{ id: 9001, descricao: "d", codigo: "C", precoCusto: 3, padrao: true, produto: { id: 111 }, fornecedor: { id: 8001 } }],
      });
      conferir("falso: a opcao vinculos ja nasce com o vinculo", (await comVinculoPronto.get("/produtos/fornecedores", { idProduto: 111 })).dados.data.map((v) => [v.id, v.codigo]), [[9001, "C"]]);
    }

    // --- Falso: contatos ---
    {
      const falso = criarBlingFalso({
        contatos: [
          umFornecedorDoBling(),
          { id: 8002, nome: "Eletrônica São João", tiposContato: [{ descricao: "Fornecedor" }] },
          { id: 8003, nome: "Eletronica Sao Joao", tiposContato: [{ descricao: "Cliente" }] },
        ],
      });
      falso.exigirEscrita("ZZ-F-1");
      const idFornecedor = falso.idDoTipoDeContato("Fornecedor");

      conferir("falso: GET /contatos?numeroDocumento= acha pelos 14 digitos", (await falso.get("/contatos?numeroDocumento=12345678000195")).dados.data.map((c) => c.id), [8001]);
      conferir("falso: o mesmo em params", (await falso.get("/contatos", { numeroDocumento: "12345678000195" })).dados.data.map((c) => c.id), [8001]);
      conferir("falso: com a pontuacao do CNPJ NAO acha (o Bling guarda so os digitos)", (await falso.get("/contatos", { numeroDocumento: "12.345.678/0001-95" })).dados.data, []);
      conferir("falso: documento que ninguem tem da lista vazia", (await falso.get("/contatos?numeroDocumento=99999999999999")).dados.data, []);
      conferir("falso: numeroDocumento vazio nao filtra (o cliente real nem manda o parametro)", (await falso.get("/contatos", { numeroDocumento: "" })).dados.data.length, 3);
      conferir(
        "falso: pesquisa= acha pelo nome sem diferenciar caixa e acento (e por parte do nome)",
        [(await falso.get("/contatos", { pesquisa: "eletronica sao joao" })).dados.data.map((c) => c.id), (await falso.get("/contatos?pesquisa=JOAO")).dados.data.map((c) => c.id), (await falso.get("/contatos", { pesquisa: "com documento" })).dados.data.map((c) => c.id)],
        [[8002, 8003], [8002, 8003], [8001]],
      );
      conferir("falso: a listagem de contatos NAO traz tiposContato (so o GET por id traz)", Object.keys((await falso.get("/contatos", { pesquisa: "joao" })).dados.data[0]).sort(), ["celular", "codigo", "id", "nome", "numeroDocumento", "situacao", "telefone"]);
      conferir("falso: idTipoContato filtra pelo tipo", (await falso.get("/contatos", { pesquisa: "joao", idTipoContato: idFornecedor })).dados.data.map((c) => c.id), [8002]);

      const porId = (await falso.get("/contatos/8002")).dados.data;
      conferir("falso: GET /contatos/{id} traz tiposContato com id e descricao", [porId.id, porId.tiposContato], [8002, [{ id: idFornecedor, descricao: "Fornecedor" }]]);
      const tipos = (await falso.get("/contatos/tipos")).dados.data;
      conferir("falso: GET /contatos/tipos traz os 7 tipos da conta, cada um com id e descricao", [tipos.length, tipos.map((t) => t.descricao).includes("Fornecedor"), new Set(tipos.map((t) => t.id)).size, tipos.every((t) => typeof t.id === "number")], [7, true, 7, true]);
      const semContato = await falso.get("/contatos/999999");
      conferir("falso: GET /contatos/{id} de id que nao existe da 404", [semContato.ok, semContato.status], [false, 404]);
      conferir("falso: idDoTipoDeContato de um tipo que nao existe lanca", casa(mensagemDe(() => falso.idDoTipoDeContato("Inventado")), /Inventado/), true);

      const novo = await falso.post("/contatos", { nome: "Fornecedor Novo", situacao: "A", tipo: "J", numeroDocumento: "11222333000181", tiposContato: [{ id: idFornecedor }] });
      conferir("falso: POST /contatos devolve 201 e data.id", [novo.ok, novo.status, typeof id(novo)], [true, 201, "number"]);
      conferir("falso: o contato criado e achado pelo documento e traz o tipo Fornecedor", [
        (await falso.get("/contatos", { numeroDocumento: "11222333000181" })).dados.data.map((c) => c.id),
        (await falso.get(`/contatos/${id(novo)}`)).dados.data.tiposContato,
      ], [[id(novo)], [{ id: idFornecedor, descricao: "Fornecedor" }]]);
      const tipoFixo = await falso.post("/contatos", { nome: "Com id fixo", situacao: "A", tipo: "J", tiposContato: [{ id: 999 }] });
      conferir("falso: POST com tipo de contato de id que a conta nao tem da 400 (o id nunca e fixo)", [tipoFixo.ok, tipoFixo.status, tipoFixo.dados.error.type], [false, 400, "VALIDATION_ERROR"]);
      const semNome = await falso.post("/contatos", { situacao: "A", tipo: "J" });
      conferir("falso: POST de contato sem nome da 400", [semNome.ok, semNome.status, semNome.dados.error.fields.map((f) => f.element)], [false, 400, ["nome"]]);

      const renomeado = await falso.put("/contatos/8001", { nome: "Renomeado" });
      conferir("falso: PUT /contatos/{id} atualiza o contato", [renomeado.ok, renomeado.status, (await falso.get("/contatos/8001")).dados.data.nome], [true, 200, "Renomeado"]);
      const putContato = await falso.put("/contatos/8003", { numeroDocumento: "11111111000191" });
      conferir("falso: PUT /contatos/{id} grava o documento e a busca o acha", [putContato.status, (await falso.get("/contatos", { numeroDocumento: "11111111000191" })).dados.data.map((c) => c.id)], [200, [8003]]);
      conferir("falso: PUT em contato que nao existe da 404", (await falso.put("/contatos/999999", { nome: "x" })).status, 404);
      const tiposProprios = criarBlingFalso({ tiposDeContato: [{ id: 5, descricao: "Fornecedor" }, { id: 6, descricao: "Cliente" }], contatos: [{ id: 1, nome: "A", tiposContato: [{ descricao: "Cliente" }] }] });
      conferir("falso: tiposDeContato proprios valem, e o contato resolve o tipo pela descricao", [(await tiposProprios.get("/contatos/tipos")).dados.data, (await tiposProprios.get("/contatos/1")).dados.data.tiposContato], [[{ id: 5, descricao: "Fornecedor" }, { id: 6, descricao: "Cliente" }], [{ id: 6, descricao: "Cliente" }]]);
    }

    // --- Falso: depositos ---
    {
      const padrao = (await criarBlingFalso().get("/depositos")).dados.data;
      conferir("falso: os depositos da conta (Fisico padrao e Virtual) e exatamente um padrao", [padrao.map((d) => [d.descricao, d.padrao, d.desconsiderarSaldo]), padrao.filter((d) => d.padrao).length], [[["Fisico", true, false], ["Virtual", false, true]], 1]);
      conferir("falso: cada deposito tem id e situacao 1 (ativo)", padrao.every((d) => typeof d.id === "number" && d.situacao === 1), true);
      const proprios = [{ id: 1, descricao: "A", situacao: 1, padrao: false, desconsiderarSaldo: false }, { id: 2, descricao: "B", situacao: 1, padrao: false, desconsiderarSaldo: false }];
      conferir("falso: depositos proprios valem (dois sem padrao)", (await criarBlingFalso({ depositos: proprios }).get("/depositos")).dados.data.map((d) => [d.id, d.padrao]), [[1, false], [2, false]]);
    }

    // --- Falso: saldos e lancamentos de estoque ---
    {
      const falso = criarBlingFalso({
        produtos: [umProduto(), umProduto({ id: 112, codigo: "ZZ-F-2" }), umProduto({ id: 113, codigo: "ZZ-F-3", situacao: "I" })],
        saldos: { "ZZ-F-1": 10, "ZZ-F-2": { virtual: -8, fisico: 0 }, "ZZ-F-3": 4 },
      });
      falso.exigirEscrita("ZZ-F-1");
      const lido = await falso.get("/estoques/saldos", { "codigos[]": ["ZZ-F-1", "ZZ-F-2", "ZZ-F-INEXISTENTE"] });
      conferir(
        "falso: GET /estoques/saldos?codigos[]= devolve produto, saldos e depositos; codigo que nao existe e ignorado",
        [lido.ok, lido.status, lido.dados.data.map((s) => [s.produto.id, s.produto.codigo, s.saldoFisicoTotal, s.saldoVirtualTotal])],
        [true, 200, [[111, "ZZ-F-1", 10, 10], [112, "ZZ-F-2", 0, -8]]],
      );
      conferir("falso: cada saldo traz os depositos com id, fisico e virtual", Object.keys(lido.dados.data[0].depositos[0]).sort(), ["id", "saldoFisico", "saldoVirtual"]);
      conferir("falso: saldo negativo (virtual, com reservas) volta negativo", lido.dados.data[1].saldoVirtualTotal, -8);
      conferir("falso: a busca por saldo tambem aceita a consulta no caminho, com o [] escapado", (await falso.get("/estoques/saldos?codigos%5B%5D=ZZ-F-1&codigos%5B%5D=ZZ-F-2")).dados.data.map((s) => s.produto.codigo), ["ZZ-F-1", "ZZ-F-2"]);
      conferir("falso: o saldo casa o codigo sem diferenciar caixa e devolve o codigo como o Bling o guarda", (await falso.get("/estoques/saldos", { "codigos[]": ["zz-f-1"] })).dados.data.map((s) => s.produto.codigo), ["ZZ-F-1"]);

      const nenhum = await falso.get("/estoques/saldos", { "codigos[]": ["NADA", "NEM-ISSO"] });
      conferir(
        "falso: lote em que NENHUM codigo resolve da HTTP 400 VALIDATION_ERROR (nao lista vazia)",
        [nenhum.ok, nenhum.status, nenhum.dados.error.type, typeof nenhum.dados.error.message, typeof nenhum.dados.error.description],
        [false, 400, "VALIDATION_ERROR", "string", "string"],
      );
      conferir("falso: produto inativo nao resolve por codigos[] (cai no 400)", (await falso.get("/estoques/saldos", { "codigos[]": ["ZZ-F-3"] })).status, 400);
      conferir("falso: idsProdutos[] resolve o inativo", (await falso.get("/estoques/saldos", { "idsProdutos[]": [113] })).dados.data.map((s) => [s.produto.codigo, s.saldoVirtualTotal]), [["ZZ-F-3", 4]]);
      const idInexistente = await falso.get("/estoques/saldos", { "idsProdutos[]": [999999] });
      conferir("falso: idsProdutos[] de id que nao existe da data vazio (200)", [idInexistente.ok, idInexistente.dados.data], [true, []]);
      conferir("falso: saldos sem codigos[] nem idsProdutos[] da 400", (await falso.get("/estoques/saldos")).status, 400);

      // O limite real e o tamanho da URL (6 mil passa, 9 mil da 414): o falso recusa passando de 8 mil.
      const curtos = Array.from({ length: 100 }, (_, i) => `ZZ-${String(i).padStart(3, "0")}`);
      conferir("falso: um lote de 100 codigos cabe na URL", (await falso.get("/estoques/saldos", { "codigos[]": curtos })).status !== 414, true);
      const longos = Array.from({ length: 300 }, (_, i) => `ZZ-CODIGO-COMPRIDO-${String(i).padStart(4, "0")}`);
      const tooLong = await falso.get("/estoques/saldos", { "codigos[]": longos });
      conferir("falso: URL longa demais da 414, como o Bling", [tooLong.ok, tooLong.status], [false, 414]);

      // POST /estoques: E soma, S tira, B define, no saldo virtual do produto.
      const deposito = (await falso.get("/depositos")).dados.data.find((d) => d.padrao).id;
      const lancar = (corpo) => falso.post("/estoques", { produto: { id: 111 }, deposito: { id: deposito }, ...corpo });
      const entrada = await lancar({ operacao: "E", quantidade: 3 });
      conferir("falso: POST /estoques devolve 201 e data.id do lancamento", [entrada.ok, entrada.status, typeof id(entrada)], [true, 201, "number"]);
      conferir("falso: a entrada soma ao saldo (10 + 3)", falso.saldo("ZZ-F-1"), 13);
      await lancar({ operacao: "S", quantidade: 1 });
      conferir("falso: a saida tira do saldo (13 - 1)", falso.saldo("ZZ-F-1"), 12);
      await lancar({ operacao: "B", quantidade: 5 });
      conferir("falso: o balanco define o saldo (5)", falso.saldo("ZZ-F-1"), 5);
      conferir("falso: o saldo novo aparece no GET de saldos (fisico e virtual andam juntos) e no produto", [
        (await falso.get("/estoques/saldos", { "codigos[]": ["ZZ-F-1"] })).dados.data.map((s) => [s.saldoFisicoTotal, s.saldoVirtualTotal]),
        (await falso.get("/produtos/111")).dados.data.estoque.saldoVirtualTotal,
        (await falso.get("/produtos", { "codigos[]": ["ZZ-F-1"] })).dados.data[0].estoque.saldoVirtualTotal,
      ], [[[5, 5]], 5, 5]);
      await lancar({ operacao: "S", quantidade: 20 });
      conferir("falso: o virtual pode ficar negativo (reservas): saida maior que o saldo e aceita", falso.saldo("ZZ-F-1"), -15);
      await lancar({ operacao: "B", quantidade: 0 });
      conferir("falso: balanco 0 zera", falso.saldo("ZZ-F-1"), 0);
      conferir("falso: o falso guarda os lancamentos, na ordem", falso.estado.lancamentos.map((l) => [l.operacao, l.quantidade]), [["E", 3], ["S", 1], ["B", 5], ["S", 20], ["B", 0]]);
      conferir("falso: a observacao e o resto do corpo vao junto", (await lancar({ operacao: "E", quantidade: 1, observacoes: "ajuste do Rise" })).status === 201 && falso.estado.lancamentos.at(-1).observacoes === "ajuste do Rise", true);
      conferir("falso: lancamento em um produto muda so o saldo dele", falso.saldo("ZZ-F-2"), -8);

      const invalidos = [
        ["operacao desconhecida", { operacao: "X", quantidade: 1 }],
        ["sem operacao", { quantidade: 1 }],
        ["sem quantidade", { operacao: "E" }],
        ["quantidade negativa", { operacao: "E", quantidade: -1 }],
        ["quantidade que nao e numero", { operacao: "E", quantidade: "abc" }],
        ["produto que nao existe", { operacao: "E", quantidade: 1, produto: { id: 999999 } }],
        ["deposito que nao existe", { operacao: "E", quantidade: 1, deposito: { id: 999999 } }],
      ];
      const antes = falso.estado.lancamentos.length;
      const respostas = [];
      for (const [, extra] of invalidos) respostas.push(await lancar(extra));
      conferir("falso: lancamento invalido da 400 VALIDATION_ERROR", respostas.map((r) => [r.ok, r.status, r.dados.error.type]), invalidos.map(() => [false, 400, "VALIDATION_ERROR"]));
      conferir("falso: o lancamento recusado nao mexe no saldo nem entra na lista", [falso.saldo("ZZ-F-1"), falso.estado.lancamentos.length], [1, antes]);
    }

    // --- Falso: o balanco define o saldo FISICO do deposito; o virtual e a contagem menos as reservas ---
    // Investigacao da Tarefa 1, §4.3 e B5: "um balanco de 12 deixa o fisico em 12 e o virtual em
    // 12 - reservas". As reservas (fisico - virtual) ficam constantes. Entrada e saida mexem nos
    // dois saldos do mesmo tanto.
    {
      const falso = criarBlingFalso({
        produtos: [umProduto({ id: 211, codigo: "ZZ-F-R1" }), umProduto({ id: 212, codigo: "ZZ-F-R2" }), umProduto({ id: 213, codigo: "ZZ-F-R3" })],
        // R1 = o 100114 do relatorio (fisico 0, virtual -8: reserva 8); R2 = o 100246 (fisico 56,
        // virtual 29: reserva 27); R3 = sem reserva (um numero so: virtual igual ao fisico).
        saldos: { "ZZ-F-R1": { virtual: -8, fisico: 0 }, "ZZ-F-R2": { virtual: 29, fisico: 56 }, "ZZ-F-R3": 10 },
      });
      falso.exigirEscrita("ZZ-F-R1");
      const deposito = (await falso.get("/depositos")).dados.data.find((d) => d.padrao).id;
      const lancar = (produtoId, operacao, quantidade) => falso.post("/estoques", { produto: { id: produtoId }, deposito: { id: deposito }, operacao, quantidade });
      // [fisico, virtual] pelo GET de saldos, e os dois do deposito conferidos junto.
      const saldos = async (codigo) => {
        const item = (await falso.get("/estoques/saldos", { "codigos[]": [codigo] })).dados.data[0];
        const noDeposito = item.depositos[0];
        return [item.saldoFisicoTotal, item.saldoVirtualTotal, noDeposito.saldoFisico === item.saldoFisicoTotal && noDeposito.saldoVirtual === item.saldoVirtualTotal];
      };

      conferir("balanco com reserva: ponto de partida do 100114 (fisico 0, virtual -8)", await saldos("ZZ-F-R1"), [0, -8, true]);
      await lancar(211, "B", 5);
      conferir("balanco 5 no 100114: o FISICO vira 5 e o virtual -3 (5 - 8 de reservas), nao 5", await saldos("ZZ-F-R1"), [5, -3, true]);
      conferir("balanco: falso.saldo() e o virtual (-3)", falso.saldo("ZZ-F-R1"), -3);
      conferir("balanco: o virtual tambem sai no produto (GET /produtos/{id})", (await falso.get("/produtos/211")).dados.data.estoque.saldoVirtualTotal, -3);

      conferir("balanco com reserva: ponto de partida do 100246 (fisico 56, virtual 29)", await saldos("ZZ-F-R2"), [56, 29, true]);
      await lancar(212, "E", 3);
      conferir("entrada com reserva soma nos dois (56 + 3, 29 + 3)", await saldos("ZZ-F-R2"), [59, 32, true]);
      await lancar(212, "S", 1);
      conferir("saida com reserva tira dos dois (59 - 1, 32 - 1)", await saldos("ZZ-F-R2"), [58, 31, true]);
      await lancar(212, "B", 40);
      conferir("balanco 40 no 100246: fisico 40 e virtual 13 (40 - 27 de reservas)", await saldos("ZZ-F-R2"), [40, 13, true]);
      await lancar(212, "B", 0);
      conferir("balanco 0 com reserva: fisico 0 e virtual -27 (zerar a contagem nao apaga as reservas)", await saldos("ZZ-F-R2"), [0, -27, true]);
      await lancar(212, "E", 30);
      conferir("e uma entrada depois dele segue a mesma reserva (0 + 30, -27 + 30)", await saldos("ZZ-F-R2"), [30, 3, true]);

      await lancar(211, "E", 2);
      await lancar(211, "S", 10);
      conferir("100114: entrada 2 e saida 10 depois do balanco (5 -> 7 -> -3 de fisico; -3 -> -1 -> -11 de virtual)", await saldos("ZZ-F-R1"), [-3, -11, true]);

      await lancar(213, "B", 7);
      conferir("sem reserva (fisico igual ao virtual) o balanco define os dois", await saldos("ZZ-F-R3"), [7, 7, true]);
      await lancar(213, "E", 2);
      await lancar(213, "S", 4);
      conferir("sem reserva: entrada e saida mantem os dois iguais", await saldos("ZZ-F-R3"), [5, 5, true]);
    }

    // --- Falso: falhas simuladas ---
    {
      const falso = criarBlingFalso({
        produtos: [umProduto(), umProduto({ id: 112, codigo: "ZZ-F-2" })],
        falhas: [{ metodo: "PATCH", caminho: "/produtos/111", status: 400, mensagem: "Preço invalido" }],
      });
      falso.exigirEscrita("ZZ-F-1");
      const falhou = await falso.patch("/produtos/111", { preco: 1 });
      conferir("falha: devolve ok false, o status e a mensagem em error.description", [falhou.ok, falhou.status, falhou.dados], [false, 400, { error: { description: "Preço invalido" } }]);
      conferir("falha: a chamada que falhou nao muda nada", (await falso.get("/produtos/111")).dados.data.preco, 80);
      conferir("falha: outro metodo no mesmo caminho nao falha (GET acima)", (await falso.get("/produtos/111")).ok, true);
      conferir("falha: outro caminho nao falha", (await falso.patch("/produtos/112", { preco: 5 })).ok, true);
      conferir("falha: a chamada que falhou fica registrada em chamadas", falso.chamadas.map((c) => `${c.metodo} ${c.caminho}`).slice(0, 3), ["exigirEscrita ZZ-F-1", "PATCH /produtos/111", "GET /produtos/111"]);

      const porPrefixo = criarBlingFalso({
        produtos: [umProduto()],
        falhas: [{ metodo: "post", caminho: "/estoques", status: 500, mensagem: "Falha do Bling" }],
      });
      porPrefixo.exigirEscrita("ZZ-F-1");
      const deposito = (await porPrefixo.get("/depositos")).dados.data.find((d) => d.padrao).id;
      const post = await porPrefixo.post("/estoques", { produto: { id: 111 }, deposito: { id: deposito }, operacao: "E", quantidade: 1 });
      conferir("falha: casa por prefixo do caminho e por metodo sem diferenciar caixa", [post.ok, post.status, post.dados.error.description], [false, 500, "Falha do Bling"]);
      conferir("falha: o GET de /estoques/saldos nao e do metodo da falha", (await porPrefixo.get("/estoques/saldos", { "codigos[]": ["ZZ-F-1"] })).ok, true);

      // Os envios de estoque falham no segundo lancamento: depois=1 deixa passar o primeiro, vezes=1 so falha uma vez.
      const noSegundo = criarBlingFalso({
        produtos: [umProduto()],
        saldos: { "ZZ-F-1": 0 },
        falhas: [{ metodo: "POST", caminho: "/estoques", status: 400, mensagem: "Saldo insuficiente", depois: 1, vezes: 1 }],
      });
      noSegundo.exigirEscrita("ZZ-F-1");
      const idDoDeposito = (await noSegundo.get("/depositos")).dados.data.find((d) => d.padrao).id;
      const lancamento = (quantidade) => noSegundo.post("/estoques", { produto: { id: 111 }, deposito: { id: idDoDeposito }, operacao: "E", quantidade });
      const tres = [await lancamento(1), await lancamento(1), await lancamento(1)];
      conferir("falha: depois=1 e vezes=1 falha so a segunda chamada", tres.map((r) => r.ok), [true, false, true]);
      conferir("falha: a que falhou nao somou (so as outras duas)", noSegundo.saldo("ZZ-F-1"), 2);
      const sempre = criarBlingFalso({ falhas: [{ metodo: "GET", caminho: "/depositos", status: 429, mensagem: "Muitas chamadas" }] });
      conferir("falha: sem vezes falha todas as chamadas", [(await sempre.get("/depositos")).status, (await sempre.get("/depositos")).status], [429, 429]);
      conferir("falha: sem status vira 400, sem mensagem tem um texto", (await criarBlingFalso({ falhas: [{ metodo: "GET", caminho: "/depositos" }] }).get("/depositos")).dados.error.description.length > 0, true);
    }

    // --- Falso: registro das chamadas, exigirEscrita e o que nao e suportado ---
    {
      const falso = criarBlingFalso({ produtos: [umProduto()] });
      const corpo = { preco: 95, dimensoes: { altura: 7 } };
      await falso.get("/produtos", { "codigos[]": ["ZZ-F-1"] });
      falso.exigirEscrita("ZZ-F-1");
      await falso.patch("/produtos/111", corpo);
      await falso.get("/depositos");
      // exigirEscrita entra em `chamadas` (caminho = o codigo) para o teste afirmar a ordem: a
      // trava tem que vir ANTES do primeiro patch, post ou put.
      conferir("chamadas: metodo, caminho e corpo, na ordem de chegada (GET leva os params no corpo; exigirEscrita leva o codigo)", falso.chamadas, [
        { metodo: "GET", caminho: "/produtos", corpo: { "codigos[]": ["ZZ-F-1"] } },
        { metodo: "exigirEscrita", caminho: "ZZ-F-1" },
        { metodo: "PATCH", caminho: "/produtos/111", corpo: { preco: 95, dimensoes: { altura: 7 } } },
        { metodo: "GET", caminho: "/depositos" },
      ]);
      corpo.preco = 1;
      corpo.dimensoes.altura = 1;
      conferir("chamadas: guarda uma copia do corpo (mudar o objeto depois nao muda o registro)", falso.chamadas[2].corpo, { preco: 95, dimensoes: { altura: 7 } });
      conferir(
        "consultaDaChamada: junta a consulta do caminho com a dos params, tudo em lista de textos",
        consultaDaChamada({ caminho: "/estoques/saldos?codigos[]=a&codigos%5B%5D=b", corpo: { "codigos[]": ["c"], pagina: 1, vazio: "" } }),
        { "codigos[]": ["a", "b", "c"], pagina: ["1"] },
      );
      conferir("consultaDaChamada: o falso a oferece pronta", falso.consulta === consultaDaChamada, true);

      conferir("exigirEscrita do falso nao devolve nada e anota cada codigo", [falso.exigirEscrita("100246"), falso.exigirEscrita("ZZ-F-1"), falso.escritasExigidas], [undefined, undefined, ["ZZ-F-1", "100246", "ZZ-F-1"]]);

      const restrito = criarBlingFalso({ codigosLiberados: ["ZZ-OK"], produtos: [umProduto()] });
      conferir(
        "exigirEscrita com codigosLiberados recusa o que nao esta na lista, como o cliente real",
        casa(mensagemDe(() => restrito.exigirEscrita("100246")), /nao esta na lista de codigos liberados/),
        true,
      );
      // A recusa nao e uma chamada que aconteceu (`chamadas.length === 0` e o que a Tarefa 8 afirma
      // para "codigo fora da lista"), mas fica em escritasExigidas, e nao libera a escrita.
      conferir(
        "exigirEscrita recusado: nao entra em chamadas, fica em escritasExigidas e NAO libera a escrita",
        [restrito.chamadas.length, restrito.escritasExigidas, casa(await rejeicaoDe(restrito.patch("/produtos/111", { preco: 1 })), /exigirEscrita/)],
        [0, ["100246"], true],
      );
      conferir("exigirEscrita com o codigo da lista (outra caixa) passa e libera a escrita", [mensagemDe(() => restrito.exigirEscrita("zz-ok")), (await restrito.patch("/produtos/111", { preco: 1 })).ok], [null, true]);

      // `/pedidos/vendas` deixou de servir de exemplo em 04/11/2026: o falso passou a conhece-lo (Pedidos de venda).
      conferir("falso: endpoint que ele nao conhece rejeita com 'nao suportado' (erro de teste, nao do Bling)", casa(await rejeicaoDe(falso.get("/contas/pagar")), /nao suportado/), true);
      conferir("falso: GET /produtos?codigo= (nao documentado, Emenda 8) e recusado: o certo e codigos[]", casa(await rejeicaoDe(falso.get("/produtos?codigo=ZZ-F-1")), /codigos\[\]/), true);
      conferir("falso: listagem de produtos sem codigos[] tambem", casa(await rejeicaoDe(falso.get("/produtos", { pagina: 1, limite: 100 })), /codigos\[\]/), true);
      conferir("falso: verbo que o endpoint nao tem (PUT /depositos) tambem e recusado", casa(await rejeicaoDe(falso.put("/depositos", {})), /nao suportado/), true);

      conferir("falso: produto(id) e produto(codigo) devolvem o produto como o GET o devolveria", [falso.produto(111).nome, falso.produto("ZZ-F-1").id, falso.produto("NADA"), falso.produto(5)], ["Motor falso", 111, null, null]);
    }

    // --- Falso: escrever sem exigirEscrita antes e erro de teste ---
    // A segunda trava (a lista de codigos liberados) so vale se quem escreve lembrar de chamar
    // `cliente.exigirEscrita(sku)` antes. Com o falso padrao, post, put e patch sem ela lancam.
    {
      const padrao = criarBlingFalso({ produtos: [umProduto()], contatos: [umFornecedorDoBling()] });
      const recusas = [
        await rejeicaoDe(padrao.post("/estoques", { produto: { id: 111 } })),
        await rejeicaoDe(padrao.put("/contatos/8001", { nome: "x" })),
        await rejeicaoDe(padrao.patch("/produtos/111", { preco: 1 })),
      ];
      conferir("exigirEscrita obrigatorio: post, put e patch sem exigirEscrita antes lancam", recusas.map((mensagem) => casa(mensagem, /exigirEscrita/)), [true, true, true]);
      conferir("a mensagem diz qual escrita foi barrada", [casa(recusas[0], /POST \/estoques/), casa(recusas[1], /PUT \/contatos\/8001/), casa(recusas[2], /PATCH \/produtos\/111/)], [true, true, true]);
      conferir("a escrita barrada nao muda nada nem entra em chamadas", [padrao.chamadas.length, padrao.produto(111).preco, padrao.estado.contatos.get(8001).nome], [0, 80, "Fornecedor Com Documento"]);
      conferir("a leitura nao precisa de exigirEscrita", [(await padrao.get("/depositos")).ok, (await padrao.get("/produtos", { "codigos[]": ["ZZ-F-1"] })).ok], [true, true]);

      padrao.exigirEscrita("ZZ-F-1");
      const aposEscrita = [(await padrao.patch("/produtos/111", { preco: 1 })).ok, (await padrao.put("/contatos/8001", { nome: "x" })).ok, (await padrao.post("/produtos", { nome: "N", tipo: "P", formato: "S", situacao: "A" })).ok];
      conferir("depois de exigirEscrita(codigo) o patch, o put e o post passam", aposEscrita, [true, true, true]);
      conferir("exigirEscrita fica em chamadas, no lugar certo: antes do primeiro patch, put ou post", padrao.chamadas.map((chamada) => chamada.metodo), ["GET", "GET", "exigirEscrita", "PATCH", "PUT", "POST"]);
      conferir("e leva o codigo no caminho", padrao.chamadas[2], { metodo: "exigirEscrita", caminho: "ZZ-F-1" });

      // Para os testes que exercitam os endpoints do proprio falso e nao tem sku para pedir.
      const livre = criarBlingFalso({ produtos: [umProduto()], exigirEscritaObrigatorio: false });
      conferir("exigirEscritaObrigatorio: false deixa escrever sem exigirEscrita", (await livre.patch("/produtos/111", { preco: 1 })).ok, true);
      conferir("e nao inventa um exigirEscrita em chamadas", livre.chamadas.map((chamada) => chamada.metodo), ["PATCH"]);
    }

    // --- O mesmo codigo no falso e no Rise: o que a Tarefa 7 vai usar ---
    {
      const falso = criarBlingFalso({ produtos: [umProduto({ codigo: "ZZ-BS-2", nome: "Produto de teste", preco: 95 })] });
      const achado = await falso.get("/produtos", { "codigos[]": ["ZZ-BS-2"] });
      conferir("o falso devolve o produto cadastrado por codigo e registra a chamada", [achado.dados.data.map((p) => [p.codigo, p.preco]), falso.chamadas.map((c) => [c.metodo, c.caminho])], [[["ZZ-BS-2", 95]], [["GET", "/produtos"]]]);
    }
  }

  // -------------------------------------------------------------------------
  // Leitura do pop-up
  // -------------------------------------------------------------------------
  {
    console.log("\nLeitura do pop-up");
    await limpar();

    // `escrita` depende da trava do .env: o teste a fixa para nao depender do ambiente e a restaura
    // no fim. Nada aqui escreve no Bling: o cliente e sempre o falso (ou um de mentira).
    const travaOriginal = config.travas.blingEscrita;
    const liberadosOriginais = config.travas.blingCodigosLiberados;
    config.travas.blingEscrita = false;
    config.travas.blingCodigosLiberados = [];

    try {
      const casaTexto = (texto, regex) => typeof texto === "string" && regex.test(texto.normalize("NFD").replace(/\p{M}/gu, ""));
      // A mensagem com que a promessa foi rejeitada (ou null se ela deu certo).
      const rejeicaoDeLeitura = async (promessa) => {
        try {
          await promessa;
          return null;
        } catch (erro) {
          return erro.message;
        }
      };
      const resumo = (diferenca) => ({ campo: diferenca.campo, tipo: diferenca.tipo, rise: diferenca.rise, bling: diferenca.bling });
      const chamadasDe = (falso) => falso.chamadas.map((chamada) => `${chamada.metodo} ${chamada.caminho}`);
      const CNPJ_BOM = "11.222.333/0001-81";
      const novoFornecedor = (nome, cnpj) => prisma.fornecedor.create({ data: { nome: `ZZ Teste BS ${nome}`, ...(cnpj ? { cnpj } : {}) } });
      // O produto como o Bling o guarda: igual ao do Rise, menos o preco (95 contra 90).
      const umNoBling = (extra = {}) => ({
        id: 15000000101,
        codigo: "ZZ-BS-2",
        nome: "Motor de teste da leitura",
        preco: 95,
        descricaoCurta: "<p>Linha 1<br>Linha 2</p>",
        marca: "Generica",
        unidade: "Un",
        pesoBruto: 0.25,
        dimensoes: { altura: 30, largura: 45, profundidade: 100, unidadeMedida: 2 },
        tributacao: { ncm: "85011019", origem: 0 },
        estoque: { minimo: 0, maximo: 0, localizacao: "A1" },
        ...extra,
      });

      const comCnpj = await novoFornecedor("Com CNPJ", CNPJ_BOM);
      const semCnpj = await novoFornecedor("Sem CNPJ");
      const cnpjInvalido = await novoFornecedor("CNPJ invalido", "11.111.111/1111-11");
      const mesmoCnpj = await novoFornecedor("Mesmo CNPJ", "11222333000181");

      // Os movimentos entram fora de ordem (o mais novo primeiro) e um deles ja foi enviado.
      const produto = await prisma.produto.create({
        data: {
          sku: "ZZ-BS-2",
          tituloBase: "Motor de teste da leitura",
          descricaoBase: "Linha 1\nLinha 2",
          precoVenda: "90.00",
          marca: "GENERICA",
          unidade: "UN",
          pesoKg: "0.25",
          alturaCm: "3",
          larguraCm: "4.5",
          comprimentoCm: "10",
          ncm: "85011019",
          origem: 0,
          localizacao: "A1",
          estoque: 7,
          blingSaldo: 20,
          fornecedores: {
            create: [
              { fornecedorId: comCnpj.id, codigo: "F-1", precoCusto: "10.00", padrao: true },
              { fornecedorId: semCnpj.id },
              { fornecedorId: cnpjInvalido.id },
              { fornecedorId: mesmoCnpj.id, codigo: "F-2" },
            ],
          },
          movimentosEstoque: {
            create: [
              { tipo: "SAIDA", quantidade: 1, saldoAnterior: 8, saldoNovo: 7, criadoEm: new Date("2026-10-01T11:00:00Z") },
              { tipo: "ENTRADA", quantidade: 3, saldoAnterior: 5, saldoNovo: 8, criadoEm: new Date("2026-10-01T10:00:00Z") },
              { tipo: "ENTRADA", quantidade: 2, saldoAnterior: 3, saldoNovo: 5, criadoEm: new Date("2026-09-30T10:00:00Z"), enviadoAoBlingEm: new Date("2026-09-30T12:00:00Z") },
            ],
          },
        },
      });
      // Produto quase vazio, para o fallback do saldo (nunca lido) e os campos "vazio no Rise".
      const minimo = await prisma.produto.create({ data: { sku: "ZZ-BS-3", tituloBase: "Minimo", precoVenda: "50.00" } });

      // --- buscarNoBling: a busca por codigo ---
      {
        const falso = criarBlingFalso();
        conferir("busca: codigo sem produto no Bling = nao_existe, sem id nem produto", await buscarNoBling(falso, "ZZ-BS-2"), { situacao: "nao_existe" });
        conferir(
          "busca: foi UMA chamada, GET /produtos com codigos[] (Emenda 8)",
          [falso.chamadas.length, falso.chamadas[0].metodo, falso.chamadas[0].caminho, falso.consulta(falso.chamadas[0])],
          [1, "GET", "/produtos", { "codigos[]": ["ZZ-BS-2"] }],
        );
      }
      {
        const falso = criarBlingFalso({ produtos: [umNoBling({ codigo: "zz-bs-2" })], saldos: { "zz-bs-2": 12 } });
        const achado = await buscarNoBling(falso, "ZZ-BS-2");
        conferir(
          "busca: um produto = existe, com o id, a quantidade e o produto COMPLETO (grupos e saldo)",
          [achado.situacao, achado.id, achado.quantidade, achado.produto.codigo, achado.produto.dimensoes.altura, achado.produto.estoque.saldoVirtualTotal],
          ["existe", 15000000101, 1, "zz-bs-2", 30, 12],
        );
        conferir("busca: le o completo por GET /produtos/{id} com o id da PROPRIA busca, e nada mais", chamadasDe(falso), ["GET /produtos", "GET /produtos/15000000101"]);
      }
      {
        const falso = criarBlingFalso({ produtos: [umNoBling({ id: 15000000111 }), umNoBling({ id: 15000000112, codigo: "zz-bs-2" })] });
        conferir("busca: dois produtos com o mesmo codigo = duplicado, com a quantidade e SEM id nem produto (nao escolhe)", await buscarNoBling(falso, "ZZ-BS-2"), { situacao: "duplicado", quantidade: 2 });
        conferir("busca: duplicado nao le produto nenhum, so a busca", chamadasDe(falso), ["GET /produtos"]);
      }
      {
        const falso = criarBlingFalso({ produtos: [umNoBling()] });
        conferir(
          "busca: codigo vazio, so espaco ou ausente = nao_existe SEM chamar o Bling (a chave vazia sai da URL e listaria o catalogo)",
          [await buscarNoBling(falso, ""), await buscarNoBling(falso, "   "), await buscarNoBling(falso, undefined), falso.chamadas.length],
          [{ situacao: "nao_existe" }, { situacao: "nao_existe" }, { situacao: "nao_existe" }, 0],
        );
        conferir("busca: o codigo pedido vai aparado e o do Bling casa sem diferenciar caixa", (await buscarNoBling(falso, "  zz-bs-2 ")).situacao, "existe");
      }
      {
        // Respostas que o falso nao produz: item de outro codigo e produto que some entre a busca e a leitura.
        const resposta = (dados, status = 200) => ({ ok: status < 300, status, duracaoMs: 0, dados });
        const clienteDeMentira = ({ busca, completo }) => {
          const chamadas = [];
          return {
            chamadas,
            get: async (caminho) => {
              chamadas.push(caminho);
              return caminho === "/produtos" ? busca : completo;
            },
          };
        };

        const outroCodigo = clienteDeMentira({ busca: resposta({ data: [{ id: 1, codigo: "OUTRO-COD" }] }) });
        conferir("busca: item devolvido com OUTRO codigo = nao_existe, e nao le nada (Emenda 11)", [await buscarNoBling(outroCodigo, "ZZ-BS-2"), outroCodigo.chamadas], [{ situacao: "nao_existe" }, ["/produtos"]]);

        const completoDeOutro = clienteDeMentira({ busca: resposta({ data: [{ id: 7, codigo: "ZZ-BS-2" }] }), completo: resposta({ data: { id: 7, codigo: "OUTRO-COD" } }) });
        conferir("busca: o completo lido com outro codigo que o pedido = nao_existe (nunca devolve um produto que nao e o do sku)", (await buscarNoBling(completoDeOutro, "ZZ-BS-2")).situacao, "nao_existe");

        const sumiu = clienteDeMentira({ busca: resposta({ data: [{ id: 7, codigo: "ZZ-BS-2" }] }), completo: resposta({ error: { type: "RESOURCE_NOT_FOUND" } }, 404) });
        conferir("busca: 404 ao ler o completo (o produto sumiu depois da busca) = nao_existe", [(await buscarNoBling(sumiu, "ZZ-BS-2")).situacao, sumiu.chamadas], ["nao_existe", ["/produtos", "/produtos/7"]]);

        const comIntruso = clienteDeMentira({
          busca: resposta({ data: [{ id: 7, codigo: "ZZ-BS-2" }, { id: 8, codigo: "OUTRO-COD" }] }),
          completo: resposta({ data: { id: 7, codigo: "ZZ-BS-2", nome: "x" } }),
        });
        const intruso = await buscarNoBling(comIntruso, "ZZ-BS-2");
        conferir("busca: um item de outro codigo no meio nao conta (so os do codigo pedido: 1 = existe)", [intruso.situacao, intruso.id, intruso.quantidade], ["existe", 7, 1]);

        const comErro = clienteDeMentira({ busca: resposta({ error: { description: "x" } }, 429) });
        conferir("busca: falha do Bling LANCA com mensagem em portugues (quem chama decide), nao devolve 'nao_existe'", casaTexto(await rejeicaoDeLeitura(buscarNoBling(comErro, "ZZ-BS-2")), /limite de chamadas/), true);
      }

      // --- lerParaPopup: o caso feliz, com diferenca ---
      {
        const falso = criarBlingFalso({ produtos: [umNoBling({ codigo: "zz-bs-2" })], saldos: { "zz-bs-2": 12 } });
        const existe = await lerParaPopup(produto.id, falso);
        conferir("popup existe: ok, sku e situacao (o Bling guarda o codigo em outra caixa e ainda assim e o mesmo)", [existe.ok, existe.sku, existe.situacao], [true, "ZZ-BS-2", "existe"]);
        conferir("popup existe: sem a chave erro, e todas as outras", Object.keys(existe).sort(), ["avisos", "blingId", "diferencas", "escrita", "estoque", "fornecedores", "fotos", "fotosAcertadas", "iguais", "ok", "situacao", "sku"]);
        conferir("popup existe: traz o id do produto no Bling (para o botao 'Abrir no Bling')", /^\d+$/.test(String(existe.blingId)), true);
        conferir("popup existe: so o preco difere (90 no Rise, 95 no Bling); o resto bate depois de normalizar", existe.diferencas.map(resumo), [{ campo: "preco", tipo: "diferente", rise: 90, bling: 95 }]);
        conferir("popup existe: a diferenca traz o rotulo da tela", existe.diferencas[0].rotulo, "Preço");
        conferir("popup existe: iguais conta os campos iguais (19 menos o preco)", [existe.iguais, existe.iguais + existe.diferencas.length === CAMPOS_DE_ENVIO.length], [18, true]);
        conferir(
          "popup existe: estoque = saldo virtual do produto LIDO (12, nao o 20 guardado), estoque do Rise e os 2 pendentes (o enviado nao conta)",
          existe.estoque,
          { blingSaldo: 12, riseEstoque: 7, pendentes: 2 },
        );
        conferir(
          "popup existe: aviso para o fornecedor sem CNPJ e para o de CNPJ invalido, nesta ordem; o com CNPJ e o repetido nao avisam",
          existe.avisos,
          ["Fornecedor ZZ Teste BS Sem CNPJ sem CNPJ válido: não será enviado ao Bling.", "Fornecedor ZZ Teste BS CNPJ invalido sem CNPJ válido: não será enviado ao Bling."],
        );
        conferir("popup existe: com a trava desligada a escrita nao esta liberada e o motivo diz qual trava", [existe.escrita.liberada, casaTexto(existe.escrita.motivo, /BLING_ESCRITA esta false/)], [false, true]);
        // Desde 23/10/2026 a tela compara tambem os fornecedores: le os vinculos do produto e acha os contatos (CNPJ e nome).
        conferir(
          "popup existe: so le: a busca, o completo e os fornecedores; nenhuma escrita e nenhum exigirEscrita",
          [chamadasDe(falso), falso.escritasExigidas],
          [["GET /produtos", "GET /produtos/15000000101", "GET /produtos/fornecedores", "GET /contatos", "GET /contatos"], []],
        );
        const depois = await prisma.produto.findUnique({ where: { id: produto.id } });
        conferir("popup existe: ler nao grava nada no Rise (blingSaldo segue 20, nunca sincronizado)", [depois.blingSaldo, depois.blingSincronizadoEm, depois.blingAssinatura], [20, null, null]);
        conferir("lerParaPopup: o cliente e opcional (o padrao e o clienteBling())", lerParaPopup.length, 1);
      }

      // --- lerParaPopup: campo vazio no Rise e saldo negativo ---
      {
        const falso = criarBlingFalso({
          produtos: [umNoBling({ id: 15000000103, codigo: "ZZ-BS-3", nome: "Minimo", preco: 50, descricaoCurta: "", marca: "X", unidade: "UN", pesoBruto: 0, dimensoes: undefined, tributacao: undefined, estoque: { localizacao: "B2" } })],
          saldos: { "ZZ-BS-3": -8 },
        });
        const lido = await lerParaPopup(minimo.id, falso);
        conferir("popup vazio no Rise: marca e localizacao do Bling aparecem como vazioNoRise (nao sao divergencia)", lido.diferencas.map(resumo), [
          { campo: "marca", tipo: "vazioNoRise", rise: null, bling: "X" },
          { campo: "localizacao", tipo: "vazioNoRise", rise: null, bling: "B2" },
        ]);
        conferir("popup vazio no Rise: nenhuma divergencia de verdade, e iguais = 19 menos as 2 listadas", [contarDivergencias(lido.diferencas), lido.iguais], [0, 17]);
        conferir("popup saldo negativo do Bling (Emenda 6): blingSaldo -8 cru, e o estoque do Rise sem pendente e 0", lido.estoque, { blingSaldo: -8, riseEstoque: 0, pendentes: 0 });
        conferir("popup sem fornecedor nem aviso: lista vazia", lido.avisos, []);
      }

      // --- lerParaPopup: codigo que nao existe no Bling ---
      {
        const falso = criarBlingFalso();
        const naoExiste = await lerParaPopup(produto.id, falso);
        conferir("popup nao_existe: ok (o pop-up oferece 'Cadastrar no Bling'), sem diferencas e sem iguais", [naoExiste.ok, naoExiste.situacao, naoExiste.diferencas, naoExiste.iguais], [true, "nao_existe", [], 0]);
        conferir("popup nao_existe: sem Bling para ler, o saldo e o ultimo guardado (20); o estoque do Rise e os avisos seguem", [naoExiste.estoque, naoExiste.avisos.length], [{ blingSaldo: 20, riseEstoque: 7, pendentes: 2 }, 2]);
        conferir("popup nao_existe: foi so a busca", chamadasDe(falso), ["GET /produtos"]);
        const nuncaLido = await lerParaPopup(minimo.id, criarBlingFalso());
        conferir("popup nao_existe: produto nunca lido do Bling fica com blingSaldo null", nuncaLido.estoque, { blingSaldo: null, riseEstoque: 0, pendentes: 0 });
      }

      // --- lerParaPopup: mais de um produto com o codigo ---
      {
        const falso = criarBlingFalso({ produtos: [umNoBling({ id: 15000000111 }), umNoBling({ id: 15000000112, codigo: "zz-bs-2" })] });
        const dup = await lerParaPopup(produto.id, falso);
        conferir("popup duplicado: ok false, situacao duplicado, erro cita 'mais de um', sem diferencas", [dup.ok, dup.situacao, casaTexto(dup.erro, /mais de um/), dup.diferencas, dup.iguais], [false, "duplicado", true, [], 0]);
        conferir("popup duplicado: o erro diz o codigo e quantos, e nao le produto nenhum", [String(dup.erro).includes("ZZ-BS-2"), String(dup.erro).includes("2"), chamadasDe(falso)], [true, true, ["GET /produtos"]]);
        conferir("popup duplicado: o estoque e os avisos do Rise seguem", [dup.estoque, dup.avisos.length], [{ blingSaldo: 20, riseEstoque: 7, pendentes: 2 }, 2]);
      }

      // --- lerParaPopup: falhas (nunca lancam para a tela) ---
      {
        const lerComFalha = (falha) => lerParaPopup(produto.id, criarBlingFalso({ produtos: [umNoBling()], falhas: [falha] }));
        const limite = await lerComFalha({ metodo: "GET", caminho: "/produtos", status: 429, mensagem: "Muitas chamadas" });
        conferir("popup falha 429: ok false, situacao null e erro em portugues que fala do limite de chamadas", [limite.ok, limite.situacao, casaTexto(limite.erro, /limite de chamadas/)], [false, null, true]);
        conferir("popup falha: o resultado mantem todas as chaves e o que o Rise ja sabia (estoque e avisos)", [Object.keys(limite).sort(), limite.estoque, limite.avisos.length], [
          ["avisos", "blingId", "diferencas", "erro", "escrita", "estoque", "fornecedores", "fotos", "fotosAcertadas", "iguais", "ok", "situacao", "sku"],
          { blingSaldo: 20, riseEstoque: 7, pendentes: 2 },
          2,
        ]);
        const acesso = await lerComFalha({ metodo: "GET", caminho: "/produtos", status: 401, mensagem: "invalid_token" });
        conferir("popup falha 401: o erro fala do token", [acesso.ok, casaTexto(acesso.erro, /token/)], [false, true]);
        const proibido = await lerComFalha({ metodo: "GET", caminho: "/produtos", status: 403, mensagem: "sem escopo" });
        conferir("popup falha 403: tambem fala de acesso/token", [proibido.ok, casaTexto(proibido.erro, /token/)], [false, true]);
        const fora = await lerComFalha({ metodo: "GET", caminho: "/produtos", status: 500, mensagem: "boom" });
        conferir("popup falha 500: o erro diz o HTTP", [fora.ok, casaTexto(fora.erro, /HTTP 500/)], [false, true]);
        const recusa = await lerComFalha({ metodo: "GET", caminho: "/produtos", status: 400, mensagem: "Parametro invalido" });
        conferir("popup falha 400: o erro diz o HTTP e a descricao do Bling", [recusa.ok, casaTexto(recusa.erro, /HTTP 400/), casaTexto(recusa.erro, /Parametro invalido/)], [false, true, true]);

        // A falha na SEGUNDA chamada (ler o completo): o caminho com barra so casa o GET /produtos/{id}.
        const falsoNoCompleto = criarBlingFalso({ produtos: [umNoBling()], falhas: [{ metodo: "GET", caminho: "/produtos/", status: 500, mensagem: "boom" }] });
        const noCompleto = await lerParaPopup(produto.id, falsoNoCompleto);
        conferir("popup falha ao ler o completo: ok false com o HTTP, depois de a busca ter dado certo", [noCompleto.ok, casaTexto(noCompleto.erro, /HTTP 500/), chamadasDe(falsoNoCompleto)], [false, true, ["GET /produtos", "GET /produtos/15000000101"]]);

        // Falha que LANCA (token ausente, rede): vira ok false, nao excecao.
        const semToken = { get: async () => { throw new Error('Bling nao conectado. Use "Conectar" na tela Integracoes.'); } };
        const semConexao = await lerParaPopup(produto.id, semToken);
        conferir("popup excecao do cliente (token ausente): ok false com o texto, sem lancar", [semConexao.ok, casaTexto(semConexao.erro, /Nao foi possivel ler o Bling: Bling nao conectado/)], [false, true]);

        // O produto do Rise nao existe (id velho na tela): ok false, nada e chamado.
        const falsoSemUso = criarBlingFalso();
        const semProduto = await lerParaPopup("id-que-nao-existe", falsoSemUso);
        conferir("popup produto que nao existe no Rise: ok false, erro em portugues, o Bling nem e chamado", [semProduto.ok, casaTexto(semProduto.erro, /Produto nao encontrado/), falsoSemUso.chamadas.length, semProduto.estoque], [false, true, 0, { blingSaldo: null, riseEstoque: 0, pendentes: 0 }]);
        conferir("popup id ausente: tambem ok false, sem lancar", (await lerParaPopup(undefined, falsoSemUso)).ok, false);
      }

      // --- lerParaPopup: a segunda trava (a lista de codigos liberados), sem chamar exigirEscrita ---
      {
        const escritaCom = async (ligada, liberados) => {
          config.travas.blingEscrita = ligada;
          config.travas.blingCodigosLiberados = liberados;
          const falso = criarBlingFalso();
          const lido = await lerParaPopup(produto.id, falso);
          return [lido.escrita, falso.escritasExigidas];
        };
        conferir("escrita: trava ligada e lista vazia = liberada, sem motivo", await escritaCom(true, []), [{ liberada: true, motivo: null }, []]);
        conferir("escrita: sku na lista (em outra caixa) = liberada", (await escritaCom(true, ["zz-bs-2"]))[0], { liberada: true, motivo: null });
        const [fora] = await escritaCom(true, ["ZZ-OUTRO"]);
        conferir("escrita: sku fora da lista = barrada, e o motivo cita a lista e o codigo", [fora.liberada, casaTexto(fora.motivo, /BLING_ESCRITA_CODIGOS/), String(fora.motivo).includes("ZZ-BS-2")], [false, true, true]);
        const [desligada] = await escritaCom(false, ["ZZ-BS-2"]);
        conferir(
          "escrita: trava geral desligada = barrada mesmo com o sku na lista, e o motivo cita BLING_ESCRITA (nao a lista)",
          [desligada.liberada, casaTexto(desligada.motivo, /BLING_ESCRITA esta false/), casaTexto(desligada.motivo, /BLING_ESCRITA_CODIGOS/)],
          [false, true, false],
        );
      }

      // --- lerProdutoDoRise: a leitura do Rise com ordem estavel ---
      {
        const lido = await lerProdutoDoRise(produto.id);
        conferir("lerProdutoDoRise: so os movimentos pendentes, do mais antigo ao mais novo (a ordem em que o Bling os recebe)", lido.movimentosEstoque.map((m) => [m.tipo, m.quantidade]), [["ENTRADA", 3], ["SAIDA", 1]]);
        conferir("lerProdutoDoRise: vinculos com o padrao primeiro e os demais na ordem de criacao", lido.fornecedores.map((v) => v.fornecedor.nome), [
          "ZZ Teste BS Com CNPJ",
          "ZZ Teste BS Sem CNPJ",
          "ZZ Teste BS CNPJ invalido",
          "ZZ Teste BS Mesmo CNPJ",
        ]);
        conferir("lerProdutoDoRise: do fornecedor so o CNPJ e o nome", Object.keys(lido.fornecedores[0].fornecedor).sort(), ["cnpj", "nome"]);
        conferir("lerProdutoDoRise: id que nao existe = null", await lerProdutoDoRise("id-que-nao-existe"), null);

        // Pendencia da Tarefa 3: com o CNPJ repetido "fica o primeiro", entao a ordem tem que ser fixa.
        const repA = await novoFornecedor("Rep A", CNPJ_BOM);
        const repB = await novoFornecedor("Rep B", CNPJ_BOM);
        const repetido = await prisma.produto.create({
          data: {
            sku: "ZZ-BS-4",
            tituloBase: "Vinculos com CNPJ repetido",
            fornecedores: { create: [{ fornecedorId: repA.id, codigo: "A", padrao: false }, { fornecedorId: repB.id, codigo: "B", padrao: true }] },
          },
        });
        const vinculos = (await lerProdutoDoRise(repetido.id)).fornecedores;
        conferir(
          "CNPJ repetido: o vinculo padrao vem primeiro, entao e ele que normalizarFornecedoresDoRise guarda (mesmo criado depois)",
          [vinculos.map((v) => v.codigo), normalizarFornecedoresDoRise(vinculos).map((f) => f.codigo)],
          [["B", "A"], ["B"]],
        );
      }
    } finally {
      config.travas.blingEscrita = travaOriginal;
      config.travas.blingCodigosLiberados = liberadosOriginais;
    }
  }

  // -------------------------------------------------------------------------
  // Envio dos campos, cadastro e copia de seguranca (Tarefa 8)
  // -------------------------------------------------------------------------
  {
    console.log("\nEnvio dos campos");
    await limpar();

    const casaTexto = (texto, regex) => typeof texto === "string" && regex.test(texto.normalize("NFD").replace(/\p{M}/gu, ""));
    const ESCRITAS = ["POST", "PUT", "PATCH"];
    const doMetodo = (falso, metodo) => falso.chamadas.filter((chamada) => chamada.metodo === metodo);
    const escritasDe = (falso) => falso.chamadas.filter((chamada) => ESCRITAS.includes(chamada.metodo));
    const rotasDe = (falso) => falso.chamadas.map((chamada) => `${chamada.metodo} ${chamada.caminho}`);
    const ordenado = (valor) => {
      if (Array.isArray(valor)) return valor.map(ordenado);
      if (valor && typeof valor === "object") return Object.fromEntries(Object.keys(valor).sort().map((chave) => [chave, ordenado(valor[chave])]));
      return valor;
    };
    // Todo falso do bloco fica guardado: no fim, os corpos de PATCH/POST de produto de todos eles
    // sao conferidos contra as chaves proibidas (Emenda 11).
    const usados = [];
    const novoFalso = (opcoes) => {
      const falso = criarBlingFalso(opcoes);
      usados.push(falso);
      return falso;
    };

    // O produto do Rise e o mesmo produto no Bling, iguais depois de normalizar (o preco do Bling
    // e 90, como o do Rise). O do Bling traz tambem o que o Rise nunca envia (midia, fornecedor,
    // categoria...), para provar que nada disso volta no corpo.
    const BLING_ID = 15000000201;
    const criarNoRise = (sku, extra = {}) =>
      prisma.produto.create({
        data: {
          sku,
          tituloBase: "Motor de teste do envio",
          descricaoBase: "Linha 1\nLinha 2",
          precoVenda: "90.00",
          marca: "GENERICA",
          unidade: "UN",
          pesoKg: "0.25",
          alturaCm: "3",
          larguraCm: "4.5",
          comprimentoCm: "10",
          ncm: "85011019",
          origem: 0,
          localizacao: "A1",
          ...extra,
        },
      });
    const noBling = (codigo, extra = {}) => ({
      id: BLING_ID,
      codigo,
      nome: "Motor de teste do envio",
      preco: 90,
      descricaoCurta: "<p>Linha 1<br>Linha 2</p>",
      marca: "Generica",
      unidade: "Un",
      pesoBruto: 0.25,
      dimensoes: { altura: 30, largura: 45, profundidade: 100, unidadeMedida: 2 },
      tributacao: { ncm: "85011019", origem: 0 },
      estoque: { minimo: 0, maximo: 0, localizacao: "A1" },
      actionEstoque: "",
      categoria: { id: 7 },
      variacoes: [],
      imagemURL: "https://s3/miniatura.jpg",
      midia: { video: { url: "" }, imagens: { internas: [{ link: "https://s3/foto.jpg" }] } },
      fornecedor: { id: 0, contato: { id: 0, nome: "" } },
      estrutura: { tipoEstoque: "", lancamentoEstoque: "", componentes: [] },
      camposCustomizados: [],
      ...extra,
    });
    const ler = (id) => prisma.produto.findUnique({ where: { id } });
    const copiasDe = (produtoId) => prisma.blingCopiaProduto.findMany({ where: { produtoId }, orderBy: [{ criadoEm: "asc" }, { id: "asc" }] });
    // A assinatura de hoje, calculada como a lista vai calcular: e a que o envio tem que gravar.
    const assinaturaAtual = async (id) => {
      const lido = await lerProdutoDoRise(id);
      return assinaturaDoRise(normalizarDoRise(lido), normalizarFornecedoresDoRise(lido.fornecedores));
    };

    // --- Sem diferenca nenhuma: nao chama o PATCH e marca como sincronizado ---
    {
      const produto = await criarNoRise("ZZ-BS-E1");
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-E1")] });
      const resultado = await sincronizarProduto(produto.id, falso);
      conferir("sem diferenca: ok, alterados vazio e nenhum fornecedor", resultado, { ok: true, alterados: [], fornecedores: { enviados: 0, avisos: [] } });
      conferir("sem diferenca: exigirEscrita e a primeira chamada, depois a busca e a leitura, e NENHUM PATCH", rotasDe(falso), ["exigirEscrita ZZ-BS-E1", "GET /produtos", `GET /produtos/${BLING_ID}`]);
      const depois = await ler(produto.id);
      const atual = await assinaturaAtual(produto.id);
      conferir("sem diferenca: grava blingSincronizadoEm e a assinatura do Rise de hoje", [depois.blingSincronizadoEm instanceof Date, depois.blingAssinatura === atual], [true, true]);
      conferir("sem diferenca: o atualizadoEm do produto NAO muda (sincronizar nao e editar, e nao sobe o produto na lista)", depois.atualizadoEm.getTime(), produto.atualizadoEm.getTime());
      conferir(
        "sem diferenca: o icone fica verde e sem selo",
        estadoDoIconeBling({ sincronizadoEm: depois.blingSincronizadoEm, assinaturaGuardada: depois.blingAssinatura, assinaturaAtual: atual, pendentes: 0 }),
        { cor: "verde", divergente: false, motivos: [] },
      );
      conferir("sem diferenca: nenhuma copia de seguranca (nada mudou no Bling)", (await copiasDe(produto.id)).length, 0);

      // O andamento que o popup de etapas le (`progresso.js`): todas concluidas, com o detalhe de cada uma.
      const andamento = lerProgresso(produto.id);
      conferir(
        "andamento: sincronizar sem diferenca fecha todas as etapas do servidor, terminou, e diz o que nao precisou enviar",
        [andamento.tipo, andamento.terminou, andamento.etapas.map((etapa) => `${etapa.id}:${etapa.estado}:${etapa.detalhe ?? ""}`)],
        ["sincronizar", true, ["permissao:feito:", "ler:feito:", "campos:feito:nada mudou", "fotos:feito:já iguais", "fornecedores:feito:nada a enviar", "estoque:feito:nada a enviar"]],
      );
    }

    // --- O andamento de uma sincronizacao que FALHA: a etapa marcada e a que parou, as seguintes ficam esperando ---
    {
      const produto = await criarNoRise("ZZ-BS-E1F");
      const falso = novoFalso({ produtos: [] });
      const resultado = await sincronizarProduto(produto.id, falso);
      const andamento = lerProgresso(produto.id);
      conferir(
        "andamento: codigo que nao existe no Bling para na etapa de ler, com o motivo, e as demais esperam",
        [resultado.ok, andamento.terminou, andamento.etapas.map((etapa) => `${etapa.id}:${etapa.estado}`), andamento.etapas[1].detalhe === resultado.erro],
        [false, true, ["permissao:feito", "ler:falhou", "campos:espera", "fotos:espera", "fornecedores:espera", "estoque:espera"], true],
      );
      conferir("andamento: produto sem envio aberto nao tem andamento", lerProgresso("nao-existe"), null);
    }

    // --- Preço diferente: PATCH so com o preco, no id da busca, e copia de seguranca ---
    {
      // O blingId guardado e velho de proposito: o alvo do PATCH sai da busca por codigo (Emenda 11).
      const produto = await criarNoRise("ZZ-BS-E2", { blingId: "424242" });
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-E2", { preco: 95 })] });
      const resultado = await sincronizarProduto(produto.id, falso);
      conferir("preco diferente: ok, e alterados com o de (Bling) e o para (Rise)", [resultado.ok, resultado.alterados], [true, [{ campo: "preco", de: 95, para: 90 }]]);
      conferir(
        "preco diferente: UM PATCH, no id achado pela busca por codigo (nao no blingId guardado), com SO o preco",
        doMetodo(falso, "PATCH").map((chamada) => [chamada.caminho, chamada.corpo]),
        [[`/produtos/${BLING_ID}`, { preco: 90 }]],
      );
      conferir("preco diferente: exigirEscrita primeiro, depois a busca, a leitura e o PATCH", rotasDe(falso), ["exigirEscrita ZZ-BS-E2", "GET /produtos", `GET /produtos/${BLING_ID}`, `PATCH /produtos/${BLING_ID}`]);
      conferir("preco diferente: o Bling ficou com o preco do Rise, e o resto como estava", [falso.produto(BLING_ID).preco, falso.produto(BLING_ID).categoria, falso.produto(BLING_ID).midia.imagens.internas.length], [90, { id: 7 }, 1]);
      const copias = await copiasDe(produto.id);
      conferir("preco diferente: uma copia de seguranca", copias.length, 1);
      conferir("a copia guarda o produto do Bling como estava ANTES do PATCH (preco 95, o id e o codigo)", [copias[0].conteudo.preco, copias[0].conteudo.id, copias[0].conteudo.codigo], [95, BLING_ID, "ZZ-BS-E2"]);
      conferir("a copia guarda as alteracoes campo: de -> para", copias[0].alteracoes.map((alteracao) => [alteracao.campo, alteracao.de, alteracao.para]), [["preco", 95, 90]]);
      const depois = await ler(produto.id);
      conferir(
        "preco diferente: assinatura e data gravadas, atualizadoEm intacto, e o blingId guardado nao e tocado",
        [depois.blingAssinatura === (await assinaturaAtual(produto.id)), depois.blingSincronizadoEm instanceof Date, depois.atualizadoEm.getTime(), depois.blingId],
        [true, true, produto.atualizadoEm.getTime(), "424242"],
      );

      // Clique duplo (Review Focus 5): a segunda, logo depois, nao tem diferenca e nao chama o PATCH.
      const segunda = await sincronizarProduto(produto.id, falso);
      conferir("clique duplo: a segunda e ok, sem alterados", [segunda.ok, segunda.alterados], [true, []]);
      conferir("clique duplo: continua UM PATCH so e UMA copia so", [doMetodo(falso, "PATCH").length, (await copiasDe(produto.id)).length], [1, 1]);
    }

    // --- Clique duplo ao mesmo tempo: o segundo nao corre junto ---
    {
      const produto = await criarNoRise("ZZ-BS-E3");
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-E3", { preco: 95 })] });
      const [a, b] = await Promise.all([sincronizarProduto(produto.id, falso), sincronizarProduto(produto.id, falso)]);
      conferir(
        "clique duplo ao mesmo tempo: um envia e o outro e recusado por haver envio em andamento",
        [[a.ok, b.ok].sort(), casaTexto((a.ok ? b : a).erro, /em andamento/)],
        [[false, true], true],
      );
      conferir("clique duplo ao mesmo tempo: UM PATCH so", doMetodo(falso, "PATCH").length, 1);
      conferir("e depois de terminar, a trava sai: a proxima sincronizacao corre (sem diferenca)", (await sincronizarProduto(produto.id, falso)).ok, true);
    }

    // --- Cinco sincronizacoes com mudanca: ficam as 3 copias mais recentes ---
    {
      const produto = await criarNoRise("ZZ-BS-E4");
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-E4", { preco: 95 })] });
      const oks = [];
      for (let i = 1; i <= 5; i++) {
        await prisma.produto.update({ where: { id: produto.id }, data: { precoVenda: String(100 + i) } });
        oks.push((await sincronizarProduto(produto.id, falso)).ok);
      }
      const copias = await copiasDe(produto.id);
      conferir("5 sincronizacoes com mudanca: todas ok, 5 PATCH e so 3 copias", [oks, doMetodo(falso, "PATCH").length, copias.length], [[true, true, true, true, true], 5, 3]);
      conferir("as copias que ficam sao as 3 mais recentes (de 102, 103, 104 para 103, 104, 105)", copias.map((copia) => [copia.conteudo.preco, copia.alteracoes[0].para]), [[102, 103], [103, 104], [104, 105]]);
    }

    // --- Fornecedores do Rise (CNPJs validos; um estrangeiro, sem CNPJ) e contatos do Bling ---
    const novoFornecedor = (nome, cnpj) => prisma.fornecedor.create({ data: { nome: `ZZ Teste BS ${nome}`, ...(cnpj ? { cnpj } : {}) } });
    const fCnpj = await novoFornecedor("Forn CNPJ", "11.222.333/0001-81");
    const fNome = await novoFornecedor("Forn Nome", "12.345.678/0001-95");
    const fCliente = await novoFornecedor("Forn Cliente", "00.000.000/0001-91");
    const fNovo = await novoFornecedor("Forn Novo", "11.444.777/0001-61");
    const fOutroDoc = await novoFornecedor("Forn Outro Doc", "22.233.344/0001-83");
    const fSem = await novoFornecedor("Forn Estrangeiro", null);
    const ID_CNPJ = 16100000001;
    const ID_NOME = 16100000002;
    const ID_CLIENTE = 16100000003;
    const ID_OUTRO_DOC = 16100000004;
    const contatosDoBling = () => [
      // Achado pelo CNPJ (14 digitos), mesmo com outro nome.
      { id: ID_CNPJ, nome: "Nome diferente no Bling", numeroDocumento: "11222333000181", tiposContato: [{ descricao: "Fornecedor" }] },
      // Sem documento, nome igual sem caixa, sem acento e sem espacos nas pontas, tipo Fornecedor: reaproveitado.
      { id: ID_NOME, nome: "  zz teste bs forn NOMÉ ", numeroDocumento: "", tiposContato: [{ descricao: "Fornecedor" }] },
      // Nome igual, mas e Cliente: NAO serve.
      { id: ID_CLIENTE, nome: "ZZ Teste BS Forn Cliente", tiposContato: [{ descricao: "Cliente" }] },
      // Nome igual e tipo Fornecedor, mas com OUTRO CNPJ: e outra empresa, NAO serve.
      { id: ID_OUTRO_DOC, nome: "ZZ Teste BS Forn Outro Doc", numeroDocumento: "33344455000183", tiposContato: [{ descricao: "Fornecedor" }] },
    ];
    const AVISO_SEM_CNPJ = "Fornecedor ZZ Teste BS Forn Estrangeiro: sem CNPJ válido, não será enviado ao Bling.";

    // --- Contato: CNPJ, depois nome (so tipo Fornecedor), e so entao criar; vinculo novo ---
    {
      const produto = await criarNoRise("ZZ-BS-F1", {
        fornecedores: {
          create: [
            { fornecedorId: fCnpj.id, codigo: "FC-1", descricao: "https://exemplo.com/fc", precoCusto: "10.00", padrao: true },
            { fornecedorId: fNome.id, codigo: "FN-1" },
            { fornecedorId: fSem.id, codigo: "FS-1" },
            { fornecedorId: fCliente.id },
            { fornecedorId: fOutroDoc.id },
            { fornecedorId: fNovo.id, precoCusto: "7.50" },
          ],
        },
      });
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-F1")], contatos: contatosDoBling() });
      const idTipoFornecedor = falso.idDoTipoDeContato("Fornecedor");
      const resultado = await sincronizarProduto(produto.id, falso);
      conferir("fornecedores: ok, 5 vinculos enviados e o aviso do sem CNPJ (o estrangeiro)", resultado, { ok: true, alterados: [], fornecedores: { enviados: 5, avisos: [AVISO_SEM_CNPJ] } });

      const contatosCriados = doMetodo(falso, "POST").filter((chamada) => chamada.caminho === "/contatos");
      conferir(
        "contato: so os 3 sem contato aproveitavel sao criados (o de tipo Cliente, o de outro CNPJ e o novo), com 14 digitos e o id do tipo Fornecedor lido de /contatos/tipos",
        contatosCriados.map((chamada) => ordenado(chamada.corpo)),
        [
          ordenado({ nome: "ZZ Teste BS Forn Cliente", situacao: "A", tipo: "J", numeroDocumento: "00000000000191", tiposContato: [{ id: idTipoFornecedor }] }),
          ordenado({ nome: "ZZ Teste BS Forn Novo", situacao: "A", tipo: "J", numeroDocumento: "11444777000161", tiposContato: [{ id: idTipoFornecedor }] }),
          ordenado({ nome: "ZZ Teste BS Forn Outro Doc", situacao: "A", tipo: "J", numeroDocumento: "22233344000183", tiposContato: [{ id: idTipoFornecedor }] }),
        ],
      );
      conferir("contato: os tipos sao lidos UMA vez por envio", doMetodo(falso, "GET").filter((chamada) => chamada.caminho === "/contatos/tipos").length, 1);
      conferir(
        "contato: o de nome igual so e lido (GET /contatos/{id}) quando nao tem documento; o de outro CNPJ nem e lido",
        doMetodo(falso, "GET").filter((chamada) => /^\/contatos\/\d+$/.test(chamada.caminho)).map((chamada) => chamada.caminho),
        [`/contatos/${ID_CLIENTE}`, `/contatos/${ID_NOME}`],
      );
      conferir("contato: nenhum contato existente e alterado (nenhum PUT)", doMetodo(falso, "PUT").length, 0);
      const reaproveitado = falso.estado.contatos.get(ID_NOME);
      conferir("contato achado pelo nome: reaproveitado SEM escrever nele (segue sem documento)", [reaproveitado.nome, reaproveitado.numeroDocumento], ["  zz teste bs forn NOMÉ ", ""]);

      const vinculos = doMetodo(falso, "POST").filter((chamada) => chamada.caminho === "/produtos/fornecedores");
      conferir("vinculo: um POST por fornecedor com CNPJ, todos no id do produto achado pela busca", [vinculos.length, vinculos.every((chamada) => chamada.corpo.produto.id === BLING_ID)], [5, true]);
      const vinculoDe = (contatoId) => vinculos.find((chamada) => chamada.corpo.fornecedor.id === contatoId)?.corpo;
      conferir(
        "vinculo pelo CNPJ: descricao, codigo, custo e padrao do Rise, no contato achado",
        vinculoDe(ID_CNPJ),
        { descricao: "https://exemplo.com/fc", codigo: "FC-1", precoCusto: 10, padrao: true, produto: { id: BLING_ID }, fornecedor: { id: ID_CNPJ } },
      );
      conferir("vinculo pelo nome: campo vazio no Rise nao vai (so codigo e padrao)", vinculoDe(ID_NOME), { codigo: "FN-1", padrao: false, produto: { id: BLING_ID }, fornecedor: { id: ID_NOME } });
      const idDoNovo = [...falso.estado.contatos.values()].find((contato) => contato.numeroDocumento === "11444777000161")?.id;
      conferir("vinculo do contato criado: no id que o POST /contatos devolveu, com o custo", vinculoDe(idDoNovo), { precoCusto: 7.5, padrao: false, produto: { id: BLING_ID }, fornecedor: { id: idDoNovo } });
      conferir("o Bling ficou com 5 vinculos no produto e 7 contatos (4 + 3 criados)", [[...falso.estado.vinculos.values()].filter((vinculo) => vinculo.produto.id === BLING_ID).length, falso.estado.contatos.size], [5, 7]);
      const depois = await ler(produto.id);
      conferir("fornecedores: assinatura gravada (o sem CNPJ fica fora dela, senao o selo nunca apagaria)", depois.blingAssinatura === (await assinaturaAtual(produto.id)), true);

      // A segunda sincronizacao nao duplica nada: os contatos criados agora sao achados pelo CNPJ,
      // o de nome continua pelo nome e os vinculos ja existem iguais.
      const escritasAntes = escritasDe(falso).length;
      const segunda = await sincronizarProduto(produto.id, falso);
      conferir("segunda sincronizacao: ok, nenhum enviado e NENHUMA escrita nova", [segunda.ok, segunda.fornecedores.enviados, escritasDe(falso).length - escritasAntes], [true, 0, 0]);
    }

    // --- Revisao final: contato EXCLUIDO nunca recebe vinculo, e as buscas vao com criterio=1 (todos) ---
    {
      const produto = await criarNoRise("ZZ-BS-F9", {
        fornecedores: { create: [{ fornecedorId: fCnpj.id, codigo: "FC-9", padrao: true }, { fornecedorId: fNome.id, codigo: "FN-9" }] },
      });
      const ID_EXCLUIDO_CNPJ = 16100000011;
      const ID_EXCLUIDO_NOME = 16100000012;
      const falso = novoFalso({
        produtos: [noBling("ZZ-BS-F9")],
        contatos: [
          { id: ID_EXCLUIDO_CNPJ, nome: "Excluido com o CNPJ", numeroDocumento: "11222333000181", situacao: "E", tiposContato: [{ descricao: "Fornecedor" }] },
          { id: ID_EXCLUIDO_NOME, nome: "ZZ Teste BS Forn Nome", numeroDocumento: "", situacao: "E", tiposContato: [{ descricao: "Fornecedor" }] },
        ],
      });
      const resultado = await sincronizarProduto(produto.id, falso);
      const vinculos = doMetodo(falso, "POST").filter((chamada) => chamada.caminho === "/produtos/fornecedores");
      conferir(
        "contato EXCLUIDO (pelo CNPJ ou pelo nome) nao recebe vinculo: os dois contatos sao criados de novo",
        [resultado.ok, doMetodo(falso, "POST").filter((chamada) => chamada.caminho === "/contatos").length, vinculos.some((chamada) => [ID_EXCLUIDO_CNPJ, ID_EXCLUIDO_NOME].includes(chamada.corpo.fornecedor.id))],
        [true, 2, false],
      );
      const buscasDeContato = doMetodo(falso, "GET").filter((chamada) => chamada.caminho === "/contatos");
      conferir("as buscas de contato (CNPJ e nome) vao com criterio=1 (todos, nao so os ultimos incluidos)", [buscasDeContato.length > 0, buscasDeContato.every((chamada) => consultaDaChamada(chamada).criterio?.[0] === "1")], [true, true]);
    }

    // --- Vinculo ja existente: igual nao escreve; diferente vai por PUT, nunca por POST ---
    {
      const produto = await criarNoRise("ZZ-BS-F2", {
        fornecedores: { create: [{ fornecedorId: fCnpj.id, codigo: "FC-1", descricao: "https://exemplo.com/fc", precoCusto: "10.00", padrao: true }] },
      });
      const vinculoNoBling = (extra) => ({ id: 17100000001, descricao: "https://exemplo.com/fc", codigo: "FC-1", precoCusto: 10, precoCompra: 0, padrao: true, produto: { id: BLING_ID }, fornecedor: { id: ID_CNPJ }, ...extra });

      const igual = novoFalso({ produtos: [noBling("ZZ-BS-F2")], contatos: contatosDoBling(), vinculos: [vinculoNoBling()] });
      const semMudar = await sincronizarProduto(produto.id, igual);
      conferir("vinculo existente e igual: ok, nenhum enviado e NENHUMA escrita", [semMudar.ok, semMudar.fornecedores.enviados, escritasDe(igual).length], [true, 0, 0]);
      conferir(
        "vinculo existente e igual: so leituras (busca, produto, contato pelo CNPJ e vinculos do produto)",
        rotasDe(igual),
        ["exigirEscrita ZZ-BS-F2", "GET /produtos", `GET /produtos/${BLING_ID}`, "GET /contatos", "GET /produtos/fornecedores"],
      );

      const diferente = novoFalso({
        produtos: [noBling("ZZ-BS-F2")],
        contatos: contatosDoBling(),
        vinculos: [vinculoNoBling({ descricao: "https://exemplo.com/velho", codigo: "VELHO", precoCusto: 8, precoCompra: 3.5, padrao: false })],
      });
      const mudou = await sincronizarProduto(produto.id, diferente);
      conferir(
        "vinculo existente e diferente: PUT no MESMO vinculo e nenhum POST de vinculo",
        [mudou.ok, mudou.fornecedores.enviados, doMetodo(diferente, "PUT").map((chamada) => chamada.caminho), doMetodo(diferente, "POST").length],
        [true, 1, ["/produtos/fornecedores/17100000001"], 0],
      );
      conferir(
        "o PUT leva o vinculo inteiro: os campos do Rise por cima e o que o Rise nao tem (precoCompra) como estava",
        ordenado(doMetodo(diferente, "PUT")[0].corpo),
        ordenado({ descricao: "https://exemplo.com/fc", codigo: "FC-1", precoCusto: 10, precoCompra: 3.5, padrao: true, produto: { id: BLING_ID }, fornecedor: { id: ID_CNPJ } }),
      );
      const escritasAntes = escritasDe(diferente).length;
      const deNovo = await sincronizarProduto(produto.id, diferente);
      conferir("e a sincronizacao seguinte nao escreve nada (o vinculo ja esta igual)", [deNovo.ok, escritasDe(diferente).length - escritasAntes, diferente.estado.vinculos.size], [true, 0, 1]);

      // Campo vazio no Rise nunca apaga o do Bling: o vinculo sem codigo, descricao e custo no Rise
      // nao difere de um vinculo do Bling que tem os tres.
      const vazio = await criarNoRise("ZZ-BS-F3", { fornecedores: { create: [{ fornecedorId: fCnpj.id, padrao: true }] } });
      const comDados = novoFalso({ produtos: [noBling("ZZ-BS-F3")], contatos: contatosDoBling(), vinculos: [vinculoNoBling({ codigo: "B1", descricao: "d", precoCusto: 5 })] });
      const naoApaga = await sincronizarProduto(vazio.id, comDados);
      conferir("vinculo com campos vazios no Rise: nao conta como diferente, nada e escrito", [naoApaga.ok, escritasDe(comDados).length], [true, 0]);
    }

    // --- Custo da varredura ao Bling (23/10/2026): so o vinculo, sem PATCH, e o "!" nao acende ---
    {
      const produto = await criarNoRise("ZZ-BS-F8", {
        fornecedores: { create: [{ fornecedorId: fCnpj.id, codigo: "FC-8", descricao: "https://exemplo.com/fc", precoCusto: "10.00", padrao: true }] },
      });
      const vinculo = { id: 17100000008, descricao: "https://exemplo.com/fc", codigo: "FC-8", precoCusto: 10, precoCompra: 4, padrao: true, produto: { id: BLING_ID }, fornecedor: { id: ID_CNPJ } };
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-F8")], contatos: contatosDoBling(), vinculos: [vinculo] });
      conferir("custo ao Bling: sincronizado antes", (await sincronizarProduto(produto.id, falso)).ok, true);
      conferir("custo ao Bling: em dia depois de sincronizar", [...(await produtosEmDiaComOBling([produto.id]))], [produto.id]);

      // A varredura muda o custo: deixa de estar em dia (e por isso o em-dia e conferido ANTES).
      await prisma.produtoFornecedor.updateMany({ where: { produtoId: produto.id }, data: { precoCusto: "10.20" } });
      conferir("custo ao Bling: com o custo novo, o produto deixa de estar em dia", (await produtosEmDiaComOBling([produto.id])).size, 0);

      // A tela do Bling mostra a diferenca do fornecedor (o "!" sem diferenca na tela, visto no 100101 em 23/10/2026).
      const tela = await lerParaPopup(produto.id, falso);
      conferir(
        "tela do Bling: o custo do fornecedor aparece como diferente (Bling 10, Rise 10,20)",
        [tela.fornecedores?.itens?.[0]?.situacao, tela.fornecedores?.itens?.[0]?.diferencas],
        ["diferente", [{ campo: "precoCusto", rise: 10.2, bling: 10 }]],
      );

      const escritasAntes = escritasDe(falso).length;
      const resultado = await enviarCustoDoFornecedor(produto.id, falso);
      const novas = escritasDe(falso).slice(escritasAntes);
      conferir("custo ao Bling: ok, um vinculo enviado", [resultado.ok, resultado.enviados], [true, 1]);
      conferir(
        "custo ao Bling: UMA escrita, o PUT do vinculo com o custo novo e o precoCompra como estava; nenhum PATCH de produto",
        [novas.length, novas[0]?.metodo, novas[0]?.caminho, novas[0]?.corpo?.precoCusto, novas[0]?.corpo?.precoCompra],
        [1, "PUT", "/produtos/fornecedores/17100000008", 10.2, 4],
      );
      const depois = await ler(produto.id);
      conferir("custo ao Bling: a assinatura e a de hoje (sem o '!')", depois.blingAssinatura === (await assinaturaAtual(produto.id)), true);
      conferir("custo ao Bling: em dia de novo", [...(await produtosEmDiaComOBling([produto.id]))], [produto.id]);

      // Varios de uma vez: falha de um nao para os outros.
      const lote = await enviarCustosAoBling(["a", "b"], { enviar: async (id) => (id === "a" ? { ok: false, erro: "fora do ar" } : { ok: true }) });
      conferir("custo ao Bling em lote: conta os enviados e as falhas", [lote.enviados, lote.falhas], [1, [{ produtoId: "a", erro: "fora do ar" }]]);
    }

    // --- Falha no vinculo de um fornecedor: os outros seguem, mas a assinatura nao avanca ---
    {
      const produto = await criarNoRise("ZZ-BS-F4", {
        fornecedores: { create: [{ fornecedorId: fCnpj.id, codigo: "FC-1", padrao: true }, { fornecedorId: fNome.id, codigo: "FN-1" }] },
      });
      const falso = novoFalso({
        produtos: [noBling("ZZ-BS-F4", { preco: 95 })],
        contatos: contatosDoBling(),
        falhas: [{ metodo: "POST", caminho: "/produtos/fornecedores", status: 400, mensagem: "Fornecedor recusado pelo Bling", vezes: 1 }],
      });
      const resultado = await sincronizarProduto(produto.id, falso);
      conferir(
        "falha no vinculo: ok false, e o erro diz qual fornecedor e a mensagem do Bling",
        [resultado.ok, casaTexto(resultado.erro, /ZZ Teste BS Forn CNPJ/), casaTexto(resultado.erro, /Fornecedor recusado pelo Bling/), casaTexto(resultado.erro, /ZZ Teste BS Forn Nome/)],
        [false, true, true, false],
      );
      conferir(
        "falha no vinculo: o outro fornecedor segue e e enviado, e o que falhou nao e repetido",
        [resultado.fornecedores.enviados, doMetodo(falso, "POST").map((chamada) => chamada.corpo.fornecedor.id)],
        [1, [ID_CNPJ, ID_NOME]],
      );
      conferir("falha no vinculo: o PATCH dos campos ja tinha ido, entao alterados e a copia ficam", [resultado.alterados, (await copiasDe(produto.id)).length], [[{ campo: "preco", de: 95, para: 90 }], 1]);
      const depois = await ler(produto.id);
      conferir("falha no vinculo: a assinatura e a data NAO sao gravadas", [depois.blingAssinatura, depois.blingSincronizadoEm], [null, null]);
    }

    // --- A conta sem o tipo de contato Fornecedor: nada e criado ---
    {
      const produto = await criarNoRise("ZZ-BS-F5", { fornecedores: { create: [{ fornecedorId: fNovo.id }] } });
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-F5")], tiposDeContato: [{ id: 5, descricao: "Cliente" }] });
      const resultado = await sincronizarProduto(produto.id, falso);
      conferir("sem o tipo Fornecedor no Bling: ok false, o erro diz isso, e nenhum contato nem vinculo e criado", [resultado.ok, casaTexto(resultado.erro, /tipo de contato Fornecedor/), escritasDe(falso).length], [false, true, 0]);
    }

    // --- PATCH com falha 400: nada de copia, nada de assinatura, e para ali ---
    {
      const anterior = new Date("2026-10-01T12:00:00Z");
      const produto = await criarNoRise("ZZ-BS-E5", {
        blingAssinatura: "assinatura-antiga",
        blingSincronizadoEm: anterior,
        fornecedores: { create: [{ fornecedorId: fCnpj.id, codigo: "FC-1", padrao: true }] },
      });
      const falso = novoFalso({
        produtos: [noBling("ZZ-BS-E5", { preco: 95 })],
        contatos: contatosDoBling(),
        falhas: [{ metodo: "PATCH", caminho: "/produtos/", status: 400, mensagem: "Preço invalido" }],
      });
      const resultado = await sincronizarProduto(produto.id, falso);
      conferir("PATCH com falha 400: ok false, e o erro traz o HTTP e a mensagem do Bling", [resultado.ok, casaTexto(resultado.erro, /HTTP 400/), casaTexto(resultado.erro, /Preco invalido/)], [false, true, true]);
      conferir("PATCH com falha: nada alterado, e erro vem logo depois de ok", [resultado.alterados, Object.keys(resultado)], [[], ["ok", "erro", "alterados", "fornecedores"]]);
      conferir("PATCH com falha: para ali, sem repetir a escrita nem seguir para os fornecedores", rotasDe(falso), ["exigirEscrita ZZ-BS-E5", "GET /produtos", `GET /produtos/${BLING_ID}`, `PATCH /produtos/${BLING_ID}`]);
      const depois = await ler(produto.id);
      conferir("PATCH com falha: a assinatura e a data NAO mudam", [depois.blingAssinatura, depois.blingSincronizadoEm.getTime()], ["assinatura-antiga", anterior.getTime()]);
      conferir("PATCH com falha: nenhuma copia gravada", (await copiasDe(produto.id)).length, 0);
    }

    // --- Nome acima do limite do Bling (120): recusa, nunca corta ---
    {
      const produto = await criarNoRise("ZZ-BS-E6", { tituloBase: "N".repeat(121) });
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-E6")] });
      const resultado = await sincronizarProduto(produto.id, falso);
      conferir(
        "nome com 121 caracteres: recusa (limite do Bling), sem PATCH e sem cortar o nome",
        [resultado.ok, casaTexto(resultado.erro, /120/), doMetodo(falso, "PATCH").length, falso.produto(BLING_ID).nome],
        [false, true, 0, "Motor de teste do envio"],
      );
      conferir("nome com 121: nada gravado no Rise", [(await ler(produto.id)).blingAssinatura, (await copiasDe(produto.id)).length], [null, 0]);
      await prisma.produto.update({ where: { id: produto.id }, data: { tituloBase: "N".repeat(120) } });
      const limite = await sincronizarProduto(produto.id, falso);
      conferir("nome com 120 caracteres passa, e o PATCH leva o nome inteiro", [limite.ok, doMetodo(falso, "PATCH").map((chamada) => chamada.corpo)], [true, [{ nome: "N".repeat(120) }]]);
    }

    // --- O codigo nao existe, existe duas vezes, ou o produto nao existe no Rise ---
    {
      const produto = await criarNoRise("ZZ-BS-E7");
      const vazio = novoFalso();
      const naoExiste = await sincronizarProduto(produto.id, vazio);
      // A busca so ve ativos: a mensagem lembra que o codigo pode estar inativo no Bling, para o
      // operador nao criar um duplicado de um produto que so foi inativado.
      conferir(
        "codigo que nao e achado entre os ativos do Bling: ok false, fala do inativo e do Cadastrar no Bling, nenhuma escrita",
        [naoExiste.ok, naoExiste.erro, escritasDe(vazio).length],
        [false, "O código não foi achado entre os produtos ativos do Bling. Se ele está inativo lá, reative-o e use Sincronizar; senão use Cadastrar no Bling.", 0],
      );
      const duplicado = novoFalso({ produtos: [noBling("ZZ-BS-E7"), noBling("zz-bs-e7", { id: BLING_ID + 1 })] });
      const dois = await sincronizarProduto(produto.id, duplicado);
      conferir("dois produtos com o codigo no Bling: ok false citando 'mais de um', e nenhuma escrita", [dois.ok, casaTexto(dois.erro, /mais de um/), escritasDe(duplicado).length], [false, true, 0]);
      const semUso = novoFalso();
      const semProduto = await sincronizarProduto("id-que-nao-existe", semUso);
      conferir("produto que nao existe no Rise: ok false, e o Bling nem e chamado", [semProduto.ok, casaTexto(semProduto.erro, /Produto nao encontrado/), semUso.chamadas.length], [false, true, 0]);
      conferir("nada foi gravado no Rise", [(await ler(produto.id)).blingAssinatura, (await ler(produto.id)).blingSincronizadoEm], [null, null]);
      conferir("sincronizarProduto e cadastrarNoBling: o cliente e opcional (o padrao e o clienteBling())", [sincronizarProduto.length, cadastrarNoBling.length], [1, 1]);
    }

    // --- Codigo fora da lista liberada: recusa antes de QUALQUER chamada ---
    {
      const produto = await criarNoRise("ZZ-BS-E8");
      const restrito = novoFalso({ codigosLiberados: ["ZZ-OUTRO"], produtos: [noBling("ZZ-BS-E8", { preco: 95 })] });
      const sincronizar = await sincronizarProduto(produto.id, restrito);
      conferir("codigo fora da lista liberada: sincronizar recusa sem NENHUMA chamada", [sincronizar.ok, casaTexto(sincronizar.erro, /nao esta na lista de codigos liberados/), restrito.chamadas.length], [false, true, 0]);
      const cadastrar = await cadastrarNoBling(produto.id, restrito);
      conferir("codigo fora da lista liberada: cadastrar tambem", [cadastrar.ok, casaTexto(cadastrar.erro, /nao esta na lista de codigos liberados/), restrito.chamadas.length], [false, true, 0]);
      conferir("a trava foi pedida com o sku do Rise, nas duas", restrito.escritasExigidas, ["ZZ-BS-E8", "ZZ-BS-E8"]);
      const depois = await ler(produto.id);
      conferir("codigo fora da lista: nada gravado no Rise", [depois.blingAssinatura, depois.blingId], [null, null]);
    }

    // --- Cadastrar no Bling ---
    {
      const semPreço = await criarNoRise("ZZ-BS-C1", { precoVenda: null });
      const falso = novoFalso();
      const recusa = await cadastrarNoBling(semPreço.id, falso);
      conferir("cadastrar sem preco: ok false com a mensagem de validar, e nenhum POST", [recusa.ok, casaTexto(recusa.erro, /preco de venda/), doMetodo(falso, "POST").length, (await ler(semPreço.id)).blingId], [false, true, 0, null]);
      conferir("cadastrar recusado: o resultado tem so ok e erro", Object.keys(recusa), ["ok", "erro"]);
    }
    {
      const produto = await criarNoRise("ZZ-BS-C2");
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-C2")] });
      const jaExiste = await cadastrarNoBling(produto.id, falso);
      conferir("cadastrar o que ja existe no Bling: ok false, manda usar Sincronizar, sem escrita", [jaExiste.ok, casaTexto(jaExiste.erro, /ja existe no Bling; use Sincronizar/), escritasDe(falso).length], [false, true, 0]);
    }
    {
      const produto = await criarNoRise("ZZ-BS-C3", { tituloBase: "N".repeat(121) });
      const falso = novoFalso();
      const longo = await cadastrarNoBling(produto.id, falso);
      conferir("cadastrar com nome de 121 caracteres: recusa sem POST", [longo.ok, casaTexto(longo.erro, /120/), escritasDe(falso).length], [false, true, 0]);
    }
    {
      const produto = await criarNoRise("ZZ-BS-C4", {
        fornecedores: { create: [{ fornecedorId: fCnpj.id, codigo: "FC-1", precoCusto: "10.00", padrao: true }, { fornecedorId: fSem.id }] },
      });
      const falso = novoFalso({ contatos: contatosDoBling() });
      const resultado = await cadastrarNoBling(produto.id, falso);
      const criado = falso.produto("ZZ-BS-C4");
      conferir("cadastrar com tudo: ok, e o blingId e o id do produto criado no Bling", [resultado.ok, typeof resultado.blingId, resultado.blingId === criado?.id, Object.keys(resultado)], [true, "number", true, ["ok", "blingId"]]);
      const depois = await ler(produto.id);
      conferir(
        "cadastrar: grava Produto.blingId (texto), a assinatura e a data, sem mexer no atualizadoEm",
        [depois.blingId, depois.blingAssinatura === (await assinaturaAtual(produto.id)), depois.blingSincronizadoEm instanceof Date, depois.atualizadoEm.getTime()],
        [String(resultado.blingId), true, true, produto.atualizadoEm.getTime()],
      );
      const posts = doMetodo(falso, "POST");
      conferir(
        "cadastrar: POST /produtos e depois o vinculo no id criado (o fornecedor sem CNPJ fica de fora)",
        posts.map((chamada) => [chamada.caminho, chamada.caminho === "/produtos" ? chamada.corpo.codigo : [chamada.corpo.produto.id === resultado.blingId, chamada.corpo.fornecedor.id]]),
        [["/produtos", "ZZ-BS-C4"], ["/produtos/fornecedores", [true, ID_CNPJ]]],
      );
      conferir("cadastrar: o corpo do POST e o montarCorpoDeCadastro do Rise normalizado", posts[0].corpo, montarCorpoDeCadastro("ZZ-BS-C4", normalizarDoRise(await lerProdutoDoRise(produto.id))));
      conferir("cadastrar: exigirEscrita e a primeira chamada", falso.chamadas[0], { metodo: "exigirEscrita", caminho: "ZZ-BS-C4" });
      conferir("cadastrar: o produto criado no Bling tem o nome, o preco, o codigo e a situacao do Rise", [criado.nome, criado.preco, criado.codigo, criado.situacao], ["Motor de teste do envio", 90, "ZZ-BS-C4", "A"]);
      // Ida e volta: logo depois de cadastrar, sincronizar nao acha diferenca nem reescreve o vinculo.
      const depoisDoCadastro = await sincronizarProduto(produto.id, falso);
      conferir(
        "sincronizar logo depois do cadastro: ok, sem PATCH e sem escrever o vinculo de novo",
        [depoisDoCadastro.ok, depoisDoCadastro.alterados, doMetodo(falso, "PATCH").length, doMetodo(falso, "PUT").length, doMetodo(falso, "POST").length],
        [true, [], 0, 0, 2],
      );
    }
    {
      const produto = await criarNoRise("ZZ-BS-C5");
      const falso = novoFalso();
      const [a, b] = await Promise.all([cadastrarNoBling(produto.id, falso), cadastrarNoBling(produto.id, falso)]);
      conferir(
        "cadastrar com clique duplo ao mesmo tempo: um cadastra e o outro e recusado (nunca dois produtos no Bling)",
        [[a.ok, b.ok].sort(), doMetodo(falso, "POST").filter((chamada) => chamada.caminho === "/produtos").length, casaTexto((a.ok ? b : a).erro, /em andamento/)],
        [[false, true], 1, true],
      );
      const depois = await cadastrarNoBling(produto.id, falso);
      conferir("cadastrar de novo depois: ja existe, use Sincronizar", [depois.ok, casaTexto(depois.erro, /ja existe/)], [false, true]);
    }
    {
      const produto = await criarNoRise("ZZ-BS-C6");
      const falso = novoFalso({ falhas: [{ metodo: "POST", caminho: "/produtos", status: 400, mensagem: "Codigo invalido" }] });
      const recusado = await cadastrarNoBling(produto.id, falso);
      const depois = await ler(produto.id);
      conferir(
        "cadastrar com o POST recusado: ok false com a mensagem do Bling, sem blingId nem assinatura",
        [recusado.ok, casaTexto(recusado.erro, /Codigo invalido/), "blingId" in recusado, depois.blingId, depois.blingAssinatura],
        [false, true, false, null, null],
      );
      conferir("cadastrar com o POST recusado: nao tenta de novo", doMetodo(falso, "POST").length, 1);
    }

    // --- Cadastrar quando o codigo existe INATIVO no Bling ---
    // A busca por codigo so ve ativos. O `blingId` guardado (da importacao) serve so de SINAL: se
    // ele aponta para um produto do mesmo codigo que nao foi excluido, criar outro duplicaria o
    // produto (o novo nasceria sem estoque, fotos e anuncios, que ficam no inativo). Nunca e o alvo
    // de escrita nenhuma.
    {
      const MENSAGEM_INATIVO = "Este código existe no Bling como produto inativo: reative-o lá e use Sincronizar. Nada foi criado.";
      const ID_GUARDADO = 15000000301;
      const postsDeProduto = (falso) => doMetodo(falso, "POST").filter((chamada) => chamada.caminho === "/produtos");

      // Inativo: nao aparece na busca por codigo, mas responde ao GET por id (como o Bling real).
      {
        const produto = await criarNoRise("ZZ-BS-C7", { blingId: String(ID_GUARDADO) });
        const falso = novoFalso({ produtos: [noBling("ZZ-BS-C7", { id: ID_GUARDADO, situacao: "I" })] });
        conferir(
          "falso: o produto inativo nao aparece em GET /produtos?codigos[]= mas responde a GET /produtos/{id}",
          [(await falso.get("/produtos", { "codigos[]": ["ZZ-BS-C7"] })).dados.data, (await falso.get(`/produtos/${ID_GUARDADO}`)).dados.data.situacao],
          [[], "I"],
        );
        falso.chamadas.length = 0;
        const recusado = await cadastrarNoBling(produto.id, falso);
        conferir("cadastrar com o codigo INATIVO no Bling (blingId guardado): ok false com a mensagem, sem criar nada", [recusado.ok, recusado.erro, "blingId" in recusado], [false, MENSAGEM_INATIVO, false]);
        conferir(
          "cadastrar com o codigo inativo: exigirEscrita, a busca, a busca entre os inativos (que ja o acha) e NENHUM POST",
          [rotasDe(falso), postsDeProduto(falso).length, escritasDe(falso).length],
          [["exigirEscrita ZZ-BS-C7", "GET /produtos", "GET /produtos"], 0, 0],
        );
        const depois = await ler(produto.id);
        conferir("cadastrar com o codigo inativo: o Rise fica como estava (blingId, assinatura)", [depois.blingId, depois.blingAssinatura, depois.blingSincronizadoEm], [String(ID_GUARDADO), null, null]);
      }

      // Excluido (situacao "E"): o codigo esta livre, o cadastro segue.
      {
        const produto = await criarNoRise("ZZ-BS-C8", { blingId: String(ID_GUARDADO) });
        const falso = novoFalso({ produtos: [noBling("ZZ-BS-C8", { id: ID_GUARDADO, situacao: "E" })] });
        const cadastrado = await cadastrarNoBling(produto.id, falso);
        conferir(
          "cadastrar com o blingId apontando para um produto EXCLUIDO: cadastra, num id novo",
          [cadastrado.ok, postsDeProduto(falso).length, cadastrado.blingId !== ID_GUARDADO, (await ler(produto.id)).blingId],
          [true, 1, true, String(cadastrado.blingId)],
        );
        conferir("e exigirEscrita veio antes de tudo (e do POST)", [falso.chamadas[0].metodo, falso.chamadas.findIndex((chamada) => chamada.metodo === "POST") > 0], ["exigirEscrita", true]);
      }

      // 404: o produto guardado foi apagado de verdade; o cadastro segue.
      {
        const produto = await criarNoRise("ZZ-BS-C9", { blingId: "15000009999" });
        const falso = novoFalso();
        const cadastrado = await cadastrarNoBling(produto.id, falso);
        conferir(
          "cadastrar com o blingId guardado dando 404: cadastra normalmente",
          [cadastrado.ok, rotasDe(falso).slice(0, 5), postsDeProduto(falso).length],
          [true, ["exigirEscrita ZZ-BS-C9", "GET /produtos", "GET /produtos", "GET /produtos/15000009999", "POST /produtos"], 1],
        );
      }

      // O id guardado e hoje de OUTRO codigo (inativo ou nao): nao diz nada sobre este; o cadastro segue.
      {
        const produto = await criarNoRise("ZZ-BS-CA", { blingId: String(ID_GUARDADO) });
        const falso = novoFalso({ produtos: [noBling("ZZ-BS-OUTRO", { id: ID_GUARDADO, situacao: "I" })] });
        const cadastrado = await cadastrarNoBling(produto.id, falso);
        conferir("cadastrar com o blingId guardado apontando para um produto de OUTRO codigo: cadastra", [cadastrado.ok, postsDeProduto(falso).length, falso.produto(ID_GUARDADO).codigo], [true, 1, "ZZ-BS-OUTRO"]);
      }

      // Qualquer outro erro no GET do blingId: na duvida, nao cria. (Sem o produto no falso: inativo, ele
      // ja seria achado pela busca entre os inativos, antes deste GET.)
      {
        const produto = await criarNoRise("ZZ-BS-CB", { blingId: String(ID_GUARDADO) });
        const falso = novoFalso({
          produtos: [],
          falhas: [{ metodo: "GET", caminho: `/produtos/${ID_GUARDADO}`, status: 500, mensagem: "Erro interno" }],
        });
        const recusado = await cadastrarNoBling(produto.id, falso);
        conferir(
          "cadastrar com o GET do blingId guardado dando 500: ok false com o HTTP, e nenhum POST",
          [recusado.ok, casaTexto(recusado.erro, /HTTP 500/), casaTexto(recusado.erro, /Nada foi criado/), escritasDe(falso).length],
          [false, true, true, 0],
        );
        const semRede = await cadastrarNoBling(produto.id, {
          ...falso,
          get: async (caminho, params) => (caminho === `/produtos/${ID_GUARDADO}` ? Promise.reject(new Error("fetch failed")) : falso.get(caminho, params)),
        });
        conferir("e com a rede caindo nesse GET: ok false, sem POST", [semRede.ok, casaTexto(semRede.erro, /fetch failed/), escritasDe(falso).length], [false, true, 0]);
      }

      // Sem blingId guardado e sem inativo com o codigo: cadastra, so com a busca entre os inativos a mais.
      {
        const produto = await criarNoRise("ZZ-BS-CC");
        const falso = novoFalso({ produtos: [noBling("ZZ-BS-OUTRO", { id: ID_GUARDADO, situacao: "I" })] });
        const cadastrado = await cadastrarNoBling(produto.id, falso);
        conferir(
          "cadastrar sem blingId guardado: a busca, a busca entre os inativos (criterio 3) e o POST, sem ler produto por id",
          [cadastrado.ok, rotasDe(falso).slice(0, 4), consultaDaChamada(falso.chamadas.filter((c) => c.metodo === "GET")[1]).criterio],
          [true, ["exigirEscrita ZZ-BS-CC", "GET /produtos", "GET /produtos", "POST /produtos"], ["3"]],
        );
      }

      // Revisao final: inativo SEM blingId guardado (o produto criado a mao no Rise). Antes so a mensagem
      // do Sincronizar avisava; agora a busca entre os inativos recusa o cadastro.
      {
        const produto = await criarNoRise("ZZ-BS-CD");
        const falso = novoFalso({ produtos: [noBling("ZZ-BS-CD", { id: ID_GUARDADO, situacao: "I" })] });
        const recusado = await cadastrarNoBling(produto.id, falso);
        conferir(
          "cadastrar com o codigo INATIVO no Bling e SEM blingId guardado: ok false com a mensagem, nenhum POST",
          [recusado.ok, recusado.erro, postsDeProduto(falso).length, escritasDe(falso).length, (await ler(produto.id)).blingId],
          [false, MENSAGEM_INATIVO, 0, 0, null],
        );
      }

      // A busca entre os inativos falhando (500) ou vindo sem lista: na duvida, nao cria.
      {
        const produto = await criarNoRise("ZZ-BS-CE");
        const falso = novoFalso({ falhas: [{ metodo: "GET", caminho: "/produtos", status: 500, mensagem: "Erro interno", depois: 1 }] });
        const recusado = await cadastrarNoBling(produto.id, falso);
        conferir("cadastrar com a busca entre os inativos dando 500: ok false com o HTTP, nenhum POST", [recusado.ok, casaTexto(recusado.erro, /HTTP 500/), escritasDe(falso).length], [false, true, 0]);

        let buscas = 0;
        const semLista = await cadastrarNoBling(produto.id, {
          ...falso,
          get: async (caminho, params) => (caminho === "/produtos" && ++buscas === 2 ? { ok: true, status: 200, dados: { data: {} } } : novoFalso().get(caminho, params)),
        });
        conferir("e com a busca entre os inativos vindo 200 sem lista: ok false, nenhum POST", [semLista.ok, casaTexto(semLista.erro, /sem a lista/), escritasDe(falso).length], [false, true, 0]);
      }

      // Revisao final: a busca por codigo (a porta do cadastro) vindo 200 SEM lista falha fechada.
      {
        const produto = await criarNoRise("ZZ-BS-CF");
        const falso = novoFalso();
        const comCorpoEstranho = { ...falso, get: async (caminho, params) => (caminho === "/produtos" ? { ok: true, status: 200, dados: { data: {} } } : falso.get(caminho, params)) };
        let lancou = null;
        try {
          await buscarNoBling(comCorpoEstranho, "ZZ-BS-CF");
        } catch (erro) {
          lancou = erro.message;
        }
        conferir("buscarNoBling: 200 sem a lista de produtos LANCA (nao vira nao_existe)", lancou, "O Bling respondeu a busca sem a lista de produtos. Tente de novo.");
        const recusado = await cadastrarNoBling(produto.id, comCorpoEstranho);
        conferir("cadastrar com a busca vindo 200 sem lista: ok false, nenhum POST", [recusado.ok, escritasDe(falso).length], [false, 0]);
      }
    }

    // --- Emenda 11, sobre TODOS os falsos do bloco ---
    {
      const PROIBIDAS = ["midia", "fornecedor", "actionEstoque", "imagemURL", "categoria", "variacoes", "estrutura", "camposCustomizados"];
      const corposDeProduto = usados.flatMap((falso) =>
        falso.chamadas.filter((chamada) => (chamada.metodo === "PATCH" && /^\/produtos\/\d+$/.test(chamada.caminho)) || (chamada.metodo === "POST" && chamada.caminho === "/produtos")),
      );
      conferir("Emenda 11: houve PATCH e POST de produto para conferir", [corposDeProduto.some((c) => c.metodo === "PATCH"), corposDeProduto.some((c) => c.metodo === "POST")], [true, true]);
      conferir(
        "Emenda 11: nenhum corpo de PATCH/POST de produto leva chave proibida (nem codigo ou situacao no PATCH)",
        corposDeProduto.flatMap((chamada) =>
          [...PROIBIDAS, ...(chamada.metodo === "PATCH" ? ["codigo", "situacao"] : [])].filter((chave) => chave in (chamada.corpo ?? {})).map((chave) => `${chamada.metodo} ${chave}`),
        ),
        [],
      );
      conferir(
        "Emenda 11: em todo falso que recebeu escrita, exigirEscrita veio antes da primeira",
        usados
          .filter((falso) => escritasDe(falso).length > 0)
          .every((falso) => {
            const trava = falso.chamadas.findIndex((chamada) => chamada.metodo === "exigirEscrita");
            const escrita = falso.chamadas.findIndex((chamada) => ESCRITAS.includes(chamada.metodo));
            return trava !== -1 && trava < escrita;
          }),
        true,
      );
      conferir(
        "Emenda 11: todo PATCH foi no id achado pela busca por codigo",
        usados.flatMap((falso) => doMetodo(falso, "PATCH")).every((chamada) => chamada.caminho === `/produtos/${BLING_ID}`),
        true,
      );
    }
  }

  // -------------------------------------------------------------------------
  // Estoque: ajustes ao Bling e leitura dos saldos (Tarefa 9)
  // -------------------------------------------------------------------------
  {
    console.log("\nEstoque");
    await limpar();

    const casaTexto = (texto, regex) => typeof texto === "string" && regex.test(texto.normalize("NFD").replace(/\p{M}/gu, ""));
    const ESCRITAS = ["POST", "PUT", "PATCH"];
    const doMetodo = (falso, metodo) => falso.chamadas.filter((chamada) => chamada.metodo === metodo);
    const escritasDe = (falso) => falso.chamadas.filter((chamada) => ESCRITAS.includes(chamada.metodo));
    const rotasDe = (falso) => falso.chamadas.map((chamada) => `${chamada.metodo} ${chamada.caminho}`);
    const postsDeEstoque = (falso) => doMetodo(falso, "POST").filter((chamada) => chamada.caminho === "/estoques");
    const leiturasDeSaldo = (falso) => doMetodo(falso, "GET").filter((chamada) => chamada.caminho === "/estoques/saldos");
    // Todo falso dos ajustes fica guardado: no fim, os corpos de POST /estoques de todos eles sao
    // conferidos contra as chaves proibidas e a ordem da trava (Emenda 11).
    const usados = [];
    const novoFalso = (opcoes) => {
      const falso = criarBlingFalso(opcoes);
      usados.push(falso);
      return falso;
    };

    const ID_NO_BLING = 15000000401;
    // Os depositos padrao do falso sao os da conta real: "Fisico" (o padrao) e "Virtual".
    const FISICO = 14200000001;
    const VIRTUAL = 14200000002;
    const noBling = (codigo, extra = {}) => ({ id: ID_NO_BLING, codigo, nome: "Sensor de teste do estoque", preco: 10, ...extra });
    const lancamento = (operacao, quantidade, deposito = FISICO) => ({ produto: { id: ID_NO_BLING }, deposito: { id: deposito }, operacao, quantidade });

    // Os ajustes nascem com criadoEm explicito e crescente: a ordem de envio e a de criadoEm, e dois
    // movimentos criados no mesmo milissegundo empatariam. A data fica no passado: um "ja enviado"
    // com data futura pareceria enviado DURANTE a leitura dos saldos.
    const BASE = Date.parse("2026-10-01T10:00:00Z");
    const criarComPendentes = async (sku, ajustes, extra = {}) => {
      const produto = await prisma.produto.create({ data: { sku, tituloBase: "Sensor de teste do estoque", estoque: 7, ...extra } });
      for (const [indice, [tipo, quantidade]] of ajustes.entries()) {
        await prisma.movimentoEstoque.create({
          data: { produtoId: produto.id, tipo, quantidade, saldoAnterior: 0, saldoNovo: 0, criadoEm: new Date(BASE + indice * 1000) },
        });
      }
      return produto;
    };
    const movimentosDe = (produtoId) => prisma.movimentoEstoque.findMany({ where: { produtoId }, orderBy: [{ criadoEm: "asc" }, { id: "asc" }] });
    const marcados = async (produtoId) => (await movimentosDe(produtoId)).map((movimento) => movimento.enviadoAoBlingEm instanceof Date);
    const ler = (id) => prisma.produto.findUnique({ where: { id } });

    // --- ENTRADA 3 e SAIDA 1: UM POST com o saldo liquido (entrada de 2), no deposito padrao (pedido do dono em
    // 22/11/2026: um a um, a saida antiga batia no Bling em 0 e travava os outros, que somavam zero) ---
    {
      // O blingId guardado e velho de proposito: o alvo do lancamento e o id da busca por codigo (Emenda 11).
      const produto = await criarComPendentes("ZZ-BS-K1", [["ENTRADA", 3], ["SAIDA", 1]], { blingId: "424242" });
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-K1")], saldos: { "ZZ-BS-K1": 5 } });
      const cliente = falso;
      const movimentosAntes = await prisma.movimentoEstoque.count({ where: { produtoId: produto.id } });

      const resultado = await enviarAjustesDeEstoque(produto.id, cliente);
      conferir("ENTRADA 3 e SAIDA 1: ok, os 2 resolvidos e 0 restantes", resultado, { ok: true, enviados: 2, restantes: 0 });
      conferir(
        "UM POST /estoques com o liquido (entrada de 2), no id da busca (nao no blingId guardado), no deposito padrao e so com as chaves do contrato",
        postsDeEstoque(falso).map((chamada) => chamada.corpo),
        [lancamento("E", 2)],
      );
      conferir(
        "rotas: exigirEscrita primeiro, a busca por codigo, a leitura, os depositos, o POST e a releitura do saldo",
        rotasDe(falso),
        ["exigirEscrita ZZ-BS-K1", "GET /produtos", `GET /produtos/${ID_NO_BLING}`, "GET /depositos", "POST /estoques", "GET /estoques/saldos"],
      );
      conferir("a releitura pede o saldo pelo codigo do Rise (codigos[])", consultaDaChamada(leiturasDeSaldo(falso)[0])["codigos[]"], ["ZZ-BS-K1"]);
      conferir("os dois enviadoAoBlingEm preenchidos", await marcados(produto.id), [true, true]);
      conferir("o Bling ficou com 5 + 3 - 1 = 7", falso.saldo("ZZ-BS-K1"), 7);
      const depois = await ler(produto.id);
      conferir(
        "releitura: grava blingSaldo 7, nao mexe no estoque do Rise (ja refletia os ajustes) nem no atualizadoEm, e o blingId guardado fica",
        [depois.blingSaldo, depois.estoque, depois.atualizadoEm.getTime(), depois.blingId],
        [7, 7, produto.atualizadoEm.getTime(), "424242"],
      );
      conferir("nenhum MovimentoEstoque criado nem apagado", await prisma.movimentoEstoque.count({ where: { produtoId: produto.id } }), movimentosAntes);

      // Clique seguinte, depois de terminar: nada pendente, nada sai.
      const chamadasAntes = falso.chamadas.length;
      const segundo = await enviarAjustesDeEstoque(produto.id, falso);
      conferir("enviar de novo: ok, 0 enviados e 0 restantes", segundo, { ok: true, enviados: 0, restantes: 0 });
      conferir("enviar de novo: so a trava, sem depositos, sem POST e sem releitura", rotasDe(falso).slice(chamadasAntes), ["exigirEscrita ZZ-BS-K1"]);
    }

    // --- Kit (composicao) importado como produto (07/10/2026): estoque VIRTUAL nao recebe ajuste ---
    {
      const virtual = await criarComPendentes("ZZ-BS-KITV", [["ENTRADA", 2]]);
      const falsoVirtual = novoFalso({ produtos: [noBling("ZZ-BS-KITV", { formato: "E", estrutura: { tipoEstoque: "V", componentes: [] } })] });
      const recusado = await enviarAjustesDeEstoque(virtual.id, falsoVirtual);
      // `casaTexto` compara sem acento: a expressao vai sem acento tambem.
      conferir(
        "kit com estoque VIRTUAL: ok false com o motivo, nenhum POST /estoques e o ajuste segue pendente",
        [recusado.ok, casaTexto(recusado.erro, /composicao \(kit\)/), postsDeEstoque(falsoVirtual).length, await marcados(virtual.id)],
        [false, true, 0, [false]],
      );

      const fisico = await criarComPendentes("ZZ-BS-KITF", [["ENTRADA", 2]]);
      const falsoFisico = novoFalso({ produtos: [noBling("ZZ-BS-KITF", { formato: "E", estrutura: { tipoEstoque: "F", componentes: [] } })] });
      const enviado = await enviarAjustesDeEstoque(fisico.id, falsoFisico);
      conferir("kit com estoque PROPRIO (F): o ajuste vai normalmente", [enviado.ok, postsDeEstoque(falsoFisico).length, await marcados(fisico.id)], [true, 1, [true]]);
    }

    // --- BALANCO 12 define o VIRTUAL (pedido do dono em 25/11/2026): com 2 de reserva, o B vai com o fisico 14 ---
    {
      const produto = await criarComPendentes("ZZ-BS-K2", [["BALANCO", 12]]);
      // Codigo em outra caixa no Bling, e 2 de reserva (fisico 5, virtual 3).
      const falso = novoFalso({ produtos: [noBling("zz-bs-k2")], saldos: { "zz-bs-k2": { virtual: 3, fisico: 5 } } });
      const resultado = await enviarAjustesDeEstoque(produto.id, falso);
      conferir("BALANCO 12 com 2 reservados: ok, um POST com operacao B e o fisico 14 (12 + 2)", [resultado, postsDeEstoque(falso).map((chamada) => chamada.corpo)], [{ ok: true, enviados: 1, restantes: 0 }, [lancamento("B", 14)]]);
      conferir(
        "o codigo do Bling em outra caixa e o mesmo produto, e a releitura grava o VIRTUAL, igual a contagem (12)",
        [(await ler(produto.id)).blingSaldo, (await marcados(produto.id))],
        [12, [true]],
      );
    }

    // --- O caso do 121607 (25/11/2026): fisico 14, 447 reservados (virtual -433), contagem 14 -> B 461, virtual 14 ---
    {
      const produto = await criarComPendentes("ZZ-BS-K2B", [["BALANCO", 14]]);
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-K2B")], saldos: { "ZZ-BS-K2B": { virtual: -433, fisico: 14 } } });
      const resultado = await enviarAjustesDeEstoque(produto.id, falso);
      conferir(
        "reserva maior que o fisico: o B vai com 461 e o virtual fica 14",
        [resultado.ok, postsDeEstoque(falso).map((chamada) => chamada.corpo), (await ler(produto.id)).blingSaldo],
        [true, [lancamento("B", 461)], 14],
      );
    }

    // --- Outro deposito com fisico (o Virtual do AliExpress): ele conta no total, e o B do padrao desconta ---
    {
      const produto = await criarComPendentes("ZZ-BS-K2C", [["BALANCO", 10]]);
      // Total: fisico 8 (5 no padrao + 3 no Virtual), 2 reservados, virtual 6.
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-K2C")], saldos: { "ZZ-BS-K2C": { virtual: 6, fisico: 8 } } });
      const original = falso.get;
      const cliente = {
        ...falso,
        get: async (caminho, params) => {
          const resposta = await original(caminho, params);
          if (caminho === "/estoques/saldos" && resposta?.dados?.data?.[0]) {
            const item = resposta.dados.data[0];
            item.depositos = [{ id: item.depositos[0].id, saldoFisico: 5, saldoVirtual: 3 }, { id: 999, saldoFisico: 3, saldoVirtual: 1 }];
          }
          return resposta;
        },
      };
      const resultado = await enviarAjustesDeEstoque(produto.id, cliente);
      conferir("com 3 no outro deposito: B do padrao = 10 + 2 - 3 = 9", [resultado.ok, postsDeEstoque(falso).map((chamada) => chamada.corpo)], [true, [lancamento("B", 9)]]);
    }

    // --- Sem conseguir ler o saldo antes, o balanco NAO vai (mandar a contagem crua seria o erro de antes) ---
    {
      const produto = await criarComPendentes("ZZ-BS-K2D", [["BALANCO", 10]]);
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-K2D")], saldos: { "ZZ-BS-K2D": 4 }, falhas: [{ metodo: "GET", caminho: "/estoques/saldos", status: 500, mensagem: "Erro interno" }] });
      const resultado = await enviarAjustesDeEstoque(produto.id, falso);
      conferir("saldo ilegivel: falha, nenhum POST e o balanco continua pendente", [resultado.ok, postsDeEstoque(falso).length, await marcados(produto.id)], [false, 0, [false]]);
    }

    // --- O Bling recusa o lancamento liquido (saida de 7 com 4 no Bling): nada marcado, os dois seguem pendentes ---
    {
      const produto = await criarComPendentes("ZZ-BS-K3", [["ENTRADA", 2], ["SAIDA", 9]]);
      const falso = novoFalso({
        produtos: [noBling("ZZ-BS-K3")],
        saldos: { "ZZ-BS-K3": 4 },
        falhas: [{ metodo: "POST", caminho: "/estoques", status: 400, mensagem: "Saldo insuficiente no deposito" }],
      });
      const resultado = await enviarAjustesDeEstoque(produto.id, falso);
      conferir("Bling recusa o liquido: ok false, nada resolvido, os 2 restantes", [resultado.ok, resultado.enviados, resultado.restantes, Object.keys(resultado)], [false, 0, 2, ["ok", "erro", "enviados", "restantes"]]);
      conferir(
        "o erro e legivel: o lancamento (saida de 7, dos 2 ajustes), o HTTP, a mensagem do Bling, e que os 2 continuam pendentes",
        [casaTexto(resultado.erro, /saida de 7/), casaTexto(resultado.erro, /2 ajuste/), casaTexto(resultado.erro, /HTTP 400/), casaTexto(resultado.erro, /Saldo insuficiente no deposito/), casaTexto(resultado.erro, /2 continua\(m\) pendente\(s\)/)],
        [true, true, true, true, true],
      );
      conferir("nada marcado", await marcados(produto.id), [false, false]);
      conferir("escrita nao tenta de novo: um POST so, a saida de 7", postsDeEstoque(falso).map((chamada) => [chamada.corpo.operacao, chamada.corpo.quantidade]), [["S", 7]]);
      conferir("sem nada aceito, sem releitura do saldo", [leiturasDeSaldo(falso).length, (await ler(produto.id)).blingSaldo], [0, null]);
      // Com saldo no Bling, o mesmo liquido vai e os dois ficam marcados.
      const deNovo = novoFalso({ produtos: [noBling("ZZ-BS-K3")], saldos: { "ZZ-BS-K3": 20 } });
      const seguinte = await enviarAjustesDeEstoque(produto.id, deNovo);
      conferir("envio seguinte: o mesmo liquido (saida de 7)", [seguinte, postsDeEstoque(deNovo).map((chamada) => chamada.corpo)], [{ ok: true, enviados: 2, restantes: 0 }, [lancamento("S", 7)]]);
      conferir("e agora os dois estao marcados", await marcados(produto.id), [true, true]);
    }

    // --- Os ajustes somam ZERO (o 110304: saida 1, entrada 1, entrada 1, saida 1, com o Bling em 0): nenhum lancamento ---
    {
      const produto = await criarComPendentes("ZZ-BS-KZ", [["SAIDA", 1], ["ENTRADA", 1], ["ENTRADA", 1], ["SAIDA", 1]]);
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-KZ")], saldos: { "ZZ-BS-KZ": 0 } });
      const resultado = await enviarAjustesDeEstoque(produto.id, falso);
      conferir("soma zero: ok, os 4 resolvidos e 0 restantes", resultado, { ok: true, enviados: 4, restantes: 0 });
      conferir("soma zero: so a trava, sem POST e sem releitura (o Bling nao muda)", rotasDe(falso), ["exigirEscrita ZZ-BS-KZ"]);
      conferir("soma zero: os 4 marcados como enviados", await marcados(produto.id), [true, true, true, true]);
    }

    // --- Balanco no meio: vale o ULTIMO balanco mais o que veio depois (o de antes dele nao conta) ---
    {
      const produto = await criarComPendentes("ZZ-BS-KG", [["SAIDA", 3], ["BALANCO", 10], ["ENTRADA", 2], ["SAIDA", 1]]);
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-KG")], saldos: { "ZZ-BS-KG": 4 } });
      const resultado = await enviarAjustesDeEstoque(produto.id, falso);
      conferir(
        "saida 3, balanco 10, entrada 2, saida 1: UM balanco de 11 (sem reserva, o fisico e o proprio 11), os 4 marcados",
        [resultado, postsDeEstoque(falso).map((chamada) => chamada.corpo), await marcados(produto.id)],
        [{ ok: true, enviados: 4, restantes: 0 }, [lancamento("B", 11)], [true, true, true, true]],
      );
    }

    // --- Rede caindo no POST: nao marca, nao repete, e manda conferir no Bling ---
    {
      const produto = await criarComPendentes("ZZ-BS-K4", [["ENTRADA", 1], ["ENTRADA", 2]]);
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-K4")] });
      let tentativas = 0;
      const cliente = {
        ...falso,
        post: async (caminho, corpo) => {
          if (caminho === "/estoques") {
            tentativas++;
            throw new Error("fetch failed");
          }
          return falso.post(caminho, corpo);
        },
      };
      const resultado = await enviarAjustesDeEstoque(produto.id, cliente);
      conferir(
        "rede caindo no POST: ok false, o erro traz a causa e manda conferir no Bling, uma tentativa so",
        [resultado.ok, resultado.enviados, resultado.restantes, casaTexto(resultado.erro, /fetch failed/), casaTexto(resultado.erro, /confira no Bling/), tentativas],
        [false, 0, 2, true, true, 1],
      );
      conferir("rede caindo: nada marcado e, sem nada enviado, sem releitura", [await marcados(produto.id), leiturasDeSaldo(falso).length, (await ler(produto.id)).blingSaldo], [[false, false], 0, null]);
    }

    // --- O ajuste some do Rise entre o POST e a marca: para ali, sem mandar o seguinte ---
    {
      const produto = await criarComPendentes("ZZ-BS-K5", [["ENTRADA", 1], ["ENTRADA", 2]]);
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-K5")], saldos: { "ZZ-BS-K5": 1 } });
      const [primeiro] = await movimentosDe(produto.id);
      const cliente = {
        ...falso,
        post: async (caminho, corpo) => {
          const resposta = await falso.post(caminho, corpo);
          if (caminho === "/estoques") await prisma.movimentoEstoque.deleteMany({ where: { id: primeiro.id } });
          return resposta;
        },
      };
      const resultado = await enviarAjustesDeEstoque(produto.id, cliente);
      conferir(
        "ajuste que some antes da marca: ok false, o erro diz que o Bling aceitou mas algum nao estava mais pendente, um POST so",
        [resultado.ok, casaTexto(resultado.erro, /nao estava mais pendente/), postsDeEstoque(falso).length],
        [false, true, 1],
      );
      conferir("o que sobrou nao e marcado (a marca e de todos ou de nenhum), e o saldo foi relido (1 + 3 = 4)", [await marcados(produto.id), (await ler(produto.id)).blingSaldo], [[false], 4]);
    }

    // --- A releitura falha: os ajustes foram, ok true, e um aviso diz que o saldo nao foi relido ---
    {
      const produto = await criarComPendentes("ZZ-BS-K6", [["SAIDA", 1]]);
      const falso = novoFalso({
        produtos: [noBling("ZZ-BS-K6")],
        saldos: { "ZZ-BS-K6": 3 },
        falhas: [{ metodo: "GET", caminho: "/estoques/saldos", status: 500, mensagem: "Erro interno" }],
      });
      const resultado = await enviarAjustesDeEstoque(produto.id, falso);
      conferir(
        "releitura com HTTP 500: ok true (o ajuste foi), e o aviso diz que o saldo nao foi relido, com o HTTP",
        [resultado.ok, resultado.enviados, resultado.restantes, casaTexto(resultado.aviso, /saldo/), casaTexto(resultado.aviso, /HTTP 500/), Object.keys(resultado)],
        [true, 1, 0, true, true, ["ok", "enviados", "restantes", "aviso"]],
      );
      conferir("releitura com falha: o ajuste ficou marcado e o blingSaldo nao mudou", [await marcados(produto.id), (await ler(produto.id)).blingSaldo], [[true], null]);

      // O saldo relido tem que ser do MESMO produto da busca (id e codigo): um item com o codigo
      // certo e outro id nao e o produto em que os ajustes foram lancados (Emenda 11).
      const outro = await criarComPendentes("ZZ-BS-K6B", [["SAIDA", 1]]);
      const certo = novoFalso({ produtos: [noBling("ZZ-BS-K6B")], saldos: { "ZZ-BS-K6B": 3 } });
      const cliente = {
        ...certo,
        get: async (caminho, params) =>
          caminho === "/estoques/saldos"
            ? { ok: true, status: 200, duracaoMs: 0, dados: { data: [{ produto: { id: ID_NO_BLING + 7, codigo: "ZZ-BS-K6B" }, saldoVirtualTotal: 77 }] } }
            : certo.get(caminho, params),
      };
      const deOutroId = await enviarAjustesDeEstoque(outro.id, cliente);
      conferir(
        "releitura devolvendo o codigo com OUTRO id: o saldo nao e gravado, e o aviso diz que o Bling nao devolveu o saldo deste produto",
        [deOutroId.ok, casaTexto(deOutroId.aviso, /nao devolveu o saldo deste produto/), (await ler(outro.id)).blingSaldo],
        [true, true, null],
      );
    }

    // --- Depositos: dois sem padrao pedem a escolha; o escolhido vale; um so vale; nenhum recusa ---
    {
      const LOJA = 14300000001;
      const GALPAO = 14300000002;
      const doisSemPadrao = [
        { id: LOJA, descricao: "Loja", situacao: 1, padrao: false, desconsiderarSaldo: false },
        { id: GALPAO, descricao: "Galpao", situacao: 1, padrao: false, desconsiderarSaldo: false },
      ];
      const produto = await criarComPendentes("ZZ-BS-K7", [["ENTRADA", 2], ["SAIDA", 1]]);
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-K7")], depositos: doisSemPadrao, saldos: { "ZZ-BS-K7": 5 } });
      const pergunta = await enviarAjustesDeEstoque(produto.id, falso);
      conferir(
        "dois depositos sem padrao: ok false, precisaDeposito com id e descricao de cada, nada enviado",
        [pergunta.ok, pergunta.enviados, pergunta.restantes, pergunta.precisaDeposito, casaTexto(pergunta.erro, /escolha/)],
        [false, 0, 2, [{ id: LOJA, descricao: "Loja" }, { id: GALPAO, descricao: "Galpao" }], true],
      );
      conferir("dois depositos sem padrao: falso.chamadas sem nenhum POST, e nada marcado", [escritasDe(falso).length, await marcados(produto.id)], [0, [false, false]]);
      const escolhido = await enviarAjustesDeEstoque(produto.id, falso, { depositoId: GALPAO });
      conferir("com depositoId informado: envia o liquido nele", [escolhido, postsDeEstoque(falso).map((chamada) => chamada.corpo)], [{ ok: true, enviados: 2, restantes: 0 }, [lancamento("E", 1, GALPAO)]]);

      // O escolhido vence o padrao, e pode chegar como texto (vem da tela).
      const outro = await criarComPendentes("ZZ-BS-K8", [["ENTRADA", 4]]);
      const comPadrao = novoFalso({ produtos: [noBling("ZZ-BS-K8")] });
      const noVirtual = await enviarAjustesDeEstoque(outro.id, comPadrao, { depositoId: String(VIRTUAL) });
      conferir("depositoId (em texto) vence o padrao", [noVirtual.ok, postsDeEstoque(comPadrao).map((chamada) => chamada.corpo.deposito.id)], [true, [VIRTUAL]]);

      // Deposito que o Bling nao tem: recusa sem POST.
      const terceiro = await criarComPendentes("ZZ-BS-K9", [["ENTRADA", 4]]);
      const semEsse = novoFalso({ produtos: [noBling("ZZ-BS-K9")] });
      const inexistente = await enviarAjustesDeEstoque(terceiro.id, semEsse, { depositoId: 99 });
      conferir("depositoId que o Bling nao tem: ok false, sem POST, nada marcado", [inexistente.ok, casaTexto(inexistente.erro, /99/), escritasDe(semEsse).length, await marcados(terceiro.id)], [false, true, 0, [false]]);
      const invalido = await enviarAjustesDeEstoque(terceiro.id, semEsse, { depositoId: "abc" });
      conferir("depositoId invalido: ok false, sem POST", [invalido.ok, escritasDe(semEsse).length], [false, 0]);

      // Um deposito so, sem padrao: e ele.
      const quarto = await criarComPendentes("ZZ-BS-KA", [["ENTRADA", 4]]);
      const umSo = novoFalso({ produtos: [noBling("ZZ-BS-KA")], depositos: [doisSemPadrao[0]] });
      const unico = await enviarAjustesDeEstoque(quarto.id, umSo);
      conferir("um deposito so, sem padrao: envia nele", [unico.ok, postsDeEstoque(umSo).map((chamada) => chamada.corpo.deposito.id)], [true, [LOJA]]);

      // Nenhum deposito: recusa, com o motivo, sem POST.
      const quinto = await criarComPendentes("ZZ-BS-KB", [["ENTRADA", 4]]);
      const nenhum = novoFalso({ produtos: [noBling("ZZ-BS-KB")], depositos: [] });
      const semDeposito = await enviarAjustesDeEstoque(quinto.id, nenhum);
      conferir("nenhum deposito no Bling: ok false citando o deposito, sem POST", [semDeposito.ok, casaTexto(semDeposito.erro, /deposito/), escritasDe(nenhum).length, semDeposito.restantes], [false, true, 0, 1]);
    }

    // --- Travas: codigo fora da lista e BLING_ESCRITA desligada recusam antes de QUALQUER chamada ---
    {
      const produto = await criarComPendentes("ZZ-BS-KC", [["ENTRADA", 1]]);
      const restrito = novoFalso({ codigosLiberados: ["ZZ-OUTRO"], produtos: [noBling("ZZ-BS-KC")] });
      const recusado = await enviarAjustesDeEstoque(produto.id, restrito);
      conferir(
        "codigo fora da lista liberada: ok false, nenhuma chamada, nada marcado, restantes 1",
        [recusado.ok, casaTexto(recusado.erro, /nao esta na lista de codigos liberados/), restrito.chamadas.length, await marcados(produto.id), recusado.restantes, restrito.escritasExigidas],
        [false, true, 0, [false], 1, ["ZZ-BS-KC"]],
      );

      // A trava geral de verdade (a do .env), com o resto do cliente falso: nunca ha rede aqui.
      const travaOriginal = config.travas.blingEscrita;
      config.travas.blingEscrita = false;
      try {
        const falso = novoFalso({ produtos: [noBling("ZZ-BS-KC")] });
        const desligada = await enviarAjustesDeEstoque(produto.id, { ...falso, exigirEscrita: clienteBling().exigirEscrita });
        conferir(
          "BLING_ESCRITA desligada: ok false com o motivo, nenhuma chamada ao Bling, nada marcado",
          [desligada.ok, casaTexto(desligada.erro, /BLING_ESCRITA esta false/), falso.chamadas.length, await marcados(produto.id)],
          [false, true, 0, [false]],
        );
      } finally {
        config.travas.blingEscrita = travaOriginal;
      }
    }

    // --- Sem pendentes; codigo que nao existe ou existe duas vezes; produto que nao existe no Rise ---
    {
      const semPendentes = await criarComPendentes("ZZ-BS-KD", []);
      // Um movimento JA enviado nao e pendente.
      await prisma.movimentoEstoque.create({ data: { produtoId: semPendentes.id, tipo: "ENTRADA", quantidade: 5, saldoAnterior: 0, saldoNovo: 5, enviadoAoBlingEm: new Date(BASE) } });
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-KD")] });
      const nada = await enviarAjustesDeEstoque(semPendentes.id, falso);
      conferir("sem pendentes: ok, 0 e 0, e so a trava (sem busca, sem depositos, sem POST, sem releitura)", [nada, rotasDe(falso)], [{ ok: true, enviados: 0, restantes: 0 }, ["exigirEscrita ZZ-BS-KD"]]);

      const produto = await criarComPendentes("ZZ-BS-KE", [["SAIDA", 1]]);
      const vazio = novoFalso();
      const naoExiste = await enviarAjustesDeEstoque(produto.id, vazio);
      conferir("codigo que nao esta entre os ativos do Bling: ok false, sem POST, restantes 1", [naoExiste.ok, casaTexto(naoExiste.erro, /nao foi achado/), escritasDe(vazio).length, naoExiste.restantes], [false, true, 0, 1]);
      const duplicado = novoFalso({ produtos: [noBling("ZZ-BS-KE"), noBling("zz-bs-ke", { id: ID_NO_BLING + 1 })] });
      const dois = await enviarAjustesDeEstoque(produto.id, duplicado);
      conferir("codigo duas vezes no Bling: ok false citando 'mais de um', sem POST", [dois.ok, casaTexto(dois.erro, /mais de um/), escritasDe(duplicado).length], [false, true, 0]);
      conferir("e o ajuste continua pendente", await marcados(produto.id), [false]);

      const semUso = novoFalso();
      const semProduto = await enviarAjustesDeEstoque("id-que-nao-existe", semUso);
      conferir("produto que nao existe no Rise: ok false, e o Bling nem e chamado", [semProduto, semUso.chamadas.length], [{ ok: false, erro: "Produto não encontrado no Rise.", enviados: 0, restantes: 0 }, 0]);
      conferir("enviarAjustesDeEstoque e sincronizarEstoqueDoBling: o cliente e opcional (o padrao e o clienteBling())", [enviarAjustesDeEstoque.length, sincronizarEstoqueDoBling.length], [1, 0]);
    }

    // --- Clique duplo ao mesmo tempo: cada ajuste vai uma vez so ---
    {
      const produto = await criarComPendentes("ZZ-BS-KF", [["ENTRADA", 2], ["SAIDA", 1]]);
      const falso = novoFalso({ produtos: [noBling("ZZ-BS-KF")], saldos: { "ZZ-BS-KF": 5 } });
      const [a, b] = await Promise.all([enviarAjustesDeEstoque(produto.id, falso), enviarAjustesDeEstoque(produto.id, falso)]);
      conferir(
        "clique duplo ao mesmo tempo: um envia os dois e o outro e recusado por haver envio em andamento",
        [[a.ok, b.ok].sort(), (a.ok ? a : b).enviados, casaTexto((a.ok ? b : a).erro, /em andamento/), (a.ok ? b : a).enviados],
        [[false, true], 2, true, 0],
      );
      conferir("clique duplo: o liquido foi UMA vez so (um POST) e o Bling ficou com 6", [postsDeEstoque(falso).map((chamada) => chamada.corpo.operacao), falso.saldo("ZZ-BS-KF")], [["E"], 6]);
      conferir("e depois de terminar a trava sai: o seguinte corre (nada pendente)", await enviarAjustesDeEstoque(produto.id, falso), { ok: true, enviados: 0, restantes: 0 });
    }

    // --- Emenda 11, sobre TODOS os falsos dos ajustes ---
    {
      const lancamentos = usados.flatMap((falso) => postsDeEstoque(falso));
      conferir("Emenda 11: houve POST /estoques para conferir", lancamentos.length > 0, true);
      conferir(
        "Emenda 11: todo corpo de POST /estoques tem SO produto, deposito, operacao e quantidade (nada de actionEstoque nem outra chave)",
        [...new Set(lancamentos.map((chamada) => Object.keys(chamada.corpo).sort().join(",")))],
        ["deposito,operacao,produto,quantidade"],
      );
      conferir(
        "Emenda 11: nenhum corpo leva chave proibida",
        lancamentos.flatMap((chamada) => ["actionEstoque", "midia", "fornecedor", "imagemURL", "categoria", "variacoes", "estrutura", "camposCustomizados", "codigo", "situacao"].filter((chave) => chave in chamada.corpo)),
        [],
      );
      conferir("Emenda 11: todo lancamento foi no id achado pela busca por codigo", lancamentos.every((chamada) => chamada.corpo.produto.id === ID_NO_BLING), true);
      conferir(
        "Emenda 11: em todo falso que recebeu escrita, exigirEscrita e a primeira chamada e vem antes da primeira escrita",
        usados
          .filter((falso) => escritasDe(falso).length > 0)
          .every((falso) => falso.chamadas[0].metodo === "exigirEscrita" && falso.chamadas.findIndex((chamada) => ESCRITAS.includes(chamada.metodo)) > 0),
        true,
      );
      conferir("Emenda 11: os ajustes nunca escrevem outra coisa que POST /estoques", usados.flatMap((falso) => escritasDe(falso)).every((chamada) => chamada.metodo === "POST" && chamada.caminho === "/estoques"), true);
    }

    // --- Leitura dos saldos: 150 produtos em lotes de 100, SO leitura ---
    const QUANTOS = 150;
    const skus = Array.from({ length: QUANTOS }, (_, indice) => `ZZ-BS-S${String(indice + 1).padStart(3, "0")}`);
    await prisma.produto.createMany({ data: skus.map((sku) => ({ sku, tituloBase: "Saldo de teste", estoque: 7 })) });
    const produtosS = await prisma.produto.findMany({ where: { sku: { in: skus } }, orderBy: { sku: "asc" } });
    const porSku = Object.fromEntries(produtosS.map((produto) => [produto.sku, produto]));
    const idsS = produtosS.map((produto) => produto.id);
    const movimento = (sku, tipo, quantidade, segundos, enviadoAoBlingEm = null) => ({
      produtoId: porSku[sku].id, tipo, quantidade, saldoAnterior: 0, saldoNovo: 0, criadoEm: new Date(BASE + segundos * 1000), enviadoAoBlingEm,
    });
    await prisma.movimentoEstoque.createMany({
      data: [
        movimento("ZZ-BS-S001", "SAIDA", 2, 0),
        // Na ordem: entrada, balanco, saida (5 + 3 -> 12 -> 11). Criados fora de ordem de proposito.
        movimento("ZZ-BS-S007", "SAIDA", 1, 3),
        movimento("ZZ-BS-S007", "ENTRADA", 3, 1),
        movimento("ZZ-BS-S007", "BALANCO", 12, 2),
        // Um ja enviado (nao conta) e um pendente.
        movimento("ZZ-BS-S008", "SAIDA", 5, 0, new Date(BASE)),
        movimento("ZZ-BS-S008", "ENTRADA", 1, 1),
      ],
    });
    // No Bling: S003 nao existe, S004 esta inativo, S005 tem o codigo em minusculas; os saldos
    // especiais (10, -8, 4,6) e os demais = posicao.
    const especiais = { "ZZ-BS-S001": 10, "ZZ-BS-S002": -8, "ZZ-BS-S006": 4.6, "ZZ-BS-S007": 5, "ZZ-BS-S008": 10 };
    const blingDosSaldos = (somar = 0) => {
      const produtos = [];
      const saldos = {};
      skus.forEach((sku, indice) => {
        if (sku === "ZZ-BS-S003") return;
        const codigo = sku === "ZZ-BS-S005" ? sku.toLowerCase() : sku;
        produtos.push({ id: 15000001000 + indice, codigo, nome: `Saldo ${sku}`, ...(sku === "ZZ-BS-S004" ? { situacao: "I" } : {}) });
        saldos[codigo] = (especiais[sku] ?? indice + 1) + somar;
      });
      return { produtos, saldos };
    };
    const lerS = async (sku) => {
      const lido = await prisma.produto.findUnique({ where: { sku } });
      return [lido.blingSaldo, lido.estoque];
    };
    const movimentosS = () => prisma.movimentoEstoque.findMany({ where: { produtoId: { in: idsS } }, orderBy: { id: "asc" } });

    {
      const falso = criarBlingFalso(blingDosSaldos());
      const movimentosAntes = await movimentosS();
      const resultado = await sincronizarEstoqueDoBling(falso, { produtoIds: idsS });
      conferir("150 produtos: 148 atualizados, 2 sem codigo no Bling (o que nao existe e o inativo), nenhuma falha", resultado, { atualizados: 148, semCodigoNoBling: 2, falhas: [] });
      conferir(
        "exatamente 2 chamadas a /estoques/saldos, com codigos[] (100 + 50), na ordem do codigo",
        leiturasDeSaldo(falso).map((chamada) => consultaDaChamada(chamada)["codigos[]"]),
        [skus.slice(0, 100), skus.slice(100)],
      );
      conferir("so leitura: nenhuma outra chamada, nenhum exigirEscrita e nenhuma escrita", [falso.chamadas.length, falso.escritasExigidas, escritasDe(falso).length], [2, [], 0]);
      conferir("[SAIDA 2] pendente e saldo 10 no Bling: blingSaldo 10 e estoque 8", await lerS("ZZ-BS-S001"), [10, 8]);
      conferir("saldo -8 no Bling: blingSaldo -8 e estoque -8 (igual ao Bling, dono em 09/11/2026)", await lerS("ZZ-BS-S002"), [-8, -8]);
      conferir("codigo que nao existe no Bling: estoque mantido e blingSaldo continua nulo", await lerS("ZZ-BS-S003"), [null, 7]);
      conferir("produto inativo no Bling (codigos[] nao o resolve): estoque mantido", await lerS("ZZ-BS-S004"), [null, 7]);
      conferir("codigo em outra caixa no Bling: casa sem diferenciar caixa", await lerS("ZZ-BS-S005"), [5, 5]);
      conferir("saldo fracionario (4,6): blingSaldo inteiro arredondado (5)", await lerS("ZZ-BS-S006"), [5, 5]);
      conferir("pendentes aplicados na ordem de criadoEm (5 + 3 -> balanco 12 -> - 1 = 11)", await lerS("ZZ-BS-S007"), [5, 11]);
      conferir("ajuste ja enviado nao conta, so o pendente (10 + 1)", await lerS("ZZ-BS-S008"), [10, 11]);
      conferir("o ultimo do segundo lote tambem (150)", await lerS("ZZ-BS-S150"), [150, 150]);
      // A hora em que o saldo foi lido do Bling: o assistente do Rise diz "lido ha N min" ao falar de estoque. So quem foi
      // gravado ganha a hora; quem o Bling nao resolveu (nao existe, inativo) continua sem.
      const lidoEm = async (sku) => (await prisma.produto.findUnique({ where: { sku } })).blingSaldoLidoEm;
      const antesDoTeste = Date.now() - 10 * 60 * 1000;
      conferir(
        "blingSaldoLidoEm: gravado nos produtos atualizados (agora), nulo nos que o Bling nao resolveu",
        [(await lidoEm("ZZ-BS-S001"))?.getTime() > antesDoTeste, (await lidoEm("ZZ-BS-S150"))?.getTime() > antesDoTeste, await lidoEm("ZZ-BS-S003"), await lidoEm("ZZ-BS-S004")],
        [true, true, null, null],
      );
      const movimentosDepois = await movimentosS();
      conferir(
        "MovimentoEstoque nao ganha linha, e os pendentes continuam pendentes",
        [movimentosDepois.length, movimentosDepois.map((m) => [m.id, m.enviadoAoBlingEm?.getTime() ?? null])],
        [movimentosAntes.length, movimentosAntes.map((m) => [m.id, m.enviadoAoBlingEm?.getTime() ?? null])],
      );
      const depois = await prisma.produto.findMany({ where: { id: { in: idsS } }, orderBy: { sku: "asc" } });
      conferir("o atualizadoEm de nenhum dos 150 muda (ler o saldo nao e editar)", depois.every((produto) => produto.atualizadoEm.getTime() === porSku[produto.sku].atualizadoEm.getTime()), true);
    }

    // --- Lote em que NENHUM codigo existe: HTTP 400 do falso, nao e falha ---
    {
      const vazio = criarBlingFalso();
      const statusVistos = [];
      const cliente = {
        ...vazio,
        get: async (caminho, params) => {
          const resposta = await vazio.get(caminho, params);
          statusVistos.push(resposta.status);
          return resposta;
        },
      };
      const antes = await Promise.all(["ZZ-BS-S001", "ZZ-BS-S002", "ZZ-BS-S003"].map(lerS));
      const resultado = await sincronizarEstoqueDoBling(cliente, { produtoIds: idsS.slice(0, 3) });
      conferir("lote sem nenhum codigo no Bling: o falso respondeu 400, e o resultado conta os 3 em semCodigoNoBling, sem falha", [statusVistos, resultado], [[400], { atualizados: 0, semCodigoNoBling: 3, falhas: [] }]);
      conferir("e nenhum dos 3 teve o estoque alterado", await Promise.all(["ZZ-BS-S001", "ZZ-BS-S002", "ZZ-BS-S003"].map(lerS)), antes);
    }

    // --- Erro num lote (HTTP 500, 400 de outro motivo, rede): falhas por produto, e o lote seguinte segue ---
    {
      // Cada rodada soma outro valor aos saldos do Bling, para provar que o lote 2 foi regravado NELA.
      const comErro = async (rotulo, somar, criar) => {
        const antesDoPrimeiro = await lerS("ZZ-BS-S001");
        const { cliente, falso } = criar(blingDosSaldos(somar));
        const resultado = await sincronizarEstoqueDoBling(cliente, { produtoIds: idsS });
        conferir(
          `${rotulo}: 100 falhas (o lote 1 inteiro, um item por produto com o sku), 50 atualizados (o lote 2 segue)`,
          [resultado.atualizados, resultado.semCodigoNoBling, resultado.falhas.length, resultado.falhas.map((falha) => falha.sku).join() === skus.slice(0, 100).join()],
          [50, 0, 100, true],
        );
        conferir(`${rotulo}: duas leituras, nenhuma escrita`, [leiturasDeSaldo(falso).length, escritasDe(falso).length, falso.escritasExigidas], [2, 0, []]);
        conferir(`${rotulo}: o lote que falhou nao muda, o seguinte sim (saldo + ${somar})`, [await lerS("ZZ-BS-S001"), await lerS("ZZ-BS-S150")], [antesDoPrimeiro, [150 + somar, 150 + somar]]);
        return resultado.falhas[0].erro;
      };
      const erro500 = await comErro("lote com HTTP 500", 100, (bling) => {
        const falso = criarBlingFalso({ ...bling, falhas: [{ metodo: "GET", caminho: "/estoques/saldos", status: 500, mensagem: "Erro interno do Bling", vezes: 1 }] });
        return { cliente: falso, falso };
      });
      conferir("lote com HTTP 500: o erro e legivel (HTTP e mensagem do Bling)", [casaTexto(erro500, /HTTP 500/), casaTexto(erro500, /Erro interno do Bling/)], [true, true]);
      const erro400 = await comErro("lote com HTTP 400 de outro motivo", 200, (bling) => {
        const falso = criarBlingFalso({ ...bling, falhas: [{ metodo: "GET", caminho: "/estoques/saldos", status: 400, mensagem: "Parametro invalido", vezes: 1 }] });
        return { cliente: falso, falso };
      });
      conferir("lote com HTTP 400 que nao e 'nenhum produto': e falha, com a mensagem", casaTexto(erro400, /Parametro invalido/), true);
      const erroRede = await comErro("lote com a rede caindo", 300, (bling) => {
        const falso = criarBlingFalso(bling);
        let primeira = true;
        const cliente = {
          ...falso,
          get: async (caminho, params) => {
            if (caminho === "/estoques/saldos" && primeira) {
              primeira = false;
              falso.chamadas.push({ metodo: "GET", caminho, corpo: params });
              throw new Error("fetch failed");
            }
            return falso.get(caminho, params);
          },
        };
        return { cliente, falso };
      });
      conferir("lote com a rede caindo: o erro traz a causa", casaTexto(erroRede, /fetch failed/), true);
    }

    // --- O mesmo codigo duas vezes no Bling: falha so desse produto, sem escolher um ---
    {
      const produto = await prisma.produto.create({ data: { sku: "ZZ-BS-D1", tituloBase: "Saldo duplicado", estoque: 7 } });
      const outro = await prisma.produto.create({ data: { sku: "ZZ-BS-D2", tituloBase: "Saldo normal", estoque: 7 } });
      const falso = criarBlingFalso({
        produtos: [{ id: 15000002001, codigo: "ZZ-BS-D1", nome: "a" }, { id: 15000002002, codigo: "zz-bs-d1", nome: "b" }, { id: 15000002003, codigo: "ZZ-BS-D2", nome: "c" }],
        saldos: { "ZZ-BS-D1": 3, "zz-bs-d1": 9, "ZZ-BS-D2": 4 },
      });
      const resultado = await sincronizarEstoqueDoBling(falso, { produtoIds: [produto.id, outro.id] });
      conferir(
        "codigo duas vezes no Bling: falha so desse produto (citando 'mais de um'), o outro e atualizado",
        [resultado.atualizados, resultado.semCodigoNoBling, resultado.falhas.map((falha) => [falha.sku, casaTexto(falha.erro, /mais de um/)])],
        [1, 0, [["ZZ-BS-D1", true]]],
      );
      conferir("o duplicado fica como estava; o outro ganha o saldo", [await lerS("ZZ-BS-D1"), await lerS("ZZ-BS-D2")], [[null, 7], [4, 4]]);
    }

    // --- Um ajuste enviado ao Bling ENQUANTO o saldo era lido: esse produto nao e regravado ---
    {
      const produto = await criarComPendentes("ZZ-BS-R1", [["SAIDA", 1]]);
      const outro = await criarComPendentes("ZZ-BS-R2", [["SAIDA", 1]]);
      const falso = criarBlingFalso({ produtos: [{ id: 15000003001, codigo: "ZZ-BS-R1", nome: "a" }, { id: 15000003002, codigo: "ZZ-BS-R2", nome: "b" }], saldos: { "ZZ-BS-R1": 9, "ZZ-BS-R2": 9 } });
      const cliente = {
        ...falso,
        get: async (caminho, params) => {
          // O saldo devolvido pode ou nao conter esse ajuste: o Rise nao tem como saber.
          await prisma.movimentoEstoque.updateMany({ where: { produtoId: produto.id }, data: { enviadoAoBlingEm: new Date() } });
          return falso.get(caminho, params);
        },
      };
      const resultado = await sincronizarEstoqueDoBling(cliente, { produtoIds: [produto.id, outro.id] });
      conferir(
        "ajuste enviado durante a leitura: falha desse produto, dizendo para atualizar de novo; o outro e atualizado",
        [resultado.atualizados, resultado.falhas.map((falha) => [falha.sku, casaTexto(falha.erro, /de novo/)])],
        [1, [["ZZ-BS-R1", true]]],
      );
      conferir("o produto do ajuste em andamento fica como estava; o outro: 9 - 1 = 8", [await lerS("ZZ-BS-R1"), await lerS("ZZ-BS-R2")], [[null, 7], [9, 8]]);
    }

    // --- Lista de produtos vazia: nada a pedir ---
    {
      const falso = criarBlingFalso();
      conferir("produtoIds vazio: nada atualizado e nenhuma chamada", [await sincronizarEstoqueDoBling(falso, { produtoIds: [] }), falso.chamadas.length], [{ atualizados: 0, semCodigoNoBling: 0, falhas: [] }, 0]);
    }

    // -----------------------------------------------------------------------
    // Ajustar estoque na lista JA sincronizando com o Bling (pedido do dono em 20/11/2026): o popup le o
    // saldo do Bling ao abrir, e o Confirmar le de novo, grava o ajuste no Rise e o envia na mesma hora.
    // -----------------------------------------------------------------------
    const pendentesDe = async (produtoId) => (await movimentosDe(produtoId)).map((movimento) => [movimento.tipo, movimento.quantidade, movimento.enviadoAoBlingEm instanceof Date]);
    const estoqueE = async (produtoId) => {
      const lido = await ler(produtoId);
      return [lido.estoque, lido.blingSaldo];
    };

    // --- Abrir o popup: o saldo mostrado e o do Bling lido agora, e nada e escrito la ---
    {
      // O Rise diz 7 (velho); o Bling diz 4.
      const produto = await criarComPendentes("ZZ-BS-AJ1", []);
      const falso = criarBlingFalso({ produtos: [noBling("ZZ-BS-AJ1")], saldos: { "ZZ-BS-AJ1": 4 } });
      conferir(
        "abrir o ajuste: le o saldo no Bling e devolve o estoque ja igualado (4), o saldo do Bling e nenhum pendente",
        await lerSaldoParaAjuste(produto.id, falso),
        { ok: true, noBling: true, estoque: 4, blingSaldo: 4, pendentes: 0 },
      );
      conferir("abrir o ajuste: o estoque do Rise foi regravado pelo do Bling", await estoqueE(produto.id), [4, 4]);
      conferir("abrir o ajuste: so a leitura do saldo, sem trava de escrita e sem escrita", [rotasDe(falso), falso.escritasExigidas, escritasDe(falso).length], [["GET /estoques/saldos"], [], 0]);

      // Com um ajuste antigo ainda pendente: o estoque e o do Bling mais o pendente, e a tela sabe dos dois.
      const comPendente = await criarComPendentes("ZZ-BS-AJ2", [["ENTRADA", 2]]);
      const falsoPendente = criarBlingFalso({ produtos: [noBling("ZZ-BS-AJ2")], saldos: { "ZZ-BS-AJ2": 5 } });
      conferir(
        "abrir o ajuste com pendente antigo: estoque 5 + 2, saldo do Bling 5 e 1 pendente",
        await lerSaldoParaAjuste(comPendente.id, falsoPendente),
        { ok: true, noBling: true, estoque: 7, blingSaldo: 5, pendentes: 1 },
      );

      // Produto que nao esta no Bling: o estoque e o do Rise, e a tela sabe que ele esta fora.
      const fora = await criarComPendentes("ZZ-BS-AJ3", []);
      conferir(
        "abrir o ajuste de produto fora do Bling: ok, noBling false e o estoque do Rise como estava",
        await lerSaldoParaAjuste(fora.id, criarBlingFalso()),
        { ok: true, noBling: false, estoque: 7, blingSaldo: null, pendentes: 0 },
      );

      // O Bling nao respondeu: a tela recebe o motivo e o estoque nao muda.
      const semBling = criarBlingFalso({ produtos: [noBling("ZZ-BS-AJ1")], falhas: [{ metodo: "GET", caminho: "/estoques/saldos", status: 500, mensagem: "Erro interno" }] });
      const falhou = await lerSaldoParaAjuste(produto.id, semBling);
      conferir("abrir o ajuste com o Bling fora do ar: ok false com o HTTP, e o estoque fica", [falhou.ok, casaTexto(falhou.erro, /HTTP 500/), await estoqueE(produto.id)], [false, true, [4, 4]]);
      conferir("abrir o ajuste de um id que nao existe: ok false, sem lancar", (await lerSaldoParaAjuste("id-que-nao-existe", criarBlingFalso())).ok, false);
    }

    // --- Confirmar: le o Bling, grava no Rise e envia na mesma hora ---
    {
      // O Rise diz 7 (velho); o Bling diz 5. Entrada de 3: a conta parte do 5.
      const produto = await criarComPendentes("ZZ-BS-AJ4", []);
      const falso = criarBlingFalso({ produtos: [noBling("ZZ-BS-AJ4")], saldos: { "ZZ-BS-AJ4": 5 } });
      const resultado = await ajustarESincronizar(produto.id, { tipo: "ENTRADA", quantidade: 3, motivo: "Compra de fornecedor" }, falso);
      conferir(
        "confirmar ENTRADA 3: ok, enviado ao Bling, o saldo de antes e o do BLING (5) e o estoque fica 8",
        resultado,
        { ok: true, bling: "enviado", saldoAnterior: 5, estoque: 8, blingSaldo: 8, enviados: 1 },
      );
      conferir("confirmar: o Bling recebeu UM lancamento, a entrada de 3, e ficou com 8", [postsDeEstoque(falso).map((chamada) => chamada.corpo), falso.saldo("ZZ-BS-AJ4")], [[lancamento("E", 3)], 8]);
      conferir("confirmar: o movimento nasce no Rise e ja sai marcado como enviado (nada pendente)", await pendentesDe(produto.id), [["ENTRADA", 3, true]]);
      conferir("confirmar: Rise e Bling iguais no banco (8 e 8)", await estoqueE(produto.id), [8, 8]);
      const rotas = rotasDe(falso);
      conferir(
        "confirmar: a PRIMEIRA chamada e a leitura do saldo, a trava de escrita vem antes do POST e o saldo e relido no fim",
        [rotas[0], rotas.indexOf("exigirEscrita ZZ-BS-AJ4") < rotas.indexOf("POST /estoques"), rotas.at(-1)],
        ["GET /estoques/saldos", true, "GET /estoques/saldos"],
      );
    }

    // --- A saida e conferida contra o saldo do BLING, nao contra o numero velho do Rise ---
    {
      const produto = await criarComPendentes("ZZ-BS-AJ5", []);
      const falso = criarBlingFalso({ produtos: [noBling("ZZ-BS-AJ5")], saldos: { "ZZ-BS-AJ5": 2 } });
      const recusado = await ajustarESincronizar(produto.id, { tipo: "SAIDA", quantidade: 5 }, falso);
      conferir(
        "SAIDA 5 com 7 no Rise e 2 no Bling: recusada pelo saldo do Bling, sem movimento e sem POST",
        [recusado.ok, casaTexto(recusado.erro, /maior que o saldo \(2\)/), await pendentesDe(produto.id), postsDeEstoque(falso).length],
        [false, true, [], 0],
      );
      const zero = await ajustarESincronizar(produto.id, { tipo: "ENTRADA", quantidade: 0 }, falso);
      conferir("quantidade zero: recusada como antes, sem movimento e sem POST", [zero.ok, await pendentesDe(produto.id), postsDeEstoque(falso).length], [false, [], 0]);
    }

    // --- Sem conseguir ler o Bling, o ajuste NAO e feito (o saldo de partida seria um chute) ---
    {
      const produto = await criarComPendentes("ZZ-BS-AJ6", []);
      const falso = criarBlingFalso({ produtos: [noBling("ZZ-BS-AJ6")], saldos: { "ZZ-BS-AJ6": 5 }, falhas: [{ metodo: "GET", caminho: "/estoques/saldos", status: 500, mensagem: "Erro interno" }] });
      const resultado = await ajustarESincronizar(produto.id, { tipo: "ENTRADA", quantidade: 3 }, falso);
      conferir(
        "Bling fora do ar na leitura: ok false com o HTTP e dizendo que nada foi alterado, sem movimento, sem POST e o estoque fica",
        [resultado.ok, casaTexto(resultado.erro, /HTTP 500/), casaTexto(resultado.erro, /nada foi alterado/i), await pendentesDe(produto.id), postsDeEstoque(falso).length, await estoqueE(produto.id)],
        [false, true, true, [], 0, [7, null]],
      );
    }

    // --- O Rise gravou e o Bling recusou a escrita: o ajuste fica pendente, e a tela recebe o motivo ---
    {
      const produto = await criarComPendentes("ZZ-BS-AJ7", []);
      const restrito = criarBlingFalso({ codigosLiberados: ["ZZ-OUTRO"], produtos: [noBling("ZZ-BS-AJ7")], saldos: { "ZZ-BS-AJ7": 5 } });
      const resultado = await ajustarESincronizar(produto.id, { tipo: "ENTRADA", quantidade: 3 }, restrito);
      conferir(
        "escrita travada: ok (o Rise gravou), bling pendente com o motivo da trava, estoque 8 no Rise e 5 no Bling",
        [resultado.ok, resultado.bling, casaTexto(resultado.motivo, /lista de codigos liberados/), resultado.saldoAnterior, resultado.estoque, resultado.blingSaldo],
        [true, "pendente", true, 5, 8, 5],
      );
      conferir("escrita travada: o movimento existe e esta pendente, e nada foi escrito no Bling", [await pendentesDe(produto.id), escritasDe(restrito).length], [[["ENTRADA", 3, false]], 0]);

      // Dois depositos sem padrao: tambem fica pendente, e o motivo fala do deposito.
      const outro = await criarComPendentes("ZZ-BS-AJ8", []);
      const doisDepositos = criarBlingFalso({
        produtos: [noBling("ZZ-BS-AJ8")],
        saldos: { "ZZ-BS-AJ8": 5 },
        depositos: [
          { id: 14300000001, descricao: "Loja", situacao: 1, padrao: false, desconsiderarSaldo: false },
          { id: 14300000002, descricao: "Galpao", situacao: 1, padrao: false, desconsiderarSaldo: false },
        ],
      });
      const semDeposito = await ajustarESincronizar(outro.id, { tipo: "SAIDA", quantidade: 1 }, doisDepositos);
      conferir("dois depositos sem padrao: gravado no Rise, pendente, e o motivo fala do deposito", [semDeposito.ok, semDeposito.bling, casaTexto(semDeposito.motivo, /deposito/), semDeposito.estoque], [true, "pendente", true, 4]);
    }

    // --- Produto fora do Bling: o ajuste fica so no Rise, e nenhuma escrita e tentada ---
    {
      const produto = await criarComPendentes("ZZ-BS-AJ9", []);
      const falso = criarBlingFalso();
      const resultado = await ajustarESincronizar(produto.id, { tipo: "ENTRADA", quantidade: 3 }, falso);
      conferir("fora do Bling: ok, bling fora, estoque 7 + 3", resultado, { ok: true, bling: "fora", saldoAnterior: 7, estoque: 10, blingSaldo: null });
      conferir("fora do Bling: o movimento existe, e o Bling so foi lido (sem trava de escrita, sem escrita)", [await pendentesDe(produto.id), falso.escritasExigidas, escritasDe(falso).length], [[["ENTRADA", 3, false]], [], 0]);
    }

    // --- Balanco com reserva no Bling: o disponivel fica na contagem (25/11/2026) e o Rise igual a ele ---
    {
      const produto = await criarComPendentes("ZZ-BS-AJA", []);
      // 2 de reserva: fisico 5, virtual 3. O B vai com 14 e o virtual fica 12, a contagem.
      const falso = criarBlingFalso({ produtos: [noBling("ZZ-BS-AJA")], saldos: { "ZZ-BS-AJA": { virtual: 3, fisico: 5 } } });
      const resultado = await ajustarESincronizar(produto.id, { tipo: "BALANCO", quantidade: 12 }, falso);
      conferir(
        "BALANCO 12 com 2 reservados: enviado com o fisico 14, e o Rise e o Bling ficam em 12",
        [resultado.ok, resultado.bling, resultado.saldoAnterior, resultado.estoque, resultado.blingSaldo, postsDeEstoque(falso).map((chamada) => chamada.corpo), await estoqueE(produto.id)],
        [true, "enviado", 3, 12, 12, [lancamento("B", 14)], [12, 12]],
      );
    }

    // --- Um ajuste antigo que estava pendente vai junto, antes, na ordem ---
    {
      const produto = await criarComPendentes("ZZ-BS-AJB", [["SAIDA", 1]]);
      const falso = criarBlingFalso({ produtos: [noBling("ZZ-BS-AJB")], saldos: { "ZZ-BS-AJB": 5 } });
      const resultado = await ajustarESincronizar(produto.id, { tipo: "ENTRADA", quantidade: 2 }, falso);
      conferir(
        "pendente antigo: vai junto no MESMO lancamento (saida 1 + entrada 2 = entrada de 1), e tudo fica igual (6)",
        [resultado.ok, resultado.bling, resultado.enviados, resultado.saldoAnterior, resultado.estoque, postsDeEstoque(falso).map((chamada) => chamada.corpo), await pendentesDe(produto.id), await estoqueE(produto.id)],
        [true, "enviado", 2, 4, 6, [lancamento("E", 1)], [["SAIDA", 1, true], ["ENTRADA", 2, true]], [6, 6]],
      );
    }

    // --- "Sincronizar com o Bling" manda TAMBEM o estoque (pedido do dono em 22/11/2026: o botao separado "Enviar ajustes
    // de estoque" saiu da janela) ---
    {
      const produto = await criarComPendentes("ZZ-BS-SE1", [["ENTRADA", 2]]);
      const falso = criarBlingFalso({ produtos: [noBling("ZZ-BS-SE1")], saldos: { "ZZ-BS-SE1": 5 } });
      const resultado = await sincronizarProduto(produto.id, falso);
      conferir(
        "sincronizar com ajuste pendente: ok, estoque com 1 resolvido, a entrada de 2 no Bling e o ajuste marcado",
        [resultado.ok, resultado.estoque, postsDeEstoque(falso).map((chamada) => chamada.corpo), await marcados(produto.id), falso.saldo("ZZ-BS-SE1")],
        [true, { enviados: 1, restantes: 0 }, [lancamento("E", 2)], [true], 7],
      );

      const semPendente = await criarComPendentes("ZZ-BS-SE2", []);
      const falsoSem = criarBlingFalso({ produtos: [noBling("ZZ-BS-SE2")] });
      const semEstoque = await sincronizarProduto(semPendente.id, falsoSem);
      conferir("sincronizar sem ajuste pendente: sem a chave estoque e sem POST /estoques", [semEstoque.ok, "estoque" in semEstoque, postsDeEstoque(falsoSem).length], [true, false, 0]);

      const doisDepositos = await criarComPendentes("ZZ-BS-SE3", [["SAIDA", 1]]);
      const falsoDois = criarBlingFalso({
        produtos: [noBling("ZZ-BS-SE3")],
        saldos: { "ZZ-BS-SE3": 5 },
        depositos: [
          { id: 14300000001, descricao: "Loja", situacao: 1, padrao: false, desconsiderarSaldo: false },
          { id: 14300000002, descricao: "Galpao", situacao: 1, padrao: false, desconsiderarSaldo: false },
        ],
      });
      const pergunta = await sincronizarProduto(doisDepositos.id, falsoDois);
      conferir(
        "sincronizar com dois depositos sem padrao: o cadastro vale (ok), o estoque devolve a lista para escolher e nada e marcado",
        [pergunta.ok, pergunta.estoque?.precisaDeposito?.map((deposito) => deposito.descricao), postsDeEstoque(falsoDois).length, await marcados(doisDepositos.id)],
        [true, ["Loja", "Galpao"], 0, [false]],
      );

      const recusado = await criarComPendentes("ZZ-BS-SE4", [["SAIDA", 3]]);
      const falsoRecusa = criarBlingFalso({
        produtos: [noBling("ZZ-BS-SE4")],
        saldos: { "ZZ-BS-SE4": 1 },
        falhas: [{ metodo: "POST", caminho: "/estoques", status: 400, mensagem: "Saldo insuficiente no estoque" }],
      });
      const falha = await sincronizarProduto(recusado.id, falsoRecusa);
      conferir(
        "sincronizar com o Bling recusando o estoque: ok false, o erro diz que o cadastro foi e o estoque nao, e o ajuste segue pendente",
        [falha.ok, casaTexto(falha.erro, /estoque/i), casaTexto(falha.erro, /Saldo insuficiente/), await marcados(recusado.id)],
        [false, true, true, [false]],
      );
    }
  }

  // -------------------------------------------------------------------------
  // Icone do Bling na lista de Produtos (Tarefa 10)
  // -------------------------------------------------------------------------
  {
    console.log("\nIcone do Bling na lista");
    await limpar();

    // As Server Actions (`acoes-bling.js`) importam `revalidatePath` do Next, que nao existe fora dele:
    // aqui se testa o que elas usam (a conferencia do que vem do navegador) e o estado do icone, que e
    // o que a lista le. O icone sai SO do banco: nenhum teste deste bloco fala com o Bling, a nao ser
    // o falso, e so para deixar o produto sincronizado.
    const ID_NO_BLING = 15000000501;
    const criarNoRise = (sku, extra = {}) =>
      prisma.produto.create({
        data: {
          sku,
          tituloBase: "Motor de teste do icone",
          descricaoBase: "Linha 1\nLinha 2",
          precoVenda: "90.00",
          marca: "GENERICA",
          unidade: "UN",
          pesoKg: "0.25",
          alturaCm: "3",
          larguraCm: "4.5",
          comprimentoCm: "10",
          ncm: "85011019",
          origem: 0,
          localizacao: "A1",
          ...extra,
        },
      });
    // O mesmo produto, como o Bling o guarda: igual ao do Rise depois de normalizar (sem PATCH).
    const noBling = (codigo, extra = {}) => ({
      id: ID_NO_BLING,
      codigo,
      nome: "Motor de teste do icone",
      preco: 90,
      descricaoCurta: "<p>Linha 1<br>Linha 2</p>",
      marca: "Generica",
      unidade: "Un",
      pesoBruto: 0.25,
      dimensoes: { altura: 30, largura: 45, profundidade: 100, unidadeMedida: 2 },
      tributacao: { ncm: "85011019", origem: 0 },
      estoque: { minimo: 0, maximo: 0, localizacao: "A1" },
      ...extra,
    });
    // A linha como a lista de Produtos a le (`page.jsx` usa o mesmo include): se o include da lista
    // divergisse do que o envio le, o icone marcaria divergencia falsa logo depois de sincronizar.
    const iconeDe = async (id) => iconeBlingDoProduto(await prisma.produto.findUnique({ where: { id }, include: INCLUDE_DO_ICONE_BLING }));
    const VERDE_EM_DIA = { cor: "verde", divergente: false, motivos: [] };
    const novoFornecedor = (nome, cnpj) => prisma.fornecedor.create({ data: { nome: `ZZ Teste BS ${nome}`, ...(cnpj ? { cnpj } : {}) } });

    // --- O roteiro da Tarefa 10: cinza, verde, preco mudou, ajuste de estoque ---
    {
      const produto = await criarNoRise("ZZ-BS-3");
      const falso = criarBlingFalso({ produtos: [noBling("ZZ-BS-3")] });

      conferir("icone: produto nunca sincronizado = cinza, sem selo", await iconeDe(produto.id), { cor: "cinza", divergente: false, motivos: [] });

      const sincronizado = await sincronizarProduto(produto.id, falso);
      conferir("icone: sincronizarProduto com o Bling falso deu certo", sincronizado.ok, true);
      conferir("icone: logo depois de sincronizar = verde, sem selo (a assinatura da lista e a do envio)", await iconeDe(produto.id), VERDE_EM_DIA);

      await prisma.produto.update({ where: { id: produto.id }, data: { precoVenda: "95.00" } });
      conferir("icone: mudar o preco no Rise = verde com selo de campos", await iconeDe(produto.id), { cor: "verde", divergente: true, motivos: ["campos"] });

      const ajuste = await gravarAjusteDeEstoque(produto.id, { tipo: "ENTRADA", quantidade: 2 });
      conferir("icone: o ajuste de estoque foi gravado", ajuste.ok, true);
      conferir("icone: com ajuste de estoque pendente, os motivos incluem estoque (depois de campos)", await iconeDe(produto.id), { cor: "verde", divergente: true, motivos: ["campos", "estoque"] });

      // Sincronizar de novo leva o preco E o ajuste de estoque (desde 22/11/2026 o Sincronizar manda tudo).
      const denovo = await sincronizarProduto(produto.id, falso);
      conferir("icone: sincronizar de novo leva o preco e o ajuste ao Bling", [denovo.ok, denovo.alterados.map((alterado) => alterado.campo), denovo.estoque], [true, ["preco"], { enviados: 1, restantes: 0 }]);
      conferir("icone: ajuste ja enviado nao e pendente: verde, sem selo", await iconeDe(produto.id), VERDE_EM_DIA);

      // Sem nada pendente, o envio separado do estoque nao tem o que mandar.
      const enviado = await enviarAjustesDeEstoque(produto.id, falso);
      conferir("icone: o envio separado do estoque nao acha nada pendente", [enviado.ok, enviado.enviados, enviado.restantes], [true, 0, 0]);

      // O que o Rise nao envia nao acende o selo: ativo, estoque e nome do fornecedor ficam fora da assinatura.
      await prisma.produto.update({ where: { id: produto.id }, data: { ativo: false, estoque: 77 } });
      conferir("icone: desativar o produto e mudar o estoque (campos que nao sao enviados) nao acende o selo", await iconeDe(produto.id), VERDE_EM_DIA);
    }

    // --- Fornecedores: entram na assinatura, so os que podem ser enviados (CNPJ valido) ---
    {
      const fornecedor = await novoFornecedor("Icone Forn", "11.222.333/0001-81");
      const estrangeiro = await novoFornecedor("Icone Estrangeiro", null);
      const produto = await criarNoRise("ZZ-BS-4");
      const falso = criarBlingFalso({ produtos: [noBling("ZZ-BS-4")] });
      await sincronizarProduto(produto.id, falso);
      conferir("fornecedor: produto sincronizado sem fornecedor = verde, sem selo", await iconeDe(produto.id), VERDE_EM_DIA);

      const vinculo = await prisma.produtoFornecedor.create({ data: { produtoId: produto.id, fornecedorId: fornecedor.id, codigo: "FI-1", precoCusto: "10.00", padrao: true } });
      conferir("fornecedor: adicionado depois de sincronizar = selo de campos", await iconeDe(produto.id), { cor: "verde", divergente: true, motivos: ["campos"] });

      const comFornecedor = await sincronizarProduto(produto.id, falso);
      conferir("fornecedor: sincronizar envia o vinculo", [comFornecedor.ok, comFornecedor.fornecedores.enviados], [true, 1]);
      conferir("fornecedor: depois de sincronizar = verde, sem selo", await iconeDe(produto.id), VERDE_EM_DIA);

      await prisma.fornecedor.update({ where: { id: fornecedor.id }, data: { nome: "ZZ Teste BS Icone Forn Renomeado" } });
      conferir("fornecedor: renomear o fornecedor nao acende o selo (o nome so serve para achar o contato)", await iconeDe(produto.id), VERDE_EM_DIA);

      await prisma.produtoFornecedor.create({ data: { produtoId: produto.id, fornecedorId: estrangeiro.id, codigo: "EST-1" } });
      conferir("fornecedor: um sem CNPJ (estrangeiro) fica fora da assinatura: nao acende o selo", await iconeDe(produto.id), VERDE_EM_DIA);

      await prisma.produtoFornecedor.update({ where: { id: vinculo.id }, data: { precoCusto: "12.00" } });
      conferir("fornecedor: mudar o custo do vinculo = selo de campos", await iconeDe(produto.id), { cor: "verde", divergente: true, motivos: ["campos"] });

      await sincronizarProduto(produto.id, falso);
      conferir("fornecedor: sincronizar de novo apaga o selo", await iconeDe(produto.id), VERDE_EM_DIA);

      await prisma.produtoFornecedor.delete({ where: { id: vinculo.id } });
      conferir("fornecedor: removido depois de sincronizar = selo de campos", await iconeDe(produto.id), { cor: "verde", divergente: true, motivos: ["campos"] });

      const semFornecedor = await sincronizarProduto(produto.id, falso);
      conferir("fornecedor: sincronizar sem o fornecedor (o Rise nunca apaga vinculo no Bling) deu certo", semFornecedor.ok, true);
      conferir("fornecedor: e o icone volta a verde, sem selo", await iconeDe(produto.id), VERDE_EM_DIA);
    }

    // --- Mesmo CNPJ em dois vinculos: a lista escolhe o MESMO vinculo que o envio (padrao primeiro) ---
    {
      const antigo = await novoFornecedor("Icone Dup A", "11.444.777/0001-61");
      const padrao = await novoFornecedor("Icone Dup B", "11.444.777/0001-61");
      // O vinculo padrao nasce DEPOIS: so a ordem (padrao primeiro) o poe na frente do outro.
      const produto = await criarNoRise("ZZ-BS-5", {
        fornecedores: {
          create: [
            { fornecedorId: antigo.id, codigo: "A1", padrao: false },
            { fornecedorId: padrao.id, codigo: "B1", padrao: true },
          ],
        },
      });
      const falso = criarBlingFalso({ produtos: [noBling("ZZ-BS-5")] });
      const resultado = await sincronizarProduto(produto.id, falso);
      conferir("mesmo CNPJ em dois vinculos: o envio manda um so", [resultado.ok, resultado.fornecedores.enviados], [true, 1]);
      conferir("mesmo CNPJ em dois vinculos: o icone fica verde, sem selo (mesma ordem do envio)", await iconeDe(produto.id), VERDE_EM_DIA);
    }

    // --- iconeBlingDoProduto e pura: linha sem fornecedores nem contagem nao quebra ---
    {
      conferir("iconeBlingDoProduto: linha minima (sem fornecedores nem _count) = cinza, sem selo", iconeBlingDoProduto({ tituloBase: "So o nome" }), { cor: "cinza", divergente: false, motivos: [] });
      conferir("iconeBlingDoProduto: a contagem do banco entra como pendente (cinza com selo de estoque)", iconeBlingDoProduto({ tituloBase: "X", _count: { movimentosEstoque: 3 } }), { cor: "cinza", divergente: true, motivos: ["estoque"] });
      conferir(
        "iconeBlingDoProduto: sincronizado com a assinatura guardada de outro conteudo = campos",
        iconeBlingDoProduto({ tituloBase: "X", blingSincronizadoEm: new Date("2026-10-04T12:00:00Z"), blingAssinatura: "outra", fornecedores: [], _count: { movimentosEstoque: 0 } }),
        { cor: "verde", divergente: true, motivos: ["campos"] },
      );
      const casa = assinaturaDoRise(normalizarDoRise({ tituloBase: "X", precoVenda: "9.90" }), []);
      conferir(
        "iconeBlingDoProduto: sincronizado com a assinatura do mesmo conteudo (Decimal em texto) = verde, sem selo",
        iconeBlingDoProduto({ tituloBase: "X", precoVenda: "9.90", blingSincronizadoEm: new Date("2026-10-04T12:00:00Z"), blingAssinatura: casa, fornecedores: [], _count: { movimentosEstoque: 0 } }),
        VERDE_EM_DIA,
      );
    }

    // --- O que as Server Actions conferem antes de chamar a lib (vem do navegador, nao e de confianca) ---
    {
      conferir("produtoId valido: so texto nao vazio", ["prod_1", "x"].map(produtoIdValido), [true, true]);
      conferir(
        "produtoId invalido: vazio, so espaco, ausente, numero, objeto e lista nao passam",
        ["", "   ", undefined, null, 12, {}, [], ["a"], true].map(produtoIdValido),
        [false, false, false, false, false, false, false, false, false],
      );
      conferir("depositoId ausente (undefined ou null) vale: o envio escolhe o deposito padrao", [undefined, null].map(depositoIdValido), [true, true]);
      conferir("depositoId valido: inteiro positivo", [1, 14200000001, Number.MAX_SAFE_INTEGER].map(depositoIdValido), [true, true, true]);
      conferir(
        "depositoId invalido: texto (mesmo numerico), vazio, 0, negativo, 1.5, NaN, Infinity, passa de inteiro seguro, booleano, objeto e lista nao passam",
        ["12", "", "abc", 0, -1, 1.5, NaN, Infinity, 2 ** 60, true, {}, [], [1]].map(depositoIdValido),
        [false, false, false, false, false, false, false, false, false, false, false, false, false],
      );
    }
  }

  // -------------------------------------------------------------------------
  // Pop-up do Bling e botao "Sincronizar estoque com Bling" (Tarefa 11)
  // -------------------------------------------------------------------------
  {
    console.log("\nApresentacao do pop-up e do botao de estoque");

    // As Server Actions e os componentes nao sao executados aqui (revalidatePath e React nao existem
    // fora do Next): o que decide o texto e a releitura mora em `apresentacao.js`, sem imports, e e isso
    // que se testa. Sem banco e sem Bling.
    const NBSP = " ";

    // --- fraseDasDivergencias: a frase do alto da janela (pedido do dono em 21/11/2026: o 110304 dizia
    // "1 item(ns) diferente(s)" com 0 e 0 dos dois lados, e ninguem entendia que era ajuste por enviar) ---
    {
      const estoque = (riseEstoque, blingSaldo, pendentes) => ({ riseEstoque, blingSaldo, pendentes });
      conferir(
        "so ajuste pendente e estoque IGUAL: diz que o saldo e o mesmo e quantos ajustes faltam enviar",
        fraseDasDivergencias(1, estoque(0, 0, 2)),
        { destaque: "Estoque igual (0 un.)", resto: ", mas 2 ajustes lançados no Rise ainda não foram enviados ao Bling." },
      );
      conferir(
        "so ajuste pendente e estoque DIFERENTE: os dois numeros e o ajuste no singular",
        fraseDasDivergencias(1, estoque(5, 3, 1)),
        { destaque: "Estoque diferente (Rise 5, Bling 3)", resto: ": 1 ajuste lançado no Rise ainda não foi enviado ao Bling." },
      );
      conferir(
        "outras divergencias (com ou sem estoque): a frase de sempre",
        [fraseDasDivergencias(3, estoque(0, 0, 2)), fraseDasDivergencias(1, estoque(4, 4, 0))],
        [
          { destaque: "3 itens diferentes", resto: " entre o produto salvo no Rise e o Bling." },
          { destaque: "1 item diferente", resto: " entre o produto salvo no Rise e o Bling." },
        ],
      );
      conferir("sem o saldo do Bling (nunca lido): a frase de sempre", fraseDasDivergencias(1, estoque(2, null, 1)).destaque, "1 item diferente");
    }

    // --- valorParaTela: o valor normalizado como a tela o mostra ---
    {
      conferir("valorParaTela: vazio (null, undefined, texto vazio) = null, para a tela dizer 'vazio'", [null, undefined, ""].map((valor) => valorParaTela("nome", valor)), [null, null, null]);
      conferir("valorParaTela: zero e valor, nao vazio (origem 0 = nacional)", [valorParaTela("origem", 0), valorParaTela("estoqueMinimo", 0)], ["0", "0"]);
      conferir("valorParaTela: preco em reais", valorParaTela("preco", 95), `R$95,00`);
      conferir("valorParaTela: preco com milhar e centavos", valorParaTela("preco", 1234.5), `R$1.234,50`);
      conferir("valorParaTela: peso em kg, medidas em cm e % de tributos", [valorParaTela("peso", 0.25), valorParaTela("altura", 3), valorParaTela("comprimento", 10.5), valorParaTela("percentualTributos", 12.5)], ["0,25 kg", "3 cm", "10,5 cm", "12,5%"]);
      conferir("valorParaTela: peso com 3 casas nao perde precisao", valorParaTela("peso", 0.125), "0,125 kg");
      conferir("valorParaTela: numero sem unidade (estoque minimo)", valorParaTela("estoqueMinimo", 5), "5");
      conferir("valorParaTela: texto fica como esta, com as quebras de linha", valorParaTela("descricao", "Linha 1\nLinha 2"), "Linha 1\nLinha 2");
    }

    // --- resumirEstoqueDaLista: o botao da lista ---
    {
      const falha = (n) => ({ sku: `ZZ-${n}`, erro: `erro ${n}` });
      const doze = Array.from({ length: 12 }, (_, indice) => falha(indice + 1));

      conferir("limite de falhas visiveis: 10", LIMITE_DE_FALHAS_VISIVEIS, 10);

      const tudo = resumirEstoqueDaLista({ ok: true, atualizados: 3, semCodigoNoBling: 2, falhas: [] });
      conferir("resumo: a linha e 'N atualizados, M sem esse codigo no Bling'", tudo.linha, "3 atualizados, 2 sem esse código no Bling");
      conferir("resumo: tudo atualizado e sem falha = tom ok, nenhuma falha", [tudo.tom, tudo.falhas, tudo.falhasOcultas], ["ok", [], 0]);

      const nenhum = resumirEstoqueDaLista({ ok: true, atualizados: 0, semCodigoNoBling: 5, falhas: [] });
      conferir("resumo: ok:true com 0 atualizados NAO e 'tudo atualizado': a linha diz 0 e o tom e de atencao", [nenhum.linha, nenhum.tom], ["0 atualizados, 5 sem esse código no Bling", "atencao"]);

      const comFalhas = resumirEstoqueDaLista({ ok: true, atualizados: 4, semCodigoNoBling: 0, falhas: [falha(1), falha(2)] });
      conferir("resumo: ok:true com falhas = tom de atencao, e as falhas vem com sku e erro", [comFalhas.linha, comFalhas.tom, comFalhas.falhas, comFalhas.falhasOcultas], ["4 atualizados, 0 sem esse código no Bling", "atencao", [falha(1), falha(2)], 0]);

      const longa = resumirEstoqueDaLista({ ok: true, atualizados: 1, semCodigoNoBling: 0, falhas: doze });
      conferir("resumo: 12 falhas mostram as 10 primeiras e 'e mais 2' (a contagem e das que ficaram de fora)", [longa.falhas, longa.falhasOcultas], [doze.slice(0, 10), 2]);
      conferir("resumo: exatamente 10 falhas nao escondem nenhuma", resumirEstoqueDaLista({ falhas: doze.slice(0, 10) }).falhasOcultas, 0);
      conferir("resumo: 11 falhas escondem 1", resumirEstoqueDaLista({ falhas: doze.slice(0, 11) }).falhasOcultas, 1);

      conferir("resumo: resposta sem campos (ou nula) conta zero, sem quebrar", [resumirEstoqueDaLista({}).linha, resumirEstoqueDaLista(null).linha, resumirEstoqueDaLista(undefined).falhas], ["0 atualizados, 0 sem esse código no Bling", "0 atualizados, 0 sem esse código no Bling", []]);
      conferir("resumo: numero estranho conta zero", resumirEstoqueDaLista({ atualizados: "x", semCodigoNoBling: -3, falhas: "nao e lista" }).linha, "0 atualizados, 0 sem esse código no Bling");
    }

    // --- mudouNoBling: quando o pop-up le o Bling de novo depois de um envio ---
    {
      // Sincronizar: ok sempre rele; falha so se o PATCH ou algum fornecedor ja tinha ido.
      conferir("mudouNoBling sincronizar: ok = sim (mesmo sem nada a enviar: a tela mostra o estado de agora)", mudouNoBling("sincronizar", { ok: true, alterados: [], fornecedores: { enviados: 0, avisos: [] } }), true);
      conferir("mudouNoBling sincronizar: falha com campo ja enviado = sim", mudouNoBling("sincronizar", { ok: false, erro: "x", alterados: [{ campo: "preco", de: 1, para: 2 }], fornecedores: { enviados: 0, avisos: [] } }), true);
      conferir("mudouNoBling sincronizar: falha com fornecedor ja enviado = sim", mudouNoBling("sincronizar", { ok: false, erro: "x", alterados: [], fornecedores: { enviados: 2, avisos: [] } }), true);
      conferir("mudouNoBling sincronizar: falha sem nada enviado (escrita bloqueada) = nao: nada mudou, nao se le o Bling a toa", mudouNoBling("sincronizar", { ok: false, erro: "Escrita bloqueada", alterados: [], fornecedores: { enviados: 0, avisos: [] } }), false);
      // Cadastrar: o id so existe se o POST passou.
      conferir("mudouNoBling cadastrar: ok = sim", mudouNoBling("cadastrar", { ok: true, blingId: 7 }), true);
      conferir("mudouNoBling cadastrar: falha depois de criar (tem blingId) = sim", mudouNoBling("cadastrar", { ok: false, erro: "x", blingId: 7 }), true);
      conferir("mudouNoBling cadastrar: falha sem blingId = nao", mudouNoBling("cadastrar", { ok: false, erro: "x" }), false);
      // Estoque: o envio para na primeira falha, e o que ja foi fica.
      conferir("mudouNoBling estoque: ok = sim", mudouNoBling("estoque", { ok: true, enviados: 2, restantes: 0 }), true);
      conferir("mudouNoBling estoque: falha com ajuste ja enviado = sim (o saldo do Bling mudou)", mudouNoBling("estoque", { ok: false, erro: "x", enviados: 1, restantes: 2 }), true);
      conferir("mudouNoBling estoque: falha sem ajuste enviado = nao", mudouNoBling("estoque", { ok: false, erro: "x", enviados: 0, restantes: 3 }), false);
      conferir("mudouNoBling estoque: precisaDeposito (nada foi enviado) = nao", mudouNoBling("estoque", { ok: false, erro: "x", enviados: 0, restantes: 3, precisaDeposito: [{ id: 1, descricao: "A" }] }), false);
      // Resposta que nao e o que se espera nunca derruba a tela.
      conferir("mudouNoBling: tipo desconhecido, resposta nula ou vazia = nao", [mudouNoBling("outro", { ok: true }), mudouNoBling("sincronizar", null), mudouNoBling("estoque", undefined), mudouNoBling("cadastrar", {})], [false, false, false, false]);
    }

    // --- resumirEnvio: o que a tela conta do envio, com o rotulo do campo ---
    {
      const rotulos = { preco: "Preço", nome: "Nome", descricao: "Descricao" };

      const enviouTudo = resumirEnvio(
        "sincronizar",
        { ok: true, alterados: [{ campo: "preco", de: 90, para: 95 }, { campo: "nome", de: "Motor", para: "Motor CC" }], fornecedores: { enviados: 1, avisos: [] } },
        rotulos,
      );
      conferir("resumirEnvio sincronizar ok: titulo, um campo por linha (de ... para ...) e os fornecedores", enviouTudo, {
        titulo: "Sincronizado com o Bling.",
        linhas: [`Preço: de R$90,00 para R$95,00`, "Nome: de Motor para Motor CC", "Fornecedores enviados: 1."],
      });

      conferir("resumirEnvio sincronizar ok sem nada a enviar: o Bling ja estava igual", resumirEnvio("sincronizar", { ok: true, alterados: [], fornecedores: { enviados: 0, avisos: [] } }, rotulos), {
        titulo: "Nada para enviar: o Bling já estava igual ao Rise.",
        linhas: [],
      });

      conferir(
        "resumirEnvio sincronizar com falha no meio: diz o que foi antes da falha",
        resumirEnvio("sincronizar", { ok: false, erro: "x", alterados: [{ campo: "preco", de: 90, para: 95 }], fornecedores: { enviados: 0, avisos: [] } }, rotulos),
        { titulo: "Antes da falha, foi enviado ao Bling:", linhas: [`Preço: de R$90,00 para R$95,00`] },
      );
      conferir("resumirEnvio sincronizar com falha e nada enviado: nada a contar (null)", resumirEnvio("sincronizar", { ok: false, erro: "Escrita bloqueada", alterados: [], fornecedores: { enviados: 0, avisos: [] } }, rotulos), null);

      conferir(
        "resumirEnvio: campo sem rotulo conhecido mostra o id; valor vazio diz 'vazio'",
        resumirEnvio("sincronizar", { ok: true, alterados: [{ campo: "cest", de: null, para: "2800100" }], fornecedores: { enviados: 0, avisos: [] } }, rotulos).linhas,
        ["cest: de vazio para 2800100"],
      );
      const longo = "x".repeat(200);
      const abreviado = resumirEnvio("sincronizar", { ok: true, alterados: [{ campo: "descricao", de: longo, para: "curta" }], fornecedores: { enviados: 0, avisos: [] } }, rotulos).linhas[0];
      conferir("resumirEnvio: valor comprido e abreviado (a descricao inteira nao entra na mensagem)", [abreviado.length < 120, abreviado.includes("..."), abreviado.startsWith("Descricao: de ")], [true, true, true]);

      conferir("resumirEnvio cadastrar ok: o id no Bling", resumirEnvio("cadastrar", { ok: true, blingId: 123 }), { titulo: "Produto cadastrado no Bling (id 123).", linhas: [] });
      conferir("resumirEnvio cadastrar falha depois de criar: diz que o produto ja existe la", resumirEnvio("cadastrar", { ok: false, erro: "x", blingId: 123 }), { titulo: "O produto foi criado no Bling (id 123), mas o envio não terminou.", linhas: [] });
      conferir("resumirEnvio cadastrar falha sem id: nada a contar", resumirEnvio("cadastrar", { ok: false, erro: "Escrita bloqueada" }), null);

      conferir("resumirEnvio estoque ok: quantos ajustes foram", resumirEnvio("estoque", { ok: true, enviados: 2, restantes: 0 }), { titulo: "2 ajuste(s) de estoque enviado(s) ao Bling.", linhas: [] });
      conferir("resumirEnvio estoque ok sem pendente: nao havia o que enviar", resumirEnvio("estoque", { ok: true, enviados: 0, restantes: 0 }), { titulo: "Não havia ajuste de estoque pendente.", linhas: [] });
      conferir("resumirEnvio estoque falha depois de enviar alguns: quantos foram e quantos ficaram", resumirEnvio("estoque", { ok: false, erro: "x", enviados: 1, restantes: 2 }), { titulo: "1 ajuste(s) de estoque foram ao Bling antes da falha; 2 continuam pendente(s).", linhas: [] });
      conferir("resumirEnvio estoque falha sem enviar (ou precisaDeposito): nada a contar", [resumirEnvio("estoque", { ok: false, erro: "x", enviados: 0, restantes: 3 }), resumirEnvio("estoque", { ok: false, erro: "x", enviados: 0, restantes: 3, precisaDeposito: [{ id: 1, descricao: "A" }] })], [null, null]);

      conferir("resumirEnvio: tipo desconhecido ou resposta nula = null", [resumirEnvio("outro", { ok: true }), resumirEnvio("sincronizar", null), resumirEnvio("estoque", undefined)], [null, null, null]);
    }
  }

  // -------------------------------------------------------------------------
  // Composicao (kit) na sincronizacao: leitura, diferenca, cadastro e PATCH (07/10/2026)
  // -------------------------------------------------------------------------
  console.log("\nComposicao (kit)");
  {
    const { createHash } = await import("node:crypto");
    // Compara sem acento (as mensagens da tela tem acento; a expressao vai sem).
    const casaTexto = (texto, regex) => typeof texto === "string" && regex.test(texto.normalize("NFD").replace(/\p{M}/gu, ""));
    const kitDoRise =(pecas) => ({ tipo: "COMPOSICAO", componentes: pecas.map(([sku, quantidade]) => ({ quantidade, componente: { sku } })) });

    // --- Regras puras ---
    conferir("Rise: kit vira texto por codigo (ordenado, maiusculas), simples e kit sem pecas = null", [
      normalizarDoRise(kitDoRise([["zz-b", 1], ["ZZ-A", 2]])).composicao,
      normalizarDoRise({ tipo: "SIMPLES", componentes: [] }).composicao,
      normalizarDoRise(kitDoRise([])).composicao,
    ], ["ZZ-A x2; ZZ-B x1", null, null]);

    const blingKit = { formato: "E", estrutura: { tipoEstoque: "V", componentes: [{ produto: { id: 2 }, quantidade: 1 }, { produto: { id: 1 }, quantidade: "2.00" }] } };
    const codigos = new Map([[1, "zz-a"], [2, "ZZ-B"]]);
    conferir("Bling: estrutura com os codigos das pecas vira o mesmo texto do Rise", normalizarDoBling(blingKit, { codigosDasPecas: codigos }).composicao, "ZZ-A x2; ZZ-B x1");
    conferir("Bling: peca sem codigo resolvido aparece pelo id (nunca some da comparacao)", normalizarDoBling(blingKit, { codigosDasPecas: new Map([[1, "ZZ-A"]]) }).composicao, "ZZ-A x2; id 2 x1");
    conferir("Bling simples: composicao null", normalizarDoBling({ formato: "S" }).composicao, null);
    conferir(
      "diferenca: composicao igual some; quantidade diferente vira 'diferente'; kit so no Bling e 'vazioNoRise' (nao apaga)",
      [
        diferencas({ composicao: "ZZ-A x2" }, { composicao: "ZZ-A x2" }).filter((d) => d.campo === "composicao").length,
        diferencas({ composicao: "ZZ-A x3" }, { composicao: "ZZ-A x2" }).find((d) => d.campo === "composicao")?.tipo,
        diferencas({ composicao: null }, { composicao: "ZZ-A x2" }).find((d) => d.campo === "composicao")?.tipo,
      ],
      [0, "diferente", "vazioNoRise"],
    );

    // A assinatura de um produto SIMPLES nao pode mudar com o campo novo: senao todo produto ja sincronizado
    // acenderia o "!" na lista. Conferida contra a conta de antes (os 18 campos, sem a composicao).
    const simples = normalizarDoRise({ tituloBase: "Produto simples", precoVenda: "10.00", tipo: "SIMPLES", componentes: [] });
    const conteudoAntigo = {};
    for (const { id } of CAMPOS_DE_ENVIO) if (id !== "composicao") conteudoAntigo[id] = simples[id] ?? null;
    conteudoAntigo.fornecedores = [];
    conferir(
      "assinatura de produto simples igual a de antes da composicao existir",
      assinaturaDoRise(simples, []),
      createHash("sha256").update(JSON.stringify(conteudoAntigo)).digest("hex"),
    );
    conferir("assinatura de kit muda com a quantidade", assinaturaDoRise({ ...simples, composicao: "ZZ-A x2" }, []) !== assinaturaDoRise({ ...simples, composicao: "ZZ-A x3" }, []), true);

    const pecasNoBling = [{ id: 15000000701, quantidade: 2 }, { id: 15000000702, quantidade: 1 }];
    const riseKit = { ...normalizarDoRise({}), nome: "Kit", composicao: "ZZ-A x2; ZZ-B x1" };
    const cadastroKit = montarCorpoDeCadastro("ZZ-BS-KIT", riseKit, { pecasNoBling });
    conferir(
      "cadastro de kit: formato E e estrutura virtual com os ids achados",
      [cadastroKit.formato, cadastroKit.estrutura],
      ["E", { tipoEstoque: "V", componentes: [{ produto: { id: 15000000701 }, quantidade: 2 }, { produto: { id: 15000000702 }, quantidade: 1 }] }],
    );
    conferir("cadastro de kit SEM as pecas achadas: corpo de simples, sem estrutura", [montarCorpoDeCadastro("ZZ-BS-KIT", riseKit).formato, "estrutura" in montarCorpoDeCadastro("ZZ-BS-KIT", riseKit)], ["S", false]);
    conferir(
      "PATCH com a composicao alterada: so a estrutura, mantendo o tipoEstoque do Bling (F fica F)",
      montarCorpoParcial({ formato: "E", estrutura: { tipoEstoque: "F", componentes: [] } }, riseKit, ["composicao"], { pecasNoBling }),
      { estrutura: { tipoEstoque: "F", componentes: [{ produto: { id: 15000000701 }, quantidade: 2 }, { produto: { id: 15000000702 }, quantidade: 1 }] } },
    );
    conferir("PATCH sem tipoEstoque no Bling: V", montarCorpoParcial({ formato: "E" }, riseKit, ["composicao"], { pecasNoBling }).estrutura.tipoEstoque, "V");
    conferir("PATCH com composicao alterada mas sem as pecas achadas: nao leva estrutura", montarCorpoParcial({ formato: "E" }, riseKit, ["composicao"]), {});

    // --- Banco + Bling falso ---
    const ID_P1 = 15000000701;
    const ID_P2 = 15000000702;
    const ID_KIT = 15000000799;
    // O blingId guardado nas pecas e de MENTIRA (999...): prova que o envio usa o id achado pelo codigo.
    const p1 = await prisma.produto.create({ data: { sku: "ZZ-BS-KP1", tituloBase: "Peca 1 do kit", tipo: "SIMPLES", conferido: true, blingId: "999000001", estoque: 10 } });
    const p2 = await prisma.produto.create({ data: { sku: "ZZ-BS-KP2", tituloBase: "Peca 2 do kit", tipo: "SIMPLES", conferido: true, blingId: "999000002", estoque: 10 } });
    const kit = await prisma.produto.create({ data: { sku: "ZZ-BS-KIT", tituloBase: "Kit de teste do envio", precoVenda: "30.00", unidade: "UN", tipo: "COMPOSICAO" } });
    await prisma.produtoComponente.createMany({ data: [{ kitId: kit.id, componenteId: p1.id, quantidade: 2, ordem: 0 }, { kitId: kit.id, componenteId: p2.id, quantidade: 1, ordem: 1 }] });
    const pecaNoBling = (id, codigo) => ({ id, codigo, nome: `Peca ${codigo}`, preco: 5, formato: "S" });
    const doMetodoBs = (falso, metodo) => falso.chamadas.filter((chamada) => chamada.metodo === metodo);

    // Cadastrar o kit: as pecas sao achadas pelo codigo e vao na estrutura.
    const falso = criarBlingFalso({ produtos: [pecaNoBling(ID_P1, "ZZ-BS-KP1"), pecaNoBling(ID_P2, "ZZ-BS-KP2")] });
    const cadastrado = await cadastrarNoBling(kit.id, falso);
    const post = doMetodoBs(falso, "POST").find((chamada) => chamada.caminho === "/produtos");
    conferir("cadastrar kit: ok", cadastrado.ok, true);
    conferir(
      "cadastrar kit: POST com formato E e as pecas pelos ids ACHADOS (nunca o blingId 999 guardado)",
      [post?.corpo?.formato, post?.corpo?.estrutura],
      ["E", { tipoEstoque: "V", componentes: [{ produto: { id: ID_P1 }, quantidade: 2 }, { produto: { id: ID_P2 }, quantidade: 1 }] }],
    );
    conferir("cadastrar kit: nenhum corpo leva o id 999 guardado", JSON.stringify(falso.chamadas.map((chamada) => chamada.corpo ?? null)).includes("999000"), false);

    // O pop-up do kit recem cadastrado: a composicao e igual (zero diferenca nela).
    const popup = await lerParaPopup(kit.id, falso);
    conferir("pop-up do kit cadastrado: ok, sem diferenca na composicao", [popup.ok, popup.diferencas.filter((diferenca) => diferenca.campo === "composicao").length], [true, 0]);

    // O icone: o kit sincronizado fica verde e sem selo (a assinatura leva a composicao igual ao envio).
    const lidoParaIcone = await prisma.produto.findUnique({ where: { id: kit.id }, include: INCLUDE_DO_ICONE_BLING });
    conferir("icone do kit cadastrado: verde e sem selo", iconeBlingDoProduto(lidoParaIcone), { cor: "verde", divergente: false, motivos: [] });

    // Mudar a quantidade no Rise: o icone acende e o Sincronizar manda SO a estrutura.
    await prisma.produtoComponente.update({ where: { kitId_componenteId: { kitId: kit.id, componenteId: p1.id } }, data: { quantidade: 3 } });
    const iconeMudou = iconeBlingDoProduto(await prisma.produto.findUnique({ where: { id: kit.id }, include: INCLUDE_DO_ICONE_BLING }));
    conferir("icone depois de mudar a quantidade: selo de campos", iconeMudou.motivos, ["campos"]);
    const patchesAntes = doMetodoBs(falso, "PATCH").length;
    const sincronizado = await sincronizarProduto(kit.id, falso);
    const patch = doMetodoBs(falso, "PATCH").slice(patchesAntes)[0];
    conferir("sincronizar kit: ok e a composicao listada como alterada", [sincronizado.ok, sincronizado.alterados.map((item) => item.campo)], [true, ["composicao"]]);
    conferir(
      "sincronizar kit: PATCH so com a estrutura nova (P1 x3), no id do kit achado pelo codigo",
      [Object.keys(patch?.corpo ?? {}), patch?.corpo?.estrutura?.componentes],
      [["estrutura"], [{ produto: { id: ID_P1 }, quantidade: 3 }, { produto: { id: ID_P2 }, quantidade: 1 }]],
    );
    conferir("depois do envio o pop-up nao acusa mais a composicao", (await lerParaPopup(kit.id, falso)).diferencas.filter((diferenca) => diferenca.campo === "composicao").length, 0);

    // Peca que nao existe no Bling: recusa sem POST.
    const p3 = await prisma.produto.create({ data: { sku: "ZZ-BS-KP3", tituloBase: "Peca 3 (so no Rise)", tipo: "SIMPLES", conferido: true, blingId: "999000003" } });
    const kit2 = await prisma.produto.create({ data: { sku: "ZZ-BS-KIT2", tituloBase: "Kit com peca faltando", precoVenda: "20.00", tipo: "COMPOSICAO" } });
    await prisma.produtoComponente.createMany({ data: [{ kitId: kit2.id, componenteId: p1.id, quantidade: 1 }, { kitId: kit2.id, componenteId: p3.id, quantidade: 1 }] });
    const falsoFalta = criarBlingFalso({ produtos: [pecaNoBling(ID_P1, "ZZ-BS-KP1")] });
    const faltou = await cadastrarNoBling(kit2.id, falsoFalta);
    conferir(
      "cadastrar kit com peca que nao esta no Bling: ok false dizendo a peca, e nenhum POST",
      [faltou.ok, faltou.erro?.includes("ZZ-BS-KP3"), doMetodoBs(falsoFalta, "POST").length],
      [false, true, 0],
    );

    // Kit no Rise, mas o codigo e um produto SIMPLES no Bling: o Rise nao o transforma em kit.
    const falsoSimples = criarBlingFalso({ produtos: [pecaNoBling(ID_P1, "ZZ-BS-KP1"), pecaNoBling(ID_P2, "ZZ-BS-KP2"), { id: ID_KIT, codigo: "ZZ-BS-KIT", nome: "Kit de teste do envio", preco: 30, formato: "S" }] });
    const recusado = await sincronizarProduto(kit.id, falsoSimples);
    conferir(
      "sincronizar kit cujo codigo e simples no Bling: ok false e nenhum PATCH",
      [recusado.ok, casaTexto(recusado.erro, /produto simples/), doMetodoBs(falsoSimples, "PATCH").length],
      [false, true, 0],
    );

    // O pop-up de um kit do Bling cuja peca sumiu: erro de leitura, e nao "sem composicao".
    const falsoSumiu = criarBlingFalso({
      produtos: [pecaNoBling(ID_P1, "ZZ-BS-KP1"), { id: ID_KIT, codigo: "ZZ-BS-KIT", nome: "Kit", preco: 30, formato: "E", estrutura: { tipoEstoque: "V", componentes: [{ produto: { id: 15000000777 }, quantidade: 1 }] } }],
    });
    const lidoSumiu = await lerParaPopup(kit.id, falsoSumiu);
    conferir("pop-up de kit com peca que sumiu do Bling: ok false com o motivo", [lidoSumiu.ok, casaTexto(lidoSumiu.erro, /nao existe mais/)], [false, true]);
  }

  // -------------------------------------------------------------------------
  // Fotos na sincronizacao (14/10/2026): o Bling acumula, nao duplica, so lista vazia apaga e baixa em
  // segundo plano (medido no produto de teste ZZ-TESTE-BLING)
  // -------------------------------------------------------------------------
  console.log("\nFotos");
  {
    const { fotosDoBling, fotosDoRise, planoDasFotos, resumoDasFotos } = await import("../src/lib/blingSync/fotos.js");
    const { montarCorpoDeFotos } = await import("../src/lib/blingSync/corpo.js");
    const casaTexto = (texto, regex) => typeof texto === "string" && regex.test(texto.normalize("NFD").replace(/\p{M}/gu, ""));
    const hex = (n) => String(n).padStart(32, "a");
    const BASE = "https://rise.teste";
    const urlDe = (sku, n) => `${BASE}/api/arquivos/${sku}/imagens/${hex(n)}.jpg`;
    const conteudoDe = (n) => Buffer.from(`conteudo-da-foto-${n}`);

    // --- Regras puras ---
    const produtoDeFotos = { sku: "ZZ-BS-FOTO", arquivos: [{ arquivo: `${hex(1)}.jpg` }, { arquivo: `${hex(2)}.jpg` }, { arquivo: "" }] };
    conferir(
      "fotos do Rise: nome, caminho relativo (a tela) e endereco publico (o Bling), sem barra dupla e sem arquivo vazio",
      fotosDoRise(produtoDeFotos, `${BASE}/`),
      [1, 2].map((n) => ({ arquivo: `${hex(n)}.jpg`, caminho: `/api/arquivos/ZZ-BS-FOTO/imagens/${hex(n)}.jpg`, url: urlDe("ZZ-BS-FOTO", n) })),
    );
    conferir("fotos do Rise sem APP_URL_PUBLICA: o endereco publico e null", fotosDoRise(produtoDeFotos, "").map((foto) => foto.url), [null, null]);

    const blingComFotos = {
      midia: {
        imagens: {
          internas: [
            { link: "https://orgbling.s3.amazonaws.com/c/a1?Expires=1", linkMiniatura: "https://orgbling.s3.amazonaws.com/c/t/a1?Expires=1" },
            { link: "https://orgbling.s3.amazonaws.com/c/a1?Expires=1", linkMiniatura: "https://orgbling.s3.amazonaws.com/c/t/a1?Expires=1" },
            { link: "javascript:alert(1)" },
            { link: "https://orgbling.s3.amazonaws.com/c/a2?Expires=1" },
          ],
          externas: [{ link: "https://fora.exemplo.com/f.jpg" }],
        },
      },
    };
    conferir(
      "fotos do Bling: internas e externas, sem repetir e sem link que nao e http(s); sem miniatura usa o link",
      fotosDoBling(blingComFotos).map((foto) => [foto.link, foto.miniatura]),
      [
        ["https://orgbling.s3.amazonaws.com/c/a1?Expires=1", "https://orgbling.s3.amazonaws.com/c/t/a1?Expires=1"],
        ["https://orgbling.s3.amazonaws.com/c/a2?Expires=1", "https://orgbling.s3.amazonaws.com/c/a2?Expires=1"],
        ["https://fora.exemplo.com/f.jpg", "https://fora.exemplo.com/f.jpg"],
      ],
    );
    conferir("fotos do Bling: produto sem midia = lista vazia", [fotosDoBling({}).length, fotosDoBling(null).length], [0, 0]);

    // O plano: o que o Sincronizar faz com as fotos, pelo CONTEUDO (md5) e pela ordem.
    const plano = (rise, bling) => {
      const { acao, enviar, porContagem } = planoDasFotos(rise, bling);
      return [acao, enviar, porContagem];
    };
    conferir("plano: Bling sem foto = acrescenta todas", plano(["A", "B", "C"], []), ["acrescentar", [0, 1, 2], false]);
    conferir("plano: Bling com as primeiras do Rise na mesma ordem = acrescenta so as que faltam", plano(["A", "B", "C"], ["A"]), ["acrescentar", [1, 2], false]);
    conferir("plano: fotos iguais e na mesma ordem = nenhuma", plano(["A", "B", "C"], ["A", "B", "C"]), ["nenhuma", [], false]);
    conferir("plano: o Bling tem foto que o Rise nao tem = substitui", plano(["A", "B", "C"], ["X"]), ["substituir", [0, 1, 2], false]);
    conferir("plano: a mesma quantidade com uma foto trocada = substitui", plano(["A", "B", "C"], ["A", "B", "X"]), ["substituir", [0, 1, 2], false]);
    conferir("plano: ordem diferente (a primeira e a principal) = substitui", plano(["A", "B", "C"], ["A", "C", "B"]), ["substituir", [0, 1, 2], false]);
    conferir("plano: o Bling tem fotos a mais = substitui", plano(["A", "B"], ["A", "B", "C"]), ["substituir", [0, 1], false]);
    conferir("plano: Rise sem foto nunca apaga a do Bling", plano([], ["X", "Y"]), ["nenhuma", [], false]);
    conferir("plano: fotos do Rise com o mesmo conteudo contam uma so (o Bling guarda uma)", [plano(["A", "A", "B"], ["A", "B"]), plano(["A", "A", "B"], [])], [["nenhuma", [], false], ["acrescentar", [0, 2], false]]);
    conferir("plano: sem abrir alguma foto do Bling compara pela quantidade (igual = nenhuma, diferente = substitui)", [plano(["A", "B"], [null, null]), plano(["A", "B"], [null])], [["nenhuma", [], true], ["substituir", [0, 1], true]]);

    const resumo = resumoDasFotos([{ caminho: "/c0", url: "https://x/c0" }], [{ link: "https://s3/a", miniatura: "https://s3/t/a" }], planoDasFotos(["A"], ["X"]));
    conferir(
      "resumo: os dois lados, a acao, quantas enviar e se pode enviar",
      [resumo.rise.total, resumo.bling.total, resumo.acao, resumo.quantasEnviar, resumo.diferente, resumo.podeEnviar, resumo.motivo],
      [1, 1, "substituir", 1, true, true, null],
    );
    const semEndereco = resumoDasFotos([{ caminho: "/c0", url: null }], [], planoDasFotos(["A"], []));
    conferir("resumo: sem APP_URL_PUBLICA nao pode enviar e diz por que", [semEndereco.podeEnviar, /APP_URL_PUBLICA/.test(semEndereco.motivo)], [false, true]);

    conferir(
      "corpo das fotos: o video do produto vai junto (o Bling exige) e so link http(s) entra",
      montarCorpoDeFotos("https://youtu.be/x", ["https://a/1.jpg", "javascript:alert(1)", "", "http://a/2.jpg"]),
      { midia: { video: { url: "https://youtu.be/x" }, imagens: { imagensURL: [{ link: "https://a/1.jpg" }, { link: "http://a/2.jpg" }] } } },
    );
    conferir("corpo das fotos: lista vazia e video ausente = apagar tudo, video vazio", montarCorpoDeFotos(undefined, []), { midia: { video: { url: "" }, imagens: { imagensURL: [] } } });

    // A leitura de verdade (disco): a memoria do hash nao pode esconder que a foto sumiu depois de lida.
    {
      const { mkdir, rm, unlink, writeFile } = await import("node:fs/promises");
      const { caminhoDe } = await import("../src/lib/arquivos.js");
      const { md5DasFotosDoRise } = await import("../src/lib/blingSync/fotos.js");
      const { createHash } = await import("node:crypto");
      const caminho = caminhoDe("ZZ-BS-FOTOREAL", "IMAGEM", `${hex(7)}.jpg`);
      const pasta = caminho.replace(/[\\/]imagens[\\/][^\\/]+$/, "");
      try {
        await mkdir(caminho.replace(/[^\\/]+$/, ""), { recursive: true });
        await writeFile(caminho, "conteudo-no-disco");
        const esperado = createHash("md5").update("conteudo-no-disco").digest("hex");
        const lerAgora = () => md5DasFotosDoRise({ sku: "ZZ-BS-FOTOREAL" }, [{ arquivo: `${hex(7)}.jpg` }]);
        conferir("disco: o md5 do arquivo e o do conteudo (e a segunda leitura, da memoria, igual)", [await lerAgora(), await lerAgora()], [[esperado], [esperado]]);
        await unlink(caminho);
        conferir("disco: o arquivo sumiu depois de lido: volta null mesmo com a memoria", await lerAgora(), [null]);
      } finally {
        await rm(pasta, { recursive: true, force: true });
      }
    }

    // --- Banco + Bling falso ---
    const enderecoAntes = config.appUrlPublica;
    config.appUrlPublica = BASE;
    try {
      const produto = await prisma.produto.create({ data: { sku: "ZZ-BS-FOTO", tituloBase: "Produto com fotos", precoVenda: "10.00", unidade: "UN" } });
      await prisma.produtoArquivo.createMany({
        data: [
          { produtoId: produto.id, tipo: "IMAGEM", papel: "FOTO", arquivo: `${hex(1)}.jpg`, principal: false, ordem: 1 },
          { produtoId: produto.id, tipo: "IMAGEM", papel: "FOTO", arquivo: `${hex(2)}.jpg`, principal: true, ordem: 0 },
          { produtoId: produto.id, tipo: "IMAGEM", papel: "FOTO", arquivo: `${hex(3)}.jpg`, principal: false, ordem: 2 },
          // A reserva nao e foto do produto, e documento tambem nao: nunca entram na comparacao nem no envio.
          { produtoId: produto.id, tipo: "IMAGEM", papel: "RESERVA", arquivo: `${hex(4)}.jpg`, ordem: 3 },
          { produtoId: produto.id, tipo: "DOCUMENTO", papel: "FOTO", arquivo: `${hex(5)}.pdf`, ordem: 4 },
        ],
      });
      // Ordem de envio: a principal primeiro (2), depois por ordem (1, 3).
      const ORDEM = [2, 1, 3];
      const arquivoDe = (n) => `${hex(n)}.jpg`;
      const bytesDoRise = async (_sku, arquivo) => {
        const n = [1, 2, 3].find((numero) => arquivoDe(numero) === arquivo);
        if (!n) throw new Error("ENOENT");
        return conteudoDe(n);
      };
      const bytesDasOrigens = Object.fromEntries([1, 2, 3].map((n) => [urlDe("ZZ-BS-FOTO", n), conteudoDe(n)]));
      const noBling = (extra = {}) => ({ id: 15000000901, codigo: "ZZ-BS-FOTO", nome: "Produto com fotos", preco: 10, unidade: "UN", formato: "S", ...extra });
      const semFotos = { video: { url: "" }, imagens: { externas: [], internas: [], imagensURL: [] } };
      const novoFalsoDeFotos = (opcoes = {}) => criarBlingFalso({ bytesDasOrigens, ...opcoes });
      const depsDe = (falso) => ({ bytesDoRise, bytesDoBling: async (link) => falso.bytesDaFoto(link), esperar: async () => {} });
      const doMetodoBs = (falso, metodo) => falso.chamadas.filter((chamada) => chamada.metodo === metodo);
      const patchesDeFotos = (falso) => doMetodoBs(falso, "PATCH").filter((chamada) => chamada.corpo?.midia);
      const linksDe = (chamada) => chamada.corpo.midia.imagens.imagensURL.map((item) => item.link);
      const conteudosNoBling = (falso) => falso.produto("ZZ-BS-FOTO").midia.imagens.internas.map((imagem) => falso.bytesDaFoto(imagem.link).toString());

      // --- O pop-up: as fotos dos dois lados e o que o Sincronizar vai fazer ---
      {
        const falso = novoFalsoDeFotos({ produtos: [noBling({ midia: semFotos })] });
        const popup = await lerParaPopup(produto.id, falso, depsDe(falso));
        conferir(
          "pop-up: so as 3 fotos validadas do Rise (a principal primeiro, sem reserva nem documento); Bling sem foto = acrescenta as 3",
          [popup.ok, popup.fotos.rise.total, popup.fotos.rise.itens.map((foto) => foto.caminho.slice(-36)), popup.fotos.bling.total, popup.fotos.acao, popup.fotos.quantasEnviar, popup.fotos.podeEnviar],
          [true, 3, ORDEM.map((n) => arquivoDe(n)), 0, "acrescentar", 3, true],
        );
        conferir("pop-up: as fotos nao entram nos campos (nem na contagem de iguais nem nas diferencas)", [popup.diferencas.some((item) => item.campo === "fotos"), popup.iguais + popup.diferencas.length], [false, CAMPOS_DE_ENVIO.length]);
        const semBling = await lerParaPopup(produto.id, criarBlingFalso({ produtos: [] }), depsDe(falso));
        conferir("pop-up de codigo fora do Bling: sem fotos para comparar (null)", [semBling.situacao, semBling.fotos], ["nao_existe", null]);
      }

      // --- Sincronizar: Bling sem foto -> manda as 3, na ordem, e o Bling guarda as 3 ---
      {
        const falso = novoFalsoDeFotos({ produtos: [noBling({ midia: semFotos })] });
        const resultado = await sincronizarProduto(produto.id, falso, depsDe(falso));
        conferir("sincronizar sem foto no Bling: ok e 3 fotos enviadas (acrescentar)", [resultado.ok, resultado.fotos, resultado.aviso], [true, { acao: "acrescentar", enviadas: 3 }, undefined]);
        const envios = patchesDeFotos(falso);
        conferir("sincronizar: UM PATCH de fotos, com os 3 links publicos na ordem do cadastro (principal primeiro) e o video do produto", [envios.length, linksDe(envios[0]), envios[0].corpo.midia.video], [1, ORDEM.map((n) => urlDe("ZZ-BS-FOTO", n)), { url: "" }]);
        conferir("sincronizar: o Bling guardou as 3 (conteudo e ordem do Rise)", conteudosNoBling(falso), ORDEM.map((n) => conteudoDe(n).toString()));
        conferir("sincronizar: so o PATCH de fotos (os campos ja estavam iguais)", doMetodoBs(falso, "PATCH").length, 1);
        const depoisDasFotos = await prisma.produto.findUnique({ where: { id: produto.id }, include: INCLUDE_DO_ICONE_BLING });
        conferir("sincronizar: grava as fotos enviadas (na ordem) e o icone fica sem selo", [depoisDasFotos.blingFotos, iconeBlingDoProduto(depoisDasFotos).motivos], [ORDEM.map((n) => arquivoDe(n)).join("|"), []]);
        conferir(
          "fotos mudam no Rise depois do envio: o icone acende o selo de fotos (sem ler o Bling)",
          iconeBlingDoProduto({ ...depoisDasFotos, arquivos: [...depoisDasFotos.arquivos].reverse() }).motivos,
          ["fotos"],
        );

        // Clique seguinte: o Bling ja tem tudo, nada sai.
        const antes = falso.chamadas.length;
        const segundo = await sincronizarProduto(produto.id, falso, depsDe(falso));
        conferir("sincronizar de novo: ok, sem foto nenhuma enviada e nenhum PATCH", [segundo.ok, segundo.fotos, falso.chamadas.slice(antes).filter((chamada) => chamada.metodo === "PATCH").length], [true, undefined, 0]);

        // Registro velho com as fotos ja iguais (121118, 17/12/2026: uma foto saiu do Rise depois do envio e o Bling
        // ficou igual): o "!" acendia, a janela dizia "nenhuma diferenca" e o Sincronizar nao apagava o "!".
        const atual = ORDEM.map((n) => arquivoDe(n)).join("|");
        const velho = `${atual}|${hex(9)}.jpg`;
        const envelhecer = () => prisma.produto.update({ where: { id: produto.id }, data: { blingFotos: velho }, select: { atualizadoEm: true } });
        const lerIcone = () => prisma.produto.findUnique({ where: { id: produto.id }, include: INCLUDE_DO_ICONE_BLING });

        const { atualizadoEm: editadoEm } = await envelhecer();
        conferir("registro velho com as fotos iguais: o icone acende o selo de fotos", iconeBlingDoProduto(await lerIcone()).motivos, ["fotos"]);
        const janela = await lerParaPopup(produto.id, falso, depsDe(falso));
        const depoisDaJanela = await lerIcone();
        conferir(
          "abrir a janela com as fotos iguais pelo conteudo acerta o registro (o \"!\" apaga), avisa a tela e nao muda a data da edicao",
          [janela.fotos.acao, janela.fotosAcertadas, depoisDaJanela.blingFotos, iconeBlingDoProduto(depoisDaJanela).motivos, depoisDaJanela.atualizadoEm.getTime()],
          ["nenhuma", true, atual, [], editadoEm.getTime()],
        );
        const deNovo = await lerParaPopup(produto.id, falso, depsDe(falso));
        conferir("abrir de novo com o registro certo: nada a acertar", deNovo.fotosAcertadas, false);

        await envelhecer();
        const semAbrirNoBling = { ...depsDe(falso), bytesDoBling: async () => Promise.reject(new Error("link vencido")) };
        const porContagem = await lerParaPopup(produto.id, falso, semAbrirNoBling);
        conferir(
          "sem abrir as fotos do Bling (so a quantidade) a janela NAO acerta o registro: o \"!\" fica",
          [porContagem.fotos.porContagem, porContagem.fotosAcertadas, (await lerIcone()).blingFotos],
          [true, false, velho],
        );

        const antesDoTerceiro = falso.chamadas.length;
        const terceiro = await sincronizarProduto(produto.id, falso, depsDe(falso));
        const depoisDoSincronizar = await lerIcone();
        conferir(
          "Sincronizar com as fotos ja iguais grava o registro de agora (o \"!\" apaga) sem mandar foto ao Bling",
          [terceiro.ok, depoisDoSincronizar.blingFotos, iconeBlingDoProduto(depoisDoSincronizar).motivos, falso.chamadas.slice(antesDoTerceiro).filter((chamada) => chamada.metodo === "PATCH").length],
          [true, atual, [], 0],
        );

        await envelhecer();
        const sincronizarPorContagem = await sincronizarProduto(produto.id, falso, semAbrirNoBling);
        conferir(
          "Sincronizar sem abrir as fotos do Bling (iguais so na quantidade) NAO grava o registro",
          [sincronizarPorContagem.ok, (await lerIcone()).blingFotos],
          [true, velho],
        );
        await prisma.produto.update({ where: { id: produto.id }, data: { blingFotos: atual } });
      }

      // --- O Bling tem so a primeira do Rise: acrescenta as 2 que faltam (nunca manda a que ja tem) ---
      {
        const linkPrimeira = "https://orgbling.s3.amazonaws.com/original/primeira?Expires=1";
        const falso = novoFalsoDeFotos({
          produtos: [noBling({ midia: { ...semFotos, imagens: { externas: [], internas: [{ link: linkPrimeira, linkMiniatura: linkPrimeira, validade: "2026-10-21 18:00:00" }], imagensURL: [] } } })],
          bytesDasFotos: { [linkPrimeira]: conteudoDe(2) },
        });
        const resultado = await sincronizarProduto(produto.id, falso, depsDe(falso));
        const envios = patchesDeFotos(falso);
        conferir("Bling com a primeira: ok e 2 enviadas (acrescentar)", [resultado.ok, resultado.fotos], [true, { acao: "acrescentar", enviadas: 2 }]);
        conferir("Bling com a primeira: UM PATCH com a lista INTEIRA do Rise na ordem (o Bling troca a lista pela enviada)", [envios.length, linksDe(envios[0])], [1, ORDEM.map((n) => urlDe("ZZ-BS-FOTO", n))]);
        conferir("Bling com a primeira: ficou com as 3 na ordem do Rise", conteudosNoBling(falso), ORDEM.map((n) => conteudoDe(n).toString()));
      }

      // --- O Bling tem foto que o Rise nao tem: APAGA (lista vazia) e so depois manda as 3 ---
      {
        const l1 = "https://orgbling.s3.amazonaws.com/velha/1?Expires=1";
        const l2 = "https://orgbling.s3.amazonaws.com/velha/2?Expires=1";
        const falso = novoFalsoDeFotos({
          produtos: [noBling({ midia: { ...semFotos, video: { url: "https://youtu.be/abc" }, imagens: { externas: [], internas: [{ link: l1 }, { link: l2 }], imagensURL: [] } } })],
          bytesDasFotos: { [l1]: Buffer.from("velha-1"), [l2]: Buffer.from("velha-2") },
        });
        const resultado = await sincronizarProduto(produto.id, falso, depsDe(falso));
        const envios = patchesDeFotos(falso);
        conferir("Bling com fotos que o Rise nao tem: ok, 3 enviadas no lugar das antigas (substituir)", [resultado.ok, resultado.fotos], [true, { acao: "substituir", enviadas: 3 }]);
        conferir(
          "substituir: primeiro a lista VAZIA (so assim o Bling tira foto), depois as 3, e o video do Bling vai nos dois",
          [envios.length, linksDe(envios[0]), linksDe(envios[1]), envios.map((envio) => envio.corpo.midia.video.url)],
          [2, [], ORDEM.map((n) => urlDe("ZZ-BS-FOTO", n)), ["https://youtu.be/abc", "https://youtu.be/abc"]],
        );
        conferir("substituir: o Bling ficou so com as do Rise, na ordem", conteudosNoBling(falso), ORDEM.map((n) => conteudoDe(n).toString()));
      }

      // --- O Bling nao termina de apagar: para antes de mandar as novas ---
      {
        const l1 = "https://orgbling.s3.amazonaws.com/velha/9?Expires=1";
        const falso = novoFalsoDeFotos({
          produtos: [noBling({ midia: { ...semFotos, imagens: { externas: [], internas: [{ link: l1 }], imagensURL: [] } } })],
          bytesDasFotos: { [l1]: Buffer.from("velha-9") },
          fotosAposLeituras: 9999,
        });
        const resultado = await sincronizarProduto(produto.id, falso, depsDe(falso));
        conferir(
          "Bling que nao termina de apagar: ok false, so a lista vazia foi enviada (nenhuma foto nova) e a mensagem manda sincronizar de novo",
          [resultado.ok, casaTexto(resultado.erro, /ainda nao terminou de apagar/), patchesDeFotos(falso).length, linksDe(patchesDeFotos(falso)[0])],
          [false, true, 1, []],
        );
      }

      // --- O Bling aceitou e ainda baixa: ok, com aviso (nao e erro) ---
      {
        const falso = novoFalsoDeFotos({ produtos: [noBling({ midia: semFotos })], fotosAposLeituras: 9999 });
        const resultado = await sincronizarProduto(produto.id, falso, depsDe(falso));
        conferir("Bling ainda baixando: ok true, 3 enviadas e o aviso diz que mostra 0 de 3 e que reenviar e seguro", [resultado.ok, resultado.fotos?.enviadas, casaTexto(resultado.aviso, /mostra 0 de 3/), casaTexto(resultado.aviso, /nao duplica/)], [true, 3, true, true]);
      }

      // --- Foto do Rise que nao abre no disco: recusa tudo ANTES de escrever (nem os campos vao) ---
      {
        const falso = novoFalsoDeFotos({ produtos: [noBling({ preco: 20, midia: semFotos })] });
        const sumiu = { ...depsDe(falso), bytesDoRise: async (sku, arquivo) => (arquivo === arquivoDe(1) ? Promise.reject(new Error("ENOENT")) : conteudoDe(2)) };
        const resultado = await sincronizarProduto(produto.id, falso, sumiu);
        conferir(
          "foto sumida do disco: ok false dizendo qual, e NENHUM PATCH (nem o do preco)",
          [resultado.ok, resultado.erro?.includes(arquivoDe(1)), doMetodoBs(falso, "PATCH").length],
          [false, true, 0],
        );
      }

      // --- Sem APP_URL_PUBLICA (o Rise do PC): os campos vao, as fotos ficam de fora, com o aviso ---
      {
        config.appUrlPublica = "";
        const falso = novoFalsoDeFotos({ produtos: [noBling({ preco: 20, midia: semFotos })] });
        const resultado = await sincronizarProduto(produto.id, falso, depsDe(falso));
        config.appUrlPublica = BASE;
        conferir(
          "sem endereco publico: ok, o preco foi, as fotos foram puladas com o aviso e nenhum PATCH levou midia",
          [resultado.ok, resultado.alterados.map((item) => item.campo), resultado.fotos, casaTexto(resultado.aviso, /APP_URL_PUBLICA/), patchesDeFotos(falso).length],
          [true, ["preco"], { acao: "pulada", enviadas: 0 }, true, 0],
        );
        conferir("sem endereco publico: as fotos puladas NAO entram no registro (fica o do envio anterior)", (await prisma.produto.findUnique({ where: { id: produto.id } })).blingFotos, ORDEM.map((n) => arquivoDe(n)).join("|"));
      }

      // --- Rise sem foto: nunca mexe nas do Bling ---
      {
        const produtoSemFoto = await prisma.produto.create({ data: { sku: "ZZ-BS-SEMFOTO", tituloBase: "Produto sem fotos", precoVenda: "10.00", unidade: "UN" } });
        const l1 = "https://orgbling.s3.amazonaws.com/do-bling/1?Expires=1";
        const falso = novoFalsoDeFotos({
          produtos: [{ id: 15000000902, codigo: "ZZ-BS-SEMFOTO", nome: "Produto sem fotos", preco: 10, unidade: "UN", formato: "S", midia: { ...semFotos, imagens: { externas: [], internas: [{ link: l1 }], imagensURL: [] } } }],
          bytesDasFotos: { [l1]: Buffer.from("do-bling") },
        });
        const resultado = await sincronizarProduto(produtoSemFoto.id, falso, depsDe(falso));
        conferir("Rise sem foto: ok, nenhum PATCH de foto e a foto do Bling continua", [resultado.ok, resultado.fotos, patchesDeFotos(falso).length, falso.produto("ZZ-BS-SEMFOTO").midia.imagens.internas.length], [true, undefined, 0, 1]);
      }

      // --- Cadastrar: o produto nasce e as fotos vao em seguida (o POST nao leva midia) ---
      {
        const falso = novoFalsoDeFotos({ produtos: [] });
        const resultado = await cadastrarNoBling(produto.id, falso, depsDe(falso));
        const post = doMetodoBs(falso, "POST").find((chamada) => chamada.caminho === "/produtos");
        conferir("cadastrar com fotos: ok e 3 fotos enviadas", [resultado.ok, resultado.fotos], [true, { acao: "acrescentar", enviadas: 3 }]);
        conferir("cadastrar: o POST nao leva midia, e as fotos vao num PATCH logo depois, no id que o POST devolveu", [post && "midia" in post.corpo, patchesDeFotos(falso).length, patchesDeFotos(falso)[0].caminho === `/produtos/${resultado.blingId}`], [false, 1, true]);
        conferir("cadastrar: o Bling ficou com as 3 fotos na ordem do Rise", conteudosNoBling(falso), ORDEM.map((n) => conteudoDe(n).toString()));
      }

      // --- Cadastrar com foto sumida do disco: nada e criado ---
      {
        const falso = novoFalsoDeFotos({ produtos: [] });
        const resultado = await cadastrarNoBling(produto.id, falso, { ...depsDe(falso), bytesDoRise: async () => Promise.reject(new Error("ENOENT")) });
        conferir("cadastrar com foto sumida: ok false e nenhum POST (nada criado no Bling)", [resultado.ok, doMetodoBs(falso, "POST").length], [false, 0]);
      }

      // --- O resumo na tela (client-safe) ---
      {
        const { mudouNoBling: mudou, resumirEnvio: resumir } = await import("../src/lib/blingSync/apresentacao.js");
        conferir("resumo do envio com fotos acrescentadas", resumir("sincronizar", { ok: true, alterados: [], fotos: { acao: "acrescentar", enviadas: 3 } }), { titulo: "Sincronizado com o Bling.", linhas: ["Fotos: 3 enviada(s) ao Bling."] });
        conferir("resumo do envio com fotos substituidas diz que trocou as do Bling", resumir("sincronizar", { ok: true, alterados: [], fotos: { acao: "substituir", enviadas: 2 } }).linhas, ["Fotos: 2 enviada(s), no lugar das que o Bling tinha."]);
        conferir("sem foto enviada e sem campo: a frase de nada para enviar", resumir("sincronizar", { ok: true, alterados: [] }).titulo, "Nada para enviar: o Bling já estava igual ao Rise.");
        conferir("mudouNoBling: so a foto enviada, mesmo com falha depois, pede a releitura", [mudou("sincronizar", { ok: false, alterados: [], fotos: { enviadas: 2 } }), mudou("sincronizar", { ok: false, alterados: [] })], [true, false]);
      }
    } finally {
      config.appUrlPublica = enderecoAntes;
    }
  }

  {
    // A ferramenta do MCP (pedido do dono em 10/11/2026: o Claude da Andrea faz o que o icone do Bling faz). Mesmas
    // bibliotecas da tela; o que muda e quem decide entre cadastrar e sincronizar, e o estoque pendente que vai junto.
    console.log("\nFerramenta do MCP: sincronizarComBling");
    await limpar();
    const { FERRAMENTAS_DE_CANAIS } = await import("../src/lib/mcp/canais.js");
    const ferramenta = FERRAMENTAS_DE_CANAIS.find((f) => f.nome === "sincronizarComBling");
    const chamar = async (sku, { bling, pode = () => true }) => {
      try {
        return await ferramenta.executar(ferramenta.esquema.parse({ sku }), { pode, mcp: { clienteBling: bling } });
      } catch (erro) {
        return { lancou: erro.name, erro: erro.message };
      }
    };
    const novo = (sku, extra = {}) =>
      prisma.produto.create({
        data: { sku, tituloBase: "Sensor da ferramenta do MCP", descricaoBase: "Linha 1", precoVenda: "30.00", marca: "GENERICA", unidade: "UN", pesoKg: "0.05", alturaCm: "2", larguraCm: "3", comprimentoCm: "4", ncm: "85423190", origem: 0, conferido: true, estoque: 3, ...extra },
      });
    const pendente = (produtoId, quantidade) => prisma.movimentoEstoque.create({ data: { produtoId, tipo: "ENTRADA", quantidade, saldoAnterior: 0, saldoNovo: quantidade } });
    const escritas = (falso) => falso.chamadas.filter((c) => !["GET", "exigirEscrita"].includes(c.metodo)).length;

    const produto = await novo("ZZ-BS-M1");
    await pendente(produto.id, 3);
    const falso = criarBlingFalso();

    const semAcao = await chamar("ZZ-BS-M1", { bling: falso, pode: (recurso) => recurso !== "acao.produtos.sincronizarBling" });
    conferir("mcp Bling: sem a acao recusa, sem chamar o Bling", [semAcao.lancou, /Bling/.test(semAcao.erro ?? ""), falso.chamadas.length], ["ErroDeFerramenta", true, 0]);

    await prisma.produto.update({ where: { id: produto.id }, data: { conferido: false } });
    const naoConferido = await chamar("ZZ-BS-M1", { bling: falso });
    conferir("mcp Bling: produto nao Conferido recusa, sem chamar o Bling", [naoConferido.lancou, /Conferido/.test(naoConferido.erro ?? ""), falso.chamadas.length], ["ErroDeFerramenta", true, 0]);
    await prisma.produto.update({ where: { id: produto.id }, data: { conferido: true } });

    const cadastro = await chamar("ZZ-BS-M1", { bling: falso });
    conferir(
      "mcp Bling: fora do Bling, cadastra e manda o ajuste de estoque pendente",
      [cadastro.ok, cadastro.acao, Boolean(falso.produto("ZZ-BS-M1")), cadastro.estoque?.enviados, cadastro.estoque?.restantes],
      [true, "cadastrou", true, 1, 0],
    );
    conferir("mcp Bling: devolve o Bling verde e o proximo passo (a Loja Integrada)", [cadastro.situacao?.bling?.verde, cadastro.proximoPasso], [true, "cadastrar-li"]);

    const antes = escritas(falso);
    const deNovo = await chamar("ZZ-BS-M1", { bling: falso });
    conferir("mcp Bling: de novo, com tudo igual, nao escreve nada", [deNovo.ok, deNovo.acao, deNovo.camposEnviados, escritas(falso) - antes], [true, "sincronizou", [], 0]);

    await prisma.produto.update({ where: { id: produto.id }, data: { tituloBase: "Sensor da ferramenta do MCP, novo nome" } });
    const mudou = await chamar("ZZ-BS-M1", { bling: falso });
    conferir(
      "mcp Bling: o nome mudou no Rise, sincroniza e diz o campo",
      [mudou.ok, mudou.acao, mudou.camposEnviados, falso.produto("ZZ-BS-M1")?.nome],
      [true, "sincronizou", ["nome"], "Sensor da ferramenta do MCP, novo nome"],
    );

    // Dois produtos com o mesmo codigo no Bling: o Rise nao escolhe um sozinho, e a ferramenta tambem nao.
    await novo("ZZ-BS-M2");
    const duplicado = criarBlingFalso({ produtos: [{ id: 501, codigo: "ZZ-BS-M2", nome: "A" }, { id: 502, codigo: "ZZ-BS-M2", nome: "B" }] });
    const doDuplicado = await chamar("ZZ-BS-M2", { bling: duplicado });
    conferir("mcp Bling: codigo repetido no Bling recusa, sem escrever", [doDuplicado.lancou, /mais de um produto/.test(doDuplicado.erro ?? ""), escritas(duplicado)], ["ErroDeFerramenta", true, 0]);

    // Dois depositos sem padrao: o cadastro vai, e o estoque fica para a tela (so a pessoa escolhe o deposito).
    const p3 = await novo("ZZ-BS-M3");
    await pendente(p3.id, 2);
    const doisDepositos = criarBlingFalso({
      depositos: [
        { id: 1, descricao: "Loja", situacao: 1, padrao: false, desconsiderarSaldo: false },
        { id: 2, descricao: "Galpao", situacao: 1, padrao: false, desconsiderarSaldo: false },
      ],
    });
    const semDeposito = await chamar("ZZ-BS-M3", { bling: doisDepositos });
    conferir(
      "mcp Bling: dois depositos sem padrao: cadastra, e o estoque fica para a pessoa escolher na tela",
      [semDeposito.ok, semDeposito.acao, semDeposito.estoque?.enviados, semDeposito.estoque?.escolherDepositoNaTela?.length, semDeposito.situacao?.bling?.verde],
      [true, "cadastrou", 0, 2, false],
    );
  }

  // Blocos das tarefas seguintes entram aqui, antes do finally.
} finally {
  await limpar();
  await prisma.$disconnect();
}

console.log(falhas === 0 ? "\nTodos os testes da sincronizacao com o Bling OK." : `\n${falhas} FALHA(S).`);
process.exit(falhas === 0 ? 0 : 1);
