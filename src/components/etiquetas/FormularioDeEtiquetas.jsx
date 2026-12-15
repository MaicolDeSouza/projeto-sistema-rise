"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, Copy, KeyRound, Loader2 } from "lucide-react";

import { gerarChaveDaImpressoraAcao, imprimirTesteMLAcao, salvarConfigDeEtiquetasAcao } from "@/app/configuracoes/etiquetas/acoes";
import Campo, { bordaDoCampo, CLASSE_CAMPO } from "@/components/cadastros/Campo";
import BotaoImprimirTeste from "@/components/etiquetas/BotaoImprimirTeste";
import BolhaDeAjuda from "@/components/ui/BolhaDeAjuda";
import Card from "@/components/ui/Card";

const paraTexto = (valor) => String(valor ?? "").replace(".", ",");

// Copia do CONTRASTE_MAXIMO de lib/etiquetas/config.js (que importa o banco e nao entra no navegador); o servidor confere.
const CONTRASTE_MAXIMO = { TSPL: 15, ZPL: 30 };

const AJUDA_DO_PROGRAMA = (
  <>
    <span className="block">No PC da impressora: cole a chave em RISE_IMPRESSAO_CHAVE no .env e rode npm run impressao:pc.</span>
    <span className="block">Gerar outra chave desliga o programa até a nova ser colada.</span>
  </>
);

/**
 * Configuracoes > Etiquetas: o estado do programa do PC com a chave, as medidas do rolo, a impressora e o destino do QR.
 * Envio manual (o React 19 limpa o formulario depois de uma action). A acao principal da tela (Imprimir teste) mora no
 * cabecalho; aqui o Salvar e secundario.
 */
