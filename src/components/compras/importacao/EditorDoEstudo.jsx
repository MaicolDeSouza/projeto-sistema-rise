"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";

import { salvarEstudoAcao } from "@/app/compras/importacao/acoes";
import SeloSomenteLeitura from "@/components/acessos/SeloSomenteLeitura";
import { BarraDeAbas, Painel } from "@/components/cadastros/Abas";
import Pergunta from "@/components/compras/Pergunta";
import { marcarTelaIniciada } from "@/components/mercados/NavegacaoDoTopo";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { SetaParaLista } from "@/components/ui/ListaLembrada";
import { PERCENTUAL_ACOMODACAO_PADRAO, PERCENTUAL_EMBALAGEM_PADRAO, pesoComEmbalagem, volumeComAcomodacao } from "@/lib/importacao/automaticos";
import { calcularCenario } from "@/lib/importacao/calculo";
import {
  automaticosDoFormulario,
  cenarioParaConta,
  cenarioParaEnvio,
  cenarioParaFormulario,
  emPercentual,
  emTexto,
  fixaParaFormulario,
  fixasParaEnvio,
  itemParaConta,
  itemParaEnvio,
  itemParaFormulario,
} from "@/lib/importacao/formulario";
import { lerNumeroBrasileiro, percentualParaFracao } from "@/lib/importacao/numeros";
import { lerListaDaTela, pedirVoltaNaRolagem } from "@/lib/ultimaListaDaTela";
import { regimeEmMinusculo } from "@/lib/importacao/comparativo";
import AbaAnexos from "./AbaAnexos";
import AbaCenario from "./AbaCenario";
import AbaComparativo from "./AbaComparativo";
import AbaItens from "./AbaItens";

const TIPOS = ["AEREO", "MARITIMO", "COURIER"];
// O formulario sem a marca do riscado: so o riscado mudou nao segura o PDF/Excel nem o "Tirar do pedido também".
const semRiscado = (form) => JSON.stringify({ ...form, itens: form.itens.map((i) => ({ ...i, simulado: false })) });
const rotuloDoNumero = (numero) => `EI-${String(numero).padStart(4, "0")}`;
const dataCurta = (valor) => (valor ? new Date(valor).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : null);
const entrada = "rounded-md border border-borda bg-fundo px-2.5 py-1.5 text-sm outline-none focus:border-acento disabled:opacity-60";

function formularioInicial(estudo, itens, cenarios, tabela) {
  return {
    titulo: estudo.titulo,
    cotacao: emTexto(estudo.cotacao),
    cotacaoData: estudo.cotacaoData ?? null,
    embalagemUsd: Number(estudo.embalagemUsd) > 0 ? emTexto(estudo.embalagemUsd) : "",
    observacao: estudo.observacao ?? "",
    rateio: estudo.rateio,
    regimeDaVisao: regimeEmMinusculo(estudo.regimeDaVisao),
    percentualEmbalagem: emPercentual(estudo.percentualEmbalagem ?? PERCENTUAL_EMBALAGEM_PADRAO),
    percentualAcomodacao: emPercentual(estudo.percentualAcomodacao ?? PERCENTUAL_ACOMODACAO_PADRAO),
    fixas: (estudo.despesasFixas ?? []).map(fixaParaFormulario),
    itens: itens.map((i) => itemParaFormulario(i, tabela)),
    cenarios: Object.fromEntries(TIPOS.map((tipo) => [tipo, cenarioParaFormulario(cenarios.find((c) => c.tipo === tipo) ?? { tipo })])),
  };
}

const fracaoDoPercentual = (texto, padrao = PERCENTUAL_EMBALAGEM_PADRAO) => {
  const p = lerNumeroBrasileiro(String(texto ?? "").replace("%", ""));
  return p === null ? padrao : percentualParaFracao(p);
};

/**
 * As contas de cada cenario ligado, separadas: um ICMS de 100% no courier nao pode esconder o aereo. `fora` (chaves) sao os
 * itens que a simulacao tirou: saem da conta, e o peso bruto e o volume digitados perdem a parte deles (+ % de embalagem).
 */
