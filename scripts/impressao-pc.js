import "dotenv/config";

/**
 * O programa de impressao de etiquetas: liga a fila do Rise (na VPS) a termica ligada neste PC.
 *
 *   npm run impressao:pc                               deixe aberto enquanto quiser imprimir pelo Rise
 *   npm run impressao:pc -- --arquivo=dados/diag/prn    grava <id>.prn na pasta em vez de imprimir (teste sem a impressora)
 *
 * A cada 2 s: manda o sinal de vida (versao e as impressoras do Windows), pede o proximo trabalho, escreve os bytes crus na
 * impressora (scripts/impressao-pc/imprimir-cru.ps1, tipo RAW do spooler) e devolve o resultado. Um trabalho por vez.
 *
 * Precisa no .env: RISE_IMPRESSAO_URL (o endereco do Rise, ex. https://rise.4hobby.com.br) e RISE_IMPRESSAO_CHAVE (a chave
 * gerada em Configuracoes > Etiquetas). Log em dados/logs/impressao-pc-AAAA-MM-DD.log. Ctrl+C encerra.
 *
 * O QUE ELE NUNCA FAZ: reimprimir sozinho. Se cair entre pegar e devolver, o Rise marca o trabalho "sem confirmacao" depois
 * de 2 min e espera o operador olhar o rolo.
 */

