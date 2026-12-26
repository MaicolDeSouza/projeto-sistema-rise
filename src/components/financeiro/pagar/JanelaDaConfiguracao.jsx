"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Landmark, Plus } from "lucide-react";

import SeloSomenteLeitura from "@/components/acessos/SeloSomenteLeitura";
import { salvarCategoriaAcao, salvarConfigDoAPagarAcao } from "@/app/financeiro/pagar/acoes";
import Janela from "@/components/ferramentas/licencas/Janela";
import { CLASSE_BOTAO, CLASSE_PRINCIPAL } from "@/components/ferramentas/licencas/formato";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { porQueACategoriaNaoDesativa } from "@/lib/financeiro/pagar/regras";

import { CAMPO, Campo } from "../Campos";
import JanelaContasBancarias from "../JanelaContasBancarias";
import { chamar } from "../formato";

const ABAS = [
  { id: "categorias", rotulo: "Categorias" },
  { id: "geral", rotulo: "Geral" },
];
const AJUDA_DO_CORTE =
  "O pedido de compra enviado ao fornecedor nesta data ou depois vira conta sozinho, uma por parcela. Vale daqui em diante: mudar a data não cria nem apaga o que já existe. Em branco, nenhum pedido novo vira conta.";
const NAO_VE_BANCOS = "As contas bancárias são de Contas a receber, e você não tem acesso a essa tela.";

/**
 * A engrenagem de Contas a pagar: as categorias de despesa, a data em que os pedidos de compra passam a virar conta e o
 * atalho para as contas bancarias, que sao as mesmas de Contas a receber. Um Salvar so, que manda apenas o que mudou.
 *
 * `financeira` (a configuracao de Contas a receber) nula = a pessoa nao ve aquela tela.
 */
