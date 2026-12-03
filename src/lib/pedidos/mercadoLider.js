/**
 * Caminho para o MercadoLider (pedido do dono em 03/12/2026): regras puras do cartao das Metricas de faturamento de
 * Vendas. O ML nao publica pela API a meta do MercadoLider nem o "quanto falta" (medido em 03/12/2026: /users/{id}/
 * reputation, /mercadolider, /power_seller e /sites/MLB/power_seller_levels dao 404), entao a meta e digitada pelo dono
 * (combinado no mesmo dia) e o resto e lido: o faturamento pelos pedidos do ML e a reputacao pelo /users/me.
 * Dias sempre como "AAAA-MM-DD" de Sao Paulo.
 */

/**
 * O que os sites citavam em 12/2026 para o MercadoLider basico (230 vendas e R$37.000 em 3 meses; cancelamentos ate
 * 0,5%, reclamacoes ate 1%, atrasos ate 6%). Nao e numero oficial: o dono confere no painel do ML e troca na engrenagem.
 */
export const META_PADRAO = Object.freeze({
  faturamento: 37000,
  vendas: 230,
  meses: 3,
  reclamacoes: 0.01,
  cancelamentos: 0.005,
  atrasos: 0.06,
});

const DIA_MS = 86_400_000;
const diaComoMs = (dia) => Date.parse(`${dia}T12:00:00Z`);
const msComoDia = (ms) => new Date(ms).toISOString().slice(0, 10);
export const somarDias = (dia, n) => msComoDia(diaComoMs(dia) + n * DIA_MS);
export const diasEntre = (de, ate) => Math.round((diaComoMs(ate) - diaComoMs(de)) / DIA_MS);

/** O dia de Sao Paulo de um instante (o ML manda "2026-11-29T14:12:00.000-04:00"). */
export function diaEmSaoPaulo(instante) {
  const data = new Date(instante);
  if (Number.isNaN(data.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(data);
}

/**
 * O primeiro dia da janela que termina em `ate`: o mesmo dia `meses` meses antes, mais um (03/12 com 3 meses = 04/09 a
 * 03/12). O dia que nao existe no mes de destino (31/11) cai no ultimo dia dele.
 */
export function inicioDaJanela(ate, meses) {
  const [a, m, d] = ate.split("-").map(Number);
  const alvo = new Date(Date.UTC(a, m - 1 - meses, 1, 12));
  const ultimoDia = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0, 12)).getUTCDate();
  alvo.setUTCDate(Math.min(d, ultimoDia));
  return somarDias(msComoDia(alvo.getTime()), 1);
}

const centavos = (valor) => Math.round(valor * 100) / 100;

/** Confere a meta digitada (numeros, taxas de 0 a 1 e de 1 a 12 meses); devolve a meta limpa ou o erro. */
export function conferirMeta(entrada) {
  const meta = { ...META_PADRAO };
  const erros = [];
  const numeroDe = (valor) => (typeof valor === "string" ? Number(valor.replace(/\./g, "").replace(",", ".")) : Number(valor));
  for (const [campo, rotulo, min, max] of [
    ["faturamento", "Faturamento", 1, 100_000_000],
    ["vendas", "Vendas", 1, 1_000_000],
    ["meses", "Meses", 1, 12],
  ]) {
    if (entrada?.[campo] === undefined) continue;
    const valor = numeroDe(entrada[campo]);
    if (!Number.isFinite(valor) || valor < min || valor > max) erros.push(`${rotulo} inválido.`);
    else meta[campo] = campo === "faturamento" ? centavos(valor) : Math.round(valor);
  }
  for (const [campo, rotulo] of [
    ["reclamacoes", "Limite de reclamações"],
    ["cancelamentos", "Limite de cancelamentos"],
    ["atrasos", "Limite de atrasos"],
  ]) {
    if (entrada?.[campo] === undefined) continue;
    const valor = Number(entrada[campo]);
    if (!Number.isFinite(valor) || valor < 0 || valor > 1) erros.push(`${rotulo} inválido.`);
    else meta[campo] = valor;
  }
  return erros.length ? { ok: false, erro: erros.join(" ") } : { ok: true, meta };
}

/** A meta gravada (JSON do banco) por cima da padrao; o campo estragado volta ao padrao. */
export function metaGravada(json) {
  if (!json || typeof json !== "object") return { ...META_PADRAO };
  const meta = { ...META_PADRAO };
  for (const campo of Object.keys(META_PADRAO)) {
    if (json[campo] === undefined) continue;
    const so = conferirMeta({ [campo]: json[campo] });
    if (so.ok) meta[campo] = so.meta[campo];
  }
  return meta;
}

