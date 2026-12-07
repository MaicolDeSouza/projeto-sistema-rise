"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink } from "lucide-react";

import { agendarFeriasAcao, cancelarAgendamentoAcao } from "@/app/canais-de-venda/ferias/acoes";
import JanelaDesligarFerias from "@/components/ferias/JanelaDesligarFerias";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";

const PAINEL_DO_ML = "https://www.mercadolivre.com.br/anuncios/lista";

const tantos = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const dia = (texto) => String(texto ?? "").split("-").reverse().join("/");
const diaCurto = (texto) => dia(texto).slice(0, 5);
const diaDoInstante = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");

/** A linha de estado: cor + uma frase curta (regra 8: estado, nao texto explicativo). */
function Estado({ estado, ferias, pendentes }) {
  const desenho = {
    agendada: ["bg-sky-500", `Agendadas · ligam em ${diaCurto(ferias?.ultimoDiaDePostagem)} às 00:00`],
    ligada: ["bg-emerald-500", `Ligadas · a loja volta a postar em ${diaCurto(ferias?.volta)}`],
    saindo: ["bg-amber-500", pendentes > 0 ? `Desfazendo: faltam ${pendentes}` : "Desfazendo…"],
    encerrada: ["bg-slate-400", `Encerradas em ${diaDoInstante(ferias?.encerradoEm)}`],
  }[estado];
  if (!desenho) return null;
  return (
    <p className="flex items-center gap-2 text-sm font-medium" role="status">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${desenho[0]}`} aria-hidden="true" />
      {desenho[1]}
    </p>
  );
}

/**
 * O topo da tela Ferias. Linha-guia: o operador ve primeiro se as ferias estao agendadas ou ligadas e o que cada canal
 * faz; a acao principal e Agendar ferias (ou Desligar agora, com elas ligadas).
 */
export default function PainelDeFerias({ resumo, travas, podeEditar }) {
  const router = useRouter();
  const { ferias, estado } = resumo;
  // Ferias encerradas ficam so como historico: o formulario abre limpo para as proximas.
  const gravadas = estado === "encerrada" ? null : ferias;
  const [ultimoDia, setUltimoDia] = useState(gravadas?.ultimoDiaDePostagem ?? "");
  const [volta, setVolta] = useState(gravadas?.volta ?? "");
  const [ml, setMl] = useState(gravadas?.ml ?? "prazo");
  const [li, setLi] = useState(gravadas ? Boolean(gravadas.li) : true);
  const [erro, setErro] = useState(null);
  const [desligando, setDesligando] = useState(false);
  const [ocupado, iniciar] = useTransition();

  const emCurso = estado === "ligada" || estado === "saindo";
  const travado = emCurso || !podeEditar || ocupado;
  const motivo = !podeEditar ? "Sem permissão para mudar as férias." : emCurso ? "Férias ligadas: desligue para mudar." : undefined;
  const mudou = !gravadas || ultimoDia !== gravadas.ultimoDiaDePostagem || volta !== gravadas.volta || ml !== gravadas.ml || li !== Boolean(gravadas.li);
  const pendentes = resumo.ml.comPrazo + resumo.li.bloqueados;

  function enviar(acao) {
    setErro(null);
    iniciar(async () => {
      const resposta = await acao();
      if (!resposta?.ok) setErro(resposta?.erro ?? "Não foi possível salvar.");
      else router.refresh();
    });
  }
  const agendar = () => enviar(() => agendarFeriasAcao({ ultimoDiaDePostagem: ultimoDia, volta, ml, li }));

  const campo = "rounded-md border border-borda bg-superficie px-2.5 py-1.5 text-sm tabular-nums disabled:cursor-not-allowed disabled:bg-fundo disabled:text-suave";
  const usaML = ferias?.ml === "prazo" && emCurso;
  // Uma linha so, com os canais que as ferias usam e estao com a trava fechada (no PC, os dois).
  const travados = [usaML && !travas.ml ? "no Mercado Livre" : null, ferias?.li && emCurso && !travas.li ? "na Loja Integrada" : null].filter(Boolean);
  const avisosDeTrava = travados.length ? [`Escrita ${travados.join(" e ")} desligada neste ambiente: nada é aplicado nem desfeito.`] : [];

  return (
    <section className="mb-6 rounded-lg border border-borda bg-superficie p-5">
      <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
        <label className="flex flex-col gap-1 text-xs text-suave">
          Último dia de postagem
          <input type="date" className={campo} value={ultimoDia} onChange={(evento) => setUltimoDia(evento.target.value)} disabled={travado} title={motivo} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-suave">
          Volta a postar em
          <input type="date" className={campo} value={volta} min={ultimoDia || undefined} onChange={(evento) => setVolta(evento.target.value)} disabled={travado} title={motivo} />
        </label>
        <div className="pb-1.5">
          <Estado estado={estado} ferias={ferias} pendentes={pendentes} />
        </div>

        <div className="ml-auto flex items-center gap-3">
          {estado === "agendada" && (
            <button type="button" onClick={() => enviar(cancelarAgendamentoAcao)} disabled={!podeEditar || ocupado} title={!podeEditar ? motivo : undefined} className="text-sm text-suave hover:text-red-700 hover:underline disabled:cursor-not-allowed disabled:opacity-50">
              Cancelar agendamento
            </button>
          )}
          {emCurso ? (
            <button
              type="button"
              onClick={() => setDesligando(true)}
              disabled={!podeEditar || estado === "saindo"}
              title={!podeEditar ? motivo : estado === "saindo" ? "As férias já estão sendo desfeitas." : undefined}
              className="rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {estado === "saindo" ? "Desfazendo…" : "Desligar agora"}
            </button>
          ) : (
            <button
              type="button"
              onClick={agendar}
              disabled={!podeEditar || ocupado || !ultimoDia || !volta || !mudou}
              title={!podeEditar ? motivo : !ultimoDia || !volta ? "Preencha as duas datas." : !mudou ? "Nada mudou no agendamento." : undefined}
              className="rounded-md bg-acento px-4 py-2 text-sm font-semibold text-white transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {ocupado ? "Salvando…" : estado === "agendada" ? "Salvar agendamento" : "Agendar férias"}
            </button>
          )}
        </div>
      </div>

      {erro && (
        <p className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
          {erro}
        </p>
      )}
      {avisosDeTrava.map((aviso) => (
        <p key={aviso} className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {aviso}
        </p>
      ))}

      <dl className="mt-5 grid grid-cols-[9rem_1fr] items-start gap-x-4 gap-y-3 border-t border-borda pt-4 text-sm">
        <dt className="pt-0.5 font-medium">Mercado Livre</dt>
        <dd>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2" role="radiogroup" aria-label="O que fazer no Mercado Livre">
            <label className="inline-flex items-center gap-2" title={motivo}>
              <input type="radio" name="ferias-ml" className="accent-emerald-600" checked={ml === "prazo"} onChange={() => setMl("prazo")} disabled={travado} />
              Prazo ajustado todo dia
              <BolhaDeAjuda
                variante="inline"
                largura="max-w-72"
                texto={
                  <>
                    <span className="block">Todo dia o Rise põe em cada anúncio ativo o prazo que falta até a volta (no máximo 60 dias).</span>
                    <span className="block">Anúncio com prazo próprio maior fica com o dele; os do Full não mudam.</span>
                    <span className="block">Na volta, cada anúncio recebe de novo o prazo que tinha.</span>
                  </>
                }
              />
            </label>
            <label className="inline-flex items-center gap-2" title={motivo}>
              <input type="radio" name="ferias-ml" className="accent-emerald-600" checked={ml === "modoFerias"} onChange={() => setMl("modoFerias")} disabled={travado} />
              Pausar tudo pelo modo férias do ML
              <BolhaDeAjuda
                variante="inline"
                largura="max-w-72"
                texto={
                  <>
                    <span className="block">Você liga e desliga o modo férias no painel do Mercado Livre; o Rise não mexe nos anúncios.</span>
                    <span className="block">O Rise avisa no Telegram na hora de ligar e de desligar.</span>
                  </>
                }
              />
            </label>
            {ml === "modoFerias" && (
              <a href={PAINEL_DO_ML} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-acento hover:underline">
                Abrir o painel do ML
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            )}
          </div>
          {usaML && resumo.ml.total > 0 && (
            <p className="mt-1.5 text-suave tabular-nums">
              {tantos(resumo.ml.comPrazo, "anúncio com o prazo", "anúncios com o prazo")}
              {estado === "ligada" && ` · hoje ${tantos(resumo.prazoDeHoje, "dia", "dias")}`}
              {resumo.ml.falhas > 0 && <span className="font-medium text-red-700"> · {tantos(resumo.ml.falhas, "falhou", "falharam")}</span>}
            </p>
          )}
        </dd>

        <dt className="pt-0.5 font-medium">Loja Integrada</dt>
        <dd>
          <label className="inline-flex items-center gap-2" title={motivo}>
            <input type="checkbox" className="accent-emerald-600" checked={li} onChange={(evento) => setLi(evento.target.checked)} disabled={travado} />
            Bloquear compras
            <BolhaDeAjuda
              variante="inline"
              largura="max-w-72"
              texto={
                <>
                  <span className="block">Todo produto ativo fica &quot;sob consulta&quot;: sem preço e sem botão de comprar.</span>
                  <span className="block">Na volta, cada um volta como estava.</span>
                </>
              }
            />
          </label>
          {ferias?.li && emCurso && resumo.li.total > 0 && (
            <p className="mt-1.5 text-suave tabular-nums">
              {tantos(resumo.li.bloqueados, "produto bloqueado", "produtos bloqueados")}
              {resumo.li.falhas > 0 && <span className="font-medium text-red-700"> · {tantos(resumo.li.falhas, "falhou", "falharam")}</span>}
            </p>
          )}
        </dd>

        <dt className="font-medium text-suave">Shopee</dt>
        <dd className="text-suave">Em breve</dd>
      </dl>

      {desligando && (
        <JanelaDesligarFerias
          anuncios={resumo.ml.comPrazo}
          produtos={resumo.li.bloqueados}
          modoFerias={ferias?.ml === "modoFerias"}
          aoFechar={(mudouAlgo) => {
            setDesligando(false);
            if (mudouAlgo) router.refresh();
          }}
        />
      )}
    </section>
  );
}
