"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { ExternalLink, LayoutList, Loader2, Mail, X } from "lucide-react";

import { criarPromocaoAcao, entrarNaCampanhaAcao, lerParaPromocaoAcao } from "@/app/canais-de-venda/promocoes/acoes";
import Pergunta from "@/components/compras/Pergunta";
import { diaDeSP, fimDoUltimoDia, inicioDoDia, somarDias } from "@/components/promocoes/datas";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import ConclusaoDoEnvio from "@/components/ui/ConclusaoDoEnvio";
import { linkDoAnuncioML, linkDoPainelML } from "@/lib/canaisDeVenda/ml/rotulos";
import { emDinheiro } from "@/lib/dinheiro";
import { propsDoFundo } from "@/lib/fundoDaJanela";
import { DESCONTO_MINIMO_ML, DIAS_MAXIMOS, faixasDasAmostras, lucroLojaBalcao, lucroML, pisoLojaBalcao, pisoML, validarPromocao } from "@/lib/promocoes/regras";

// O mesmo botao de link do rodape do editor do ML (`EditorAnuncioML.jsx`), para as duas janelas parecerem iguais.
const CLASSE_DO_LINK = "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-borda px-3.5 py-2 font-medium text-acento hover:bg-fundo";
// O preco com que se entra num convite: o sugerido pelo ML, senao o maior da faixa (a mesma escolha da janela da campanha).
const precoDoConvite = (c) => c.precoSugerido ?? c.precoMaximo ?? c.precoMinimo ?? null;
const diaCurto = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }) : null);

const ATALHOS = [5, 10, 15, 20];
const centavos = (valor) => Math.round((Number(valor) + Number.EPSILON) * 100) / 100;
/** O que se digita ("19,90" ou "19.90") como numero; vazio ou lixo = nulo. */
const lerPreco = (texto) => {
  const limpo = String(texto ?? "").trim().replace(/\./g, (m, i, s) => (s.includes(",") ? "" : m)).replace(",", ".");
  const valor = Number(limpo);
  return limpo !== "" && Number.isFinite(valor) ? valor : null;
};
const comoTexto = (valor) => (valor === null || valor === undefined ? "" : centavos(valor).toFixed(2).replace(".", ","));

function Lucro({ rotulo, valor }) {
  if (valor === null || valor === undefined) return null;
  return (
    <span className="whitespace-nowrap">
      <span className="text-suave">{rotulo} </span>
      <span className={`font-medium tabular-nums ${valor < 0 ? "text-red-700" : "text-emerald-800"}`}>{emDinheiro(valor)}</span>
    </span>
  );
}

/** O lucro no preco de hoje, sem promocao, em cinza: o dono compara com o da promocao para ver quanto o desconto custa. */
function LucroDeHoje({ valor, className = "" }) {
  if (valor === null || valor === undefined) return null;
  return (
    <span className={`whitespace-nowrap text-xs tabular-nums text-suave ${className}`} title="Lucro no preço atual, sem promoção">
      hoje {emDinheiro(valor)}
    </span>
  );
}

function Periodo({ periodo, setPeriodo, hoje, ocupado }) {
  const inicioDia = periodo.hoje ? hoje : periodo.inicioDia;
  const maximo = somarDias(inicioDia, DIAS_MAXIMOS);
  return (
    <div className="flex flex-wrap items-end gap-4 text-sm">
      <fieldset className="flex items-center gap-3" disabled={ocupado}>
        <legend className="mb-1 text-xs text-suave">Início</legend>
        <label className="inline-flex items-center gap-1.5">
          <input type="radio" name="inicio" checked={periodo.hoje} onChange={() => setPeriodo((p) => ({ ...p, hoje: true, ultimoDia: somarDias(hoje, DIAS_MAXIMOS) }))} />
          Hoje
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input type="radio" name="inicio" checked={!periodo.hoje} onChange={() => setPeriodo((p) => ({ ...p, hoje: false }))} />
          <input
            type="date"
            min={hoje}
            value={periodo.inicioDia}
            onChange={(evento) => {
              const dia = evento.target.value || hoje;
              setPeriodo((p) => ({ ...p, hoje: false, inicioDia: dia, ultimoDia: somarDias(dia, DIAS_MAXIMOS) }));
            }}
            className="rounded border border-borda px-2 py-1"
            aria-label="Data de início"
          />
        </label>
      </fieldset>
      <label className="flex flex-col gap-1">
        <span className="text-xs text-suave">Último dia</span>
        <input
          type="date"
          min={inicioDia}
          max={maximo}
          value={periodo.ultimoDia}
          disabled={ocupado}
          onChange={(evento) => setPeriodo((p) => ({ ...p, ultimoDia: evento.target.value || maximo }))}
          className="rounded border border-borda px-2 py-1"
        />
      </label>
      <BolhaDeAjuda
        variante="inline"
        texto={
          <>
            <span className="block">A promoção dura até {DIAS_MAXIMOS} dias e o preço volta sozinho às 00:00 do dia seguinte ao último dia.</span>
            <span className="block">O Rise aplica no início em até 5 minutos.</span>
          </>
        }
      />
    </div>
  );
}

