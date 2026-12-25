"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck } from "lucide-react";

import { desfazerNoRiseAcao } from "@/app/pedidos/acoes";
import { TEMPO_DO_AVISO_MS, esquecerVendaSalva, lerAvisoDeVenda } from "@/lib/pedidos/avisoDeSalvo";

import { JanelaDesfazerEdicao } from "./rascunho/JanelasDoRascunho";

const semAviso = () => () => {};
const noServidor = () => null;

/**
 * "Venda N salva. Desfazer" / "Venda N criada" no alto da lista de Vendas (25/12/2026), por 15 s. O Desfazer do Salvar
 * escreve no Bling: pergunta antes, e a janela aberta nao some com o relogio. O que ficou so no Rise (`rise`) volta direto,
 * junto com o do Bling quando o Salvar levou os dois. A venda criada nao tem Desfazer aqui: tirar
 * uma venda e o "Excluir venda" dos tres pontinhos da linha.
 */
export default function AvisoDeVendaSalva() {
  const router = useRouter();
  const texto = useSyncExternalStore(semAviso, lerAvisoDeVenda, noServidor);
  // O aviso fica guardado aqui enquanto a janela esta aberta: a marca da sessao vence em 15 s.
  const [janela, setJanela] = useState(null);
  const [sumiu, setSumiu] = useState(null);
  const [resultado, setResultado] = useState(null); // { ok, texto } do Desfazer
  useEffect(() => {
    if (!texto) return undefined;
    const relogio = setTimeout(() => {
      esquecerVendaSalva();
      setSumiu(texto);
    }, TEMPO_DO_AVISO_MS);
    return () => clearTimeout(relogio);
  }, [texto]);
  const aviso = texto && texto !== sumiu ? JSON.parse(texto) : null;

  const encerrar = (feito) => {
    esquecerVendaSalva();
    setSumiu(texto);
    setJanela(null);
    setResultado(feito);
    router.refresh();
  };
  async function desfazerNoRise({ venda, rise }, tambemNoBling = false) {
    const feito = rise ? await desfazerNoRiseAcao(rise.pedidoId, rise.anterior).catch(() => null) : { ok: true };
    encerrar(
      feito?.ok
        ? { ok: true, texto: `Venda ${venda ?? ""}: alteração desfeita.` }
        : { ok: false, texto: `${tambemNoBling ? "O pedido voltou no Bling, mas o que fica só no Rise não voltou." : "Não foi possível desfazer."} ${feito?.erro ?? ""}`.trim() },
    );
  }

  return (
    <>
      {resultado && !aviso && (
        <p role={resultado.ok ? "status" : "alert"} className={`mb-3 rounded-md border px-3 py-2 text-sm ${resultado.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-800"}`}>
          {resultado.texto}
        </p>
      )}
      {aviso?.naoRecebidas > 0 && (
        <p role="alert" className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {aviso.naoRecebidas === 1 ? "Uma parcela marcada como paga não foi recebida." : `${aviso.naoRecebidas} parcelas marcadas como pagas não foram recebidas.`} Abra a venda e ligue o Pago de novo.
        </p>
      )}
      {aviso && (
        <p role="status" className="mb-3 flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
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
