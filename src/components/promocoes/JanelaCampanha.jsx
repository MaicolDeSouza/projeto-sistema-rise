"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, Search, X } from "lucide-react";

import { entrarNaCampanhaAcao, lerCampanhaAcao, lerTaxasDaCampanhaAcao } from "@/app/canais-de-venda/promocoes/acoes";
import Pergunta from "@/components/compras/Pergunta";
import { diaDaPromocao } from "@/components/promocoes/datas";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import CabecalhoOrdenavel from "@/components/ui/CabecalhoOrdenavel";
import ConclusaoDoEnvio from "@/components/ui/ConclusaoDoEnvio";
import { emDinheiro } from "@/lib/dinheiro";
import { propsDoFundo } from "@/lib/fundoDaJanela";
import { faixasDasAmostras, lucroML } from "@/lib/promocoes/regras";

const centavos = (valor) => Math.round((Number(valor) + Number.EPSILON) * 100) / 100;
const lerPreco = (texto) => {
  const limpo = String(texto ?? "").trim().replace(/\./g, (m, i, s) => (s.includes(",") ? "" : m)).replace(",", ".");
  const valor = Number(limpo);
  return limpo !== "" && Number.isFinite(valor) ? valor : null;
};
/// Anuncios por pagina: as taxas sao lidas no ML so dos da pagina aberta (Opcao 1 do dono em 04/12/2026).
const POR_PAGINA = 10;
const semAcento = (texto) => String(texto ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const comoTexto = (valor) => (valor === null || valor === undefined ? "" : centavos(valor).toFixed(2).replace(".", ","));

/** O preco de partida: o que o ML sugere; no DEAL, que so da a faixa, o maximo (o menor desconto). */
const precoInicial = (a) => a.precoSugerido ?? a.precoMaximo ?? a.precoMinimo ?? null;

/** Cada ordem comeca em crescente e o terceiro clique tira a ordem (o mesmo ciclo dos cabecalhos da URL). */
function proximaOrdem(atual, campo) {
  if (atual.campo !== campo) return { campo, direcao: "asc" };
  if (atual.direcao === "asc") return { campo, direcao: "desc" };
  return { campo: null, direcao: "asc" };
}

/**
 * A janela de uma campanha do ML (spec secao 6, aba Campanhas do ML): os anuncios candidatos com o preco que o ML sugere, o
 * lucro nesse preco (com o que o ML banca) e uma caixa por anuncio. O que daria prejuizo, ou esta fora da regra, vem
 * desmarcado e desabilitado com o motivo no `title`. As contas sao as de `regras.js`, as mesmas que o `entrarNaCampanha`
 * refaz no servidor: a caixa desabilitada nunca e a unica defesa.
 */
export default function JanelaCampanha({ campanha, aoFechar }) {
  const [dados, setDados] = useState(null);
  const [erroAoLer, setErroAoLer] = useState(null);
  const [estados, setEstados] = useState({});
  const [ordem, setOrdem] = useState({ campo: null, direcao: "asc" });
  const [alterado, setAlterado] = useState(false);
  const [perguntando, setPerguntando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erros, setErros] = useState([]);
  const [feito, setFeito] = useState(null);
  const [taxas, setTaxas] = useState({});
  const [pagina, setPagina] = useState(1);
  const [busca, setBusca] = useState("");

  useEffect(() => {
    let vivo = true;
    lerCampanhaAcao(campanha.id).then((resposta) => {
      if (!vivo) return;
      if (!resposta?.ok) return setErroAoLer(resposta?.erro ?? "Não consegui abrir a campanha.");
      setDados(resposta);
      // Todos marcados: desmarcar e a excecao. Os que nao podem entrar ficam desmarcados pela conta abaixo.
      setEstados(Object.fromEntries(resposta.anuncios.map((a) => [a.anuncioId, { marcado: true, preco: comoTexto(precoInicial(a)), feito: false }])));
    });
    return () => {
      vivo = false;
    };
  }, [campanha.id]);

  const mexeu = (fazer) => (...args) => {
    setAlterado(true);
    setErros([]);
    fazer(...args);
  };
  const algumFeito = Object.values(estados).some((e) => e.feito);
  const pedirFechar = () => {
    if (ocupado) return;
    if (alterado && !algumFeito) setPerguntando(true);
    else aoFechar(algumFeito);
  };

  useEffect(() => {
    function aoTeclar(evento) {
      if (evento.key === "Escape" && !perguntando && !feito) pedirFechar();
    }
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  });

  const linhas = useMemo(() => {
    const lista = (dados?.anuncios ?? []).map((a) => {
      const estado = estados[a.anuncioId] ?? { marcado: false, preco: "", feito: false };
      const preco = lerPreco(estado.preco);
      const lida = taxas[a.anuncioId];
      const erro = a.erro ?? lida?.erro ?? null;
      const calculando = !erro && !lida;
      const faixas = lida?.amostras ? faixasDasAmostras(lida.amostras) : null;
      const lucro = faixas && preco !== null ? lucroML({ preco, custo: lida.custo, taxas: faixas.taxas, frete: faixas.frete, imposto: dados.imposto, mlBancaPercentual: a.mlBancaPercentual }) : null;
      let motivo = null;
      if (erro) motivo = erro;
      else if (calculando) motivo = "Calculando o lucro…";
      else if (preco === null) motivo = "Informe o preço na campanha.";
      else if ((a.precoMinimo !== null && preco < a.precoMinimo) || (a.precoMaximo !== null && preco > a.precoMaximo)) {
        motivo = `Preço fora da faixa do convite (${emDinheiro(a.precoMinimo ?? 0)} a ${emDinheiro(a.precoMaximo ?? preco)}).`;
      } else if (lucro === null) motivo = "Sem custo para conferir o lucro.";
      else if (lucro < 0) motivo = `Prejuízo de ${emDinheiro(Math.abs(lucro))} no ML.`;
      const travado = a.precoMinimo === null && a.precoMaximo === null && a.precoSugerido !== null;
      return { a, erro, calculando, estado, travado, preco, lucro, motivo, marcado: estado.marcado && !motivo && !estado.feito };
    });
    const chave = {
      anuncio: (l) => `${l.a.sku} ${String(l.a.unidades ?? 999).padStart(4, "0")} ${l.a.codigo}`,
      preco: (l) => l.a.preco ?? 0,
      campanha: (l) => l.preco ?? 0,
      lucro: (l) => l.lucro ?? -Infinity,
    }[ordem.campo];
    if (chave) {
      const sinal = ordem.direcao === "desc" ? -1 : 1;
      lista.sort((x, y) => (chave(x) < chave(y) ? -1 : chave(x) > chave(y) ? 1 : 0) * sinal);
    }
    return lista;
  }, [dados, estados, ordem, taxas]);

  // Busca por codigo, MLB ou titulo, e a pagina de 10. Trocar a busca volta a pagina 1.
  const palavras = semAcento(busca).split(/\s+/).filter(Boolean);
  const filtradas = palavras.length ? linhas.filter((l) => palavras.every((p) => semAcento(`${l.a.codigo} ${l.a.mlb} ${l.a.titulo}`).includes(p))) : linhas;
  const totalPaginas = Math.max(1, Math.ceil(filtradas.length / POR_PAGINA));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const daPagina = filtradas.slice((paginaAtual - 1) * POR_PAGINA, paginaAtual * POR_PAGINA);
  const chaveDoPedido = daPagina
    .filter((l) => l.calculando)
    .map((l) => l.a.anuncioId)
    .join(",");

  // As taxas da pagina aberta, uma leitura por pagina; o que ja foi lido fica guardado ao voltar.
  useEffect(() => {
    if (!chaveDoPedido) return undefined;
    let vivo = true;
    const ids = chaveDoPedido.split(",");
    lerTaxasDaCampanhaAcao(campanha.id, ids).then((resposta) => {
      if (!vivo) return;
      const lidas = resposta?.ok ? resposta.taxas : Object.fromEntries(ids.map((id) => [id, { erro: resposta?.erro ?? "Não consegui ler as taxas do Mercado Livre." }]));
      setTaxas((atual) => ({ ...atual, ...lidas }));
    });
    return () => {
      vivo = false;
    };
  }, [campanha.id, chaveDoPedido]);

  const marcadas = linhas.filter((l) => l.marcado);
  const podem = linhas.filter((l) => !l.motivo && !l.estado.feito);
  const motivoDoBotao = !dados ? "Carregando." : marcadas.length === 0 ? "Marque ao menos um anúncio." : null;

  function marcarTodos(valor) {
    setAlterado(true);
    setEstados((atual) => Object.fromEntries(Object.entries(atual).map(([id, e]) => [id, { ...e, marcado: valor }])));
  }

  async function entrar() {
    setOcupado(true);
    setErros([]);
    const resposta = await entrarNaCampanhaAcao(
      campanha.id,
      marcadas.map((l) => ({ anuncioId: l.a.anuncioId, preco: l.preco })),
    );
    setOcupado(false);
    if (!resposta?.ok) return setErros([resposta?.erro ?? "Não foi possível entrar na campanha."]);
    const falhas = [];
    const entraram = [];
    const idsFeitos = [];
    for (const r of resposta.resultados) {
      const l = marcadas.find((x) => x.a.anuncioId === r.anuncioId);
      const nome = l?.a.codigo ?? r.anuncioId;
      if (r.ok) {
        entraram.push(`${nome}: ${emDinheiro(l?.preco ?? 0)}.`);
        idsFeitos.push(r.anuncioId);
      } else falhas.push(`${nome}: ${r.erro ?? "não foi possível entrar."}`);
    }
    // O que entrou sai da lista marcada: repetir o clique so tenta o que falhou.
    setEstados((atual) => Object.fromEntries(Object.entries(atual).map(([id, e]) => [id, idsFeitos.includes(id) ? { ...e, marcado: false, feito: true } : e])));
    if (falhas.length) return setErros(entraram.length ? [...falhas, `Agendados: ${entraram.join(" ")}`] : falhas);
    setFeito(entraram);
  }

  if (feito) return <ConclusaoDoEnvio titulo="Entrou na campanha" mensagem="O Rise envia ao ML em até 5 minutos." linhas={feito} aoFechar={() => aoFechar(true)} />;

  const cabecalho = (campo, rotulo, className) => (
    <CabecalhoOrdenavel campo={campo} rotulo={rotulo} ordenar={ordem.campo} direcao={ordem.direcao} className={className} aoClicar={(escolhido) => setOrdem((atual) => proximaOrdem(atual, escolhido))} />
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(pedirFechar)}>
      <section role="dialog" aria-modal="true" aria-labelledby="campanha-titulo" className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-lg border border-borda bg-superficie shadow-2xl">
        <header className="flex items-start justify-between gap-4 px-5 pt-4">
          <div className="min-w-0">
            <h2 id="campanha-titulo" className="font-semibold text-balance">
              {campanha.nome}
            </h2>
            <p className="flex items-center gap-1.5 text-sm text-suave">
              <span>
                {campanha.fim ? `${campanha.inicio ? `${diaDaPromocao(campanha.inicio)} a ` : "até "}${diaDaPromocao(campanha.fim)}` : "sem data de fim"}
              </span>
              <BolhaDeAjuda
                variante="inline"
                texto={
                  <>
                    <span className="block">Cada anúncio marcado ganha a sua promoção, no preço da campanha.</span>
                    <span className="block">Os que dariam prejuízo (já contando o que o ML banca) ou estão fora da regra do ML vêm desmarcados.</span>
                  </>
                }
              />
            </p>
          </div>
          <button type="button" onClick={pedirFechar} aria-label="Fechar" className="rounded p-1 text-suave hover:bg-fundo hover:text-texto">
            <X size={18} />
          </button>
        </header>

        <div className="mt-3 flex-1 overflow-y-auto border-t border-borda px-5 py-4">
          {erroAoLer ? (
            <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
              {erroAoLer}
            </p>
          ) : !dados ? (
            <p className="flex items-center gap-2 py-8 text-sm text-suave">
              <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Lendo preços e taxas…
            </p>
          ) : linhas.length === 0 ? (
            <p className="py-8 text-center text-sm text-suave">Nenhum anúncio do Rise pode entrar nesta campanha.</p>
          ) : (
            <>
              <div className="mb-3 flex items-center justify-between gap-3">
                <label className="flex w-72 items-center gap-2 rounded-md border border-borda px-2 py-1.5 text-sm focus-within:border-acento">
                  <Search size={14} className="text-suave" aria-hidden="true" />
                  <input
                    value={busca}
                    onChange={(evento) => {
                      setBusca(evento.target.value);
                      setPagina(1);
                    }}
                    placeholder="Buscar por código, MLB ou nome"
                    className="w-full bg-transparent outline-none"
                    aria-label="Buscar anúncio"
                  />
                </label>
                <span className="flex items-center gap-1 text-sm text-suave tabular-nums">
                  <span>
                    {filtradas.length === 0 ? 0 : (paginaAtual - 1) * POR_PAGINA + 1}–{Math.min(paginaAtual * POR_PAGINA, filtradas.length)} de {filtradas.length}
                  </span>
                  <button type="button" onClick={() => setPagina(paginaAtual - 1)} disabled={paginaAtual <= 1} aria-label="Página anterior" className="rounded p-1 hover:bg-fundo disabled:opacity-40">
                    <ChevronLeft size={16} />
                  </button>
                  <button type="button" onClick={() => setPagina(paginaAtual + 1)} disabled={paginaAtual >= totalPaginas} aria-label="Próxima página" className="rounded p-1 hover:bg-fundo disabled:opacity-40">
                    <ChevronRight size={16} />
                  </button>
                </span>
              </div>
            <div className="overflow-x-auto rounded-md border border-borda">
              <table className="w-full text-sm">
                <thead className="bg-fundo text-left text-xs text-suave">
                  <tr>
                    <th className="w-8 px-2 py-2">
                      <input
                        type="checkbox"
                        aria-label="Marcar todos"
                        title="Marcar ou desmarcar todos"
                        checked={podem.length > 0 && podem.every((l) => l.estado.marcado)}
                        disabled={ocupado || podem.length === 0}
                        onChange={(evento) => marcarTodos(evento.target.checked)}
                      />
                    </th>
                    {cabecalho("anuncio", "Anúncio", "w-full")}
                    {cabecalho("preco", "Preço atual", "whitespace-nowrap text-right")}
                    {cabecalho("campanha", "Na campanha", "whitespace-nowrap")}
                    {cabecalho("lucro", "Lucro no ML", "whitespace-nowrap text-right")}
                  </tr>
                </thead>
                <tbody className="divide-y divide-borda">
                  {daPagina.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-2 py-6 text-center text-suave">
                        Nenhum anúncio com esta busca.
                      </td>
                    </tr>
                  )}
                  {daPagina.map((l) => {
                    const { a, estado } = l;
                    const bloqueada = Boolean(l.motivo) || estado.feito;
                    return (
                      <tr key={a.anuncioId} className={bloqueada ? "text-suave" : ""}>
                        <td className="px-2 py-2">
                          <input
                            type="checkbox"
                            checked={l.marcado}
                            disabled={ocupado || bloqueada}
                            title={estado.feito ? "Já entrou na campanha." : (l.motivo ?? undefined)}
                            onChange={mexeu((evento) => setEstados((atual) => ({ ...atual, [a.anuncioId]: { ...estado, marcado: evento.target.checked } })))}
                            aria-label={`Incluir ${a.codigo}`}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <span className="block">{a.titulo}</span>
                          <span className="flex items-center gap-2 text-xs text-suave">
                            <span className="font-mono">{a.codigo}</span>
                            {a.unidades !== 1 && <span>{a.unidades ? `Kit de ${a.unidades}` : "Kit"}</span>}
                            {a.mlBancaPercentual > 0 && <span className="text-sky-800">ML banca {a.mlBancaPercentual}%</span>}
                            {estado.feito && <span className="text-emerald-800">agendada</span>}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{a.preco ? emDinheiro(a.preco) : "—"}</td>
                        <td className="px-2 py-2">
                          <span
                            className={`flex w-28 items-center rounded border focus-within:border-acento ${estado.marcado && l.motivo && !l.erro && !l.calculando ? "border-red-400" : "border-borda"}`}
                            title={l.travado ? "Este convite só aceita o preço sugerido pelo ML." : a.precoMinimo !== null || a.precoMaximo !== null ? `Faixa do convite: ${emDinheiro(a.precoMinimo ?? 0)} a ${emDinheiro(a.precoMaximo ?? 0)}` : undefined}
                          >
                            <span className="pl-2 text-suave">R$</span>
                            <input
                              inputMode="decimal"
                              value={estado.preco}
                              disabled={ocupado || Boolean(l.erro) || estado.feito || l.travado}
                              onChange={mexeu((evento) => setEstados((atual) => ({ ...atual, [a.anuncioId]: { ...estado, preco: evento.target.value } })))}
                              className="w-full rounded bg-transparent px-1.5 py-1 tabular-nums outline-none"
                              aria-label={`Preço na campanha de ${a.codigo}`}
                            />
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-right">
                          {l.calculando ? (
                            <Loader2 size={14} className="ml-auto animate-spin text-suave" aria-label="Calculando o lucro" />
                          ) : l.lucro !== null ? (
                            <span className={`font-medium tabular-nums ${l.lucro < 0 ? "text-red-700" : "text-emerald-800"}`}>{emDinheiro(l.lucro)}</span>
                          ) : (
                            <span className="text-suave">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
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
          {dados && linhas.length > 0 && (
            <span className="mr-auto text-sm text-suave tabular-nums">
              {marcadas.length} {marcadas.length === 1 ? "marcado" : "marcados"} de {linhas.length}
            </span>
          )}
          <button type="button" onClick={pedirFechar} disabled={ocupado} className="rounded-md border border-borda px-3 py-2 text-sm hover:bg-fundo disabled:opacity-50">
            {algumFeito ? "Fechar" : "Cancelar"}
          </button>
          <button
            type="button"
            onClick={entrar}
            disabled={ocupado || Boolean(motivoDoBotao)}
            title={motivoDoBotao ?? undefined}
            className="inline-flex items-center gap-1.5 rounded-md bg-acento px-4 py-2 text-sm font-semibold text-white transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {ocupado && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
            Entrar com os marcados
          </button>
        </footer>
      </section>

      {perguntando && (
        <Pergunta titulo="Sair sem salvar?" confirmar="Sair sem salvar" recuar="Continuar editando" destrutiva aoConfirmar={() => aoFechar(false)} aoRecuar={() => setPerguntando(false)}>
          Nenhum anúncio entrou na campanha ainda.
        </Pergunta>
      )}
    </div>
  );
}