/**
 * A janela "Promocao" de um produto (spec secao 6), com as abas Loja e balcao | Mercado Livre. O lucro e o piso sao
 * contados aqui com as mesmas funcoes de `regras.js` que o servidor usa no `criarPromocao`; o Aplicar desabilitado diz o
 * motivo no `title`, e o servidor recusa igual. No ML cada anuncio marcado vira a SUA promocao (uma chamada por anuncio).
 */
export default function JanelaPromocao({ linha, aoFechar }) {
  const [dados, setDados] = useState(null);
  const [erroAoLer, setErroAoLer] = useState(null);
  const [aba, setAba] = useState("loja");
  const hoje = diaDeSP();
  const [periodo, setPeriodo] = useState({ hoje: true, inicioDia: hoje, ultimoDia: somarDias(hoje, DIAS_MAXIMOS) });
  const [precoLoja, setPrecoLoja] = useState("");
  const [percentualML, setPercentualML] = useState("");
  const [anunciosML, setAnunciosML] = useState({});
  const [alterado, setAlterado] = useState(false);
  const [perguntando, setPerguntando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erros, setErros] = useState([]);
  const [feito, setFeito] = useState(null);

  useEffect(() => {
    let vivo = true;
    lerParaPromocaoAcao(linha.id).then((resposta) => {
      if (!vivo) return;
      if (!resposta?.ok) {
        setErroAoLer(resposta?.erro ?? "Não consegui abrir a promoção deste produto.");
        return;
      }
      setDados(resposta);
      // Todos os anuncios marcados (pedido do dono): desmarcar e a excecao.
      setAnunciosML(Object.fromEntries(resposta.ml.anuncios.map((a) => [a.id, { marcado: !a.erro, preco: "" }])));
      // Abre na aba que pode aplicar: a Loja e balcao nao vale para kit, por exemplo.
      if (resposta.loja.motivo && resposta.ml.anuncios.some((a) => !a.erro)) setAba("ml");
    });
    return () => {
      vivo = false;
    };
  }, [linha.id]);

  const mexeu = (fazer) => (...args) => {
    setAlterado(true);
    setErros([]);
    fazer(...args);
  };

  // Algum anuncio ja agendado (Aplicar com parte recusada): fechar recarrega a lista para ele aparecer.
  const algumAgendado = Object.values(anunciosML).some((a) => a.agendado);
  const pedirFechar = () => {
    if (ocupado) return;
    if (alterado) setPerguntando(true);
    else aoFechar(algumAgendado);
  };

  useEffect(() => {
    function aoTeclar(evento) {
      if (evento.key === "Escape" && !perguntando && !feito) pedirFechar();
    }
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  });

  const inicio = periodo.hoje ? new Date() : inicioDoDia(periodo.inicioDia);
  const fim = fimDoUltimoDia(periodo.ultimoDia);

  // ---- Loja e balcao ----
  const loja = dados?.loja;
  const imposto = dados?.imposto;
  const pisoLoja = useMemo(() => {
    if (!loja) return null;
    const pisos = pisoLojaBalcao({ custo: loja.custo, taxasLI: loja.taxasLI, imposto });
    // So os lugares onde a promocao vai ser aplicada contam (a mesma escolha do criarPromocao).
    const aplicaveis = [loja.noBling ? pisos.balcao : undefined, loja.naLI ? pisos.li : undefined].filter((v) => v !== undefined);
    return aplicaveis.length && aplicaveis.every((v) => v !== null) ? Math.max(...aplicaveis) : null;
  }, [loja, imposto]);
  const valorLoja = lerPreco(precoLoja);
  const lucrosLoja = loja ? lucroLojaBalcao({ preco: valorLoja, custo: loja.custo, taxasLI: loja.taxasLI, imposto }) : { li: null, balcao: null };
  const lucrosLojaHoje = loja && loja.precoTabela > 0 ? lucroLojaBalcao({ preco: loja.precoTabela, custo: loja.custo, taxasLI: loja.taxasLI, imposto }) : { li: null, balcao: null };
  const motivoLoja = (() => {
    if (!loja) return "Carregando.";
    if (loja.motivo) return loja.motivo;
    if (valorLoja === null) return "Informe o preço da promoção.";
    if (!(loja.precoTabela > 0) || valorLoja >= loja.precoTabela) return `O preço da promoção precisa ficar abaixo de ${emDinheiro(loja.precoTabela ?? 0)}.`;
    const menor = [loja.naLI ? lucrosLoja.li : null, loja.noBling ? lucrosLoja.balcao : null].filter((v) => v !== null);
    const r = validarPromocao({ grupo: "LOJA_BALCAO", precoPromocional: valorLoja, precoAtual: loja.precoTabela, piso: pisoLoja, inicio, fim, lucroNoPreco: menor.length ? Math.min(...menor) : null });
    return r.ok ? null : `Não dá para aplicar: ${r.motivo}.`;
  })();

  // ---- Mercado Livre ----
  const contasML = useMemo(() => {
    const contas = {};
    for (const anuncio of dados?.ml.anuncios ?? []) {
      if (anuncio.erro || !anuncio.amostras) continue;
      const faixas = faixasDasAmostras(anuncio.amostras);
      contas[anuncio.id] = { faixas, piso: pisoML({ custo: anuncio.custo, taxas: faixas.taxas, frete: faixas.frete, imposto: dados.imposto, limite: anuncio.preco }) };
    }
    return contas;
  }, [dados]);
  const percentual = lerPreco(percentualML);
  const precoDoAnuncioML = (anuncio) => {
    const digitado = lerPreco(anuncioML(anuncio.id).preco);
    if (digitado !== null) return digitado;
    return percentual !== null && percentual > 0 ? centavos(anuncio.preco * (1 - percentual / 100)) : null;
  };
  const anuncioML = (id) => anunciosML[id] ?? { marcado: false, preco: "" };
  const linhasML = (dados?.ml.anuncios ?? []).map((anuncio) => {
    const preco = precoDoAnuncioML(anuncio);
    const conta = contasML[anuncio.id];
    const lucro = conta && preco !== null ? lucroML({ preco, custo: anuncio.custo, taxas: conta.faixas.taxas, frete: conta.faixas.frete, imposto: dados.imposto }) : null;
    const lucroHoje = conta && anuncio.preco > 0 ? lucroML({ preco: anuncio.preco, custo: anuncio.custo, taxas: conta.faixas.taxas, frete: conta.faixas.frete, imposto: dados.imposto }) : null;
    const validacao =
      anuncio.erro || preco === null
        ? null
        : validarPromocao({ grupo: "ML", precoPromocional: preco, precoAtual: anuncio.preco, piso: conta?.piso ?? null, inicio, fim, lucroNoPreco: lucro });
    const motivo = anuncio.erro ?? (preco === null ? "informe o preço da promoção" : validacao.ok ? null : validacao.motivo);
    const estado = anuncioML(anuncio.id);
    const convites = anuncio.convites.map((c) => {
      const precoC = precoDoConvite(c);
      const lucroC = conta && precoC !== null ? lucroML({ preco: precoC, custo: anuncio.custo, taxas: conta.faixas.taxas, frete: conta.faixas.frete, imposto: dados.imposto, mlBancaPercentual: c.mlBancaPercentual ?? 0 }) : null;
      const motivoC =
        anuncio.erro ??
        (estado.agendado ? "Este anúncio já tem promoção agendada." : null) ??
        c.motivo ??
        (precoC === null ? "O convite não traz preço." : null) ??
        (lucroC === null ? "Sem as taxas do anúncio para contar o lucro." : null) ??
        (lucroC < 0 ? "Dá prejuízo neste preço." : null);
      return { convite: c, preco: precoC, lucro: lucroC, motivo: motivoC };
    });
    return { anuncio, preco, lucro, lucroHoje, piso: conta?.piso ?? null, motivo, convites, marcado: estado.marcado && !anuncio.erro };
  });
  const marcadosML = linhasML.filter((l) => l.marcado);
  const motivoML = (() => {
    if (!dados) return "Carregando.";
    if (dados.ml.anuncios.length === 0) return "Este produto não tem anúncio publicado no Mercado Livre.";
    if (marcadosML.length === 0) return "Marque ao menos um anúncio.";
    const recusado = marcadosML.find((l) => l.motivo);
    return recusado ? `${recusado.anuncio.codigo}: ${recusado.motivo}.` : null;
  })();

  const motivo = aba === "loja" ? motivoLoja : motivoML;
  // Os links do anuncio no rodape, como no editor do ML: so na aba do ML e com um anuncio so (com varios, nao se saberia de qual).
  const mlbDoRodape = aba === "ml" && dados?.ml.anuncios.length === 1 && linkDoAnuncioML(dados.ml.anuncios[0].mlb) ? dados.ml.anuncios[0].mlb : null;

  async function entrar(l, c) {
    setOcupado(true);
    setErros([]);
    const resposta = await entrarNaCampanhaAcao(c.convite.id, [{ anuncioId: l.anuncio.id, preco: c.preco }]);
    setOcupado(false);
    const r = resposta?.ok ? resposta.resultados?.[0] : null;
    if (!r?.ok) return setErros([`${l.anuncio.codigo}: ${r?.erro ?? resposta?.erro ?? "não foi possível entrar na campanha."}`]);
    setAnunciosML((atual) => ({ ...atual, [l.anuncio.id]: { ...atual[l.anuncio.id], marcado: false, agendado: true } }));
    setFeito([`${l.anuncio.codigo}: ${c.convite.nome}, ${emDinheiro(c.preco)}${c.convite.fim ? ` até ${diaCurto(c.convite.fim)}` : ""}.`]);
  }

  async function aplicar() {
    setOcupado(true);
    setErros([]);
    const comum = { produtoId: linha.id, inicio: periodo.hoje ? null : inicio.toISOString(), fim: fim.toISOString() };
    if (aba === "loja") {
      const resposta = await criarPromocaoAcao({ ...comum, grupo: "LOJA_BALCAO", precoPromocional: valorLoja });
      setOcupado(false);
      if (!resposta?.ok) return setErros([resposta?.erro ?? "Não foi possível criar a promoção."]);
      return setFeito([`Loja e balcão: ${emDinheiro(valorLoja)} de ${periodo.hoje ? "hoje" : periodo.inicioDia.split("-").reverse().join("/")} até ${periodo.ultimoDia.split("-").reverse().join("/")}.`]);
    }
    const feitos = [];
    const falhas = [];
    for (const l of marcadosML) {
      const resposta = await criarPromocaoAcao({ ...comum, grupo: "ML", anuncioId: l.anuncio.id, precoPromocional: l.preco });
      if (resposta?.ok) {
        feitos.push(`${l.anuncio.codigo}: ${emDinheiro(l.preco)}.`);
        // Agendado sai da lista marcada: repetir o Aplicar so tenta o que falhou.
        setAnunciosML((atual) => ({ ...atual, [l.anuncio.id]: { ...atual[l.anuncio.id], marcado: false, agendado: true } }));
      } else falhas.push(`${l.anuncio.codigo}: ${resposta?.erro ?? "não foi possível criar a promoção."}`);
    }
    setOcupado(false);
    if (falhas.length) {
      setErros(feitos.length ? [...falhas, `Agendados: ${feitos.join(" ")}`] : falhas);
      return;
    }
    setFeito(feitos);
  }

  if (feito) {
    return <ConclusaoDoEnvio titulo="Promoção agendada" mensagem="O Rise aplica no início, em até 5 minutos." linhas={feito} aoFechar={() => aoFechar(true)} />;
  }

  const abaBotao = (id, rotulo) => (
    <button
      type="button"
      role="tab"
      aria-selected={aba === id}
      onClick={() => {
        setAba(id);
        setErros([]);
      }}
      className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-medium ${aba === id ? "border-acento text-texto" : "border-transparent text-suave hover:text-texto"}`}
    >
      {rotulo}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(pedirFechar)}>
      <section role="dialog" aria-modal="true" aria-labelledby="promocao-titulo" className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-lg border border-borda bg-superficie shadow-2xl">
        <header className="flex items-start justify-between gap-4 px-5 pt-4">
          <div className="min-w-0">
            <h2 id="promocao-titulo" className="font-semibold">
              Promoção
            </h2>
            <p className="truncate text-sm text-suave" title={linha.nome}>
              <span className="font-mono text-xs">{linha.sku}</span> {linha.nome}
            </p>
          </div>
          <button type="button" onClick={pedirFechar} aria-label="Fechar" className="rounded p-1 text-suave hover:bg-fundo hover:text-texto">
            <X size={18} />
          </button>
        </header>

        <div role="tablist" className="mt-3 flex border-b border-borda px-3">
          {abaBotao("loja", "Loja e balcão")}
          {abaBotao("ml", "Mercado Livre")}
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {erroAoLer ? (
            <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
              {erroAoLer}
            </p>
          ) : !dados ? (
            <p className="flex items-center gap-2 py-8 text-sm text-suave">
              <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Lendo preços e taxas…
            </p>
          ) : aba === "loja" ? (
            <div className="space-y-4">
              <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                <div>
                  <dt className="inline text-suave">Preço de tabela </dt>
                  <dd className="inline font-medium tabular-nums">{loja.precoTabela ? emDinheiro(loja.precoTabela) : "—"}</dd>
                </div>
                <div>
                  <dt className="inline text-suave">Custo </dt>
                  <dd className="inline font-medium tabular-nums">{loja.custo ? emDinheiro(loja.custo) : "—"}</dd>
                </div>
                {pisoLoja !== null && (
                  <div>
                    <dt className="inline text-suave">Piso </dt>
                    <dd className="inline font-medium tabular-nums">{emDinheiro(pisoLoja)}</dd>
                  </div>
                )}
              </dl>

              <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-sm">
                  <span className="text-xs text-suave">Preço da promoção</span>
                  <span className="flex items-center rounded border border-borda focus-within:border-acento">
                    <span className="pl-2 text-suave">R$</span>
                    <input
                      inputMode="decimal"
                      value={precoLoja}
                      disabled={ocupado || Boolean(loja.motivo)}
                      onChange={mexeu((evento) => setPrecoLoja(evento.target.value))}
                      className="w-28 rounded px-1.5 py-1.5 tabular-nums outline-none"
                      autoFocus
                    />
                  </span>
                </label>
                <div className="flex gap-1" role="group" aria-label="Atalhos de desconto">
                  {ATALHOS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      disabled={ocupado || Boolean(loja.motivo) || !(loja.precoTabela > 0)}
                      onClick={mexeu(() => setPrecoLoja(comoTexto(loja.precoTabela * (1 - p / 100))))}
                      className="rounded border border-borda px-2 py-1.5 text-sm tabular-nums hover:bg-fundo disabled:opacity-50"
                    >
                      {p}%
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={ocupado || Boolean(loja.motivo) || pisoLoja === null}
                    title={pisoLoja === null ? "Sem custo para calcular o piso." : `Lucro zero: ${emDinheiro(pisoLoja)}`}
                    onClick={mexeu(() => setPrecoLoja(comoTexto(pisoLoja)))}
                    className="rounded border border-borda px-2 py-1.5 text-sm hover:bg-fundo disabled:opacity-50"
                  >
                    no piso
                  </button>
                </div>
              </div>

              <p className="flex flex-wrap gap-x-5 text-sm">
                {loja.naLI && (
                  <span className="flex flex-col">
                    {valorLoja !== null ? <Lucro rotulo="Lucro na Loja Integrada" valor={lucrosLoja.li} /> : <span className="text-suave">Lucro na Loja Integrada</span>}
                    <LucroDeHoje valor={lucrosLojaHoje.li} />
                  </span>
                )}
                {loja.noBling && (
                  <span className="flex flex-col">
                    {valorLoja !== null ? <Lucro rotulo="Lucro no balcão" valor={lucrosLoja.balcao} /> : <span className="text-suave">Lucro no balcão</span>}
                    <LucroDeHoje valor={lucrosLojaHoje.balcao} />
                  </span>
                )}
              </p>

              <Periodo periodo={periodo} setPeriodo={mexeu(setPeriodo)} hoje={hoje} ocupado={ocupado} />
            </div>
          ) : (
            <div className="space-y-4">
              {dados.ml.anuncios.length === 0 ? (
                <p className="py-6 text-sm text-suave">Este produto não tem anúncio publicado no Mercado Livre.</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-end gap-3">
                    <label className="flex flex-col gap-1 text-sm">
                      <span className="text-xs text-suave">Desconto para todos</span>
                      <span className="flex items-center rounded border border-borda focus-within:border-acento">
                        <input
                          inputMode="decimal"
                          value={percentualML}
                          disabled={ocupado}
                          onChange={mexeu((evento) => {
                            setPercentualML(evento.target.value);
                            // O % vale para todos: apaga o preco digitado um a um.
                            setAnunciosML((atual) => Object.fromEntries(Object.entries(atual).map(([id, a]) => [id, { ...a, preco: "" }])));
                          })}
                          className="w-16 rounded px-1.5 py-1.5 text-right tabular-nums outline-none"
                        />
                        <span className="pr-2 text-suave">%</span>
                      </span>
                    </label>
                    <div className="flex gap-1" role="group" aria-label="Atalhos de desconto">
                      {ATALHOS.map((p) => (
                        <button
                          key={p}
                          type="button"
                          disabled={ocupado}
                          onClick={mexeu(() => {
                            setPercentualML(String(p));
                            setAnunciosML((atual) => Object.fromEntries(Object.entries(atual).map(([id, a]) => [id, { ...a, preco: "" }])));
                          })}
                          className="rounded border border-borda px-2 py-1.5 text-sm tabular-nums hover:bg-fundo disabled:opacity-50"
                        >
                          {p}%
                        </button>
                      ))}
                      <button
                        type="button"
                        disabled={ocupado}
                        title="Cada anúncio no próprio piso (lucro zero)"
                        onClick={mexeu(() => {
                          setPercentualML("");
                          setAnunciosML((atual) =>
                            Object.fromEntries(
                              Object.entries(atual).map(([id, a]) => {
                                const anuncio = dados.ml.anuncios.find((x) => x.id === id);
                                const piso = contasML[id]?.piso ?? null;
                                // No piso, mas nunca acima do maximo do ML (5% abaixo do preco do anuncio).
                                const teto = anuncio?.preco ? Math.floor(anuncio.preco * (1 - DESCONTO_MINIMO_ML) * 100) / 100 : null;
                                return [id, { ...a, preco: piso === null ? "" : comoTexto(teto !== null ? Math.min(piso, teto) : piso) }];
                              }),
                            ),
                          );
                        })}
                        className="rounded border border-borda px-2 py-1.5 text-sm hover:bg-fundo disabled:opacity-50"
                      >
                        no piso
                      </button>
                    </div>
                    <BolhaDeAjuda
                      variante="inline"
                      texto={
                        <>
                          <span className="block">Cada anúncio marcado ganha a sua promoção, com o desconto do vendedor.</span>
                          <span className="block">O ML exige o preço pelo menos 5% abaixo do preço do anúncio.</span>
                          <span className="block">O lucro já desconta a comissão, a tarifa e o frete do anúncio.</span>
                        </>
                      }
                    />
                  </div>

                  <div className="overflow-x-auto rounded-md border border-borda">
                    <table className="w-full text-sm">
                      <thead className="bg-fundo text-left text-xs text-suave">
                        <tr>
                          <th className="w-8 px-2 py-2" aria-label="Marcar" />
                          <th className="px-2 py-2 font-medium uppercase">Anúncio</th>
                          <th className="whitespace-nowrap px-2 py-2 text-right font-medium uppercase">Preço atual</th>
                          <th className="whitespace-nowrap px-2 py-2 font-medium uppercase">Promoção</th>
                          <th className="whitespace-nowrap px-2 py-2 text-right font-medium uppercase">Lucro no ML</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-borda">
                        {linhasML.map((l) => {
                          const { anuncio } = l;
                          const estado = anuncioML(anuncio.id);
                          return (
                            <Fragment key={anuncio.id}>
                            <tr className={anuncio.erro || estado.agendado ? "text-suave" : ""} title={anuncio.erro ?? undefined}>
                              <td className="px-2 py-2">
                                <input
                                  type="checkbox"
                                  checked={l.marcado}
                                  disabled={ocupado || Boolean(anuncio.erro) || estado.agendado}
                                  title={anuncio.erro ?? (estado.agendado ? "Promoção agendada." : undefined)}
                                  onChange={mexeu((evento) => setAnunciosML((atual) => ({ ...atual, [anuncio.id]: { ...estado, marcado: evento.target.checked } })))}
                                  aria-label={`Incluir ${anuncio.codigo}`}
                                />
                              </td>
                              <td className="px-2 py-2">
                                {/* Nome e campanha inteiros (pedido do dono em 04/12/2026: o nome cortado nao dizia qual anuncio nem qual promocao). */}
                                <span className="block font-medium">{anuncio.titulo}</span>
                                <span className="flex flex-wrap items-center gap-x-2 text-xs text-suave">
                                  <span className="font-mono">{anuncio.codigo}</span>
                                  {anuncio.mlb && <span className="font-mono">{anuncio.mlb}</span>}
                                  {anuncio.unidades !== 1 && <span>{anuncio.unidades ? `Kit de ${anuncio.unidades}` : "Kit"}</span>}
                                  {estado.agendado && <span className="text-emerald-800">agendada</span>}
                                </span>
                                {/* Com um anuncio so, os links moram no rodape (pedido do dono em 04/12/2026, igual ao editor do ML); com varios, cada linha leva os seus. */}
                                {dados.ml.anuncios.length > 1 && (
                                <span className="mt-1 flex gap-2">
                                  {linkDoAnuncioML(anuncio.mlb) && (
                                    <a href={linkDoAnuncioML(anuncio.mlb)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded border border-borda px-2 py-0.5 text-xs text-acento hover:bg-fundo">
                                      <ExternalLink size={12} aria-hidden="true" />
                                      Ver no ML
                                    </a>
                                  )}
                                  {linkDoPainelML(anuncio.mlb) && (
                                    <a href={linkDoPainelML(anuncio.mlb)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded border border-borda px-2 py-0.5 text-xs text-acento hover:bg-fundo">
                                      <LayoutList size={12} aria-hidden="true" />
                                      Painel do ML
                                    </a>
                                  )}
                                </span>
                                )}
                              </td>
                              <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{anuncio.preco ? emDinheiro(anuncio.preco) : "—"}</td>
                              <td className="px-2 py-2">
                                <span className={`flex w-28 items-center rounded border focus-within:border-acento ${l.marcado && l.motivo ? "border-red-400" : "border-borda"}`} title={l.marcado && l.motivo ? l.motivo : undefined}>
                                  <span className="pl-2 text-suave">R$</span>
                                  <input
                                    inputMode="decimal"
                                    value={estado.preco !== "" ? estado.preco : comoTexto(l.preco)}
                                    disabled={ocupado || Boolean(anuncio.erro) || estado.agendado}
                                    onChange={mexeu((evento) => setAnunciosML((atual) => ({ ...atual, [anuncio.id]: { ...estado, preco: evento.target.value } })))}
                                    className="w-full rounded px-1.5 py-1 tabular-nums outline-none"
                                    aria-label={`Preço da promoção de ${anuncio.codigo}`}
                                  />
                                </span>
                              </td>
                              <td className="whitespace-nowrap px-2 py-2 text-right">
                                <span className="flex flex-col items-end">
                                  {l.lucro !== null ? <Lucro rotulo="" valor={l.lucro} /> : <span className="text-suave">—</span>}
                                  <LucroDeHoje valor={l.lucroHoje} />
                                </span>
                              </td>
                            </tr>
                            {/* Uma linha por campanha do ML (pedido do dono em 04/12/2026): o preco do convite, o lucro ja com o que o ML banca e o Entrar, sem ir ao painel. */}
                            {l.convites.map((c) => (
                              <tr key={c.convite.id ?? c.convite.nome} className="bg-sky-50/40 text-xs">
                                <td />
                                <td className="px-2 py-1.5">
                                  <span className="flex items-center gap-1 text-sky-800">
                                    <Mail size={12} aria-hidden="true" className="shrink-0" />
                                    <span>
                                      {c.convite.nome}
                                      {c.convite.mlBancaPercentual ? <span className="text-suave"> · ML banca {c.convite.mlBancaPercentual}%</span> : null}
                                      {c.convite.fim ? <span className="text-suave"> · até {diaCurto(c.convite.fim)}</span> : null}
                                    </span>
                                  </span>
                                </td>
                                <td />
                                <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">{c.preco !== null ? emDinheiro(c.preco) : "—"}</td>
                                <td className="px-2 py-1.5">
                                  <span className="flex items-center justify-end gap-2">
                                    {c.lucro !== null ? <Lucro rotulo="" valor={c.lucro} /> : <span className="text-suave">—</span>}
                                    <button
                                      type="button"
                                      onClick={() => entrar(l, c)}
                                      disabled={ocupado || Boolean(c.motivo)}
                                      title={c.motivo ?? `Entra nesta campanha com ${c.preco !== null ? emDinheiro(c.preco) : ""}; o Rise envia ao ML em até 5 minutos.`}
                                      className="rounded border border-acento px-2 py-0.5 font-medium text-acento hover:bg-acento hover:text-white disabled:cursor-not-allowed disabled:border-borda disabled:text-suave disabled:hover:bg-transparent"
                                    >
                                      Entrar
                                    </button>
                                  </span>
                                </td>
                              </tr>
                            ))}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <Periodo periodo={periodo} setPeriodo={mexeu(setPeriodo)} hoje={hoje} ocupado={ocupado} />
                </>
              )}
            </div>
          )}

          {erros.length > 0 && (
            <ul className="mt-4 space-y-1 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
              {erros.map((erro) => (
                <li key={erro}>{erro}</li>
              ))}
            </ul>
          )}
        </div>

        <footer className="flex items-center justify-end gap-3 border-t border-borda px-5 py-3">
          {mlbDoRodape && (
            <span className="flex shrink-0 gap-3 text-sm">
              <a href={linkDoPainelML(mlbDoRodape)} target="_blank" rel="noreferrer" title={`Abre ${mlbDoRodape} na lista de anúncios do painel do Mercado Livre`} className={CLASSE_DO_LINK}>
                Abrir no painel do ML <ExternalLink size={14} aria-hidden="true" />
              </a>
              <a href={linkDoAnuncioML(mlbDoRodape)} target="_blank" rel="noreferrer" title={`Abre a página do anúncio ${mlbDoRodape} no Mercado Livre`} className={CLASSE_DO_LINK}>
                Abrir no ML <ExternalLink size={14} aria-hidden="true" />
              </a>
            </span>
          )}
          {motivo && dados ? <span className="mr-auto truncate text-sm text-suave" title={motivo}>{motivo}</span> : <span className="mr-auto" />}
          <button type="button" onClick={pedirFechar} disabled={ocupado} className="rounded-md border border-borda px-3 py-2 text-sm hover:bg-fundo disabled:opacity-50">
            Cancelar
          </button>
          <button
            type="button"
            onClick={aplicar}
            disabled={ocupado || Boolean(motivo)}
            title={motivo ?? undefined}
            className="inline-flex items-center gap-1.5 rounded-md bg-acento px-4 py-2 text-sm font-semibold text-white transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {ocupado && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
            Aplicar
          </button>
        </footer>
      </section>

      {perguntando && (
        <Pergunta titulo="Sair sem salvar?" confirmar="Sair sem salvar" recuar="Continuar editando" destrutiva aoConfirmar={() => aoFechar(algumAgendado)} aoRecuar={() => setPerguntando(false)}>
          A promoção ainda não foi aplicada.
        </Pergunta>
      )}
    </div>
  );
}
