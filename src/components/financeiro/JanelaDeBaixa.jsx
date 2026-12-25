"use client";

import { useRef, useState } from "react";
import { Paperclip, X } from "lucide-react";

import { lerContaAcao, receberContaAcao, receberContasAcao } from "@/app/financeiro/receber/acoes";
import Janela from "@/components/ferramentas/licencas/Janela";
import { CLASSE_BOTAO, CLASSE_PRINCIPAL } from "@/components/ferramentas/licencas/formato";
import CampoComLista from "@/components/propostas/CampoComLista";
import ConclusaoDoEnvio from "@/components/ui/ConclusaoDoEnvio";
import { emDinheiro } from "@/lib/dinheiro";
import { validarBaixa } from "@/lib/financeiro/regras";
import { FORMAS_DE_PAGAMENTO, dataBR, hojeEmSaoPaulo } from "@/lib/propostas/regras";

import { CAMPO, Campo, CampoDeDinheiro } from "./Campos";
import { valorDepoisDaMudanca } from "./contasDaJanela";
import { ACEITA_NO_ANEXO, PALAVRAS, chamar, enviarAnexo, erroDoArquivo, podeSerRecebida, quantasContas, resumoDaConta, somaDoQueFalta, valorDoCampo, valorParaCampo } from "./formato";

const ROTULO_DO_ANDAMENTO = { recebendo: "Recebendo…", enviando: "Enviando o comprovante…" };
const FORMAS = FORMAS_DE_PAGAMENTO.filter((forma) => forma !== "A combinar").map((nome) => ({ id: nome, nome }));

/**
 * Receber uma conta (inteira ou em parte) ou varias de uma vez (spec 2026-12-25-contas-a-receber-design.md, secao 7). O operador
 * ve primeiro quanto falta e de quem; a acao principal e receber.
 *
 * O que faltava na tela vai junto (`faltaVista`): se outra pessoa recebeu nesse meio-tempo, a janela rele e mostra o valor novo,
 * em vez de receber de novo.
 *
 * @param {{ contas: object[], contasBancarias: object[], podeAnexar?: boolean, tipo?: string, aoFechar: () => void,
 *   aoReceber?: (quitadas: string[]) => void, aoVerAnexos: (contaId: string) => void }} props
 */
