import Link from "next/link";
import { Copy } from "lucide-react";

import PageHeader from "@/components/ui/PageHeader";
import { SetaParaListaDeProdutos } from "@/components/produtos/ListaDeProdutosNaAba";
import { SetaParaLista } from "@/components/ui/ListaLembrada";
import FormularioProduto from "@/components/produtos/FormularioProduto";
import { listarFornecedores } from "@/app/produtos/acoes";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { acessosDoCadastro } from "@/lib/acessos/produto";
import { caixasParaEscolha, saquinhosParaEscolha } from "@/lib/insumos/cadastro";
import { carregarProdutoParaFormulario, dadosParaClone, projetarParaAcessos } from "@/lib/produtoParaFormulario";

export const dynamic = "force-dynamic";

// Sem a linha "Voltar para produtos" e sem a descricao (pedido do dono em 21/09/2026: a area de cima
// ocupava espaco a toa). A seta ao lado do titulo volta para a lista.
//
// `?clonar=<id>` e o "Clonar" dos 3 pontinhos da lista (pedido do dono em 09/10/2026): o mesmo cadastro
// novo, ja preenchido com o produto de origem (ver `dadosParaClone`). Id que nao existe abre o cadastro vazio.
export default async function NovoProdutoPage({ searchParams }) {
  // `?insumo=1` e o "Novo insumo" de Estoque › Insumos: o mesmo cadastro, ja com a chave Insumo ligada.
  const { clonar, insumo: comoInsumo } = (await searchParams) ?? {};
  // Cadastrar um produto novo e editar: sem Produtos › cadastro em Editar a pagina nao existe para a pessoa (404). O
  // clone leva so o que ela pode ver (custo e concorrentes saem no servidor).
  const sessao = await exigirAcessoNaPagina("tela.produtos.cadastro", "editar");
  const acessos = acessosDoCadastro(sessao.pode);
  const original =
    typeof clonar === "string" && clonar ? projetarParaAcessos(await carregarProdutoParaFormulario(clonar), acessos) : null;
  const clone = original ? dadosParaClone(original) : null;
  const catalogoFornecedores = clone ? await listarFornecedores() : [];
  const novoInsumo = comoInsumo === "1" && !clone;

  return (
    <>
      <PageHeader
        titulo={novoInsumo ? "Novo insumo" : "Novo produto"}
        voltar={novoInsumo ? <SetaParaLista caminho="/estoque/insumos" rotulo="Voltar para insumos" /> : <SetaParaListaDeProdutos />}
      />

      {clone && (
        <p className="mb-4 flex flex-wrap items-center gap-1.5 rounded border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
          <Copy size={15} className="shrink-0" />
          Clonado a partir de
          <Link href={`/produtos/${clone.origem.id}`} className="font-mono font-medium underline hover:text-acento">
            {clone.origem.sku}
          </Link>
          <span className="min-w-0 truncate">· {clone.origem.titulo}</span>
          <span className="w-full text-xs text-sky-800">
            Informe o código do produto novo e confira o GTIN/EAN: o Rise não aceita o mesmo EAN em dois produtos.
          </span>
        </p>
      )}

      <FormularioProduto
        key={clone?.origem.id ?? "novo"}
        produto={null}
        clone={clone}
        catalogoFornecedores={catalogoFornecedores}
        acessos={acessos}
        insumo={{ saquinhos: await saquinhosParaEscolha(), caixas: await caixasParaEscolha(), impedimentos: [], comecarLigado: novoInsumo, voltarPara: novoInsumo ? "/estoque/insumos" : null }}
      />
    </>
  );
}
