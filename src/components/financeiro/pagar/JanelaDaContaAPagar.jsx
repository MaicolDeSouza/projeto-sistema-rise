"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw } from "lucide-react";

import SeloSomenteLeitura from "@/components/acessos/SeloSomenteLeitura";
import { cancelarContaAPagarAcao, desfazerPagamentoAcao, editarContaAPagarAcao, excluirAnexoDaContaAPagarAcao, lerContaAPagarAcao, reabrirContaAPagarAcao } from "@/app/financeiro/pagar/acoes";
import Pergunta from "@/components/compras/Pergunta";
import Janela from "@/components/ferramentas/licencas/Janela";
import { CLASSE_BOTAO, CLASSE_PRINCIPAL } from "@/components/ferramentas/licencas/formato";
import { emDinheiro } from "@/lib/dinheiro";
import { contaEncerrada, erroDaReabertura } from "@/lib/financeiro/pagar/regras";
import { dataBR } from "@/lib/propostas/regras";

import { CAMPO, Campo } from "../Campos";
import { chamar, valorDoCampo, valorParaCampo } from "../formato";
import { AbaAnexos, AbaDados, AbaPagamentos } from "./AbasDaContaAPagar";
import JanelaDePagamento from "./JanelaDePagamento";
import SituacaoDaContaAPagar from "./SituacaoDaContaAPagar";
import { enviarAnexoAPagar } from "./anexos";
import { SEM_ACESSO_PARA_CANCELAR, SEM_ACESSO_PARA_EDITAR, deQueConta, dinheiroDa, efeitoDoDesfazer, podeSerPaga, porQueNaoPaga } from "./contasDaTela";

const ABAS = [
  { id: "dados", rotulo: "Dados" },
  { id: "pagamentos", rotulo: "Pagamentos", lista: "pagamentos" },
  { id: "anexos", rotulo: "Anexos", lista: "anexos" },
];

/** Os campos que se editam, como a tela os mostra. */
const camposDa = (conta) => ({
  descricao: conta.descricao ?? "",
  categoriaId: conta.categoriaId,
  valor: valorParaCampo(conta.valor),
  vencimento: conta.vencimento,
  forma: conta.forma ?? "",
  documento: conta.documento ?? "",
  observacoes: conta.observacoes ?? "",
});

/**
 * Uma conta por inteiro (spec 2026-12-25-contas-a-pagar-design.md, secao 9). O operador ve primeiro quanto falta e a
 * situacao; o resto fica em abas, todas montadas. So a aba Dados espera o Salvar: pagar, desfazer e anexar valem na hora.
 *
 * `inicial` e a linha da lista, para a janela abrir ja preenchida; pagamentos e anexos chegam com a leitura.
 */
