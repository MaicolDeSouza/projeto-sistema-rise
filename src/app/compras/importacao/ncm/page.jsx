import { notFound } from "next/navigation";

import TabelaDeAliquotas from "@/components/compras/importacao/TabelaDeAliquotas";
import CampoBusca from "@/components/ui/CampoBusca";
import PageHeader from "@/components/ui/PageHeader";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { listarAliquotas } from "@/lib/importacao/banco";

export const metadata = { title: "Alíquotas por NCM | Sistema Rise" };
export const dynamic = "force-dynamic";

/** Compras › Estudos de importação › Alíquotas por NCM: a tabela que o estudo consulta para calcular os impostos de cada item. */
export default async function AliquotasPorNcmPage({ searchParams }) {
  const acesso = await exigirAcessoNaPagina("tela.compras.importacao", "ver");
  if (!acesso.pode("dado.custo", "ver")) notFound();
  const params = await searchParams;
  const busca = typeof params?.q === "string" ? params.q : "";
  const linhas = await listarAliquotas({ busca });
  // "Cadastrar NCMs que faltam" do estudo: os NCMs vem na URL e a volta so para um estudo (nunca para fora do Rise).
  const faltam = typeof params?.faltam === "string" ? params.faltam.split(",").map((n) => n.trim()).filter((n) => /^[\d.]{4,12}$/.test(n)).slice(0, 200) : [];
  const volta = typeof params?.volta === "string" && /^\/compras\/importacao\/[a-z0-9]{10,40}$/.test(params.volta) ? params.volta : null;
  const podeEditar = acesso.pode("tela.compras.importacao", "editar");

  return (
    <>
      <PageHeader
        titulo="Alíquotas por NCM"
        descricao={linhas.length === 1 ? "1 NCM." : `${linhas.length} NCMs.`}
        voltarPara={volta ?? "/compras/importacao"}
        voltarRotulo={volta ? "Voltar ao estudo" : "Voltar aos estudos de importação"}
        somenteLeitura={podeEditar ? null : "Você pode ver as alíquotas, mas não mexer nelas."}
      />
      <TabelaDeAliquotas
        linhas={linhas}
        podeEditar={podeEditar}
        podeExcluir={acesso.pode("tela.compras.importacao", "excluir")}
        faltam={faltam}
        volta={volta}
        busca={<CampoBusca valorInicial={busca} rotulo="Buscar por NCM ou observação" className="w-full max-w-sm" />}
      />
    </>
  );
}