export default function FormularioDeEtiquetas({ inicial, programa, podeEditar }) {
  const [campos, setCampos] = useState({
    ...inicial,
    larguraMm: paraTexto(inicial.larguraMm),
    alturaMm: paraTexto(inicial.alturaMm),
    margemLateralMm: paraTexto(inicial.margemLateralMm),
    espacoEntreColunasMm: paraTexto(inicial.espacoEntreColunasMm),
    vaoMm: paraTexto(inicial.vaoMm),
    colunas: String(inicial.colunas),
    dpi: String(inicial.dpi),
    contraste: String(inicial.contraste ?? ""),
    velocidade: String(inicial.velocidade ?? ""),
    contrasteML: String(inicial.contrasteML ?? ""),
    velocidadeML: String(inicial.velocidadeML ?? ""),
  });
  // A impressora do ML que esta GRAVADA: o teste 10x15 vai para ela, e nao para a escolhida e ainda nao salva.
  const [impressoraMLSalva, setImpressoraMLSalva] = useState(inicial.impressoraML ?? "");
  const [erros, setErros] = useState({});
  const [salvo, setSalvo] = useState(false);
  const [pendente, iniciar] = useTransition();
  const [chave, setChave] = useState(null);
  const [confirmarChave, setConfirmarChave] = useState(false);
  const [copiada, setCopiada] = useState(false);
  const [erroDaChave, setErroDaChave] = useState(null);
  const [gerando, iniciarGeracao] = useTransition();

  const mudar = (campo, valor) => {
    setSalvo(false);
    setCampos((atual) => ({ ...atual, [campo]: valor }));
  };
  const mudarNumero = (campo, valor) => mudar(campo, valor.replace(/[^\d.,]/g, ""));

  function salvar(evento) {
    evento.preventDefault();
    iniciar(async () => {
      const resposta = await salvarConfigDeEtiquetasAcao(campos);
      if (resposta?.ok) {
        setErros({});
        setSalvo(true);
        setImpressoraMLSalva(campos.impressoraML ?? "");
      } else setErros(resposta?.erros ?? { geral: resposta?.erro ?? "Não foi possível salvar." });
    });
  }

  function gerarChave() {
    iniciarGeracao(async () => {
      const resposta = await gerarChaveDaImpressoraAcao();
      setConfirmarChave(false);
      if (resposta?.ok && resposta.chave) {
        setChave(resposta.chave);
        setCopiada(false);
        setErroDaChave(null);
      } else setErroDaChave(resposta?.erro ?? "Não foi possível gerar a chave.");
    });
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(chave);
      setCopiada(true);
    } catch {
      setCopiada(false);
    }
  }

  // As impressoras gravadas continuam na lista mesmo que o programa nao as mande agora (PC desligado).
  const impressoras = [
    ...new Set([...(programa.impressoras ?? []), ...[campos.impressora, campos.impressoraML].filter(Boolean)]),
  ];
  // O teste 10x15 so faz sentido com a impressora do ML gravada e o programa no ar (spec, secao 6.1).
  const motivoDoTesteML = !impressoraMLSalva
    ? "Escolha a impressora do Mercado Livre e salve antes do teste."
    : (campos.impressoraML ?? "") !== impressoraMLSalva
      ? "Salve a impressora escolhida antes do teste."
      : !programa.conectada
        ? "O programa de impressão do PC está desligado."
        : null;
  const situacao = programa.conectada
    ? `Conectado${programa.versao ? ` · versão ${programa.versao}` : ""}`
    : programa.ultimoSinal
      ? `Desligado · último sinal ${programa.ultimoSinal}`
      : "Nunca conectado";

  return (
    <form onSubmit={salvar} className="grid max-w-3xl gap-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm">
            <span className={`h-2.5 w-2.5 rounded-full ${programa.conectada ? "bg-emerald-500" : "bg-zinc-300"}`} aria-hidden />
            <span className="font-medium">Programa de impressão do PC</span>
            <span className="text-suave">{situacao}</span>
            {programa.pendentes > 0 && <span className="text-amber-700">· {programa.pendentes} na fila</span>}
            <BolhaDeAjuda variante="inline" texto={AJUDA_DO_PROGRAMA} />
          </div>
          {confirmarChave ? (
            <div className="flex items-center gap-2 text-sm">
              <span className="text-suave">A chave atual para de valer.</span>
              <button type="button" onClick={() => setConfirmarChave(false)} className="rounded border border-borda px-3 py-1.5 hover:bg-zinc-50">
                Cancelar
              </button>
              <button
                type="button"
                onClick={gerarChave}
                disabled={gerando}
                className="inline-flex items-center gap-1.5 rounded border border-red-300 px-3 py-1.5 text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                {gerando && <Loader2 size={13} className="animate-spin" />}
                Gerar outra
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => (programa.temChave || chave ? setConfirmarChave(true) : gerarChave())}
              disabled={!podeEditar || gerando}
              title={podeEditar ? undefined : "Sem permissão para editar"}
              className="inline-flex items-center gap-1.5 rounded border border-borda px-3 py-1.5 text-sm hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {gerando ? <Loader2 size={13} className="animate-spin" /> : <KeyRound size={13} />}
              {programa.temChave || chave ? "Gerar outra chave" : "Gerar chave"}
            </button>
          )}
        </div>
        {chave && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded border border-emerald-300 bg-emerald-50 p-2 text-sm">
            <code className="min-w-0 flex-1 break-all font-mono text-xs">{chave}</code>
            <button type="button" onClick={copiar} className="inline-flex items-center gap-1 rounded border border-emerald-400 bg-white px-2 py-1 text-xs hover:bg-emerald-100">
              {copiada ? <CheckCircle2 size={12} /> : <Copy size={12} />}
              {copiada ? "Copiada" : "Copiar"}
            </button>
            <span className="w-full text-xs text-emerald-800">Copie agora: a chave não aparece de novo.</span>
          </div>
        )}
        {erroDaChave && (
          <p role="alert" className="mt-2 text-sm text-red-600">
            {erroDaChave}
          </p>
        )}
      </Card>

      <Card>
        <h2 className="text-sm font-semibold">Rolo</h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-3">
          <Campo nome="larguraMm" rotulo="Largura da etiqueta (mm)" erro={erros.larguraMm} inputMode="decimal" disabled={!podeEditar} value={campos.larguraMm} onChange={(e) => mudarNumero("larguraMm", e.target.value)} />
          <Campo nome="alturaMm" rotulo="Altura da etiqueta (mm)" erro={erros.alturaMm} inputMode="decimal" disabled={!podeEditar} value={campos.alturaMm} onChange={(e) => mudarNumero("alturaMm", e.target.value)} />
          <Campo nome="colunas" rotulo="Colunas" erro={erros.colunas}>
            <select id="colunas" disabled={!podeEditar} className={`${CLASSE_CAMPO} ${bordaDoCampo(erros.colunas)}`} value={campos.colunas} onChange={(e) => mudar("colunas", e.target.value)}>
              {["1", "2", "3"].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </Campo>
          <Campo
            nome="margemLateralMm"
            rotulo="Margem lateral (mm)"
            ajuda="Do lado do rolo até a primeira etiqueta."
            erro={erros.margemLateralMm}
            inputMode="decimal"
            disabled={!podeEditar}
            value={campos.margemLateralMm}
            onChange={(e) => mudarNumero("margemLateralMm", e.target.value)}
          />
          <Campo
            nome="espacoEntreColunasMm"
            rotulo="Espaço entre colunas (mm)"
            erro={erros.espacoEntreColunasMm}
            inputMode="decimal"
            disabled={!podeEditar}
            value={campos.espacoEntreColunasMm}
            onChange={(e) => mudarNumero("espacoEntreColunasMm", e.target.value)}
          />
          <Campo
            nome="vaoMm"
            rotulo="Vão entre etiquetas (mm)"
            ajuda="O espaço vazio entre uma linha de etiquetas e a próxima, que o sensor da impressora procura."
            erro={erros.vaoMm}
            inputMode="decimal"
            disabled={!podeEditar}
            value={campos.vaoMm}
            onChange={(e) => mudarNumero("vaoMm", e.target.value)}
          />
        </div>

        <h2 className="mt-6 border-t border-borda pt-4 text-sm font-semibold">Impressora</h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-3">
          <Campo nome="impressora" rotulo="Impressora do Windows" ajuda="A lista vem do programa do PC enquanto ele está no ar." erro={erros.impressora}>
            <select id="impressora" disabled={!podeEditar} className={`${CLASSE_CAMPO} ${bordaDoCampo(erros.impressora)}`} value={campos.impressora} onChange={(e) => mudar("impressora", e.target.value)}>
              <option value="">Padrão do Windows</option>
              {impressoras.map((nome) => (
                <option key={nome} value={nome}>
                  {nome}
                </option>
              ))}
            </select>
          </Campo>
          <Campo nome="linguagem" rotulo="Linguagem" ajuda="Está na ficha técnica da impressora. TSPL nas TSC e nas chinesas (C3Tech); ZPL nas Zebra e compatíveis." erro={erros.linguagem}>
            <select id="linguagem" disabled={!podeEditar} className={`${CLASSE_CAMPO} ${bordaDoCampo(erros.linguagem)}`} value={campos.linguagem} onChange={(e) => mudar("linguagem", e.target.value)}>
              <option value="TSPL">TSPL</option>
              <option value="ZPL">ZPL</option>
            </select>
          </Campo>
          <Campo nome="dpi" rotulo="Resolução" erro={erros.dpi}>
            <select id="dpi" disabled={!podeEditar} className={`${CLASSE_CAMPO} ${bordaDoCampo(erros.dpi)}`} value={campos.dpi} onChange={(e) => mudar("dpi", e.target.value)}>
              <option value="203">203 dpi</option>
              <option value="300">300 dpi</option>
            </select>
          </Campo>
          <Campo
            nome="modoDeImpressao"
            rotulo="Tipo de impressão"
            ajuda="Ribbon imprime com fita de tinta e não apaga com sol e atrito. Térmica direta escurece o papel térmico, sem fita."
            erro={erros.modoDeImpressao}
          >
            <select
              id="modoDeImpressao"
              disabled={!podeEditar}
              className={`${CLASSE_CAMPO} ${bordaDoCampo(erros.modoDeImpressao)}`}
              value={campos.modoDeImpressao}
              onChange={(e) => mudar("modoDeImpressao", e.target.value)}
            >
              <option value="RIBBON">Ribbon</option>
              <option value="DIRETA">Térmica direta</option>
            </select>
          </Campo>
          <Campo
            nome="contraste"
            rotulo="Contraste"
            ajuda={`De 0 a ${CONTRASTE_MAXIMO[campos.linguagem] ?? 15} no ${campos.linguagem}. Vazio usa o que está gravado na impressora.`}
            erro={erros.contraste}
            inputMode="numeric"
            placeholder="Da impressora"
            disabled={!podeEditar}
            value={campos.contraste}
            onChange={(e) => mudar("contraste", e.target.value.replace(/\D/g, ""))}
          />
          <Campo nome="velocidade" rotulo="Velocidade" ajuda="Mais devagar imprime mais escuro e mais nítido." erro={erros.velocidade}>
            <select id="velocidade" disabled={!podeEditar} className={`${CLASSE_CAMPO} ${bordaDoCampo(erros.velocidade)}`} value={campos.velocidade} onChange={(e) => mudar("velocidade", e.target.value)}>
              <option value="">Da impressora</option>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={String(n)}>
                  {n} pol/s
                </option>
              ))}
            </select>
          </Campo>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-borda pt-4">
          <h2 className="text-sm font-semibold">Etiqueta do Mercado Livre (10x15)</h2>
          <BotaoImprimirTeste
            podeEditar={podeEditar}
            acao={imprimirTesteMLAcao}
            rotulo="Imprimir teste 10x15"
            dica="Imprime uma etiqueta 10x15 de exemplo pelo mesmo caminho da etiqueta do Mercado Livre"
            peso="secundario"
            motivo={motivoDoTesteML}
          />
        </div>
        <div className="mt-3 grid gap-4 sm:grid-cols-3">
          <Campo
            nome="impressoraML"
            rotulo="Impressora do Windows"
            ajuda="A impressora térmica da etiqueta 10x15. Em Nenhuma, o Imprimir etiqueta da venda abre o PDF do Mercado Livre."
            erro={erros.impressoraML}
          >
            <select id="impressoraML" disabled={!podeEditar} className={`${CLASSE_CAMPO} ${bordaDoCampo(erros.impressoraML)}`} value={campos.impressoraML ?? ""} onChange={(e) => mudar("impressoraML", e.target.value)}>
              <option value="">Nenhuma (abrir o PDF)</option>
              {impressoras.map((nome) => (
                <option key={nome} value={nome}>
                  {nome}
                </option>
              ))}
            </select>
          </Campo>
          <Campo nome="linguagemML" rotulo="Linguagem" ajuda="A POS-9250 (Zjiang) fala TSPL. ZPL nas Zebra e compatíveis." erro={erros.linguagemML}>
            <select id="linguagemML" disabled={!podeEditar} className={`${CLASSE_CAMPO} ${bordaDoCampo(erros.linguagemML)}`} value={campos.linguagemML} onChange={(e) => mudar("linguagemML", e.target.value)}>
              <option value="TSPL">TSPL</option>
              <option value="ZPL">ZPL</option>
            </select>
          </Campo>
          <div className="hidden sm:block" aria-hidden />
          <Campo
            nome="contrasteML"
            rotulo="Contraste"
            ajuda={`De 0 a ${CONTRASTE_MAXIMO[campos.linguagemML] ?? 15} no ${campos.linguagemML}. Mais alto imprime mais escuro. Vazio usa o que está gravado na impressora.`}
            erro={erros.contrasteML}
            inputMode="numeric"
            placeholder="Da impressora"
            disabled={!podeEditar}
            value={campos.contrasteML}
            onChange={(e) => mudar("contrasteML", e.target.value.replace(/\D/g, ""))}
          />
          <Campo nome="velocidadeML" rotulo="Velocidade" ajuda="Mais devagar imprime mais escuro e mais nítido." erro={erros.velocidadeML}>
            <select id="velocidadeML" disabled={!podeEditar} className={`${CLASSE_CAMPO} ${bordaDoCampo(erros.velocidadeML)}`} value={campos.velocidadeML} onChange={(e) => mudar("velocidadeML", e.target.value)}>
              <option value="">Da impressora</option>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={String(n)}>
                  {n} pol/s
                </option>
              ))}
            </select>
          </Campo>
        </div>

        <h2 className="mt-6 border-t border-borda pt-4 text-sm font-semibold">QR da etiqueta</h2>
        <div className="mt-3 grid gap-3">
          <div className="flex flex-wrap gap-2 text-sm" role="radiogroup" aria-label="Para onde o QR leva">
            {[
              ["loja", "Página do produto na loja"],
              ["fixo", "Endereço fixo"],
            ].map(([valor, rotulo]) => (
              <label
                key={valor}
                className={`cursor-pointer rounded border px-3 py-1.5 ${campos.destinoQr === valor ? "border-emerald-500 bg-emerald-50 text-emerald-800" : "border-borda"} ${podeEditar ? "" : "cursor-not-allowed opacity-60"}`}
              >
                <input type="radio" name="destinoQr" value={valor} className="sr-only" disabled={!podeEditar} checked={campos.destinoQr === valor} onChange={() => mudar("destinoQr", valor)} />
                {rotulo}
              </label>
            ))}
            <BolhaDeAjuda variante="inline" texto="O QR leva só o código do produto: a etiqueta já impressa acompanha a página quando ela muda." />
          </div>
          <div hidden={campos.destinoQr !== "fixo"}>
            <Campo
              nome="destinoFixo"
              rotulo="Endereço"
              erro={erros.destinoFixo}
              inputMode="url"
              placeholder="https://www.4hobby.com.br/..."
              disabled={!podeEditar}
              value={campos.destinoFixo}
              onChange={(e) => mudar("destinoFixo", e.target.value)}
            />
          </div>
        </div>

        {(erros.geral || erros.destinoQr) && (
          <p role="alert" className="mt-3 text-sm text-red-600">
            {erros.geral ?? erros.destinoQr}
          </p>
        )}
        <div className="mt-5 flex items-center justify-end gap-3">
          {salvo && (
            <span className="inline-flex items-center gap-1 text-sm text-emerald-700">
              <CheckCircle2 size={15} /> Salvo
            </span>
          )}
          <button
            type="submit"
            disabled={!podeEditar || pendente}
            title={podeEditar ? undefined : "Sem permissão para editar"}
            className="inline-flex items-center gap-1.5 rounded border border-borda px-4 py-2 text-sm font-medium hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pendente && <Loader2 size={14} className="animate-spin" />}
            Salvar
          </button>
        </div>
      </Card>
    </form>
  );
}