export default function JanelaDaConfiguracao({ categorias, config: inicial, contasBancarias, financeira, editar, editarBancos, aoFechar }) {
  const [aba, setAba] = useState("categorias");
  const [gravadas, setGravadas] = useState(categorias);
  const [linhas, setLinhas] = useState(() => categorias.map((categoria) => ({ ...categoria, chave: categoria.id })));
  const [gravado, setGravado] = useState(inicial.desde ?? "");
  const [desde, setDesde] = useState(gravado);
  const [nosBancos, setNosBancos] = useState(false);
  const [erros, setErros] = useState({});
  const [salvo, setSalvo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const router = useRouter();

  const mudadas = linhas.filter((linha) => {
    const antes = gravadas.find(({ id }) => id === linha.id);
    // A linha nova deixada em branco nao e nada.
    return antes ? antes.nome !== linha.nome.trim() || antes.ativa !== linha.ativa : linha.nome.trim() !== "";
  });
  const outraData = desde !== gravado;
  const alterado = mudadas.length > 0 || outraData;

  const mexer = (mudar) => {
    setSalvo(false);
    setErros({});
    mudar();
  };
  const mudarLinha = (chave, novos) => mexer(() => setLinhas((atuais) => atuais.map((linha) => (linha.chave === chave ? { ...linha, ...novos } : linha))));
  const novaLinha = () => mexer(() => setLinhas((atuais) => [...atuais, { chave: `nova-${atuais.length}`, id: undefined, nome: "", ativa: true, nova: true }]));

  async function salvar(evento) {
    evento.preventDefault();
    if (ocupado || !alterado) return;
    setOcupado(true);
    const achados = {};
    for (const { chave, id, nome, ativa } of mudadas) {
      const resposta = await chamar(() => salvarCategoriaAcao({ id, nome, ativa }));
      if (!resposta.ok) {
        achados[chave] = resposta.erro;
        continue;
      }
      const { categoria } = resposta;
      setLinhas((atuais) => atuais.map((linha) => (linha.chave === chave ? { ...linha, ...categoria } : linha)));
      setGravadas((atuais) => [...atuais.filter((antiga) => antiga.id !== categoria.id), categoria]);
    }
    const nasCategorias = Object.keys(achados).length > 0;
    if (outraData) {
      const resposta = await chamar(() => salvarConfigDoAPagarAcao({ desde }));
      if (resposta.ok) {
        setGravado(resposta.config.desde ?? "");
        setDesde(resposta.config.desde ?? "");
      } else achados.desde = resposta.erro;
    }
    // O erro numa aba escondida pareceria um Salvar que nao faz nada.
    if (nasCategorias) setAba("categorias");
    else if (achados.desde) setAba("geral");
    setErros(achados);
    setSalvo(Object.keys(achados).length === 0);
    setOcupado(false);
  }

  return (
    <Janela
      titulo={
        <span className="flex flex-wrap items-center gap-2">
          Ajustes de Contas a pagar
          {!editar && <SeloSomenteLeitura titulo="Você pode ver os ajustes, mas não mudar." />}
        </span>
      }
      alterado={alterado && !ocupado}
      porBaixo={nosBancos}
      aoFechar={ocupado ? () => {} : aoFechar}
      rodape={(pedirFechar) => (
        <>
          <span role="status" className="ml-auto text-xs text-emerald-700">
            {salvo && "Salvo."}
          </span>
          <button type="button" onClick={pedirFechar} disabled={ocupado} className={CLASSE_BOTAO}>
            Fechar
          </button>
          <button
            type="submit"
            form="form-dos-ajustes-a-pagar"
            disabled={!editar || ocupado || !alterado}
            title={!editar ? "Você pode ver os ajustes, mas não mudar." : alterado ? undefined : "Nada mudou."}
            className={CLASSE_PRINCIPAL}
          >
            {ocupado ? "Salvando…" : "Salvar"}
          </button>
        </>
      )}
    >
      <div role="tablist" aria-label="Partes dos ajustes" className="-mt-2 flex gap-1 border-b border-borda">
        {ABAS.map(({ id, rotulo }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`aba-ajuste-${id}`}
            aria-selected={aba === id}
            aria-controls={`painel-ajuste-${id}`}
            onClick={() => setAba(id)}
            className={`border-b-2 px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-acento ${aba === id ? "border-acento text-acento" : "border-transparent text-suave hover:text-texto"}`}
          >
            {rotulo}
          </button>
        ))}
      </div>

      <form id="form-dos-ajustes-a-pagar" onSubmit={salvar} className="min-h-80 pt-4">
        <div role="tabpanel" id="painel-ajuste-categorias" aria-labelledby="aba-ajuste-categorias" hidden={aba !== "categorias"}>
          <fieldset disabled={!editar || ocupado}>
            <ul className="space-y-2">
              {linhas.map((linha) => {
                const motivo = porQueACategoriaNaoDesativa(linha.id);
                return (
                  <li key={linha.chave}>
                    <div className="flex items-center gap-3">
                      <input
                        aria-label="Nome da categoria"
                        autoFocus={linha.nova}
                        maxLength={160}
                        value={linha.nome}
                        onChange={(evento) => mudarLinha(linha.chave, { nome: evento.target.value })}
                        aria-invalid={Boolean(erros[linha.chave])}
                        className={`${CAMPO} min-w-0 flex-1 ${linha.ativa ? "" : "text-suave"}`}
                      />
                      <span className="flex w-20 shrink-0 items-center text-sm">
                        {motivo ? (
                          <BolhaDeAjuda variante="inline-direita" texto={motivo} />
                        ) : (
                          <label className="flex cursor-pointer items-center gap-2 py-1.5">
                            <input type="checkbox" checked={linha.ativa} onChange={(evento) => mudarLinha(linha.chave, { ativa: evento.target.checked })} className="h-4 w-4 accent-acento" />
                            Ativa
                          </label>
                        )}
                      </span>
                    </div>
                    {erros[linha.chave] && <p className="mt-1 text-xs text-red-700">{erros[linha.chave]}</p>}
                  </li>
                );
              })}
            </ul>
            {editar && (
              <button type="button" onClick={novaLinha} className={`${CLASSE_BOTAO} mt-2.5`}>
                <Plus size={14} aria-hidden="true" />
                Categoria
              </button>
            )}
          </fieldset>
        </div>

        <div role="tabpanel" id="painel-ajuste-geral" aria-labelledby="aba-ajuste-geral" hidden={aba !== "geral"} className="space-y-6">
          <Campo rotulo="Gerar contas das compras a partir de" ajuda={AJUDA_DO_CORTE} erro={erros.desde} nota={desde ? null : "Sem data: os pedidos de compra não viram conta."} className="w-60">
            <input type="date" disabled={!editar || ocupado} value={desde} onChange={(evento) => mexer(() => setDesde(evento.target.value))} aria-invalid={Boolean(erros.desde)} className={`${CAMPO} tabular-nums`} />
          </Campo>
          <button type="button" onClick={() => setNosBancos(true)} disabled={!financeira || ocupado} title={financeira ? undefined : NAO_VE_BANCOS} className={CLASSE_BOTAO}>
            <Landmark size={14} aria-hidden="true" />
            Contas bancárias
          </button>
        </div>
      </form>

      {nosBancos && (
        <JanelaContasBancarias
          contasBancarias={contasBancarias}
          config={financeira}
          editar={editarBancos}
          aoFechar={() => {
            setNosBancos(false);
            // A lista de bancos da janela de pagamento vem da pagina.
            router.refresh();
          }}
        />
      )}
    </Janela>
  );
}
