"use client";

import { useState } from "react";
import { Plus, Settings } from "lucide-react";

import { CLASSE_BOTAO } from "@/components/ferramentas/licencas/formato";

import JanelaContasBancarias from "./JanelaContasBancarias";
import JanelaNovaConta from "./JanelaNovaConta";

/** Os botoes do cabecalho de Contas a receber. Peso secundario: a acao principal da tela e receber. */
export default function AcoesDaTela({ contasBancarias, config, editar }) {
  const [aberta, setAberta] = useState(null);
  const fechar = () => setAberta(null);
  return (
    <div className="flex items-center gap-2">
      <button type="button" data-tour="ajustes" onClick={() => setAberta("ajustes")} aria-label="Contas bancárias e ajustes" title="Contas bancárias e ajustes" className={`${CLASSE_BOTAO} px-2.5! py-2! text-suave hover:text-texto`}>
        <Settings size={16} aria-hidden="true" />
      </button>
      {editar && (
        <button type="button" data-tour="nova-conta" onClick={() => setAberta("nova")} className={CLASSE_BOTAO}>
          <Plus size={15} aria-hidden="true" />
          Nova conta
        </button>
      )}
      {aberta === "ajustes" && <JanelaContasBancarias contasBancarias={contasBancarias} config={config} editar={editar} aoFechar={fechar} />}
      {aberta === "nova" && <JanelaNovaConta aoFechar={fechar} />}
    </div>
  );
}
