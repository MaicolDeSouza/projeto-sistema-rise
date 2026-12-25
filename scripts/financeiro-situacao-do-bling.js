/**
 * Uso unico, junto da carga inicial das contas a receber (Opcao 1 do dono, 25/12/2026): a situacao das vendas a prazo que ja
 * existiam vem das contas a receber do Bling. No Bling, SO GET; no Rise, recebe pela mesma `receberConta` da tela.
 *
 *   --teste      confere as regras com dados inventados (sem banco e sem rede)
 *   --simular    le o Bling e mostra o que aconteceria com cada venda, sem gravar
 *   --confirmo   grava; so depois do `financeiro-carga-inicial.js --confirmo`
 *
 * Regras do dono: conta recebida no Bling = recebida; em aberto = em aberto; venda SEM conta no Bling = recebida, menos a que
 * ainda esta "Aguardando pagamento". O que nao fecha com certeza fica em aberto e sai em "CONFERIR".
 *
 * Na VPS o arquivo viaja pela entrada do comando:
 *   ssh ... "cd /srv/rise/app && docker compose exec -T app node --input-type=module - --simular" < scripts/financeiro-situacao-do-bling.js
 */
import { existsSync } from "node:fs";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

const passo = process.argv.slice(2).find((a) => ["--teste", "--simular", "--confirmo"].includes(a));
if (!passo) {
  console.error("Use --teste, --simular ou --confirmo.");
  process.exit(1);
}

// So as vendas de ate 25/12/2026: rodar de novo amanha nao pode dar por recebida uma venda nova.
const ANTES_DE = new Date("2026-12-26T00:00:00-03:00");
const QUEM = "carga inicial";
// Sem conta no Bling, mas o dono mandou deixar em aberto (25/12/2026).
const DEIXAR_EM_ABERTO = new Set([39, 129, 187]);
const RECEBIDA = 2;
const EM_ABERTO = 1;

const cent = (v) => Math.round(Number(v) * 100);
const digitos = (v) => String(v ?? "").replace(/\D/g, "");
const porVencimento = (a, b) => String(a.vencimento).localeCompare(String(b.vencimento));

/** As contas do Bling desta venda: pela venda, pela nota fiscal dela ou, sem outra ligacao, mesmo cliente e mesmo total. */
function contasDaVenda(venda, contasDoBling, idsDeVendas) {
  const pelaVenda = contasDoBling.filter((c) => c.origem?.tipoOrigem === "venda" && String(c.origem.id) === String(venda.idExterno));
  if (pelaVenda.length) return { como: "venda", contas: pelaVenda };
  const nf = Number(venda.nf?.numero);
  const pelaNota = nf ? contasDoBling.filter((c) => c.origem?.tipoOrigem === "notafiscal" && Number(c.origem.numero) === nf) : [];
  if (pelaNota.length) return { como: "nota fiscal", contas: pelaNota };
  const doc = digitos(venda.documentoDoComprador);
  // Emitida antes da venda e de outra compra (a Venda 61 casava com uma conta recebida dois meses antes).
  const parecidas = contasDoBling.filter((c) => !idsDeVendas.has(String(c.origem?.id)) && cent(c.valor) === cent(venda.total) && c.dataEmissao >= venda.dia);
  const doCliente = parecidas.filter((c) => doc && digitos(c.contato?.numeroDocumento) === doc);
  return { como: "mesmo cliente e valor", contas: doCliente, talvez: doCliente.length ? [] : parecidas };
}

/** O que fazer com cada parcela da venda: "receber" (com a data), "aberta" ou "conferir". Pura. */
function decidir(venda, parcelas, achadas, hoje) {
  const ate = (dia) => (dia > hoje ? hoje : dia);
  const todas = (acao, motivo) => parcelas.map((p) => ({ ...p, acao, motivo, ...(acao === "receber" && { data: ate(p.vencimento) }) }));
  if (DEIXAR_EM_ABERTO.has(Number(venda.numeroDaVenda))) return todas("aberta", "em aberto por decisão do dono");
  const contas = achadas.contas.filter((c) => c.situacao !== 5);
  if (achadas.contas.length && !contas.length) return todas("conferir", "conta cancelada no Bling");
  if (!contas.length) {
    const [talvez] = achadas.talvez ?? [];
    if (talvez) return todas("conferir", `há no Bling uma conta sem ligação com o mesmo valor (vence ${talvez.vencimento}, situação ${talvez.situacao})`);
    if (venda.status === "AGUARDANDO_PAGAMENTO") return todas("aberta", "sem conta no Bling, aguardando pagamento");
    return todas("receber", "sem conta no Bling");
  }
  const nossas = [...parcelas].sort(porVencimento);
  const deLa = [...contas].sort(porVencimento);
  if (nossas.length !== deLa.length || nossas.some((p, i) => cent(p.valor) !== cent(deLa[i].valor))) {
    return todas("conferir", `parcelas diferentes no Bling (${deLa.map((c) => `R$${c.valor} ${c.vencimento} situação ${c.situacao}`).join("; ")})`);
  }
  return nossas.map((p, i) => {
    const c = deLa[i];
    if (c.situacao === RECEBIDA) return { ...p, acao: "receber", motivo: `recebida no Bling (${achadas.como})`, contaBling: c.id, data: ate(p.vencimento) };
    const outroDia = c.vencimento !== p.vencimento ? `, lá vence em ${c.vencimento}` : "";
    if (c.situacao === EM_ABERTO) return { ...p, acao: "aberta", motivo: `em aberto no Bling (${achadas.como}${outroDia})`, ...(outroDia && { novoVencimento: c.vencimento }) };
    return { ...p, acao: "conferir", motivo: `situação ${c.situacao} no Bling` };
  });
}

