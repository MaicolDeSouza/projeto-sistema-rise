"use client";

import { useState } from "react";
import { Lock } from "lucide-react";

import SecaoDoAnuncio from "@/components/anuncios/ml/SecaoDoAnuncio";
import {
  DIAS_ATE_O_CONTATO,
  DIAS_DE_VALIDADE,
  FORMAS_DE_PAGAMENTO,
  FRETES_COM_TRANSPORTE,
  GARANTIAS_DA_PROPOSTA,
  ROTULO_DO_FRETE,
  TEXTO_DO_FRETE,
  VENDEDORES_DA_PROPOSTA,
  dataBR,
  diasEntre,
  hojeEmSaoPaulo,
  lerDesconto,
  planoDaCondicao,
  prazoGeral,
  somarDias,
  textoDoPagamento,
  valoresDoPagamento,
} from "@/lib/propostas/regras";
import { campo, Rotulo } from "./CartaoCliente";
import { doTexto, moeda, paraTexto, soDecimal, soDigitos } from "./formato";
import CampoComLista from "./CampoComLista";
import { QuadroDosTotais } from "./PecasDosTotais";

/**
 * Um campo de "N dias" com lista (validade e proximo contato, 17/11/2026): escolher "15 dias" ou digitar "45" grava a
 * DATA de hoje + N; o campo mostra quantos dias faltam ate a data gravada e, ao lado, a propria data. Enquanto se digita,
 * o texto e o digitado (senao "4" viraria "4 dias" no meio do "45").
 */
function CampoDeDias({ opcoes, data, editar, aoMudarData, rotuloDaSeta, permitirVazio = false, destaque = "", sufixo = (d) => `(${dataBR(d)})` }) {
  const [digitando, setDigitando] = useState(null);
  const hoje = hojeEmSaoPaulo();
  const dias = data ? diasEntre(hoje, data) : null;
  const mostrado = dias === null ? "" : dias < 0 ? `Venceu há ${-dias} dia${dias === -1 ? "" : "s"}` : `${dias} dia${dias === 1 ? "" : "s"}`;
  return (
    <span className="flex items-center gap-2" onBlur={() => setDigitando(null)}>
      <span className="min-w-0 flex-1">
        <CampoComLista
          opcoes={opcoes.map((d) => ({ id: String(d), nome: `${d} dias` }))}
          id={dias !== null && opcoes.includes(dias) ? String(dias) : ""}
          texto={digitando ?? mostrado}
          editar={editar}
          aoMudar={({ id, texto }) => {
            setDigitando(texto);
            const n = Number(String(id || texto).replace(/\D/g, ""));
            if (n > 0 && n <= 3650) aoMudarData(somarDias(hoje, n));
            else if (!texto.trim() && permitirVazio) aoMudarData("");
          }}
          placeholder="Escolha ou digite os dias"
          rotuloDaSeta={rotuloDaSeta}
          className={`${campo} ${destaque}`}
        />
      </span>
      {data && <span className="shrink-0 text-sm text-suave tabular-nums">{sufixo(data)}</span>}
    </span>
  );
}

/**
 * "Condicoes da proposta" (pedido do dono em 17/11/2026, no molde do card Pagamento): validade da cotacao, garantia,
 * proximo contato e vendedor, cada um com as opcoes e o campo aberto para digitar. Substituiu o card "Validade e contato"
 * e tirou a garantia e o vendedor da aba "Observacoes para o cliente".
 */
/**
 * "Assinar digitalmente" (17/11/2026, "apenas as marcadas"): o PDF sai assinado pelo e-CNPJ da empresa. Sem certificado a
 * chave fica desligada com o motivo no title (regra 8); marcada com o certificado vencido, uma linha ambar diz que sai sem.
 */