/**
 * Soma as vendas do ML: `vendas` e a lista [{ dia, valor, cancelada }] (valor dos produtos, sem frete). A cancelada nao
 * conta. Devolve a janela (desde/ate), o faturamento e as vendas dela, o ritmo dos ultimos 30 dias e o total por dia,
 * que a previsao usa.
 */
export function resumirVendas(vendas, hoje, meta) {
  const desde = inicioDaJanela(hoje, meta.meses);
  const desde30 = somarDias(hoje, -29);
  const porDia = new Map();
  let faturamento = 0;
  let quantidade = 0;
  let faturamento30 = 0;
  let quantidade30 = 0;
  for (const venda of vendas) {
    if (venda.cancelada || !venda.dia || venda.dia > hoje) continue;
    const valor = Number(venda.valor) || 0;
    if (venda.dia >= desde) {
      faturamento += valor;
      quantidade += 1;
      const dia = porDia.get(venda.dia) ?? { valor: 0, vendas: 0 };
      dia.valor += valor;
      dia.vendas += 1;
      porDia.set(venda.dia, dia);
    }
    if (venda.dia >= desde30) {
      faturamento30 += valor;
      quantidade30 += 1;
    }
  }
  return {
    desde,
    ate: hoje,
    faturamento: centavos(faturamento),
    vendas: quantidade,
    ritmo: { faturamentoPorDia: faturamento30 / 30, vendasPorDia: quantidade30 / 30, faturamento30: centavos(faturamento30), vendas30: quantidade30 },
    porDia,
  };
}

/**
 * Em que dia a janela fecha a meta se o ritmo dos ultimos 30 dias continuar: para cada dia futuro, a janela daquele dia
 * soma as vendas de verdade que ainda estao dentro dela mais o ritmo vezes os dias que ainda nao aconteceram. Procura ate
 * um ano; sem achar, `data` e null. `porMes` e o faturamento por mes que fecha a meta numa janela inteira nova.
 */
export function preverMeta(resumo, meta, { limiteDias = 366 } = {}) {
  const jaAtingiu = resumo.faturamento >= meta.faturamento && resumo.vendas >= meta.vendas;
  const porMes = centavos(meta.faturamento / meta.meses);
  if (jaAtingiu) return { jaAtingiu, data: resumo.ate, porMes };
  const { faturamentoPorDia, vendasPorDia } = resumo.ritmo;
  if (faturamentoPorDia <= 0 || vendasPorDia <= 0) return { jaAtingiu, data: null, porMes };
  const dias = [...resumo.porDia.entries()];
  for (let k = 1; k <= limiteDias; k += 1) {
    const dia = somarDias(resumo.ate, k);
    const inicio = inicioDaJanela(dia, meta.meses);
    const futuros = Math.min(k, diasEntre(inicio, dia) + 1);
    let valor = faturamentoPorDia * futuros;
    let vendas = vendasPorDia * futuros;
    for (const [d, soma] of dias) {
      if (d < inicio) continue;
      valor += soma.valor;
      vendas += soma.vendas;
    }
    if (valor >= meta.faturamento && vendas >= meta.vendas) return { jaAtingiu, data: dia, porMes };
  }
  return { jaAtingiu, data: null, porMes };
}

/** As tres taxas da reputacao do ML (/users/me) contra os limites da meta: [{ id, rotulo, taxa, quantidade, limite, ok }]. */
export function avaliarReputacao(reputacao, meta) {
  const metricas = reputacao?.metrics ?? {};
  return [
    ["reclamacoes", "Reclamações", metricas.claims],
    ["cancelamentos", "Cancelamentos", metricas.cancellations],
    ["atrasos", "Atrasos no envio", metricas.delayed_handling_time],
  ].map(([id, rotulo, dado]) => {
    const taxa = typeof dado?.rate === "number" ? dado.rate : null;
    return { id, rotulo, taxa, quantidade: dado?.value ?? null, limite: meta[id], ok: taxa === null ? null : taxa <= meta[id] };
  });
}

const CORES = { green: "Verde", light_green: "Verde-claro", yellow: "Amarela", orange: "Laranja", red: "Vermelha" };
const LIDER = { silver: "MercadoLíder", gold: "MercadoLíder Gold", platinum: "MercadoLíder Platinum" };

/** O nivel da reputacao do ML em texto ("5_green" = Verde) e o MercadoLider atual (null = ainda nao e). */
export function nivelDaReputacao(reputacao) {
  const cor = String(reputacao?.level_id ?? "").replace(/^\d+_/, "");
  return { cor: cor || null, texto: CORES[cor] ?? (cor || "Sem reputação"), lider: LIDER[reputacao?.power_seller_status] ?? null };
}
