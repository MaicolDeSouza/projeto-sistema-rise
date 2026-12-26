"use client";

import { useRef, useState } from "react";
import { FileUp, Loader2, Undo2, X } from "lucide-react";

import { desfazerNotaDeRetornoAcao, salvarNotaDeRetornoAcao } from "@/app/pedidos/acoes";
import { CAMPO, Campo, CampoDeDinheiro } from "@/components/financeiro/Campos";
import { valorDoCampo, valorParaCampo } from "@/components/financeiro/contasDaJanela";
import Janela from "@/components/ferramentas/licencas/Janela";
import { CLASSE_BOTAO, CLASSE_PRINCIPAL } from "@/components/ferramentas/licencas/formato";
import { emDinheiro } from "@/lib/dinheiro";
import { MAXIMO_DO_XML, conferirNotaDeRetorno, lerXmlDoRetorno, motivoSemRetorno } from "@/lib/pedidos/notaDeRetornoRegras";

const SEM_RESPOSTA = "Sem resposta do servidor. Confira a venda antes de tentar de novo.";

/**
 * O cliente devolveu (pedido do dono em 26/12/2026): sem numero, marca que falta a nota de retorno; com numero, data e valor, a
 * nota esta emitida e abate do imposto do mes. O Rise so registra: a nota sai do Bling ou do emissor do Mercado Livre.
 */
