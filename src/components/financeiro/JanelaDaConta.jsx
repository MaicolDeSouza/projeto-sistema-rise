"use client";

import { useEffect, useState } from "react";

import SeloSomenteLeitura from "@/components/acessos/SeloSomenteLeitura";
import { anotarCobrancaAcao, cancelarContaAcao, desfazerBaixaAcao, editarContaAcao, excluirAnexoAcao, lerContaAcao } from "@/app/financeiro/receber/acoes";
import Pergunta from "@/components/compras/Pergunta";
import Janela from "@/components/ferramentas/licencas/Janela";
import { CLASSE_BOTAO, CLASSE_PRINCIPAL } from "@/components/ferramentas/licencas/formato";
import { emDinheiro } from "@/lib/dinheiro";
import { avisoGrave, efeitoDoDesfazer } from "@/lib/financeiro/regras";
import { dataBR, hojeEmSaoPaulo } from "@/lib/propostas/regras";

import { AbaAnexos, AbaCobrancas, AbaDados, AbaRecebimentos } from "./AbasDaConta";
import { CAMPO, Campo } from "./Campos";
import JanelaDeBaixa from "./JanelaDeBaixa";
import SituacaoDaConta from "./SituacaoDaConta";
import { PALAVRAS, chamar, enviarAnexo, podeSerRecebida, valorDoCampo, valorParaCampo } from "./formato";

const ABAS = [
  { id: "dados", rotulo: "Dados" },
  { id: "recebimentos", rotulo: "Recebimentos", lista: "baixas" },
  { id: "anexos", rotulo: "Anexos", lista: "anexos" },
  { id: "cobrancas", rotulo: "Cobranças", lista: "cobrancas" },
];
const PARA_CANCELAR = "Desfaça os recebimentos antes de cancelar.";
const COBRANCA_VAZIA = { texto: "", proximoContato: "" };

/** Os campos que se editam, como a tela os mostra. */
const camposDa = (conta) => ({
  descricao: conta.descricao ?? "",
  valor: valorParaCampo(conta.valor),
  vencimento: conta.vencimento,
  forma: conta.forma ?? "",
  documento: conta.documento ?? "",
  observacoes: conta.observacoes ?? "",
});

/**
 * Uma conta por inteiro (spec 2026-12-25-contas-a-receber-design.md, secao 7). O operador ve primeiro quanto falta e a situacao;
 * o resto fica em abas, todas montadas. So a aba Dados espera o Salvar: receber, desfazer, anexar e anotar valem na hora, em
 * qualquer situacao da conta.
 *
 * `inicial` e a linha da lista, para a janela abrir ja preenchida; as listas das abas chegam com a leitura.
 */
