"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, Pencil, Plus } from "lucide-react";

import { clonarVendaAcao, criarRascunhoAcao, editarVendaAcao } from "@/app/pedidos/rascunhos/acoes";

/** Cria o rascunho e abre a tela dele; a recusa vira o `title` e uma linha vermelha ao lado. */
function useAbrirRascunho(criar) {
  const router = useRouter();
  const [erro, setErro] = useState(null);
  const [ocupado, iniciar] = useTransition();
  const abrir = () => {
    setErro(null);
    iniciar(async () => {
      const resultado = await criar();
      if (resultado?.ok) router.push(`/pedidos/rascunhos/${resultado.numero}`);
      else setErro(resultado?.erro ?? "Não foi possível criar o rascunho.");
    });
  };
  return { abrir, erro, ocupado };
}

const Erro = ({ texto }) =>
  texto ? (
    <span role="alert" className="text-sm text-red-600">
      {texto}
    </span>
  ) : null;

/** "Nova venda" (pedido do dono em 23/12/2026): abre um rascunho em branco, que so vira venda no "Confirmar venda". */
export function BotaoNovaVenda() {
  const { abrir, erro, ocupado } = useAbrirRascunho(criarRascunhoAcao);
  return (
    <>
      <Erro texto={erro} />
      <button
        type="button"
        onClick={abrir}
        disabled={ocupado}
        title="Abre um rascunho de venda; a venda só é criada no Bling ao confirmar"
        className="inline-flex items-center gap-1.5 rounded bg-acento px-3 py-1.5 text-sm font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-acento/90 active:scale-[0.97] disabled:opacity-60"
      >
        <Plus size={15} aria-hidden="true" />
        {ocupado ? "Abrindo…" : "Nova venda"}
      </button>
    </>
  );
}

/** "Clonar venda": copia o cliente e os itens desta venda para um rascunho editavel. A venda original nao muda. */
export function BotaoClonarVenda({ pedidoId, className }) {
  const { abrir, erro, ocupado } = useAbrirRascunho(() => clonarVendaAcao(pedidoId));
  return (
    <>
      <button type="button" onClick={abrir} disabled={ocupado} title="Copia o cliente e os itens para um rascunho que pode ser editado; esta venda não muda" className={`${className} disabled:opacity-60`}>
        <Copy size={14} aria-hidden="true" /> {ocupado ? "Clonando…" : "Clonar venda"}
      </button>
      <Erro texto={erro} />
    </>
  );
}

/**
 * "Editar venda" (entrega 2, 23/12/2026): so na venda do Bling. Abre a edicao com o pedido como esta no Bling; nada muda la
 * ate o "Salvar no Bling". Com `motivo` (nota fiscal, enviada, cancelada) o botao fica apagado e diz por que.
 */
export function BotaoEditarVenda({ pedidoId, motivo = null, className }) {
  const { abrir, erro, ocupado } = useAbrirRascunho(() => editarVendaAcao(pedidoId));
  return (
    <>
      <button
        type="button"
        onClick={abrir}
        disabled={ocupado || Boolean(motivo)}
        title={motivo ? `${motivo} Para mudar, use o Clonar venda.` : "Abre a venda para editar; o Bling só muda no Salvar no Bling"}
        className={`${className} disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-suave`}
      >
        <Pencil size={14} aria-hidden="true" /> {ocupado ? "Abrindo…" : "Editar venda"}
      </button>
      <Erro texto={erro} />
    </>
  );
}
