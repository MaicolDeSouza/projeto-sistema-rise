"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { buscarClientesAcao, criarContasAcao } from "@/app/financeiro/receber/acoes";
import Janela from "@/components/ferramentas/licencas/Janela";
import { CLASSE_BOTAO, CLASSE_PRINCIPAL } from "@/components/ferramentas/licencas/formato";
import CampoComLista from "@/components/propostas/CampoComLista";
import ConclusaoDoEnvio from "@/components/ui/ConclusaoDoEnvio";
import { emDinheiro } from "@/lib/dinheiro";
import { parcelasManuais, validarContaManual } from "@/lib/financeiro/regras";
import { FORMAS_DE_PAGAMENTO, dataBR, hojeEmSaoPaulo } from "@/lib/propostas/regras";

import { CAMPO, Campo, CampoDeDinheiro } from "./Campos";
import { chamar, quantasContas, valorDoCampo } from "./formato";

const FORMAS = FORMAS_DE_PAGAMENTO.map((nome) => ({ id: nome, nome }));

/**
 * O cliente do cadastro do Rise ou so um nome digitado. Digitar procura; escolher liga a conta ao cadastro, e mexer no nome
 * depois desliga.
 */
function CampoDoCliente({ nome, clienteId, aoMudar }) {
  const [achados, setAchados] = useState(null);
  const [marcado, setMarcado] = useState(-1);
  const relogio = useRef(null);
  const vez = useRef(0);
  useEffect(() => () => clearTimeout(relogio.current), []);

  const fechar = () => {
    clearTimeout(relogio.current);
    vez.current += 1;
    setAchados(null);
    setMarcado(-1);
  };

  function digitar(texto) {
    aoMudar({ nome: texto, clienteId: null });
    fechar();
    const termo = texto.trim();
    if (termo.length < 2) return;
    const minha = vez.current;
    relogio.current = setTimeout(async () => {
      const resposta = await chamar(() => buscarClientesAcao(termo));
      if (minha === vez.current) setAchados(resposta.clientes ?? []);
    }, 300);
  }

  function escolher(cliente) {
    aoMudar({ nome: cliente.nome, clienteId: cliente.id });
    fechar();
  }

  function teclar(evento) {
    if (!achados) return;
    if (evento.key === "Escape") {
      // So a lista: o mesmo Esc fecharia a janela.
      evento.stopPropagation();
      fechar();
    } else if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
      evento.preventDefault();
      setMarcado((atual) => Math.max(0, Math.min(achados.length - 1, atual + (evento.key === "ArrowDown" ? 1 : -1))));
    } else if (evento.key === "Enter" && achados[marcado]) {
      evento.preventDefault();
      escolher(achados[marcado]);
    }
  }

  return (
    <span className="relative block">
      <input
        autoFocus
        autoComplete="off"
        maxLength={160}
        value={nome}
        onChange={(evento) => digitar(evento.target.value)}
        onKeyDown={teclar}
        onBlur={fechar}
        role="combobox"
        aria-expanded={Boolean(achados)}
        aria-controls="clientes-achados"
        aria-autocomplete="list"
        placeholder="Nome, CPF ou CNPJ"
        className={CAMPO}
      />
      {achados && !clienteId && (
        <ul id="clientes-achados" role="listbox" className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-md border border-borda bg-superficie py-1 text-sm shadow-lg">
          {achados.map((cliente, indice) => (
            <li
              key={cliente.id}
              role="option"
              aria-selected={indice === marcado}
              // mousedown: o clique tira o foco do campo, e o blur fecharia a lista antes dele.
              onMouseDown={(evento) => {
                evento.preventDefault();
                escolher(cliente);
              }}
              className={`flex cursor-pointer items-baseline justify-between gap-3 px-3 py-2 hover:bg-fundo ${indice === marcado ? "bg-fundo" : ""}`}
            >
              <span className="truncate">{cliente.nome}</span>
              {cliente.documento && <span className="shrink-0 text-xs text-suave tabular-nums">{cliente.documento}</span>}
            </li>
          ))}
          {achados.length === 0 && <li className="px-3 py-2 text-suave">Nenhum cliente do Rise com esse nome. Vale o nome digitado.</li>}
        </ul>
      )}
    </span>
  );
}