function AssinarDigitalmente({ formulario, editar, certificado, aoMudar }) {
  const marcada = Boolean(formulario.assinarDigitalmente);
  // Desmarcar continua possivel sem certificado (quem tirou o certificado ainda desliga a marca).
  const desligada = !editar || (!certificado && !marcada);
  const motivo = !certificado ? "Cadastre o certificado digital em Configurações › Dados da empresa." : undefined;
  return (
    <div className="mt-4 border-t border-borda pt-3">
      <div className="flex flex-wrap items-center gap-3" title={motivo}>
        <Interruptor ligado={marcada} desabilitado={desligada} rotulo="Assinar digitalmente" aoMudar={(v) => aoMudar("assinarDigitalmente", v)} />
        <span className="text-sm font-medium text-texto">Assinar digitalmente</span>
        {marcada && certificado && !certificado.vencido && <span className="text-xs text-suave">por {certificado.razaoSocial}</span>}
      </div>
      {marcada && certificado?.vencido && (
        <p className="mt-2 text-xs text-amber-700">Certificado vencido em {dataBR(new Date(certificado.validoAte))}: o PDF sai sem assinatura.</p>
      )}
      {marcada && !certificado && <p className="mt-2 text-xs text-amber-700">Sem certificado digital: o PDF sai sem assinatura.</p>}
    </div>
  );
}

export function CartaoCondicoesDaProposta({ formulario, editar, editarValidade, vencida, venceuEm, contatoAgora, erros, aoMudar, certificado = null, className = "" }) {
  return (
    <SecaoDoAnuncio className={className} titulo="Condições da proposta" ajuda="Validade, garantia e vendedor saem no PDF; o próximo contato é só interno (o “!” da lista).">
      <div className="grid gap-3 sm:grid-cols-2">
        <Rotulo texto="Validade da cotação" erro={erros.validadeAte}>
          <CampoDeDias opcoes={DIAS_DE_VALIDADE} data={formulario.validadeAte} editar={editarValidade} aoMudarData={(d) => aoMudar("validadeAte", d)} rotuloDaSeta="Opções de validade" sufixo={(d) => `(até ${dataBR(d)})`} />
        </Rotulo>
        <Rotulo texto="Garantia">
          <CampoComLista
            opcoes={GARANTIAS_DA_PROPOSTA.map((g) => ({ id: g, nome: g }))}
            id={GARANTIAS_DA_PROPOSTA.includes(formulario.garantia) ? formulario.garantia : ""}
            texto={formulario.garantia}
            editar={editar}
            aoMudar={({ texto }) => aoMudar("garantia", texto)}
            placeholder="Escolha ou digite a garantia"
            rotuloDaSeta="Opções de garantia"
            className={campo}
          />
        </Rotulo>
        <Rotulo texto="Próximo contato" erro={erros.proximoContato}>
          <CampoDeDias
            opcoes={DIAS_ATE_O_CONTATO}
            data={formulario.proximoContato}
            editar={editar}
            permitirVazio
            aoMudarData={(d) => aoMudar("proximoContato", d)}
            rotuloDaSeta="Opções de próximo contato"
            destaque={contatoAgora ? "border-amber-400 bg-amber-50" : ""}
          />
        </Rotulo>
        <Rotulo texto="Vendedor">
          <CampoComLista
            opcoes={VENDEDORES_DA_PROPOSTA.map((v) => ({ id: v, nome: v }))}
            id={VENDEDORES_DA_PROPOSTA.includes(formulario.vendedor) ? formulario.vendedor : ""}
            texto={formulario.vendedor}
            editar={editar}
            aoMudar={({ texto }) => aoMudar("vendedor", texto.slice(0, 120))}
            placeholder="Escolha ou digite o vendedor"
            rotuloDaSeta="Opções de vendedor"
            className={campo}
          />
        </Rotulo>
      </div>
      <AssinarDigitalmente formulario={formulario} editar={editar} certificado={certificado} aoMudar={aoMudar} />
      {/* O que o PDF mostra (24/11/2026; antes vinha do padrao do cliente): comeca pelo cadastro do cliente e muda aqui. */}
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
        <div className="flex items-center gap-3">
          <Interruptor ligado={Boolean(formulario.mostrarMarcaModelo)} desabilitado={!editar} rotulo="Marca/Modelo no PDF" aoMudar={(v) => aoMudar("mostrarMarcaModelo", v)} />
          <span className="text-sm font-medium text-texto">Marca/Modelo no PDF</span>
        </div>
        <div className="flex items-center gap-3">
          <Interruptor ligado={Boolean(formulario.mostrarFaturamentoMinimo)} desabilitado={!editar} rotulo="Faturamento mínimo no PDF" aoMudar={(v) => aoMudar("mostrarFaturamentoMinimo", v)} />
          <span className="text-sm font-medium text-texto">Faturamento mínimo no PDF</span>
        </div>
      </div>
      {vencida && <p className="mt-3 text-xs text-suave">Venceu em {dataBR(venceuEm)}. Escolha uma nova validade e salve para reabrir.</p>}
    </SecaoDoAnuncio>
  );
}

