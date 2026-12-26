"use client";

import { useRef, useState } from "react";
import { Paperclip, X } from "lucide-react";

import { lerContaAPagarAcao, pagarContaAcao, pagarContasAcao } from "@/app/financeiro/pagar/acoes";
import Janela from "@/components/ferramentas/licencas/Janela";
import { CLASSE_BOTAO, CLASSE_PRINCIPAL } from "@/components/ferramentas/licencas/formato";
import CampoComLista from "@/components/propostas/CampoComLista";
import ConclusaoDoEnvio from "@/components/ui/ConclusaoDoEnvio";
import { emDinheiro } from "@/lib/dinheiro";
import { saiDoBanco, validarPagamento } from "@/lib/financeiro/pagar/regras";
import { FORMAS_DE_PAGAMENTO, dataBR, hojeEmSaoPaulo } from "@/lib/propostas/regras";

import { CAMPO, Campo, CampoDeDinheiro } from "../Campos";
import { ACEITA_NO_ANEXO, chamar, erroDoArquivo, quantasContas, somaDoQueFalta, valorDoCampo, valorParaCampo } from "../formato";
import { valorDepoisDaMudanca } from "../contasDaJanela";
import { enviarAnexoAPagar } from "./anexos";
import { SEM_ACESSO_PARA_EDITAR, alertasDoPagamento, comValorConfirmado, deQueConta, dinheiroDa, entraNoLote, numerosDoPagamento, porQueFicaDeFora, porQueNaoRegistra } from "./contasDaTela";

const ANDAMENTO = { pagando: "Registrando…", enviando: "Enviando o comprovante…" };
const FORMAS = FORMAS_DE_PAGAMENTO.filter((forma) => forma !== "A combinar").map((nome) => ({ id: nome, nome }));
const UM_TERCO = "col-span-6 sm:col-span-2";
const AJUDA_DO_VALOR = "É quanto abate da conta. O desconto não diminui este valor: numa conta de R$1.000,00 com R$30,00 de desconto, deixe R$1.000,00 aqui; saem R$970,00 do banco e a conta fica paga.";

/** As contas do lote. A que nao entra fica riscada com o motivo, para ninguem achar que foi paga. */
function ContasDoLote({ contas, recusas, total }) {
  return (
    <div className="mb-4 rounded-md border border-borda">
      <ul className="max-h-52 divide-y divide-borda overflow-y-auto text-sm">
        {contas.map((conta) => {
          const fora = porQueFicaDeFora(conta);
          const recado = recusas[conta.id] ?? fora;
          return (
            <li key={conta.id} className="px-3 py-2">
              <div className={`flex items-baseline gap-3 ${fora ? "text-suave line-through" : ""}`}>
                <span className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-3">
                  <span className="block min-w-0 flex-1 truncate font-medium">{conta.credor}</span>
                  <span className="block truncate text-xs text-suave sm:max-w-44">{deQueConta(conta)}</span>
                </span>
                <span className="w-24 shrink-0 text-right tabular-nums">{dinheiroDa(conta, fora ? conta.valor : conta.falta)}</span>
              </div>
              {recado && <p className="mt-0.5 text-xs text-amber-800">{recado}</p>}
            </li>
          );
        })}
      </ul>
      <div className="flex justify-between border-t border-borda bg-fundo px-3 py-2 text-sm font-semibold">
        <span>Sai do banco</span>
        <span className="tabular-nums">{total}</span>
      </div>
    </div>
  );
}

/** O pedido mudou depois de outra conta dele ser paga: avisa e nao impede. No lote diz de quais contas se trata. */
function AlertasDoPedido({ alertas, comContas }) {
  if (alertas.length === 0) return null;
  return (
    <div role="note" className="mb-4 max-h-40 space-y-1.5 overflow-y-auto rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-pretty text-amber-900">
      {alertas.map(({ texto, contas }) => (
        <p key={texto}>
          {comContas && <strong className="font-semibold">{contas.join(", ")}: </strong>}
          {texto}
        </p>
      ))}
    </div>
  );
}

/**
 * Registrar o pagamento de uma conta (inteira ou em parte) ou de varias (spec 2026-12-25-contas-a-pagar-design.md, secao 9).
 * O operador ve primeiro quanto falta e a quem; a acao principal e "Registrar pagamento".
 *
 * O que faltava na tela vai junto (`faltaVista`): se outra pessoa pagou nesse meio-tempo, a janela rele e mostra a falta
 * nova, em vez de registrar de novo.
 *
 * @param {{ contas: object[], contasBancarias: object[], podeAnexar?: boolean, aoFechar: () => void,
 *   aoPagar?: (quitadas: string[]) => void, aoVerAnexos: (contaId: string) => void }} props
 */
