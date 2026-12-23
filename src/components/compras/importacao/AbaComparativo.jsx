"use client";

import { Fragment, useMemo, useState, useTransition } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, FileSpreadsheet, FileText } from "lucide-react";

import { tirarItensDoPedidoAcao } from "@/app/compras/importacao/acoes";
import Pergunta from "@/components/compras/Pergunta";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { concorrentesMaisBaratos, contraOEstudo } from "@/lib/importacao/fornecedoresDoItem";
import { margemSemImposto } from "@/lib/margem";
import { numeroDoPedido } from "@/lib/compras/regras";
import { emDinheiro, formatoDeMoeda } from "@/lib/dinheiro";
import { despesasPorNatureza, volumesDosItens } from "@/lib/importacao/automaticos";
import { emMultiplicador, menorPorRegime, REGIMES } from "@/lib/importacao/comparativo";
import { resultadoDaImportacao } from "@/lib/importacao/resultadoDaImportacao";
import { NOME_DO_CENARIO } from "@/lib/importacao/formulario";
import { formatarNcm } from "@/lib/importacao/numeros";
import { BotaoCadastrarNcms, FotoDoItem, NomeNoRise } from "./AbaItens";

const TIPOS = ["AEREO", "MARITIMO", "COURIER"];
const dolar = formatoDeMoeda({ currency: "USD" });
const botaoDeIcone = "inline-flex items-center gap-1.5 rounded-md border border-borda px-2.5 py-1.5 text-sm hover:bg-fundo disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent";
// Abaixo de 1%, duas casas (Opcao 2 do dono, 06/12/2026): o TMC2208 ocupa 0,026% do volume e aparecia "0%", como se nao
// tivesse medida.
const porcento = (n) => `${(n * 100).toLocaleString("pt-BR", { maximumFractionDigits: Math.abs(n) < 0.01 ? 2 : Math.abs(n) < 0.1 ? 1 : 0 })}%`;
const numeroCurto = (n) => Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
// O numero refeito pela simulacao (sem os itens marcados): ambar, com o da carga inteira no title.
const RECALCULADO = "font-medium text-amber-700";
// Campos que se complementam ficam dentro de uma faixa (padrao do dono, 05/12/2026): o custo por peca do cenario de
// referencia e o "x" dele (custo / preco pago) viram um par de colunas vizinhas, com fundo e borda nos dois lados.
const PAR_ESQUERDA = "border-l border-borda bg-fundo/60";
const PAR_DIREITA = "border-r border-borda bg-fundo/60 pr-3";
const AJUDA_CUSTO_POR_PECA =
  "Custo de cada peça já na loja, no regime escolhido acima. Soma o preço do fornecedor, a parte do frete e do seguro, os impostos da importação e as despesas (armazenagem, despachante, consultoria, transporte até a loja), dividido pela quantidade. No Lucro Presumido e no Real já descontados os créditos de impostos que o regime aproveita. Não inclui o frete até o cliente nem as taxas de venda.";

function Exportar({ estudoId, alterado }) {
  const motivo = "Salve antes de exportar.";
  const botoes = [
    { caminho: "pdf", rotulo: "PDF", Icone: FileText },
    { caminho: "excel", rotulo: "Excel", Icone: FileSpreadsheet },
  ];
  return (
    <div className="flex items-center gap-2">
      {botoes.map(({ caminho, rotulo, Icone }) =>
        alterado ? (
          <button key={caminho} type="button" disabled title={motivo} className={botaoDeIcone}>
            <Icone size={15} aria-hidden="true" /> {rotulo}
          </button>
        ) : (
          <a key={caminho} href={`/compras/importacao/${estudoId}/${caminho}`} target={caminho === "pdf" ? "_blank" : undefined} rel="noreferrer" className={botaoDeIcone}>
            <Icone size={15} aria-hidden="true" /> {rotulo}
          </a>
        ),
      )}
    </div>
  );
}

/** Do que e feito o total de um cenario num regime: mercadoria, frete e seguro, impostos e despesas (fracoes do total). */
function composicao(r, regime) {
  const total = r.totais[regime];
  if (!(total > 0)) return null;
  const despesas = r.totais.acessorias + r.totais.outras;
  const impostos = total - r.totais.mercadoria - r.totais.freteSeguro - despesas;
  return { mercadoria: r.totais.mercadoria / total, frete: r.totais.freteSeguro / total, impostos: impostos / total, despesas: despesas / total };
}

