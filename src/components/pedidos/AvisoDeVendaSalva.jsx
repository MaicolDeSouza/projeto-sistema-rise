"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck } from "lucide-react";

import { desfazerNoRiseAcao } from "@/app/pedidos/acoes";
import NoTopo from "@/components/ui/AcoesNoTopo";
import { TEMPO_DO_AVISO_MS, esquecerVendaSalva, lerAvisoDeVenda, ouvirAvisoDeVenda } from "@/lib/pedidos/avisoDeSalvo";

import { JanelaDesfazerEdicao } from "./rascunho/JanelasDoRascunho";

const noServidor = () => null;

/**
 * "Venda N salva. Desfazer" / "Venda N criada", por 15 s: no alto da lista de Vendas (25/12/2026) ou, com `naVenda` (o
 * numero da venda aberta), ao lado do Salvar no topo preso dela, a vista em qualquer altura da pagina (28/12/2026). O
 * Desfazer do Salvar escreve no Bling: pergunta antes, e a janela aberta nao some com o relogio. O que ficou so no Rise
 * (`rise`) volta direto, junto com o do Bling quando o Salvar levou os dois. `aoDesfazer` rele a tela; sem ele, a lista se
 * atualiza. A venda criada nao tem Desfazer aqui: tirar uma venda e o "Excluir venda" dos tres pontinhos da linha.
 */
export default function AvisoDeVendaSalva({ naVenda = null, aoDesfazer = null }) {
  const router = useRouter();
  const guardado = useSyncExternalStore(ouvirAvisoDeVenda, lerAvisoDeVenda, noServidor);
  // Na venda so o aviso DELA: o de outra venda, salva ha pouco, confundiria.
  const texto = guardado && (naVenda === null || JSON.parse(guardado).venda === naVenda) ? guardado : null;
  // O aviso fica guardado aqui enquanto a janela esta aberta: a marca da sessao vence em 15 s.
  const [janela, setJanela] = useState(null);
  const [sumiu, setSumiu] = useState(null);
  const [resultado, setResultado] = useState(null); // { ok, texto } do Desfazer
  useEffect(() => {
    if (!texto) return undefined;
    const relogio = setTimeout(() => {
      esquecerVendaSalva();
      setSumiu(texto);
      // O resultado de um Desfazer anterior nao pode reaparecer quando este aviso sai.
      setResultado(null);
    }, TEMPO_DO_AVISO_MS);
    return () => clearTimeout(relogio);
  }, [texto]);
  useEffect(() => {
    if (naVenda === null || !resultado?.ok) return undefined;
    const relogio = setTimeout(() => setResultado(null), TEMPO_DO_AVISO_MS);
    return () => clearTimeout(relogio);
  }, [naVenda, resultado]);
  const aviso = texto && texto !== sumiu ? JSON.parse(texto) : null;

  const encerrar = (feito) => {
    esquecerVendaSalva();
    setSumiu(texto);
    setJanela(null);
    setResultado(feito);
    if (aoDesfazer) aoDesfazer();
    else router.refresh();
  };
  async function desfazerNoRise({ venda, rise }, tambemNoBling = false) {
    const feito = rise ? await desfazerNoRiseAcao(rise.pedidoId, rise.anterior).catch(() => null) : { ok: true };
    encerrar(
      feito?.ok
        ? { ok: true, texto: `Venda ${venda ?? ""}: alteração desfeita.` }
        : { ok: false, texto: `${tambemNoBling ? "O pedido voltou no Bling, mas o que fica só no Rise não voltou." : "Não foi possível desfazer."} ${feito?.erro ?? ""}`.trim() },
    );
  }

  // No topo da venda o aviso divide a linha com o Salvar e o Cancelar (`order-last`: a releitura os monta de novo depois dele).
  const caixa = naVenda === null ? "mb-3 px-3 py-2" : "order-last px-3 py-1.5";
  const faixas = (
    <>
      {resultado && !aviso && (
        <p role={resultado.ok ? "status" : "alert"} className={`${caixa} rounded-md border text-sm ${resultado.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-800"}`}>
          {resultado.texto}
        </p>
      )}
      {aviso?.naoRecebidas > 0 && (
        <p role="alert" className={`${caixa} rounded-md border border-amber-200 bg-amber-50 text-sm text-amber-900`}>
          {aviso.naoRecebidas === 1 ? "Uma parcela marcada como paga não foi recebida." : `${aviso.naoRecebidas} parcelas marcadas como pagas não foram recebidas.`} Abra a venda e ligue o Pago de novo.
        </p>
      )}
      {aviso && (
        <p role="status" className={`${caixa} flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 text-sm text-emerald-900`}>
          <CircleCheck size={15} aria-hidden="true" />
          <span className="tabular-nums">
            Venda {aviso.venda ?? ""} {aviso.tipo === "criada" ? "criada" : "salva"}.
          </span>
          {(aviso.edicao || aviso.rise) && (
            <button type="button" onClick={() => (aviso.edicao ? setJanela(aviso) : desfazerNoRise(aviso))} className="font-semibold underline underline-offset-2 hover:text-emerald-700">
              Desfazer
            </button>
          )}
        </p>
      )}
    </>
  );

  return (
    <>
      {naVenda === null ? faixas : <NoTopo onde="principal">{faixas}</NoTopo>}
      {janela && (
        <JanelaDesfazerEdicao
          numero={janela.edicao}
          venda={janela.venda}
          totalAntes={null}
          aoFechar={() => setJanela(null)}
          aoDesfazer={() => desfazerNoRise(janela, true)}
        />
      )}
    </>
  );
}