// O cartao Pagamento mora em CartaoPagamento.jsx desde 23/12/2026 (a venda usa o mesmo).
export { default as CartaoPagamento, camposDaCondicao } from "./CartaoPagamento";

/** O interruptor do Rise (o mesmo desenho do "Ativo" do usuario e do atacado do ML). */
function Interruptor({ ligado, aoMudar, rotulo, desabilitado = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={ligado}
      aria-label={rotulo}
      disabled={desabilitado}
      onClick={() => aoMudar(!ligado)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-[background-color] duration-150 focus-visible:ring-2 focus-visible:ring-acento focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${ligado ? "bg-emerald-600" : "bg-slate-300"}`}
    >
      <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-150 ${ligado ? "translate-x-5" : ""}`} />
    </button>
  );
}

/**
 * Frete: CIF, FOB, Cliente retira ou A combinar (com a explicacao curta), transportadora, valor e prazo. Pedidos do dono
 * em 17/11/2026: a transportadora e uma das cadastradas OU digitada; no CIF, o interruptor dilui o frete nos produtos; o
 * prazo se chama "Prazo de entrega".
 */
/**
 * Na VENDA (23/12/2026, pedido do dono) o mesmo cartao muda em tres pontos, pelas propriedades: `rotuloDoCotar`
 * ("Simular frete"), `cotarNoFob` (simula tambem quando o cliente paga) e `simulacaoSalva` (a linha da simulacao fica
 * sempre a vista, com o valor e o "ver simulação", mesmo com o frete trocado a mao). `comDiluir` e `semTransportadora`
 * tiram o que a venda nao tem.
 */
