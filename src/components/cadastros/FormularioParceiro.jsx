"use client";

import { startTransition, useActionState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader } from "lucide-react";

import { salvarParceiro } from "@/app/cadastros/acoes";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import { PARCEIROS } from "@/lib/cadastros";
import Campo, { CLASSE_CAMPO, bordaDoCampo } from "./Campo";
import CampoCnpjFornecedor from "./CampoCnpjFornecedor";
import CampoSite from "./CampoSite";

const FORMAS_DE_PAGAMENTO = [
  { valor: "", rotulo: "Nenhuma" },
  { valor: "PIX", rotulo: "Pix" },
  { valor: "BOLETO", rotulo: "Boleto" },
  { valor: "CARTAO", rotulo: "Cartão" },
];

/** Radios de verdade e sem estado, como o nivel do cliente: o envio le o marcado, e a cor vem do `:checked`. */
function EscolhaDaForma({ forma, erro }) {
  return (
    <div>
      <span id="rotulo-forma" className="flex items-center gap-1 text-sm font-semibold">
        Forma de pagamento padrão
        <BolhaDeAjuda texto="O pedido de compra novo já nasce com esta forma e com os prazos. No pedido dá para mudar." variante="inline" />
      </span>
      <div role="radiogroup" aria-labelledby="rotulo-forma" className="mt-1 flex w-fit flex-wrap overflow-hidden rounded border border-borda text-[15px]">
        {FORMAS_DE_PAGAMENTO.map((opcao) => (
          <label
            key={opcao.valor || "nenhuma"}
            className="cursor-pointer px-3 py-2 font-medium text-suave transition-colors hover:bg-fundo has-[:checked]:bg-acento has-[:checked]:text-white has-[:disabled]:cursor-not-allowed has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-acento has-[:focus-visible]:ring-inset"
          >
            <input type="radio" name="formaDePagamentoPadrao" value={opcao.valor} defaultChecked={(forma ?? "") === opcao.valor} className="sr-only" />
            {opcao.rotulo}
          </label>
        ))}
      </div>
      {erro && <p className="mt-1 text-[11px] text-red-700">{erro}</p>}
    </div>
  );
}

/**
 * Formulario de fornecedor ou concorrente (`slug`). `parceiro` nulo = cadastro
 * novo. `fontes` sao as de Mercados que podem ser ligadas a este tipo;
 * `categorias`, as de despesa que o fornecedor pode ter.
 *
 * Campos nao controlados (`defaultValue`). O envio e MANUAL (`onSubmit`), e nao
 * `<form action>`: o React 19 limpa o formulario depois de uma action de
 * formulario e devolve cada campo ao valor inicial, entao num Salvar recusado
 * (nome repetido) a lista de fonte de coleta voltava ao que estava salvo. Chamando
 * a action a mao, nada e limpo e o que o operador digitou fica. (Antes o que foi
 * enviado virava o valor inicial, o que nao alcancava a lista.)
 */