export default function JanelaDePagamento({ contas: iniciais, contasBancarias, podeAnexar = false, aoFechar, aoPagar, aoVerAnexos }) {
  const emLote = iniciais.length > 1;
  const [contas, setContas] = useState(iniciais);
  const [hoje] = useState(() => hojeEmSaoPaulo());
  const [campos, setCampos] = useState(() => ({
    data: hoje,
    contaBancariaId: "",
    // No lote cada conta tem a forma dela: vazio mantem a de cada uma.
    forma: emLote ? "" : (iniciais[0].forma ?? ""),
    // A confirmar: em branco de proposito. Preenchido com a estimativa, um clique confirmaria um valor que ninguem conferiu.
    valorDaConta: "",
    valor: emLote || iniciais[0].valorAConfirmar ? "" : valorParaCampo(iniciais[0].falta),
    juros: "",
    desconto: "",
    observacao: "",
  }));
  const [mexeu, setMexeu] = useState(false);
  const [mexeuNoValor, setMexeuNoValor] = useState(false);
  const [arquivo, setArquivo] = useState(null);
  const [recusas, setRecusas] = useState({});
  const [erro, setErro] = useState(null);
  // null, "pagando" ou "enviando" (o comprovante, com o pagamento ja gravado).
  const [ocupado, setOcupado] = useState(null);
  const [feito, setFeito] = useState(null);
  const entrada = useRef(null);

  const mudar = (novos) => {
    setMexeu(true);
    setCampos((atuais) => ({ ...atuais, ...novos }));
  };

  const [conta] = contas;
  const confirmado = valorDoCampo(campos.valorDaConta);
  const conferida = comValorConfirmado(conta, confirmado);
  const pagaveis = contas.filter(entraNoLote);
  const numeros = numerosDoPagamento(campos);
  const motivo = emLote
    ? pagaveis.length === 0
      ? "Nenhuma destas contas pode ser paga em lote."
      : validarPagamento({ valor: pagaveis[0].falta, data: campos.data }, pagaveis[0], hoje).erro
    : porQueNaoRegistra(campos, conta, hoje);
  const sobra = Math.round((conferida.falta - (numeros.valor ?? 0)) * 100) / 100;

  /** O valor da conta a confirmar leva o do pagamento junto, enquanto a pessoa nao disser que vai pagar so uma parte. */
  function mudarValorDaConta(texto) {
    const lido = valorDoCampo(texto);
    mudar({ valorDaConta: texto, ...(!mexeuNoValor && { valor: lido > 0 ? valorParaCampo(comValorConfirmado(conta, lido).falta) : "" }) });
  }

  /** As contas como estao agora; a que nao da para ler fica como estava. */
  async function reler(ids) {
    const novas = {};
    for (const id of ids) {
      const lida = await chamar(() => lerContaAPagarAcao(id));
      if (lida.ok) novas[id] = lida.conta;
    }
    setContas((atuais) => atuais.map((antiga) => novas[antiga.id] ?? antiga));
    return novas;
  }

  const comuns = { data: campos.data, forma: campos.forma, contaBancariaId: campos.contaBancariaId, observacao: campos.observacao };

  async function pagarUma() {
    const dados = { ...comuns, ...numeros, faltaVista: conta.falta, ...(conta.valorAConfirmar && { valorConfirmado: confirmado }) };
    const resposta = await chamar(() => pagarContaAcao(conta.id, dados));
    if (!resposta.ok) {
      setErro(resposta.erro);
      // Sem resposta, o pagamento pode ter entrado: a conta e relida antes de a pessoa poder tentar de novo.
      if (resposta.mudou || resposta.incerta) {
        const { [conta.id]: agora } = await reler([conta.id]);
        if (agora && (resposta.mudou || agora.falta !== conta.falta || agora.valorAConfirmar !== conta.valorAConfirmar)) {
          const frase = resposta.mudou ? resposta.erro : `Sem resposta do Rise, e a conta mudou: falta ${emDinheiro(agora.falta)}.`;
          setErro(frase);
          const novo = valorDepoisDaMudanca(campos.valor, conferida.falta, comValorConfirmado(agora, confirmado).falta);
          setCampos((atuais) => ({ ...atuais, valor: novo }));
          if (!novo) setErro(`${frase} Veja em Pagamentos se este já entrou antes de digitar o valor de novo.`);
        }
      }
      return;
    }
    // Primeiro o pagamento, depois o arquivo: o comprovante que nao sobe nao pode desfazer o que ja foi registrado.
    if (arquivo) setOcupado("enviando");
    const anexo = arquivo ? await enviarAnexoAPagar(conta.id, "COMPROVANTE", arquivo) : null;
    const { falta } = resposta.conta;
    setFeito({
      titulo: `Pagamento registrado: ${emDinheiro(resposta.pagamento.valorEmReais)} para ${conta.credor}`,
      mensagem: falta > 0 ? `Ainda falta ${emDinheiro(falta)}.` : "A conta está paga.",
      semAnexo: anexo && !anexo.ok ? anexo.erro : null,
      quitadas: falta > 0 ? [] : [conta.id],
    });
  }

  async function pagarVarias() {
    const faltasVistas = Object.fromEntries(pagaveis.map(({ id, falta }) => [id, falta]));
    const resposta = await chamar(() => pagarContasAcao(Object.keys(faltasVistas), { ...comuns, faltasVistas }));
    const recusadas = resposta.recusadas ?? [];
    if (!resposta.ok) {
      setErro(recusadas.length > 0 ? "Nenhuma conta foi paga." : resposta.erro);
      setRecusas(Object.fromEntries(recusadas.map(({ id, erro: porque }) => [id, porque])));
      // Toda recusada: tambem a que foi cancelada enquanto a janela estava aberta. Sem resposta nao ha lista, e nada e relido.
      await reler(recusadas.map(({ id }) => id));
      return;
    }
    setFeito({
      titulo: `Pagamento registrado: ${quantasContas(resposta.pagas.length)}, ${emDinheiro(resposta.total)}`,
      recusadas: recusadas.map(({ id, erro: porque }) => ({ id, conta: contas.find((uma) => uma.id === id), porque })),
      quitadas: resposta.pagas.map(({ id }) => id),
    });
  }

  async function registrar(evento) {
    evento.preventDefault();
    if (ocupado || motivo) return;
    setErro(null);
    setRecusas({});
    setOcupado("pagando");
    await (emLote ? pagarVarias() : pagarUma());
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
    aoPagar?.(feito.quitadas);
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
              <strong className="font-semibold">Não {feito.recusadas.length === 1 ? "paga" : "pagas"}:</strong>
              <span className="block max-h-[40vh] overflow-y-auto">
                {feito.recusadas.map(({ id, conta: recusada, porque }) => (
                  <span key={id} className="mt-1 block">
                    {recusada.credor} ({deQueConta(recusada)}): {porque}
                  </span>
                ))}
              </span>
            </>
          ) : feito.semAnexo ? (
            <>
              O pagamento já está registrado, não pague de novo. Só o comprovante não foi anexado: {feito.semAnexo}{" "}
              <button
                type="button"
                data-enter-proprio
                onClick={() => {
                  concluir();
                  aoVerAnexos(conta.id);
                }}
                className="font-semibold underline underline-offset-2 hover:no-underline"
              >
                Anexar pela aba Anexos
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
      titulo={emLote ? `Pagar ${quantasContas(pagaveis.length)}` : [`Pagar ${conta.codigo}`, conta.credor, conta.pedido && deQueConta(conta)].filter(Boolean).join(" · ")}
      // A descricao digitada pode ser longa: no subtitulo ela corta, no titulo tomaria tres linhas.
      subtitulo={emLote ? null : [`Vencimento ${dataBR(conta.vencimento)}, falta ${dinheiroDa(conta, conta.falta)}`, !conta.pedido && deQueConta(conta)].filter(Boolean).join(" · ")}
      alterado={mexeu && !ocupado}
      aoFechar={ocupado ? () => {} : aoFechar}
      largura="max-w-xl"
      rodape={(pedirFechar) => (
        // No celular o motivo ganha a linha de cima: ao lado dos botoes ele virava uma coluna de uma palavra.
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <p role="status" className="min-w-0 flex-1 text-xs text-pretty text-suave empty:hidden max-sm:basis-full">
            {motivo}
          </p>
          <button type="button" onClick={pedirFechar} disabled={Boolean(ocupado)} className={CLASSE_BOTAO}>
            Cancelar
          </button>
          <button type="submit" form="form-do-pagamento" disabled={Boolean(ocupado || motivo)} title={motivo ?? undefined} className={CLASSE_PRINCIPAL}>
            {ANDAMENTO[ocupado] ?? "Registrar pagamento"}
          </button>
        </div>
      )}
    >
      <AlertasDoPedido alertas={alertasDoPagamento(emLote ? pagaveis : contas)} comContas={emLote} />
      {emLote && <ContasDoLote contas={contas} recusas={recusas} total={somaDoQueFalta(pagaveis)} />}

      <form id="form-do-pagamento" onSubmit={registrar} noValidate>
        <fieldset disabled={Boolean(ocupado)} className="grid min-w-0 grid-cols-6 gap-x-4 gap-y-3.5">
          {!emLote && conta.valorAConfirmar && (
            <Campo rotulo="Valor da conta" ajuda="Esta conta tem um valor estimado. Digite o que veio no boleto ou na fatura." nota={`Estimado: ${emDinheiro(conta.valor)}`} className="col-span-6 sm:col-span-3">
              <CampoDeDinheiro autoFocus required valor={campos.valorDaConta} aoMudar={mudarValorDaConta} />
            </Campo>
          )}
          <Campo rotulo="Data" className={`${UM_TERCO} ${!emLote && conta.valorAConfirmar ? "sm:col-start-1" : ""}`}>
            <input type="date" required max={hoje} value={campos.data} onChange={(evento) => mudar({ data: evento.target.value })} className={`${CAMPO} tabular-nums`} />
          </Campo>
          <Campo rotulo="Conta de saída" className={UM_TERCO}>
            <select value={campos.contaBancariaId} onChange={(evento) => mudar({ contaBancariaId: evento.target.value })} className={CAMPO}>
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
          <Campo rotulo="Forma" solto className={UM_TERCO}>
            <CampoComLista
              opcoes={FORMAS}
              id={campos.forma}
              texto={campos.forma}
              editar
              aoMudar={({ texto }) => mudar({ forma: texto.slice(0, 60) })}
              placeholder={emLote ? "A de cada conta" : "Ex.: Boleto"}
              rotuloDaSeta="Ver as formas"
              className={CAMPO}
            />
          </Campo>

          {!emLote && (
            <>
              {/* O desconto completa o valor (padrao "campos que se complementam"): a faixa junta os dois. */}
              <div className="col-span-6 grid grid-cols-2 gap-x-4 rounded-md border border-borda bg-fundo/50 p-2.5 sm:col-span-4">
                <Campo rotulo="Valor" ajuda={AJUDA_DO_VALOR}>
                  <CampoDeDinheiro
                    autoFocus={!conta.valorAConfirmar}
                    valor={campos.valor}
                    aoMudar={(valor) => {
                      setMexeuNoValor(true);
                      mudar({ valor });
                    }}
                    aria-invalid={numeros.valor === null ? campos.valor.trim() !== "" : numeros.valor > conferida.falta}
                  />
                </Campo>
                <Campo rotulo="− Desconto">
                  <CampoDeDinheiro valor={campos.desconto} aoMudar={(desconto) => mudar({ desconto })} placeholder="0,00" aria-invalid={numeros.desconto > (numeros.valor ?? 0)} />
                </Campo>
              </div>
              {/* O mesmo recuo da faixa ao lado, para os tres campos ficarem na mesma linha. */}
              <Campo rotulo="+ Juros/multa" className="col-span-6 sm:col-span-2 sm:pt-[calc(0.625rem+1px)]">
                <CampoDeDinheiro valor={campos.juros} aoMudar={(juros) => mudar({ juros })} placeholder="0,00" />
              </Campo>
              <p role="status" className="col-span-6 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-sm">
                <span>
                  Sai do banco: <strong className="ml-0.5 text-lg font-semibold tabular-nums">{motivo ? "—" : emDinheiro(saiDoBanco(numeros))}</strong>
                </span>
                {!motivo && <span className="text-suave tabular-nums">{sobra > 0 ? `Continua faltando ${emDinheiro(sobra)}` : "A conta fica paga"}</span>}
              </p>
            </>
          )}

          <Campo rotulo="Observação" className="col-span-6">
            <input maxLength={500} value={campos.observacao} onChange={(evento) => mudar({ observacao: evento.target.value })} className={CAMPO} />
          </Campo>

          {!emLote && (
            <div className="col-span-6 flex min-w-0 items-center gap-2 text-sm">
              <input ref={entrada} type="file" accept={ACEITA_NO_ANEXO} onChange={escolherArquivo} aria-label="Arquivo do comprovante" className="hidden" />
              <button type="button" onClick={() => entrada.current?.click()} disabled={!podeAnexar} title={podeAnexar ? "PDF, JPG ou PNG, até 20 MB" : SEM_ACESSO_PARA_EDITAR} className={`${CLASSE_BOTAO} shrink-0`}>
                <Paperclip size={14} aria-hidden="true" />
                {arquivo ? "Trocar comprovante" : "Anexar comprovante"}
              </button>
              {arquivo && (
                <>
                  <span className="min-w-0 truncate">{arquivo.name}</span>
                  <button type="button" onClick={() => setArquivo(null)} aria-label={`Tirar ${arquivo.name}`} className="shrink-0 rounded p-2 text-suave hover:bg-fundo hover:text-texto">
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
