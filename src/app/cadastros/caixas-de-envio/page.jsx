import TabelaDeCaixas from "@/components/frete/TabelaDeCaixas";
import PageHeader from "@/components/ui/PageHeader";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { listarCaixas } from "@/lib/frete/caixas";

export const metadata = { title: "Embalagens de envio | Sistema Rise" };
export const dynamic = "force-dynamic";

/**
 * Cadastros > Embalagens de envio (modulo de frete; era "Caixas de envio" ate a entrega 2 da conferencia). Linha-guia: o
 * operador ve primeiro o numero e as medidas; a acao principal e "Nova embalagem". Rota fixa: vence a `[tipo]` de Cadastros.
 */
export default async function CaixasDeEnvioPage() {
  const acesso = await exigirAcessoNaPagina("tela.cadastros.caixasDeEnvio", "ver");
  const caixas = await listarCaixas();
  return (
    <>
      <PageHeader
        titulo="Embalagens de envio"
        descricao="As caixas e os saquinhos em que a loja despacha."
        voltarPara="/cadastros"
        voltarRotulo="Voltar a Cadastros"
        somenteLeitura={acesso.pode("tela.cadastros.caixasDeEnvio", "editar") ? null : "Sem permissão para editar as embalagens."}
      />
      <TabelaDeCaixas
        caixas={caixas}
        podeEditar={acesso.pode("tela.cadastros.caixasDeEnvio", "editar")}
        podeExcluir={acesso.pode("tela.cadastros.caixasDeEnvio", "excluir")}
      />
    </>
  );
}
