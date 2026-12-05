"use client";

import { useEffect, useId, useImperativeHandle, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import {
  CheckSquare,
  Clock,
  ExternalLink,
  Loader,
  Pencil,
  Plus,
  Search,
  Square,
  Trash2,
  X,
} from "lucide-react";

import {
  buscarItemColetadoPorNome,
  definirFornecedorPadrao,
  consultarEstoqueFornecedores,
  custoParaAdicional,
  listarFornecedores,
  removerFornecedorDoProduto,
  salvarFornecedorDoProduto,
} from "@/app/produtos/acoes";
import { precoComImpostoTexto, precoDaFaixaTexto } from "@/components/mercados/precoTexto";
import { precoComImpostos as precoComImpostosCalc } from "@/lib/coleta/impostos";
import { situacaoDeEstoque } from "@/lib/estoqueDoConcorrente";
import { MAXIMO_ADICIONAIS, custoTotal, normalizarAdicionais, somaDosAdicionais } from "@/lib/custoAdicionalRegras";
import { podeRemoverFornecedor, semOFornecedor } from "@/lib/fornecedorPadrao";
import { enderecoParaAbrir } from "@/lib/coleta/fornecedores";
import CadastroRapidoFornecedor from "./CadastroRapidoFornecedor";
import BuscaColetadoPorCodigo from "./BuscaColetadoPorCodigo";
import FotoComLupa from "@/components/ui/FotoComLupa";
import { propsDoFundo } from "@/lib/fundoDaJanela";
import { contaDoPrecoOriginal, precoOriginalEmTexto } from "@/lib/coleta/moeda";
import Campo, { CLASSE_CAMPO, bordaDoCampo } from "@/components/cadastros/Campo";
import Janela from "@/components/ferramentas/licencas/Janela";
import { emDinheiro, formatoDeMoeda } from "@/lib/dinheiro";

const moeda = formatoDeMoeda();

// `precoFornecedor` e o que o fornecedor cobra; `adicionais` o que se soma a ele (pedido do dono em 24/10/2026). O
// custo da linha (`precoCusto` no vinculo) e o total, calculado em `paraVinculo`.
const VAZIO = {
  nome: "",
  descricao: "",
  observacao: "",
  codigo: "",
  precoFornecedor: "",
  // Fator (pedido do dono em 06/11/2026): 1 do fornecedor = `fator` unidades do Rise (a caixa de 5000 resistores).
  fator: "1",
  adicionais: [],
  link: "",
};

/** Custo por unidade: abaixo de R$ 1 com ate 4 casas (R$ 0,0122 a peca do resistor), senao 2. */
function custoNaTela(valor) {
  if (valor === null || valor === undefined) return "—";
  const numero = Number(valor);
  if (Math.abs(numero) >= 1 || numero === 0) return moeda.format(numero);
  return emDinheiro(numero, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

const fatorDaLinha = (vinculo) => (Number(vinculo?.fator) > 1 ? Number(vinculo.fator) : 1);

/** A soma dos adicionais na tela: o produto do Rise conta com o custo lido na busca (o Salvar le de novo). */
function somaNaTela(adicionais) {
  return somaDosAdicionais(adicionais ?? [], (id) => (adicionais ?? []).find((item) => item.produtoId === id)?.custo ?? null);
}

/** Os adicionais limpos para a lista, com o codigo, o nome e o custo do produto vinculado de volta (a linha os mostra). */
function adicionaisParaLista(adicionais, produtoId) {
  return normalizarAdicionais(adicionais, produtoId).map((item) => {
    if (!item.produtoId) return item;
    const original = (adicionais ?? []).find((outro) => outro?.produtoId === item.produtoId);
    return { ...item, sku: original?.sku ?? null, nome: original?.nome ?? null, custo: original?.custo ?? null };
  });
}

/** O texto de um adicional, para a dica da linha e a janela. */
function textoDoAdicional(item) {
  if (!item.produtoId) return `${item.descricao}: ${moeda.format(Number(item.valor) || 0)}`;
  const custo = typeof item.custo === "number" ? moeda.format(item.custo) : "sem custo";
  return `${item.sku ?? "produto"}${item.nome ? ` ${item.nome}` : ""}: ${item.quantidade} × ${custo}`;
}

/**
 * Sem URL propria do produto (Fortek: portal fechado, sem pagina publica
 * nenhuma), o link cai no dominio da fonte — mesma regra de `linkDaFonte`
 * em TabelaMercados.jsx (Mercados), pedido do dono em 22/09/2026 para as
 * duas telas concordarem.
 */
function linkDoFornecedor(vinculo, dado) {
  if (vinculo.link) return { url: vinculo.link, titulo: vinculo.link };
  // Nightech: o portal B2B, nao o site antigo (`enderecoParaAbrir`, 04/12/2026).
  const endereco = enderecoParaAbrir(dado?.fonteDominio);
  if (!endereco) return null;
  return { url: endereco.url, titulo: `Abrir o site de ${vinculo.nome} (sem link direto deste produto)` };
}

/** Mesma regra de src/app/produtos/acoes.js: so http/https vira link. */
function ehUrlSegura(valor) {
  if (!valor) return true;
  try {
    return ["http:", "https:"].includes(new URL(valor).protocol);
  } catch {
    return false;
  }
}

/**
 * Confere o rascunho no navegador, no MODO RASCUNHO (produto ainda nao
 * existe): o servidor valida de novo com o mesmo schema ao salvar o produto,
 * esta e so para o operador ver o erro na hora, sem esperar o Salvar.
 */
function validarRascunho(dados) {
  const erros = {};
  if (!dados.nome.trim()) erros.nome = "Informe o fornecedor.";
  const preco = dados.precoFornecedor ?? "";
  if (preco !== "" && (Number.isNaN(Number(preco)) || Number(preco) < 0)) {
    erros.precoFornecedor = "Informe um número válido.";
  }
  if (dados.link && !ehUrlSegura(dados.link)) {
    erros.link = "Informe um endereço http ou https.";
  }
  const fator = String(dados.fator ?? "1").trim();
  if (fator !== "" && (!/^\d+$/.test(fator) || Number(fator) < 1 || Number(fator) > 1_000_000)) {
    erros.fator = "Número inteiro de 1 a 1.000.000.";
  }
  // O servidor recusa a linha inteira acima disso (FornecedorSchema): melhor dizer aqui, no campo.
  if ((dados.observacao ?? "").trim().length > 500) erros.observacao = "Até 500 caracteres.";
  return erros;
}

/**
 * Do mais barato para o mais caro, pedido do dono em 18/09/2026: e o que
 * importa para escolher o fornecedor. Sem preco fica por ultimo — nao e o
 * mais barato, e nao ha o que comparar.
 */
function porCustoAscendente(a, b) {
  if (a.precoCusto == null && b.precoCusto == null) return 0;
  if (a.precoCusto == null) return 1;
  if (b.precoCusto == null) return -1;
  return a.precoCusto - b.precoCusto;
}

/**
 * Icone + popover "Custo ultima varredura" (22/09/2026, pedido do dono): o
 * preco de custo continua so manual — este e o preco lido na ultima coleta,
 * so como REFERENCIA, escondido atras do icone para a tabela nao ficar
 * poluida.
 *
 * So aparece quando ha produto casado (`dado` truthy) — sem casamento nao ha
 * referencia nenhuma para mostrar. A linha de reserva so entra quando o
 * PRODUTO CASADO tem mesmo `precoReserva`: a Santana, por exemplo, nao tem
 * essa modalidade, e mostrar "reserva: —" fixo insinuaria que ela poderia
 * ter e so nao teve desta vez — o que nao e verdade.
 *
 * `overflow: visible` no pai (ver a tabela, mais abaixo) e o que evita a
 * mesma armadilha ja paga em Concorrentes.jsx: `overflow-x-auto` tambem
 * prende o eixo Y, e cortaria o popover pela metade.
 */
function CustoDaVarredura({ id, dado, aberto, aoAlternar }) {
  if (!dado) return null;

  const atualTexto = precoComImpostoTexto(dado.precoNormal, dado.precoComImpostos, dado.impostos);
  const temReserva = typeof dado.precoReserva === "number";
  const reservaTexto = temReserva
    ? precoComImpostoTexto(dado.precoReserva, precoComImpostosCalc(dado.precoReserva, dado.impostos), dado.impostos)
    : null;
  const faixas = (dado.precosPorQuantidade ?? [])
    .filter((faixa) => typeof faixa.preco === "number")
    .sort((a, b) => (a.minimo ?? 0) - (b.minimo ?? 0));

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={(evento) => {
          evento.stopPropagation();
          aoAlternar(aberto ? null : id);
        }}
        title="Ver custo da última varredura"
        aria-label="Ver custo da última varredura"
        aria-expanded={aberto}
        className={`inline-flex h-5 w-5 items-center justify-center rounded-full border ${
          aberto
            ? "border-acento bg-acento/10 text-acento"
            : "border-borda text-suave hover:text-acento"
        }`}
      >
        <Clock size={12} />
      </button>

      {aberto && (
        <div
          onClick={(evento) => evento.stopPropagation()}
          className="absolute top-full left-0 z-20 mt-1.5 w-60 rounded border border-borda bg-superficie p-3 text-xs shadow-lg"
        >
          <p className="mb-1.5 text-[10px] font-medium tracking-wide text-suave uppercase">
            Custo última varredura
          </p>
          <p className="text-texto">{atualTexto ?? "—"}</p>
          {reservaTexto && (
            <p className="mt-0.5 text-amber-700">
              {reservaTexto}
              <span className="ml-1 text-[10px] font-normal text-suave">reserva</span>
            </p>
          )}
          {typeof dado.precoMontagem === "number" && (
            <p className="mt-0.5 text-sky-700">
              {precoComImpostoTexto(dado.precoMontagem, precoComImpostosCalc(dado.precoMontagem, dado.impostos), dado.impostos)}
              <span className="ml-1 text-[10px] font-normal text-suave">em montagem</span>
            </p>
          )}
          {faixas.length > 0 && (
            <div className="mt-1 space-y-0.5">
              {faixas.map((faixa) => (
                <p key={`${faixa.minimo}-${faixa.maximo}-${faixa.rotulo}`} className="text-suave">
                  {precoDaFaixaTexto(faixa, dado.impostos)}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Coluna "Estoque fornecedor": o MESMO texto e a mesma regra da coluna Estoque dos concorrentes (pedido do dono em
 * 24/10/2026: "padronizar o texto para Em estoque e quantidade ou Sem estoque"). A regra mora em
 * `situacaoDeEstoque`: quantidade zero e "Sem estoque" mesmo que a loja diga disponivel. "Fora da coleta" e o
 * produto que saiu da lista do fornecedor; "Não informado", a fonte que nao diz.
 */
function EstoqueDoFornecedor({ dado }) {
  const estado = situacaoDeEstoque(dado);
  if (estado === "sem-estoque") return <span className="font-medium text-red-700">Sem estoque</span>;
  if (estado === "fora-da-coleta") return <span className="text-suave">Fora da coleta</span>;
  if (estado === "em-estoque") {
    return (
      <span className="font-medium text-emerald-700">
        Em estoque
        {dado.quantidade > 0 && <span className="block font-normal text-suave">{dado.quantidade} un.</span>}
      </span>
    );
  }
  return <span className="text-suave">Não informado</span>;
}

/**
 * Fornecedores do produto.
 *
 * Os campos NAO levam atributo `name`: esta tabela vive dentro do <form> do
 * produto, e campo nomeado seria enviado junto no salvamento.
 *
 * **Modo rascunho** (`modoRascunho`, produto ainda nao salvo, pedido do dono em
 * 18/09/2026): cada linha grava na lista do FORMULARIO (`aoMudarRascunho`), e
 * nao pela propria acao — o produto so ganha id no Salvar, e e so entao que os
 * vinculos de verdade sao criados (`gravarFornecedoresRascunho`, mesmo padrao
 * de documentos e certificado). Num produto ja salvo, cada linha continua
 * gravando pela propria acao, no mesmo padrao do envio de arquivos.
 *
 * **Fornecedor marcado na lupa entra sozinho** (pedido do dono em 18/09/2026,
 * depois de ver uma lista separada pedindo clique — ele queria direto na
 * tabela). `sincronizarSugestoes` e chamada pelo FORMULARIO quando a janela da
 * lupa fecha (`ref`), e nao aqui dentro: e o fechar que marca "terminei de
 * escolher", e sincronizar a cada marcacao criaria linha a cada clique na
 * janela, antes do operador decidir o conjunto.
 */
export default function Fornecedores({
  ref,
  produtoId,
  vinculos,
  catalogo,
  ativo = false,
  aoFalhar,
  modoRascunho = false,
  aoMudarRascunho,
  sugestoes = [],
  podeCadastrar = true,
}) {
  // Acessos: o cadastro rapido grava em Cadastros; sem editar a secao, o popup nao abre e o recado diz a quem pedir.
  const recadoSemCadastro = podeCadastrar
    ? "Fornecedor não cadastrado. Complete o cadastro rápido."
    : "Fornecedor não cadastrado. Peça o cadastro a quem edita Fornecedores em Cadastros.";
  const [pendente, iniciarTransicao] = useTransition();
  const [editando, setEditando] = useState(null); // id do vinculo, ou "novo"
  const [rascunho, setRascunho] = useState(VAZIO);
  // O que a janela tinha ao abrir: diferente do rascunho = "Sair sem salvar?" antes de fechar.
  const [inicial, setInicial] = useState(VAZIO);
  const [erros, setErros] = useState({});
  const [catalogoAtual, setCatalogoAtual] = useState(catalogo);
  const [estoques, setEstoques] = useState({});
  const [popupNome, setPopupNome] = useState(null);
  // Id do vinculo cujo popover "Custo ultima varredura" esta aberto — um so
  // por vez, como a Janela do detalhe de Mercados.
  const [popoverAberto, setPopoverAberto] = useState(null);

  useEffect(() => {
    if (!ativo) return;
    let cancelado = false;
    Promise.all([listarFornecedores(), consultarEstoqueFornecedores(vinculos)])
      .then(([cadastros, saldos]) => {
        if (cancelado) return;
        setCatalogoAtual(cadastros);
        setEstoques(saldos.ok ? saldos.itens : {});
      })
      .catch(() => { if (!cancelado) setEstoques({}); });
    return () => { cancelado = true; };
  }, [ativo, vinculos]);

  useEffect(() => {
    if (popoverAberto === null) return undefined;
    const fechar = (evento) => {
      if (evento.type === "keydown" && evento.key !== "Escape") return;
      setPopoverAberto(null);
    };
    document.addEventListener("mousedown", fechar);
    document.addEventListener("keydown", fechar);
    return () => {
      document.removeEventListener("mousedown", fechar);
      document.removeEventListener("keydown", fechar);
    };
  }, [popoverAberto]);

  function abrirNovo() {
    setRascunho(VAZIO);
    setInicial(VAZIO);
    setErros({});
    setEditando("novo");
  }

  function abrirEdicao(vinculo) {
    const dados = {
      nome: vinculo.nome,
      descricao: vinculo.descricao ?? "",
      observacao: vinculo.observacao ?? "",
      codigo: vinculo.codigo ?? "",
      // Linha sem adicional (ou vinda do rascunho do Bling, sem o campo): o custo gravado e o preco do fornecedor.
      precoFornecedor: vinculo.precoFornecedor ?? vinculo.precoCusto ?? "",
      fator: String(fatorDaLinha(vinculo)),
      adicionais: vinculo.adicionais ?? [],
      link: vinculo.link ?? "",
    };
    setRascunho(dados);
    setInicial(dados);
    setErros({});
    setEditando(vinculo.id);
  }

  /** Campos do fornecedor a partir de uma referencia marcada na lupa do Nome. */
  function dadosDaSugestao(item) {
    return {
      nome: item.fonte ?? "",
      descricao: item.nome ?? "",
      observacao: "",
      codigo: item.codigo && item.codigo !== "N/A" ? item.codigo : "",
      precoFornecedor: item.preco != null ? String(item.preco) : "",
      fator: "1",
      adicionais: [],
      link: item.url ?? "",
    };
  }

  /**
   * Rascunho (strings) -> vinculo pronto para a lista, nulos no lugar de "". `precoCusto` e o TOTAL (fornecedor +
   * adicionais), o que a margem e a ordem da tabela leem; o servidor refaz a conta no Salvar.
   */
  function paraVinculo(dados) {
    const base = (dados.precoFornecedor ?? "") === "" ? null : Number(dados.precoFornecedor);
    const adicionais = adicionaisParaLista(dados.adicionais, produtoId);
    const fator = fatorDaLinha({ fator: dados.fator });
    return {
      nome: dados.nome.trim(),
      descricao: dados.descricao.trim() || null,
      observacao: (dados.observacao ?? "").trim() || null,
      codigo: dados.codigo.trim() || null,
      precoFornecedor: base,
      fator,
      adicionais,
      precoCusto: custoTotal(base, somaNaTela(adicionais).total, fator),
      link: dados.link.trim() || null,
    };
  }

  /**
   * O produto escolhido na busca (codigo ou nome) troca os dados do fornecedor, mas nao os adicionais nem a Obs ja
   * escritos. Na busca por nome restrita a lista do fornecedor escolhido, o nome do fornecedor fica: o da fonte pode ser
   * outro texto (a fonte ligada ao cadastro), e troca-lo abriria o cadastro rapido sem motivo.
   */
  function escolherCodigo(item, { manterFornecedor = false } = {}) {
    setRascunho((atual) => ({
      ...dadosDaSugestao(item),
      nome: manterFornecedor && atual.nome.trim() ? atual.nome : item.fonte ?? "",
      observacao: atual.observacao ?? "",
      adicionais: atual.adicionais ?? [],
      // O fator e da embalagem que o operador ja informou: escolher outro item da lista nao o apaga.
      fator: atual.fator ?? "1",
    }));
  }

  function salvarDados(dadosDoVinculo, cadastradoAgora = false) {
    if (!dadosDoVinculo.nome.trim()) {
      setErros({ nome: "Informe o fornecedor." });
      return;
    }
    if (!cadastradoAgora && !catalogoAtual.some((item) => item.nome.toLocaleLowerCase("pt-BR") === dadosDoVinculo.nome.trim().toLocaleLowerCase("pt-BR"))) {
      setErros({ nome: recadoSemCadastro });
      setPopupNome(dadosDoVinculo.nome.trim());
      return;
    }
    if (modoRascunho) {
      const erros = validarRascunho(dadosDoVinculo);
      if (Object.keys(erros).length > 0) {
        setErros(erros);
        return;
      }

      const dados = paraVinculo(dadosDoVinculo);
      aoMudarRascunho((atual) =>
        editando === "novo"
          ? [...atual, { id: crypto.randomUUID(), ...dados, padrao: atual.length === 0 }]
          : atual.map((item) => (item.id === editando ? { ...item, ...dados } : item)),
      );
      setEditando(null);
      setErros({});
      return;
    }

    iniciarTransicao(async () => {
      const resultado = await salvarFornecedorDoProduto(
        produtoId,
        editando === "novo" ? null : editando,
        dadosDoVinculo,
      );

      if (resultado.ok) {
        setEditando(null);
        setErros({});
      } else {
        setErros(resultado.erros ?? {});
        if (resultado.cadastroNecessario) setPopupNome(dadosDoVinculo.nome.trim());
        if (resultado.erro) aoFalhar?.(resultado.erro);
      }
    });
  }

  function salvar() {
    salvarDados(rascunho);
  }

  /**
   * Adiciona uma referencia marcada direto na lista, sem passar pela linha de
   * edicao — pedido do dono em 18/09/2026: um clique em "Adicionar" basta. So
   * abre a linha (com o erro a vista) se a referencia nao servir sozinha:
   * fornecedor sem nome, ou o servidor recusando (ex.: ja vinculado).
   */
  function adicionarSugestao(item) {
    const dados = dadosDaSugestao(item);

    if (!catalogoAtual.some((cadastro) => cadastro.nome.toLocaleLowerCase("pt-BR") === dados.nome.trim().toLocaleLowerCase("pt-BR"))) {
      setRascunho(dados);
      setErros({ nome: recadoSemCadastro });
      setInicial(VAZIO);
      setEditando("novo");
      setPopupNome(dados.nome.trim());
      return;
    }

    if (modoRascunho) {
      const erros = validarRascunho(dados);
      if (Object.keys(erros).length > 0) {
        setRascunho(dados);
        setErros(erros);
        setInicial(VAZIO);
        setEditando("novo");
        return;
      }

      const vinculo = paraVinculo(dados);
      aoMudarRascunho((atual) => [
        ...atual,
        { id: crypto.randomUUID(), ...vinculo, padrao: atual.length === 0 },
      ]);
      return;
    }

    iniciarTransicao(async () => {
      const resultado = await salvarFornecedorDoProduto(produtoId, null, dados);
      if (!resultado.ok) {
        // Nao serviu sozinho (nome invalido, ja vinculado...): abre a linha
        // preenchida, com o erro a vista, para o operador ajustar e confirmar.
        setRascunho(dados);
        setErros(resultado.erros ?? {});
        setInicial(VAZIO);
        setEditando("novo");
        if (resultado.erro) aoFalhar?.(resultado.erro);
      }
    });
  }

  useImperativeHandle(ref, () => ({
    sincronizarSugestoes: () => {
      for (const item of sugestoes) adicionarSugestao(item);
    },
  }));

  function definirPadrao(vinculo) {
    if (modoRascunho) {
      aoMudarRascunho((atual) =>
        atual.map((item) => ({ ...item, padrao: item.id === vinculo.id })),
      );
      return;
    }
    iniciarTransicao(async () => {
      const r = await definirFornecedorPadrao(vinculo.id);
      if (!r.ok) aoFalhar?.(r.erro);
    });
  }

  function remover(vinculo) {
    // O padrao so sai sozinho (pedido do dono em 08/11/2026): com outros, marque outro antes. A lixeira ja fica
    // desabilitada; isto e a defesa contra clique que chegue mesmo assim.
    const permitido = podeRemoverFornecedor(vinculos, vinculo.id);
    if (!permitido.ok) {
      aoFalhar?.(permitido.erro);
      return;
    }
    if (modoRascunho) {
      // Sobrou um so: ele vira o padrao.
      aoMudarRascunho((atual) => semOFornecedor(atual, vinculo.id));
      return;
    }
    iniciarTransicao(async () => {
      const r = await removerFornecedorDoProduto(vinculo.id);
      if (!r.ok) aoFalhar?.(r.erro);
    });
  }

  return (
    <div>
      {/* `md:overflow-visible`: o popover de "Custo ultima varredura" abre para
          BAIXO, e `overflow-x-auto` prende tambem o eixo Y e o cortaria pela
          metade — mesma armadilha ja paga em Concorrentes.jsx. A rolagem
          lateral fica so nas telas estreitas. */}
      <div className="overflow-x-auto rounded border border-borda md:overflow-visible">
        {/* `table-fixed` com largura por coluna (pedido do dono em 24/10/2026): a tabela
            passava da area em tela de notebook e abria uma barra de rolagem lateral na
            pagina. A Descricao fica com o que sobra; textos longos cortam com reticencias. */}
        <table className="w-full table-fixed text-sm">
          <thead className="border-b border-borda bg-fundo text-left text-xs tracking-wide text-suave uppercase">
            <tr className="divide-x divide-borda">
              <th className="w-14 px-3 py-2 font-medium">Foto</th>
              <th className="w-28 px-3 py-2 font-medium">Fornecedor</th>
              <th className="px-3 py-2 font-medium">Descrição no fornecedor</th>
              <th className="w-20 px-3 py-2 font-medium">Obs</th>
              <th className="w-24 px-3 py-2 font-medium">Código no fornecedor</th>
              <th className="w-28 px-3 py-2 font-medium">Preço de custo</th>
              <th className="w-24 px-3 py-2 font-medium">Estoque fornecedor</th>
              <th className="w-11 px-3 py-2 font-medium">Link</th>
              <th className="w-24 px-3 py-2 font-medium">Padrão</th>
              <th className="w-24 px-3 py-2" />
            </tr>
          </thead>

          <tbody className="divide-y divide-borda">
            {vinculos.length === 0 && (
              <tr>
                <td colSpan={10} className="px-3 py-6 text-center text-suave">
                  Nenhum fornecedor cadastrado para este produto.
                </td>
              </tr>
            )}

            {[...vinculos].sort(porCustoAscendente).map((vinculo, indice) => (
                <tr key={vinculo.id} className="divide-x divide-borda">
                  {/* Miniatura do produto no fornecedor (pedido do dono em 23/10/2026), no padrao FotoComLupa. */}
                  <td className="px-2 py-1.5">
                    {estoques[vinculo.id]?.coletadoId ? (
                      <FotoComLupa src={`/api/mercados/miniatura/${estoques[vinculo.id].coletadoId}`} alt={vinculo.descricao || vinculo.nome} className="h-10 w-10" />
                    ) : null}
                  </td>
                  <td className="truncate px-3 py-2 font-medium" title={vinculo.nome}>
                    {/* Posicao na ordem do custo, do menor para o maior (pedido do dono em 23/10/2026), antes do nome. */}
                    <span className="mr-1.5 inline-block min-w-[2ch] tabular-nums text-suave">{indice + 1}º</span>
                    {vinculo.nome}
                  </td>
                  {/* O campo nao tem limite de caracteres (Text no banco); o corte
                      aqui e so visual, para a linha nao esticar a tabela. O texto
                      inteiro aparece ao passar o mouse (title), e vira link quando
                      e uma URL — caso do Bling, que guarda ali o endereco do
                      produto no site do fornecedor. */}
                  <td
                    className="truncate px-3 py-2 text-suave"
                    title={vinculo.descricao || undefined}
                  >
                    {vinculo.descricao && ehUrlSegura(vinculo.descricao) ? (
                      <a
                        href={vinculo.descricao}
                        target="_blank"
                        rel="noreferrer"
                        className="text-acento hover:underline"
                      >
                        {vinculo.descricao}
                      </a>
                    ) : (
                      vinculo.descricao || "—"
                    )}
                  </td>
                  {/* Obs (pedido do dono em 23/10/2026): cortada na linha; o clique mostra o texto inteiro. */}
                  <td className="truncate px-3 py-2 text-xs text-suave" title={vinculo.observacao || undefined}>
                    {vinculo.observacao || "—"}
                  </td>
                  <td className="truncate px-3 py-2 font-mono text-xs" title={vinculo.codigo || undefined}>
                    {vinculo.codigo || "—"}
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    <div className="flex items-center gap-1.5">
                      <span>{custoNaTela(vinculo.precoCusto)}</span>
                      <CustoDaVarredura
                        id={vinculo.id}
                        dado={estoques[vinculo.id]}
                        aberto={popoverAberto === vinculo.id}
                        aoAlternar={setPopoverAberto}
                      />
                    </div>
                    {/* Fator (06/11/2026): o custo e por unidade; embaixo, o preco da caixa do fornecedor. */}
                    {fatorDaLinha(vinculo) > 1 && vinculo.precoFornecedor != null && (
                      <div className="whitespace-nowrap text-[11px] text-suave" title={`O fornecedor vende em caixa com ${fatorDaLinha(vinculo).toLocaleString("pt-BR")} unidades`}>
                        {moeda.format(vinculo.precoFornecedor)} / cx {fatorDaLinha(vinculo).toLocaleString("pt-BR")}
                      </div>
                    )}
                    <ResumoDosAdicionais vinculo={vinculo} />
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {!estoques[vinculo.id] ? (
                      <span className="text-suave">—</span>
                    ) : (
                      <EstoqueDoFornecedor dado={estoques[vinculo.id]} />
                    )}
                    {estoques[vinculo.id]?.aChegar > 0 && (
                      <div className="text-[11px] text-amber-700" title={estoques[vinculo.id].aChegarPrevisao ?? undefined}>
                        +{estoques[vinculo.id].aChegar} a chegar
                      </div>
                    )}
                    {/* Terceira situacao da Fortek (01/11/2026), em linha propria: nunca somada as outras duas. */}
                    {estoques[vinculo.id]?.emMontagem > 0 && (
                      <div className="text-[11px] text-sky-700">+{estoques[vinculo.id].emMontagem} em montagem</div>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {(() => {
                      const link = linkDoFornecedor(vinculo, estoques[vinculo.id]);
                      return link ? (
                        <a
                          href={link.url}
                          target="_blank"
                          rel="noreferrer"
                          title={link.titulo}
                          className="inline-flex text-acento hover:underline"
                        >
                          <ExternalLink size={14} />
                        </a>
                      ) : (
                        <span className="text-suave">—</span>
                      );
                    })()}
                  </td>
                  <td className="px-2 py-2">
                    <button
                      type="button"
                      disabled={pendente || vinculo.padrao}
                      onClick={() => definirPadrao(vinculo)}
                      aria-label={
                        vinculo.padrao
                          ? `${vinculo.nome} é o fornecedor padrão`
                          : `Usar ${vinculo.nome} como fornecedor padrão`
                      }
                      title={
                        vinculo.padrao
                          ? "É deste fornecedor que sai o custo do produto"
                          : "Usar o custo deste fornecedor"
                      }
                      className={`inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-xs font-medium ${
                        vinculo.padrao
                          ? "bg-emerald-50 text-emerald-700"
                          : "text-suave hover:bg-fundo hover:text-texto"
                      }`}
                    >
                      {vinculo.padrao ? (
                        <CheckSquare size={16} className="shrink-0 fill-emerald-600 text-white" />
                      ) : (
                        <Square size={16} className="shrink-0" />
                      )}
                      {vinculo.padrao && "Padrão"}
                    </button>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => abrirEdicao(vinculo)}
                        aria-label="Editar fornecedor"
                        className="rounded p-1 text-suave hover:bg-fundo hover:text-acento"
                      >
                        <Pencil size={14} />
                      </button>
                      {(() => {
                        // Recusa e estado, nao texto (Padrao visual, regra 8): o padrao com outros fornecedores deixa a
                        // lixeira desabilitada, com o motivo no title.
                        const remocao = podeRemoverFornecedor(vinculos, vinculo.id);
                        return (
                          <button
                            type="button"
                            disabled={pendente || !remocao.ok}
                            onClick={() => remover(vinculo)}
                            aria-label={remocao.ok ? "Remover fornecedor" : remocao.erro}
                            title={remocao.ok ? "Remover fornecedor" : remocao.erro}
                            className="rounded p-1 text-suave enabled:hover:bg-red-50 enabled:hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Trash2 size={14} />
                          </button>
                        );
                      })()}
                    </div>
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>

      <button
        type="button"
        onClick={abrirNovo}
        className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 hover:underline"
      >
        <Plus size={15} />
        Adicionar fornecedor
      </button>

      <p className="mt-2 text-[11px] text-suave">
        O custo do produto vem do fornecedor marcado como padrão.
      </p>

      {/* Antes do cadastro rapido no DOM: o cadastro abre POR CIMA da janela quando o fornecedor digitado nao existe. */}
      {editando !== null && (
        <JanelaDoFornecedor
          novo={editando === "novo"}
          rascunho={rascunho}
          inicial={inicial}
          setRascunho={setRascunho}
          catalogo={catalogoAtual}
          erros={erros}
          pendente={pendente}
          aoSalvar={salvar}
          aoCancelar={() => {
            setEditando(null);
            setErros({});
          }}
          aoEscolher={escolherCodigo}
          produtoId={produtoId}
        />
      )}

      {popupNome !== null && podeCadastrar && (
        <CadastroRapidoFornecedor
          key={popupNome}
          nomeInicial={popupNome}
          aoFechar={() => setPopupNome(null)}
          aoCadastrar={(cadastro) => {
            setCatalogoAtual((atual) => [...atual, cadastro]);
            setPopupNome(null);
            const dados = { ...rascunho, nome: cadastro.nome };
            setRascunho(dados);
            salvarDados(dados, true);
          }}
        />
      )}

    </div>
  );
}

/**
 * Embaixo do custo da linha (opcao 1 do dono, sem coluna nova): "R$ 20,89 + R$ 2,50", com cada adicional na dica.
 * Produto do Rise sem custo conta 0 e avisa em ambar (zerar o custo da linha tiraria a margem do produto).
 */
function ResumoDosAdicionais({ vinculo }) {
  const adicionais = vinculo.adicionais ?? [];
  if (adicionais.length === 0) return null;
  const { total, semCusto } = somaNaTela(adicionais);
  const fator = fatorDaLinha(vinculo);
  return (
    <div className="whitespace-nowrap text-[11px] text-suave" title={adicionais.map(textoDoAdicional).join("\n")}>
      {vinculo.precoFornecedor === null || vinculo.precoFornecedor === undefined ? "—" : custoNaTela(Number(vinculo.precoFornecedor) / fator)}
      {" + "}
      {moeda.format(total)}
      {semCusto.length > 0 && <span className="ml-1 text-amber-700">(sem custo)</span>}
    </div>
  );
}

/** Na linha em edicao: o botao que abre a janela do custo adicional, com a soma e o total quando ha adicionais. */
function BotaoAdicionais({ adicionais, precoFornecedor, fator = 1, aoMudar, produtoId }) {
  const [aberta, setAberta] = useState(false);
  const { total } = somaNaTela(adicionais);
  const custo = custoTotal(precoFornecedor === "" ? null : precoFornecedor, total, fator);
  return (
    <>
      <button
        type="button"
        onClick={() => setAberta(true)}
        title="Somar ao custo um valor fixo ou o custo de um produto do Rise (ex.: o cabo que o fornecedor não manda)"
        className="mt-1 inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-medium text-acento hover:underline"
      >
        <Plus size={12} />
        {adicionais.length === 0
          ? "Custo adicional"
          : `${moeda.format(total)} adicional · ${custoNaTela(custo)}`}
      </button>
      {aberta && (
        <JanelaAdicionais
          inicial={adicionais}
          precoFornecedor={precoFornecedor}
          fator={fator}
          produtoId={produtoId}
          aoConfirmar={(lista) => {
            aoMudar(lista);
            setAberta(false);
          }}
          aoFechar={() => setAberta(false)}
        />
      )}
    </>
  );
}

/**
 * A janela do CUSTO ADICIONAL (pedido do dono em 24/10/2026: "as vezes meu fornecedor vende arduino sem cabo, mas eu
 * vendo apenas com cabo"). Dois tipos de linha: valor fixo (descricao e valor) ou produto do Rise pelo codigo (quantidade
 * x o custo de hoje dele, que muda sozinho quando o custo do produto muda). OK devolve a lista para a linha do
 * fornecedor; so grava no Salvar do produto. Cancelar, Esc e clique fora descartam.
 */
function JanelaAdicionais({ inicial, precoFornecedor, fator = 1, produtoId, aoConfirmar, aoFechar }) {
  const [lista, setLista] = useState(() => (inicial ?? []).map((item, posicao) => ({ ...item, chave: `a${posicao}` })));
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState(null);
  const [buscando, iniciarBusca] = useTransition();
  const proximaChave = useRef(lista.length);
  const cheia = lista.length >= MAXIMO_ADICIONAIS;
  const { total, semCusto } = somaNaTela(lista);
  const base = precoFornecedor === "" || precoFornecedor === null || precoFornecedor === undefined ? null : precoFornecedor;
  const custo = custoTotal(base, total, fator);

  const novaChave = () => `n${proximaChave.current++}`;
  const mudar = (chave, campo, valor) => setLista((atual) => atual.map((item) => (item.chave === chave ? { ...item, [campo]: valor } : item)));
  const remover = (chave) => setLista((atual) => atual.filter((item) => item.chave !== chave));

  function adicionarFixo() {
    if (cheia) return;
    setLista((atual) => [...atual, { chave: novaChave(), descricao: "", valor: "" }]);
  }

  function adicionarProduto() {
    const texto = codigo.trim();
    if (!texto || cheia) return;
    setErro(null);
    iniciarBusca(async () => {
      const achado = await custoParaAdicional(texto, produtoId);
      if (!achado.ok) {
        setErro(achado.erro);
        return;
      }
      setLista((atual) => {
        const ja = atual.find((item) => item.produtoId === achado.produtoId);
        if (ja) return atual.map((item) => (item === ja ? { ...item, quantidade: Math.min(99, Number(item.quantidade || 0) + 1) } : item));
        return [...atual, { chave: novaChave(), produtoId: achado.produtoId, sku: achado.sku, nome: achado.nome, custo: achado.custo, quantidade: 1 }];
      });
      setCodigo("");
    });
  }

  function confirmar() {
    const incompleta = lista.find((item) => !item.produtoId && (String(item.descricao ?? "").trim() === "" || !(Number(String(item.valor).replace(",", ".")) > 0)));
    if (incompleta) {
      setErro("Preencha a descrição e um valor maior que zero em cada valor fixo, ou exclua a linha.");
      return;
    }
    aoConfirmar(lista.map(({ chave: _chave, ...item }) => item));
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" {...propsDoFundo(aoFechar)}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Custo adicional"
        className="w-full max-w-xl rounded-lg bg-superficie p-4 shadow-xl"
        onKeyDown={(evento) => {
          if (evento.key === "Escape") {
            evento.stopPropagation();
            aoFechar();
          }
          // A janela mora dentro do <form> do produto: Enter num campo daqui enviaria o produto inteiro.
          if (evento.key === "Enter" && evento.target.tagName === "INPUT") evento.preventDefault();
        }}
      >
        <h3 className="text-sm font-semibold">Custo adicional</h3>

        <div className="mt-3 divide-y divide-borda rounded border border-borda">
          {lista.length === 0 && <p className="px-3 py-4 text-center text-xs text-suave">Nenhum adicional.</p>}
          {lista.map((item) =>
            item.produtoId ? (
              <div key={item.chave} className="flex items-center gap-2 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate" title={`${item.sku ?? ""} ${item.nome ?? ""}`.trim()}>
                  <span className="font-mono text-xs">{item.sku}</span> {item.nome}
                </span>
                <input
                  type="number"
                  min="1"
                  max="99"
                  step="1"
                  aria-label={`Quantidade de ${item.sku}`}
                  value={item.quantidade}
                  onChange={(evento) => mudar(item.chave, "quantidade", evento.target.value)}
                  className="w-14 rounded border border-borda px-2 py-1 text-right text-sm tabular-nums focus:border-acento focus:outline-none"
                />
                <span className="w-24 text-right text-xs tabular-nums text-suave">
                  {typeof item.custo === "number" ? `× ${moeda.format(item.custo)}` : <span className="text-amber-700">sem custo</span>}
                </span>
                <button type="button" onClick={() => remover(item.chave)} aria-label={`Excluir ${item.sku}`} className="rounded p-1 text-suave hover:bg-red-50 hover:text-red-700">
                  <Trash2 size={14} />
                </button>
              </div>
            ) : (
              <div key={item.chave} className="flex items-center gap-2 px-3 py-2 text-sm">
                <input
                  autoFocus={item.descricao === ""}
                  maxLength={80}
                  placeholder="Descrição (ex.: Cabo USB)"
                  aria-label="Descrição do adicional"
                  value={item.descricao}
                  onChange={(evento) => mudar(item.chave, "descricao", evento.target.value)}
                  className="min-w-0 flex-1 rounded border border-borda px-2 py-1 text-sm focus:border-acento focus:outline-none"
                />
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0,00"
                  aria-label="Valor do adicional"
                  value={item.valor}
                  onChange={(evento) => mudar(item.chave, "valor", evento.target.value)}
                  className="w-24 rounded border border-borda px-2 py-1 text-right text-sm tabular-nums focus:border-acento focus:outline-none"
                />
                <button type="button" onClick={() => remover(item.chave)} aria-label="Excluir valor fixo" className="rounded p-1 text-suave hover:bg-red-50 hover:text-red-700">
                  <Trash2 size={14} />
                </button>
              </div>
            ),
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            placeholder="Código do Rise"
            aria-label="Código do produto do Rise"
            value={codigo}
            disabled={cheia}
            onChange={(evento) => setCodigo(evento.target.value)}
            onKeyDown={(evento) => {
              if (evento.key === "Enter") {
                evento.preventDefault();
                adicionarProduto();
              }
            }}
            className="w-40 rounded border border-borda px-2 py-1 font-mono text-sm focus:border-acento focus:outline-none disabled:opacity-50"
          />
          <button
            type="button"
            onClick={adicionarProduto}
            disabled={cheia || buscando || !codigo.trim()}
            className="rounded border border-borda px-2.5 py-1 text-xs font-medium hover:bg-fundo disabled:opacity-50"
          >
            {buscando ? "Buscando..." : "Adicionar produto"}
          </button>
          <span className="text-xs text-suave">ou</span>
          <button
            type="button"
            onClick={adicionarFixo}
            disabled={cheia}
            title={cheia ? `No máximo ${MAXIMO_ADICIONAIS} adicionais` : undefined}
            className="rounded border border-borda px-2.5 py-1 text-xs font-medium hover:bg-fundo disabled:opacity-50"
          >
            Adicionar valor fixo
          </button>
        </div>
        {erro && <p className="mt-2 text-xs text-red-700">{erro}</p>}

        <div className="mt-4 flex items-center justify-between gap-3 border-t border-borda pt-3">
          <p className="text-xs tabular-nums text-suave">
            Fornecedor {base === null ? "—" : moeda.format(Number(base))} + adicionais {moeda.format(total)} ={" "}
            <span className="font-semibold text-texto">{custo === null ? "—" : moeda.format(custo)}</span>
            {semCusto.length > 0 && <span className="ml-1 text-amber-700">(produto sem custo conta zero)</span>}
          </p>
          <div className="flex items-center gap-2">
            <button type="button" onClick={aoFechar} className="rounded border border-borda px-3 py-1.5 text-sm hover:bg-fundo">
              Cancelar
            </button>
            <button type="button" onClick={confirmar} className="rounded bg-acento px-3 py-1.5 text-sm font-medium text-white hover:opacity-90">
              OK
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * A janela de ADICIONAR e EDITAR fornecedor (pedido do dono em 06/11/2026: "abrir um pop quando clicado para editar. o
 * popup deve mostrar todos os campos bem amplos para facil visualizacao e edicao, mas seguir o padrao do rise"). Era uma
 * linha de campos dentro da tabela, estreita demais para ler a descricao e a Obs. Moldura padrao (`Janela`): titulo, X,
 * Esc, fundo que so fecha com clique que comeca e termina nele, e "Sair sem salvar?" quando algo mudou.
 *
 * Nesta tela o operador precisa ver primeiro QUAL produto do fornecedor e o dele, e a acao principal e Salvar. Por isso a
 * Descricao busca na lista do fornecedor enquanto se digita (pedido do mesmo dia: "procurar produto por nome ... ja
 * mostrando o resultado durante minha escrita"); escolher um resultado preenche descricao, codigo, preco e link, como a
 * lupa do codigo ja fazia.
 */
function JanelaDoFornecedor({
  novo, rascunho, inicial, setRascunho, catalogo, erros, pendente, aoSalvar, aoCancelar, aoEscolher, produtoId,
}) {
  const alterado = JSON.stringify(rascunho) !== JSON.stringify(inicial);
  const idDatalist = useId();
  const campo = (chave) => ({
    id: `fornecedor-${chave}`,
    value: rascunho[chave] ?? "",
    onChange: (evento) => setRascunho((atual) => ({ ...atual, [chave]: evento.target.value })),
    className: `${CLASSE_CAMPO} ${bordaDoCampo(erros[chave])}`,
  });

  // Portal no <body>: a aba mora dentro do <form> do produto, e o Enter num campo da janela enviaria o cadastro inteiro.
  return createPortal(
    <Janela
      titulo={novo ? "Adicionar fornecedor" : "Editar fornecedor"}
      subtitulo={novo ? null : inicial.descricao || inicial.nome}
      alterado={alterado}
      aoFechar={aoCancelar}
      largura="max-w-4xl"
      rodape={(pedirFechar) => (
        <>
          {erros.geral && <p className="text-xs text-red-700">{erros.geral}</p>}
          <div className="ml-auto flex items-center gap-2">
            <button type="button" onClick={pedirFechar} className="rounded-md border border-borda px-3 py-2 text-sm hover:bg-fundo">
              Cancelar
            </button>
            <button
              type="button"
              onClick={aoSalvar}
              disabled={pendente}
              className="rounded-md bg-acento px-4 py-2 text-sm font-semibold text-white transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] disabled:opacity-50"
            >
              {pendente ? "Salvando..." : "Salvar"}
            </button>
          </div>
        </>
      )}
    >
      {/* <div>, nao <form>: na arvore do React a janela continua dentro do <form> do produto (o portal so muda o DOM),
          e o React acusa form dentro de form. O Enter nao salva: com ele, escolher um nome na lista do Fornecedor
          gravaria antes da hora. */}
      <div className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_16rem]">
          <Campo nome="fornecedor-nome" rotulo="Fornecedor" erro={erros.nome} ajuda="Escolha um fornecedor de Cadastros. Nome novo abre o cadastro rápido antes de gravar.">
            <input list={idDatalist} autoFocus={novo} autoComplete="off" {...campo("nome")} />
            <datalist id={idDatalist}>
              {catalogo.map((f) => (
                <option key={f.id} value={f.nome} />
              ))}
            </datalist>
          </Campo>
          <Campo nome="fornecedor-codigo" rotulo="Código no fornecedor" erro={erros.codigo}>
            <div className="flex items-center gap-1.5 [&>input]:min-w-0">
              <input autoComplete="off" {...campo("codigo")} />
              <div className="mt-1">
                <BuscaColetadoPorCodigo codigo={rascunho.codigo} tipo="FORNECEDOR" fornecedor={rascunho.nome ?? ""} aoEscolher={aoEscolher} />
              </div>
            </div>
          </Campo>
        </div>

        <BuscaPorNome
          propriedades={campo("descricao")}
          erro={erros.descricao}
          fornecedor={rascunho.nome}
          autoFocus={!novo}
          aoEscolher={aoEscolher}
        />

        <div className="grid gap-4 sm:grid-cols-[16rem_8rem_minmax(0,1fr)]">
          <Campo nome="fornecedor-precoFornecedor" rotulo="Preço do fornecedor" erro={erros.precoFornecedor || erros.precoCusto}>
            <input type="number" step="0.0001" min="0" inputMode="decimal" {...campo("precoFornecedor")} />
            <BotaoAdicionais
              adicionais={rascunho.adicionais ?? []}
              precoFornecedor={rascunho.precoFornecedor}
              fator={fatorDaLinha({ fator: rascunho.fator })}
              aoMudar={(lista) => setRascunho((atual) => ({ ...atual, adicionais: lista }))}
              produtoId={produtoId}
            />
          </Campo>
          <Campo
            nome="fornecedor-fator"
            rotulo="Fator"
            erro={erros.fator}
            ajuda="Quantas unidades vêm em 1 do fornecedor (ex.: caixa com 5000 resistores = 5000). O custo do produto é o preço ÷ o fator, e o pedido de compra pede caixas inteiras."
          >
            <input type="text" inputMode="numeric" autoComplete="off" {...campo("fator")} />
            {fatorDaLinha({ fator: rascunho.fator }) > 1 && rascunho.precoFornecedor !== "" && !Number.isNaN(Number(rascunho.precoFornecedor)) && (
              <span className="mt-1 block whitespace-nowrap text-[11px] text-suave">
                {custoNaTela(Number(rascunho.precoFornecedor) / fatorDaLinha({ fator: rascunho.fator }))} / un.
              </span>
            )}
          </Campo>
          <Campo nome="fornecedor-link" rotulo="Link" erro={erros.link}>
            <input placeholder="https://..." autoComplete="off" {...campo("link")} />
          </Campo>
        </div>

        <Campo nome="fornecedor-observacao" rotulo="Obs" erro={erros.observacao}>
          <textarea
            rows={3}
            maxLength={500}
            placeholder="Ex.: vende sem cabo; o cabo entra como custo adicional."
            {...campo("observacao")}
            className={`${CLASSE_CAMPO} ${bordaDoCampo(erros.observacao)} resize-y font-normal leading-relaxed`}
          />
        </Campo>
      </div>
    </Janela>,
    document.body,
  );
}

/**
 * Descricao no fornecedor com a busca por nome embaixo: a cada pausa na digitacao (350 ms, 3 letras ou mais) procura na
 * lista do fornecedor escolhido (ou de todos, sem fornecedor). So busca depois de o operador digitar: ao abrir a edicao a
 * descricao ja vem preenchida e a lista de resultados seria ruido. Escolher um resultado fecha a lista.
 */
function BuscaPorNome({ propriedades, erro, fornecedor, autoFocus, aoEscolher }) {
  const [digitou, setDigitou] = useState(false);
  const [resposta, setResposta] = useState(null);
  const [buscando, setBuscando] = useState(false);
  const texto = propriedades.value;
  const curto = texto.trim().length < 3;

  useEffect(() => {
    if (!digitou || curto) return undefined;
    let cancelado = false;
    const relogio = setTimeout(async () => {
      setBuscando(true);
      try {
        const achado = await buscarItemColetadoPorNome(texto, fornecedor);
        if (!cancelado) setResposta(achado);
      } catch {
        if (!cancelado) setResposta({ ok: false, erro: "Falha ao buscar pelo nome." });
      } finally {
        if (!cancelado) setBuscando(false);
      }
    }, 350);
    return () => {
      cancelado = true;
      clearTimeout(relogio);
    };
  }, [texto, fornecedor, digitou, curto]);

  const aberta = digitou && !curto && (resposta || buscando);

  return (
    <Campo nome="fornecedor-descricao" rotulo="Descrição no fornecedor" erro={erro} ajuda="Digite parte do nome: a lista do fornecedor aparece embaixo enquanto você escreve, e escolher um produto preenche código, preço e link.">
      <div className="relative">
        <Search size={16} className="pointer-events-none absolute top-1/2 left-2.5 mt-0.5 -translate-y-1/2 text-suave" aria-hidden="true" />
        <input
          {...propriedades}
          autoFocus={autoFocus}
          autoComplete="off"
          placeholder="Nome do produto no fornecedor"
          onChange={(evento) => {
            setDigitou(true);
            propriedades.onChange(evento);
          }}
          onKeyDown={(evento) => {
            if (evento.key === "Escape" && aberta) {
              evento.stopPropagation();
              setDigitou(false);
            }
          }}
          className={`${propriedades.className} pl-8`}
        />
        {buscando && <Loader size={14} className="absolute top-1/2 right-2.5 mt-0.5 -translate-y-1/2 animate-spin text-suave" aria-hidden="true" />}
      </div>
      {aberta && (
        <div className="mt-1.5 rounded border border-borda">
          <p className="border-b border-borda bg-fundo px-3 py-1.5 text-[11px] text-suave">
            {resposta?.ok
              ? `${resposta.itens.length === 20 ? "20 primeiros" : resposta.itens.length} ${resposta.itens.length === 1 ? "produto" : "produtos"} ${resposta.daFonte ? `na lista de ${resposta.daFonte}` : "em todos os fornecedores"}`
              : "Buscando..."}
          </p>
          {resposta && !resposta.ok && <p className="px-3 py-2 text-xs text-red-700">{resposta.erro}</p>}
          {resposta?.ok && resposta.itens.length === 0 && (
            <p className="px-3 py-2 text-xs text-suave">Nenhum produto com essas palavras.</p>
          )}
          {resposta?.ok && resposta.itens.length > 0 && (
            <ul className="max-h-72 divide-y divide-borda overflow-y-auto">
              {resposta.itens.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      aoEscolher(item, { manterFornecedor: Boolean(resposta.daFonte) });
                      setDigitou(false);
                    }}
                    className="flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-fundo"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded border border-borda bg-white">
                      {item.temFoto && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={`/api/mercados/miniatura/${item.id}`} alt="" loading="lazy" className="h-full w-full object-contain" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-sm text-texto">{item.nome || "Produto sem nome"}</span>
                      <span className="block truncate text-[11px] text-suave">
                        {item.fonte}
                        {item.codigo && item.codigo !== "N/A" ? ` · ${item.codigo}` : ""}
                        {item.foraDaLista && <span className="ml-1.5 text-amber-700">· saiu da lista</span>}
                      </span>
                    </span>
                    <span className="shrink-0 text-right tabular-nums">
                      <span className="block text-sm font-medium">{item.preco == null ? "—" : moeda.format(item.preco)}</span>
                      {precoOriginalEmTexto(item.precoOriginal) && (
                        <span className="block text-[11px] text-suave" title={contaDoPrecoOriginal(item.precoOriginal) ?? undefined}>
                          {precoOriginalEmTexto(item.precoOriginal)}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Campo>
  );
}
