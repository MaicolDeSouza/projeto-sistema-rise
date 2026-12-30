"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

import SeloSomenteLeitura from "@/components/acessos/SeloSomenteLeitura";
import { mudarSituacaoDoModeloAcao } from "@/app/financeiro/pagar/acoes";
import Pergunta from "@/components/compras/Pergunta";
import Janela from "@/components/ferramentas/licencas/Janela";
import { CLASSE_BOTAO, CLASSE_PRINCIPAL } from "@/components/ferramentas/licencas/formato";
import CabecalhoOrdenavel from "@/components/ui/CabecalhoOrdenavel";
import { BOTAO_DE_ACAO } from "@/components/ui/estilosDeBotao";
import { emDinheiro } from "@/lib/dinheiro";
import { SITUACOES_DO_MODELO } from "@/lib/financeiro/pagar/modelosRegras";

import { chamar, quantasContas } from "../formato";
import JanelaDaContaFixa from "./JanelaDaContaFixa";

const COLUNAS = [
  ["nome", "Nome"],
  ["nomeDoCredor", "Credor"],
  ["categoria", "Categoria"],
  ["dia", "Dia"],
  ["valor", "Valor"],
  ["forma", "Forma"],
  ["status", "Situação"],
];
const NUMERICAS = new Set(["dia", "valor"]);
const BOLINHA = { ATIVO: "bg-emerald-500", PAUSADO: "bg-amber-500", ENCERRADO: "bg-zinc-300" };
const FEITO = { ATIVO: "reativada", PAUSADO: "pausada", ENCERRADO: "encerrada" };
const AVISO_MS = 15_000;

const formaDe = ({ cartao, forma }) => (cartao ? `Cartão ${cartao}` : (forma ?? "—"));
const chaveDe = (modelo, campo) => (campo === "forma" ? formaDe(modelo) : campo === "status" ? SITUACOES_DO_MODELO[modelo.status] : (modelo[campo] ?? ""));

function ordenados(modelos, { campo, direcao }) {
  if (!campo) return modelos;
  const sinal = direcao === "asc" ? 1 : -1;
  return [...modelos].sort((a, b) => sinal * (NUMERICAS.has(campo) ? a[campo] - b[campo] : chaveDe(a, campo).localeCompare(chaveDe(b, campo), "pt-BR")));
}

function LinhaDaContaFixa({ modelo, semAcesso, ocupado, aoAbrir, aoPedir }) {
  const { nome, status } = modelo;
  const botao = (situacao, rotulo) => (
    <button type="button" aria-label={`${rotulo} ${nome}`} disabled={Boolean(semAcesso) || ocupado} title={semAcesso ?? undefined} onClick={() => aoPedir(situacao)} className={BOTAO_DE_ACAO}>
      {rotulo}
    </button>
  );
  return (
    <tr className={`border-t border-borda ${status === "ENCERRADO" ? "text-suave" : ""}`}>
      <td className="max-w-52 truncate px-3 py-2">
        <button type="button" onClick={() => aoAbrir()} disabled={Boolean(semAcesso) || ocupado} title={semAcesso ?? undefined} className="font-medium text-acento hover:underline disabled:text-texto disabled:no-underline">
          {nome}
        </button>
      </td>
      <td className="max-w-48 truncate px-3 py-2">{modelo.nomeDoCredor}</td>
      <td className="max-w-36 truncate px-3 py-2">{modelo.categoria}</td>
      <td className="px-3 py-2 tabular-nums">{modelo.dia}</td>
      <td className="px-3 py-2 whitespace-nowrap tabular-nums" title={modelo.valorFixo ? undefined : "Estimativa: o valor muda todo mês"}>
        {modelo.valorFixo ? "" : "≈ "}
        {emDinheiro(modelo.valor)}
      </td>
      <td className="max-w-40 truncate px-3 py-2">{formaDe(modelo)}</td>
      <td className="px-3 py-2 whitespace-nowrap">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className={`h-2 w-2 rounded-full ${BOLINHA[status]}`} />
          {SITUACOES_DO_MODELO[status]}
        </span>
      </td>
      <td className="px-3 py-2">
        <span className="flex justify-end gap-1.5">
          {status === "ATIVO" ? botao("PAUSADO", "Pausar") : botao("ATIVO", "Reativar")}
          {status !== "ENCERRADO" && botao("ENCERRADO", "Encerrar")}
        </span>
      </td>
    </tr>
  );
}