function contar({ f, itensConta, taxa, embalagemUsd, fora = null }) {
  const itens = fora ? itensConta.filter((i) => !fora.has(i.id)) : itensConta;
  const automaticos = automaticosDoFormulario(itens, f.percentualEmbalagem, f.percentualAcomodacao);
  const tirados = fora ? itensConta.filter((i) => fora.has(i.id)) : [];
  // As mesmas contas do automatico: o item que veio com a medida embalada do cadastro sai sem os % (09/12/2026).
  const menosPeso = pesoComEmbalagem(tirados, fracaoDoPercentual(f.percentualEmbalagem));
  const menosVolume = volumeComAcomodacao(tirados, fracaoDoPercentual(f.percentualAcomodacao, PERCENTUAL_ACOMODACAO_PADRAO));
  const saida = {};
  for (const tipo of TIPOS) {
    const cenario = f.cenarios[tipo];
    if (!cenario.ativo) continue;
    try {
      const conta = cenarioParaConta(cenario, { comuns: f.fixas, automaticos });
      if (fora && cenario.pesoBrutoManual) conta.pesoBrutoKg = Math.max(0, conta.pesoBrutoKg - menosPeso);
      if (fora && cenario.volumeManual) conta.volumeM3 = Math.max(0, conta.volumeM3 - menosVolume);
      saida[tipo] = { resultado: calcularCenario({ taxa: taxa ?? 0, embalagemUsd, rateio: f.rateio, itens, cenario: conta }), volumeM3: conta.volumeM3, despesas: conta.despesas };
    } catch (e) {
      saida[tipo] = { erro: e.message };
    }
  }
  return saida;
}

/**
 * O estudo de importação. Nesta tela o operador precisa ver primeiro o custo final e o multiplicador de cada cenário, e a
 * ação principal é Salvar. A conta roda AQUI, a cada tecla (`calcularCenario` é pura): o servidor só grava e, ao reabrir,
 * a conta de `lerEstudo` é a mesma. O formulário guarda o texto digitado; a conversão para número brasileiro e para
 * fração fica em `lib/importacao/formulario.js`.
 */
