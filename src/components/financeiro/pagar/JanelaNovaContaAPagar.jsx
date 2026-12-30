"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { buscarFornecedoresAcao, buscarPedidosDeCompraAcao, criarContasAPagarAcao } from "@/app/financeiro/pagar/acoes";
import Janela from "@/components/ferramentas/licencas/Janela";
import { CLASSE_BOTAO, CLASSE_PRINCIPAL } from "@/components/ferramentas/licencas/formato";
import CampoComLista from "@/components/propostas/CampoComLista";
import ConclusaoDoEnvio from "@/components/ui/ConclusaoDoEnvio";
import { numeroDoPedido } from "@/lib/compras/regras";
import { emDinheiro } from "@/lib/dinheiro";
import { CAMINHO_DA_LISTA_A_PAGAR } from "@/lib/financeiro/pagar/lista";
import { validarContaManual } from "@/lib/financeiro/pagar/regras";
import { parcelasManuais } from "@/lib/financeiro/regras";
import { FORMAS_DE_PAGAMENTO, dataBR, hojeEmSaoPaulo } from "@/lib/propostas/regras";

import { CAMPO, Campo, CampoDeDinheiro } from "../Campos";
import { chamar, quantasContas, valorDoCampo, valorParaCampo } from "../formato";
import CampoDeBusca from "./CampoDeBusca";

const FORMAS = FORMAS_DE_PAGAMENTO.map((nome) => ({ id: nome, nome }));
const CONFIRA = "Confira a lista antes de criar de novo.";
// `pedido` e o texto do campo; o resto tem o nome que `validarContaManual` e a criacao leem.
const VAZIA = { nome: "", fornecedorId: null, pedido: "", pedidoDeCompraId: null, descricao: "", categoriaId: "", valor: "", primeiroVencimento: "", parcelas: "1", forma: "", cartaoId: "", documento: "", observacoes: "" };

const doFornecedor = ({ nome, documento }) => ({ nome, detalhe: documento });
const doPedido = ({ numero, fornecedor }) => ({ nome: numeroDoPedido(numero), detalhe: fornecedor });