export default function FormularioParceiro({ slug, parceiro, fontes, categorias = [], usos, somenteLeitura = false }) {
  const router = useRouter();
  const config = PARCEIROS[slug];
  // Concorrente nao e alguem com quem se negocia: sem CNPJ, contato nem prazo.
  // So o fornecedor tem pedido minimo e condicoes; so quem tem site varrido
  // oferece a ligacao com uma fonte de Mercados. (A transportadora tem formulario
  // proprio: `FormularioTransportadora`.)
  const ehFornecedor = slug === "fornecedores";
  const temNegociacao = ehFornecedor;
  const temFonte = config.tiposDeFonte.length > 0;
  const inicial = parceiro ?? { ativo: true };

  const voltar = `/cadastros/${slug}`;

  const [estado, acao, enviando] = useActionState(async (anterior, formData) => {
    const resultado = await salvarParceiro(slug, parceiro?.id ?? null, anterior, formData);
    if (resultado.ok) router.push(voltar);
    return resultado;
  }, null);

  function aoEnviar(evento) {
    evento.preventDefault();
    const dados = new FormData(evento.currentTarget);
    startTransition(() => acao(dados));
  }

  const erros = estado?.erros ?? {};
  const valor = (campo) => inicial[campo] ?? "";

  return (
    <form onSubmit={aoEnviar} className="max-w-3xl space-y-4">
      {/* Tela em `ver` (Acessos): os campos travam todos de uma vez; o Voltar e um link e continua funcionando. */}
      <fieldset disabled={somenteLeitura} className="m-0 min-w-0 space-y-4 border-0 p-0">
      <div className="grid gap-4 rounded-lg border border-borda bg-superficie p-4 md:grid-cols-2">
        <div className="md:col-span-2">
          <Campo nome="nome" rotulo="Nome" erro={erros.nome} defaultValue={valor("nome")} required autoFocus />
        </div>

        {temNegociacao && (
          <>
            <CampoCnpjFornecedor
              erro={erros.cnpj}
              cnpjInicial={valor("cnpj")}
              estrangeiroInicial={inicial.estrangeiro === true}
            />
            <Campo
              nome="contato"
              rotulo="Contato"
              erro={erros.contato}
              defaultValue={valor("contato")}
              ajuda="Nome de quem atende, por exemplo o vendedor."
            />
          </>
        )}

        <Campo nome="telefone" rotulo="Telefone / WhatsApp" erro={erros.telefone} defaultValue={valor("telefone")} />
        <Campo nome="email" rotulo="E-mail" type="email" erro={erros.email} defaultValue={valor("email")} />

        <div className="md:col-span-2">
          <CampoSite
            erro={erros.site}
            siteInicial={valor("site")}
            ajuda="Endereço de venda do site, com http ou https. O botão Abrir site leva até ele."
          />
        </div>

        {temNegociacao && (
          <Campo
            nome="prazoEntregaDias"
            rotulo="Prazo de entrega (dias)"
            type="number"
            min="0"
            step="1"
            erro={erros.prazoEntregaDias}
            defaultValue={valor("prazoEntregaDias")}
          />
        )}

        {ehFornecedor && (
          <>
            <Campo
              nome="pedidoMinimo"
              rotulo="Pedido mínimo (R$)"
              type="number"
              min="0"
              step="0.01"
              erro={erros.pedidoMinimo}
              defaultValue={valor("pedidoMinimo") === "" ? "" : String(valor("pedidoMinimo"))}
            />
            <Campo
              nome="moedaLista"
              rotulo="Moeda da lista"
              erro={erros.moedaLista}
              ajuda="Lista em dólar é convertida em reais com o PTAX do dia a cada Atualizar dados."
            >
              <select
                id="moedaLista"
                name="moedaLista"
                defaultValue={valor("moedaLista") || "BRL"}
                className={`${CLASSE_CAMPO} ${bordaDoCampo(erros.moedaLista)}`}
              >
                <option value="BRL">R$ (real)</option>
                <option value="USD">US$ (dólar)</option>
              </select>
            </Campo>
            <Campo
              nome="fatorImportacao"
              rotulo="Fator de importação"
              type="number"
              min="1"
              step="0.01"
              placeholder="1"
              erro={erros.fatorImportacao}
              defaultValue={valor("fatorImportacao") === "" ? "" : String(valor("fatorImportacao"))}
              ajuda="Frete e impostos da importação. Fator 2: R$10 convertidos viram R$20 de custo. Vazio = 1."
            />
            <div className="md:col-span-2">
              <Campo
                nome="condicoesPagamento"
                rotulo="Condições de pagamento"
                erro={erros.condicoesPagamento}
                defaultValue={valor("condicoesPagamento")}
                placeholder="Ex.: pix à vista, boleto 28 dias"
              />
            </div>
            <div className="md:col-span-2">
              <EscolhaDaForma forma={inicial.formaDePagamentoPadrao} erro={erros.formaDePagamentoPadrao} />
            </div>
            <Campo
              nome="prazosDePagamento"
              rotulo="Prazos (dias após o envio)"
              erro={erros.prazosDePagamento}
              defaultValue={(inicial.prazosDePagamento ?? []).join("/")}
              placeholder="28/35/42"
              autoComplete="off"
              ajuda="Uma parcela por prazo, contada do dia em que o pedido é enviado."
            />
            <Campo
              nome="categoriaDeDespesaId"
              rotulo="Categoria de despesa"
              erro={erros.categoriaDeDespesaId}
              ajuda="Em que categoria entram as contas a pagar dos pedidos deste fornecedor. Nenhuma: Mercadoria para revenda."
            >
              <select
                id="categoriaDeDespesaId"
                name="categoriaDeDespesaId"
                defaultValue={valor("categoriaDeDespesaId")}
                className={`${CLASSE_CAMPO} ${bordaDoCampo(erros.categoriaDeDespesaId)}`}
              >
                <option value="">Nenhuma</option>
                {categorias.map((categoria) => (
                  <option key={categoria.id} value={categoria.id}>
                    {categoria.ativa ? categoria.nome : `${categoria.nome} (desativada)`}
                  </option>
                ))}
              </select>
            </Campo>
          </>
        )}

        {temFonte && (
          <div className="md:col-span-2">
            <Campo
              nome="fonteId"
              rotulo="Fonte de coleta"
              erro={erros.fonteId}
              ajuda="Liga este cadastro ao site que o sistema varre em Mercados. Opcional: nada muda na coleta."
            >
              <select
                id="fonteId"
                name="fonteId"
                defaultValue={valor("fonteId")}
                className={`${CLASSE_CAMPO} ${bordaDoCampo(erros.fonteId)}`}
              >
                <option value="">Nenhuma</option>
                {fontes.map((fonte) => (
                  <option key={fonte.id} value={fonte.id}>
                    {fonte.nome} — {fonte.dominio}
                  </option>
                ))}
              </select>
            </Campo>
          </div>
        )}

        <div className="md:col-span-2">
          <Campo nome="observacoes" rotulo="Observações" erro={erros.observacoes}>
            <textarea
              id="observacoes"
              name="observacoes"
              rows={4}
              defaultValue={valor("observacoes")}
              className={`${CLASSE_CAMPO} border-borda focus:border-acento`}
            />
          </Campo>
        </div>

        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" name="ativo" defaultChecked={inicial.ativo !== false} className="h-4 w-4 accent-acento" />
          Ativo
        </label>
      </div>

      {ehFornecedor && parceiro && (
        <p className="text-xs text-suave">
          {usos > 0
            ? `Este fornecedor abastece ${usos} produto(s) do catálogo, por isso não pode ser excluído enquanto houver vínculo.`
            : "Nenhum produto do catálogo usa este fornecedor ainda."}
        </p>
      )}

      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        {!somenteLeitura && (
          <button
            type="submit"
            disabled={enviando}
            className="inline-flex items-center gap-1.5 rounded bg-acento px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            {enviando && <Loader size={14} className="animate-spin" />}
            Salvar
          </button>
        )}
        <Link href={voltar} className="rounded border border-borda px-4 py-2 text-sm hover:bg-fundo">
          {somenteLeitura ? "Voltar" : "Cancelar"}
        </Link>
        {estado?.erro && <span className="text-sm text-red-700">{estado.erro}</span>}
      </div>
    </form>
  );
}
