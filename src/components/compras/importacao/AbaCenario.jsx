"use client";

import { cloneElement, useId, useState, useTransition } from "react";
import { AlertTriangle, Check, Plus, RotateCcw, Trash2 } from "lucide-react";

import { salvarPadraoDasFixasAcao } from "@/app/compras/importacao/acoes";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { emDinheiro } from "@/lib/dinheiro";
import { despesasPorNatureza, fixasDoCenario, totalEmReais } from "@/lib/importacao/automaticos";
import { despesaParaFormulario, emTexto, fixasParaEnvio, NOME_DO_CENARIO, novaChave, valorDaDespesa } from "@/lib/importacao/formulario";
import { DIVISOR_PADRAO } from "@/lib/importacao/calculo";
import { lerNumeroBrasileiro } from "@/lib/importacao/numeros";
import { JanelaAplicarModelo, JanelaSalvarModelo } from "./JanelasDeModelo";

const REGIMES = [
  ["simples", "Simples Nacional"],
  ["presumido", "Lucro Presumido"],
  ["real", "Lucro Real"],
];
const ONDE_ENTRA = [
  ["FRETE", "Frete"],
  ["BASE_ICMS", "Base do ICMS"],
  ["OUTRAS", "Outras"],
];
const campo = "w-full rounded-md border border-borda bg-fundo px-2.5 py-1.5 text-sm outline-none focus:border-acento disabled:opacity-60";
// Ambar escuro (Opcao 1 do dono): o valor digitado a mao, diferente do calculado.
const DIGITADO = "!text-amber-700 font-medium";
const multiplicador = (valor) => (valor === null ? "—" : `×${Number(valor).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const numeroCurto = (n) => Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
// A faixa em volta de um valor e do % que o completa (peso + embalagem, volume + acomodacao).
const PAR = "grid grid-cols-[minmax(0,1fr)_6.5rem] items-end gap-2 rounded-md border border-borda bg-fundo/50 p-2.5";
const LINHA = "grid grid-cols-[minmax(0,1fr)_4.25rem_5.5rem_6.75rem_5rem_3.75rem] items-center gap-1.5";
// Fixa por processo ou variando com a carga (pedido do dono em 06/12/2026); o rotulo longo vai no title.
const COMO_VARIA = [
  ["FIXA", "Fixa", "Fixa: igual qualquer que seja a carga (despachante, CBW, câmbio, taxas por embarque)"],
  ["PESO", "Peso", "Varia com o peso ou o volume (capatazia, taxa por kg, transporte)"],
  ["VALOR", "Valor", "Varia com o valor da carga (armazenagem, ad valorem, seguro)"],
  ["NCM", "NCMs", "Varia com o número de NCMs (adições do Siscomex)"],
];

const AJUDA_TARIFA_AEREA =
  'Preço por kg do frete internacional, da cotação do agente de carga. Frete = peso cobrado × tarifa. O peso cobrado é o maior entre o peso bruto e o cubado (volume × divisor). Taxas fixas do agente (combustível, AWB, coleta, manuseio) vão em Despesas, com o tipo "Frete". Ex.: CBW PR126-26: 334 kg × US$8,50 + US$405,08 de taxas = US$3.244,08.';
const AJUDA_TARIFA_MARITIMA =
  'Preço por m³ do frete marítimo, da cotação do agente de carga. Frete = quantidade cobrada × tarifa. Cobra-se o maior entre o volume e o peso em toneladas (1 m³ = 1 t). Taxas fixas (BL, THC, desconsolidação) vão em Despesas, com o tipo "Frete".';

// A bolha fica FORA do <label> (ligado ao campo por htmlFor): dentro dele, clicar no rotulo acionava a bolha em vez de focar o campo.
function Campo({ rotulo, ajuda, children, className = "" }) {
  const id = useId();
  return (
    <div className={`text-sm ${className}`}>
      <div className="mb-1 flex h-5 items-center gap-1.5">
        <label htmlFor={id} className="truncate font-medium">
          {rotulo}
        </label>
        {ajuda && <BolhaDeAjuda variante="inline" texto={ajuda} />}
      </div>
      {cloneElement(children, { id })}
    </div>
  );
}

/** Os campos de uma despesa (nome, moeda, valor, onde entra). `riscada` mostra a fixa tirada deste cenario. */
function CamposDaDespesa({ d, aoMudar, riscada = false, cor = "" }) {
  return (
    <>
      <input value={d.nome} onChange={(e) => aoMudar({ nome: e.target.value })} disabled={riscada} aria-label="Nome da despesa" placeholder="Nome" className={`${campo} ${cor} ${riscada ? "line-through" : ""}`} />
      <select value={d.moeda} onChange={(e) => aoMudar({ moeda: e.target.value })} disabled={riscada} aria-label="Moeda" className={`${campo} ${cor}`}>
        <option value="USD">US$</option>
        <option value="BRL">R$</option>
      </select>
      <input value={d.valor} onChange={(e) => aoMudar({ valor: e.target.value })} disabled={riscada} aria-label="Valor da despesa" inputMode="decimal" className={`${campo} text-right tabular-nums ${cor} ${riscada ? "line-through" : ""}`} />
      <select value={d.entra} onChange={(e) => aoMudar({ entra: e.target.value })} disabled={riscada} aria-label="Onde a despesa entra" className={`${campo} ${cor}`}>
        {ONDE_ENTRA.map(([valor, rotulo]) => (
          <option key={valor} value={valor}>
            {rotulo}
          </option>
        ))}
      </select>
      <select
        value={d.natureza ?? "FIXA"}
        onChange={(e) => aoMudar({ natureza: e.target.value })}
        disabled={riscada}
        aria-label="Fixa ou varia com a carga"
        title={COMO_VARIA.find(([v]) => v === (d.natureza ?? "FIXA"))?.[2]}
        className={`${campo} ${cor}`}
      >
        {COMO_VARIA.map(([valor, rotulo, dica]) => (
          <option key={valor} value={valor} title={dica}>
            {rotulo}
          </option>
        ))}
      </select>
    </>
  );
}

const textoDaComum = (c) => `Comum aos 3: ${c.nome || "sem nome"} · ${c.moeda === "USD" ? "US$" : "R$"}${c.valor || "0"} · ${ONDE_ENTRA.find(([v]) => v === c.entra)?.[1] ?? c.entra}`;

/**
 * Um cenário (aéreo, marítimo ou courier: o mesmo componente). À esquerda o que se digita; à direita, ao vivo, o peso
 * cobrado e o custo final nos três regimes. Peso bruto e volume seguem os itens (+ % de embalagem) até serem digitados.
 * As despesas fixas (despachante, consultoria) são comuns aos 3 cenários; mudar uma aqui vale só para este cenário.
 */
export default function AbaCenario({
  cenario,
  mudar,
  calculo,
  modelos,
  aoMudarModelos,
  podeExcluirModelo,
  automaticos,
  percentualEmbalagem,
  aoMudarPercentual,
  percentualAcomodacao,
  aoMudarAcomodacao,
  fixas,
  mudarFormulario,
  taxa,
}) {
  const { tipo } = cenario;
  const maritimo = tipo === "MARITIMO";
  const courier = tipo === "COURIER";
  const [janela, setJanela] = useState(null);
  const [padrao, setPadrao] = useState(null);
  const [salvandoPadrao, iniciarPadrao] = useTransition();

  const mudarDespesa = (chave, parcial) => mudar({ despesas: cenario.despesas.map((d) => (d.chave === chave ? { ...d, ...parcial } : d)) });
  const resultado = calculo?.resultado;

  // ---------- peso bruto e volume: automaticos ate serem digitados ----------
  const pesoAuto = emTexto(automaticos.pesoBrutoKg, 3);
  const volumeAuto = emTexto(automaticos.volumeM3, 4);
  const percentual = percentualEmbalagem || "15";
  const fatorEmbalagem = 1 + (lerNumeroBrasileiro(String(percentual).replace("%", "")) ?? 15) / 100;
  const somaPeso = automaticos.pesoBrutoKg / fatorEmbalagem;
  // O volume nao leva a embalagem: leva a acomodacao (peca nua -> saquinho, caixa e folga).
  const acomodacao = percentualAcomodacao || "250";
  const somaVolume = automaticos.volumeM3 / (1 + (lerNumeroBrasileiro(String(acomodacao).replace("%", "")) ?? 250) / 100);
  const digitarPeso = (texto) => mudar(texto.trim() === "" ? { pesoBrutoKg: "", pesoBrutoManual: false } : { pesoBrutoKg: texto, pesoBrutoManual: true });
  const digitarVolume = (texto) => mudar(texto.trim() === "" ? { volumeM3: "", volumeManual: false } : { volumeM3: texto, volumeManual: true });
  // Digitado igual ao calculado volta a ser automatico ao sair do campo.
  const soltarPeso = () => {
    const v = lerNumeroBrasileiro(cenario.pesoBrutoKg);
    if (cenario.pesoBrutoManual && v !== null && Math.abs(v - automaticos.pesoBrutoKg) < 5e-4) mudar({ pesoBrutoKg: "", pesoBrutoManual: false });
  };
  const soltarVolume = () => {
    const v = lerNumeroBrasileiro(cenario.volumeM3);
    if (cenario.volumeManual && v !== null && Math.abs(v - automaticos.volumeM3) < 5e-5) mudar({ volumeM3: "", volumeManual: false });
  };

  // ---------- despesas fixas ----------
  const vistas = fixasDoCenario(fixas, cenario.fixas, valorDaDespesa);
  const semAMudanca = (id) => cenario.fixas.filter((m) => m.id !== id);
  function editarFixa(f, parcial) {
    if (f.estado === "EXTRA" || f.estado === "EDITADA") {
      mudar({ fixas: cenario.fixas.map((m) => (m.id === f.id ? { ...m, ...parcial } : m)) });
      return;
    }
    // Comum editada aqui vira mudanca deste cenario (ambar); os outros dois continuam com a comum.
    mudar({ fixas: [...semAMudanca(f.id), { id: f.id, estado: "EDITADA", nome: f.nome, moeda: f.moeda, valor: f.valor, entra: f.entra, natureza: f.natureza ?? "FIXA", ...parcial }] });
  }
  const voltarAoComum = (id) => mudar({ fixas: semAMudanca(id) });
  const tirarFixa = (f) => mudar({ fixas: f.estado === "EXTRA" ? semAMudanca(f.id) : [...semAMudanca(f.id), { id: f.id, estado: "REMOVIDA" }] });
  const adicionarFixa = () => mudar({ fixas: [...cenario.fixas, { id: novaChave(), estado: "EXTRA", nome: "", moeda: "BRL", valor: "", entra: "OUTRAS", natureza: "FIXA" }] });
  // "Aplicar aos 3": o valor deste cenario vira o comum, e a mudanca sai de todos (a linha fica preta nos 3).
  function aplicarAosTres(f) {
    const linha = { id: f.id, nome: f.nome, moeda: f.moeda, valor: f.valor, entra: f.entra, natureza: f.natureza ?? "FIXA" };
    mudarFormulario((atual) => ({
      fixas: atual.fixas.some((c) => c.id === f.id) ? atual.fixas.map((c) => (c.id === f.id ? { ...c, ...linha } : c)) : [...atual.fixas, { ...linha, chave: novaChave() }],
      cenarios: Object.fromEntries(Object.entries(atual.cenarios).map(([t, c]) => [t, { ...c, fixas: c.fixas.filter((m) => m.id !== f.id) }])),
    }));
  }
  function salvarComoPadrao() {
    setPadrao(null);
    let despesas;
    try {
      despesas = fixasParaEnvio(fixas);
    } catch (e) {
      setPadrao({ erro: e.message });
      return;
    }
    iniciarPadrao(async () => {
      const resposta = await salvarPadraoDasFixasAcao(despesas);
      setPadrao(resposta?.ok ? { ok: true } : { erro: resposta?.erro ?? "Não foi possível salvar o padrão." });
    });
  }

  const subtotalRota = totalEmReais(
    cenario.despesas.map((d) => ({ ...d, valor: valorDaDespesa(d.valor) })),
    taxa,
  );
  const subtotalFixas = totalEmReais(
    vistas.filter((f) => f.estado !== "REMOVIDA").map((f) => ({ ...f, valor: valorDaDespesa(f.valor) })),
    taxa,
  );
  // Todas as despesas deste cenario (rota + comuns que valem nele) divididas em fixas e as que variam com a carga.
  const naturezas = despesasPorNatureza(
    [...cenario.despesas, ...vistas.filter((f) => f.estado !== "REMOVIDA")].map((d) => ({ ...d, valor: valorDaDespesa(d.valor) })),
    taxa,
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <div>
        <label className="mb-4 inline-flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={cenario.ativo} onChange={(e) => mudar({ ativo: e.target.checked })} />
          Cenário ligado
        </label>

        {/* Cada medida anda com o seu acrescimo (pedido do dono em 05/12/2026): a faixa mostra que os dois se completam. */}
        <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className={PAR}>
            <Campo
              rotulo="Peso bruto (kg)"
              ajuda={cenario.pesoBrutoManual ? `Digitado. Soma dos itens: ${numeroCurto(somaPeso)} kg + ${percentual}% = ${numeroCurto(automaticos.pesoBrutoKg)} kg. Apague para voltar ao calculado.` : `Soma dos itens: ${numeroCurto(somaPeso)} kg + ${percentual}%.`}
            >
              <input
                value={cenario.pesoBrutoManual ? cenario.pesoBrutoKg : pesoAuto}
                onChange={(e) => digitarPeso(e.target.value)}
                onBlur={soltarPeso}
                inputMode="decimal"
                className={`${campo} text-right tabular-nums ${cenario.pesoBrutoManual ? DIGITADO : ""}`}
              />
            </Campo>
            <Campo rotulo="+ % emb." ajuda="Acréscimo de embalagem (caixas, paletes) sobre o peso dos itens. Vale para os 3 cenários. O item com peso com embalagem no cadastro fica de fora.">
              <input value={percentualEmbalagem} onChange={(e) => aoMudarPercentual(e.target.value)} inputMode="decimal" placeholder="15" className={`${campo} text-right tabular-nums`} />
            </Campo>
          </div>
          <div className={PAR}>
            <Campo
              rotulo="Volume (m³)"
              ajuda={cenario.volumeManual ? `Digitado. Soma dos itens: ${numeroCurto(somaVolume)} m³ + ${acomodacao}% de acomodação = ${numeroCurto(automaticos.volumeM3)} m³. Apague para voltar ao calculado.` : `Soma da coluna m³ dos itens: ${numeroCurto(somaVolume)} m³ + ${acomodacao}% de acomodação.`}
            >
              <input
                value={cenario.volumeManual ? cenario.volumeM3 : volumeAuto}
                onChange={(e) => digitarVolume(e.target.value)}
                onBlur={soltarVolume}
                inputMode="decimal"
                className={`${campo} text-right tabular-nums ${cenario.volumeManual ? DIGITADO : ""}`}
              />
            </Campo>
            <Campo rotulo="+ % acom." ajuda="Acomodação: quanto o volume embarcado passa do volume das peças (saquinhos, caixas e folga). 250% = 3,5 vezes a medida das peças. Vale para os 3 cenários; troque pelo volume do packing list quando tiver. O item com medidas com embalagem no cadastro fica de fora.">
              <input value={percentualAcomodacao} onChange={(e) => aoMudarAcomodacao(e.target.value)} inputMode="decimal" placeholder="250" className={`${campo} text-right tabular-nums`} />
            </Campo>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {!maritimo && (
            <Campo rotulo="Divisor" ajuda={`Peso volumétrico = m³ × divisor. Cobra-se o maior entre o peso bruto e o volumétrico. Padrão do ${NOME_DO_CENARIO[tipo]}: ${DIVISOR_PADRAO[tipo]}.`}>
              <input value={cenario.divisor} onChange={(e) => mudar({ divisor: e.target.value })} inputMode="numeric" placeholder={String(DIVISOR_PADRAO[tipo])} className={`${campo} text-right tabular-nums`} />
            </Campo>
          )}
          <Campo rotulo={maritimo ? "Tarifa (US$/m³)" : "Tarifa (US$/kg)"} ajuda={maritimo ? AJUDA_TARIFA_MARITIMA : AJUDA_TARIFA_AEREA}>
            <input value={cenario.tarifaUsd} onChange={(e) => mudar({ tarifaUsd: e.target.value })} inputMode="decimal" className={`${campo} text-right tabular-nums`} />
          </Campo>
          <Campo rotulo="Seguro (US$)">
            <input value={cenario.seguroUsd} onChange={(e) => mudar({ seguroUsd: e.target.value })} inputMode="decimal" className={`${campo} text-right tabular-nums`} />
          </Campo>
          <Campo rotulo="IOF (%)" ajuda="Incide sobre o frete, como na planilha da CBW. Marque a opção abaixo para incluir também a mercadoria.">
            <input value={cenario.iofPercentual} onChange={(e) => mudar({ iofPercentual: e.target.value })} inputMode="decimal" className={`${campo} text-right tabular-nums`} />
          </Campo>
          {courier && (
            <Campo rotulo="ICMS da remessa (%)" ajuda="Alíquota única do ICMS na remessa simplificada. O imposto de importação do courier é de 60%.">
              <input value={cenario.icmsRemessa} onChange={(e) => mudar({ icmsRemessa: e.target.value })} inputMode="decimal" className={`${campo} text-right tabular-nums`} />
            </Campo>
          )}
        </div>
        <label className="mt-2 inline-flex items-center gap-2 text-sm">
          <input type="checkbox" checked={cenario.iofSobreMercadoria} onChange={(e) => mudar({ iofSobreMercadoria: e.target.checked })} />
          IOF também sobre a mercadoria
        </label>

        {/* ---------- Despesas da rota ---------- */}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <h3 className="mr-auto flex items-center gap-1.5 text-sm font-semibold">
            Despesas da rota
            <BolhaDeAjuda
              variante="inline"
              texto={
                <>
                  <span className="block">Só deste cenário (taxas do agente, armazenagem).</span>
                  <span className="block">Frete: soma ao frete e paga imposto.</span>
                  <span className="block">Base do ICMS: entra só na base do ICMS{courier ? " (no courier conta como custo)" : ""}.</span>
                  <span className="block">Outras: custo do estudo, sem imposto.</span>
                  <span className="block">Última coluna: Fixa (igual qualquer que seja a carga) ou o que a faz variar (Peso, Valor, NCMs).</span>
                </>
              }
            />
          </h3>
          <button
            type="button"
            onClick={() => setJanela("aplicar")}
            disabled={modelos.length === 0}
            title={modelos.length === 0 ? "Nenhum modelo salvo para este cenário" : undefined}
            className="rounded-md border border-borda px-2.5 py-1 text-sm hover:bg-fundo disabled:opacity-50"
          >
            Aplicar modelo
          </button>
          <button
            type="button"
            onClick={() => setJanela("salvar")}
            disabled={cenario.despesas.length === 0}
            title={cenario.despesas.length === 0 ? "Sem despesas para salvar" : undefined}
            className="rounded-md border border-borda px-2.5 py-1 text-sm hover:bg-fundo disabled:opacity-50"
          >
            Salvar como modelo
          </button>
        </div>
        <ul className="mt-2 space-y-1.5">
          {cenario.despesas.map((d) => (
            <li key={d.chave} className={LINHA}>
              <CamposDaDespesa d={d} aoMudar={(parcial) => mudarDespesa(d.chave, parcial)} />
              <button type="button" onClick={() => mudar({ despesas: cenario.despesas.filter((x) => x.chave !== d.chave) })} aria-label="Remover a despesa" title="Remover a despesa" className="justify-self-start rounded p-1 text-suave hover:bg-fundo hover:text-red-600">
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex items-center justify-between gap-2">
          <button type="button" onClick={() => mudar({ despesas: [...cenario.despesas, despesaParaFormulario({})] })} className="inline-flex items-center gap-1.5 rounded-md border border-borda px-2.5 py-1 text-sm hover:bg-fundo">
            <Plus size={14} aria-hidden="true" /> Adicionar despesa
          </button>
          <span className="text-sm text-suave">
            Subtotal <span className="font-semibold tabular-nums text-texto">{emDinheiro(subtotalRota)}</span>
          </span>
        </div>

        {/* ---------- Despesas fixas (comuns aos 3) ---------- */}
        <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-borda pt-4">
          <h3 className="mr-auto flex items-center gap-1.5 text-sm font-semibold">
            Despesas comuns aos 3 cenários
            <BolhaDeAjuda
              variante="inline"
              texto={
                <>
                  <span className="block">Iguais nos 3 cenários (despachante, consultoria): preto.</span>
                  <span className="block">Mudada aqui: âmbar, vale só neste cenário. ↺ volta ao comum; ×3 aplica a mudança aos 3 cenários.</span>
                  <span className="block">&quot;Salvar como padrão&quot; vale para os estudos novos.</span>
                </>
              }
            />
          </h3>
          {padrao?.ok && (
            <span className="inline-flex items-center gap-1 text-sm text-emerald-700">
              <Check size={14} aria-hidden="true" /> Padrão salvo
            </span>
          )}
          <button
            type="button"
            onClick={salvarComoPadrao}
            disabled={salvandoPadrao || fixas.length === 0}
            title={fixas.length === 0 ? "Sem despesas comuns para salvar" : "As despesas comuns viram o padrão dos estudos novos"}
            className="rounded-md border border-borda px-2.5 py-1 text-sm hover:bg-fundo disabled:opacity-50"
          >
            Salvar como padrão
          </button>
        </div>
        {padrao?.erro && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {padrao.erro}
          </p>
        )}
        <ul className="mt-2 space-y-1.5">
          {vistas.map((f) => {
            const removida = f.estado === "REMOVIDA";
            const ambar = f.estado === "EDITADA" || f.estado === "EXTRA";
            return (
              <li key={f.id} className={`${LINHA} ${removida ? "opacity-50" : ""}`} title={f.estado === "EDITADA" ? textoDaComum(f.comum) : f.estado === "EXTRA" ? "Só deste cenário" : removida ? "Tirada deste cenário" : undefined}>
                <CamposDaDespesa d={f} aoMudar={(parcial) => editarFixa(f, parcial)} riscada={removida} cor={ambar ? `!border-amber-400 ${DIGITADO}` : ""} />
                <div className="flex items-center">
                  {(removida || f.estado === "EDITADA") && (
                    <button type="button" onClick={() => voltarAoComum(f.id)} aria-label="Voltar ao comum" title={f.estado === "EDITADA" ? `Voltar ao comum (${textoDaComum(f.comum)})` : "Voltar ao comum"} className="rounded p-1 text-suave hover:bg-fundo hover:text-texto">
                      <RotateCcw size={14} />
                    </button>
                  )}
                  {ambar && (
                    <button type="button" onClick={() => aplicarAosTres(f)} aria-label="Aplicar aos 3 cenários" title="Aplicar aos 3 cenários" className="rounded px-1 text-xs font-semibold text-acento hover:bg-fundo">
                      ×3
                    </button>
                  )}
                  {!removida && (
                    <button type="button" onClick={() => tirarFixa(f)} aria-label="Tirar deste cenário" title={f.estado === "EXTRA" ? "Remover a despesa" : "Tirar deste cenário"} className="rounded p-1 text-suave hover:bg-fundo hover:text-red-600">
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="mt-2 flex items-center justify-between gap-2">
          <button type="button" onClick={adicionarFixa} className="inline-flex items-center gap-1.5 rounded-md border border-borda px-2.5 py-1 text-sm hover:bg-fundo">
            <Plus size={14} aria-hidden="true" /> Adicionar despesa comum
          </button>
          <span className="text-sm text-suave">
            Subtotal <span className="font-semibold tabular-nums text-texto">{emDinheiro(subtotalFixas)}</span>
          </span>
        </div>
        <p className="mt-3 flex flex-wrap justify-end gap-x-3 border-t border-borda pt-3 text-sm text-suave">
          <span>
            Fixas <span className="font-semibold tabular-nums text-texto">{emDinheiro(naturezas.totalFixas)}</span>
          </span>
          <span>
            Variam com a carga <span className="font-semibold tabular-nums text-texto">{emDinheiro(naturezas.totalVariaveis)}</span>
          </span>
        </p>
      </div>

      <div>
        {!cenario.ativo && <p className="rounded-md border border-borda bg-fundo px-3 py-3 text-sm text-suave">Cenário desligado: não entra na comparação.</p>}
        {calculo?.erro && (
          <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {calculo.erro}
          </p>
        )}
        {resultado && (
          <div>
            <p className="mb-3 text-sm">
              <span className="text-suave">{maritimo ? "Cobrado (W/M):" : "Peso cobrado:"}</span>{" "}
              <span className="font-semibold tabular-nums">
                {numeroCurto(resultado.cobrado.quantidade)} {maritimo ? "m³" : "kg"}
              </span>
              {maritimo && <span className="text-suave"> {resultado.cobrado.porVolume ? "(pelo volume)" : "(pelo peso)"}</span>}
            </p>
            {resultado.avisos.length > 0 && (
              <ul className="mb-3 space-y-1.5">
                {resultado.avisos.map((aviso) => (
                  <li key={aviso.codigo} className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                    <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                    {aviso.texto}
                  </li>
                ))}
              </ul>
            )}
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-borda text-left text-xs uppercase tracking-wide text-suave">
                  <th className="py-2 font-medium">Regime</th>
                  <th className="py-2 text-right font-medium">Total</th>
                  <th className="py-2 text-right font-medium">Multiplicador</th>
                </tr>
              </thead>
              <tbody>
                {REGIMES.map(([chave, rotulo]) => (
                  <tr key={chave} className="border-b border-borda/60">
                    <td className="py-2">{rotulo}</td>
                    <td className="py-2 text-right text-base font-semibold tabular-nums">{emDinheiro(resultado.totais[chave])}</td>
                    <td className="py-2 text-right tabular-nums">{multiplicador(resultado.multiplicador[chave])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-suave">Mercadoria {emDinheiro(resultado.totais.mercadoria)}</p>
          </div>
        )}
      </div>

      {janela === "aplicar" && (
        <JanelaAplicarModelo
          tipo={tipo}
          modelos={modelos}
          podeExcluir={podeExcluirModelo}
          aoAplicar={(modelo) => {
            mudar({ despesas: (modelo.despesas ?? []).map(despesaParaFormulario) });
            setJanela(null);
          }}
          aoExcluido={(id) => aoMudarModelos((atuais) => atuais.filter((m) => m.id !== id))}
          aoFechar={() => setJanela(null)}
        />
      )}
      {janela === "salvar" && (
        <JanelaSalvarModelo
          tipo={tipo}
          despesas={cenario.despesas}
          modelos={modelos}
          aoSalvo={(salvo) => {
            aoMudarModelos((atuais) => [...atuais.filter((m) => m.id !== salvo.id), salvo]);
            setJanela(null);
          }}
          aoFechar={() => setJanela(null)}
        />
      )}
    </div>
  );
}