export default function EditorDoEstudo({
  estudo,
  itens,
  cenarios,
  modelos: modelosIniciais,
  tabela,
  info: infoInicial,
  anexos,
  pedidoDeOrigem,
  podeEditar,
  podeExcluir,
  podeEditarPedido,
  podeExcluirModelo,
}) {
  const router = useRouter();
  const [base, setBase] = useState(() => formularioInicial(estudo, itens, cenarios, tabela));
  const [f, setF] = useState(base);
  const [modelos, setModelos] = useState(modelosIniciais);
  // Foto, nome e codigo no Rise e custo de hoje: por chave do item gravado, e por "produto:<id>" para o que a busca traz.
  const [info, setInfo] = useState(infoInicial ?? {});
  const [aba, setAba] = useState("itens");
  const [erro, setErro] = useState(null);
  const [salvo, setSalvo] = useState(false);
  const [saindo, setSaindo] = useState(false);
  const [quantosAnexos, setQuantosAnexos] = useState(anexos.length);
  const [ocupado, iniciar] = useTransition();
  const alterado = useMemo(() => JSON.stringify(f) !== JSON.stringify(base), [f, base]);
  const somenteLeitura = !podeEditar;

  useEffect(() => {
    if (!alterado) return undefined;
    const avisar = (evento) => evento.preventDefault();
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [alterado]);

  const mudar = (parcial) => {
    setSalvo(false);
    setF((atual) => ({ ...atual, ...(typeof parcial === "function" ? parcial(atual) : parcial) }));
  };
  const mudarCenario = (tipo, parcial) =>
    mudar((atual) => ({ cenarios: { ...atual.cenarios, [tipo]: { ...atual.cenarios[tipo], ...(typeof parcial === "function" ? parcial(atual.cenarios[tipo]) : parcial) } } }));

  const taxa = lerNumeroBrasileiro(f.cotacao);
  const embalagemUsd = lerNumeroBrasileiro(f.embalagemUsd) ?? 0;
  const itensConta = useMemo(() => f.itens.map((item) => itemParaConta(item, tabela)), [f.itens, tabela]);
  const automaticos = useMemo(() => automaticosDoFormulario(itensConta, f.percentualEmbalagem, f.percentualAcomodacao), [itensConta, f.percentualEmbalagem, f.percentualAcomodacao]);
  const calculos = useMemo(() => contar({ f, itensConta, taxa, embalagemUsd }), [f, itensConta, taxa, embalagemUsd]);
  // O riscado ("Sem") mora no proprio item e e gravado no Salvar (Opcao 1 do dono, 06/12/2026): ao reabrir volta riscado.
  // Item que saiu da lista leva a marca junto.
  const simuladosValidos = useMemo(() => new Set(f.itens.filter((i) => i.simulado).map((i) => i.chave)), [f.itens]);
  const setSimulados = (proximo) => {
    setSalvo(false);
    setF((atual) => {
      const antes = new Set(atual.itens.filter((i) => i.simulado).map((i) => i.chave));
      const novo = typeof proximo === "function" ? proximo(antes) : proximo;
      return { ...atual, itens: atual.itens.map((i) => (Boolean(i.simulado) === novo.has(i.chave) ? i : { ...i, simulado: novo.has(i.chave) })) };
    });
  };
  // So o riscado mudou: o Salvar e o "Sair sem salvar?" valem, mas o PDF/Excel e o "Tirar do pedido também" nao esperam o
  // Salvar (a carga inteira gravada e a mesma).
  const alteradoAlemDoRiscado = useMemo(() => semRiscado(f) !== semRiscado(base), [f, base]);
  const simulacao = useMemo(
    () => (simuladosValidos.size ? contar({ f, itensConta, taxa, embalagemUsd, fora: simuladosValidos }) : null),
    [simuladosValidos, f, itensConta, taxa, embalagemUsd],
  );

  // A informacao de tela de um item: a gravada (pela chave), a do produto que a busca trouxe, ou so a foto da lista.
  const infoDoItem = (item) => info[item.chave] ?? (item.produtoId ? info[`produto:${item.produtoId}`] : null) ?? (item.fotoUrl ? { fotoUrl: item.fotoUrl } : null);

  function montarEnvio(form) {
    const t = lerNumeroBrasileiro(form.cotacao);
    if (t === null) throw new Error("A cotação do dólar precisa ser um número, como 5,6065.");
    const auto = automaticosDoFormulario(
      form.itens.map((item) => itemParaConta(item, tabela)),
      form.percentualEmbalagem,
      form.percentualAcomodacao,
    );
    return {
      cabecalho: {
        titulo: form.titulo,
        cotacao: t,
        cotacaoData: form.cotacaoData,
        embalagemUsd: lerNumeroBrasileiro(form.embalagemUsd) ?? 0,
        observacao: form.observacao,
        rateio: form.rateio,
        regimeDaVisao: form.regimeDaVisao.toUpperCase(),
        percentualEmbalagem: fracaoDoPercentual(form.percentualEmbalagem),
        percentualAcomodacao: fracaoDoPercentual(form.percentualAcomodacao, PERCENTUAL_ACOMODACAO_PADRAO),
        despesasFixas: fixasParaEnvio(form.fixas),
      },
      itens: form.itens.map(itemParaEnvio),
      cenarios: TIPOS.map((tipo) => cenarioParaEnvio(form.cenarios[tipo], auto)),
    };
  }

  /** Salva o formulario (ou o `outro`, quando a acao ja mudou a lista: "Tirar do pedido também"). */
  function salvar(outro = null) {
    const form = outro ?? f;
    setErro(null);
    let envio;
    try {
      envio = montarEnvio(form);
    } catch (e) {
      setErro(e.message);
      return;
    }
    iniciar(async () => {
      const resposta = await salvarEstudoAcao(estudo.id, envio);
      if (!resposta?.ok) {
        setErro(resposta?.erro ?? "Não foi possível salvar o estudo.");
        return;
      }
      setBase(form);
      setF(form);
      setSalvo(true);
    });
  }

  const irParaALista = () => {
    marcarTelaIniciada();
    pedirVoltaNaRolagem("/compras/importacao");
    router.push(lerListaDaTela("/compras/importacao"), { scroll: false });
  };
  const aoCancelar = () => (alterado ? setSaindo(true) : irParaALista());

  // A data so vale para a cotacao que veio do PTAX: digitada a mao, deixa de valer.
  const mudarCotacao = (texto) => mudar({ cotacao: texto, cotacaoData: texto === emTexto(estudo.cotacao) ? estudo.cotacaoData ?? null : null });
  const data = dataCurta(f.cotacaoData);

  const abas = [
    { id: "itens", rotulo: "Itens" },
    { id: "AEREO", rotulo: "Aéreo" },
    { id: "MARITIMO", rotulo: "Marítimo" },
    { id: "COURIER", rotulo: "Courier" },
    { id: "comparativo", rotulo: "Comparativo" },
    { id: "anexos", rotulo: `Anexos (${quantosAnexos})` },
  ];

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <SetaParaLista caminho="/compras/importacao" rotulo="Voltar aos estudos" antes={() => (alterado ? (setSaindo(true), false) : true)} />
            <span className="whitespace-nowrap text-2xl font-semibold tracking-tight">{rotuloDoNumero(estudo.numero)} ·</span>
            <input
              value={f.titulo}
              onChange={(evento) => mudar({ titulo: evento.target.value })}
              disabled={somenteLeitura}
              maxLength={120}
              aria-label="Título do estudo"
              className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-2xl font-semibold tracking-tight outline-none hover:border-borda focus:border-acento"
            />
            {somenteLeitura && <SeloSomenteLeitura titulo="Você pode ver os estudos, mas não mexer neles." />}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <span className="text-suave">
              Fornecedor: <span className="text-texto">{estudo.fornecedor?.nome ?? "—"}</span>
            </span>
            <label className="flex items-center gap-2">
              <span className="font-medium">Dólar (R$)</span>
              <input value={f.cotacao} onChange={(evento) => mudarCotacao(evento.target.value)} disabled={somenteLeitura} inputMode="decimal" className={`${entrada} w-24 text-right tabular-nums`} />
              <span className="text-xs text-suave">{data ? `PTAX de ${data}` : f.cotacao === emTexto(estudo.cotacao) && estudo.cotacaoOrigem === "fixa" ? "valor fixo" : "digitado"}</span>
              <BolhaDeAjuda variante="inline" texto="Todo valor em dólar vira reais por esta cotação, como a CBW faz. Vem do PTAX do dia e pode ser trocada para simular." />
            </label>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {salvo && !alterado && (
            <span className="inline-flex items-center gap-1 text-sm text-emerald-700">
              <Check size={15} aria-hidden="true" /> Salvo
            </span>
          )}
          {podeEditar && (
            <button type="button" onClick={() => salvar()} disabled={ocupado} className="inline-flex items-center gap-1.5 rounded-md bg-acento px-4 py-2 text-sm font-semibold text-white transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] disabled:opacity-50">
              {ocupado && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
              Salvar
            </button>
          )}
          <button type="button" onClick={aoCancelar} className="rounded-md border border-borda px-4 py-2 text-sm hover:bg-fundo">
            {podeEditar ? "Cancelar" : "Voltar"}
          </button>
        </div>
      </div>

      {erro && (
        <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {erro}
        </p>
      )}

      <div className="rounded-lg border border-borda bg-superficie">
        <BarraDeAbas abas={abas} aba={aba} aoMudar={setAba} comErro={() => false} />
        <div className="p-4">
          <Painel id="itens" aba={aba} somenteLeitura={somenteLeitura}>
            <AbaItens
              f={f}
              mudar={mudar}
              tabela={tabela}
              taxa={taxa ?? 0}
              itensConta={itensConta}
              fornecedorId={estudo.fornecedor?.id ?? null}
              infoDoItem={infoDoItem}
              aoTrazerInfo={(novas) => setInfo((atual) => ({ ...atual, ...novas }))}
              estudoId={estudo.id}
              alterado={alterado}
            />
          </Painel>
          {TIPOS.map((tipo) => (
            <Painel key={tipo} id={tipo} aba={aba} somenteLeitura={somenteLeitura}>
              <AbaCenario
                cenario={f.cenarios[tipo]}
                mudar={(parcial) => mudarCenario(tipo, parcial)}
                calculo={calculos[tipo]}
                modelos={modelos.filter((m) => m.tipo === tipo)}
                aoMudarModelos={setModelos}
                podeExcluirModelo={podeExcluirModelo}
                automaticos={automaticos}
                percentualEmbalagem={f.percentualEmbalagem}
                aoMudarPercentual={(percentualEmbalagem) => mudar({ percentualEmbalagem })}
                percentualAcomodacao={f.percentualAcomodacao}
                aoMudarAcomodacao={(percentualAcomodacao) => mudar({ percentualAcomodacao })}
                fixas={f.fixas}
                mudarFormulario={mudar}
                taxa={taxa ?? 0}
              />
            </Painel>
          ))}
          <Painel id="comparativo" aba={aba} somenteLeitura={somenteLeitura}>
            <AbaComparativo
              estudoId={estudo.id}
              calculos={calculos}
              simulacao={simulacao}
              itens={f.itens}
              itensConta={itensConta}
              infoDoItem={infoDoItem}
              taxa={taxa ?? 0}
              regime={f.regimeDaVisao}
              aoMudarRegime={(regimeDaVisao) => mudar({ regimeDaVisao })}
              alterado={alteradoAlemDoRiscado}
              simulados={simuladosValidos}
              aoMudarSimulados={setSimulados}
              podeEditar={podeEditar}
              pedidoDeOrigem={pedidoDeOrigem}
              podeEditarPedido={podeEditarPedido}
              aoTirarDoEstudo={(chaves, salvarJunto) => {
                const novo = { ...f, itens: f.itens.filter((i) => !chaves.has(i.chave)) };
                if (salvarJunto) salvar(novo);
                else mudar({ itens: novo.itens });
              }}
            />
          </Painel>
          <Painel id="anexos" aba={aba} somenteLeitura={false}>
            <AbaAnexos estudoId={estudo.id} anexosIniciais={anexos} podeExcluir={podeExcluir} aoMudarQuantos={setQuantosAnexos} />
          </Painel>
        </div>
      </div>

      {saindo && (
        <Pergunta titulo="Sair sem salvar?" confirmar="Sair sem salvar" recuar="Continuar editando" destrutiva aoRecuar={() => setSaindo(false)} aoConfirmar={irParaALista}>
          O que você mudou neste estudo ainda não foi salvo.
        </Pergunta>
      )}
    </>
  );
}
