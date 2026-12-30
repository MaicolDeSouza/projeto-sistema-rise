"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Landmark, Plus } from "lucide-react";

import SeloSomenteLeitura from "@/components/acessos/SeloSomenteLeitura";
import { salvarCartaoAcao, salvarCategoriaAcao, salvarConfigDoAPagarAcao, salvarPadraoDoSiteAcao } from "@/app/financeiro/pagar/acoes";
import Janela from "@/components/ferramentas/licencas/Janela";
import { CLASSE_BOTAO, CLASSE_PRINCIPAL } from "@/components/ferramentas/licencas/formato";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { porQueACategoriaNaoDesativa } from "@/lib/financeiro/pagar/regras";

import { CAMPO, Campo } from "../Campos";
import JanelaContasBancarias from "../JanelaContasBancarias";
import { chamar } from "../formato";
import AbaDosCartoes from "./AbaDosCartoes";
import AbaDosSites, { SITES_DE_COMPRA } from "./AbaDosSites";

const ABAS = [
  { id: "categorias", rotulo: "Categorias" },
  { id: "cartoes", rotulo: "Cartões" },
  { id: "sites", rotulo: "Sites" },
  { id: "geral", rotulo: "Geral" },
];
const AJUDA_DO_CORTE =
  "O pedido de compra enviado ao fornecedor nesta data ou depois vira conta sozinho, uma por parcela. Ao salvar a data, as compras do AliExpress e do Mercado Livre feitas desde ela e as contas fixas viram conta na hora. As contas que já existem não são apagadas. Em branco, nenhuma conta nasce sozinha.";
const linhaDoCartao = (cartao) => ({ ...cartao, chave: cartao.id, diaDoFechamento: String(cartao.diaDoFechamento), diaDoVencimento: String(cartao.diaDoVencimento) });
const semPadrao = { forma: "", cartaoId: null, contaBancariaId: null };
const padroesDa = (config) => Object.fromEntries(SITES_DE_COMPRA.map(({ id, coluna }) => [id, { ...semPadrao, ...config[coluna] }]));
const mesmoPadrao = (a, b) => ["forma", "cartaoId", "contaBancariaId"].every((campo) => (a[campo] || null) === (b[campo] || null));
const NAO_VE_BANCOS = "As contas bancárias são de Contas a receber, e você não tem acesso a essa tela.";

/**
 * A engrenagem de Contas a pagar: as categorias de despesa, os cartoes, como cada site e pago, a data em que os pedidos de compra passam a virar conta e o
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
  const [cartoesGravados, setCartoesGravados] = useState(inicial.cartoes);
  const [cartoes, setCartoes] = useState(() => inicial.cartoes.map(linhaDoCartao));
  const [padroesGravados, setPadroesGravados] = useState(() => padroesDa(inicial));
  const [padroes, setPadroes] = useState(padroesGravados);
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
  const cartoesMudados = cartoes.filter((linha) => {
    const antes = cartoesGravados.find(({ id }) => id === linha.id);
    if (!antes) return linha.nome.trim() !== "" || linha.diaDoFechamento !== "" || linha.diaDoVencimento !== "";
    const { nome, diaDoFechamento, diaDoVencimento, ativo } = linhaDoCartao(antes);
    return nome !== linha.nome.trim() || diaDoFechamento !== linha.diaDoFechamento || diaDoVencimento !== linha.diaDoVencimento || ativo !== linha.ativo;
  });
  const sitesMudados = SITES_DE_COMPRA.filter(({ id }) => !mesmoPadrao(padroes[id], padroesGravados[id]));
  const alterado = mudadas.length > 0 || outraData || cartoesMudados.length > 0 || sitesMudados.length > 0;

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
    // Os sites antes dos cartoes: trocar o padrao e desativar o cartao antigo cabem no mesmo Salvar.
    let nosSites = false;
    for (const { id, coluna } of sitesMudados) {
      const { forma, cartaoId, contaBancariaId } = padroes[id];
      const resposta = await chamar(() => salvarPadraoDoSiteAcao(id, forma ? { forma, cartaoId, contaBancariaId } : null));
      if (resposta.ok) {
        const gravadoAgora = { ...semPadrao, ...resposta.config[coluna] };
        setPadroes((atuais) => ({ ...atuais, [id]: gravadoAgora }));
        setPadroesGravados((atuais) => ({ ...atuais, [id]: gravadoAgora }));
      } else {
        achados[`site-${id}`] = resposta.erro;
        nosSites = true;
      }
    }
    let nosCartoes = false;
    for (const { chave, id, nome, diaDoFechamento, diaDoVencimento, ativo } of cartoesMudados) {
      const resposta = await chamar(() => salvarCartaoAcao({ id, nome, diaDoFechamento, diaDoVencimento, ativo }));
      if (!resposta.ok) {
        achados[`cartao-${chave}`] = { campos: Object.keys(resposta.erros ?? {}), texto: Object.values(resposta.erros ?? { geral: resposta.erro }).join(" ") };
        nosCartoes = true;
        continue;
      }
      const { cartao } = resposta;
      setCartoes((atuais) => atuais.map((linha) => (linha.chave === chave ? { ...linhaDoCartao(cartao), chave } : linha)));
      setCartoesGravados((atuais) => [...atuais.filter((antigo) => antigo.id !== cartao.id), cartao]);
    }
    if (outraData) {
      const resposta = await chamar(() => salvarConfigDoAPagarAcao({ desde }));
      if (resposta.ok) {
        setGravado(resposta.config.desde ?? "");
        setDesde(resposta.config.desde ?? "");
      } else achados.desde = resposta.erro;
    }
    // O erro numa aba escondida pareceria um Salvar que nao faz nada.
    if (nasCategorias) setAba("categorias");
    else if (nosCartoes) setAba("cartoes");
    else if (nosSites) setAba("sites");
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

        <div role="tabpanel" id="painel-ajuste-cartoes" aria-labelledby="aba-ajuste-cartoes" hidden={aba !== "cartoes"}>
          <AbaDosCartoes
            linhas={cartoes}
            erros={erros}
            editar={editar}
            ocupado={ocupado}
            aoMudar={(chave, novos) => mexer(() => setCartoes((atuais) => atuais.map((linha) => (linha.chave === chave ? { ...linha, ...novos } : linha))))}
            aoAdicionar={() => mexer(() => setCartoes((atuais) => [...atuais, { chave: `novo-${atuais.length}`, id: undefined, nome: "", diaDoFechamento: "", diaDoVencimento: "", ativo: true, nova: true }]))}
            aoOrdenar={(comparar) => setCartoes((atuais) => [...atuais].sort(comparar))}
          />
        </div>

        <div role="tabpanel" id="painel-ajuste-sites" aria-labelledby="aba-ajuste-sites" hidden={aba !== "sites"}>
          <AbaDosSites padroes={padroes} cartoes={cartoesGravados} contasBancarias={contasBancarias} erros={erros} desligado={!editar || ocupado} aoMudar={(site, padrao) => mexer(() => setPadroes((atuais) => ({ ...atuais, [site]: padrao })))} />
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