export default function JanelaDeBaixa({ contas: iniciais, contasBancarias, podeAnexar = false, tipo = "RECEBER", aoFechar, aoReceber, aoVerAnexos }) {
  const palavras = PALAVRAS[tipo];
  const emLote = iniciais.length > 1;
  const [contas, setContas] = useState(iniciais);
  const [hoje] = useState(() => hojeEmSaoPaulo());
  const [campos, setCampos] = useState(() => ({
    data: hoje,
    valor: emLote ? "" : valorParaCampo(iniciais[0].falta),
    // No lote cada conta tem a forma dela: vazio mantem a de cada uma.
    forma: emLote ? "" : (iniciais[0].forma ?? ""),
    contaBancariaId: "",
    observacao: "",
  }));
  const [mexeu, setMexeu] = useState(false);
  const [arquivo, setArquivo] = useState(null);
  const [recusas, setRecusas] = useState({});
  const [erro, setErro] = useState(null);
  // null, "recebendo" ou "enviando" (o comprovante, com o recebimento ja gravado).
  const [ocupado, setOcupado] = useState(null);
  const [feito, setFeito] = useState(null);
  const entrada = useRef(null);

  const mudar = (campo, valor) => {
    setMexeu(true);
    setCampos((atuais) => ({ ...atuais, [campo]: valor }));
  };

  const [conta] = contas;
  const recebiveis = contas.filter(podeSerRecebida);
  const valor = valorDoCampo(campos.valor);
  const motivo = porQueNao();
  const falta = emLote ? somaDoQueFalta(recebiveis) : emDinheiro(conta.falta);
  const parcial = !emLote && !motivo && valor < conta.falta;

  function porQueNao() {
    if (emLote) {
      return recebiveis.length === 0 ? "Nenhuma destas contas tem valor a receber." : validarBaixa({ valor: recebiveis[0].falta, data: campos.data }, recebiveis[0], hoje).erro;
    }
    if (conta.status === "QUITADA") return "Esta conta já está recebida.";
    if (valor === null && campos.valor.trim()) return "Não entendi o valor. Escreva como 1.234,56.";
    return validarBaixa({ valor, data: campos.data }, conta, hoje).erro;
  }

  /** A conta como esta agora; a que nao da para ler fica como estava. */
  async function reler(ids) {
    const novas = {};
    for (const id of ids) {
      const lida = await chamar(() => lerContaAcao(id));
      if (lida.ok) novas[id] = lida.conta;
    }
    setContas((atuais) => atuais.map((antiga) => novas[antiga.id] ?? antiga));
    return novas;
  }

  async function receberUma() {
    const resposta = await chamar(() => receberContaAcao(conta.id, { ...campos, valor, faltaVista: conta.falta }));
    if (!resposta.ok) {
      setErro(resposta.erro);
      if (resposta.mudou) {
        const { [conta.id]: agora } = await reler([conta.id]);
        if (agora) {
          const novo = valorDepoisDaMudanca(campos.valor, conta.falta, agora.falta);
          setCampos((atuais) => ({ ...atuais, valor: novo }));
          if (!novo) setErro(`${resposta.erro} Veja em Recebimentos se este já entrou antes de digitar o valor de novo.`);
        }
      }
      return;
    }
    // Primeiro o recebimento, depois o arquivo: o comprovante que nao sobe nao pode desfazer dinheiro que entrou.
    if (arquivo) setOcupado("enviando");
    const anexo = arquivo ? await enviarAnexo(conta.id, "COMPROVANTE", arquivo) : null;
    setFeito({
      titulo: `${palavras.feito} ${emDinheiro(resposta.baixa.valor)} ${palavras.preposicao} ${conta.nomeDaPessoa}`,
      mensagem: resposta.conta.falta > 0 ? `Ainda falta ${emDinheiro(resposta.conta.falta)}.` : "Conta recebida por inteiro.",
      semAnexo: anexo && !anexo.ok ? anexo.erro : null,
      quitadas: resposta.conta.falta > 0 ? [] : [conta.id],
    });
  }

  async function receberVarias() {
    const { valor: _valor, ...dados } = campos;
    const resposta = await chamar(() => receberContasAcao(recebiveis.map(({ id }) => id), { ...dados, faltaVista: Object.fromEntries(recebiveis.map(({ id, falta: vista }) => [id, vista])) }));
    const recusadas = resposta.recusadas ?? [];
    if (!resposta.ok) {
      setErro(recusadas.length > 0 ? "Nenhuma conta foi recebida." : resposta.erro);
      setRecusas(Object.fromEntries(recusadas.map(({ id, erro: porque }) => [id, porque])));
      // Toda recusada: tambem a que foi cancelada enquanto a janela estava aberta. Sem resposta nao ha lista, e nada e relido.
      await reler(recusadas.map(({ id }) => id));
      return;
    }
    setFeito({
      titulo: `${palavras.feito}: ${quantasContas(resposta.recebidas.length)}, ${emDinheiro(resposta.total)}`,
      recusadas: recusadas.map(({ id, erro: porque }) => ({ id, conta: contas.find((uma) => uma.id === id), porque })),
      quitadas: resposta.recebidas.map(({ id }) => id),
    });
  }

  async function receber(evento) {
    evento?.preventDefault();
    if (ocupado || motivo) return;
    setErro(null);
    setRecusas({});
    setOcupado("recebendo");
    await (emLote ? receberVarias() : receberUma());
    setOcupado(null);
  }

  function escolherArquivo(evento) {
    const [escolhido] = evento.target.files ?? [];
    evento.target.value = "";
    if (!escolhido) return;
    const recusa = erroDoArquivo(escolhido);
    setErro(recusa);
    if (recusa) return;
    setMexeu(true);
    setArquivo(escolhido);
  }

  function concluir() {
    aoReceber?.(feito.quitadas);
    aoFechar();
  }

  if (feito) {
    return (
      <ConclusaoDoEnvio
        titulo={feito.titulo}
        mensagem={feito.mensagem}
        aviso={
          feito.recusadas?.length > 0 ? (
            <>
              <strong className="font-semibold">Não {feito.recusadas.length === 1 ? "recebida" : "recebidas"}:</strong>
              <span className="block max-h-[40vh] overflow-y-auto">
                {feito.recusadas.map(({ id, conta: recusada, porque }) => (
                  <span key={id} className="mt-1 block">
                    {recusada.nomeDaPessoa} ({resumoDaConta(recusada)}): {porque}
                  </span>
                ))}
              </span>
            </>
          ) : feito.semAnexo ? (
            <>
              O recebimento foi registrado, mas o comprovante não foi anexado: {feito.semAnexo}{" "}
              <button
                type="button"
                data-enter-proprio
                onClick={() => {
                  concluir();
                  aoVerAnexos(conta.id);
                }}
                className="font-semibold underline underline-offset-2 hover:no-underline"
              >
                Tentar de novo na aba Anexos
              </button>
            </>
          ) : null
        }
        aoFechar={concluir}
      />
    );
  }

  return (
    <Janela
      titulo={emLote ? `${palavras.verbo} ${recebiveis.length > 0 ? quantasContas(recebiveis.length) : "contas"}` : `${palavras.verbo} ${palavras.preposicao} ${conta.nomeDaPessoa}`}
      subtitulo={emLote ? null : `${conta.codigo} · ${resumoDaConta(conta)} · vencimento ${dataBR(conta.vencimento)}`}
      alterado={mexeu && !ocupado}
      aoFechar={ocupado ? () => {} : aoFechar}
      largura="max-w-xl"
      rodape={(pedirFechar) => (
        <>
          <p role="status" className="min-w-0 flex-1 text-xs text-pretty text-suave">
            {motivo}
          </p>
          <button type="button" onClick={pedirFechar} disabled={Boolean(ocupado)} className={CLASSE_BOTAO}>
            Cancelar
          </button>
          <button type="submit" form="form-da-baixa" disabled={Boolean(ocupado || motivo)} title={motivo ?? undefined} className={`${CLASSE_PRINCIPAL} tabular-nums`}>
            {ocupado ? ROTULO_DO_ANDAMENTO[ocupado] : `${palavras.verbo} ${emLote ? falta : valor === null ? "" : emDinheiro(valor)}`}
          </button>
        </>
      )}
    >
      {emLote && (
        <div className="mb-4 rounded-md border border-borda">
          <ul className="max-h-52 divide-y divide-borda overflow-y-auto text-sm">
            {contas.map((uma) => (
              <li key={uma.id} className="px-3 py-2">
                <div className="flex items-baseline gap-3">
                  <span className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-3">
                    <span className="block min-w-0 flex-1 truncate font-medium">{uma.nomeDaPessoa}</span>
                    <span className="block truncate text-xs text-suave sm:max-w-40">{resumoDaConta(uma)}</span>
                  </span>
                  <span className="w-24 shrink-0 text-right tabular-nums">{podeSerRecebida(uma) ? emDinheiro(uma.falta) : "—"}</span>
                </div>
                {recusas[uma.id] && <p className="mt-0.5 text-xs text-amber-800">{recusas[uma.id]}</p>}
              </li>
            ))}
          </ul>
          <div className="flex justify-between border-t border-borda bg-fundo px-3 py-2 text-sm font-semibold">
            <span>Total</span>
            <span className="tabular-nums">{falta}</span>
          </div>
        </div>
      )}

      <form id="form-da-baixa" onSubmit={receber} className="grid grid-cols-2 gap-x-4 gap-y-3.5">
        <fieldset disabled={Boolean(ocupado)} className="contents">
          {!emLote && (
            <Campo rotulo="Valor recebido" nota={parcial ? `Parcial: continua faltando ${emDinheiro(conta.falta - valor)}` : `Falta ${falta}`}>
              <CampoDeDinheiro autoFocus valor={campos.valor} aoMudar={(texto) => mudar("valor", texto)} aria-invalid={valor === null ? campos.valor.trim() !== "" : valor > conta.falta} />
            </Campo>
          )}
          <Campo rotulo="Data em que entrou">
            <input type="date" required max={hoje} value={campos.data} onChange={(evento) => mudar("data", evento.target.value)} className={`${CAMPO} tabular-nums`} />
          </Campo>
          <Campo rotulo="Forma" solto>
            <CampoComLista
              opcoes={FORMAS}
              id={campos.forma}
              texto={campos.forma}
              editar
              aoMudar={({ texto }) => mudar("forma", texto.slice(0, 60))}
              placeholder={emLote ? "A de cada conta" : "Ex.: Boleto"}
              rotuloDaSeta="Ver as formas"
              className={CAMPO}
            />
          </Campo>
          <Campo rotulo="Conta bancária" className={emLote ? "col-span-2" : ""}>
            <select value={campos.contaBancariaId} onChange={(evento) => mudar("contaBancariaId", evento.target.value)} className={CAMPO}>
              <option value="">Não informar</option>
              {contasBancarias
                .filter(({ ativa }) => ativa)
                .map(({ id, nome }) => (
                  <option key={id} value={id}>
                    {nome}
                  </option>
                ))}
            </select>
          </Campo>
          <Campo rotulo="Observação" className="col-span-2">
            <input maxLength={500} value={campos.observacao} onChange={(evento) => mudar("observacao", evento.target.value)} className={CAMPO} />
          </Campo>

          {!emLote && podeAnexar && (
            <div className="col-span-2 flex min-w-0 items-center gap-2 text-sm">
              <input ref={entrada} type="file" accept={ACEITA_NO_ANEXO} onChange={escolherArquivo} className="hidden" />
              <button type="button" onClick={() => entrada.current?.click()} title="PDF, JPG ou PNG, até 20 MB" className={`${CLASSE_BOTAO} shrink-0`}>
                <Paperclip size={14} aria-hidden="true" />
                {arquivo ? "Trocar comprovante" : "Anexar comprovante"}
              </button>
              {arquivo && (
                <>
                  <span className="min-w-0 truncate">{arquivo.name}</span>
                  <button type="button" onClick={() => setArquivo(null)} aria-label={`Tirar ${arquivo.name}`} className="shrink-0 rounded p-1.5 text-suave hover:bg-fundo hover:text-texto">
                    <X size={15} aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          )}
        </fieldset>
      </form>

      {erro && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {erro}
        </p>
      )}
    </Janela>
  );
}