export default function JanelaNotaDeRetorno({ venda, hoje, aoFechar, aoMudar }) {
  const { retorno, nf, valorDaNota } = venda;
  const emitida = retorno?.estado === "EMITIDA";
  const [campos, setCampos] = useState(() => ({ numero: retorno?.numero ?? "", data: retorno?.data ?? hoje, valor: valorParaCampo(retorno?.valor ?? valorDaNota) }));
  // undefined = o arquivo guardado fica; null = tirar; { nome, texto } = novo.
  const [xml, setXml] = useState(undefined);
  const [mexeu, setMexeu] = useState(false);
  const [erros, setErros] = useState({});
  const [erro, setErro] = useState(null);
  const [fazendo, setFazendo] = useState(null); // salvar | desfazer
  const arquivo = useRef(null);
  const ocupado = fazendo !== null;

  const mudar = (novos) => {
    setMexeu(true);
    setErros({});
    setErro(null);
    setCampos((atuais) => ({ ...atuais, ...novos }));
  };

  async function escolherXml(evento) {
    const escolhido = evento.target.files?.[0];
    evento.target.value = "";
    if (!escolhido) return;
    const lido = escolhido.size > MAXIMO_DO_XML ? { ok: false, erro: "O XML é grande demais para uma nota." } : lerXmlDoRetorno(await escolhido.text(), { chaveDaVenda: nf?.chave });
    if (!lido.ok) return setErros({ xml: lido.erro });
    const { numero, data, valor } = lido.nota;
    mudar({ ...(numero && { numero }), ...(data && { data }), ...(valor && { valor: valorParaCampo(valor) }) });
    setXml({ nome: escolhido.name, texto: await escolhido.text() });
  }

  async function executar(qual, acao) {
    setErro(null);
    setFazendo(qual);
    const resposta = await acao().catch(() => ({ ok: false, erro: SEM_RESPOSTA }));
    setFazendo(null);
    if (!resposta?.ok) {
      setErros(resposta?.erros ?? {});
      return setErro(resposta?.erros ? null : (resposta?.erro ?? SEM_RESPOSTA));
    }
    aoFechar();
    aoMudar();
  }

  function salvar(evento) {
    evento.preventDefault();
    if (ocupado || impedimento) return;
    const dados = { numero: campos.numero, data: campos.data, valor: valorDoCampo(campos.valor) };
    const conferido = conferirNotaDeRetorno(dados, { nf, valorDaVenda: valorDaNota, hoje });
    if (!conferido.ok) return setErros(conferido.erros);
    executar("salvar", () => salvarNotaDeRetornoAcao(venda.id, { ...dados, ...(xml === undefined ? {} : { xml: xml?.texto ?? null, nomeDoXml: xml?.nome ?? null }) }));
  }

  const comNumero = campos.numero.trim() !== "";
  const impedimento = motivoSemRetorno(nf) ?? (!comNumero && retorno ? "Digite o número da nota de retorno" : emitida && !mexeu ? "Nada mudou" : null);
  const nomeDoXml = xml === undefined ? retorno?.nomeDoXml : xml?.nome;
  const desfazer = emitida && retorno.aMao ? "Desfazer nota" : retorno?.aMao ? "Não houve devolução" : null;

  return (
    <Janela
      titulo="Nota de retorno"
      subtitulo={[`Venda ${venda.numeroDaVenda ?? venda.numero}`, nf?.numero && `NF ${nf.numero}`, emDinheiro(valorDaNota)].filter(Boolean).join(" · ")}
      alterado={mexeu && !ocupado}
      aoFechar={ocupado ? () => {} : aoFechar}
      largura="max-w-md"
      rodape={(pedirFechar) => (
        <>
          {desfazer && (
            <button type="button" onClick={() => executar("desfazer", () => desfazerNotaDeRetornoAcao(venda.id))} disabled={ocupado} className={CLASSE_BOTAO}>
              {fazendo === "desfazer" ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Undo2 size={14} aria-hidden="true" />}
              {desfazer}
            </button>
          )}
          <button type="button" onClick={pedirFechar} disabled={ocupado} className={`${CLASSE_BOTAO} ml-auto`}>
            Cancelar
          </button>
          <button type="submit" form="form-nota-de-retorno" disabled={ocupado || Boolean(impedimento)} title={impedimento ?? undefined} className={CLASSE_PRINCIPAL}>
            {fazendo === "salvar" ? "Salvando…" : comNumero || retorno ? "Salvar nota" : "Marcar devolução"}
          </button>
        </>
      )}
    >
      <form id="form-nota-de-retorno" onSubmit={salvar} noValidate>
        <fieldset disabled={ocupado} className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-3.5">
          <Campo rotulo="Número da nota" ajuda="Ainda não emitiu? Deixe em branco: a venda fica com a seta vermelha até você registrar a nota. A nota é emitida no Bling ou no Mercado Livre." erro={erros.numero}>
            <input autoFocus inputMode="numeric" maxLength={20} value={campos.numero} onChange={(evento) => mudar({ numero: evento.target.value })} aria-invalid={Boolean(erros.numero)} className={`${CAMPO} tabular-nums`} />
          </Campo>
          <Campo rotulo="Data da nota" erro={erros.data}>
            <input type="date" max={hoje} value={campos.data} disabled={!comNumero} onChange={(evento) => mudar({ data: evento.target.value })} aria-invalid={Boolean(erros.data)} className={`${CAMPO} tabular-nums disabled:opacity-60`} />
          </Campo>
          <Campo rotulo="Valor devolvido" ajuda="Vem com o valor da nota de venda. Se voltou só uma parte, digite o valor da nota de retorno. Ele é descontado no imposto do mês." erro={erros.valor}>
            <CampoDeDinheiro valor={campos.valor} disabled={!comNumero} aoMudar={(valor) => mudar({ valor })} aria-invalid={Boolean(erros.valor)} />
          </Campo>
          <Campo rotulo="XML da nota" ajuda="Opcional. Preenche o número, a data e o valor." erro={erros.xml} solto>
            <input ref={arquivo} type="file" accept=".xml,text/xml,application/xml" onChange={escolherXml} className="hidden" />
            {nomeDoXml ? (
              <span className="flex items-center gap-1 py-1.5 text-sm">
                <span className="min-w-0 truncate" title={nomeDoXml}>
                  {nomeDoXml}
                </span>
                <button type="button" onClick={() => (mudar({}), setXml(null))} aria-label="Tirar o XML" title="Tirar o XML" className="shrink-0 rounded p-1 text-suave hover:bg-fundo hover:text-texto">
                  <X size={14} />
                </button>
              </span>
            ) : (
              <button type="button" onClick={() => arquivo.current?.click()} className={`${CLASSE_BOTAO} w-full justify-center`}>
                <FileUp size={14} aria-hidden="true" /> Escolher XML
              </button>
            )}
          </Campo>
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
