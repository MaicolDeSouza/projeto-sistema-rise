/**
 * Manda UMA nota de venda, como o cliente a receberia, para um endereco de teste (pedido do dono em 28/12/2026, antes de liberar
 * o envio aos clientes). O endereco e sempre o do comando: o do cliente nao e lido. Nada e marcado na venda.
 *
 *   node scripts/email-da-nota-teste.js --venda=386 --para=alguem@exemplo.com            (so mostra)
 *   node scripts/email-da-nota-teste.js --venda=386 --para=alguem@exemplo.com --confirmo (envia)
 *
 * Precisa de EMAIL_SMTP_USUARIO e EMAIL_SMTP_SENHA no .env. A trava dos clientes (EMAIL_DA_NOTA) continua como esta.
 */

await import("dotenv/config");
const { register } = await import("node:module");
const { pathToFileURL } = await import("node:url");
register(new URL("./resolver-alias.js", import.meta.url), pathToFileURL("./"));

const opcao = (nome) => process.argv.find((parte) => parte.startsWith(`--${nome}=`))?.slice(nome.length + 3) ?? "";
const venda = Number(opcao("venda"));
const para = opcao("para").trim();
if (!Number.isInteger(venda) || venda <= 0 || !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(para)) {
  console.log("Use --venda=N --para=um-endereco (e --confirmo para enviar).");
  process.exit(1);
}

const { prisma } = await import("../src/lib/db.js");
const { montarEmailDaNota } = await import("../src/lib/conferencia/emailDaNota.js");
const { enviarEmail } = await import("../src/lib/email/enviar.js");

try {
  const pedido = await prisma.pedidoDeVenda.findFirst({ where: { numeroDaVenda: venda }, include: { conferencia: true } });
  if (!pedido) throw new Error(`Venda ${venda} não encontrada.`);
  const mensagem = await montarEmailDaNota(pedido.conferencia, pedido);
  if (!mensagem) throw new Error(`A Venda ${venda} não tem nota para anexar.`);
  console.log(`Assunto: ${mensagem.assunto}\nAnexos: ${mensagem.anexos.map((a) => `${a.nome} (${Math.ceil(a.conteudo.length / 1024)} KB)`).join(", ")}`);
  if (!process.argv.includes("--confirmo")) console.log("Nada foi enviado. Repita com --confirmo.");
  else {
    const enviado = await enviarEmail({ para, ...mensagem, assunto: `[TESTE] ${mensagem.assunto}` }, { travas: { emailEnvio: true } });
    if (!enviado.ok) throw new Error(enviado.erro);
    console.log("Enviado ao endereço de teste.");
  }
} catch (erro) {
  console.error(erro?.message ?? erro);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
