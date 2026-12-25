"use client";

import { useState } from "react";
import { Plus } from "lucide-react";

import SeloSomenteLeitura from "@/components/acessos/SeloSomenteLeitura";
import { salvarConfigFinanceiraAcao, salvarContaBancariaAcao } from "@/app/financeiro/receber/acoes";
import Janela from "@/components/ferramentas/licencas/Janela";
import { CLASSE_BOTAO, CLASSE_PRINCIPAL } from "@/components/ferramentas/licencas/formato";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { CONTA_DO_MERCADO_PAGO } from "@/lib/financeiro/regras";

import { CAMPO } from "./Campos";
import { chamar } from "./formato";

// As chaves das Taxas de venda da Loja Integrada: e por elas que a venda procura o prazo.
const FORMAS_DA_LOJA = [
  ["pix", "Pix"],
  ["boleto", "Boleto"],
  ["cartao_credito", "Cartão de crédito"],
];
const MOTIVO_DO_MERCADO_PAGO = "Recebe as baixas automáticas do Mercado Pago e não pode ser desativada.";

const soDigitos = (texto) => texto.replace(/\D/g, "").slice(0, 2);
const prazosDa = (config) => Object.fromEntries(FORMAS_DA_LOJA.map(([forma]) => [forma, config.repasseLI[forma] == null ? "" : String(config.repasseLI[forma])]));

/**
 * A engrenagem de Contas a receber: as contas bancarias, a hora do aviso no Telegram e o prazo do repasse da Loja Integrada. Um
 * Salvar so, que manda apenas o que mudou.
 */
