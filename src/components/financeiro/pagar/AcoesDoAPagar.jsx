"use client";

import { useState } from "react";
import { Plus, Settings } from "lucide-react";

import { CLASSE_BOTAO } from "@/components/ferramentas/licencas/formato";
import TourGuiado from "@/components/ui/TourGuiado";
import { PASSOS_DAS_CONTAS_A_PAGAR } from "@/lib/tour/contasAPagar";

import JanelaDaConfiguracao from "./JanelaDaConfiguracao";
import JanelaNovaContaAPagar from "./JanelaNovaContaAPagar";

/** Os botoes do cabecalho, com as janelas deles. Peso secundario: a acao principal da tela e Pagar. */
export default function AcoesDoAPagar({ categorias, config, contasBancarias, financeira, acesso }) {
  const [aberta, setAberta] = useState(null);
  const fechar = () => setAberta(null);
  return (
    <div className="flex items-center gap-2">
      <TourGuiado passos={PASSOS_DAS_CONTAS_A_PAGAR} rotulo="Passo a passo de Contas a pagar" />
      <button type="button" data-tour="ajustes" onClick={() => setAberta("ajustes")} title="Categorias e ajustes" aria-label="Categorias e ajustes" className={`${CLASSE_BOTAO} px-2.5! py-2! text-suave hover:text-texto`}>
        <Settings size={16} aria-hidden="true" />
      </button>
      {acesso.editar && (
        <button type="button" data-tour="nova-conta" onClick={() => setAberta("nova")} className={CLASSE_BOTAO}>
          <Plus size={15} aria-hidden="true" />
          Nova conta
        </button>
      )}
      {aberta === "nova" && <JanelaNovaContaAPagar categorias={categorias} verPedido={acesso.verPedido} aoFechar={fechar} />}
      {aberta === "ajustes" && (
        <JanelaDaConfiguracao categorias={categorias} config={config} contasBancarias={contasBancarias} financeira={financeira} editar={acesso.editar} editarBancos={acesso.editarBancos} aoFechar={fechar} />
      )}
    </div>
  );
}
