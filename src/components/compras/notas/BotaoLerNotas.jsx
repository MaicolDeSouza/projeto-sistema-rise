"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw } from "lucide-react";

import { lerNotasAgoraAcao } from "@/app/compras/notas/acoes";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import ConclusaoDoEnvio from "@/components/ui/ConclusaoDoEnvio";

const QUANDO = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** "Ler agora" e a ultima leitura. A SEFAZ pede 1 hora entre as leituras: antes disso o botao fica apagado, com o motivo. */
export default function BotaoLerNotas({ leitura, podeLer }) {
  const router = useRouter();
  const [resultado, setResultado] = useState(null);
  const [pendente, iniciar] = useTransition();

  const ler = () =>
    iniciar(async () => {
      const resposta = await lerNotasAgoraAcao().catch(() => null);
      setResultado(resposta ?? { ok: false, erro: "Sem resposta do servidor." });
      router.refresh();
    });

  // O bloqueio isolado volta com `ok` (a rotina nao falhou), mas para quem clicou nada foi lido ate o fim.
  const leu = resultado?.ok && !resultado.erro;

  return (
    <>
      <span className="inline-flex items-center gap-1 text-xs text-suave">
        {leitura.lidaEm ? `Última leitura: ${QUANDO.format(new Date(leitura.lidaEm))}` : "Nenhuma leitura ainda"}
        <BolhaDeAjuda
          variante="inline-direita"
          texto={
            <>
              <span className="block">O Rise lê sozinho uma vez por dia, às 4h, as notas emitidas contra o CNPJ da loja.</span>
              {leitura.ultimoErro && <span className="mt-1 block">Último problema: {leitura.ultimoErro}</span>}
            </>
          }
        />
      </span>
      {podeLer && (
        <button
          type="button"
          data-tour="ler"
          onClick={ler}
          disabled={pendente || !leitura.podeLer}
          title={leitura.motivo ?? "Busca agora na SEFAZ as notas novas"}
          className="inline-flex items-center gap-1.5 rounded-md border border-acento bg-superficie px-3 py-2 text-sm font-medium text-acento transition-[background-color,transform] duration-150 hover:bg-acento/5 active:scale-[0.97] disabled:cursor-not-allowed disabled:border-zinc-300 disabled:bg-zinc-100 disabled:text-zinc-500"
        >
          {pendente ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
          Ler agora
        </button>
      )}
      {resultado && (
        <ConclusaoDoEnvio
          titulo={leu ? "Notas lidas" : "Notas não lidas"}
          tipo={leu ? "sucesso" : "erro"}
          mensagem={leu ? null : resultado.erro}
          linhas={leu ? [resultado.notas ? `${resultado.notas} nota(s) nova(s)` : "Nenhuma nota nova", ...(resultado.ligadas ? [`${resultado.ligadas} ligada(s) ao pedido`] : [])] : []}
          botao={leu ? "OK" : "Fechar"}
          aoFechar={() => setResultado(null)}
        />
      )}
    </>
  );
}