const CONFIRA = "Confira a lista antes de criar de novo.";
const VAZIA = { nome: "", clienteId: null, descricao: "", valor: "", primeiroVencimento: "", parcelas: "1", forma: "", observacoes: "" };

/** Conta digitada (aluguel, conserto): N parcelas mensais, mostradas antes de criar. O nome dos campos e o de `validarContaManual`. */
export default function JanelaNovaConta({ aoFechar }) {
  const [campos, setCampos] = useState(() => ({ ...VAZIA, primeiroVencimento: hojeEmSaoPaulo() }));
  const [mexeu, setMexeu] = useState(false);
  const [erros, setErros] = useState({});
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  // A resposta se perdeu: as contas podem ter sido criadas, e outro Criar faria todas de novo. Mexer num campo nao responde a
  // duvida: so o "Conferi" religa o Criar.
  const [naDuvida, setNaDuvida] = useState(false);
  const [criadas, setCriadas] = useState(null);
  const router = useRouter();

  function fechar() {
    // Se foram criadas, a lista de tras ainda nao sabe.
    if (naDuvida) router.refresh();
    aoFechar();
  }

  const mudar = (novos) => {
    setMexeu(true);
    setErros({});
    setErro(null);
    setCampos((atuais) => ({ ...atuais, ...novos }));
  };

  const dados = { ...campos, valor: valorDoCampo(campos.valor) };
  const conferida = validarContaManual({ ...dados, nome: "x" });
  const parcelas = conferida.ok ? parcelasManuais(dados) : [];

  async function criar(evento) {
    evento.preventDefault();
    if (ocupado || naDuvida) return;
    const { ok, erros: achados } = validarContaManual(dados);
    if (!ok) {
      setErros(achados);
      return;
    }
    setErro(null);
    setOcupado(true);
    const resposta = await chamar(() => criarContasAcao(dados));
    setOcupado(false);
    if (resposta.ok) setCriadas(resposta.contas);
    else if (resposta.erros) setErros(resposta.erros);
    else if (resposta.incerta) setNaDuvida(true);
    else setErro(resposta.erro);
  }

  if (criadas) {
    const [primeira] = criadas;
    return (
      <ConclusaoDoEnvio
        titulo={`${criadas.length === 1 ? "Conta criada" : `${quantasContas(criadas.length)} criadas`} para ${primeira.nomeDaPessoa}`}
        linhas={criadas.map(({ codigo, vencimento, valor }) => `${codigo}: ${emDinheiro(valor)}, vence ${dataBR(vencimento)}`)}
        aoFechar={aoFechar}
      />
    );
  }

  return (
    <Janela
      titulo="Nova conta a receber"
      alterado={mexeu && !ocupado}
      aoFechar={ocupado ? () => {} : fechar}
      largura="max-w-xl"
      rodape={(pedirFechar) => (
        <>
          <button type="button" onClick={pedirFechar} disabled={ocupado} className={`${CLASSE_BOTAO} ml-auto`}>
            Cancelar
          </button>
          <button type="submit" form="form-nova-conta" disabled={ocupado || naDuvida} title={naDuvida ? CONFIRA : undefined} className={CLASSE_PRINCIPAL}>
            {ocupado ? "Criando…" : parcelas.length > 1 ? `Criar ${quantasContas(parcelas.length)}` : "Criar conta"}
          </button>
        </>
      )}
    >
      <form id="form-nova-conta" onSubmit={criar} noValidate>
        <fieldset disabled={ocupado} className="grid min-w-0 grid-cols-6 gap-x-4 gap-y-3.5">
          <Campo rotulo="Cliente" erro={erros.nome} nota={campos.clienteId ? "Ligado ao cadastro do cliente" : null} className="col-span-6">
            <CampoDoCliente nome={campos.nome} clienteId={campos.clienteId} aoMudar={mudar} />
          </Campo>
          <Campo rotulo="Descrição" erro={erros.descricao} className="col-span-6">
            <input maxLength={200} value={campos.descricao} onChange={(evento) => mudar({ descricao: evento.target.value })} placeholder="Ex.: Aluguel da sala" className={CAMPO} />
          </Campo>
          <Campo rotulo="Valor total" erro={erros.valor} className="col-span-2">
            <CampoDeDinheiro valor={campos.valor} aoMudar={(valor) => mudar({ valor })} aria-invalid={Boolean(erros.valor)} />
          </Campo>
          <Campo rotulo="Parcelas" ajuda="Mensais: cada uma vira uma conta." erro={erros.parcelas} className="col-span-2">
            <input
              inputMode="numeric"
              maxLength={2}
              value={campos.parcelas}
              onChange={(evento) => mudar({ parcelas: evento.target.value.replace(/\D/g, "") })}
              aria-invalid={Boolean(erros.parcelas)}
              className={`${CAMPO} tabular-nums`}
            />
          </Campo>
          <Campo rotulo="1º vencimento" erro={erros.vencimento} className="col-span-2">
            <input
              type="date"
              value={campos.primeiroVencimento}
              onChange={(evento) => mudar({ primeiroVencimento: evento.target.value })}
              aria-invalid={Boolean(erros.vencimento)}
              className={`${CAMPO} tabular-nums`}
            />
          </Campo>

          {parcelas.length > 1 && (
            <ol aria-label="Parcelas que serão criadas" className="col-span-6 max-h-40 divide-y divide-borda overflow-y-auto rounded-md border border-borda bg-fundo/60 text-sm tabular-nums">
              {parcelas.map(({ parcela, valor, vencimento }) => (
                <li key={parcela} className="flex gap-4 px-3 py-1.5">
                  <span className="w-12 text-suave">
                    {parcela}/{parcelas.length}
                  </span>
                  <span>{dataBR(vencimento)}</span>
                  <span className="ml-auto">{emDinheiro(valor)}</span>
                </li>
              ))}
            </ol>
          )}

          <Campo rotulo="Forma" erro={erros.forma} solto className="col-span-6 sm:col-span-3">
            <CampoComLista
              opcoes={FORMAS}
              id={campos.forma}
              texto={campos.forma}
              editar
              aoMudar={({ texto }) => mudar({ forma: texto.slice(0, 60) })}
              rotuloDaSeta="Ver as formas"
              className={CAMPO}
            />
          </Campo>
          <Campo rotulo="Observações" erro={erros.observacoes} className="col-span-6">
            <textarea rows={2} maxLength={2000} value={campos.observacoes} onChange={(evento) => mudar({ observacoes: evento.target.value })} className={`${CAMPO} resize-y`} />
          </Campo>
        </fieldset>
      </form>
      {naDuvida && (
        <div role="alert" className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <p>Sem resposta do Rise: não sei se {parcelas.length > 1 ? "as contas foram criadas" : "a conta foi criada"}. {CONFIRA}</p>
          <p className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 font-semibold">
            <a href={`/financeiro/receber?${new URLSearchParams({ grupo: "todas", situacao: "todas", q: campos.nome.trim() })}`} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:no-underline">
              Ver a lista em outra aba
            </a>
            <button type="button" onClick={() => setNaDuvida(false)} className="underline underline-offset-2 hover:no-underline">
              Conferi: não {parcelas.length > 1 ? "foram criadas" : "foi criada"}
            </button>
          </p>
        </div>
      )}
      {erro && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {erro}
        </p>
      )}
    </Janela>
  );
}