export function CartaoFrete({
  formulario,
  transportadoras,
  editar,
  erros,
  aoMudar,
  aoCotar = null,
  className = "",
  rotuloDoCotar = "Cotar frete",
  cotarNoFob = false,
  simulacaoSalva = false,
  comDiluir = true,
  semTransportadora = false,
  ajuda = "O valor do frete soma no total só no CIF. No FOB o cliente paga direto à transportadora. No Frete grátis a loja paga e o valor fica só como custo. A transportadora vem da preferida do cliente.",
  tituloDoLivre = "Nome digitado: fica só nesta proposta, sem entrar no cadastro de transportadoras.",
  // O que vem abaixo de uma linha, no mesmo cartao (24/12/2026): na venda, o "Status do envio" com os botoes da etiqueta.
  rodape = null,
  // Uma linha embaixo do valor, no CIF (27/12/2026): na venda, o frete da proposta que ja esta no preco dos itens.
  aviso = null,
  // A venda com nota (27/12/2026): o botao no canto do titulo, o motivo do valor travado e o de cada tipo que nao se escolhe.
  acao = null,
  valorTravado = null,
  motivosDoTipo = {},
}) {
  // No Frete gratis (24/12/2026) tambem se cota: o valor e o custo que a loja paga.
  const podeCotar = aoCotar && (formulario.fretePorConta === "CIF" || formulario.fretePorConta === "GRATIS" || (cotarNoFob && formulario.fretePorConta === "FOB"));
  const dias = (n) => `${n} ${n === 1 ? "dia útil" : "dias úteis"}`;
  const comTransporte = FRETES_COM_TRANSPORTE.includes(formulario.fretePorConta);
  const gratis = formulario.fretePorConta === "GRATIS";
  // A linha da cotacao so vale enquanto o frete e o cotado: trocado a mao, o servidor apaga a cotacao no Salvar.
  const cotacao = formulario.cotacaoDoFrete;
  const cotacaoVale =
    (formulario.fretePorConta === "CIF" || gratis) && cotacao && Math.round(Number(String(formulario.frete).replace(/\./g, "").replace(",", ".")) * 100) === Math.round(cotacao.valorCobrado * 100);
  return (
    <SecaoDoAnuncio className={className} titulo="Frete" ajuda={ajuda} acao={acao}>
      <div className="mb-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Frete por conta de">
        {Object.entries(ROTULO_DO_FRETE).map(([valor, texto]) => (
          <label
            key={valor}
            title={motivosDoTipo[valor]}
            className={`cursor-pointer rounded-md border px-3 py-1.5 text-sm transition-colors has-[:disabled]:cursor-not-allowed ${formulario.fretePorConta === valor ? "border-acento bg-acento/10 font-medium text-acento" : motivosDoTipo[valor] ? "border-borda text-suave opacity-50" : "border-borda text-suave hover:text-texto"}`}
          >
            <input type="radio" name="fretePorConta" value={valor} checked={formulario.fretePorConta === valor} disabled={!editar || Boolean(motivosDoTipo[valor])} onChange={() => aoMudar("fretePorConta", valor)} className="sr-only" />
            {texto}
          </label>
        ))}
      </div>
      {comTransporte && (
        <div className="grid gap-3 sm:grid-cols-3">
          {!semTransportadora && (
          <Rotulo texto="Transportadora" className="sm:col-span-3">
            <CampoComLista
              opcoes={transportadoras.map((t) => ({ id: t.id, nome: t.nomeFantasia || t.nome }))}
              id={formulario.transportadoraId}
              texto={formulario.transportadoraNome || ((t) => t?.nomeFantasia || t?.nome || "")(transportadoras.find((t) => t.id === formulario.transportadoraId))}
              editar={editar}
              aoMudar={({ id, texto }) => {
                aoMudar("transportadoraNome", texto);
                aoMudar("transportadoraId", id);
              }}
              placeholder="Escolha ou digite a transportadora"
              rotuloDaSeta="Mostrar as transportadoras cadastradas"
              tituloDoLivre={tituloDoLivre}
              className={campo}
            />
          </Rotulo>
          )}
          {/* Duas colunas: o valor e o botao "Cotar frete" lado a lado (numa so, o valor ficava com 3 digitos visiveis). */}
          <div className="sm:col-span-2">
            <Rotulo texto={gratis && !valorTravado ? "Custo do frete (R$), pago pela loja" : "Valor do frete (R$)"} erro={erros.frete}>
              <div className="flex gap-1.5">
                <span className="relative min-w-0 flex-1" title={valorTravado ?? undefined}>
                  <input inputMode="decimal" value={formulario.frete} disabled={!editar || Boolean(valorTravado)} aria-invalid={Boolean(erros.frete)} onChange={(e) => aoMudar("frete", soDecimal(e.target.value))} className={`${campo} tabular-nums`} />
                  {valorTravado && <Lock size={14} aria-hidden="true" className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-suave" />}
                </span>
                {podeCotar && (
                  <button
                    type="button"
                    data-tour="simular-frete"
                    onClick={() => aoCotar(false)}
                    disabled={!editar}
                    title={editar ? "Cotar no Melhor Envio com a caixa sugerida pelos itens" : "Só para leitura"}
                    className="shrink-0 rounded-md border border-acento px-2.5 text-sm font-medium whitespace-nowrap text-acento hover:bg-acento hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {rotuloDoCotar}
                  </button>
                )}
              </div>
            </Rotulo>
            {aviso && formulario.fretePorConta === "CIF" && <p className="mt-1 text-xs text-suave tabular-nums">{aviso}</p>}
            {simulacaoSalva && cotacao && (
              <p className="mt-1 text-xs text-suave tabular-nums">
                Simulado em {new Date(cotacao.cotadoEm).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" })}
                {cotacao.cepDestino ? ` · CEP ${cotacao.cepDestino}` : ""} · {cotacao.caixaNome ?? "medida digitada"} · {String(cotacao.pesoKg).replace(".", ",")} kg · {cotacao.transportadora}{" "}
                {cotacao.servicoNome}
                {cotacao.prazoDias ? `, ${dias(cotacao.prazoDias)}` : ""} · {moeda.format(cotacao.valorCobrado)}
                {editar && aoCotar && (
                  <>
                    {" · "}
                    <button type="button" onClick={() => aoCotar(true)} className="text-acento hover:underline">
                      ver simulação
                    </button>
                  </>
                )}
              </p>
            )}
            {!simulacaoSalva && cotacaoVale && (
              <p className="mt-1 text-xs text-suave tabular-nums">
                Cotado em {new Date(cotacao.cotadoEm).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" })} ·{" "}
                {cotacao.caixaNome ?? "medida digitada"} · {String(cotacao.pesoKg).replace(".", ",")} kg · {cotacao.servicoNome}
                {cotacao.prazoDias ? `, ${cotacao.prazoDias} ${cotacao.prazoDias === 1 ? "dia útil" : "dias úteis"}` : ""}
              </p>
            )}
            {comDiluir && formulario.fretePorConta === "CIF" && (
              <div className="mt-2 flex items-center gap-2 text-sm" title="Ligado: no PDF e no pedido do Bling o frete entra no preço de cada produto, proporcional ao valor do item. O total não muda.">
                <Interruptor ligado={Boolean(formulario.freteDiluido)} desabilitado={!editar} rotulo="Diluir o frete nos produtos" aoMudar={(ligado) => aoMudar("freteDiluido", ligado)} />
                <span className={formulario.freteDiluido ? "text-texto" : "text-suave"}>Diluir nos produtos</span>
              </div>
            )}
          </div>
          {/* O "Prazo de entrega (dias)" saiu daqui (pedido do dono em 17/11/2026): o prazo e o dos itens, com o campo
              "Todos os itens" em cima da coluna Prazo. A coluna prazoTransporteDias fica no banco, sem uso na tela. */}
        </div>
      )}
      {rodape && <div className="mt-4 border-t border-borda pt-3.5">{rodape}</div>}
    </SecaoDoAnuncio>
  );
}

/**
 * Totais: o desconto geral numa linha discreta (R$ ou %), a faixa com Subtotal, Desconto e Frete e o total em verde; custo
 * e lucro so para quem ve custo. Desde 24/12/2026 (pedido do dono) o Subtotal e o preco cheio dos produtos e o Desconto
 * soma o dos itens com o geral; os tres aparecem sempre, mesmo zerados. O campo `desconto` do formulario continua o texto
 * "5%" ou "50" de sempre: a escolha R$/% so poe ou tira o "%".
 */
export function CartaoTotais({ formulario, totais, editar, erros, aoMudar, veCusto }) {
  const desconto = lerDesconto(formulario.desconto);
  const diluido = Boolean(formulario.freteDiluido) && formulario.fretePorConta === "CIF" && totais.frete > 0;
  const emPercentual = String(formulario.desconto ?? "").includes("%");
  const numeroDoDesconto = String(formulario.desconto ?? "").replace(/%/g, "");
  return (
    <SecaoDoAnuncio titulo="Totais" ajuda="Subtotal: os produtos pelo preço cheio. Desconto: o dos itens mais o geral (o geral em % vale depois dos descontos dos itens e nunca sobre o frete). Impostos inclusos.">
      <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
        <QuadroDosTotais
          idDoCampo="desconto-geral-da-proposta"
          tipo={emPercentual ? "PERCENTUAL" : "VALOR"}
          valor={numeroDoDesconto}
          editar={editar}
          erro={erros.desconto ?? ("erro" in desconto ? desconto.erro : null)}
          aoMudarTipo={(tipo) => aoMudar("desconto", tipo === "PERCENTUAL" ? `${numeroDoDesconto}%` : numeroDoDesconto)}
          aoMudarValor={(texto) => aoMudar("desconto", emPercentual ? `${texto}%` : texto)}
          linhas={[
            // Frete diluido (17/11/2026): o subtotal ja leva o frete, como no PDF; o total nao muda.
            [diluido ? "Subtotal (com frete)" : "Subtotal", moeda.format(diluido ? Math.round((totais.bruto + totais.frete) * 100) / 100 : totais.bruto)],
            ["Desconto", `− ${moeda.format(totais.descontoTotal)}`],
            ["Frete", diluido ? "Incluso nos produtos" : moeda.format(totais.frete)],
          ]}
        >
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 px-3 tabular-nums">
            <dt className="text-suave">Prazo</dt>
            <dd className="text-right">{prazoGeral(formulario.itens.map((i) => ({ prontaEntrega: i.prontaEntrega, prazoDiasUteis: doTexto(i.prazoDiasUteis) })))}</dd>
            {veCusto && totais.lucro !== null && (
              <>
                <dt className="text-suave">Lucro</dt>
                <dd className={`text-right ${totais.lucro < 0 ? "text-rose-600" : "text-emerald-700"}`}>
                  {moeda.format(totais.lucro)} {totais.markup !== null && <span className="text-suave">(margem {Math.round(totais.markup)}%)</span>}
                </dd>
              </>
            )}
          </dl>
        </QuadroDosTotais>
        <div className="flex min-w-48 flex-col justify-center self-stretch rounded-lg border border-emerald-200 bg-emerald-50 px-5 py-4 sm:text-right">
          <p className="text-xs font-medium text-emerald-700">Total da proposta</p>
          <p className="text-2xl font-semibold tabular-nums text-emerald-800">{moeda.format(totais.total)}</p>
        </div>
      </div>
    </SecaoDoAnuncio>
  );
}

// Card "Notas e anexos" (pedido do dono em 17/11/2026). A aba "Contatos" (o historico do Registrar contato) saiu no mesmo
// dia, a pedido dele; o Registrar contato continua gravando.
const ABAS = [
  ["nf", "Dados para NF"],
  ["cliente", "Observações para a proposta"],
  ["internas", "Observações internas"],
  ["anexos", "Anexos"],
];

/**
 * "Notas e anexos" (pedido do dono em 17/11/2026, um card do tamanho dos outros tres): as abas Dados para NF (OC e texto
 * da NF), Observacoes para a proposta, Observacoes internas, Anexos (a OC do cliente e os gerais) e Contatos. Todas
 * montadas e so escondidas, para o Salvar nunca perder o digitado; `anexos` e `contatos` gravam na hora, fora do Salvar.
 */
export function CartaoNotasEAnexos({ formulario, editar, aoMudar, anexos, quantos, className = "" }) {
  const [aba, setAba] = useState("nf");
  return (
    <section className={`flex flex-col rounded-lg border border-borda bg-superficie ${className}`}>
      <header className="flex min-h-10 items-center rounded-t-lg border-b border-borda bg-fundo/70 px-4 py-2">
        <h3 className="text-sm font-semibold text-texto">Notas e anexos</h3>
      </header>
      <div className="flex overflow-x-auto border-b border-borda" role="tablist">
        {ABAS.map(([id, rotulo]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={aba === id}
            onClick={() => setAba(id)}
            className={`-mb-px border-b-2 px-3 py-2.5 text-[13px] whitespace-nowrap ${aba === id ? "border-acento font-medium text-texto" : "border-transparent text-suave hover:text-texto"}`}
          >
            {rotulo}
            {quantos?.[id] > 0 && <span className="ml-1.5 text-xs text-suave tabular-nums">{quantos[id]}</span>}
          </button>
        ))}
      </div>
      <div className="p-4">
        <div hidden={aba !== "nf"} className="grid gap-3">
          <Rotulo texto="Nº do pedido do cliente (OC)">
            <input value={formulario.ocCliente} disabled={!editar} onChange={(e) => aoMudar("ocCliente", e.target.value.slice(0, 60))} className={campo} />
          </Rotulo>
          <Rotulo texto="Observações da NF">
            <textarea rows={2} value={formulario.observacoesNf} disabled={!editar} onChange={(e) => aoMudar("observacoesNf", e.target.value)} className={`${campo} field-sizing-content min-h-16`} />
          </Rotulo>
        </div>
        {/* A garantia e o vendedor foram para o card "Condicoes da proposta" (17/11/2026). */}
        <div hidden={aba !== "cliente"}>
          <Rotulo texto="Observações para a proposta (saem no PDF)">
            <textarea rows={3} value={formulario.observacoesCliente} disabled={!editar} onChange={(e) => aoMudar("observacoesCliente", e.target.value)} className={`${campo} field-sizing-content min-h-20`} />
          </Rotulo>
        </div>
        <div hidden={aba !== "internas"}>
          <Rotulo texto="Observações internas (nunca saem no PDF)">
            <textarea rows={3} value={formulario.observacoesInternas} disabled={!editar} onChange={(e) => aoMudar("observacoesInternas", e.target.value)} className={`${campo} field-sizing-content min-h-20 bg-amber-50/40`} />
          </Rotulo>
        </div>
        <div hidden={aba !== "anexos"}>{anexos}</div>
      </div>
    </section>
  );
}
