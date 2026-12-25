import { CircleDollarSign, FileText, FileX2, Truck } from "lucide-react";

import { abrirNoCanal, linkNoCanal, moeda } from "./formato";
import IconeDoCanalDoPedido from "./IconeDoCanalDoPedido";
import { TEXTO_DO_STATUS_DO_ENVIO } from "./textos";

const SEM_COR = "text-zinc-300";

// A cor do caminhao pelo status do envio: ambar a postar, azul a caminho, verde entregue, vermelho o que deu errado.
const COR_DO_ENVIO = {
  SEM_ENVIO: SEM_COR,
  A_POSTAR: "text-amber-500",
  POSTADO: "text-sky-600",
  EM_TRANSITO: "text-sky-600",
  ENTREGUE: "text-emerald-600",
  NAO_ENTREGUE: "text-red-600",
  DEVOLVIDO: "text-red-600",
  CANCELADO: SEM_COR,
};

/**
 * A nota da venda: lancada (verde), cancelada (o "x"), com erro (vermelha com "!", a recusada pela Sefaz; pedido do dono
 * em 24/12/2026) e sem nota (sem cor; a pendente ainda nao e nota).
 */
export function estadoDaNota(nf) {
  if (!nf) return { estado: "sem", texto: "Nota fiscal: sem nota" };
  const status = String(nf.status ?? "").toLowerCase();
  const numero = nf.numero ? ` ${nf.numero}` : "";
  if (/cancel/.test(status)) return { estado: "cancelada", texto: `Nota fiscal${numero}: cancelada` };
  if (/reje|reject|error|erro|deneg/.test(status)) return { estado: "erro", texto: `Nota fiscal${numero}: recusada pela Sefaz` };
  if (/pend/.test(status)) return { estado: "sem", texto: `Nota fiscal${numero}: pendente` };
  return { estado: "lancada", texto: `Nota fiscal${numero}: lançada` };
}

/**
 * A coluna Canal da lista de Vendas (pedido do dono em 24/12/2026): quatro icones lado a lado. O do CANAL abre a venda
 * no canal dela, em outra aba (a coluna "Pedido", que fazia isso, saiu; o numero do pedido fica na dica). O da NOTA:
 * verde = lancada, "x" vermelho = cancelada, sem cor = sem nota. O das CONTAS A RECEBER (25/12/2026): verde = tudo pago,
 * ambar = falta receber, vermelho = parcela vencida, sem cor = sem conta (ou sem acesso ao Financeiro). O do FRETE mostra o status do
 * envio pela cor. Cor = estado, e o texto do estado vai no `title` e no `aria-label` (padrao dos icones de Produtos).
 */
const ENVIO_COM_ERRO = new Set(["NAO_ENTREGUE", "DEVOLVIDO"]);

const CONTAS = {
  paga: { cor: "text-emerald-600", texto: () => "Contas a receber: tudo pago" },
  falta: { cor: "text-amber-500", texto: (falta) => `Contas a receber: falta ${moeda.format(falta)}` },
  vencida: { cor: "text-red-600", texto: (falta) => `Contas a receber: vencida, falta ${moeda.format(falta)}` },
};

/** O "!" vermelho no canto do icone que deu erro (o selo dos icones de Produtos). */
const Erro = () => (
  <span aria-hidden="true" className="absolute -top-1.5 -right-1.5 flex h-3 w-3 items-center justify-center rounded-full bg-red-600 text-[8px] leading-none font-bold text-white">
    !
  </span>
);

export default function IconesDaVenda({ linha }) {
  const noCanal = linkNoCanal(linha);
  const dicaDoCanal = [
    noCanal ? `${abrirNoCanal(linha.origem)}: pedido ${linha.numero}` : `Pedido ${linha.numero}`,
    // Carrinho do ML (04/12/2026): uma venda com N pedidos do ML, um envio e uma etiqueta.
    linha.pedidosNoCarrinho > 1 ? `Carrinho do Mercado Livre: ${linha.pedidosNoCarrinho} pedidos, um envio` : null,
    linha.origem !== "BLING" && linha.blingNumero ? `No Bling: ${linha.blingNumero}` : null,
  ]
    .filter(Boolean)
    .join("\n");
  const canal = <IconeDoCanalDoPedido canal={linha.canal} avisos={linha.avisos} doRise={linha.doRise} dica={dicaDoCanal} />;

  const nota = estadoDaNota(linha.nf);
  const envioDetalhe = linha.envio?.servico ?? linha.envio?.transportadora ?? null;
  const dicaDoFrete = linha.soServico
    ? "Frete: só serviço, sem envio"
    : [`Frete: ${TEXTO_DO_STATUS_DO_ENVIO[linha.statusDoEnvio] ?? linha.statusDoEnvio}${envioDetalhe ? ` · ${envioDetalhe}` : ""}`, linha.envio?.rastreio ? `Rastreio: ${linha.envio.rastreio}` : null]
        .filter(Boolean)
        .join("\n");
  const contas = CONTAS[linha.contas?.estado] ?? null;
  const dicaDasContas = contas ? contas.texto(linha.contas.falta) : "Contas a receber: sem conta";

  return (
    <span className="flex items-center gap-1.5">
      {noCanal ? (
        <a href={noCanal} target="_blank" rel="noreferrer" onClick={(evento) => evento.stopPropagation()} className="rounded focus-visible:outline-2 focus-visible:outline-acento">
          {canal}
        </a>
      ) : (
        canal
      )}
      <span title={nota.texto} aria-label={nota.texto} role="img" className={`relative shrink-0 ${nota.estado === "lancada" ? "text-emerald-600" : nota.estado === "cancelada" || nota.estado === "erro" ? "text-red-600" : SEM_COR}`}>
        {nota.estado === "cancelada" ? <FileX2 size={16} aria-hidden="true" /> : <FileText size={16} aria-hidden="true" />}
        {nota.estado === "erro" && <Erro />}
      </span>
      <span title={dicaDasContas} aria-label={dicaDasContas} role="img" className={`shrink-0 ${contas?.cor ?? SEM_COR}`}>
        <CircleDollarSign size={16} aria-hidden="true" />
      </span>
      <span title={dicaDoFrete} aria-label={dicaDoFrete.replace(/\n/g, ". ")} role="img" className={`relative shrink-0 ${linha.soServico ? SEM_COR : (COR_DO_ENVIO[linha.statusDoEnvio] ?? SEM_COR)}`}>
        <Truck size={16} aria-hidden="true" />
        {!linha.soServico && ENVIO_COM_ERRO.has(linha.statusDoEnvio) && <Erro />}
      </span>
    </span>
  );
}
