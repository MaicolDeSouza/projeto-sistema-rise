"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, ExternalLink, FolderTree, Loader, Monitor, Pause, Pencil, Play, RefreshCw, Trash2 } from "lucide-react";

import Badge from "@/components/ui/Badge";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import ArquivosDaFonte from "@/components/mercados/ArquivosDaFonte";
import CategoriasDaFonte from "@/components/mercados/CategoriasDaFonte";
import EnderecosDaFonte from "@/components/mercados/EnderecosDaFonte";
import { AVISO_DO_PEDIDO, DICA_DE_CADASTRO, PASSOS_DO_PEDIDO } from "@/components/mercados/procedimentoPeloPc";
import { propsDoFundo } from "@/lib/fundoDaJanela";
import { enderecoParaAbrir } from "@/lib/coleta/fornecedores";
import {
  alternarFonte,
  contarProdutos,
  editarFonte,
  excluirFonte,
  pedirVarreduraPeloPc,
  varrerFonteAgora,
  varrerPeloPcAgora,
} from "@/app/mercados/acoes";

/// Quantas colunas a tabela tem NESTA aba: a de fornecedor mostra a coluna da
/// lista, a de concorrente nao. Numero errado aqui desalinha as linhas de apoio
/// (erro, confirmacao, edicao), que abrem embaixo com colSpan.
const COLUNAS_BASE = 6;