import { execFile } from "node:child_process";
import { createWriteStream, mkdirSync, readFileSync, existsSync, writeFileSync, rmSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import { fileURLToPath } from "node:url";

const VERSAO = "1.0.0";
const INTERVALO_MS = 2000;
// Listar as impressoras abre um PowerShell (~0,5 s): basta uma vez por minuto.
const IMPRESSORAS_VALEM_MS = 60_000;
const TEMPO_DA_IMPRESSORA_MS = 60_000;

const aqui = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.join(aqui, "..");
const PASTA_LOGS = path.join(RAIZ, "dados", "logs");
const SCRIPT_CRU = path.join(aqui, "impressao-pc", "imprimir-cru.ps1");

const argumento = (nome) => process.argv.find((a) => a.startsWith(`--${nome}=`))?.slice(nome.length + 3);
const PASTA_ARQUIVO = argumento("arquivo") ? path.resolve(RAIZ, argumento("arquivo")) : null;

mkdirSync(PASTA_LOGS, { recursive: true });
process.stdout.on("error", () => {});
process.stderr.on("error", () => {});

let streamDoDia = null;
let arquivoDoDia = null;
function dizer(texto, erro = false) {
  const linha = `[${new Date().toLocaleTimeString("pt-BR")}] [impressao-pc] ${texto}\n`;
  (erro ? process.stderr : process.stdout).write(linha);
  const dia = new Date().toLocaleDateString("sv-SE");
  if (dia !== arquivoDoDia) {
    streamDoDia?.end();
    arquivoDoDia = dia;
    streamDoDia = createWriteStream(path.join(PASTA_LOGS, `impressao-pc-${dia}.log`), { flags: "a" });
  }
  streamDoDia.write(linha);
}

const URL_BASE = (process.env.RISE_IMPRESSAO_URL ?? "").trim().replace(/\/+$/, "");
const CHAVE = (process.env.RISE_IMPRESSAO_CHAVE ?? "").trim();
if (!URL_BASE || !CHAVE) {
  dizer("Falta RISE_IMPRESSAO_URL ou RISE_IMPRESSAO_CHAVE no .env. Gere a chave em Configurações › Etiquetas e cole aqui.", true);
  process.exit(1);
}
if (PASTA_ARQUIVO) mkdirSync(PASTA_ARQUIVO, { recursive: true });

// O Rise do PC usa o certificado do mkcert, que o Node nao conhece (ele nao olha a loja do Windows): a CA publica do
// projeto entra JUNTO das raizes de sempre (o `ca` sozinho as substituiria e a VPS deixaria de valer).
const CA_DO_PC = path.join(RAIZ, "certificates", "rootCA.pem");
const AGENTE = new https.Agent({
  keepAlive: true,
  ca: existsSync(CA_DO_PC) ? [...tls.rootCertificates, readFileSync(CA_DO_PC, "utf8")] : undefined,
});

/** Um pedido ao Rise. Nao usa `fetch`: o agente com a CA do PC e mais simples no cliente nativo. */
function pedir(metodo, caminho, corpo = null) {
  return new Promise((resolver, rejeitar) => {
    const url = new URL(URL_BASE + caminho);
    const modulo = url.protocol === "https:" ? https : http;
    const dados = corpo ? Buffer.from(JSON.stringify(corpo)) : null;
    const req = modulo.request(
      url,
      {
        method: metodo,
        agent: url.protocol === "https:" ? AGENTE : undefined,
        timeout: 20_000,
        headers: {
          Authorization: `Bearer ${CHAVE}`,
          ...(dados ? { "Content-Type": "application/json", "Content-Length": dados.length } : {}),
        },
      },
      (res) => {
        const partes = [];
        res.on("data", (p) => partes.push(p));
        res.on("end", () => {
          const texto = Buffer.concat(partes).toString("utf8");
          let json = null;
          try {
            json = texto ? JSON.parse(texto) : null;
          } catch {
            json = null;
          }
          resolver({ status: res.statusCode, json, texto });
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("O Rise não respondeu em 20 s.")));
    req.on("error", rejeitar);
    if (dados) req.write(dados);
    req.end();
  });
}

function powershell(argumentos, tempoMs) {
  return new Promise((resolver) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", ...argumentos],
      { timeout: tempoMs, windowsHide: true, maxBuffer: 1024 * 1024 },
      (erro, stdout, stderr) => resolver({ ok: !erro, stdout: String(stdout ?? ""), stderr: String(stderr ?? ""), erro }),
    );
  });
}

let impressoras = [];
let impressorasLidasEm = 0;
async function impressorasDoWindows() {
  if (Date.now() - impressorasLidasEm < IMPRESSORAS_VALEM_MS) return impressoras;
  impressorasLidasEm = Date.now();
  const r = await powershell(["-Command", "Get-Printer | Select-Object -ExpandProperty Name | ConvertTo-Json -Compress"], 30_000);
  if (r.ok) {
    try {
      const lido = JSON.parse(r.stdout.trim() || "[]");
      impressoras = (Array.isArray(lido) ? lido : [lido]).map(String);
    } catch {
      // Lista ilegivel: fica a anterior; o sinal continua saindo.
    }
  }
  return impressoras;
}

/** @returns {Promise<{ ok: true } | { ok: false, erro: string }>} */
async function imprimir(trabalho, bytes) {
  if (PASTA_ARQUIVO) {
    writeFileSync(path.join(PASTA_ARQUIVO, `${trabalho.id}.prn`), bytes);
    return { ok: true };
  }
  const temporario = path.join(os.tmpdir(), `rise-etiquetas-${trabalho.id}.prn`);
  writeFileSync(temporario, bytes);
  try {
    const args = ["-File", SCRIPT_CRU, "-Arquivo", temporario];
    if (trabalho.impressora) args.push("-Impressora", trabalho.impressora);
    const r = await powershell(args, TEMPO_DA_IMPRESSORA_MS);
    if (r.ok) return { ok: true };
    return { ok: false, erro: (r.stderr.trim() || r.erro?.message || "A impressora recusou.").slice(0, 500) };
  } finally {
    rmSync(temporario, { force: true });
  }
}

let parar = false;
let avisouQueda = false;
async function volta() {
  await pedir("POST", "/api/impressao/sinal", { versao: VERSAO, impressoras: await impressorasDoWindows() }).then((r) => {
    if (r.status === 401) throw new Error("O Rise recusou a chave (401). Gere outra em Configurações › Etiquetas.");
  });
  const resposta = await pedir("GET", "/api/impressao/proximo");
  if (resposta.status === 204) return;
  if (resposta.status !== 200 || !resposta.json?.id) throw new Error(`Pedir o próximo trabalho deu HTTP ${resposta.status}.`);
  const trabalho = resposta.json;
  const bytes = Buffer.from(trabalho.bytes, "base64");
  dizer(`trabalho ${trabalho.id}: ${bytes.length} bytes para ${PASTA_ARQUIVO ? "o arquivo" : trabalho.impressora || "a impressora padrão"}`);
  const resultado = await imprimir(trabalho, bytes);
  const devolvido = await pedir("POST", "/api/impressao/resultado", { id: trabalho.id, ...resultado });
  dizer(resultado.ok ? `trabalho ${trabalho.id}: impresso` : `trabalho ${trabalho.id}: FALHOU (${resultado.erro})`, !resultado.ok);
  if (devolvido.status !== 200) dizer(`o Rise não aceitou o resultado (HTTP ${devolvido.status}: ${devolvido.json?.erro ?? devolvido.texto})`, true);
}

async function laco() {
  dizer(`no ar (versão ${VERSAO}), falando com ${URL_BASE}${PASTA_ARQUIVO ? `; gravando em ${PASTA_ARQUIVO}` : ""}. Ctrl+C encerra.`);
  while (!parar) {
    try {
      await volta();
      if (avisouQueda) dizer("o Rise voltou a responder.");
      avisouQueda = false;
    } catch (erro) {
      // Rise fora do ar ou internet caida: avisa uma vez e continua tentando no mesmo ritmo.
      if (!avisouQueda) dizer(`sem falar com o Rise: ${erro.message}`, true);
      avisouQueda = true;
    }
    await new Promise((r) => setTimeout(r, INTERVALO_MS));
  }
  dizer("encerrado.");
  streamDoDia?.end();
  process.exit(0);
}

process.on("SIGINT", () => {
  parar = true;
});
process.on("SIGTERM", () => {
  parar = true;
});

laco();
