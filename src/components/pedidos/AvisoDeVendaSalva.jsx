"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck } from "lucide-react";

import { TEMPO_DO_AVISO_MS, esquecerVendaSalva, lerAvisoDeVenda } from "@/lib/pedidos/avisoDeSalvo";

import { JanelaDesfazerEdicao } from "./rascunho/JanelasDoRascunho";

const semAviso = () => () => {};
const noServidor = () => null;

/**
 * "Venda N salva. Desfazer" / "Venda N criada" no alto da lista de Vendas (25/12/2026), por 15 s. O Desfazer do Salvar
 * escreve no Bling: pergunta antes, e a janela aberta nao some com o relogio. A venda criada nao tem Desfazer aqui: tirar
 * uma venda e o "Excluir venda" dos tres pontinhos da linha.
 */
export default function AvisoDeVendaSalva() {
  const router = useRouter();
  const texto = useSyncExternalStore(semAviso, lerAvisoDeVenda, noServidor);
  // O aviso fica guardado aqui enquanto a janela esta aberta: a marca da sessao vence em 15 s.
  const [janela, setJanela] = useState(null);
  const [sumiu, setSumiu] = useState(null);
  useEffect(() => {
    if (!texto) return undefined;
    const relogio = setTimeout(() => {
      esquecerVendaSalva();
      setSumiu(texto);
    }, TEMPO_DO_AVISO_MS);
    return () => clearTimeout(relogio);
  }, [texto]);
  const aviso = texto && texto !== sumiu ? JSON.parse(texto) : null;

  return (
    <>
      {aviso && (
        <p role="status" className="mb-3 flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <CircleCheck size={15} aria-hidden="true" />
          <span className="tabular-nums">
            Venda {aviso.venda ?? ""} {aviso.tipo === "criada" ? "criada" : "salva"}.
          </span>
          {aviso.edicao && (
            <button type="button" onClick={() => setJanela(aviso)} className="font-semibold underline underline-offset-2 hover:text-emerald-700">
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
          aoDesfazer={() => {
            esquecerVendaSalva();
            setSumiu(texto);
            setJanela(null);
            router.refresh();
          }}
        />
      )}
    </>
  );
}
