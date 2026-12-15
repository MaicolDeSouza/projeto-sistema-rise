import BotaoImprimirTeste from "@/components/etiquetas/BotaoImprimirTeste";
import FormularioDeEtiquetas from "@/components/etiquetas/FormularioDeEtiquetas";
import PageHeader from "@/components/ui/PageHeader";
import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { lerConfigDeEtiquetas } from "@/lib/etiquetas/config";
import { estadoDaImpressora } from "@/lib/etiquetas/fila";
import { quandoFoi } from "@/lib/saude/regras";

export const metadata = { title: "Etiquetas | Sistema Rise" };
export const dynamic = "force-dynamic";

/** A leitura fica fora do componente: o relogio ("ha 5 min") e lido uma vez, no servidor. */
async function lerDaTela() {
  const agora = new Date();
  const [config, impressora] = await Promise.all([lerConfigDeEtiquetas(), estadoDaImpressora(agora)]);
  return { config, impressora, ultimoSinal: impressora.sinalEm ? quandoFoi(impressora.sinalEm, agora.getTime()) : null };
}

/**
 * Configuracoes > Etiquetas. Linha-guia: o operador ve primeiro se o programa do PC esta no ar; a acao principal e
 * Imprimir teste (calibrar o rolo); medidas, impressora, QR e a chave ficam no formulario.
 */
export default async function EtiquetasConfigPage() {
  const acesso = await exigirAcessoNaPagina("tela.configuracoes.etiquetas", "ver");
  const podeEditar = acesso.pode("tela.configuracoes.etiquetas", "editar");
  const { config, impressora, ultimoSinal } = await lerDaTela();
  return (
    <>
      <PageHeader
        titulo="Etiquetas"
        descricao="O rolo da impressora térmica e o programa de impressão do PC."
        voltarPara="/configuracoes"
        voltarRotulo="Voltar a Configurações"
        somenteLeitura={podeEditar ? null : "Sem permissão para editar."}
        acao={<BotaoImprimirTeste podeEditar={podeEditar} />}
      />
      <FormularioDeEtiquetas
        inicial={{
          larguraMm: config.larguraMm,
          alturaMm: config.alturaMm,
          colunas: config.colunas,
          margemLateralMm: config.margemLateralMm,
          espacoEntreColunasMm: config.espacoEntreColunasMm,
          vaoMm: config.vaoMm,
          dpi: config.dpi,
          linguagem: config.linguagem,
          modoDeImpressao: config.modoDeImpressao,
          contraste: config.contraste ?? "",
          velocidade: config.velocidade ?? "",
          impressora: config.impressora ?? "",
          destinoQr: config.destinoQr,
          destinoFixo: config.destinoFixo ?? "",
          impressoraML: config.impressoraML ?? "",
          linguagemML: config.linguagemML,
          contrasteML: config.contrasteML ?? "",
          velocidadeML: config.velocidadeML ?? "",
        }}
        programa={{
          conectada: impressora.conectada,
          // O texto pronto no servidor: "ha 5 min" calculado no navegador poderia sair diferente do da pagina.
          ultimoSinal,
          versao: impressora.versao,
          impressoras: impressora.impressoras,
          pendentes: impressora.pendentes,
          temChave: Boolean(config.chaveHash),
        }}
        podeEditar={podeEditar}
      />
    </>
  );
}
