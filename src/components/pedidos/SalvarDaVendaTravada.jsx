"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import NoTopo from "@/components/ui/AcoesNoTopo";
import { irParaALista } from "@/components/ui/ListaLembrada";
import { marcarVendaSalva } from "@/lib/pedidos/avisoDeSalvo";

import { CANCELAR_DO_TOPO, SALVAR_DO_TOPO } from "./estilosDoTopo";
import { JanelaSairSemSalvar } from "./rascunho/JanelasDoRascunho";
import { PEDIDO_DE_SAIDA } from "./rascunho/SetaDeSair";
import { useVendaAberta } from "./VendaAberta";

/**
 * Salvar e Cancelar do topo na venda que nao abre o formulario (Mercado Livre, Loja Integrada e a do Bling com nota, enviada
 * ou cancelada): gravam o que fica so no Rise. Como na venda editavel, o Salvar fica na venda (28/12/2026) e sair com algo
 * mudado pergunta (pedido do dono em 25/12/2026). Quem so olha tem o Voltar.
 */
export default function SalvarDaVendaTravada({ numeroDaVenda, podeSalvar }) {
  const router = useRouter();
  const venda = useVendaAberta();
  const [perguntando, setPerguntando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState(null);

  const sair = useCallback(() => irParaALista(router, "/pedidos"), [router]);
  const pedirSaida = useCallback(() => (venda.mudou ? setPerguntando(true) : sair()), [sair, venda.mudou]);
  useEffect(() => {
    window.addEventListener(PEDIDO_DE_SAIDA, pedirSaida);
    return () => window.removeEventListener(PEDIDO_DE_SAIDA, pedirSaida);
  }, [pedirSaida]);

  /** `eSair`: o Salvar da pergunta "Salvar as mudanças?", de quem ja estava saindo. O do topo fica na venda. */
  async function salvar(eSair) {
    setPerguntando(false);
    setErro(null);
    setSalvando(true);
    const feito = await venda.salvar();
    if (!feito.ok) {
      setSalvando(false);
      return setErro(feito.erro);
    }
    marcarVendaSalva({ tipo: "salva", venda: numeroDaVenda, edicao: null, rise: feito.anterior ? { pedidoId: venda.pedidoId, anterior: feito.anterior } : null });
    return eSair ? sair() : venda.reler();
  }

  return (
    <>
      <NoTopo onde="principal">
        {podeSalvar && (
          <button type="button" onClick={() => salvar(false)} disabled={!venda.mudou || salvando} title={venda.mudou ? "Salva tudo o que mudou nesta venda" : "Nada mudou nesta tela"} className={SALVAR_DO_TOPO}>
            {salvando && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
            {salvando ? "Salvando…" : "Salvar"}
          </button>
        )}
        <button type="button" onClick={pedirSaida} disabled={salvando} className={CANCELAR_DO_TOPO}>
          {podeSalvar ? "Cancelar" : "Voltar"}
        </button>
      </NoTopo>
      {erro && (
        <p role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {erro}
        </p>
      )}
      {perguntando && <JanelaSairSemSalvar edicao aoSalvar={() => salvar(true)} aoContinuar={() => setPerguntando(false)} aoSair={sair} />}
    </>
  );
}