export default function JanelaDaContaAPagar({ id, inicial = null, abaInicial = "dados", contasBancarias, categorias, acesso, aoFechar }) {
  const router = useRouter();
  const [conta, setConta] = useState(inicial);
  const [aba, setAba] = useState(abaInicial);
  // So o que a pessoa mexeu: e o que vai ao servidor, e o que sobrevive a releitura depois de um anexo.
  const [mexidos, setMexidos] = useState({});
  const [tipoDoAnexo, setTipoDoAnexo] = useState(null);
  const [pagando, setPagando] = useState(false);
  // { tipo: "valor" | "cancelar" | "desfazer" | "anexo" | "sair", alvo }
  const [pergunta, setPergunta] = useState(null);
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState(null);
  const [recado, setRecado] = useState(null);
  const [ocupado, setOcupado] = useState(null);
  // Cada mudanca aqui e uma leitura nova da conta.
  const [leitura, setLeitura] = useState(0);
  const reler = () => setLeitura((antes) => antes + 1);

  useEffect(() => {
    let vivo = true;
    chamar(() => lerContaAPagarAcao(id)).then((lida) => {
      if (!vivo) return;
      if (lida.ok) setConta(lida.conta);
      // A frase do que acabou de falhar vale mais que a da releitura.
      else setErro((antes) => antes ?? lida.erro);
    });
    return () => {
      vivo = false;
    };
  }, [id, leitura]);

  if (!conta) {
    return (
      <Janela titulo="Conta a pagar" aoFechar={aoFechar} largura="max-w-2xl">
        <p role={erro ? "alert" : "status"} className="py-10 text-center text-sm text-suave">
          {erro ?? "Carregando…"}
        </p>
      </Janela>
    );
  }

  const cancelada = conta.status === "CANCELADA";
  const editar = acesso.editar && !cancelada;
  const base = camposDa(conta);
  const campos = { ...base, ...mexidos };
  const mudou = Object.keys(mexidos).filter((campo) => (campo === "valor" ? valorDoCampo(campos.valor) !== conta.valor : campos[campo] !== base[campo]));
  const comPagamento = conta.valorPago > 0;
  const devendo = podeSerPaga(conta);
  // Encerrada com parte paga (o pedido foi cancelado): o que importa e quanto saiu.
  const soParte = conta.status === "QUITADA" && conta.valorPago < conta.valor;
  const tipoAtual = tipoDoAnexo ?? (comPagamento ? "COMPROVANTE" : "BOLETO");
  const semMotivo = motivo.trim().length < 3 ? "Escreva o motivo para cancelar." : null;

  const naoCancela = !acesso.excluir ? SEM_ACESSO_PARA_CANCELAR : comPagamento ? "Desfaça os pagamentos antes de cancelar." : null;
  const naoReabre = !acesso.excluir ? SEM_ACESSO_PARA_CANCELAR : erroDaReabertura(conta);
  const naoPaga = porQueNaoPaga(acesso);
  const naoSalva = !acesso.editar ? SEM_ACESSO_PARA_EDITAR : cancelada ? "A conta está cancelada." : mudou.length === 0 ? "Nada mudou nos dados." : null;
  const motivoDoPe = cancelada ? naoReabre : naoCancela;

  function mudar(campo, valor) {
    setRecado(null);
    setMexidos((atuais) => ({ ...atuais, [campo]: valor }));
  }

  /** O link do fornecedor ou do pedido leva o digitado embora, como o Fechar: a mesma pergunta antes. */
  function navegar(evento, para) {
    if (mudou.length === 0) return;
    evento.preventDefault();
    setPergunta({ tipo: "sair", alvo: para });
  }

  function abrirPagamento() {
    // "Conta reaberta." ao lado de uma conta ja paga contaria a historia errada.
    setRecado(null);
    setPagando(true);
  }

  /**
   * Roda uma acao desta janela e rele a conta, tambem na recusa: ela costuma dizer que a tela esta velha. Enquanto roda, os
   * campos param e a janela nao fecha: o digitado nesse meio-tempo sumiria, e a recusa ficaria sem ninguem ler.
   */
  async function fazer(nome, acao, aoDarCerto) {
    if (ocupado) return;
    setErro(null);
    setRecado(null);
    setOcupado(nome);
    const resposta = await chamar(acao);
    if (resposta.ok) {
      if (resposta.conta) setConta((antes) => ({ ...antes, ...resposta.conta }));
      aoDarCerto?.();
    } else setErro(resposta.erro);
    setPergunta(null);
    setOcupado(null);
    reler();
  }

  function salvar(confirmado = false) {
    const dados = Object.fromEntries(mudou.map((campo) => [campo, campo === "valor" ? valorDoCampo(campos.valor) : campos[campo]]));
    if ("valor" in dados && dados.valor === null) return setErro("Não entendi o valor. Escreva como 1.234,56.");
    if (conta.origem === "COMPRA" && dados.valor > 0 && !confirmado) return setPergunta({ tipo: "valor", alvo: dados.valor });
    return fazer(
      "salvar",
      () => editarContaAPagarAcao(conta.id, dados),
      () => {
        setMexidos({});
        setRecado("Salvo.");
      },
    );
  }

  const anexar = (arquivos) =>
    fazer("anexar", async () => {
      // Um por vez: o recusado nao derruba os outros.
      const recusados = [];
      for (const arquivo of arquivos) {
        const resposta = await enviarAnexoAPagar(conta.id, tipoAtual, arquivo);
        if (!resposta.ok) recusados.push(`${arquivo.name}: ${resposta.erro}`);
      }
      return recusados.length > 0 ? { ok: false, erro: recusados.join(" ") } : { ok: true };
    });

  return (
    <Janela
      titulo={
        <span className="flex flex-wrap items-center gap-2">
          {conta.credor}
          {!acesso.editar && <SeloSomenteLeitura titulo={SEM_ACESSO_PARA_EDITAR} />}
        </span>
      }
      subtitulo={[conta.codigo, deQueConta(conta)].filter(Boolean).join(" · ")}
      alterado={!ocupado && mudou.length > 0}
      porBaixo={pagando}
      aoFechar={ocupado ? () => {} : aoFechar}
      largura="max-w-2xl"
      rodape={(pedirFechar) => (
        // No celular o motivo ganha a linha de cima: ao lado dos botoes ele virava uma coluna de uma palavra.
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          {cancelada ? (
            <button type="button" onClick={() => fazer("reabrir", () => reabrirContaAPagarAcao(conta.id), () => setRecado("Conta reaberta."))} disabled={Boolean(naoReabre || ocupado)} title={naoReabre ?? undefined} className={CLASSE_BOTAO}>
              <RotateCcw size={14} aria-hidden="true" />
              {ocupado === "reabrir" ? "Reabrindo…" : "Reabrir conta"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMotivo("");
                setPergunta({ tipo: "cancelar" });
              }}
              disabled={Boolean(naoCancela || ocupado)}
              title={naoCancela ?? undefined}
              className="-ml-2 shrink-0 rounded-md px-2 py-1.5 text-sm text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:text-suave disabled:opacity-60 disabled:hover:bg-transparent"
            >
              Cancelar conta
            </button>
          )}
          {motivoDoPe && <span className="text-xs text-pretty text-suave max-sm:order-first max-sm:basis-full">{motivoDoPe}</span>}
          <span role="status" className="ml-auto shrink-0 text-xs text-emerald-700">
            {recado}
          </span>
          <button type="button" onClick={pedirFechar} disabled={Boolean(ocupado)} className={CLASSE_BOTAO}>
            Fechar
          </button>
          <button type="button" onClick={() => salvar()} disabled={Boolean(naoSalva || ocupado)} title={naoSalva ?? undefined} className={CLASSE_PRINCIPAL}>
            {ocupado === "salvar" ? "Salvando…" : "Salvar"}
          </button>
        </div>
      )}
    >
      <div className="flex min-h-9 flex-wrap items-center gap-x-6 gap-y-2">
        <p className="text-xl font-semibold tabular-nums">
          {devendo ? dinheiroDa(conta, conta.falta) : emDinheiro(soParte ? conta.valorPago : conta.valor, { currency: conta.moeda })}{" "}
          {soParte && <span className="ml-0.5 text-sm font-normal text-suave">pagos, de {emDinheiro(conta.valor, { currency: conta.moeda })}</span>}
          {devendo && <span className="ml-0.5 text-sm font-normal text-suave">{comPagamento ? `faltam, de ${dinheiroDa(conta, conta.valor)}` : "a pagar"}</span>}
        </p>
        <span className="text-sm">
          <SituacaoDaContaAPagar situacao={conta.situacao} />
        </span>
        {devendo && (
          <button type="button" onClick={abrirPagamento} disabled={Boolean(naoPaga || ocupado)} title={naoPaga ?? undefined} className={`${CLASSE_BOTAO} ml-auto border-acento! text-acento`}>
            Pagar
          </button>
        )}
      </div>

      {conta.aviso && (
        <p className={`mt-3 rounded-md border px-3 py-2 text-sm ${contaEncerrada(conta) ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>{conta.aviso.texto}</p>
      )}
      {cancelada && conta.motivoDoCancelamento && <p className="mt-3 rounded-md border border-borda bg-fundo px-3 py-2 text-sm break-words">Motivo do cancelamento: {conta.motivoDoCancelamento}</p>}

      <div role="tablist" aria-label="Partes da conta" className="mt-3 flex gap-1 overflow-x-auto border-b border-borda">
        {ABAS.map(({ id: chave, rotulo, lista }) => (
          <button
            key={chave}
            type="button"
            role="tab"
            id={`aba-${chave}`}
            aria-selected={aba === chave}
            aria-controls={`painel-${chave}`}
            onClick={() => setAba(chave)}
            className={`border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-acento ${aba === chave ? "border-acento text-acento" : "border-transparent text-suave hover:text-texto"}`}
          >
            {rotulo}
            {lista && conta[lista]?.length > 0 && <span className="ml-1 font-normal tabular-nums">({conta[lista].length})</span>}
          </button>
        ))}
      </div>

      {erro && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {erro}
        </p>
      )}

      {/* Altura minima: a janela nao muda de tamanho a cada aba. */}
      <div className="min-h-[21.5rem] pt-4">
        <div role="tabpanel" id="painel-dados" aria-labelledby="aba-dados" hidden={aba !== "dados"}>
          <AbaDados conta={conta} campos={campos} categorias={categorias} editar={editar} ocupado={Boolean(ocupado)} acesso={acesso} aoMudar={mudar} aoNavegar={navegar} />
        </div>
        <div role="tabpanel" id="painel-pagamentos" aria-labelledby="aba-pagamentos" hidden={aba !== "pagamentos"}>
          <AbaPagamentos conta={conta} acesso={acesso} ocupado={Boolean(ocupado)} aoDesfazer={(pagamento) => setPergunta({ tipo: "desfazer", alvo: pagamento })} />
        </div>
        <div role="tabpanel" id="painel-anexos" aria-labelledby="aba-anexos" hidden={aba !== "anexos"}>
          <AbaAnexos
            anexos={conta.anexos}
            doPedido={conta.anexosDoPedido}
            tipo={tipoAtual}
            editar={acesso.editar}
            ocupado={Boolean(ocupado)}
            enviando={ocupado === "anexar"}
            aoEscolherTipo={setTipoDoAnexo}
            aoEnviar={anexar}
            aoExcluir={(anexo) => setPergunta({ tipo: "anexo", alvo: anexo })}
          />
        </div>
      </div>

      {pagando && (
        <JanelaDePagamento
          contas={[conta]}
          contasBancarias={contasBancarias}
          podeAnexar={acesso.editar}
          aoFechar={() => {
            setPagando(false);
            reler();
          }}
          aoVerAnexos={() => {
            setTipoDoAnexo("COMPROVANTE");
            setAba("anexos");
          }}
        />
      )}

      {pergunta?.tipo === "valor" && (
        <Pergunta titulo="Mudar o valor desta conta?" confirmar="Mudar o valor" ocupado={Boolean(ocupado)} aoRecuar={() => setPergunta(null)} aoConfirmar={() => salvar(true)}>
          De {emDinheiro(conta.valor)} para {emDinheiro(pergunta.alvo)}. A conta deixa de acompanhar o valor do pedido de compra.
        </Pergunta>
      )}
      {pergunta?.tipo === "sair" && (
        <Pergunta titulo="Sair sem salvar?" confirmar="Sair sem salvar" recuar="Continuar editando" destrutiva ocupado={Boolean(ocupado)} aoRecuar={() => setPergunta(null)} aoConfirmar={() => router.push(pergunta.alvo)}>
          O que foi digitado nesta janela será perdido.
        </Pergunta>
      )}
      {pergunta?.tipo === "desfazer" && (
        <Pergunta
          titulo={`Desfazer o pagamento de ${emDinheiro(pergunta.alvo.valor)}?`}
          confirmar="Desfazer"
          destrutiva
          ocupado={Boolean(ocupado)}
          aoRecuar={() => setPergunta(null)}
          aoConfirmar={() => fazer("desfazer", () => desfazerPagamentoAcao(pergunta.alvo.id))}
        >
          Pago em {dataBR(pergunta.alvo.data)}. {efeitoDoDesfazer(conta, pergunta.alvo.valor)} O registro fica riscado na lista.
        </Pergunta>
      )}
      {pergunta?.tipo === "anexo" && (
        <Pergunta
          titulo="Excluir este anexo?"
          confirmar="Excluir"
          destrutiva
          ocupado={Boolean(ocupado)}
          aoRecuar={() => setPergunta(null)}
          aoConfirmar={() => fazer("anexo", () => excluirAnexoDaContaAPagarAcao(pergunta.alvo.id))}
        >
          <span className="block break-words">{pergunta.alvo.nomeOriginal ?? "Arquivo"}</span>
        </Pergunta>
      )}
      {pergunta?.tipo === "cancelar" && (
        <Pergunta
          titulo={`Cancelar a conta ${conta.codigo}?`}
          confirmar="Cancelar conta"
          recuar="Voltar"
          destrutiva
          ocupado={Boolean(ocupado)}
          porQueNao={semMotivo}
          aoRecuar={() => setPergunta(null)}
          aoConfirmar={() => fazer("cancelar", () => cancelarContaAPagarAcao(conta.id, motivo), () => setMexidos({}))}
        >
          {conta.credor}, {dinheiroDa(conta, conta.valor)}
          {mudou.length > 0 && <span className="mt-1.5 block">O que foi digitado nos dados e não foi salvo será perdido.</span>}
          <Campo rotulo="Motivo" nota={semMotivo} className="mt-3 text-texto">
            <textarea rows={2} maxLength={300} disabled={Boolean(ocupado)} value={motivo} onChange={(evento) => setMotivo(evento.target.value)} className={CAMPO} />
          </Campo>
        </Pergunta>
      )}
    </Janela>
  );
}