/** As contas fixas: a lista, a criacao, a edicao (clique no nome) e o Pausar / Reativar / Encerrar, com Desfazer. */
export default function JanelaDasContasFixas({ modelos, categorias, cartoes, desde, editar, aoFechar }) {
  const [ordem, setOrdem] = useState({ campo: null, direcao: "asc" });
  const [aberta, setAberta] = useState(null); // o modelo em edicao, ou "nova"
  const [pergunta, setPergunta] = useState(null); // { modelo, situacao }
  const [aviso, setAviso] = useState(null); // { texto, desfazer?: { id, situacao } }
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const relogio = useRef(null);
  const router = useRouter();
  useEffect(() => () => clearTimeout(relogio.current), []);

  function avisar(novo) {
    clearTimeout(relogio.current);
    setAviso(novo);
    relogio.current = setTimeout(() => setAviso(null), AVISO_MS);
  }

  const ordenar = (campo) => setOrdem((atual) => ({ campo, direcao: atual.campo === campo && atual.direcao === "asc" ? "desc" : "asc" }));

  async function mudarSituacao({ id, situacao, antes = null }) {
    setErro(null);
    setAviso(null);
    setOcupado(true);
    const resposta = await chamar(() => mudarSituacaoDoModeloAcao(id, situacao));
    setOcupado(false);
    setPergunta(null);
    if (!resposta.ok) {
      setErro(resposta.incerta ? "Sem resposta do Rise. Confira a situação na lista." : resposta.erro);
      router.refresh();
      return;
    }
    const { modelo, canceladas, criadas } = resposta;
    const contas = [canceladas && `${quantasContas(canceladas)} ${canceladas === 1 ? "cancelada" : "canceladas"}`, criadas && `${quantasContas(criadas)} de volta`].filter(Boolean).join(", ");
    avisar({ texto: `${modelo.nome} ${FEITO[situacao]}${contas && `: ${contas}`}.`, desfazer: antes && { id, situacao: antes } });
  }

  const semAcesso = editar ? null : "Você pode ver as contas fixas, mas não editar.";
  const linhas = ordenados(modelos, ordem);

  return (
    <Janela
      titulo="Contas fixas"
      aoFechar={ocupado ? () => {} : aoFechar}
      porBaixo={Boolean(aberta)}
      largura="max-w-5xl"
      rodape={
        <>
          {!editar && <SeloSomenteLeitura titulo={semAcesso} />}
          <span role="status" className="flex min-w-0 items-center gap-2 text-sm text-suave">
            {aviso && <span className="truncate">{aviso.texto}</span>}
            {aviso?.desfazer && (
              <button type="button" onClick={() => mudarSituacao(aviso.desfazer)} disabled={ocupado} className="font-semibold text-acento underline-offset-2 hover:underline">
                Desfazer
              </button>
            )}
          </span>
          <button type="button" onClick={aoFechar} disabled={ocupado} className={`${CLASSE_BOTAO} ml-auto`}>
            Fechar
          </button>
          <button type="button" onClick={() => setAberta("nova")} disabled={!editar || ocupado} title={semAcesso ?? undefined} className={CLASSE_PRINCIPAL}>
            <Plus size={14} aria-hidden="true" />
            Nova conta fixa
          </button>
        </>
      }
    >
      {!desde && (
        <p className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">Nenhuma conta nasce ainda: falta a data de início, na engrenagem de Contas a pagar, aba Geral.</p>
      )}
      {erro && (
        <p role="alert" className="mb-3 text-sm text-red-700">
          {erro}
        </p>
      )}
      {linhas.length === 0 ? (
        <p className="py-6 text-center text-sm text-suave">Nenhuma conta fixa cadastrada.</p>
      ) : (
        <div className="overflow-x-auto rounded border border-borda">
          <table className="w-full text-sm">
            <thead className="bg-fundo text-left text-xs text-suave">
              <tr>
                {COLUNAS.map(([campo, rotulo]) => (
                  <CabecalhoOrdenavel key={campo} campo={campo} rotulo={rotulo} ordenar={ordem.campo} direcao={ordem.direcao} aoClicar={ordenar} />
                ))}
                <th className="px-3 py-2">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((modelo) => (
                <LinhaDaContaFixa
                  key={modelo.id}
                  modelo={modelo}
                  semAcesso={semAcesso}
                  ocupado={ocupado}
                  aoAbrir={() => setAberta(modelo)}
                  aoPedir={(situacao) => (situacao === "ATIVO" ? mudarSituacao({ id: modelo.id, situacao, antes: modelo.status }) : setPergunta({ modelo, situacao }))}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {aberta && (
        <JanelaDaContaFixa
          modelo={aberta === "nova" ? null : aberta}
          categorias={categorias}
          cartoes={cartoes}
          aoFechar={() => {
            setAberta(null);
            router.refresh();
          }}
          aoSalvar={({ modelo, criadas }) => {
            setAberta(null);
            avisar({ texto: `${modelo.nome} salva${criadas ? `: ${quantasContas(criadas)} ${criadas === 1 ? "criada" : "criadas"}` : ""}.` });
          }}
        />
      )}
      {pergunta && (
        <Pergunta
          titulo={`${pergunta.situacao === "PAUSADO" ? "Pausar" : "Encerrar"} ${pergunta.modelo.nome}?`}
          confirmar={pergunta.situacao === "PAUSADO" ? "Pausar" : "Encerrar"}
          destrutiva={pergunta.situacao === "ENCERRADO"}
          ocupado={ocupado}
          aoRecuar={() => setPergunta(null)}
          aoConfirmar={() => mudarSituacao({ id: pergunta.modelo.id, situacao: pergunta.situacao, antes: pergunta.modelo.status })}
        >
          {pergunta.modelo.contasFuturas === 0
            ? "Nenhuma conta futura em aberto. As que já venceram ficam como estão."
            : `${quantasContas(pergunta.modelo.contasFuturas)} ${pergunta.modelo.contasFuturas === 1 ? "futura será cancelada" : "futuras serão canceladas"}. As pagas e as que já venceram ficam como estão.`}
        </Pergunta>
      )}
    </Janela>
  );
}
