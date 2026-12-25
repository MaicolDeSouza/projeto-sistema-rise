import "dotenv/config";

/**
 * Carga inicial das contas a receber (Financeiro, spec 2026-12-25, secao 6): as vendas que ja estao no Rise viram contas. As
 * regras moram em `src/lib/financeiro/cargaInicial.js`. Nada e escrito fora do Rise. Na ordem:
 *
 *   node scripts/financeiro-carga-inicial.js --reler       # le de novo (so GET) as vendas gravadas por versao antiga do Rise
 *   node scripts/financeiro-carga-inicial.js --simular     # mostra as contas que nasceriam, sem gravar nada e sem usar a rede
 *   node scripts/financeiro-carga-inicial.js --confirmo    # grava; pode repetir, so cria o que faltar
 *
 * O worker grava vendas ao mesmo tempo: rode --confirmo de novo em alguns minutos; deve criar 0.
 *
 * `--desde=AAAA-MM-DD` muda o corte do Mercado Livre e da Loja Integrada (padrao 01/12/2026) enquanto ele nao foi gravado; use o
 * mesmo nos tres passos. As vendas a prazo entram todas. Na VPS, depois do deploy e so com o ok do dono:
 *   ssh -i ~/.ssh/rise_vps rise@179.199.150.221 \
 *     "cd /srv/rise/app && docker compose exec -T worker node scripts/financeiro-carga-inicial.js --simular"
 */

import { existsSync } from "node:fs";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

const RAIZ = existsSync("/app/scripts/resolver-alias.js") ? "/app" : process.cwd();
register(pathToFileURL(`${RAIZ}/scripts/resolver-alias.js`), pathToFileURL(`${RAIZ}/`));

const PASSOS = ["--reler", "--simular", "--confirmo"];
const argumentos = process.argv.slice(2);
const passos = argumentos.filter((argumento) => PASSOS.includes(argumento));
const cortes = argumentos.filter((argumento) => argumento.startsWith("--desde="));
// Argumento escrito errado ("--desde 2026-12-01", "--confirmar") nao pode virar silencio num script que grava.
if (passos.length !== 1 || cortes.length > 1 || passos.length + cortes.length !== argumentos.length) {
  console.error("Use um destes passos, nesta ordem:");
  console.error("  --reler      lê de novo no Bling e no Mercado Livre as vendas gravadas por uma versão antiga do Rise");
  console.error("  --simular    mostra as contas que seriam criadas, sem gravar nada");
  console.error("  --confirmo   cria as contas");
  console.error("Opcional: --desde=AAAA-MM-DD (Mercado Livre e Loja Integrada; padrão 2026-12-01).");
  process.exit(1);
}
const [passo] = passos;
const desde = cortes[0]?.slice("--desde=".length);

const { prisma } = await import("@/lib/db.js");
const { emDinheiro } = await import("@/lib/dinheiro.js");
const { dataBR } = await import("@/lib/propostas/regras.js");
const { DESDE_PADRAO, cargaInicial, lerCorte, relerVendasAntigas } = await import("@/lib/financeiro/cargaInicial.js");

const NOME_DO_GRUPO = { A_PRAZO: "A prazo (vendas do Bling)", MERCADO_LIVRE: "Mercado Livre", LOJA_INTEGRADA: "Loja Integrada" };
const quantas = (n, uma, varias) => `${n} ${n === 1 ? uma : varias}`;
const opcoes = { desde: desde ?? DESDE_PADRAO, aoProgredir: (linha) => console.log(`  ${linha}`) };

function mostrarFalhas(falhas) {
  if (falhas.length === 0) return;
  process.exitCode = 1;
  console.log(`\n${quantas(falhas.length, "venda não pôde ser tratada", "vendas não puderam ser tratadas")} (rode de novo para tentar outra vez):`);
  for (const falha of falhas) console.log(`  Venda ${falha.numeroDaVenda}: ${falha.erro}`);
}