if (passo === "--teste") {
  const { deepStrictEqual: igual } = await import("node:assert");
  const hoje = "2026-12-25";
  const venda = { dia: "2026-12-01", idExterno: "1", status: "ENVIADO", total: 100, nf: { numero: "004171" }, documentoDoComprador: "11.222.333/0001-44" };
  const p = [{ parcela: 1, valor: 100, vencimento: "2026-12-10" }];
  const conta = (extra) => ({ id: 9, dataEmissao: "2026-12-01", valor: 100, vencimento: "2026-12-10", situacao: 1, origem: { id: 1, tipoOrigem: "venda" }, ...extra });
  const rodar = (v, contas, parcelas = p) => decidir(v, parcelas, contasDaVenda(v, contas, new Set(["1", "2"])), hoje).map((x) => x.acao).join();
  igual(rodar(venda, []), "receber");
  igual(rodar({ ...venda, numeroDaVenda: 187 }, []), "aberta");
  igual(rodar({ ...venda, status: "AGUARDANDO_PAGAMENTO" }, []), "aberta");
  igual(rodar(venda, [conta()]), "aberta");
  igual(rodar(venda, [conta({ situacao: 2 })]), "receber");
  igual(rodar({ ...venda, status: "AGUARDANDO_PAGAMENTO" }, [conta({ situacao: 2 })]), "receber");
  igual(rodar(venda, [conta({ situacao: 3 })]), "conferir");
  igual(rodar(venda, [conta({ situacao: 5 })]), "conferir");
  igual(rodar(venda, [conta({ valor: 60 })]), "conferir");
  igual(rodar(venda, [conta({ origem: { id: 7, tipoOrigem: "notafiscal", numero: "4171" } })]), "aberta");
  igual(rodar(venda, [conta({ origem: {}, contato: { numeroDocumento: "11222333000144" } })]), "aberta");
  // Conta de OUTRA venda do mesmo cliente e valor nao serve; de outro cliente e sem ligacao, a pessoa confere.
  igual(rodar(venda, [conta({ origem: { id: 2, tipoOrigem: "venda" }, contato: { numeroDocumento: "11222333000144" } })]), "receber");
  igual(rodar(venda, [conta({ origem: {}, contato: { numeroDocumento: "99" } })]), "conferir");
  igual(rodar(venda, [conta({ situacao: 2, dataEmissao: "2026-09-18", origem: {}, contato: { numeroDocumento: "11222333000144" } })]), "receber");
  igual(decidir(venda, p, contasDaVenda(venda, [conta({ vencimento: "2026-12-30" })], new Set()), hoje)[0].novoVencimento, "2026-12-30");
  igual(decidir(venda, p, contasDaVenda(venda, [conta()], new Set()), hoje)[0].novoVencimento, undefined);
  const duas = [{ parcela: 1, valor: 50, vencimento: "2026-12-10" }, { parcela: 2, valor: 50, vencimento: "2027-01-10" }];
  igual(rodar(venda, [conta({ valor: 50, vencimento: "2027-01-10" }), conta({ valor: 50, situacao: 2 })], duas), "receber,aberta");
  igual(decidir(venda, [{ ...p[0], vencimento: "2026-12-26" }], { contas: [] }, hoje)[0].data, hoje);
  console.log("Tudo certo (18 conferências).");
  process.exit(0);
}

const RAIZ = existsSync("/app/scripts/resolver-alias.js") ? "/app" : process.cwd();
register(pathToFileURL(`${RAIZ}/scripts/resolver-alias.js`), pathToFileURL(`${RAIZ}/`));
const { prisma } = await import("@/lib/db.js");
const { blingGet } = await import("@/lib/integracoes/bling.js");
const { contasEsperadasDoPedido } = await import("@/lib/financeiro/doPedido.js");
const { editarConta } = await import("@/lib/financeiro/banco.js");
const { receberConta } = await import("@/lib/financeiro/baixa.js");
const { hojeEmSaoPaulo } = await import("@/lib/propostas/regras.js");
const { emDinheiro } = await import("@/lib/dinheiro.js");