function comoData(valor) {
  if (!valor) return "nunca";
  return new Date(valor).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function comoNumero(valor) {
  return typeof valor === "number" ? valor.toLocaleString("pt-BR") : "—";
}

/**
 * Quanto a coleta demorou, em linguagem de gente.
 *
 * Segundos ate um minuto, minuto e segundo acima disso: "82s" faz o leitor
 * dividir de cabeca, e "1min 22s" nao.
 *
 * Coleta antiga nao tem o numero guardado e nao ganha um inventado — devolve
 * null, e a tela nao mostra nada.
 */
function comoDuracao(ms) {
  if (typeof ms !== "number" || ms < 0) return null;

  const segundos = Math.round(ms / 1000);
  if (segundos < 60) return `${segundos}s`;

  const minutos = Math.floor(segundos / 60);
  const resto = segundos % 60;
  return resto === 0 ? `${minutos}min` : `${minutos}min ${resto}s`;
}

/**
 * Quando e a proxima varredura, para ir entre parenteses ao lado da ultima.
 *
 * A fila vale mais que a data. Sem agendamento, a proxima e indefinida.
 */
function proximaVarredura(fonte) {
  if (fonte.varredura === "VARRENDO") return "varrendo agora";
  if (fonte.varredura === "NA_FILA") return "na fila";
  if (!fonte.proximaVarreduraEm) return "próxima: indefinida";
  if (!fonte.ativa || !fonte.robotsPermite) return "pausada";
  if (new Date(fonte.proximaVarreduraEm).getTime() <= Date.now()) return "próxima: agora";
  return `proxima: ${comoData(fonte.proximaVarreduraEm)}`;
}

/// Hora curta (15:52) para "Pelo PC: concluída às ...".
function comoHora(valor) {
  return valor ? new Date(valor).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : null;
}

/**
 * `noPc`: este Rise roda no PC (e nao na VPS). `workerPc`: o worker do PC ligado daqui
 * (`situacaoDoWorkerPc`: `rodando`, `fonteId`, `fonteNome`, `inicioEm` e o resultado da ultima vez em `ultima`).
 */
// `acessos` (Acessos): editar desenha o lapis, a lista, Categorias, Enderecos e Pausar; varrer os botoes de varredura;
// excluir o Excluir.
export default function LinhaFonte({ fonte, mostrarLista = false, noPc = false, workerPc = null, acessos = { editar: true, excluir: true, varrer: true } }) {
  const router = useRouter();
  const [pendente, iniciarTransicao] = useTransition();
  const [confirmando, setConfirmando] = useState(null);
  const [editando, setEditando] = useState(false);
  // Portal com login (Santana): o painel de categorias e login abre embaixo da linha.
  const [vendoCategorias, setVendoCategorias] = useState(false);
  // Fonte de SITE (nao portal, nao so de arquivo): a lista de enderecos varridos (20/10/2026).
  const [vendoEnderecos, setVendoEnderecos] = useState(false);
  const ehDeSite = !fonte.portal && !String(fonte.dominio).endsWith(".invalid");
  const [erro, setErro] = useState(null);

  // O endereco completo, para o link abrir o site. O dominio guardado nao tem
  // esquema, e <a href="www.loja.com"> vira caminho relativo do nosso proprio
  // site — o clique levaria a /mercados/www.loja.com.
  // A Nightech abre o portal B2B, nao o site antigo (`enderecoParaAbrir`, 04/12/2026).
  const linkDoSite = enderecoParaAbrir(fonte.dominio);
  const somenteCatalogo = fonte.dominio.endsWith(".invalid");

  /** Poe so esta fonte na fila; o worker a varre ao lado das outras. */
  function varrer() {
    setErro(null);
    iniciarTransicao(async () => {
      const resultado = await varrerFonteAgora(fonte.id);
      if (!resultado.ok) setErro(resultado.erro);
      router.refresh();
    });
  }

  // O worker do PC esta varrendo esta fonte (ou todas as marcadas, quando foi aberto pelo terminal), ou outra.
  const pcVarrendoEsta = Boolean(workerPc?.rodando) && (workerPc.fonteId === fonte.id || workerPc.fonteId === null);
  const pcVarrendoOutra = Boolean(workerPc?.rodando) && !pcVarrendoEsta;
  const ultimaPeloPc = workerPc?.ultima?.fonteId === fonte.id ? workerPc.ultima : null;

  const [procedimento, setProcedimento] = useState(false);

  /** Na VPS: cria o pedido; o Rise do PC, que pergunta a cada minuto, liga o worker do PC. */
  function pedirPeloPc() {
    setErro(null);
    setProcedimento(false);
    iniciarTransicao(async () => {
      const resultado = await pedirVarreduraPeloPc(fonte.id);
      if (!resultado.ok) setErro(resultado.erro);
      router.refresh();
    });
  }

  /** No Rise do PC: liga o worker do PC so para esta fonte. Ele grava direto na VPS e desliga sozinho. */
  function varrerPeloPc() {
    setErro(null);
    iniciarTransicao(async () => {
      const resultado = await varrerPeloPcAgora(fonte.id);
      if (!resultado.ok) setErro(resultado.erro);
      router.refresh();
    });
  }

  function alternar() {
    setErro(null);
    iniciarTransicao(async () => {
      const resultado = await alternarFonte(fonte.id);
      if (!resultado.ok) setErro(resultado.erro);
      else router.refresh();
    });
  }

  /**
   * Excluir apaga a fonte E os produtos dela. Pausar so interrompe a varredura.
   *
   * Sao coisas diferentes de proposito, e a contagem aparece antes: apagar os
   * 1.911 produtos da Fortek e o historico de preco porque alguem quis parar de
   * acompanhar uma loja seria um estrago silencioso.
   */
  function pedirExclusao() {
    setErro(null);
    iniciarTransicao(async () => {
      setConfirmando(await contarProdutos(fonte.id));
    });
  }

  function excluir() {
    iniciarTransicao(async () => {
      await excluirFonte(fonte.id);
      setConfirmando(null);
      router.refresh();
    });
  }

  function salvarEdicao(evento) {
    evento.preventDefault();
    const dados = new FormData(evento.currentTarget);

    setErro(null);
    iniciarTransicao(async () => {
      const resultado = await editarFonte(fonte.id, {
        nome: dados.get("nome"),
        url: dados.get("url"),
        cidade: dados.get("cidade"),
        uf: dados.get("uf"),
      });

      if (!resultado.ok) {
        setErro(resultado.erro);
        return;
      }

      setEditando(false);
      router.refresh();
    });
  }

  const botao =
    "inline-flex items-center gap-1 rounded border border-borda px-2 py-1 text-xs hover:bg-fundo disabled:opacity-50";

  return (
    <>
      <tr className={fonte.robotsPermite ? "" : "bg-amber-50/40"}>
        <td className="px-3 py-2.5">
          <div className="flex items-start gap-2">
            <div className="min-w-0">
              {/*
                Sem o tipo ao lado do nome: quem responde isso agora e a aba, e
                repetir "(Fornecedor)" em toda linha de uma aba chamada
                Fornecedores so gasta largura.
              */}
              <p className="flex items-center gap-1 font-medium">
                {/* O nome abre o cadastro da empresa (Cadastros) numa aba nova (pedido do dono em 05/11/2026). */}
                {fonte.cadastroHref ? (
                  <a
                    href={fonte.cadastroHref}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="hover:text-acento hover:underline"
                    title={`Abrir o cadastro de ${fonte.nome} em outra aba`}
                  >
                    {fonte.nome}
                  </a>
                ) : (
                  fonte.nome
                )}
                {/*
                  Plataforma da loja (Tray, Loja Integrada...), do produto
                  coletado mais recente que a reconheceu (plataformasPorFonte em
                  banco.js), e a cidade da empresa. Na bolha "i" padrao do Rise,
                  que abre na hora ao passar o mouse ou clicar (pedido do dono em
                  25/10/2026); sem nenhum dos dois, o "i" some.
                */}
                {(fonte.plataforma || fonte.cidade) && (
                  <BolhaDeAjuda
                    variante="inline"
                    texto={
                      <>
                        {fonte.plataforma && <span className="block">Plataforma: {fonte.plataforma}</span>}
                        {fonte.cidade && (
                          <span className="block">
                            {fonte.cidade}
                            {fonte.uf ? ` (${fonte.uf})` : ""}
                          </span>
                        )}
                      </>
                    }
                  />
                )}
              </p>

              {somenteCatalogo ? (
                <span className="mt-0.5 block text-xs text-suave">Somente catálogo enviado</span>
              ) : <a
                href={linkDoSite.url}
                target="_blank"
                rel="noreferrer noopener"
                className="mt-0.5 inline-flex items-center gap-1 font-mono text-xs text-acento hover:underline"
              >
                {linkDoSite.texto}
                <ExternalLink size={11} />
              </a>}

              {fonte.avisoSoLocalhost && (
                <p className="mt-1 flex items-start gap-1 text-xs text-amber-800">
                  <Ban size={12} className="mt-0.5 shrink-0" />
                  <span>
                    {fonte.avisoSoLocalhost}
                    {!fonte.varridaNoPc && " Esta fonte precisa ser cadastrada com \"Varrer pelo PC\" marcado."}
                  </span>
                </p>
              )}
            </div>

            {acessos.editar && (
            <button
              type="button"
              onClick={() => {
                setErro(null);
                setEditando((antes) => !antes);
              }}
              className="rounded border border-borda p-1 text-suave hover:bg-fundo"
              title="Editar nome e endereço"
              aria-label={`Editar ${fonte.nome}`}
            >
              <Pencil size={13} />
            </button>
            )}
          </div>
        </td>

        <td className="px-3 py-2.5">
          {!fonte.robotsPermite ? (
            <span className="inline-flex items-center gap-1 text-xs text-amber-800">
              <Ban size={13} /> robots.txt bloqueia
            </span>
          ) : fonte.ativa ? (
            <Badge tom="sucesso">Ativa</Badge>
          ) : (
            <Badge tom="alerta">Pausada</Badge>
          )}
          {fonte.varridaNoPc && (
            <span className="mt-1 block">
              <Badge tom="info">Varrida pelo PC</Badge>
            </span>
          )}
        </td>

        {/*
          Os dois numeros lado a lado sao o ponto da tela: 2732 coletados nao diz
          nada sozinho, mas 2732 de 5000 diz que falta metade.
        */}
        <td className="px-3 py-2.5 text-right tabular-nums">
          {comoNumero(fonte.produtosNoSite)}
          {fonte.produtosNoSiteParcial && typeof fonte.produtosNoSite === "number" && (
            <span title="A leitura do sitemap parou no teto; o catálogo é maior">+</span>
          )}
        </td>

        <td className="px-3 py-2.5 text-right tabular-nums">
          {comoNumero(fonte.coleta?.total)}
        </td>

        {/*
          A DATA DA ULTIMA COLETA GRAVADA, e nao a da varredura.
          `ultimaVarreduraEm` so e escrito pelo worker; reprocessar a lista pela
          linha de comando nao mexe nele, e a fonte aparecia como "nunca" com
          1.911 produtos guardados. `ultimaColetaEm` e escrito por quem grava.
        */}
        <td className="px-3 py-2.5 text-suave">
          {comoData(fonte.coleta?.coletadoEm ?? fonte.ultimaVarreduraEm)}
          {/*
            QUANTO DEMOROU, ao lado da data. E o que explica por que uma fonte
            demora quatro vezes mais que outra pelo mesmo trabalho — o
            Eletrogate e o Impacto CNC pedem 10s entre visitas, e sem o numero
            a lentidao parece defeito nosso.
          */}
          {comoDuracao(fonte.coleta?.duracaoMs) && (
            <span> ({comoDuracao(fonte.coleta.duracaoMs)})</span>
          )}
          {/* Lista de fornecedor: o dado e do dia em que ELE mandou, nao do
              reprocessamento. Sem isto, lista de tres semanas parece de hoje. */}
          {proximaVarredura(fonte) && (
            <span className="block text-xs">({proximaVarredura(fonte)})</span>
          )}
          {fonte.coleta?.listaEnviadaEm && (
            <span className="block text-xs">
              lista de {comoData(fonte.coleta.listaEnviadaEm)}
            </span>
          )}
        </td>

        {/*
          SO FORNECEDOR MANDA LISTA. Concorrente tem vitrine, e e por ela que se
          varre — na aba dele a coluna nem aparece, em vez de ficar cinco linhas
          de travessao ocupando largura.
        */}
        {mostrarLista && (
          <td className="px-3 py-2.5">
            {/* Portal com login nao recebe lista: o preco vem do proprio portal. */}
            {fonte.portal ? (
              <span className="text-xs text-suave">
                Portal com login · {fonte.categorias?.length ?? 0} categoria(s)
                {!fonte.temLogin && <span className="block text-red-700">sem login guardado</span>}
              </span>
            ) : (
              acessos.editar && <ArquivosDaFonte fonte={fonte} />
            )}
          </td>
        )}

        <td className="px-3 py-2.5">
          <div className="flex flex-wrap justify-end gap-1.5">
            {fonte.portal && acessos.editar && (
              <button
                type="button"
                onClick={() => setVendoCategorias((antes) => !antes)}
                className={botao}
                title="Categorias varridas e login do portal"
              >
                <FolderTree size={12} />
                Categorias ({fonte.categorias?.length ?? 0})
              </button>
            )}

            {ehDeSite && acessos.editar && (
              <button
                type="button"
                onClick={() => setVendoEnderecos((antes) => !antes)}
                className={botao}
                title="Lojas inteiras ou categorias que esta fonte varre"
              >
                <FolderTree size={12} />
                Endereços ({Math.max((fonte.categorias ?? []).length, 1)})
              </button>
            )}

            {acessos.varrer && (fonte.varridaNoPc && noPc ? (
              /*
                FONTE DO PC, NO RISE DO PC: o "Varrer agora" liga o worker do PC so para ela (worker-pc.js --fonte),
                que abre o tunel, varre com o IP de casa, grava direto no banco da VPS e desliga sozinho. O andamento
                vem do arquivo de estado dele, e nao da fila desta copia.
              */
              <button
                type="button"
                onClick={varrerPeloPc}
                disabled={pendente || Boolean(workerPc?.rodando) || !fonte.ativa || !fonte.robotsPermite}
                className={`${botao} border-sky-300 bg-sky-50 text-sky-900`}
                title={
                  pcVarrendoEsta
                    ? "O worker do PC está varrendo esta fonte e gravando direto na VPS. Ele desliga sozinho ao terminar."
                    : pcVarrendoOutra
                      ? `Já há uma varredura pelo PC em andamento${workerPc.fonteNome ? ` (${workerPc.fonteNome})` : ""}.`
                      : !fonte.ativa
                        ? "Fonte pausada: use Retomar na tela da VPS"
                        : "Varre pelo seu PC (o site bloqueia a VPS) e grava direto no banco da VPS. Desliga sozinho ao terminar."
                }
              >
                {pcVarrendoEsta ? <Loader size={12} className="animate-spin" /> : <Monitor size={12} />}
                {pcVarrendoEsta ? "Varrendo pelo PC" : "Varrer agora"}
              </button>
            ) : fonte.varridaNoPc ? (
              /*
                FONTE DO PC, NA VPS: nao ha "Varrer agora" aqui (pedido do dono). A VPS nao alcanca o PC, que esta na
                rede de casa: a varredura comeca pelo Rise do PC. O rotulo diz isso e mostra o andamento.
              */
              fonte.varredura ? (
                <>
                <span
                  className="inline-flex items-center gap-1 rounded border border-sky-300 bg-sky-50 px-2 py-1 text-xs text-sky-900"
                  title="O Rise do seu PC atende o pedido sozinho (ele pergunta a VPS a cada 15 segundos). Ao terminar, o worker do PC desliga."
                >
                  <Monitor size={12} />
                  {fonte.varredura === "VARRENDO" ? "Varrendo pelo PC" : "Na fila do PC"}
                </span>
                {fonte.avisoPc && (
                  <p className="mt-1 flex max-w-xs items-start gap-1 text-left text-xs text-red-700">
                    <Ban size={12} className="mt-0.5 shrink-0" />
                    <span>{fonte.avisoPc}</span>
                  </p>
                )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setProcedimento(true)}
                    disabled={pendente || !fonte.ativa || !fonte.robotsPermite}
                    className={`${botao} border-sky-300 bg-sky-50 text-sky-900`}
                    title={
                      !fonte.robotsPermite
                        ? "O robots.txt deste site nos bloqueia"
                        : !fonte.ativa
                          ? "Fonte pausada: use Retomar antes de varrer"
                          : "Pede a varredura pelo seu PC (o site bloqueia a VPS). Mostra o procedimento antes."
                    }
                  >
                    <Monitor size={12} />
                    Varrer pelo PC
                  </button>
                  {procedimento && (
                    <div
                      role="dialog"
                      aria-modal="true"
                      aria-label="Procedimento para varrer pelo PC"
                      {...propsDoFundo(() => setProcedimento(false))}
                      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
                    >
                      <div
                        onClick={(evento) => evento.stopPropagation()}
                        className="w-full max-w-lg rounded-lg border border-borda bg-superficie p-5 text-left shadow-xl"
                      >
                        <h3 className="text-base font-semibold">Procedimento</h3>
                        <p className="mt-0.5 text-sm text-suave">Varrer {fonte.nome} pelo PC</p>
                        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm">
                          {PASSOS_DO_PEDIDO.map((passo) => (
                            <li key={passo}>{passo}</li>
                          ))}
                        </ol>
                        <p className="mt-3 text-xs text-suave">{AVISO_DO_PEDIDO}</p>
                        <p className="mt-1 text-xs text-suave">Dica: {DICA_DE_CADASTRO}</p>
                        <div className="mt-4 flex justify-end gap-2">
                          <button type="button" onClick={() => setProcedimento(false)} className={botao}>
                            Cancelar
                          </button>
                          <button
                            type="button"
                            onClick={pedirPeloPc}
                            disabled={pendente}
                            className="inline-flex items-center gap-1 rounded bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-60"
                          >
                            Continuar
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )
            ) : (
              <>
            {/*
              VARREDURA SO DESTA FONTE, sem esperar o ciclo de 30 dias. Com a fonte
              ja na fila ou varrendo, o botao diz isso em vez de aceitar o clique.
            */}
            <button
              type="button"
              onClick={varrer}
              disabled={pendente || !fonte.ativa || !fonte.robotsPermite || Boolean(fonte.varredura)}
              className={botao}
              title={
                !fonte.robotsPermite
                  ? "O robots.txt deste site nos bloqueia"
                  : !fonte.ativa
                    ? "Fonte pausada: use Retomar antes de varrer"
                    : fonte.varredura
                      ? "Esta fonte já está na fila ou em varredura"
                      : "Varrer só esta fonte agora"
              }
            >
              {fonte.varredura === "VARRENDO" ? (
                <Loader size={12} className="animate-spin" />
              ) : (
                <RefreshCw size={12} />
              )}
              {fonte.varredura === "VARRENDO"
                ? "Varrendo"
                : fonte.varredura === "NA_FILA"
                  ? fonte.varridaNoPc
                    ? "Na fila do PC"
                    : "Na fila"
                  : "Varrer agora"}
            </button>
              </>
            ))}


            {acessos.editar && (
            <button
              type="button"
              onClick={alternar}
              disabled={pendente || !fonte.robotsPermite}
              className={botao}
              title={
                fonte.robotsPermite
                  ? "Pausar mantem tudo que já foi coletado"
                  : "O robots.txt deste site nos bloqueia"
              }
            >
              {fonte.ativa ? <Pause size={12} /> : <Play size={12} />}
              {fonte.ativa ? "Pausar" : "Retomar"}
            </button>
            )}

            {acessos.excluir && (
            <button
              type="button"
              onClick={pedirExclusao}
              disabled={pendente}
              className={`${botao} text-red-700`}
            >
              {pendente ? <Loader size={12} className="animate-spin" /> : <Trash2 size={12} />}
              Excluir
            </button>
            )}
          </div>

          {/* O worker do PC: desde quando varre esta fonte, ou como terminou da ultima vez. So no Rise do PC. */}
          {fonte.varridaNoPc && pcVarrendoEsta && workerPc.inicioEm && (
            <p className="mt-1 text-right text-xs text-sky-900">Pelo PC desde {comoHora(workerPc.inicioEm)}</p>
          )}
          {fonte.varridaNoPc && !workerPc?.rodando && ultimaPeloPc && (
            <p className={`mt-1 text-right text-xs ${ultimaPeloPc.ok ? "text-suave" : "text-red-700"}`}>
              Pelo PC{ultimaPeloPc.fimEm ? ` (${comoHora(ultimaPeloPc.fimEm)})` : ""}: {ultimaPeloPc.mensagem}
            </p>
          )}
        </td>
      </tr>

      {vendoCategorias && fonte.portal && (
        <tr>
          <td colSpan={COLUNAS_BASE + (mostrarLista ? 1 : 0)} className="px-3 pb-3">
            <CategoriasDaFonte fonte={fonte} />
          </td>
        </tr>
      )}

      {vendoEnderecos && ehDeSite && (
        <tr>
          <td colSpan={COLUNAS_BASE + (mostrarLista ? 1 : 0)} className="px-3 pb-3">
            <EnderecosDaFonte fonte={fonte} />
          </td>
        </tr>
      )}

      {editando && (
        <tr>
          <td colSpan={COLUNAS_BASE + (mostrarLista ? 1 : 0)} className="px-3 pb-3">
            <form
              onSubmit={salvarEdicao}
              className="flex flex-wrap items-end gap-2 rounded border border-borda bg-fundo px-3 py-2.5"
            >
              <label className="flex-1 text-xs">
                <span className="mb-1 block text-suave">Nome da loja</span>
                <input
                  name="nome"
                  defaultValue={fonte.nome}
                  className="w-full rounded border border-borda bg-superficie px-2 py-1 text-sm"
                />
              </label>

              <label className="flex-1 text-xs">
                <span className="mb-1 block text-suave">Endereço</span>
                <input
                  name="url"
                  defaultValue={fonte.dominio}
                  className="w-full rounded border border-borda bg-superficie px-2 py-1 font-mono text-sm"
                />
              </label>

              <label className="w-40 text-xs">
                <span className="mb-1 block text-suave">Cidade</span>
                <input
                  name="cidade"
                  defaultValue={fonte.cidade ?? ""}
                  className="w-full rounded border border-borda bg-superficie px-2 py-1 text-sm"
                />
              </label>

              <label className="w-14 text-xs">
                <span className="mb-1 block text-suave">UF</span>
                <input
                  name="uf"
                  maxLength={2}
                  defaultValue={fonte.uf ?? ""}
                  className="w-full rounded border border-borda bg-superficie px-2 py-1 text-sm uppercase"
                />
              </label>

              <button
                type="submit"
                disabled={pendente}
                className="rounded bg-acento px-2.5 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                Salvar
              </button>
              <button
                type="button"
                onClick={() => setEditando(false)}
                className="rounded border border-borda px-2.5 py-1.5 text-xs"
              >
                Cancelar
              </button>

              {/*
                Trocar o dominio nao move o que ja foi coletado: as paginas
                antigas continuam apontando para o endereco anterior. Dizer isso
                aqui evita a descoberta depois da varredura seguinte.
              */}
              <p className="w-full text-xs text-suave">
                Mudar o endereço revalida o robots.txt do site novo. As páginas já
                coletadas continuam com o endereço antigo.
              </p>
            </form>
          </td>
        </tr>
      )}

      {(confirmando !== null || erro) && (
        <tr>
          <td colSpan={COLUNAS_BASE + (mostrarLista ? 1 : 0)} className="px-3 pb-3">
            {erro && <p className="text-xs text-red-700">{erro}</p>}

            {confirmando !== null && (
              <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
                <p>
                  Excluir <strong>{fonte.nome}</strong> apaga também{" "}
                  <strong>{confirmando} produto(s)</strong> coletado(s) e todo o histórico de
                  preço delas. Para só parar de coletar, use Pausar.
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={excluir}
                    disabled={pendente}
                    className="rounded bg-red-700 px-2.5 py-1 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
                  >
                    Excluir mesmo assim
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmando(null)}
                    className="rounded border border-red-300 px-2.5 py-1 text-xs"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
