/**
 * Carga inicial das notas de compra, do arquivo que o piloto de 26/12/2026 guardou (`dados/sefaz-piloto/fila.jsonl`, uma
 * resposta da SEFAZ por linha). NAO consulta a SEFAZ. Repetir nao duplica: a chave da nota e unica.
 *
 *   node scripts/notas-sefaz-carga.js --arquivo=dados/sefaz-piloto/fila.jsonl --simular
 *   node scripts/notas-sefaz-carga.js --arquivo=dados/sefaz-piloto/fila.jsonl --confirmo
 *
 * O --simular so le o banco e diz a que pedido cada nota iria.
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { register } from "node:module";

register(new URL("./resolver-alias.js", import.meta.url));

const { prisma } = await import("../src/lib/db.js");
const { lerResposta, documentoParaNota } = await import("../src/lib/compras/sefaz/regras.js");
const { gravarLote } = await import("../src/lib/compras/sefaz/leitura.js");
const { ligarSozinhas, listarNotas, paraOndeIriam } = await import("../src/lib/compras/sefaz/banco.js");
const { certificadoParaAssinar } = await import("../src/lib/propostas/certificado.js");

const opcao = (nome) => process.argv.find((argumento) => argumento.startsWith(`--${nome}=`))?.slice(nome.length + 3);
const [simular, confirmo] = [process.argv.includes("--simular"), process.argv.includes("--confirmo")];
const arquivo = opcao("arquivo");
if (!arquivo || simular === confirmo) {
  console.log("Use --arquivo=<fila.jsonl> com --simular ou --confirmo.");
  process.exit(1);
}

const cnpj = (opcao("cnpj") ?? (await certificadoParaAssinar())?.cnpj ?? "").replace(/\D/g, "");
if (cnpj.length !== 14) throw new Error("Sem o CNPJ da loja: cadastre o certificado ou passe --cnpj=.");

const respostas = readFileSync(arquivo, "utf8").split("\n").filter(Boolean).map((linha) => lerResposta(JSON.parse(linha).t)).filter(Boolean);
const documentos = respostas.flatMap((resposta) => resposta.documentos);
const reais = (valor) => (valor === null ? "" : `R$${Number(valor).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`);
const imprimir = (nota, destino) => console.log(`${nota.emitidaEm ? new Date(nota.emitidaEm).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : ""}  NF ${String(nota.numero).padEnd(10)} ${reais(nota.valorTotal).padStart(12)}  ${String(nota.emitenteNome).slice(0, 40).padEnd(40)}  ${destino}`);

if (simular) {
  // O XML vem depois do resumo na fila e o substitui, como na gravacao.
  const notas = new Map();
  const canceladas = new Set();
  for (const documento of documentos) {
    const lido = documentoParaNota(documento, cnpj);
    if (lido?.tipo === "cancelamento") canceladas.add(lido.chave);
    else if (lido && (lido.dados.xml || !notas.has(lido.dados.chave))) notas.set(lido.dados.chave, lido.dados);
  }
  const lista = [...notas.values()].map((nota) => ({ ...nota, id: nota.chave, situacao: "PENDENTE", canceladaEm: canceladas.has(nota.chave) ? new Date() : null }));
  for (const { nota, destino } of await paraOndeIriam(lista)) imprimir(nota, destino);
  console.log(`\n${lista.length} nota(s) no arquivo. Nada foi gravado.`);
} else {
  const novas = await prisma.$transaction((tx) => gravarLote(tx, documentos, cnpj), { timeout: 60_000 });
  const ultNSU = respostas.map((resposta) => resposta.ultNSU).filter(Boolean).sort().at(-1);
  // O cursor do piloto: a leitura do dia continua dele. Nunca volta para tras.
  await prisma.leituraDaSefaz.createMany({ data: [{ id: "sefaz", ultNSU }], skipDuplicates: true });
  await prisma.leituraDaSefaz.updateMany({ where: { id: "sefaz", ultNSU: { lt: ultNSU } }, data: { ultNSU } });
  const ligadas = await ligarSozinhas();
  const { linhas } = await listarNotas({ situacao: "todas", porPagina: 100 });
  for (const nota of linhas) imprimir(nota, nota.pedido ? `${nota.pedido.codigo} (${nota.ligadaPor})` : nota.sugestao ? `sugestão ${nota.sugestao.codigo}` : "sem pedido");
  console.log(`\n${novas} nova(s), ${ligadas} ligada(s). Fila em ${ultNSU}.`);
}
await prisma.$disconnect();