const comDuasCasas = (n) => `${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
// Fundo claro: os tons escuros da mesma regra da bolha (verde a partir de 60%, ambar de 30% a 60%).
const corDoLucro = (markup) => (markup === null ? "" : markup >= 60 ? "text-emerald-700" : markup >= 30 ? "text-amber-700" : "text-red-600");

/** Um numero da faixa; na simulacao, o da carga inteira -> o que fica (em ambar, como as linhas refeitas). */
function AntesDepois({ antes, depois, formatar, className = "" }) {
  if (depois === undefined) return <span className={`tabular-nums ${className}`}>{formatar(antes)}</span>;
  return (
    <span className="tabular-nums">
      {formatar(antes)} → <span className={`${RECALCULADO} ${className}`}>{formatar(depois)}</span>
    </span>
  );
}

/**
 * "Se fechar esta importacao" (Opcao 1 do dono, 06/12/2026): faturamento, custo, lucro e % de vender tudo pelo preco de
 * hoje, no cenario do ranking e no regime escolhido. Na simulacao mostra a carga inteira -> o que fica.
 */
function SeFecharAImportacao({ cenario, regimeRotulo, antes, depois }) {
  const atual = depois ?? antes;
  const semVenda = atual.fora.filter((f) => f.motivo === "sem-venda");
  const semCusto = atual.fora.filter((f) => f.motivo === "sem-custo");
  const dinheiro = (v) => emDinheiro(v);
  const pct = (m) => (m === null ? "—" : comDuasCasas(m));
  const d = (campo) => (depois ? depois[campo] : undefined);
  const listaDeFora = (lista) => (
    <>
      {lista.map((f) => (
        <span key={f.id} className="block">
          {f.descricao || "Sem descrição"}
        </span>
      ))}
    </>
  );
  return (
    <div className="mb-2 rounded-md border border-borda bg-fundo/60 px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1.5 font-medium">
          Se fechar esta importação · {cenario} · {regimeRotulo}
          <BolhaDeAjuda
            variante="inline"
            texto={
              <>
                <span className="block">Faturamento: quantidade × fator × o preço de venda de hoje no Rise.</span>
                <span className="block">Custo: a soma do “Pesa no total” (com frete, impostos e despesas).</span>
                <span className="block">Margem: o lucro dividido pelo faturamento.</span>
                <span className="block">Não desconta comissão, frete até o cliente nem imposto da venda.</span>
              </>
            }
          />
        </span>
        {atual.contados === 0 ? (
          <span className="text-suave">Nenhum item com preço de venda.</span>
        ) : (
          <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span>
              Faturamento <AntesDepois antes={antes.faturamento} depois={d("faturamento")} formatar={dinheiro} />
            </span>
            <span className="text-suave">·</span>
            <span>
              Custo <AntesDepois antes={antes.custo} depois={d("custo")} formatar={dinheiro} />
            </span>
            <span className="text-suave">·</span>
            <span>
              Lucro <AntesDepois antes={antes.lucro} depois={d("lucro")} formatar={dinheiro} className="font-semibold" />
            </span>
            <span className="text-suave">·</span>
            {/* O % leva a cor do lucro nos dois lados (o ambar do refeito brigaria com ela). */}
            <span className="font-semibold tabular-nums">
              <span className={corDoLucro(antes.markup)}>{pct(antes.markup)}</span>
              {depois && (
                <>
                  {" → "}
                  <span className={corDoLucro(depois.markup)}>{pct(depois.markup)}</span>
                </>
              )}
            </span>
          </span>
        )}
      </div>
      {(semVenda.length > 0 || semCusto.length > 0) && (
        <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-suave">
          {semVenda.length > 0 && (
            <span className="inline-flex items-center gap-1">
              {semVenda.length === 1 ? "1 item sem preço de venda fica" : `${semVenda.length} itens sem preço de venda ficam`} fora da conta
              <BolhaDeAjuda variante="inline" texto={listaDeFora(semVenda)} />
            </span>
          )}
          {semCusto.length > 0 && (
            <span className="inline-flex items-center gap-1">
              {semCusto.length === 1 ? "1 item sem custo calculado fica" : `${semCusto.length} itens sem custo calculado ficam`} fora da conta
              <BolhaDeAjuda variante="inline" texto={listaDeFora(semCusto)} />
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** Cabecalho que ordena: nada -> maior primeiro -> menor primeiro -> nada (o ranking quer o maior em cima). */
function Ordenavel({ coluna, ordem, aoOrdenar, children, className = "" }) {
  const ativa = ordem?.coluna === coluna;
  const Icone = !ativa ? ArrowUpDown : ordem.direcao === "desc" ? ArrowDown : ArrowUp;
  return (
    <th className={`py-2 pl-3 text-right font-medium ${className}`} aria-sort={ativa ? (ordem.direcao === "desc" ? "descending" : "ascending") : "none"}>
      <button type="button" onClick={() => aoOrdenar(coluna)} className={`inline-flex items-center gap-1 uppercase hover:text-texto ${ativa ? "text-texto" : ""}`}>
        {children}
        <Icone size={12} aria-hidden="true" className={ativa ? "" : "opacity-40"} />
      </button>
    </th>
  );
}

const TEXTO_DO_ESTOQUE = {
  "em-estoque": (f) => (f.quantidade ? `em estoque (${f.quantidade})` : "em estoque"),
  "sem-estoque": () => "sem estoque",
  "a-chegar": (f) => `a chegar (${f.aChegar})`,
  "fora-da-coleta": () => "fora da lista",
  "nao-informado": () => "estoque não informado",
};
// Fundo escuro da bolha: os tons claros.
const COR_DO_ESTOQUE = { "em-estoque": "text-emerald-300", "sem-estoque": "text-red-300", "a-chegar": "text-amber-300", "fora-da-coleta": "text-red-300", "nao-informado": "text-slate-400" };

/** A margem (lucro / venda, sem o imposto da venda) de vender a `venda` pagando `custo`, com a cor da bolha: verde a partir de 60%. */
function LucroNaBolha({ venda, custo, className = "" }) {
  const markup = margemSemImposto(venda, custo);
  if (markup === null) return <span className={className} />;
  const cor = markup >= 60 ? "text-emerald-300" : markup >= 30 ? "text-amber-300" : "text-red-300";
  return <span className={`text-right ${cor} ${className}`}>margem {porcento(markup / 100)}</span>;
}

/**
 * O texto da bolha do "Vale importar?": o custo importado e o preco de venda do Rise e, embaixo, ate 3 fornecedores do
 * produto do menor para o maior custo, com o atual marcado, quanto o importado custa a mais (vermelho) ou a menos (verde)
 * que cada um, o lucro de vender pelo preco de hoje comprando de cada caminho e o estoque da ultima varredura. O dono decide
 * por aqui se ainda compensa trazer quando o fornecedor mais barato esta sem estoque (pedidos de 06/12/2026). Sem preco de
 * venda, a linha da venda e a coluna do lucro somem. O fornecedor do proprio estudo ja vem fora (o servidor tira). Por
 * ultimo, os concorrentes em estoque que vendem abaixo do custo importado (`concorrentes`, ja filtrados).
 */
function FornecedoresDoItem({ importado, venda, fornecedores, concorrentes }) {
  const comVenda = venda > 0;
  const colunas = comVenda ? 5 : 4;
  return (
    // Uma linha por fornecedor, sem quebrar (pedido do dono em 06/12/2026): a caixa cresce ate caber (`max-w-none`).
    <span className={`grid ${comVenda ? "grid-cols-[auto_auto_auto_auto_auto]" : "grid-cols-[auto_auto_auto_auto]"} items-baseline gap-x-3 gap-y-0.5 whitespace-nowrap tabular-nums`}>
      <span className="font-semibold">Importado</span>
      <span className="text-right font-semibold">{emDinheiro(importado)}</span>
      <span className="text-slate-400">por unidade do Rise</span>
      {comVenda && <LucroNaBolha venda={venda} custo={importado} />}
      <span />
      {comVenda && (
        <>
          <span>Venda no Rise</span>
          <span className="text-right">{emDinheiro(venda)}</span>
          <span className="col-span-3" />
        </>
      )}
      {fornecedores.map((f, n) => {
        const contra = contraOEstudo(f.custo, importado);
        const topo = n === 0 ? "mt-1 border-t border-slate-600 pt-1" : "";
        return (
          <Fragment key={`${f.nome}-${n}`}>
            <span className={topo}>
              {f.nome}
              {f.atual && <span className="text-slate-400"> (atual)</span>}
            </span>
            <span className={`text-right ${topo}`}>{f.custo === null ? "—" : emDinheiro(f.custo)}</span>
            <span className={`${topo} ${!contra || contra.direcao === "igual" ? "text-slate-400" : contra.direcao === "acima" ? "text-emerald-300" : "text-red-300"}`}>
              {/* Do lado do importado (Opcao 1 do dono, 06/12/2026): fornecedor mais barato = "importado +87%", em vermelho. */}
              {!contra ? "" : contra.direcao === "igual" ? "(=)" : `(importado ${contra.direcao === "abaixo" ? "+" : "−"}${porcento(contra.fracao)})`}
            </span>
            {comVenda && <LucroNaBolha venda={venda} custo={f.custo} className={topo} />}
            <span className={`${topo} ${COR_DO_ESTOQUE[f.estoque]}`}>{TEXTO_DO_ESTOQUE[f.estoque](f)}</span>
          </Fragment>
        );
      })}
      {concorrentes.length > 0 && (
        <span className="mt-1 border-t border-slate-600 pt-1 font-semibold text-amber-300" style={{ gridColumn: `span ${colunas}` }}>
          Concorrentes mais baratos que o importado
        </span>
      )}
      {concorrentes.map((c, n) => (
        <Fragment key={`c-${c.nome}-${n}`}>
          <span>{c.nome}</span>
          <span className="text-right">{emDinheiro(c.preco)}</span>
          <span className="text-red-300">(importado +{porcento(contraOEstudo(c.preco, importado).fracao)})</span>
          {comVenda && <span />}
          <span className={COR_DO_ESTOQUE[c.estoque]}>{TEXTO_DO_ESTOQUE[c.estoque](c)}</span>
        </Fragment>
      ))}
    </span>
  );
}

/**
 * Comparativo dos cenarios ligados. Nesta tela o operador precisa ver primeiro qual cenario sai mais barato em cada
 * regime, e depois quais itens pesam no custo (para tirar e simular); a acao principal do estudo continua sendo Salvar.
 * Usa os resultados AO VIVO do editor, os mesmos das abas dos cenarios, para nunca divergir antes de salvar.
 */
export default function AbaComparativo({
  estudoId,
  calculos,
  simulacao,
  itens,
  itensConta,
  infoDoItem,
  taxa,
  regime,
  aoMudarRegime,
  alterado,
  simulados,
  aoMudarSimulados,
  podeEditar,
  pedidoDeOrigem,
  podeEditarPedido,
  aoTirarDoEstudo,
}) {
  const ligados = TIPOS.filter((tipo) => calculos[tipo]);
  const resultados = ligados.map((tipo) => calculos[tipo].resultado).filter(Boolean);
  const menores = menorPorRegime(resultados);
  const comErro = ligados.filter((tipo) => calculos[tipo].erro);
  const [escolhido, setEscolhido] = useState(null);
  const [ordem, setOrdem] = useState(null);
  const [pergunta, setPergunta] = useState(null);
  const [erroAcao, setErroAcao] = useState(null);
  const [ocupado, iniciar] = useTransition();

  // O cenario de referencia do ranking: o escolhido, ou o mais barato no regime, ou o primeiro ligado.
  const referencia = resultados.find((r) => r.tipo === escolhido) ?? resultados.find((r) => r.tipo === menores[regime]) ?? resultados[0] ?? null;

  // Sem aliquota: um aviso so (os cenarios repetem o mesmo item), com os nomes ao passar o mouse.
  const idsSemAliquota = new Set(resultados.flatMap((r) => r.avisos.filter((a) => a.codigo === "ITEM_SEM_ALIQUOTA").flatMap((a) => a.itens ?? [])));
  const semAliquota = itens.filter((i) => idsSemAliquota.has(i.chave));
  const faltam = [...new Set(semAliquota.filter((i) => i.ncm.trim()).map((i) => formatarNcm(i.ncm)))];

  const volumes = useMemo(() => volumesDosItens(itensConta), [itensConta]);
  const volumeTotal = volumes.reduce((s, v) => s + (v.valor ?? 0), 0);

  // As linhas do Custo por peca com os numeros do ranking (cenario de referencia, regime escolhido).
  // Na simulacao, a linha que FICA mostra a conta refeita sem os itens marcados (frete e rateio mudam para todos), em ambar;
  // a linha marcada segue com o numero da carga inteira, riscado.
  const refDaSimulacao = simulados.size > 0 && referencia ? (simulacao?.[referencia.tipo]?.resultado ?? null) : null;
  const volumeQueFica = volumes.reduce((s, v, n) => s + (simulados.has(itens[n]?.chave) ? 0 : (v.valor ?? 0)), 0);
  const linhas = itens.map((item, n) => {
    const conta = itensConta[n];
    const recalculado = Boolean(refDaSimulacao) && !simulados.has(item.chave);
    const base = recalculado ? refDaSimulacao : referencia;
    const doRef = base?.itens.find((i) => i.id === item.chave) ?? null;
    const unitario = doRef?.unitario[regime] ?? null;
    const volumeDaConta = recalculado ? volumeQueFica : volumeTotal;
    const precoReais = (conta?.precoUsd ?? 0) * taxa;
    const info = infoDoItem(item);
    const fator = info?.fator ?? 1;
    const porUnidadeDoRise = unitario === null ? null : unitario / (fator > 0 ? fator : 1);
    const custoHoje = info?.custo ?? null;
    return {
      item,
      n,
      info,
      unitario,
      vezes: unitario !== null && precoReais > 0 ? unitario / precoReais : null,
      pesa: doRef ? doRef[regime] : null,
      recalculado,
      pesaParte: doRef && base.totais[regime] > 0 ? doRef[regime] / base.totais[regime] : null,
      volumeParte: volumeDaConta > 0 && volumes[n]?.valor !== null ? volumes[n].valor / volumeDaConta : null,
      porUnidadeDoRise,
      custoHoje,
      vale: porUnidadeDoRise === null || !(custoHoje > 0) ? null : porUnidadeDoRise < custoHoje - 0.005 ? "SIM" : porUnidadeDoRise > custoHoje + 0.005 ? "NAO" : null,
    };
  });
  // "Se fechar esta importacao": a carga inteira no cenario de referencia e, na simulacao, so as linhas que ficam (refeitas).
  const paraOResultado = (item, info, custo) => ({ id: item.chave, descricao: item.descricao, quantidade: item.quantidade, fator: info?.fator ?? 1, venda: info?.precoVenda ?? null, custo });
  const resultadoInteiro = referencia
    ? resultadoDaImportacao(linhas.map((l) => paraOResultado(l.item, l.info, referencia.itens.find((i) => i.id === l.item.chave)?.[regime] ?? null)))
    : null;
  const resultadoQueFica = refDaSimulacao ? resultadoDaImportacao(linhas.filter((l) => l.recalculado).map((l) => paraOResultado(l.item, l.info, l.pesa))) : null;
  const valorDaOrdem = { preco: (l) => l.unitario, vezes: (l) => l.vezes, volume: (l) => l.volumeParte, pesa: (l) => l.pesa };
  const ordenadas = ordem
    ? [...linhas].sort((a, b) => {
        const va = valorDaOrdem[ordem.coluna](a);
        const vb = valorDaOrdem[ordem.coluna](b);
        if (va === null && vb === null) return a.n - b.n;
        if (va === null) return 1;
        if (vb === null) return -1;
        return ordem.direcao === "desc" ? vb - va : va - vb;
      })
    : linhas;
  const ordenar = (coluna) =>
    setOrdem((atual) => (atual?.coluna !== coluna ? { coluna, direcao: "desc" } : atual.direcao === "desc" ? { coluna, direcao: "asc" } : null));

  const alternarSimulado = (chave) =>
    aoMudarSimulados((atual) => {
      const novo = new Set(atual);
      if (novo.has(chave)) novo.delete(chave);
      else novo.add(chave);
      return novo;
    });

  // ---------- simulacao (cenario de referencia) ----------
  const simuladosItens = itens.filter((i) => simulados.has(i.chave));
  const refSim = referencia && simulacao?.[referencia.tipo];
  const antes = referencia ? calculos[referencia.tipo] : null;
  const depois = refSim?.resultado ?? null;
  const unidadeCobrada = referencia?.tipo === "MARITIMO" ? "m³" : "kg";
  const totalAntes = referencia?.totais[regime] ?? 0;
  const totalDepois = depois?.totais[regime] ?? null;

  const comProduto = simuladosItens.filter((i) => i.produtoId);
  const motivoDoPedido = !pedidoDeOrigem
    ? null
    : !pedidoDeOrigem.rascunho
      ? `O ${numeroDoPedido(pedidoDeOrigem.numero)} já saiu do Rascunho: o estudo não muda o pedido.`
      : !podeEditarPedido
        ? "Você não pode editar pedidos de compra."
        : alterado
          ? "Salve o estudo antes de tirar itens do pedido."
          : comProduto.length === 0
            ? "Nenhum item simulado está no pedido (sem produto do Rise)."
            : null;

  function tirarDoPedido() {
    setErroAcao(null);
    iniciar(async () => {
      const resposta = await tirarItensDoPedidoAcao(
        estudoId,
        comProduto.map((i) => i.produtoId),
      );
      if (!resposta?.ok) {
        setErroAcao(resposta?.erro ?? "Não foi possível tirar os itens do pedido.");
        setPergunta(null);
        return;
      }
      setPergunta(null);
      aoTirarDoEstudo(new Set(simulados), true);
    });
  }

  const listaDosSimulados = (
    <ul className="mt-2 max-h-56 list-disc space-y-0.5 overflow-y-auto pl-5 text-texto">
      {simuladosItens.map((i) => {
        const info = infoDoItem(i);
        return (
          <li key={i.chave}>
            {i.descricao || "Sem descrição"}
            {info?.sku ? <span className="text-suave"> · {info.sku}</span> : null}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-sm font-medium">
          Comparativo
          <BolhaDeAjuda variante="inline" texto="Cada linha é um cenário ligado. O menor total de cada regime fica em verde. Os cenários desligados não entram." />
        </div>
        <Exportar estudoId={estudoId} alterado={alterado} />
      </div>

      {comErro.map((tipo) => (
        <p key={tipo} role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {NOME_DO_CENARIO[tipo]}: {calculos[tipo].erro}
        </p>
      ))}

      {semAliquota.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <AlertTriangle size={15} className="shrink-0" aria-hidden="true" />
          <span className="inline-flex items-center gap-1.5">
            {semAliquota.length === 1 ? "1 item sem alíquota" : `${semAliquota.length} itens sem alíquota`}: o custo está sem impostos.
            <BolhaDeAjuda
              variante="inline"
              texto={
                <>
                  {semAliquota.map((i) => (
                    <span key={i.chave} className="block">
                      {i.descricao || "Sem descrição"} · {i.ncm.trim() ? formatarNcm(i.ncm) : "sem NCM"}
                    </span>
                  ))}
                </>
              }
            />
          </span>
          {faltam.length > 0 && <BotaoCadastrarNcms faltam={faltam} estudoId={estudoId} alterado={alterado} className="ml-auto bg-white" />}
        </div>
      )}

      {ligados.length === 0 ? (
        <p className="rounded-md border border-borda bg-fundo px-3 py-3 text-sm text-suave">Nenhum cenário ligado.</p>
      ) : (
        <>
          <table className="w-auto text-sm">
            <thead>
              <tr className="border-b border-borda text-xs uppercase tracking-wide text-suave">
                <th className="py-2 pr-6 text-left font-medium">Cenário</th>
                {REGIMES.map(([chave, rotulo]) => (
                  <th key={chave} className="w-48 px-1 py-2 text-left font-medium">
                    {rotulo}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {resultados.map((r) => {
                const partes = composicao(r, regime);
                const doCenario = calculos[r.tipo].despesas ?? [];
                // Fixas x variam com a carga (pedido do dono em 06/12/2026; a linha "da rota · fixas" saiu, nao ajudava).
                const naturezas = despesasPorNatureza(doCenario, taxa);
                return (
                  <tr key={r.tipo} className="border-b border-borda/60 align-top">
                    <td className="py-2 pr-6">
                      <span className="font-medium">{NOME_DO_CENARIO[r.tipo]}</span>
                      {partes && (
                        <span className="mt-0.5 block whitespace-nowrap text-xs text-suave" title={`No regime ${REGIMES.find(([c]) => c === regime)?.[1]}`}>
                          Mercadoria {porcento(partes.mercadoria)} · Frete e seguro {porcento(partes.frete)} · Impostos {porcento(partes.impostos)} · Despesas {porcento(partes.despesas)}
                          {doCenario.length > 0 && (
                            <BolhaDeAjuda
                              variante="inline"
                              className="ml-1 align-middle"
                              largura="max-w-none"
                              texto={
                                <span className="whitespace-nowrap">
                                  <span className="block">
                                    Despesas {emDinheiro(naturezas.totalFixas + naturezas.totalVariaveis)}
                                  </span>
                                  <span className="block">Fixas {emDinheiro(naturezas.totalFixas)} (não mudam com a quantidade)</span>
                                  <span className="block">Variam com a carga {emDinheiro(naturezas.totalVariaveis)}</span>
                                  {naturezas.porNatureza.PESO > 0 && <span className="block pl-3">peso {emDinheiro(naturezas.porNatureza.PESO)}</span>}
                                  {naturezas.porNatureza.VALOR > 0 && <span className="block pl-3">valor {emDinheiro(naturezas.porNatureza.VALOR)}</span>}
                                  {naturezas.porNatureza.NCM > 0 && <span className="block pl-3">NCMs {emDinheiro(naturezas.porNatureza.NCM)}</span>}
                                </span>
                              }
                            />
                          )}
                        </span>
                      )}
                      {/* Peso e volume sempre (pedido do dono em 06/12/2026), com o que o frete cobra. */}
                      <span className="mt-0.5 block whitespace-nowrap text-xs text-suave">
                        Peso {numeroCurto(r.cobrado.pesoBrutoKg ?? 0)} kg · volume {Number(calculos[r.tipo].volumeM3 ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 4 })} m³ · frete pelo {r.cobrado.porVolume ? "volume" : "peso"}
                      </span>
                    </td>
                    {REGIMES.map(([chave]) => {
                      const menor = menores[chave] === r.tipo;
                      return (
                        <td key={chave} className="px-1 py-1.5">
                          <span className={`flex w-44 items-baseline gap-2 rounded-md px-2 py-1 ${menor ? "bg-emerald-50 text-emerald-700" : ""}`}>
                            <span className={`tabular-nums ${menor ? "font-semibold" : ""}`}>{emDinheiro(r.totais[chave])}</span>
                            <span className={`text-xs tabular-nums ${menor ? "" : "text-suave"}`}>{emMultiplicador(r.multiplicador[chave])}</span>
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>

          {(simuladosItens.length > 0 || resultados.some((r) => r.avisos.some((a) => a.codigo !== "ITEM_SEM_ALIQUOTA"))) && (
            <ul className="space-y-1.5">
              {/* Riscado fica gravado no Salvar (Opcao 1 do dono, 06/12/2026): o aviso diz que ha itens fora da simulacao. */}
              {simuladosItens.length > 0 && (
                <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  <AlertTriangle size={15} className="shrink-0" aria-hidden="true" />
                  <span className="inline-flex items-center gap-1.5">
                    {simuladosItens.length === 1 ? "1 item riscado no estudo" : `${simuladosItens.length} itens riscados no estudo`}: a simulação e o lucro estão sem{" "}
                    {simuladosItens.length === 1 ? "ele" : "eles"}.
                    <BolhaDeAjuda
                      variante="inline"
                      texto={
                        <>
                          {simuladosItens.map((i) => (
                            <span key={i.chave} className="block">
                              {i.descricao || "Sem descrição"}
                            </span>
                          ))}
                        </>
                      }
                    />
                  </span>
                  <button type="button" onClick={() => aoMudarSimulados(new Set())} className="ml-auto rounded-md border border-amber-300 bg-white px-2.5 py-1 hover:bg-amber-100">
                    Limpar simulação
                  </button>
                </li>
              )}
              {resultados.flatMap((r) =>
                r.avisos
                  .filter((a) => a.codigo !== "ITEM_SEM_ALIQUOTA")
                  .map((aviso) => (
                    <li key={`${r.tipo}-${aviso.codigo}`} className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                      <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                      <span>
                        <strong className="font-medium">{NOME_DO_CENARIO[r.tipo]}:</strong> {aviso.texto}
                      </span>
                    </li>
                  )),
              )}
            </ul>
          )}

          <div>
            <div className="mb-2 flex flex-wrap items-center gap-3">
              <span className="text-sm font-medium">Custo por peça</span>
              <div role="group" aria-label="Regime do custo por peça" className="inline-flex overflow-hidden rounded-md border border-borda text-sm">
                {REGIMES.map(([chave, rotulo]) => (
                  <button
                    key={chave}
                    type="button"
                    aria-pressed={regime === chave}
                    onClick={() => aoMudarRegime(chave)}
                    className={`px-3 py-1.5 transition-colors ${regime === chave ? "bg-acento text-white" : "hover:bg-fundo"}`}
                  >
                    {rotulo}
                  </button>
                ))}
              </div>
              {resultados.length > 1 && (
                <label className="flex items-center gap-2 text-sm">
                  <span className="text-suave">Ranking pelo</span>
                  <select value={referencia?.tipo ?? ""} onChange={(e) => setEscolhido(e.target.value)} className="rounded-md border border-borda bg-fundo px-2 py-1 text-sm">
                    {resultados.map((r) => (
                      <option key={r.tipo} value={r.tipo}>
                        {NOME_DO_CENARIO[r.tipo]}
                      </option>
                    ))}
                  </select>
                  <BolhaDeAjuda variante="inline" texto="As colunas ×, Pesa no total, Volume e Vale importar? e a simulação usam este cenário." />
                </label>
              )}
            </div>

            {resultadoInteiro && (
              <SeFecharAImportacao
                cenario={NOME_DO_CENARIO[referencia.tipo]}
                regimeRotulo={REGIMES.find(([c]) => c === regime)?.[1]}
                antes={resultadoInteiro}
                depois={resultadoQueFica}
              />
            )}

            {simuladosItens.length > 0 && referencia && (
              <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-acento/40 bg-acento/5 px-3 py-2 text-sm">
                <span>
                  <strong className="font-medium">
                    Simulando sem {simuladosItens.length === 1 ? "1 item" : `${simuladosItens.length} itens`} ({NOME_DO_CENARIO[referencia.tipo]}):
                  </strong>{" "}
                  {totalDepois === null ? (
                    <span className="text-red-700">{refSim?.erro ?? "sem resultado"}</span>
                  ) : (
                    <>
                      total <span className="tabular-nums">{emDinheiro(totalAntes)}</span> → <span className="font-semibold tabular-nums">{emDinheiro(totalDepois)}</span>{" "}
                      <span className="tabular-nums text-emerald-700">
                        (−{emDinheiro(totalAntes - totalDepois)}, −{porcento(totalAntes > 0 ? (totalAntes - totalDepois) / totalAntes : 0)})
                      </span>
                      {" · "}Volume <span className="tabular-nums">{numeroCurto(antes?.volumeM3 ?? 0)}</span> → <span className="tabular-nums">{numeroCurto(refSim.volumeM3 ?? 0)}</span> m³
                      {" · "}cobrado <span className="tabular-nums">{numeroCurto(referencia.cobrado.quantidade)}</span> → <span className="tabular-nums">{numeroCurto(depois.cobrado.quantidade)}</span> {unidadeCobrada}
                    </>
                  )}
                </span>
                <span className="ml-auto flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => aoMudarSimulados(new Set())} className="rounded-md border border-borda bg-superficie px-2.5 py-1 hover:bg-fundo">
                    Limpar simulação
                  </button>
                  {podeEditar && (
                    <button type="button" onClick={() => setPergunta("estudo")} className="rounded-md border border-borda bg-superficie px-2.5 py-1 hover:bg-fundo">
                      Tirar do estudo
                    </button>
                  )}
                  {podeEditar && pedidoDeOrigem && (
                    <button
                      type="button"
                      onClick={() => setPergunta("pedido")}
                      disabled={Boolean(motivoDoPedido)}
                      title={motivoDoPedido ?? `Tira do estudo e do ${numeroDoPedido(pedidoDeOrigem.numero)}`}
                      className="rounded-md border border-red-200 bg-superficie px-2.5 py-1 text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Tirar do pedido também
                    </button>
                  )}
                </span>
              </div>
            )}
            {erroAcao && (
              <p role="alert" className="mb-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {erroAcao}
              </p>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-borda text-xs uppercase tracking-wide text-suave">
                    <th className="w-px py-2 pr-2 text-center font-medium" title="Simular sem o item">
                      Sem
                    </th>
                    <th className="w-px py-2 pr-2 text-right font-medium">#</th>
                    <th className="w-px py-2 pr-2 font-medium">
                      <span className="sr-only">Foto</span>
                    </th>
                    <th className="py-2 text-left font-medium">Item</th>
                    <th className="w-px whitespace-nowrap py-2 pl-3 pr-3 text-right font-medium">Qtde</th>
                    {resultados.map((r) =>
                      r === referencia ? (
                        <Fragment key={r.tipo}>
                          <Ordenavel coluna="preco" ordem={ordem} aoOrdenar={ordenar} className={`w-px whitespace-nowrap border-t ${PAR_ESQUERDA}`}>
                            <span className="inline-flex items-center gap-1">
                              {NOME_DO_CENARIO[r.tipo]}
                              <BolhaDeAjuda variante="inline" texto={AJUDA_CUSTO_POR_PECA} />
                            </span>
                          </Ordenavel>
                          <Ordenavel coluna="vezes" ordem={ordem} aoOrdenar={ordenar} className={`w-px whitespace-nowrap border-t ${PAR_DIREITA}`}>
                            ×
                          </Ordenavel>
                        </Fragment>
                      ) : (
                        <th key={r.tipo} className="w-px whitespace-nowrap py-2 pl-3 text-right font-medium">
                          <span className="inline-flex items-center gap-1">
                            {NOME_DO_CENARIO[r.tipo]}
                            <BolhaDeAjuda variante="inline" texto={AJUDA_CUSTO_POR_PECA} />
                          </span>
                        </th>
                      ),
                    )}
                    <Ordenavel coluna="pesa" ordem={ordem} aoOrdenar={ordenar} className="w-px whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        Pesa no total
                        <BolhaDeAjuda
                          variante="inline"
                          texto="Quanto este item custa na carga inteira: custo por peça × quantidade, já com a parte dele no frete, nos impostos e nas despesas. Embaixo, quanto isso representa (%) do total do estudo."
                        />
                      </span>
                    </Ordenavel>
                    <Ordenavel coluna="volume" ordem={ordem} aoOrdenar={ordenar} className="w-px whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        Volume
                        <BolhaDeAjuda
                          variante="inline"
                          texto="Quanto do espaço da carga este item ocupa (%), pelas medidas da peça × quantidade. Em âmbar quando ocupa bem mais espaço do que pesa no custo: é o item que encarece o frete cobrado por volume."
                        />
                      </span>
                    </Ordenavel>
                    <th className="w-px whitespace-nowrap py-2 pl-3 text-center font-medium">
                      <span className="inline-flex items-center gap-1">
                        Vale importar?
                        <BolhaDeAjuda variante="inline" texto="Custo importado por unidade do Rise (custo por peça ÷ fator) contra o custo de hoje no cadastro. ✓ verde: sai mais barato importando. ✗ vermelho: sai mais caro. ! âmbar: um concorrente em estoque vende abaixo do custo importado." />
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {ordenadas.map((l) => {
                    const { item, n, info } = l;
                    const simulado = simulados.has(item.chave);
                    // Volume que pesa bem mais que o valor: candidato a sair do aereo (ou a ir de maritimo).
                    const volumeAlto = l.volumeParte !== null && l.pesaParte !== null && l.volumeParte >= 0.05 && l.volumeParte > l.pesaParte * 2;
                    const baratos = concorrentesMaisBaratos(info?.concorrentes, l.porUnidadeDoRise);
                    return (
                      <tr key={item.chave} className={`border-b border-borda/60 align-top ${simulado ? "bg-fundo text-suave" : ""}`}>
                        <td className="py-1.5 pr-2 text-center">
                          <input type="checkbox" checked={simulado} onChange={() => alternarSimulado(item.chave)} aria-label={`Simular sem ${item.descricao || `o item ${n + 1}`}`} title="Simular sem este item" />
                        </td>
                        <td className="py-1.5 pr-2 text-right text-suave tabular-nums">{n + 1}</td>
                        <td className="py-1 pr-2">
                          <FotoDoItem url={info?.fotoUrl} alt={item.descricao} tamanho="h-8 w-8" />
                        </td>
                        <td className={`w-full min-w-56 max-w-0 py-1.5 pr-3 ${simulado ? "line-through" : ""}`}>
                          <span className="block">{item.descricao || "—"}</span>
                          <NomeNoRise info={info} produtoId={item.produtoId} />
                        </td>
                        <td className="whitespace-nowrap py-1.5 pl-3 pr-3 text-right tabular-nums">{item.quantidade}</td>
                        {resultados.map((r) => {
                          const inteira = r.itens.find((i) => i.id === item.chave)?.unitario[regime];
                          const refeito = l.recalculado ? simulacao?.[r.tipo]?.resultado : null;
                          const valor = refeito ? refeito.itens.find((i) => i.id === item.chave)?.unitario[regime] : inteira;
                          const par = r === referencia;
                          return (
                            <Fragment key={r.tipo}>
                            <td
                              className={`whitespace-nowrap py-1.5 pl-3 text-right tabular-nums ${simulado ? "line-through" : ""} ${refeito ? RECALCULADO : ""} ${par ? PAR_ESQUERDA : ""}`}
                              title={refeito && inteira !== null && inteira !== undefined ? `Com a carga inteira: ${emDinheiro(inteira)}` : undefined}
                            >
                              {valor === null || valor === undefined ? (
                                "—"
                              ) : (
                                <>
                                  <span className="block">{emDinheiro(valor)}</span>
                                  {taxa > 0 && <span className="block text-xs text-suave">{dolar.format(valor / taxa)}</span>}
                                </>
                              )}
                            </td>
                            {par && (
                              <td className={`whitespace-nowrap py-1.5 pl-3 text-right tabular-nums ${l.recalculado ? RECALCULADO : ""} ${PAR_DIREITA}`}>{l.vezes === null ? "—" : emMultiplicador(l.vezes)}</td>
                            )}
                            </Fragment>
                          );
                        })}
                        <td className={`whitespace-nowrap py-1.5 pl-3 text-right tabular-nums ${l.recalculado ? RECALCULADO : ""}`}>
                          {l.pesa === null ? (
                            "—"
                          ) : (
                            <>
                              <span className="block">{emDinheiro(l.pesa)}</span>
                              <span className="block text-xs text-suave">{porcento(l.pesaParte ?? 0)}</span>
                            </>
                          )}
                        </td>
                        <td
                          className={`whitespace-nowrap py-1.5 pl-3 text-right tabular-nums ${volumeAlto ? "font-medium text-amber-700" : ""}`}
                          title={volumeAlto ? `Ocupa ${porcento(l.volumeParte)} do volume e vale ${porcento(l.pesaParte)} do custo` : undefined}
                        >
                          {l.volumeParte === null ? "—" : porcento(l.volumeParte)}
                        </td>
                        <td className="whitespace-nowrap py-1.5 pl-3 text-center">
                          {l.vale && (
                            <BolhaDeAjuda
                              variante="inline-direita"
                              largura="max-w-none"
                              texto={<FornecedoresDoItem importado={l.porUnidadeDoRise} venda={info?.precoVenda ?? null} fornecedores={info?.fornecedores ?? []} concorrentes={baratos} />}
                            >
                              <span className={`cursor-help px-1 font-semibold ${l.vale === "SIM" ? "text-emerald-700" : "text-red-600"}`}>{l.vale === "SIM" ? "✓" : "✗"}</span>
                              {/* Opcao 2 do dono (06/12/2026): concorrente em estoque vendendo abaixo do custo importado acende o "!". */}
                              {baratos.length > 0 && (
                                <span className="cursor-help font-bold text-amber-600" aria-label="Concorrente mais barato que o importado">
                                  !
                                </span>
                              )}
                            </BolhaDeAjuda>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {pergunta === "estudo" && (
        <Pergunta
          titulo={simuladosItens.length === 1 ? "Tirar 1 item do estudo?" : `Tirar ${simuladosItens.length} itens do estudo?`}
          confirmar="Tirar do estudo"
          destrutiva
          aoRecuar={() => setPergunta(null)}
          aoConfirmar={() => {
            setPergunta(null);
            aoTirarDoEstudo(new Set(simulados), false);
          }}
        >
          Saem da lista de itens; o estudo só muda de verdade ao Salvar.
          {listaDosSimulados}
        </Pergunta>
      )}
      {pergunta === "pedido" && pedidoDeOrigem && (
        <Pergunta
          titulo={`Tirar do estudo e do ${numeroDoPedido(pedidoDeOrigem.numero)}?`}
          confirmar="Tirar dos dois"
          destrutiva
          ocupado={ocupado}
          aoRecuar={() => setPergunta(null)}
          aoConfirmar={tirarDoPedido}
        >
          {comProduto.length === simuladosItens.length
            ? `Os itens saem do pedido de compra (em Rascunho) e do estudo, que é salvo em seguida.`
            : `${comProduto.length} de ${simuladosItens.length} estão no pedido; os outros saem só do estudo, que é salvo em seguida.`}
          {listaDosSimulados}
        </Pergunta>
      )}
    </div>
  );
}