export default function JanelaContasBancarias({ contasBancarias, config: inicial, editar, aoFechar }) {
  const [gravadas, setGravadas] = useState(contasBancarias);
  const [linhas, setLinhas] = useState(() => contasBancarias.map((conta) => ({ ...conta, chave: conta.id })));
  const [config, setConfig] = useState(inicial);
  const [hora, setHora] = useState(String(inicial.telegramHora));
  const [prazos, setPrazos] = useState(() => prazosDa(inicial));
  const [erros, setErros] = useState({});
  const [salvo, setSalvo] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  const mudadas = linhas.filter((linha) => {
    const antes = gravadas.find(({ id }) => id === linha.id);
    // A linha nova deixada em branco nao e nada.
    return antes ? antes.nome !== linha.nome.trim() || antes.ativa !== linha.ativa : linha.nome.trim() !== "";
  });
  const outraHora = hora !== String(config.telegramHora);
  const outrosPrazos = FORMAS_DA_LOJA.some(([forma]) => prazos[forma] !== prazosDa(config)[forma]);
  const alterado = mudadas.length > 0 || outraHora || outrosPrazos;

  const mexer = (mudar) => {
    setSalvo(false);
    setErros({});
    mudar();
  };
  const mudarLinha = (chave, novos) => mexer(() => setLinhas((atuais) => atuais.map((linha) => (linha.chave === chave ? { ...linha, ...novos } : linha))));

  async function salvar(evento) {
    evento.preventDefault();
    if (ocupado || !alterado) return;
    setOcupado(true);
    const achados = {};
    for (const { chave, id, nome, ativa } of mudadas) {
      const resposta = await chamar(() => salvarContaBancariaAcao({ id, nome, ativa }));
      if (!resposta.ok) {
        achados[chave] = resposta.erro;
        continue;
      }
      const { contaBancaria } = resposta;
      setLinhas((atuais) => atuais.map((linha) => (linha.chave === chave ? { ...linha, ...contaBancaria } : linha)));
      setGravadas((atuais) => [...atuais.filter((antiga) => antiga.id !== contaBancaria.id), contaBancaria]);
    }
    if (outraHora || outrosPrazos) {
      // Vazio = sem prazo: a forma sai da tabela. As que esta janela nao mostra ficam como estao.
      const tabela = { ...config.repasseLI };
      for (const [forma] of FORMAS_DA_LOJA) {
        if (prazos[forma] === "") delete tabela[forma];
        else tabela[forma] = prazos[forma];
      }
      const resposta = await chamar(() => salvarConfigFinanceiraAcao({ ...(outraHora && { telegramHora: hora }), ...(outrosPrazos && { repasseLI: tabela }) }));
      if (resposta.ok) {
        setConfig(resposta.config);
        setHora(String(resposta.config.telegramHora));
        setPrazos(prazosDa(resposta.config));
      } else achados.config = resposta.erro;
    }
    setErros(achados);
    setSalvo(Object.keys(achados).length === 0);
    setOcupado(false);
  }

  const novaLinha = () => mexer(() => setLinhas((atuais) => [...atuais, { chave: `nova-${atuais.length}`, id: undefined, nome: "", ativa: true, nova: true }]));

  return (
    <Janela
      titulo={
        <span className="flex flex-wrap items-center gap-2">
          Ajustes de Contas a receber
          {!editar && <SeloSomenteLeitura titulo="Você pode ver os ajustes, mas não mudar." />}
        </span>
      }
      alterado={alterado && !ocupado}
      aoFechar={ocupado ? () => {} : aoFechar}
      rodape={(pedirFechar) => (
        <>
          <span role="status" className="ml-auto text-xs text-emerald-700">
            {salvo && "Salvo."}
          </span>
          <button type="button" onClick={pedirFechar} disabled={ocupado} className={CLASSE_BOTAO}>
            Fechar
          </button>
          {editar && (
            <button type="submit" form="form-dos-ajustes" disabled={ocupado || !alterado} title={alterado ? undefined : "Nada mudou."} className={CLASSE_PRINCIPAL}>
              {ocupado ? "Salvando…" : "Salvar"}
            </button>
          )}
        </>
      )}
    >
      <form id="form-dos-ajustes" onSubmit={salvar}>
        <fieldset disabled={!editar || ocupado} className="space-y-6">
          <section aria-labelledby="ajustes-contas">
            <h3 id="ajustes-contas" className="mb-2 text-sm font-semibold">
              Contas bancárias
            </h3>
            <ul className="space-y-2">
              {linhas.map((linha) => {
                const doMercadoPago = linha.id === CONTA_DO_MERCADO_PAGO;
                return (
                  <li key={linha.chave}>
                    <div className="flex items-center gap-3">
                      <input
                        aria-label="Nome da conta bancária"
                        autoFocus={linha.nova}
                        maxLength={160}
                        value={linha.nome}
                        onChange={(evento) => mudarLinha(linha.chave, { nome: evento.target.value })}
                        aria-invalid={Boolean(erros[linha.chave])}
                        className={`${CAMPO} min-w-0 flex-1 ${linha.ativa ? "" : "text-suave"}`}
                      />
                      <label title={doMercadoPago ? MOTIVO_DO_MERCADO_PAGO : undefined} className={`flex shrink-0 items-center gap-2 py-1.5 text-sm ${doMercadoPago ? "cursor-not-allowed text-suave" : "cursor-pointer"}`}>
                        <input type="checkbox" checked={linha.ativa} disabled={doMercadoPago} onChange={(evento) => mudarLinha(linha.chave, { ativa: evento.target.checked })} className="h-4 w-4 accent-acento" />
                        Ativa
                      </label>
                    </div>
                    {erros[linha.chave] && <p className="mt-1 text-xs text-red-700">{erros[linha.chave]}</p>}
                  </li>
                );
              })}
            </ul>
            {editar && (
              <button type="button" onClick={novaLinha} className={`${CLASSE_BOTAO} mt-2.5`}>
                <Plus size={14} aria-hidden="true" />
                Nova conta bancária
              </button>
            )}
          </section>

          <section aria-labelledby="ajustes-repasse">
            <h3 id="ajustes-repasse" className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
              Dias para o repasse da Loja Integrada
              <BolhaDeAjuda variante="inline" texto="Contados do dia em que o cliente pagou: é o vencimento da conta. Vale para as vendas lidas daqui em diante." />
            </h3>
            <div className="grid grid-cols-3 gap-3">
              {FORMAS_DA_LOJA.map(([forma, rotulo]) => (
                <label key={forma} className="block">
                  <span className="mb-1 block text-xs font-medium text-suave">{rotulo}</span>
                  <input inputMode="numeric" value={prazos[forma]} placeholder="0" onChange={(evento) => mexer(() => setPrazos({ ...prazos, [forma]: soDigitos(evento.target.value) }))} className={`${CAMPO} tabular-nums`} />
                </label>
              ))}
            </div>
          </section>

          <section aria-labelledby="ajustes-aviso">
            <h3 id="ajustes-aviso" className="mb-2 text-sm font-semibold">
              Aviso do dia
            </h3>
            <label className="flex items-center gap-2 text-sm">
              Avisar no Telegram às
              <input inputMode="numeric" value={hora} onChange={(evento) => mexer(() => setHora(soDigitos(evento.target.value)))} className={`${CAMPO} w-14! text-center tabular-nums`} />h
            </label>
          </section>
          {erros.config && (
            <p role="alert" className="text-sm text-red-700">
              {erros.config}
            </p>
          )}
        </fieldset>
      </form>
    </Janela>
  );
}