export default function JanelaDaConta({ id, inicial = null, abaInicial = "dados", contasBancarias, acesso, tipo = "RECEBER", aoFechar }) {
  const [conta, setConta] = useState(inicial);
  const [aba, setAba] = useState(abaInicial);
  // So o que a pessoa mexeu: e o que vai ao servidor, e o que sobrevive a releitura depois de um anexo.
  const [mexidos, setMexidos] = useState({});
  const [cobranca, setCobranca] = useState(COBRANCA_VAZIA);
  const [tipoDoAnexo, setTipoDoAnexo] = useState(null);
  const [recebendo, setRecebendo] = useState(false);
  // { tipo: "valor" | "cancelar" | "desfazer" | "anexo", alvo }
  const [pergunta, setPergunta] = useState(null);
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState(null);
  const [salvo, setSalvo] = useState(false);
  const [ocupado, setOcupado] = useState(null);
  const [hoje] = useState(() => hojeEmSaoPaulo());
  // Cada mudanca aqui e uma leitura nova da conta.
  const [leitura, setLeitura] = useState(0);
  const reler = () => setLeitura((antes) => antes + 1);

  useEffect(() => {
    let vivo = true;
    chamar(() => lerContaAcao(id)).then((lida) => {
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
      <Janela titulo="Conta" aoFechar={aoFechar} largura="max-w-2xl">
        <p role={erro ? "alert" : "status"} className="py-10 text-center text-sm text-suave">
          {erro ?? "Carregando…"}
        </p>
      </Janela>
    );
  }

  const palavras = PALAVRAS[tipo];
  const cancelada = conta.status === "CANCELADA";
  const editar = acesso.editar && !cancelada;
  const base = camposDa(conta);
  const campos = { ...base, ...mexidos };
  const mudou = Object.keys(mexidos).filter((campo) => (campo === "valor" ? valorDoCampo(campos.valor) !== conta.valor : campos[campo] !== base[campo]));
  const baixasVivas = conta.valorBaixado > 0;
  const nadaMaisFalta = cancelada || conta.falta === 0;
  // Encerrada com parte do valor (a venda foi cancelada): o que importa e quanto entrou.
  const soParte = nadaMaisFalta && !cancelada && conta.valorBaixado < conta.valor;
  const tipoAtual = tipoDoAnexo ?? (baixasVivas ? "COMPROVANTE" : "BOLETO");
  const semMotivo = motivo.trim().length < 3 ? "Escreva o motivo para cancelar." : null;

  function mudar(campo, valor) {
    setSalvo(false);
    setMexidos((atuais) => ({ ...atuais, [campo]: valor }));
  }

  /**
   * Roda uma acao desta janela e rele a conta, tambem na recusa: ela costuma dizer que a tela esta velha. Enquanto roda, os campos
   * param e a janela nao fecha: o digitado nesse meio-tempo sumiria com o "Salvo", e a recusa ficaria sem ninguem ler.
   */
  async function fazer(nome, acao, aoDarCerto, naDuvida = null) {
    if (ocupado) return;
    setErro(null);
    setSalvo(false);
    setOcupado(nome);
    const resposta = await chamar(acao);
    if (resposta.ok) {
      if (resposta.conta) setConta((antes) => ({ ...antes, ...resposta.conta }));
      aoDarCerto?.();
    } else setErro((resposta.incerta && naDuvida) || resposta.erro);
    setPergunta(null);
    setOcupado(null);
    reler();
  }

  function salvar(confirmado = false) {
    const dados = Object.fromEntries(mudou.map((campo) => [campo, campo === "valor" ? valorDoCampo(campos.valor) : campos[campo]]));
    if (conta.origem === "VENDA" && dados.valor > 0 && !confirmado) return setPergunta({ tipo: "valor", alvo: dados.valor });
    return fazer(
      "salvar",
      () => editarContaAcao(conta.id, dados),
      () => {
        setMexidos({});
        setSalvo(true);
      },
    );
  }

  const anexar = (arquivos) =>
    fazer("anexar", async () => {
      // Um por vez: o recusado nao derruba os outros.
      const recusados = [];
      for (const arquivo of arquivos) {
        const resposta = await enviarAnexo(conta.id, tipoAtual, arquivo);
        if (!resposta.ok) recusados.push(`${arquivo.name}: ${resposta.erro}`);
      }
      return recusados.length > 0 ? { ok: false, erro: recusados.join(" ") } : { ok: true };
    });

  return (
    <Janela
      titulo={
        <span className="flex flex-wrap items-center gap-2">
          {conta.nomeDaPessoa}
          {!acesso.editar && <SeloSomenteLeitura titulo="Você pode ver a conta, mas não editar." />}
        </span>
      }
      subtitulo={conta.descricao ? `${conta.codigo} · ${conta.descricao}` : conta.codigo}
      alterado={!ocupado && (mudou.length > 0 || cobranca.texto.trim() !== "")}
      porBaixo={recebendo}
      aoFechar={ocupado ? () => {} : aoFechar}
      largura="max-w-2xl"
      rodape={(pedirFechar) => (
        <>
          {acesso.excluir && !cancelada && (
            <button
              type="button"
              onClick={() => {
                setMotivo("");
                setPergunta({ tipo: "cancelar" });
              }}
              disabled={baixasVivas || Boolean(ocupado)}
              title={baixasVivas ? PARA_CANCELAR : undefined}
              className="-ml-2 rounded-md px-2 py-1.5 text-sm text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:text-suave disabled:opacity-60 disabled:hover:bg-transparent"
            >
              Cancelar conta
            </button>
          )}
          {acesso.excluir && !cancelada && baixasVivas && <span className="min-w-0 text-xs text-pretty text-suave">{PARA_CANCELAR}</span>}
          <span role="status" className="ml-auto text-xs text-emerald-700">
            {salvo && "Salvo."}
          </span>
          <button type="button" onClick={pedirFechar} disabled={Boolean(ocupado)} className={CLASSE_BOTAO}>
            Fechar
          </button>
          {editar && (
            <button type="button" onClick={() => salvar()} disabled={mudou.length === 0 || Boolean(ocupado)} title={mudou.length === 0 ? "Nada mudou nos dados." : undefined} className={CLASSE_PRINCIPAL}>
              {ocupado === "salvar" ? "Salvando…" : "Salvar"}
            </button>
          )}
        </>
      )}
    >
      <div className="flex min-h-9 flex-wrap items-center gap-x-6 gap-y-2">
        <p className="text-xl font-semibold tabular-nums">
          {emDinheiro(soParte ? conta.valorBaixado : nadaMaisFalta ? conta.valor : conta.falta)}{" "}
          {soParte && <span className="ml-0.5 text-sm font-normal text-suave">recebidos, de {emDinheiro(conta.valor)}</span>}
          {!nadaMaisFalta && <span className="ml-0.5 text-sm font-normal text-suave">{baixasVivas ? `faltam, de ${emDinheiro(conta.valor)}` : "a receber"}</span>}
        </p>
        <span className="text-sm">
          <SituacaoDaConta conta={conta} hoje={hoje} />
        </span>
        {acesso.receber && podeSerRecebida(conta) && (
          <button type="button" onClick={() => setRecebendo(true)} disabled={Boolean(ocupado)} className={`${CLASSE_BOTAO} ml-auto border-acento! text-acento`}>
            {palavras.verbo}
          </button>
        )}
      </div>

      {conta.aviso && (
        <p className={`mt-3 rounded-md border px-3 py-2 text-sm ${avisoGrave(conta.aviso) ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>{conta.aviso.texto}</p>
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
      <div className="min-h-80 pt-4">
        <div role="tabpanel" id="painel-dados" aria-labelledby="aba-dados" hidden={aba !== "dados"}>
          <AbaDados conta={conta} campos={campos} editar={editar} ocupado={Boolean(ocupado)} acesso={acesso} aoMudar={mudar} />
        </div>
        <div role="tabpanel" id="painel-recebimentos" aria-labelledby="aba-recebimentos" hidden={aba !== "recebimentos"}>
          <AbaRecebimentos baixas={conta.baixas} desfazer={acesso.receber && !cancelada} ocupado={Boolean(ocupado)} aoDesfazer={(baixa) => setPergunta({ tipo: "desfazer", alvo: baixa })} />
        </div>
        <div role="tabpanel" id="painel-anexos" aria-labelledby="aba-anexos" hidden={aba !== "anexos"}>
          <AbaAnexos
            anexos={conta.anexos}
            tipo={tipoAtual}
            editar={acesso.editar}
            ocupado={Boolean(ocupado)}
            enviando={ocupado === "anexar"}
            aoEscolherTipo={setTipoDoAnexo}
            aoEnviar={anexar}
            aoExcluir={(anexo) => setPergunta({ tipo: "anexo", alvo: anexo })}
          />
        </div>
        <div role="tabpanel" id="painel-cobrancas" aria-labelledby="aba-cobrancas" hidden={aba !== "cobrancas"}>
          <AbaCobrancas
            cobrancas={conta.cobrancas}
            nova={cobranca}
            hoje={hoje}
            editar={acesso.editar}
            ocupado={Boolean(ocupado)}
            anotando={ocupado === "cobranca"}
            aoMudar={setCobranca}
            aoAnotar={() =>
              fazer("cobranca", () => anotarCobrancaAcao(conta.id, cobranca), () => setCobranca(COBRANCA_VAZIA), "Não sei se a cobrança foi anotada. Confira a lista abaixo antes de anotar de novo.")
            }
          />
        </div>
      </div>

      {recebendo && (
        <JanelaDeBaixa
          contas={[conta]}
          contasBancarias={contasBancarias}
          podeAnexar={acesso.editar}
          tipo={tipo}
          aoFechar={() => {
            setRecebendo(false);
            reler();
          }}
          aoVerAnexos={() => setAba("anexos")}
        />
      )}

      {pergunta?.tipo === "valor" && (
        <Pergunta titulo="Mudar o valor desta conta?" confirmar="Mudar o valor" ocupado={Boolean(ocupado)} aoRecuar={() => setPergunta(null)} aoConfirmar={() => salvar(true)}>
          De {emDinheiro(conta.valor)} para {emDinheiro(pergunta.alvo)}. A conta deixa de acompanhar o valor da venda.
        </Pergunta>
      )}
      {pergunta?.tipo === "desfazer" && (
        <Pergunta
          titulo={`Desfazer o ${palavras.recebimento} de ${emDinheiro(pergunta.alvo.valor)}?`}
          confirmar="Desfazer"
          destrutiva
          ocupado={Boolean(ocupado)}
          aoRecuar={() => setPergunta(null)}
          aoConfirmar={() => fazer("desfazer", () => desfazerBaixaAcao(pergunta.alvo.id))}
        >
          Entrou em {dataBR(pergunta.alvo.data)}. {efeitoDoDesfazer(conta, pergunta.alvo.valor)} O registro fica riscado na lista.
        </Pergunta>
      )}
      {pergunta?.tipo === "anexo" && (
        <Pergunta titulo="Excluir este anexo?" confirmar="Excluir" destrutiva ocupado={Boolean(ocupado)} aoRecuar={() => setPergunta(null)} aoConfirmar={() => fazer("anexo", () => excluirAnexoAcao(pergunta.alvo.id))}>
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
          aoConfirmar={() => fazer("cancelar", () => cancelarContaAcao(conta.id, motivo), () => setMexidos({}))}
        >
          {conta.nomeDaPessoa}, {emDinheiro(conta.valor)}
          <Campo rotulo="Motivo" nota={semMotivo} className="mt-3 text-texto">
            <textarea rows={2} maxLength={300} disabled={Boolean(ocupado)} value={motivo} onChange={(evento) => setMotivo(evento.target.value)} className={CAMPO} />
          </Campo>
        </Pergunta>
      )}
    </Janela>
  );
}
