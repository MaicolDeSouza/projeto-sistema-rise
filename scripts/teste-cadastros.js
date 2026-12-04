import "dotenv/config";

/**
 * Testes de Cadastros: CPF/CNPJ (sem banco) e a ligacao fonte -> cadastro (usa o
 * Postgres, com fontes de teste que sao apagadas no fim).
 *
 *   npm run teste:cadastros
 */

const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");

register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const { validarCpf, validarCnpj, formatarCpf, formatarCnpj, formatarCep } = await import(
  "../src/lib/documentos.js"
);
const { garantirCadastroDaFonte } = await import("../src/lib/cadastros.js");
const { FornecedorDoProdutoSchema } = await import("../src/lib/validacao.js");
const { fornecedoresComRascunho } = await import("../src/lib/fornecedorRascunho.js");
const { comPadraoUnico, podeRemoverFornecedor, semOFornecedor, RECADO_TROCAR_PADRAO } = await import(
  "../src/lib/fornecedorPadrao.js"
);
const { prisma } = await import("../src/lib/db.js");

let falhas = 0;
function conferir(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(
    `${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : ` -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`,
  );
}

// ---------------------------------------------------------------------------
// CPF e CNPJ
// ---------------------------------------------------------------------------

console.log("\nE-mails para nota fiscal (18/11/2026)");
{
  const { lerEmails } = await import("../src/lib/formularios.js");
  const formulario = new FormData();
  formulario.append("emails", "Compras@Cliente.com");
  for (const nf of ["Almox1@Cliente.com", "almox2@cliente.com", "ALMOX1@cliente.com", "  "]) formulario.append("emailsNotaFiscal", nf);
  conferir("lista de NF lida do campo proprio, sem repetir (maiuscula nao conta) e sem linha em branco", lerEmails(formulario, "emailsNotaFiscal"), {
    emails: ["Almox1@Cliente.com", "almox2@cliente.com"],
    erro: null,
  });
  conferir("o campo padrao continua sendo o e-mail principal", lerEmails(formulario), { emails: ["Compras@Cliente.com"], erro: null });
  const ruim = new FormData();
  ruim.append("emailsNotaFiscal", "isto-nao-e-email");
  conferir("e-mail de NF invalido recusa a lista", lerEmails(ruim, "emailsNotaFiscal"), { emails: [], erro: "E-mail inválido: isto-nao-e-email" });

  const criado = await prisma.cliente.create({
    data: { nome: "ZZ-CAD-NF teste", tipoPessoa: "JURIDICA", emailsNotaFiscal: ["almox1@cliente.com", "almox2@cliente.com"] },
  });
  try {
    const lido = await prisma.cliente.findUnique({ where: { id: criado.id }, select: { email: true, emailsNotaFiscal: true } });
    conferir("o banco guarda os e-mails de NF e deixa o principal em paz", lido, {
      email: null,
      emailsNotaFiscal: ["almox1@cliente.com", "almox2@cliente.com"],
    });
  } finally {
    await prisma.cliente.delete({ where: { id: criado.id } });
  }
}

console.log("\nCPF");
conferir("CPF valido com pontuacao", validarCpf("529.982.247-25"), true);
conferir("CPF valido so digitos", validarCpf("52998224725"), true);
conferir("outro CPF valido", validarCpf("111.444.777-35"), true);
conferir("digito verificador errado", validarCpf("529.982.247-24"), false);
conferir("primeiro digito errado", validarCpf("529.982.247-05"), false);
conferir("sequencia repetida 111.111.111-11", validarCpf("111.111.111-11"), false);
conferir("sequencia repetida 00000000000", validarCpf("00000000000"), false);
conferir("curto demais", validarCpf("1234567890"), false);
conferir("comprido demais", validarCpf("529982247251"), false);
conferir("vazio", validarCpf(""), false);
conferir("nulo", validarCpf(null), false);
conferir("letras", validarCpf("abcdefghijk"), false);
conferir("formata CPF", formatarCpf("52998224725"), "529.982.247-25");

console.log("\nCNPJ");
conferir("CNPJ valido com pontuacao", validarCnpj("11.222.333/0001-81"), true);
conferir("CNPJ valido so digitos", validarCnpj("11222333000181"), true);
conferir("outro CNPJ valido", validarCnpj("04.252.011/0001-10"), true);
conferir("digito verificador errado", validarCnpj("11.222.333/0001-82"), false);
conferir("sequencia repetida", validarCnpj("11.111.111/1111-11"), false);
conferir("so zeros", validarCnpj("00000000000000"), false);
conferir("curto demais", validarCnpj("1122233300018"), false);
conferir("CPF nao e CNPJ", validarCnpj("529.982.247-25"), false);
conferir("CNPJ nao e CPF", validarCpf("11.222.333/0001-81"), false);
conferir("vazio", validarCnpj(""), false);
conferir("formata CNPJ", formatarCnpj("11222333000181"), "11.222.333/0001-81");

console.log("\nCEP");
conferir("formata CEP completo", formatarCep("01310100"), "01310-100");
conferir("CEP incompleto fica sem hifen", formatarCep("01310"), "01310");
conferir("ignora o que nao e digito", formatarCep("01.310-100x"), "01310-100");
conferir("corta o excesso", formatarCep("013101009999"), "01310-100");

// ---------------------------------------------------------------------------
// Telefone: grava so os digitos, mostra "(54) 98899-0008"
// ---------------------------------------------------------------------------

console.log("\nTelefone");
const { telefoneValido, telefoneParaGravar, formatarTelefone, filtrarDigitacaoDeTelefone } = await import(
  "../src/lib/telefone.js"
);
conferir("celular com pontuacao", telefoneValido("(54) 98899-0008"), true);
conferir("celular so digitos", telefoneValido("54988990008"), true);
conferir("o formato pedido pelo dono, (xx)9NNNNNNNN, tambem e aceito na entrada", telefoneValido("(54)988990008"), true);
conferir("fixo de 10 digitos", telefoneValido("(54) 3333-4444"), true);
conferir("cola do WhatsApp, com +55", telefoneValido("+55 54 98899-0008"), true);
conferir("DDD 55 com 11 digitos NAO e codigo de pais", telefoneParaGravar("55999998888"), "55999998888");
conferir("13 digitos com 55 na frente: tira o codigo do pais", telefoneParaGravar("5554988990008"), "54988990008");
conferir("sem DDD (9 digitos)", telefoneValido("988990008"), false);
conferir("DDD que nao existe (10)", telefoneValido("10988990008"), false);
conferir("DDD que nao existe (23)", telefoneValido("23988990008"), false);
conferir("celular sem o 9 na frente do numero", telefoneValido("54888990008"), false);
conferir("10 digitos comecando em 9 e celular antigo, sem o nono digito", telefoneValido("5498899000"), false);
conferir("curto demais", telefoneValido("5498899"), false);
conferir("letras no meio recusam (5488990p008u tem so 9 digitos)", telefoneValido("5488990p008u"), false);
conferir("vazio nao e valido (o chamador ignora linha em branco)", telefoneValido(""), false);
conferir("null nao quebra", telefoneValido(null), false);

conferir("grava so os digitos", telefoneParaGravar("(54) 98899-0008"), "54988990008");
conferir("as duas grafias do mesmo numero gravam igual", telefoneParaGravar("(54)98899-0008"), telefoneParaGravar("54 98899 0008"));
conferir("invalido nao grava", telefoneParaGravar("123"), null);

conferir("mostra o celular como (54) 98899-0008", formatarTelefone("54988990008"), "(54) 98899-0008");
conferir("mostra o fixo como (54) 3333-4444", formatarTelefone("5433334444"), "(54) 3333-4444");
conferir("formatar o que ja esta formatado nao muda", formatarTelefone("(54) 98899-0008"), "(54) 98899-0008");
conferir("texto invalido volta como esta, aparado: nao inventa pontuacao", formatarTelefone("  5488 "), "5488");
conferir("gravar e mostrar voltam ao mesmo lugar", formatarTelefone(telefoneParaGravar("(54)988990008")), "(54) 98899-0008");

conferir("filtro tira letras", filtrarDigitacaoDeTelefone("5488990p008u"), "5488990008");
conferir("filtro deixa a pontuacao de telefone", filtrarDigitacaoDeTelefone("+55 (54) 98899-0008"), "+55 (54) 98899-0008");

// ---------------------------------------------------------------------------
// Nivel do cliente (Pedidos de venda, 04/11/2026): Bronze, Prata, Ouro, Platinum ou nenhum (sem banco)
// ---------------------------------------------------------------------------

console.log("\nNivel do cliente");
const { lerNivelDoCliente, NIVEIS_DO_CLIENTE } = await import("../src/lib/nivelDoCliente.js");
conferir("niveis em ordem", NIVEIS_DO_CLIENTE.map((n) => n.valor), ["BRONZE", "PRATA", "OURO", "PLATINUM"]);
conferir("nivel OURO e aceito", lerNivelDoCliente("OURO"), { nivel: "OURO" });
conferir("nivel vazio = sem nivel", lerNivelDoCliente(""), { nivel: null });
conferir("nivel ausente = sem nivel", lerNivelDoCliente(undefined), { nivel: null });
conferir("nivel fora da lista e recusado", lerNivelDoCliente("x"), { erro: "Escolha um nível da lista." });

// ---------------------------------------------------------------------------
// CNPJ do fornecedor: obrigatorio, salvo o estrangeiro (sem banco)
// ---------------------------------------------------------------------------

console.log("\nCNPJ do fornecedor");
const { z } = await import("zod");
const { cnpjOpcional, errosPorCampo, exigirCnpjSalvoEstrangeiro, marcado } = await import(
  "../src/lib/validacao.js"
);

// O mesmo encaixe do `FornecedorSchema` de `app/cadastros/acoes.js` (que e "use server"
// e nao exporta o schema): so os tres campos que a regra olha.
const FornecedorDeTeste = exigirCnpjSalvoEstrangeiro(
  z.object({
    nome: z.string().min(1, "Informe o nome."),
    cnpj: cnpjOpcional(),
    estrangeiro: marcado(),
  }),
);
const analisar = (campos) => {
  const resultado = FornecedorDeTeste.safeParse(campos);
  return resultado.success
    ? { ok: true, dados: resultado.data }
    : { ok: false, erros: errosPorCampo(resultado) };
};
const SEM_CNPJ = "Informe o CNPJ ou marque Estrangeiro.";

conferir(
  "com CNPJ valido salva, formatado",
  analisar({ nome: "Fortek", cnpj: "11222333000181" }),
  { ok: true, dados: { nome: "Fortek", cnpj: "11.222.333/0001-81", estrangeiro: false } },
);
conferir("sem CNPJ e sem marcar estrangeiro: recusa no campo cnpj", analisar({ nome: "Fortek", cnpj: "" }), {
  ok: false,
  erros: { cnpj: SEM_CNPJ },
});
conferir("CNPJ ausente do envio (campo desabilitado) tambem recusa", analisar({ nome: "Fortek" }), {
  ok: false,
  erros: { cnpj: SEM_CNPJ },
});
conferir(
  "estrangeiro sem CNPJ salva: so o nome e obrigatorio",
  analisar({ nome: "Shenzhen Parts", estrangeiro: "on" }),
  { ok: true, dados: { nome: "Shenzhen Parts", cnpj: null, estrangeiro: true } },
);
conferir(
  "estrangeiro com CNPJ digitado antes de marcar: o CNPJ e zerado",
  analisar({ nome: "Shenzhen Parts", cnpj: "11.222.333/0001-81", estrangeiro: "on" }),
  { ok: true, dados: { nome: "Shenzhen Parts", cnpj: null, estrangeiro: true } },
);
conferir("CNPJ invalido continua recusado, com o motivo certo", analisar({ nome: "Fortek", cnpj: "11.222.333/0001-82" }), {
  ok: false,
  erros: { cnpj: "CNPJ inválido." },
});
conferir("estrangeiro sem nome: recusa o nome, e so ele", analisar({ nome: "", estrangeiro: "on" }), {
  ok: false,
  erros: { nome: "Informe o nome." },
});
conferir("valor diferente de on nao marca estrangeiro", analisar({ nome: "Fortek", estrangeiro: "false", cnpj: "" }), {
  ok: false,
  erros: { cnpj: SEM_CNPJ },
});

// ---------------------------------------------------------------------------
// Vinculo produto <-> fornecedor: o esquema do Salvar (sem banco)
// ---------------------------------------------------------------------------
// Achado em 29/10/2026: a linha do rascunho do Bling nao traz `observacao` (o campo entrou no esquema em 23/10) e era
// recusada em silencio no Salvar, que entao apagava o rascunho: o fornecedor importado do Bling sumia do produto.

console.log("\nVinculo com fornecedor: esquema do Salvar");

const linhaDoBling = fornecedoresComRascunho([], { nome: "Fortek", codigo: "64-682", descricao: null, precoCusto: 23 })[0];
conferir("a linha do rascunho do Bling (sem observacao nem adicionais) passa", FornecedorDoProdutoSchema.safeParse(linhaDoBling).success, true);
conferir(
  "a linha da lupa (observacao e link nulos, adicionais vazios) passa",
  FornecedorDoProdutoSchema.safeParse({ nome: "Fortek", descricao: "X", observacao: null, codigo: "64-287", precoCusto: 14.18, precoFornecedor: 14.18, adicionais: [], link: null }).success,
  true,
);
conferir("campo ausente vira nulo", FornecedorDoProdutoSchema.parse({ nome: "Fortek", precoCusto: 1 }).observacao, null);
conferir("observacao acima de 500 continua recusada", FornecedorDoProdutoSchema.safeParse({ nome: "Fortek", precoCusto: 1, observacao: "x".repeat(501) }).success, false);
conferir("sem nome continua recusada", FornecedorDoProdutoSchema.safeParse({ nome: "", precoCusto: 1 }).success, false);

// ---------------------------------------------------------------------------
// Fornecedor padrao (pedido do dono em 08/11/2026): o unico e sempre o padrao; com varios, o padrao so sai depois de
// marcar outro; sozinho, sai mesmo marcado.
// ---------------------------------------------------------------------------

console.log("\nFornecedor padrao: regra da lista");

const marcas = (lista) => lista.map((item) => [item.id, item.padrao]);
conferir("lista vazia continua vazia", comPadraoUnico([]), []);
conferir("um fornecedor so vira o padrao", marcas(comPadraoUnico([{ id: "a", padrao: false }])), [["a", true]]);
conferir("o unico ja marcado fica igual", marcas(comPadraoUnico([{ id: "a", padrao: true }])), [["a", true]]);
conferir(
  "dois sem padrao: a regra nao escolhe por ele",
  marcas(comPadraoUnico([{ id: "a", padrao: false }, { id: "b", padrao: false }])),
  [["a", false], ["b", false]],
);
conferir(
  "o fornecedor do Bling em rascunho sozinho ja e o padrao",
  marcas(comPadraoUnico(fornecedoresComRascunho([], { nome: "Fortek", precoCusto: 23 }))),
  [["bling-rascunho", true]],
);
const doisFornecedores = [{ id: "a", padrao: true }, { id: "b", padrao: false }];
conferir("com outro fornecedor, o padrao nao sai", podeRemoverFornecedor(doisFornecedores, "a"), { ok: false, erro: RECADO_TROCAR_PADRAO });
conferir("o que nao e padrao sai", podeRemoverFornecedor(doisFornecedores, "b"), { ok: true });
conferir("sozinho, o padrao sai", podeRemoverFornecedor([{ id: "a", padrao: true }], "a"), { ok: true });
conferir("fornecedor que nao esta na lista", podeRemoverFornecedor(doisFornecedores, "x").ok, false);
conferir("tirar o que nao e padrao mantem o padrao", marcas(semOFornecedor(doisFornecedores, "b")), [["a", true]]);
conferir(
  "sobrou um so: ele vira o padrao",
  marcas(semOFornecedor([{ id: "a", padrao: false }, { id: "b", padrao: false }, { id: "c", padrao: false }].slice(0, 2), "a")),
  [["b", true]],
);
conferir("tirar o unico deixa a lista vazia", semOFornecedor([{ id: "a", padrao: true }], "a"), []);
conferir("recado manda marcar outro antes", RECADO_TROCAR_PADRAO, "Marque outro fornecedor como padrão antes de excluir este.");

// ---------------------------------------------------------------------------
// Fonte -> cadastro (banco)
// ---------------------------------------------------------------------------

console.log("\nFonte -> cadastro");

const PREFIXO = "ZZ Teste Cadastros";
const fontesCriadas = [];

async function novaFonte(nome, tipo, dominio) {
  const fonte = await prisma.fonteColeta.create({
    data: { nome, dominio, tipo, ativa: false, proximaVarreduraEm: new Date(Date.now() + 1e12) },
  });
  fontesCriadas.push(fonte.id);
  return fonte;
}

try {
  // Concorrente novo nasce ligado.
  const a = await novaFonte(`${PREFIXO} A`, "CONCORRENTE", "zz-teste-a.invalid");
  await prisma.$transaction((tx) => garantirCadastroDaFonte(tx, a));
  const concorrente = await prisma.concorrente.findUnique({ where: { nome: `${PREFIXO} A` } });
  conferir("concorrente criado", Boolean(concorrente), true);
  conferir("concorrente ligado a fonte", concorrente?.fonteId, a.id);
  conferir("site preenchido", concorrente?.site, "https://zz-teste-a.invalid");
  conferir("nao criou fornecedor", await prisma.fornecedor.count({ where: { nome: `${PREFIXO} A` } }), 0);

  // Fornecedor que ja existe (com dados) so e ligado, sem sobrescrever.
  await prisma.fornecedor.create({
    data: { nome: `${PREFIXO} B`, cnpj: "11.222.333/0001-81", prazoEntregaDias: 5, site: "https://digitado.com.br" },
  });
  const b = await novaFonte(`${PREFIXO} B`, "FORNECEDOR", "zz-teste-b.invalid");
  await prisma.$transaction((tx) => garantirCadastroDaFonte(tx, b));
  const fornecedor = await prisma.fornecedor.findUnique({ where: { nome: `${PREFIXO} B` } });
  conferir("fornecedor existente ligado", fornecedor.fonteId, b.id);
  conferir("cnpj preservado", fornecedor.cnpj, "11.222.333/0001-81");
  conferir("prazo preservado", fornecedor.prazoEntregaDias, 5);
  conferir("site ja digitado preservado", fornecedor.site, "https://digitado.com.br");
  conferir("fornecedor nasce nao estrangeiro (coluna com padrao false)", fornecedor.estrangeiro, false);

  // Estrangeiro: grava a marca e fica sem CNPJ.
  await prisma.fornecedor.create({ data: { nome: `${PREFIXO} Estrangeiro`, estrangeiro: true } });
  const estrangeiro = await prisma.fornecedor.findUnique({ where: { nome: `${PREFIXO} Estrangeiro` } });
  conferir("estrangeiro grava a marca", estrangeiro.estrangeiro, true);
  conferir("estrangeiro fica sem CNPJ", estrangeiro.cnpj, null);

  // Cadastro ligado a outra fonte nao e roubado.
  const b2 = await novaFonte(`${PREFIXO} B`, "FORNECEDOR", "zz-teste-b2.invalid");
  await prisma.$transaction((tx) => garantirCadastroDaFonte(tx, b2));
  const depois = await prisma.fornecedor.findUnique({ where: { nome: `${PREFIXO} B` } });
  conferir("nao rouba cadastro de outra fonte", depois.fonteId, b.id);

  // Tipo OUTRO nao cria nada.
  const o = await novaFonte(`${PREFIXO} Outro`, "OUTRO", "zz-teste-o.invalid");
  conferir("OUTRO devolve null", await prisma.$transaction((tx) => garantirCadastroDaFonte(tx, o)), null);
  conferir("OUTRO nao cria concorrente", await prisma.concorrente.count({ where: { nome: `${PREFIXO} Outro` } }), 0);

  // Atomicidade: erro depois do cadastro desfaz a fonte tambem.
  try {
    await prisma.$transaction(async (tx) => {
      const f = await tx.fonteColeta.create({
        data: { nome: `${PREFIXO} Rollback`, dominio: "zz-rollback.invalid", tipo: "CONCORRENTE", ativa: false },
      });
      await garantirCadastroDaFonte(tx, f);
      throw new Error("falha simulada");
    });
  } catch {}
  conferir("rollback: sem fonte", await prisma.fonteColeta.count({ where: { nome: `${PREFIXO} Rollback` } }), 0);
  conferir("rollback: sem concorrente", await prisma.concorrente.count({ where: { nome: `${PREFIXO} Rollback` } }), 0);

  // Excluir a fonte NAO leva o cadastro (SetNull).
  await prisma.fonteColeta.delete({ where: { id: a.id } });
  const sobrou = await prisma.concorrente.findUnique({ where: { nome: `${PREFIXO} A` } });
  conferir("excluir fonte mantem o cadastro", Boolean(sobrou), true);
  conferir("cadastro fica sem fonte", sobrou?.fonteId, null);

  // -------------------------------------------------------------------------
  // Indicacoes dos vinculos SALVOS (pedido do dono em 06/10/2026): os fornecedores e concorrentes da aba
  // Fornecedores / Concorrentes dao marca, modelo, EAN, titulo... sem precisar marcar na lupa.
  // -------------------------------------------------------------------------
  console.log("\nIndicacoes dos vinculos salvos");
  const { buscarReferencias } = await import("../src/lib/buscaPorPalavras.js");
  const { lerCamposDasReferencias } = await import("../src/lib/camposDasReferencias.js");

  const fonteF = await novaFonte(`${PREFIXO} Forn Vinculo`, "FORNECEDOR", "zz-vinculo-f.invalid");
  const fonteC = await novaFonte(`${PREFIXO} Conc Vinculo`, "CONCORRENTE", "zz-vinculo-c.invalid");
  const coletado = (fonte, chave, dados) =>
    prisma.produtoColetado.create({ data: { fonteId: fonte.id, chave, origem: "site", ...dados } });
  const pF = await coletado(fonteF, "ZZV-F1", {
    codigo: "ZZV-F1", nome: "Placa Zzvinculo Nano", marca: "MARCAZZV", ean: "7891234567895", url: "https://zz-vinculo-f.invalid/p1",
  });
  await coletado(fonteF, "ZZV-F2", { codigo: "ZZV-F2", nome: "Outra peca Zzvinculo da mesma loja" });
  const pC = await coletado(fonteC, "ZZV-C1", { codigo: "ZZV-C1", nome: "Placa Zzvinculo Nano Concorrente", modelo: "MODZZV", ean: "123" });
  const vinculos = {
    limite: 0,
    fornecedoresLigados: [{ nome: fonteF.nome, codigo: "ZZV-F1", link: null }],
    idsConcorrentesLigados: [pC.id],
  };
  const ids = (resposta) => resposta.itens.map((item) => item.id).sort();

  // O estoque de cada referencia vai junto (pedido do dono em 25/10/2026): a lista do "$" do preco ordena por ele e mostra a quantidade.
  await prisma.produtoColetado.update({ where: { id: pC.id }, data: { quantidade: 7, estoqueStatus: "IN_STOCK" } });
  await prisma.produtoColetado.update({ where: { id: pF.id }, data: { quantidade: 0, estoqueStatus: "OUT_OF_STOCK" } });

  const comTitulo = await buscarReferencias("Placa Zzvinculo Nano", vinculos);
  conferir("vinculos: com titulo, so o produto exato do fornecedor e o concorrente salvo", ids(comTitulo), [pF.id, pC.id].sort());
  conferir("vinculos: todos marcados como vinculados, com nome, loja e tipo", comTitulo.itens.every((item) => item.vinculado && item.nome && item.fonte && item.tipo), true);
  conferir("vinculos: o estoque de cada referencia vem junto, com a quantidade quando a loja informa",
    [comTitulo.itens.find((item) => item.id === pC.id).estoque, comTitulo.itens.find((item) => item.id === pF.id).estoque],
    [{ quantidade: 7, estoqueStatus: "IN_STOCK" }, { quantidade: 0, estoqueStatus: "OUT_OF_STOCK" }]);
  const semTitulo = await buscarReferencias("", vinculos);
  conferir("vinculos: SEM titulo, os vinculos aparecem do mesmo jeito", ids(semTitulo), [pF.id, pC.id].sort());
  conferir("vinculos: sem titulo e sem vinculo, nada", (await buscarReferencias("", { limite: 0 })).itens, []);
  // Produto novo (16/11/2026): com titulo, mas limite 0 e nenhum vinculo, nao ha o que devolver; ler o acervo inteiro
  // (70 mil) levava 4 a 5 s na VPS e o Salvar esperava na fila das acoes. Tem de voltar na hora, sem ler nada.
  {
    const antes = Date.now();
    const vazio = await buscarReferencias("Placa Zzvinculo Nano", { limite: 0, fornecedoresLigados: [], idsConcorrentesLigados: [] });
    conferir("vinculos: com titulo mas limite 0 e sem vinculo, vazio e sem ler o acervo", [vazio.total, vazio.itens, Date.now() - antes < 50], [0, [], true]);
  }
  const semIdentificador = await buscarReferencias("", { limite: 0, fornecedoresLigados: [{ nome: fonteF.nome, codigo: null, link: null }] });
  conferir("vinculos: fornecedor sem codigo nem link e sem titulo nao escolhe produto no chute", semIdentificador.itens, []);

  // So os vinculos, sem varrer o acervo (16/11/2026, Opcao 1 do dono): com limite 0 a busca le no banco so os produtos
  // ligados e a raridade das palavras do titulo, em vez dos 120 mil coletados (4 a 6 s na VPS, e o Salvar esperava na
  // fila). Tem de dar EXATAMENTE o que o acervo inteiro da: os mesmos vinculos e a mesma relevancia.
  {
    const soLigados = (resposta) => resposta.itens.filter((item) => item.vinculado).map((item) => [item.id, item.relevancia]).sort();
    const casos = [
      ["codigo do fornecedor e concorrente pelo id", "Placa Zzvinculo Nano", { fornecedoresLigados: [{ nome: fonteF.nome, codigo: "ZZV-F1", link: null }], idsConcorrentesLigados: [pC.id] }],
      ["fornecedor sem codigo nem link escolhe pela nota", "Placa Zzvinculo Nano", { fornecedoresLigados: [{ nome: fonteF.nome, codigo: null, link: null }], idsConcorrentesLigados: [] }],
      ["fornecedor pelo link, mesmo com outro nome", "Placa Zzvinculo Nano", { fornecedoresLigados: [{ nome: "Outro nome qualquer", codigo: null, link: "https://zz-vinculo-f.invalid/p1/" }], idsConcorrentesLigados: [] }],
      ["concorrente pelo id com titulo que nao casa", "Termo Sem Relacao Nenhuma", { fornecedoresLigados: [], idsConcorrentesLigados: [pC.id] }],
    ];
    let tempoRapido = 0;
    let tempoCompleto = 0;
    for (const [rotulo, titulo, ligacoes] of casos) {
      let inicio = Date.now();
      const rapido = await buscarReferencias(titulo, { ...ligacoes, limite: 0 });
      tempoRapido += Date.now() - inicio;
      inicio = Date.now();
      const completo = await buscarReferencias(titulo, { ...ligacoes, limite: 200 });
      tempoCompleto += Date.now() - inicio;
      conferir(`vinculos so dos ligados: ${rotulo}, igual ao acervo inteiro`, soLigados(rapido), soLigados(completo));
    }
    conferir("vinculos so dos ligados: os casos acham algum vinculo (o teste nao compara listas vazias)", (await buscarReferencias("Placa Zzvinculo Nano", { ...casos[0][2], limite: 0 })).itens.length, 2);
    conferir(`vinculos so dos ligados: bem mais rapido que ler o acervo (${tempoRapido} ms contra ${tempoCompleto} ms)`, tempoRapido * 3 < tempoCompleto, true);
  }

  const campos = await lerCamposDasReferencias([pF.id, pC.id]);
  conferir("campos: EAN valido do vinculo vira indicacao", campos.ean.map((item) => item.valor), ["7891234567895"]);
  conferir("campos: EAN que nao e codigo de barras (\"123\") fica de fora", campos.ean.some((item) => item.valor === "123"), false);
  conferir("campos: marca e modelo dos vinculos", [campos.marca.map((item) => item.valor), campos.modelo.map((item) => item.valor)], [["MARCAZZV"], ["MODZZV"]]);

  // -------------------------------------------------------------------------
  // Fornecedor padrao no banco (08/11/2026): o vinculo unico vira padrao e da o custo do produto, quando a aba tambem
  // mostraria um so (sem o fornecedor do Bling em rascunho valendo).
  // -------------------------------------------------------------------------
  console.log("\nFornecedor padrao: o unico vinculo do produto (banco)");
  const { garantirPadraoDoUnico } = await import("../src/lib/fornecedorPadraoBanco.js");
  await prisma.produto.deleteMany({ where: { sku: { startsWith: "ZZ-CAD-PADRAO-" } } });
  const fornecedorUnico = await prisma.fornecedor.create({ data: { nome: `${PREFIXO} Padrao` } });
  const produtoCom = (sku, vinculos, extra = {}) =>
    prisma.produto.create({
      data: {
        sku,
        tituloBase: `ZZ PRODUTO ${sku}`,
        ...extra,
        fornecedores: { create: vinculos.map((vinculo) => ({ fornecedorId: fornecedorUnico.id, ...vinculo })) },
      },
      select: { id: true },
    });
  const lerPadrao = async (id) => {
    const lido = await prisma.produto.findUnique({
      where: { id },
      select: { custo: true, fornecedores: { orderBy: { codigo: "asc" }, select: { codigo: true, padrao: true } } },
    });
    return { custo: lido.custo === null ? null : Number(lido.custo), padroes: lido.fornecedores.map((item) => [item.codigo, item.padrao]) };
  };

  const unico = await produtoCom("ZZ-CAD-PADRAO-1", [{ codigo: "U1", precoCusto: 12.5, padrao: false }]);
  conferir("um vinculo sem padrao: marca", await garantirPadraoDoUnico(unico.id), true);
  conferir("o unico virou padrao e deu o custo do produto", await lerPadrao(unico.id), { custo: 12.5, padroes: [["U1", true]] });
  conferir("chamar de novo nao muda nada", await garantirPadraoDoUnico(unico.id), false);

  const varios = await produtoCom("ZZ-CAD-PADRAO-2", [
    { codigo: "D1", precoCusto: 5, padrao: false },
    { codigo: "D2", precoCusto: 6, padrao: false },
  ]);
  conferir("dois vinculos sem padrao: nao escolhe", await garantirPadraoDoUnico(varios.id), false);
  conferir("os dois continuam sem padrao", (await lerPadrao(varios.id)).padroes, [["D1", false], ["D2", false]]);

  const comRascunho = await produtoCom("ZZ-CAD-PADRAO-3", [{ codigo: "R1", precoCusto: 7, padrao: false }], {
    fornecedorRascunho: { nome: "Do Bling", precoCusto: 9 },
  });
  conferir("com o fornecedor do Bling em rascunho a aba mostra dois: nao marca", await garantirPadraoDoUnico(comRascunho.id), false);

  const pecaPropria = await produtoCom("ZZ-CAD-PADRAO-4", [{ codigo: "P1", precoCusto: 8, padrao: false }], { pecasProprias: true, custo: 3 });
  conferir("peca propria: marca o padrao", await garantirPadraoDoUnico(pecaPropria.id), true);
  conferir("peca propria: o custo continua o das pecas", (await lerPadrao(pecaPropria.id)).custo, 3);

  // O AliExpress cria o vinculo sem custo (o custo chega depois, com o pedido): marcar o padrao nao apaga o custo que o
  // produto ja tem.
  const semCusto = await produtoCom("ZZ-CAD-PADRAO-6", [{ codigo: "S1", padrao: false }], { custo: 4 });
  conferir("vinculo sem custo: marca o padrao", await garantirPadraoDoUnico(semCusto.id), true);
  conferir("vinculo sem custo: o custo do produto fica", (await lerPadrao(semCusto.id)).custo, 4);

  const semVinculo = await produtoCom("ZZ-CAD-PADRAO-5", []);
  conferir("sem vinculo: nada a marcar", await garantirPadraoDoUnico(semVinculo.id), false);

  // -------------------------------------------------------------------------
  // Condicoes comerciais do cliente (24/11/2026): leitura da aba, ICMS e a senha cifrada do portal
  // -------------------------------------------------------------------------
  console.log("\nCondicoes comerciais do cliente");
  const condicoes = await import("../src/lib/clientes/condicoes.js");
  const portal = await import("../src/lib/clientes/portal.js");
  const { projetarCliente, pessoalPreservado } = await import("../src/lib/acessos/projecoes.js");
  const fd = (pares) => {
    const formulario = new FormData();
    for (const [chave, valor] of pares) formulario.append(chave, valor);
    return formulario;
  };
  const lidoRuim = condicoes.lerCondicoesDoFormulario(
    { propostaValidadeDias: "0", propostaFormaPagamento: "Cheque", portalUrl: "ftp://x", propostaFretePorConta: "FOB", propostaFreteDiluido: "on" },
    fd([]),
  );
  conferir("condicoes: validade, forma e link recusados", Object.keys(lidoRuim.erros).sort(), ["portalUrl", "propostaFormaPagamento", "propostaValidadeDias"]);
  conferir("condicoes: diluir so no CIF", condicoes.lerCondicoesDoFormulario({ propostaFretePorConta: "FOB", propostaFreteDiluido: "on" }, fd([])).dados.propostaFreteDiluido, false);
  const lidoBom = condicoes.lerCondicoesDoFormulario(
    { propostaValidadeDias: "30", propostaFormaPagamento: "Transferência", propostaFretePorConta: "CIF", propostaFreteDiluido: "on", propostaAc: " Adler Truber ", portalUrl: "https://portal.fiesc.com.br", propostaMarcaModelo: "on" },
    fd([["emailsRastreio", "Almox@ZZ.test"], ["emailsRastreio", ""]]),
  );
  conferir(
    "condicoes: le a aba",
    [lidoBom.erros, lidoBom.dados.propostaValidadeDias, lidoBom.dados.propostaFretePorConta, lidoBom.dados.propostaFreteDiluido, lidoBom.dados.propostaAc, lidoBom.dados.propostaMarcaModelo, lidoBom.dados.propostaAssinar, lidoBom.dados.emailsRastreio, lidoBom.dados.portalUrl, lidoBom.dados.propostaObservacoes],
    // O e-mail fica como digitado (o lerEmails so compara sem caixa, para nao repetir), igual aos outros e-mails do cadastro.
    [{}, 30, "CIF", true, "Adler Truber", true, false, ["Almox@ZZ.test"], "https://portal.fiesc.com.br", null],
  );
  conferir(
    "ICMS: juridica isenta e fisica",
    [condicoes.indicadorIeDoFormulario({ indicadorIe: "ISENTO" }, "JURIDICA"), condicoes.indicadorIeDoFormulario({ indicadorIe: "ISENTO" }, "FISICA")],
    [{ indicadorIe: "ISENTO", ieIsento: true }, { indicadorIe: null, ieIsento: false }],
  );
  conferir("ICMS: codigos do Bling", ["CONTRIBUINTE", "ISENTO", "NAO_CONTRIBUINTE", null].map(condicoes.indicadorIeDoBling), [1, 2, 9, null]);

  const SENHA = "Sênh@ 123 çãõ ";
  const cifrada = portal.senhaDoPortalParaGravar({ nova: SENHA, apagar: false });
  conferir("portal: cifrada sem a senha em texto", [typeof cifrada, cifrada.includes("Sênh")], ["string", false]);
  conferir("portal: volta igual, com acento e espaco", portal.abrirSenhaDoPortal(cifrada), { ok: true, senha: SENHA });
  conferir("portal: vazio mantem, apagar zera", [portal.senhaDoPortalParaGravar({ nova: "", apagar: false }), portal.senhaDoPortalParaGravar({ nova: "x", apagar: true })], [undefined, null]);
  conferir("portal: outra chave da aviso", portal.abrirSenhaDoPortal("aaa.bbb.ccc"), { ok: false, erro: "Senha gravada com outra chave; grave de novo." });
  conferir("portal: sem senha gravada", portal.abrirSenhaDoPortal(null), { ok: false, erro: "Nenhuma senha gravada." });
  // O lerCampos do Salvar corta as pontas de todo campo: a senha e lida direto do formulario, com os espacos.
  conferir(
    "portal: a senha do formulario chega com os espacos das pontas",
    [portal.senhaDoFormulario(fd([["portalSenhaNova", " senha com espaço "], ["portalSenhaApagar", "on"]])), portal.senhaDoFormulario(fd([]))],
    [{ nova: " senha com espaço ", apagar: true }, { nova: "", apagar: false }],
  );

  const comPortal = await prisma.cliente.create({ data: { nome: "ZZ Cliente Portal", tipoPessoa: "JURIDICA", portalUsuario: "zz-usuario", portalSenhaCifrada: cifrada } });
  const linhaCrua = await prisma.$queryRaw`SELECT * FROM "Cliente" WHERE "id" = ${comPortal.id}`;
  conferir("portal: a linha do banco nao tem a senha em texto", JSON.stringify(linhaCrua).includes("Sênh"), false);
  const vista = await portal.senhaDoPortalDoCliente(comPortal.id, { quem: "zz-teste" });
  const auditoria = await prisma.auditoriaDeAcesso.findMany({ where: { quem: "zz-teste" } });
  conferir(
    "portal: Mostrar devolve a senha e registra no Historico, sem ela",
    [vista, auditoria.map((linha) => [linha.oQue, linha.alvo, linha.antes, linha.depois]), JSON.stringify(auditoria).includes("Sênh")],
    [{ ok: true, senha: SENHA }, [["cliente.portal.verSenha", comPortal.id, null, null]], false],
  );

  conferir(
    "projecao: sem dado pessoal, o portal e o rastreio nao saem",
    projetarCliente({ nome: "x", portalUsuario: "u", portalUrl: "https://p", portalObservacao: "o", emailsRastreio: ["a@zz.test"], temSenhaDoPortal: true, notaFiscalObservacao: "n" }, () => false),
    { nome: "x" },
  );
  const preservado = pessoalPreservado(
    { portalUsuario: "u", portalUrl: "https://p", portalObservacao: "o", emailsRastreio: ["a@zz.test"], notaFiscalObservacao: "n" },
    { nome: "x" },
    () => false,
  );
  conferir(
    "projecao: quem nao ve dado pessoal salva sem apagar o portal e o rastreio",
    [preservado.portalUsuario, preservado.portalUrl, preservado.portalObservacao, preservado.emailsRastreio, preservado.notaFiscalObservacao],
    ["u", "https://p", "o", ["a@zz.test"], "n"],
  );

  // -------------------------------------------------------------------------
  // Pos-venda (04/12/2026): contagem de reclamacoes, Bloquear e Desbloquear
  // -------------------------------------------------------------------------
  console.log("\nPós-venda: reclamações do cliente, Bloquear e Desbloquear");
  {
    const { LIMITE_DE_RECLAMACOES, podeBloquear, reclamacoesDoCliente, bloquearCliente, desbloquearCliente, clientesParaBloquear } =
      await import("../src/lib/clientes/reclamacoes.js");
    const { criarMlPerguntasFalso } = await import("./lib/mlPerguntasFalso.js");

    const pedidoZZ = (idExterno, clienteId) =>
      prisma.pedidoDeVenda.create({
        data: {
          canal: "MERCADO_LIVRE", origem: "MERCADO_LIVRE", idExterno, numero: idExterno, dataDaVenda: new Date(), atualizadoNaOrigemEm: new Date(),
          clienteId, enderecoDeEntrega: {}, status: "ENVIADO", statusDaOrigem: "paid", pagamento: {}, envio: {},
          totalProdutos: 10, desconto: 0, freteCobrado: 0, total: 10, historico: [],
        },
      });
    const reclamacaoZZ = (id, pedido, motivo, abertaEm, extra = {}) =>
      prisma.reclamacaoML.create({
        data: { id, recurso: "order", recursoId: id, pedidoNumero: pedido?.numero ?? null, pedidoId: pedido?.id ?? null, tipo: "mediations", status: "opened", motivoNome: motivo, grupo: "PRODUTO", abertaEm: new Date(abertaEm), ...extra },
      });

    conferir("limite de reclamações = 2", LIMITE_DE_RECLAMACOES, 2);
    conferir("podeBloquear(1) = false", podeBloquear(1), false);
    conferir("podeBloquear(2) = true", podeBloquear(2), true);

    const cli = await prisma.cliente.create({ data: { nome: "ZZ Cliente Reclamacao", tipoPessoa: "FISICA", mlCompradorId: "987654321" } });
    const outro = await prisma.cliente.create({ data: { nome: "ZZ Cliente Reclamacao Sem Id", tipoPessoa: "FISICA" } });
    const p1 = await pedidoZZ("ZZ-REC-P1", cli.id);
    const p2 = await pedidoZZ("ZZ-REC-P2", cli.id);
    await reclamacaoZZ("ZZ-REC-R1", p1, "Produto com defeito", "2026-11-01T12:00:00Z", { status: "closed" });
    await reclamacaoZZ("ZZ-REC-R2", p2, "Produto com defeito", "2026-11-10T12:00:00Z");
    await reclamacaoZZ("ZZ-REC-R3", null, "Sem pedido", "2026-11-11T12:00:00Z");

    const lista = await reclamacoesDoCliente(cli.id);
    conferir("conta 2 reclamações de pedidos diferentes (aberta e fechada); a sem pedido não conta", lista.length, 2);
    conferir("a mais nova vem primeiro", lista.map((r) => r.id), ["ZZ-REC-R2", "ZZ-REC-R1"]);
    conferir("o item traz canal, pedido, motivo, status e link", [lista[0].canal, lista[0].pedidoNumero, lista[0].motivo, lista[0].grupo, lista[0].status, lista[0].link], ["ML", "ZZ-REC-P2", "Produto com defeito", "PRODUTO", "opened", `/pedidos/${p2.id}`]);

    const itens = await clientesParaBloquear();
    const meu = itens.find((i) => i.id === cli.id);
    conferir("clientesParaBloquear traz o cliente com 2, o motivo mais comum", [meu?.total, meu?.motivoMaisComum], [2, "Produto com defeito"]);

    // Empate de motivo: vence o da reclamacao mais recente.
    await prisma.reclamacaoML.update({ where: { id: "ZZ-REC-R1" }, data: { motivoNome: "Não chegou" } });
    conferir("empate de motivo: o da reclamação mais recente", (await clientesParaBloquear()).find((i) => i.id === cli.id)?.motivoMaisComum, "Produto com defeito");

    // Com 1 so reclamacao nao entra.
    const p3 = await pedidoZZ("ZZ-REC-P3", outro.id);
    await reclamacaoZZ("ZZ-REC-R4", p3, "Atraso", "2026-11-12T12:00:00Z");
    conferir("com 1 reclamação o cliente não entra na lista", (await clientesParaBloquear()).some((i) => i.id === outro.id), false);
    const { clienteTemReclamacoesParaBloquear } = await import("../src/lib/clientes/reclamacoes.js");
    conferir("o servidor só deixa bloquear com 2 ou mais (1 recusa, 2 aceita)", [await clienteTemReclamacoesParaBloquear(outro.id), await clienteTemReclamacoesParaBloquear(cli.id)], [false, true]);

    // Bloquear com id: chama o ML e grava "ok".
    const ml = criarMlPerguntasFalso({ vendedorId: "212386247" });
    const bloqueio = await bloquearCliente(cli.id, { por: "zz-teste", ml });
    const gravado = await prisma.cliente.findUnique({ where: { id: cli.id } });
    conferir("bloquear com id devolve ok e grava o resultado do ML", [bloqueio.ok, bloqueio.bloqueioMl, gravado.bloqueioMl, gravado.bloqueadoPor, gravado.bloqueadoEm instanceof Date], [true, "ok", "ok", "zz-teste", true]);
    conferir("o ML recebeu o POST do comprador certo", ml.chamadas.filter((c) => c.metodo === "POST").map((c) => [c.caminho, c.corpo.user_id]), [["/users/212386247/order_blacklist", 987654321]]);
    conferir("o bloqueado sai da lista para bloquear", (await clientesParaBloquear()).some((i) => i.id === cli.id), false);

    // Desbloquear: DELETE so com bloqueioMl "ok".
    const desbloqueio = await desbloquearCliente(cli.id, { por: "zz-teste", ml });
    const livre = await prisma.cliente.findUnique({ where: { id: cli.id } });
    conferir("desbloquear limpa o Rise", [desbloqueio.ok, livre.bloqueadoEm, livre.bloqueadoPor, livre.bloqueioMl], [true, null, null, null]);
    conferir("desbloquear chamou o DELETE no ML", ml.chamadas.filter((c) => c.metodo === "DELETE").map((c) => c.caminho), ["/users/212386247/order_blacklist/987654321"]);

    // Sem id: so no Rise, o ML nao e chamado.
    const mlSemId = criarMlPerguntasFalso();
    const semId = await bloquearCliente(outro.id, { por: "zz-teste", ml: mlSemId });
    conferir("sem mlCompradorId grava sem-id e não chama o ML", [semId.ok, semId.bloqueioMl, (await prisma.cliente.findUnique({ where: { id: outro.id } })).bloqueioMl, mlSemId.chamadas.length], [true, "sem-id", "sem-id", 0]);
    const desSemId = await desbloquearCliente(outro.id, { por: "zz-teste", ml: mlSemId });
    conferir("desbloquear um sem-id não chama o DELETE", [desSemId.ok, mlSemId.chamadas.length, (await prisma.cliente.findUnique({ where: { id: outro.id } })).bloqueadoEm], [true, 0, null]);

    // ML que recusa o POST: nada gravado, devolve o erro.
    const mlRecusa = criarMlPerguntasFalso();
    mlRecusa.falharNoProximoPost(500);
    const recusado = await bloquearCliente(cli.id, { por: "zz-teste", ml: mlRecusa });
    conferir("ML recusa: não grava bloqueadoEm e devolve o erro", [recusado.ok, typeof recusado.erro, (await prisma.cliente.findUnique({ where: { id: cli.id } })).bloqueadoEm], [false, "string", null]);

    // Trava de escrita fechada recusa antes de qualquer chamada.
    const mlTrava = criarMlPerguntasFalso();
    mlTrava.fecharEscrita();
    const barrado = await bloquearCliente(cli.id, { por: "zz-teste", ml: mlTrava });
    conferir("trava de escrita fechada recusa e não chama o ML", [barrado.ok, /bloqueada/i.test(barrado.erro ?? ""), mlTrava.chamadas.length, (await prisma.cliente.findUnique({ where: { id: cli.id } })).bloqueadoEm], [false, true, 0, null]);

    // Desbloquear com trava fechada: segue bloqueado.
    await bloquearCliente(cli.id, { por: "zz-teste", ml });
    mlTrava.fecharEscrita();
    const naoDesbloqueia = await desbloquearCliente(cli.id, { por: "zz-teste", ml: mlTrava });
    conferir("desbloquear com a trava fechada mantém o bloqueio", [naoDesbloqueia.ok, (await prisma.cliente.findUnique({ where: { id: cli.id } })).bloqueioMl], [false, "ok"]);

    // A aba Reclamações do cadastro (Task 6): so existe com 1+ reclamação, abre por ?aba=reclamacoes (o botão do Telegram) e
    // leva o contador vermelho com 2+.
    const { abaDeReclamacoesVisivel, abaInicialDoCliente, marcadorDeReclamacoes } = await import("../src/lib/clientes/abaReclamacoes.js");
    conferir("aba Reclamações só com 1+", [abaDeReclamacoesVisivel(0), abaDeReclamacoesVisivel(1), abaDeReclamacoesVisivel(5)], [false, true, true]);
    conferir("?aba=reclamacoes abre a aba quando ela existe", [abaInicialDoCliente({ aba: "reclamacoes", total: 2 }), abaInicialDoCliente({ aba: "reclamacoes", total: 1 })], ["reclamacoes", "reclamacoes"]);
    conferir("?aba=reclamacoes sem reclamação, ou outro valor, cai na primeira aba", [abaInicialDoCliente({ aba: "reclamacoes", total: 0 }), abaInicialDoCliente({ aba: "endereco", total: 3 }), abaInicialDoCliente({ aba: undefined, total: 3 }), abaInicialDoCliente({ aba: ["reclamacoes", "x"], total: 3 })], [null, null, null, null]);
    conferir("contador vermelho só com 2+", [marcadorDeReclamacoes(1), marcadorDeReclamacoes(2), marcadorDeReclamacoes(7)], [null, 2, 7]);
    const { readFileSync } = await import("node:fs");
    // Motivo legivel (fix 1): codigo conhecido vira portugues, desconhecido cai no detalhe e so depois no codigo cru; o motivo
    // mais comum do relatorio sai no mesmo texto.
    const cliMotivo = await prisma.cliente.create({ data: { nome: "ZZ Cliente Reclamacao Motivo", tipoPessoa: "FISICA" } });
    const pm = await pedidoZZ("ZZ-REC-PM", cliMotivo.id);
    await reclamacaoZZ("ZZ-REC-M1", pm, "repentant_buyer", "2026-11-01T12:00:00Z");
    await reclamacaoZZ("ZZ-REC-M2", pm, "codigo_que_nao_existe", "2026-11-02T12:00:00Z", { motivoDetalhe: "Detalhe do ML" });
    await reclamacaoZZ("ZZ-REC-M3", pm, "outro_codigo_cru", "2026-11-03T12:00:00Z");
    conferir("motivo em português, com o detalhe e o código cru por último", (await reclamacoesDoCliente(cliMotivo.id)).map((r) => r.motivo), ["outro_codigo_cru", "Detalhe do ML", "Chegou em boas condições, mas não quer mais"]);
    await prisma.reclamacaoML.updateMany({ where: { id: { in: ["ZZ-REC-M2", "ZZ-REC-M3"] } }, data: { motivoNome: "repentant_buyer", motivoDetalhe: null } });
    conferir("motivo mais comum do relatório sai legível", (await clientesParaBloquear()).find((i) => i.id === cliMotivo.id)?.motivoMaisComum, "Chegou em boas condições, mas não quer mais");
    const paginaDoCliente = readFileSync(new URL("../src/app/cadastros/[tipo]/[id]/page.jsx", import.meta.url), "utf8");
    conferir("a página lê ?aba= e as reclamações do cliente", [/searchParams/.test(paginaDoCliente), /abaInicialDoCliente/.test(paginaDoCliente), /reclamacoesDoCliente/.test(paginaDoCliente)], [true, true, true]);
  }
} finally {
  await prisma.auditoriaDeAcesso.deleteMany({ where: { quem: "zz-teste" } });
  await prisma.reclamacaoML.deleteMany({ where: { id: { startsWith: "ZZ-REC-" } } });
  await prisma.pedidoDeVenda.deleteMany({ where: { idExterno: { startsWith: "ZZ-REC-" } } });
  await prisma.cliente.deleteMany({ where: { nome: { startsWith: "ZZ Cliente Reclamacao" } } });
  await prisma.cliente.deleteMany({ where: { nome: { startsWith: "ZZ Cliente Portal" } } });
  await prisma.produto.deleteMany({ where: { sku: { startsWith: "ZZ-CAD-PADRAO-" } } });
  await prisma.concorrente.deleteMany({ where: { nome: { startsWith: PREFIXO } } });
  await prisma.fornecedor.deleteMany({ where: { nome: { startsWith: PREFIXO } } });
  await prisma.fonteColeta.deleteMany({ where: { id: { in: fontesCriadas } } });
  await prisma.$disconnect();
}

console.log(falhas === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);