function mostrarAntigas({ semVencimento, estorno }, confirmo) {
  if (semVencimento.vendas + estorno.vendas === 0) return console.log("\nVendas com dado antigo: nenhuma.");
  console.log(`\nATENÇÃO: há vendas gravadas por uma versão antiga do Rise. ${confirmo ? "Rode com --reler: as contas delas ainda em aberto se acertam sozinhas." : "Rode --reler antes de confirmar."}`);
  if (semVencimento.vendas) console.log(`  Bling sem a data das parcelas: ${quantas(semVencimento.vendas, "venda", "vendas")}. ${quantas(semVencimento.contas, "conta fica", "contas ficam")} com o vencimento no dia da venda.`);
  if (estorno.vendas) console.log(`  Mercado Livre com estorno a conferir: ${quantas(estorno.vendas, "venda", "vendas")}. ${quantas(estorno.contas, "conta pode faltar", "contas podem faltar")}.`);
}

function mostrarCarga(r, confirmo) {
  console.log(`\n${quantas(r.pedidos, "venda olhada", "vendas olhadas")}. A prazo entram todas; Mercado Livre e Loja Integrada, as de ${dataBR(r.desde.dia)} em diante.`);
  if (r.desde.jaGravado && desde && desde !== r.desde.dia) console.log(`A data ${dataBR(r.desde.dia)} já estava gravada no Rise e vale no lugar da pedida (${dataBR(desde)}).`);
  for (const [grupo, g] of Object.entries(r.porGrupo)) {
    console.log(`\n${NOME_DO_GRUPO[grupo]}`);
    console.log(`  Contas: ${g.contas} (${quantas(g.novas, "nova", "novas")}), somando ${emDinheiro(g.total)}`);
    console.log(`  A receber: ${emDinheiro(g.aReceber)}`);
    console.log(`  Já recebido: ${emDinheiro(g.recebido)}`);
    if (grupo === "A_PRAZO") console.log(`  Já vencidas, ainda em aberto: ${quantas(g.atrasadas.n, "conta", "contas")}, ${emDinheiro(g.atrasadas.valor)}`);
  }
  mostrarAntigas(r.antigas, confirmo);
  mostrarFalhas(r.falhas);
  if (r.numerosNaoDevolvidos) console.log(`\nA simulação gastou números de conta e não conseguiu devolvê-los (${r.numerosNaoDevolvidos}): a próxima conta nasce com um número maior. Nada mais mudou.`);
  if (confirmo) {
    console.log(`\n${quantas(r.criadas, "conta criada", "contas criadas")}.`);
    console.log("Rode --confirmo de novo em alguns minutos; deve criar 0.");
    return;
  }
  console.log(`\nNada foi gravado (simulação). ${quantas(r.criadas, "conta seria criada", "contas seriam criadas")} com este comando:`);
  // Com a data escrita: sem ela, o corte escolhido na simulacao viraria o padrao em silencio.
  console.log(`  node scripts/financeiro-carga-inicial.js --confirmo --desde=${r.desde.dia}`);
}

try {
  if (passo === "--reler") {
    console.log("Lendo de novo as vendas antigas (as contas a prazo delas já ficam gravadas)...");
    const r = await relerVendasAntigas(opcoes);
    console.log(r.vendas === 0 ? "\nNenhuma venda antiga a reler." : `\n${r.relidas} de ${quantas(r.vendas, "venda relida", "vendas relidas")}.`);
    mostrarFalhas(r.falhas);
  } else {
    const confirmo = passo === "--confirmo";
    const corte = await lerCorte(opcoes.desde);
    console.log(`Mercado Livre e Loja Integrada: vendas de ${dataBR(corte.dia)} em diante (${corte.jaGravado ? "data já gravada no Rise" : confirmo ? "esta data fica gravada no Rise" : "data ainda não gravada"}).`);
    console.log(confirmo ? "Criando as contas a receber..." : "Simulando as contas a receber...");
    mostrarCarga(await cargaInicial({ ...opcoes, confirmar: confirmo }), confirmo);
  }
} catch (erro) {
  // Data errada ou banco fora do ar: a frase, e nao a pilha do erro.
  console.error(`\nParou: ${erro?.message ?? erro}`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