/** Conta digitada (contador, luz, frete de uma compra): N parcelas mensais, mostradas antes de criar. `inicial` = ja preenchida (o imposto do mes). */
export default function JanelaNovaContaAPagar({ categorias, cartoes, verPedido, inicial = null, aoFechar }) {
  const [campos, setCampos] = useState(() => ({ ...VAZIA, primeiroVencimento: hojeEmSaoPaulo(), ...inicial, valor: valorParaCampo(inicial?.valor) }));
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
  const texto = (campo) => ({ value: campos[campo], onChange: (evento) => mudar({ [campo]: evento.target.value }), "aria-invalid": Boolean(erros[campo]) });

  // Sem cartao cadastrado o campo nao existe; com ele, as quatro caixas dividem a linha em duas.
  const ativos = cartoes.filter(({ ativo }) => ativo);
  const largura = verPedido && ativos.length === 0 ? "sm:col-span-2" : "sm:col-span-3";

  const { pedido, ...resto } = campos;
  const dados = { ...resto, valor: valorDoCampo(campos.valor) };
  // A previa so depende do valor, das parcelas e da data.
  const parcelas = validarContaManual({ ...dados, nome: "x", categoriaId: "x" }).ok ? parcelasManuais(dados) : [];

  async function criar(evento) {
    evento.preventDefault();
    if (ocupado || naDuvida) return;
    const { erros: achados } = validarContaManual(dados);
    // Digitado e nao escolhido: criar sem a ligacao seria perder em silencio o que a pessoa pediu.
    if (pedido.trim() && !campos.pedidoDeCompraId) achados.pedido = "Escolha o pedido na lista ou apague o campo.";
    if (Object.keys(achados).length > 0) {
      setErros(achados);
      return;
    }
    setErro(null);
    setOcupado(true);
    const resposta = await chamar(() => criarContasAPagarAcao(dados));
    setOcupado(false);
    if (resposta.ok) setCriadas(resposta.contas);
    else if (resposta.erros) setErros(resposta.erros);
    else if (resposta.incerta) setNaDuvida(true);
    else setErro(resposta.erro);
  }

  if (criadas) {
    return (
      <ConclusaoDoEnvio
        titulo={`${criadas.length === 1 ? "Conta criada" : `${quantasContas(criadas.length)} criadas`} para ${criadas[0].credor}`}
        linhas={criadas.map(({ codigo, vencimento, valor }) => `${codigo}: ${emDinheiro(valor)}, vence ${dataBR(vencimento)}`)}
        aoFechar={aoFechar}
      />
    );
  }

  return (
    <Janela
      titulo="Nova conta a pagar"
      alterado={mexeu && !ocupado}
      aoFechar={ocupado ? () => {} : fechar}
      largura="max-w-xl"
      rodape={(pedirFechar) => (
        <>
          <button type="button" onClick={pedirFechar} disabled={ocupado} className={`${CLASSE_BOTAO} ml-auto`}>
            Cancelar
          </button>
          <button type="submit" form="form-nova-conta-a-pagar" disabled={ocupado || naDuvida} title={naDuvida ? CONFIRA : undefined} className={CLASSE_PRINCIPAL}>
            {ocupado ? "Criando…" : parcelas.length > 1 ? `Criar ${quantasContas(parcelas.length)}` : "Criar conta"}
          </button>
        </>
      )}
    >
      <form id="form-nova-conta-a-pagar" onSubmit={criar} noValidate>
        <fieldset disabled={ocupado} className="grid min-w-0 grid-cols-6 gap-x-4 gap-y-3.5">
          <Campo rotulo="A quem pagar" erro={erros.nome} nota={campos.fornecedorId ? "Ligado ao cadastro do fornecedor" : null} className="col-span-6">
            <CampoDeBusca
              autoFocus
              texto={campos.nome}
              escolhido={Boolean(campos.fornecedorId)}
              buscar={buscarFornecedoresAcao}
              chave="fornecedores"
              vazio="Nenhum fornecedor do Rise com esse nome. Vale o nome digitado."
              desenhar={doFornecedor}
              aoDigitar={(nome) => mudar({ nome, fornecedorId: null })}
              aoEscolher={({ id, nome }) => mudar({ nome, fornecedorId: id })}
              placeholder="Fornecedor do cadastro ou outro nome"
              aria-invalid={Boolean(erros.nome)}
            />
          </Campo>
          <Campo rotulo="Descrição" erro={erros.descricao} className="col-span-6 sm:col-span-4">
            <input maxLength={200} {...texto("descricao")} placeholder="Ex.: Conta de luz" className={CAMPO} />
          </Campo>
          <Campo rotulo="Categoria" erro={erros.categoria} className="col-span-6 sm:col-span-2">
            <select {...texto("categoriaId")} aria-invalid={Boolean(erros.categoria)} className={CAMPO}>
              <option value="">Escolha…</option>
              {categorias
                .filter(({ ativa }) => ativa)
                .map(({ id, nome }) => (
                  <option key={id} value={id}>
                    {nome}
                  </option>
                ))}
            </select>
          </Campo>

          <Campo rotulo="Valor total" erro={erros.valor} className="col-span-3 sm:col-span-2">
            <CampoDeDinheiro valor={campos.valor} aoMudar={(valor) => mudar({ valor })} aria-invalid={Boolean(erros.valor)} />
          </Campo>
          <Campo rotulo="Parcelas" ajuda="Mensais: cada uma vira uma conta." erro={erros.parcelas} className="col-span-3 sm:col-span-2">
            <input
              inputMode="numeric"
              maxLength={2}
              value={campos.parcelas}
              onChange={(evento) => mudar({ parcelas: evento.target.value.replace(/\D/g, "") })}
              aria-invalid={Boolean(erros.parcelas)}
              className={`${CAMPO} tabular-nums`}
            />
          </Campo>
          <Campo rotulo="1º vencimento" erro={erros.vencimento} className="col-span-6 sm:col-span-2">
            <input type="date" {...texto("primeiroVencimento")} aria-invalid={Boolean(erros.vencimento)} className={`${CAMPO} tabular-nums`} />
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

          <Campo rotulo="Forma" erro={erros.forma} solto className={`col-span-6 ${largura}`}>
            <CampoComLista
              opcoes={FORMAS}
              id={campos.forma}
              texto={campos.forma}
              editar
              aoMudar={(escolha) => mudar({ forma: escolha.texto.slice(0, 60) })}
              rotuloDaSeta="Ver as formas"
              className={CAMPO}
            />
          </Campo>
          {ativos.length > 0 && (
            <Campo rotulo="Cartão" ajuda="A conta entra na fatura do cartão, pela data do vencimento." erro={erros.cartao} className={`col-span-6 ${largura}`}>
              <select
                value={campos.cartaoId}
                onChange={(evento) => mudar({ cartaoId: evento.target.value, ...(evento.target.value && { forma: "Cartão" }) })}
                aria-invalid={Boolean(erros.cartao)}
                className={CAMPO}
              >
                <option value="">Nenhum</option>
                {ativos.map(({ id, nome }) => (
                  <option key={id} value={id}>
                    {nome}
                  </option>
                ))}
              </select>
            </Campo>
          )}
          <Campo rotulo="Documento" ajuda="O número da nota, do boleto ou o que ajudar a achar o pagamento no banco." erro={erros.documento} className={`col-span-6 ${largura}`}>
            <input maxLength={120} {...texto("documento")} className={CAMPO} />
          </Campo>
          {verPedido && (
            <Campo
              rotulo="Pedido de compra"
              ajuda="Opcional: liga a conta a uma compra, como o frete ou o imposto dela. O pedido não muda."
              erro={erros.pedido}
              className={`col-span-6 ${largura}`}
            >
              <CampoDeBusca
                texto={pedido}
                escolhido={Boolean(campos.pedidoDeCompraId)}
                buscar={buscarPedidosDeCompraAcao}
                chave="pedidos"
                minimo={1}
                vazio="Nenhum pedido encontrado."
                desenhar={doPedido}
                aoDigitar={(novo) => mudar({ pedido: novo, pedidoDeCompraId: null })}
                aoEscolher={({ id, numero }) => mudar({ pedido: numeroDoPedido(numero), pedidoDeCompraId: id })}
                placeholder="Número"
                aria-invalid={Boolean(erros.pedido)}
              />
            </Campo>
          )}
          <Campo rotulo="Observações" erro={erros.observacoes} className="col-span-6">
            <textarea rows={2} maxLength={2000} {...texto("observacoes")} className={`${CAMPO} resize-y`} />
          </Campo>
        </fieldset>
      </form>
      {naDuvida && (
        <div role="alert" className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <p>
            Sem resposta do Rise: não sei se {parcelas.length > 1 ? "as contas foram criadas" : "a conta foi criada"}. {CONFIRA}
          </p>
          <p className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 font-semibold">
            <a
              href={`${CAMINHO_DA_LISTA_A_PAGAR}?${new URLSearchParams({ situacao: "todas", busca: campos.nome.trim() })}`}
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-2 hover:no-underline"
            >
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
