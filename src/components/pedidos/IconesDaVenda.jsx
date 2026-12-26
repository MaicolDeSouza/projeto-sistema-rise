import { CircleDollarSign, Clock, FileText, FileX2, Printer, Truck, Undo2 } from "lucide-react";

import { textoDoRetorno } from "@/lib/pedidos/notaDeRetornoRegras";

import { abrirNoCanal, linkNoCanal, moeda } from "./formato";
import IconeDoCanalDoPedido from "./IconeDoCanalDoPedido";
import IconeComPopup from "./PopupsDaVenda";
import { TEXTO_DO_STATUS_DO_ENVIO, textoDosAvisos } from "./textos";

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
 * A coluna Acoes da lista de Vendas (pedido do dono em 24/12/2026): quatro icones lado a lado. Com `acoes` (a lista de Vendas,
 * 25/12/2026) cada um abre o popup dele (`PopupsDaVenda`); sem, o do CANAL abre a venda no canal e os outros so informam. O da NOTA:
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

/**
 * O selo da etiqueta de envio no canto inferior esquerdo do caminhao (pedido do dono em 26/12/2026): impressora ambar = pronta
 * para imprimir; relogio cinza = a nota saiu e o Mercado Livre ainda nao liberou; sem selo = impressa ou nada a fazer agora.
 */
function SeloDaEtiqueta({ etiqueta }) {
  if (!etiqueta) return null;
  const pronta = etiqueta.estado === "PRONTA";
  const Desenho = pronta ? Printer : Clock;
  return (
    <span aria-hidden="true" className={`absolute -bottom-1.5 -left-1.5 flex h-3.5 w-3.5 items-center justify-center rounded-full ring-1 ring-superficie ${pronta ? "bg-amber-400 text-amber-950" : "bg-zinc-200 text-zinc-600"}`}>
      <Desenho size={9} strokeWidth={2.5} />
    </span>
  );
}

/**
 * A seta de retorno no canto inferior esquerdo da nota (pedido do dono em 26/12/2026): o cliente devolveu. Vermelha = falta a
 * nota de retorno; verde = emitida. So o selo muda: o icone inteiro vermelho ja quer dizer cancelada ou recusada.
 */
function SeloDoRetorno({ retorno }) {
  if (!retorno) return null;
  return (
    <span aria-hidden="true" className={`absolute -bottom-1.5 -left-1 flex h-3.5 w-3.5 items-center justify-center rounded-full text-white ring-1 ring-superficie ${retorno.estado === "FALTA" ? "bg-red-600" : "bg-emerald-600"}`}>
      <Undo2 size={9} strokeWidth={3} />
    </span>
  );
}

function Icone({ tipo, dica, linha, acoes, className, children }) {
  if (acoes)
    return (
      <IconeComPopup tipo={tipo} dica={dica} linha={linha} acoes={acoes} className={className}>
        {children}
      </IconeComPopup>
    );
  return (
    <span title={dica} aria-label={dica.replace(/\n/g, ". ")} role="img" className={`relative shrink-0 ${className}`}>
      {children}
    </span>
  );
}

export default function IconesDaVenda({ linha, acoes = null }) {
  const noCanal = linkNoCanal(linha);
  const dicaDoCanal = [
    noCanal && !acoes ? `${abrirNoCanal(linha.origem)}: pedido ${linha.numero}` : `Pedido ${linha.numero}`,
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
    : [`Frete: ${TEXTO_DO_STATUS_DO_ENVIO[linha.statusDoEnvio] ?? linha.statusDoEnvio}${envioDetalhe ? ` · ${envioDetalhe}` : ""}`, linha.envio?.rastreio ? `Rastreio: ${linha.envio.rastreio}` : null, linha.etiqueta?.texto]
        .filter(Boolean)
        .join("\n");
  const contas = CONTAS[linha.contas?.estado] ?? null;
  const dicaDasContas = contas ? contas.texto(linha.contas.falta) : "Contas a receber: sem conta";

  return (
    <span className="flex items-center gap-1.5">
      {acoes ? (
        <Icone tipo="canal" dica={[`Venda ${linha.numeroDaVenda}`, dicaDoCanal, textoDosAvisos(linha.avisos)].filter(Boolean).join("\n")} linha={linha} acoes={acoes} className="leading-none">
          {canal}
        </Icone>
      ) : noCanal ? (
        <a href={noCanal} target="_blank" rel="noreferrer" onClick={(evento) => evento.stopPropagation()} className="rounded focus-visible:outline-2 focus-visible:outline-acento">
          {canal}
        </a>
      ) : (
        canal
      )}
      <Icone tipo="nota" dica={[nota.texto, textoDoRetorno(linha.retorno)].filter(Boolean).join("\n")} linha={linha} acoes={acoes} className={nota.estado === "lancada" ? "text-emerald-600" : nota.estado === "cancelada" || nota.estado === "erro" ? "text-red-600" : SEM_COR}>
        {nota.estado === "cancelada" ? <FileX2 size={16} aria-hidden="true" /> : <FileText size={16} aria-hidden="true" />}
        {nota.estado === "erro" && <Erro />}
        <SeloDoRetorno retorno={linha.retorno} />
      </Icone>
      <Icone tipo="contas" dica={dicaDasContas} linha={linha} acoes={acoes} className={contas?.cor ?? SEM_COR}>
        <CircleDollarSign size={16} aria-hidden="true" />
      </Icone>
      <Icone tipo="frete" dica={dicaDoFrete} linha={linha} acoes={acoes} className={linha.soServico ? SEM_COR : (COR_DO_ENVIO[linha.statusDoEnvio] ?? SEM_COR)}>
        <Truck size={16} aria-hidden="true" />
        {!linha.soServico && ENVIO_COM_ERRO.has(linha.statusDoEnvio) && <Erro />}
        {!linha.soServico && <SeloDaEtiqueta etiqueta={linha.etiqueta} />}
      </Icone>
    </span>
  );
}