/** Leitura que falha PARA o script: conta que nao veio seria lida como "sem conta no Bling" e dada por recebida. */
async function ler(caminho, params) {
  const r = await blingGet(caminho, params);
  if (!r?.ok || !r.dados?.data) throw new Error(`O Bling não respondeu direito em ${caminho.split("/")[1]} (${r?.status}). Parei aqui.`);
  return r.dados.data;
}

const hoje = hojeEmSaoPaulo();
const contasDoBling = new Map();
// Periodo maior que um ano o Bling devolve VAZIO, sem erro (medido em 25/12/2026).
for (const [dataInicial, dataFinal] of [["2026-07-01", "2026-12-31"], ["2027-01-01", "2027-12-31"], ["2028-01-01", "2028-12-31"]]) {
  for (let pagina = 1; ; pagina += 1) {
    const lida = await ler("/contas/receber", { limite: 100, pagina, tipoFiltroData: "V", dataInicial, dataFinal });
    for (const c of lida) contasDoBling.set(c.id, c);
    if (lida.length < 100) break;
  }
}
if (contasDoBling.size === 0) throw new Error("Nenhuma conta a receber lida do Bling: nada foi feito.");

const vendas = await prisma.pedidoDeVenda.findMany({
  where: { origem: "BLING", dataDaVenda: { lt: ANTES_DE } },
  orderBy: { numeroDaVenda: "asc" },
  include: { contasFinanceiras: { where: { origem: "VENDA" }, include: { baixas: { select: { id: true } } } } },
});
const idsDeVendas = new Set(vendas.map((v) => String(v.idExterno)));
const soma = {};
const avisos = [];
for (const venda of vendas) {
  venda.dia = hojeEmSaoPaulo(venda.dataDaVenda);
  const parcelas = contasEsperadasDoPedido(venda).contas;
  if (!parcelas.length) continue;
  const achadas = contasDaVenda(venda, [...contasDoBling.values()], idsDeVendas);
  for (const d of decidir(venda, parcelas, achadas, hoje)) {
    if (d.acao === "receber" && d.contaBling) {
      const [bordero] = (await ler(`/contas/receber/${d.contaBling}`)).borderos ?? [];
      const dia = bordero ? String((await ler(`/borderos/${bordero}`)).data ?? "").slice(0, 10) : "";
      if (/^\d{4}-\d{2}-\d{2}$/.test(dia) && dia <= hoje) d.data = dia;
    }
    let feito = "";
    if (passo === "--confirmo" && (d.acao === "receber" || d.novoVencimento)) {
      const conta = venda.contasFinanceiras.find((c) => c.parcela === d.parcela && c.status === "ABERTA");
      // Baixa desfeita tambem conta: quem desfez decidiu, e repetir o script nao pode receber de novo.
      if (!conta || conta.baixas.length || cent(conta.valor) !== cent(d.valor)) feito = " [pulada: já tratada ou diferente]";
      else if (d.novoVencimento) {
        // Editada a mao, ou ja acertada por uma rodada anterior: fica.
        const r = conta.editadaAMao ? { erro: "vencimento já editado" } : await editarConta(conta.id, { vencimento: d.novoVencimento });
        feito = r.ok ? " [gravada]" : ` [pulada: ${r.erro}]`;
      } else {
        const r = await receberConta(conta.id, { valor: d.valor, data: d.data, faltaVista: d.valor, observacao: `Carga inicial: ${d.motivo}` }, QUEM, { hoje });
        feito = r.ok ? " [gravada]" : ` [RECUSADA: ${r.erro}]`;
      }
    }
    const grupo = (soma[d.acao] ??= { n: 0, centavos: 0 });
    grupo.n += 1;
    grupo.centavos += cent(d.valor);
    const linha = `Venda ${venda.numeroDaVenda} ${d.parcela}/${d.parcelas} ${emDinheiro(d.valor)} vence ${d.vencimento}: ${d.acao.toUpperCase()}${d.data ? ` em ${d.data}` : ""}${d.novoVencimento ? ` com vencimento ${d.novoVencimento}` : ""} | ${d.motivo} | ${venda.status}${feito}`;
    console.log(linha);
    if (d.acao === "conferir") avisos.push(linha);
  }
}
console.log("\nResumo:");
for (const [acao, { n, centavos }] of Object.entries(soma)) console.log(`  ${acao}: ${n} contas, ${emDinheiro(centavos / 100)}`);
console.log(passo === "--simular" ? "\nNada foi gravado (simulação)." : "\nFim. Só as linhas com [gravada] mudaram.");
if (avisos.length) console.log(`\nCONFERIR (${avisos.length}):\n  ${avisos.join("\n  ")}`);
await prisma.$disconnect();
