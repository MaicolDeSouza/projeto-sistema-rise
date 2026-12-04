"use client";

import { FaixaDaProposta } from "@/components/anuncios/PropostaDoAnuncio";
import { propsDoFundo } from "@/lib/fundoDaJanela";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowLeft, Copy, ExternalLink, Loader, Trash2, X } from "lucide-react";

import { abrirAnuncioML, relerAnuncioNoMLAcao, enviarMudancasMLAcao, lerCategoriaML, marcarCatalogoVistoMLAcao, publicarAnuncioMLAcao, salvarAnuncioML, salvarPresoMLAcao, salvarPublicadoMLAcao } from "@/app/canais-de-venda/mercado-livre/acoes";
import { etapasDoPopupDoPublicar } from "@/lib/canaisDeVenda/ml/etapas";
import { BarraDeAbas, Painel } from "@/components/cadastros/Abas";
import AcoesDoFimDoEnvio from "@/components/anuncios/li/AcoesDoFimDoEnvio";
import AndamentoDoEnvio from "@/components/produtos/AndamentoDoEnvio";
import { etapasComOResultado, etapasIniciais, lerAndamentoNoServidor, mesclarEtapas } from "@/lib/andamentoDoEnvio";
import { etapasDoEnvioML } from "@/lib/canaisDeVenda/ml/etapasDoEnvio";
import { NOMES_DAS_PARTES, textoDasPartes } from "@/lib/canaisDeVenda/ml/acompanhar";
import { divergenciasDoAnuncioML } from "@/lib/canaisDeVenda/ml/divergencias";
import { AGUARDANDO_BLING, AGUARDANDO_ESTOQUE, REUTILIZADO, STATUS_ML, linkDoAnuncioML, linkDoPainelML, reutilizadoPendente } from "@/lib/canaisDeVenda/ml/rotulos";
import { ABAS_ML, validarRascunhoML } from "@/lib/canaisDeVenda/ml/validacao";
import { FORMATO_DA_DESCRICAO } from "@/lib/canaisDeVenda/ml/descricao";
import { unidadesDoAnuncio } from "@/lib/canaisDeVenda/ml/kitsNaDescricao";
import AbaDescricao from "./AbaDescricao";
import AbaDivergenciasML from "./AbaDivergenciasML";
import AbaEnvio from "./AbaEnvio";
import AbaFichaTecnica from "./AbaFichaTecnica";
import AbaGeral from "./AbaGeral";
import AbaImagens from "./AbaImagens";
import AbaPrecoEstoque from "./AbaPrecoEstoque";
import AbaCatalogo from "./AbaCatalogo";
import AbaStatus from "./AbaStatus";
import JanelaExcluirAnuncioML from "./JanelaExcluirAnuncioML";
import JanelaPublicarML from "./JanelaPublicarML";

// Uma aba por id de `ABAS_ML`: aba nova na validacao pede o componente aqui.
const ABAS_PRONTAS = {
  geral: AbaGeral,
  preco: AbaPrecoEstoque,
  catalogo: AbaCatalogo,
  imagens: AbaImagens,
  descricao: AbaDescricao,
  ficha: AbaFichaTecnica,
  envio: AbaEnvio,
  status: AbaStatus,
};

const CLASSE_DA_MENSAGEM = {
  erro: "border-red-200 bg-red-50 text-red-800",
  ok: "border-emerald-200 bg-emerald-50 text-emerald-800",
  aviso: "border-amber-200 bg-amber-50 text-amber-800",
};

/// Os botoes do rodape (abrir no painel, no ML, clonar): o mesmo desenho dos "Abrir no painel da LI" e "Abrir no site".
const CLASSE_DO_BOTAO = "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-borda px-3.5 py-2 font-medium text-acento hover:bg-fundo";
// A rota que devolve o andamento do "Enviar ao ML" que o servidor esta fazendo (`lib/canaisDeVenda/ml/progresso.js`).
const ROTA_DO_ANDAMENTO = "/api/mercado-livre/progresso";
// Os dois botoes de link do fim do popup, com os nomes do Mercado Livre (o componente e o da LI).
const TEXTOS_DO_FIM = {
  painel: { titulo: "Abrir painel do ML", subtitulo: "conferir o anúncio no painel", dica: "Abre o anúncio no painel de vendas do Mercado Livre, em outra aba" },
  site: { titulo: "Abrir anúncio no ML", subtitulo: "ver como o cliente vê", dica: "Abre a página do anúncio no Mercado Livre, em outra aba" },
};
// O selo do kit no topo da janela: "Kit de 2 unidades" quando e o proprio produto base repetido; no kit misto, "Kit com N
// peças" pela soma das quantidades da composicao.
function seloDoKit(rascunho) {
  const unidades = unidadesDoAnuncio(rascunho);
  if (unidades) return `Kit de ${unidades} ${unidades === 1 ? "unidade" : "unidades"}`;
  const pecas = (rascunho.composicao?.itens ?? []).reduce((soma, item) => soma + (Number(item.quantidade) || 0), 0);
  return `Kit com ${pecas} ${pecas === 1 ? "peça" : "peças"}`;
}

// A acao principal do rodape (Publicar, Enviar ao ML), no tamanho do "Sincronizar com a LI".
const CLASSE_DA_ACAO = "inline-flex items-center gap-2 rounded-md bg-acento px-5 py-2.5 text-base font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";
// Depois de publicado, so estas abas se editam (pedido do dono em 24/10/2026): o preco, os concorrentes e o ranking (aba
// Catalogo desde 26/10/2026) e a ficha tecnica. O resto (titulo, categoria, tipo, envio) fica como foi publicado.
// Desde 28/10/2026 tambem Caracteristicas (so o prazo: titulo, tipo, categoria e composicao travam dentro dela, a AbaGeral),
// Imagens (kit: as fotos; simples: a ordem) e Descricao (kit), o que o ML aceita trocar num anuncio ja publicado.
const ABAS_DO_PUBLICADO = new Set(["preco", "catalogo", "ficha", "geral", "imagens", "descricao"]);
// Abas so de leitura (26/10/2026): nunca travam, nem no publicado (os links e o "Validar no ML" tem que funcionar).
const ABAS_DE_LEITURA = new Set(["status"]);

const CATEGORIA_ML = /^MLB\d+$/;
// Espera o dono parar de digitar o codigo: cada tecla seria uma leitura no ML.
const ESPERA_DA_CATEGORIA_MS = 400;

/**
 * Editor de um anuncio do Mercado Livre: a casca (abas, Salvar, Publicar) e o estado que as abas
 * compartilham. Montado pela pagina (`modo="pagina"`, rodape fixo na base da tela) e pela janela
 * da lista de Produtos (`modo="janela"`, que ele mesmo desenha, com Esc e confirmacao de saida).
 *
 * O estado e todo controlado, sem `<form>`: cada aba le `rascunho` e `contexto` e escreve por
 * `alterar` e `setContexto`. Todas as abas ficam montadas e so escondidas (`Painel`).
 *
 * - `anuncioId`: `null` num anuncio novo. Depois do primeiro Salvar o editor guarda o id que a
 *   acao devolveu, e os proximos Salvar atualizam o mesmo anuncio.
 * - `aoSalvar(id)`: quem monta decide o que fazer (a pagina navega, a janela volta a lista).
 * - `aoFechar()`: so no modo janela.
 * - O estado nasce das props e nao as acompanha: quem monta troca o `key` ao abrir outro anuncio.
 *
 * Cada aba recebe `{ rascunho, contexto, alterar, setContexto, problemas, irPara, anuncioId }`.
 * `alterar(parcial)` mescla raso; `parcial` pode ser uma funcao `(atual) => parcial`, para quem
 * decide depois de esperar o servidor e nao pode desfazer o que foi digitado nesse meio tempo.
 * `problemas` ja vem filtrado pela aba. So a Previa recebe tambem `todosProblemas`, a lista
 * inteira da validacao (ela mostra as de todas as abas).
 */
/// Sem `acessos` o editor e o de sempre, sem restricao. O calculo de verdade e `acessosDoEditorML`
/// (src/lib/acessos/projecoes.js), feito no servidor (paginas e acoes de abrir).
const ACESSO_TOTAL_ML = { editar: true, publicar: true, custos: true, concorrentes: true };
const MOTIVO_DA_LEITURA = "Seu acesso a este canal é de leitura.";

export default function EditorAnuncioML({
  anuncioId,
  rascunhoInicial,
  contextoInicial,
  status,
  publicacaoInicial = null,
  modo = "pagina",
  aoSalvar,
  aoFechar,
  // Clonar (22/10/2026): na pagina e um link para `/novo?clonar=`; na janela, `aoClonar(id)` abre o clone nela mesma.
  aoClonar,
  acessos = ACESSO_TOTAL_ML,
  // Botoes a mais no rodape, a esquerda, vindos de quem abre o editor (a janela da lista poe o "Não anunciar no ML").
  extraNoRodape = null,
  // Depois de excluir ou encerrar (28/10/2026): a janela da lista recarrega os anuncios do produto; sem ele, fecha.
  aoExcluido,
  // Aviso ja na abertura (08/11/2026, a variante criada sem categoria ou sem custo): `{ tipo, texto }`, como os da tela.
  mensagemInicial = null,
  // "Voltar" a lista de anuncios do produto (pedido do dono em 09/11/2026: "caso tenha mais de 1 anuncio criar botao de voltar,
  // que faz voltar ao pop de todos os anuncios. Caso tenha alguma alteracao perguntar se deseja salvar antes"). Sem ele, nao ha botao.
  aoVoltar = null,
}) {
  const [excluindo, setExcluindo] = useState(false);
  const [rascunho, setRascunho] = useState(rascunhoInicial);
  const [contexto, setContexto] = useState(contextoInicial);
  // Com divergencia no anuncio publicado, a aba Divergencias abre primeiro (como na Loja Integrada).
  const [aba, setAba] = useState(() =>
    divergenciasDoAnuncioML({ publicado: status === "PUBLICADO", publicacao: publicacaoInicial?.publicacao, mudancas: publicacaoInicial?.mudancas }).length > 0 ? "divergencias" : ABAS_ML[0].id,
  );
  const [mensagem, setMensagem] = useState(mensagemInicial);
  // `null` e "anuncio novo"; as acoes recusam `undefined` (prop esquecida) como "Pedido invalido.".
  const [idAtual, setIdAtual] = useState(anuncioId ?? null);
  // O que foi salvo por ultimo. "Alterado" e o rascunho ser outro objeto: assim, o dono que
  // continua digitando enquanto o Salvar espera o servidor segue com alteracao pendente.
  const [salvo, setSalvo] = useState(rascunhoInicial);
  const [confirmandoSaida, setConfirmandoSaida] = useState(false);
  // A publicacao (fase 3) muda o status e o anuncio no ML sem remontar o editor: o editor rele o
  // anuncio quando a janela do Publicar fecha depois de um envio.
  const [statusAtual, setStatusAtual] = useState(status);
  const [infoDoML, setInfoDoML] = useState(publicacaoInicial ?? {});
  const [publicando, setPublicando] = useState(false);
  const [enviandoMudancas, iniciarEnvioDasMudancas] = useTransition();
  const [erroDasMudancas, setErroDasMudancas] = useState(null);
  // O popup de etapas do "Enviar ao ML" (`null` = fechado): `{ etapas, fim: null|"ok"|"falhou", resumo }`.
  const [andamento, setAndamento] = useState(null);
  const [salvando, iniciarSalvamento] = useTransition();
  // "Salvar antes de publicar/enviar?" (`null` = fechada).
  const [pergunta, setPergunta] = useState(null);
  // "Mover o vinculo do Bling?" do anuncio reaproveitado (08/11/2026): `{ de, codigo, itemId }` devolvido pelo envio.
  const [perguntaDoBling, setPerguntaDoBling] = useState(null);
  // Desde 09/11/2026 o Bling do reaproveitado muda para a Rise_ML sem pergunta (dono: "nao precisa perguntar se deseja mover
  // para bling"): o servidor nao devolve mais `pedeBling`. A caixa abaixo so aparece se um servidor antigo ainda pedir; os refs
  // seguram a resposta dela para o envio seguinte.
  const respondeuBling = useRef(false);
  // "Subir o preco tira o anuncio da promocao ... Enviar assim?" (Central de promocoes): o texto que o servidor devolveu
  // (`pedeConfirmacao`), ou `null` com a pergunta fechada. "Enviar assim" repete o envio com `confirmarPromocao`.
  const [perguntaDaPromocao, setPerguntaDaPromocao] = useState(null);
  const moverEscolhido = useRef(false);
  // Id do anuncio novo salvo antes do Publicar: o `aoSalvar` (troca de endereco) espera a janela do Publicar fechar.
  const trocaPendente = useRef(null);
  const [carregandoCategoria, iniciarLeituraDaCategoria] = useTransition();
  const caixaDaMensagem = useRef(null);
  const secaoDaJanela = useRef(null);
  // Numero da leitura de categoria mais nova: a resposta de uma leitura antiga e descartada.
  const leituraDaCategoria = useRef(0);
  const categoriaId = rascunho.categoriaId;

  // A categoria do ML (fase 2) vive no contexto, nao no rascunho: e lida de novo a cada codigo
  // novo (e ao abrir o anuncio) e da a validacao o limite do titulo, se e final e os atributos.
  useEffect(() => {
    const id = String(categoriaId ?? "").trim();
    const leitura = ++leituraDaCategoria.current;
    const espera = setTimeout(
      () => {
        if (!CATEGORIA_ML.test(id)) {
          setContexto((atual) => (atual.categoria === undefined && !atual.categoriaErro ? atual : { ...atual, categoria: undefined, categoriaErro: null }));
          return;
        }
        iniciarLeituraDaCategoria(async () => {
          let resultado;
          try {
            resultado = await lerCategoriaML(id);
          } catch {
            resultado = { ok: false, erro: "Não foi possível falar com o servidor." };
          }
          if (leitura !== leituraDaCategoria.current) return;
          setContexto((atual) => ({
            ...atual,
            categoria: resultado.ok ? resultado.categoria : undefined,
            categoriaErro: resultado.ok ? null : resultado.erro,
          }));
        });
      },
      CATEGORIA_ML.test(id) ? ESPERA_DA_CATEGORIA_MS : 0,
    );
    return () => clearTimeout(espera);
  }, [categoriaId]);

  const alterado = rascunho !== salvo;
  const janela = modo === "janela";
  // Publicado nao se edita aqui (o servidor recusa o Salvar): a tela nem finge que edita.
  const publicado = statusAtual === "PUBLICADO";
  const publicacao = infoDoML.publicacao ?? null;
  // Reaproveitado da conta e ainda nao revisado (dono, 09/11/2026): selo "Reutilizado" e o botao vira "Publicar" (o envio
  // que da certo carimba a revisao no servidor, `atualizar.js`).
  const reutilizado = publicado && reutilizadoPendente(publicacao);
  // Durante a publicacao, e depois que o item ja existe no ML (pausado), o rascunho nao muda mais:
  // so "Retomar publicacao" segue dali (o servidor tambem recusa o Salvar).
  const presoNaPublicacao = statusAtual === "PUBLICANDO" || Boolean(publicacao?.itemId);
  // O primeiro Salvar de um anuncio novo na pagina troca a URL e remonta o editor a partir do
  // banco: o que fosse digitado enquanto a acao do servidor roda se perderia, e o rodape diria
  // "Tudo salvo". Travar so esse caso mantem o resto do editor livre (a janela volta a lista).
  const travado = salvando && idAtual === null && modo === "pagina";
  // Tela em `ver` (Acessos): os paineis travam, mas as abas continuam navegaveis para ler.
  const somenteLeitura = !acessos.editar;
  const bloqueado = publicado || travado || presoNaPublicacao || somenteLeitura;
  // O publicado libera so as abas de ABAS_DO_PUBLICADO (preco e ficha); o resto continua travado.
  const editaPublicado = publicado && !somenteLeitura && !travado;
  // Publicacao parada depois de o item existir no ML (pedido do dono em 27/10/2026, Opcao 1): tudo o que o ML aceita trocar volta
  // a se editar, e o "Retomar" manda so o que mudou (`criadoCom.js`). So a aba Caracteristicas (titulo, categoria, tipo, prazo e
  // composicao, que ja foram com o item) continua travada.
  const editaPreso = !publicado && !somenteLeitura && statusAtual !== "PUBLICANDO" && Boolean(publicacao?.itemId);
  const travaDaAba = (id) =>
    !ABAS_DE_LEITURA.has(id) && bloqueado && !(editaPublicado && ABAS_DO_PUBLICADO.has(id)) && !editaPreso;
  const problemas = useMemo(() => validarRascunhoML(rascunho, contexto), [rascunho, contexto]);

  // O anuncio entrou, saiu, trocou ou esta num catalogo e o dono ainda nao conferiu (25/10/2026). So o "Marcar como
  // revisado" da aba Divergencias apaga o "!" (pedido do dono): abrir o anuncio nao basta.
  async function revisarCatalogo() {
    const resultado = await marcarCatalogoVistoMLAcao(idAtual);
    if (resultado?.ok) {
      setInfoDoML((atual) => {
        const estadoML = atual.publicacao?.estadoML;
        if (!estadoML?.catalogoAviso) return atual;
        return { ...atual, publicacao: { ...atual.publicacao, estadoML: { ...estadoML, catalogoAviso: { ...estadoML.catalogoAviso, visto: true } } } };
      });
    }
    return resultado;
  }

  // O erro aparece no topo: com o rodape fixo, o dono clica em Salvar com a pagina rolada.
  useEffect(() => {
    if (mensagem?.tipo === "erro") caixaDaMensagem.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [mensagem]);

  // No modo janela o foco entra no dialog ao abrir (sem prender o foco: so a entrada).
  useEffect(() => {
    if (janela) secaoDaJanela.current?.focus();
  }, [janela]);

  const pedirFechamento = useCallback(() => {
    if (salvando) return;
    if (alterado) setConfirmandoSaida(true);
    else aoFechar?.();
  }, [salvando, alterado, aoFechar]);

  useEffect(() => {
    if (!janela) return undefined;
    function aoTeclar(evento) {
      // Esc segurado repete o evento: sem ignorar, o aviso abriria e fecharia a cada repeticao.
      if (evento.key !== "Escape" || evento.repeat) return;
      // A janela do Publicar ouve o proprio Esc: aqui ele nao pode fechar o editor por baixo dela.
      if (publicando || andamento) return;
      if (pergunta) {
        setPergunta(null);
        return;
      }
      // Esc fecha so o aviso quando ele esta aberto, e nao a janela inteira por baixo.
      if (confirmandoSaida) setConfirmandoSaida(false);
      else pedirFechamento();
    }
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [janela, confirmandoSaida, pedirFechamento, publicando, andamento, pergunta]);

  function alterar(parcial) {
    setRascunho((atual) => ({ ...atual, ...(typeof parcial === "function" ? parcial(atual) : parcial) }));
    // "Rascunho salvo." deixa de ser verdade com a primeira tecla; o erro fica ate o proximo Salvar.
    setMensagem((atual) => (atual?.tipo === "ok" ? null : atual));
  }

  // Grava o rascunho (ou, no publicado, o preco e a ficha). O rodape nao tem mais o "Salvar" sozinho (26/10/2026, no
  // padrao da LI e do Bling): "Salvar e fechar", e o Publicar e o "Enviar mudancas" salvam antes. `adiarAoSalvar` guarda
  // a troca de endereco do anuncio novo (a pagina vai para /[id], a janela volta a lista) para depois: senao a janela do
  // Publicar, aberta logo apos salvar, sumiria com a remontagem.
  async function gravar({ adiarAoSalvar = false } = {}) {
    setMensagem(null);
    const enviado = rascunho;
    let resultado;
    try {
      resultado = publicado
        ? await salvarPublicadoMLAcao(idAtual, {
            preco: enviado.preco,
            atributos: enviado.atributos,
            prazoDisponibilidadeDias: enviado.prazoDisponibilidadeDias,
            imagens: enviado.imagens,
            fotosReordenadas: enviado.fotosReordenadas,
            descricao: enviado.descricao,
            descricaoEditada: enviado.descricaoEditada,
            atacado: enviado.atacado,
            descontoAdicional: enviado.descontoAdicional,
          })
        : editaPreso
          ? await salvarPresoMLAcao(idAtual, enviado)
          : await salvarAnuncioML(idAtual, enviado);
    } catch {
      // Excecao solta numa transicao iria ao error boundary e levaria o que foi digitado.
      resultado = { ok: false, erro: "Não foi possível falar com o servidor. O que está na tela continua aqui: tente salvar de novo." };
    }
    // Recusa (produto que deixou de ser Conferido, por exemplo): so o recado. Nada do estado muda.
    if (!resultado.ok) {
      setMensagem({ tipo: "erro", texto: resultado.erro });
      return resultado;
    }
    setSalvo(enviado);
    if (publicado) {
      // O id nao muda; a faixa "Enviar mudancas ao ML" e o "!" saem da releitura.
      await relerDoML();
      return resultado;
    }
    setIdAtual(resultado.id);
    if (adiarAoSalvar) trocaPendente.current = resultado.id;
    else aoSalvar?.(resultado.id);
    return resultado;
  }

  // Fecha a janela, ou volta a lista na pagina (o `aoFechar` do EditorNaPagina).
  function fechar() {
    trocaPendente.current = null;
    aoFechar?.();
  }

  // Volta a lista do produto; com alteracao nao salva, pergunta antes ("Salvar antes de voltar?").
  function voltar() {
    trocaPendente.current = null;
    aoVoltar?.();
  }
  function pedirVoltar() {
    if (salvando) return;
    if (alterado && !somenteLeitura) setPergunta("voltar");
    else voltar();
  }

  function salvarEFechar() {
    if (!alterado) return fechar();
    iniciarSalvamento(async () => {
      const resultado = await gravar({ adiarAoSalvar: true });
      if (resultado.ok) fechar();
    });
  }

  // Publicar e "Enviar mudancas" levam o anuncio SALVO: com alteracao na tela, SALVAM SOZINHOS e seguem (pedido do dono em
  // 27/10/2026: "ao clicar em publicar ja deve salvar as modificacoes de forma automatica"; ate ali perguntavam antes).
  // A criacao que ficou sem resposta do ML ("incerta") abre a janela de antes, com o "Criar de novo" (decisao do dono).
  function pedirPublicar() {
    if (publicacao?.incerta) setPublicando(true);
    else if (alterado || !idAtual) salvarEContinuar("publicar");
    else publicarComEtapas(idAtual);
  }
  function pedirEnvio() {
    if (alterado) salvarEContinuar("enviar");
    else enviarMudancas(moverEscolhido.current);
  }
  function salvarEContinuar(depois = pergunta) {
    setPergunta(null);
    iniciarSalvamento(async () => {
      const resultado = await gravar({ adiarAoSalvar: true });
      if (!resultado.ok) return;
      if (depois === "publicar") publicarComEtapas(resultado.id ?? idAtual);
      else if (depois === "voltar") voltar();
      else enviarMudancas(moverEscolhido.current);
    });
  }

  const bloqueantes = problemas.filter((problema) => problema.bloqueante).length;
  // A falta de blingId e as demais travas do anuncio sao bloqueantes da validacao; as travas do ML e do
  // Bling (ML_PUBLICACAO, BLING_ESCRITA) nao desabilitam o botao: a recusa do servidor aparece na janela.
  const retomando = Boolean(publicacao) && (presoNaPublicacao || statusAtual === "ERRO");
  const rotuloPublicar = publicacao?.etapaComErro === "kit_bling" ? "Verificar no Bling" : retomando ? "Retomar publicação" : "Publicar";
  // Sem o "Salve antes": o Publicar salva antes de abrir a janela (pergunta, como a LI).
  const motivosSemPublicar = !publicacao?.itemId && bloqueantes > 0 ? [`${bloqueantes} problema(s) bloqueante(s): veja a aba Status.`] : [];

  // Le de novo o status, o anuncio no ML e o que mudou no produto (depois do Publicar e do "Enviar mudancas ao ML").
  async function relerDoML(id = idAtual) {
    try {
      const relido = await abrirAnuncioML(id);
      if (!relido.ok) return;
      setStatusAtual(relido.status);
      setInfoDoML({ publicacao: relido.publicacao, idExterno: relido.idExterno, urlExterna: relido.urlExterna, mudancas: relido.mudancas });
    } catch {
      // A releitura falhou: o rodape e a faixa ficam como estavam ate o anuncio ser aberto de novo.
    }
  }

  // Ao abrir um anuncio publicado, rele ELE no ML (pedido do dono em 22/11/2026): as Divergencias vinham da ultima leitura do
  // worker (a cada 15 min) e mostravam o que o dono ja tinha corrigido. Uma vez por abertura; falha deixa a leitura gravada.
  const relidoAoAbrir = useRef(false);
  useEffect(() => {
    if (relidoAoAbrir.current || status !== "PUBLICADO" || !anuncioId) return;
    relidoAoAbrir.current = true;
    let vivo = true;
    relerAnuncioNoMLAcao(anuncioId)
      .then((relido) => {
        if (!vivo || !relido?.ok) return;
        setStatusAtual(relido.status);
        setInfoDoML({ publicacao: relido.publicacao, idExterno: relido.idExterno, urlExterna: relido.urlExterna, mudancas: relido.mudancas });
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [status, anuncioId]);

  // Fechou a janela do Publicar: se algo foi enviado, le de novo o status e o anuncio no ML.
  async function aoFecharPublicacao(houveEnvio) {
    setPublicando(false);
    // O anuncio novo salvo pelo Publicar: agora sim troca de endereco (a pagina remonta lendo do banco, ja atualizado).
    if (trocaPendente.current) {
      const id = trocaPendente.current;
      trocaPendente.current = null;
      aoSalvar?.(id);
      return;
    }
    if (!houveEnvio || !idAtual) return;
    await relerDoML();
  }

  // "Enviar mudancas ao ML" (spec 2026-10-24): so no anuncio publicado que ficou para tras do produto.
  const mudancas = publicado ? (infoDoML.mudancas ?? null) : null;
  const temMudancas = (mudancas?.partes?.length ?? 0) > 0;
  // A aba Divergencias (25/10/2026): os motivos do "!" do icone do ML, so no anuncio publicado e so quando ha algum.
  const divergencias = useMemo(() => divergenciasDoAnuncioML({ publicado, publicacao, mudancas }), [publicado, publicacao, mudancas]);
  const abas = useMemo(() => (divergencias.length > 0 ? [{ id: "divergencias", rotulo: `Divergências (${divergencias.length})` }, ...ABAS_ML] : ABAS_ML), [divergencias]);
  const abaVisivel = abas.some((item) => item.id === aba) ? aba : ABAS_ML[0].id;
  /**
   * "Enviar ao ML" com o popup de etapas (pedido do dono em 26/10/2026, igual ao da LI): o envio marca cada etapa no servidor
   * e a tela le pela rota (uma Server Action esperaria o envio acabar). So vale o andamento de numero maior que o de antes de
   * enviar. O fim vem depois da releitura do anuncio ("Conferir o resultado no ML"): o Fechar nao aparece com a tela velha.
   */
  function enviarMudancas(moverBling = false, confirmarPromocao = false) {
    setErroDasMudancas(null);
    // O titulo so no anuncio reaproveitado (a impressao tem a chave) e o atacado so no que ja tem a base dele; o Bling so
    // com o vinculo ainda por mover.
    const etapas = etapasDoEnvioML({
      comTitulo: Boolean(publicacao?.enviado) && Object.hasOwn(publicacao.enviado, "titulo"),
      comAtacado: Boolean(publicacao?.enviado) && Object.hasOwn(publicacao.enviado, "atacado"),
      comBling: Boolean(publicacao?.reaproveitado) && !publicacao.reaproveitado.blingMovidoEm,
      // O Publicar do reutilizado manda tambem os dados fiscais e o estoque (09/11/2026).
      comReutilizado: reutilizado,
    });
    setAndamento({ etapas: etapasIniciais(etapas), fim: null, resumo: null, aviso: null });
    iniciarEnvioDasMudancas(async () => {
      const numeroDeAntes = (await lerAndamentoNoServidor(ROTA_DO_ANDAMENTO, idAtual))?.numero ?? 0;
      const relogio = setInterval(async () => {
        const lido = await lerAndamentoNoServidor(ROTA_DO_ANDAMENTO, idAtual);
        if (!lido || lido.numero <= numeroDeAntes || lido.terminou) return;
        setAndamento((atual) => (atual && !atual.fim ? { ...atual, etapas: mesclarEtapas(atual.etapas, lido.etapas) } : atual));
      }, 400);
      let resultado;
      try {
        resultado = await enviarMudancasMLAcao(idAtual, { moverBling: moverBling === true, confirmarPromocao: confirmarPromocao === true });
      } catch {
        resultado = { ok: false, erro: "Não foi possível falar com o servidor." };
      } finally {
        clearInterval(relogio);
      }
      // Nada foi escrito no ML: o popup de etapas fecha e a pergunta abre no lugar dele.
      if (resultado?.pedeConfirmacao) {
        setAndamento(null);
        setPerguntaDaPromocao(resultado.pedeConfirmacao);
        return;
      }
      const final = await lerAndamentoNoServidor(ROTA_DO_ANDAMENTO, idAtual);
      setAndamento((atual) => {
        if (!atual) return atual;
        const base = final && final.numero > numeroDeAntes ? mesclarEtapas(atual.etapas, final.etapas) : atual.etapas;
        const etapas = etapasComOResultado(base, resultado);
        return { ...atual, etapas: resultado?.ok ? etapas.map((etapa) => (etapa.id === "conferir" ? { ...etapa, estado: "andando" } : etapa)) : etapas };
      });
      if (!resultado?.ok) setErroDasMudancas(resultado?.parte ? `${NOMES_DAS_PARTES[resultado.parte]}: ${resultado.erro}` : (resultado?.erro ?? "Não foi possível enviar."));
      await relerDoML();
      setAndamento((atual) =>
        atual
          ? {
              ...atual,
              etapas: resultado?.ok ? atual.etapas.map((etapa) => (etapa.id === "conferir" ? { ...etapa, estado: "feito" } : etapa)) : atual.etapas,
              fim: resultado?.ok ? "ok" : "falhou",
              aviso: resultado?.ok && resultado.avisos?.length ? resultado.avisos.join(" ") : null,
              // Sem o resumo "Enviado ao Mercado Livre:" (pedido do dono em 09/11/2026: "Não precisa mostrar essa parte"): as
              // etapas ja dizem o que foi, e com o envio de tudo a lista repetia quase todas.
              resumo: null,
            }
          : atual,
      );
      // O anuncio reaproveitado pede, uma vez, o OK para o vinculo do Bling sair da loja antiga (definicao do dono: por anuncio).
      if (resultado?.ok && resultado.pedeBling && !respondeuBling.current) setPerguntaDoBling(resultado.pedeBling);
    });
  }

  /**
   * "Publicar" com o popup de etapas (pedido do dono em 27/10/2026: "igual a LI, onde vao mostrando as etapas"; antes a tela
   * congelava e so no fim mostrava tudo concluido). Mesmo molde do "Enviar ao ML": o servidor marca cada etapa
   * (`publicar.js` -> `progresso.js`) e a tela le pela rota. `id` vem de quem chama: logo depois do Salvar de um anuncio novo,
   * o `idAtual` deste render ainda e o de antes.
   */
  function publicarComEtapas(id) {
    const kit = Boolean(rascunho.composicao);
    setAndamento({ tipo: "publicar", etapas: etapasIniciais([...etapasDoPopupDoPublicar({ kit, retomando: Boolean(publicacao?.itemId) }), { id: "conferir", rotulo: "Conferir o resultado no ML" }]), fim: null, resumo: null });
    iniciarEnvioDasMudancas(async () => {
      const numeroDeAntes = (await lerAndamentoNoServidor(ROTA_DO_ANDAMENTO, id))?.numero ?? 0;
      const relogio = setInterval(async () => {
        const lido = await lerAndamentoNoServidor(ROTA_DO_ANDAMENTO, id);
        if (!lido || lido.numero <= numeroDeAntes || lido.terminou) return;
        setAndamento((atual) => (atual && !atual.fim ? { ...atual, etapas: mesclarEtapas(atual.etapas, lido.etapas) } : atual));
      }, 400);
      let resultado;
      try {
        resultado = await publicarAnuncioMLAcao(id, {});
      } catch {
        resultado = { ok: false, erro: "Não foi possível falar com o servidor. Abra o anúncio de novo e confira a situação antes de tentar outra vez." };
      } finally {
        clearInterval(relogio);
      }
      const final = await lerAndamentoNoServidor(ROTA_DO_ANDAMENTO, id);
      setAndamento((atual) => {
        if (!atual) return atual;
        const base = final && final.numero > numeroDeAntes ? mesclarEtapas(atual.etapas, final.etapas) : atual.etapas;
        const etapas = etapasComOResultado(base, resultado);
        return { ...atual, etapas: resultado?.ok ? etapas.map((etapa) => (etapa.id === "conferir" ? { ...etapa, estado: "andando" } : etapa)) : etapas };
      });
      await relerDoML(id);
      setAndamento((atual) =>
        atual
          ? {
              ...atual,
              etapas: resultado?.ok ? atual.etapas.map((etapa) => (etapa.id === "conferir" ? { ...etapa, estado: "feito" } : etapa)) : atual.etapas,
              fim: resultado?.ok ? "ok" : "falhou",
              // Os avisos do validador ("User has not mode me1"...) nao pedem acao: o fim fica so com o recado e os botoes.
              resumo: resultado?.ok ? { titulo: "Anúncio publicado e ativo no Mercado Livre.", linhas: [] } : null,
              // O atacado que nao foi pede acao (pedido do dono em 09/11/2026: "apresenta falha e me fala para fazer
              // manualmente"): a etapa fica em vermelho e o recado ambar diz o caminho a mao.
              aviso: resultado?.ok ? (resultado.avisoDoAtacado ?? null) : null,
              // Criacao sem resposta do ML: o "Voltar a janela" abre a janela de antes, com o "Criar de novo".
              incerta: Boolean(resultado?.incerta),
            }
          : atual,
      );
    });
  }

  // O reaproveitado ainda nao revisado publica (o mesmo envio, que carimba a revisao); o resto sincroniza.
  const rotuloDoEnvio = reutilizado ? (enviandoMudancas ? "Publicando..." : "Publicar") : enviandoMudancas ? "Sincronizando..." : "Sincronizar com o ML";
  const tituloDoEnvio = reutilizado
    ? "Manda ao Mercado Livre o que tem \"!\" e marca o anúncio como publicado"
    : temMudancas
      ? `Manda ao Mercado Livre o que mudou: ${textoDasPartes(mudancas.partes)}`
      : "Confere o anúncio com o produto e manda ao Mercado Livre o que mudou";
  // O mesmo botao na faixa das mudancas e na aba Divergencias.
  const botaoDeEnviar = (temMudancas || reutilizado) && (
    <button
      type="button"
      onClick={pedirEnvio}
      disabled={enviandoMudancas || salvando || !acessos.publicar}
      title={!acessos.publicar ? "Seu acesso não permite enviar ao Mercado Livre." : tituloDoEnvio}
      className="inline-flex items-center gap-1.5 rounded bg-acento px-3 py-1.5 text-sm font-medium text-white transition-opacity duration-150 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {enviandoMudancas && <Loader size={14} className="animate-spin" />}
      {rotuloDoEnvio}
    </button>
  );

  // "Validar no ML" (Previa) valida o anuncio GRAVADO: so com ele salvo e sem alteracao pendente.
  const podeValidar = Boolean(idAtual) && !alterado && !bloqueado;
  // Ja no ML (publicado ou parado depois de criado): titulo, tipo, categoria e composicao travam na aba Caracteristicas.
  const jaNoML = publicado || Boolean(publicacao?.itemId);
  const propsDasAbas = { rascunho, contexto, alterar, setContexto, irPara: setAba, anuncioId: idAtual, carregandoCategoria, podeValidar, acessos, jaNoML };
  const rotuloDoStatus =
    statusAtual === "PUBLICANDO" && publicacao?.etapaComErro === "kit_bling"
      ? AGUARDANDO_BLING
      : reutilizado
        ? REUTILIZADO
        : statusAtual === "PUBLICADO" && publicacao?.aguardandoEstoque
          ? AGUARDANDO_ESTOQUE
          : (STATUS_ML[statusAtual] ?? (idAtual ? STATUS_ML.RASCUNHO : { rotulo: "Novo", tom: "neutro" }));

  const aviso = mensagem && (
    <div
      ref={caixaDaMensagem}
      role={mensagem.tipo === "erro" ? "alert" : "status"}
      className={`rounded border px-3 py-2 text-sm ${CLASSE_DA_MENSAGEM[mensagem.tipo]}`}
    >
      {mensagem.texto}
    </div>
  );

  // `inert` tira foco, clique e teclado dos paineis (os campos continuam montados). A BARRA de abas fica livre no anuncio
  // publicado ou parado na publicacao (pedido do dono em 24/10/2026: ele quer olhar as outras abas); so trava durante o
  // primeiro Salvar de um anuncio novo, quando a tela vai trocar de endereco.
  const barra = (
    <div inert={travado}>
      <BarraDeAbas
        abas={abas}
        aba={abaVisivel}
        aoMudar={setAba}
        comErro={(id) => id === "divergencias" || problemas.some((problema) => problema.aba === id && problema.bloqueante)}
      />
    </div>
  );

  const paineis = (
    <div aria-busy={travado}>
      {divergencias.length > 0 && (
        <Painel id="divergencias" aba={abaVisivel}>
          <AbaDivergenciasML
            itens={divergencias}
            linkDoPainel={linkDoPainelML(infoDoML.idExterno)}
            enviar={botaoDeEnviar}
            revisarCatalogo={acessos.editar ? revisarCatalogo : null}
          />
        </Painel>
      )}
      {ABAS_ML.map(({ id }) => {
        const Aba = ABAS_PRONTAS[id];
        const trava = travaDaAba(id);
        return (
          <Painel key={id} id={id} aba={abaVisivel}>
            <div inert={trava} className={trava && !somenteLeitura ? "opacity-70" : undefined}>
            <Aba
              {...propsDasAbas}
              problemas={problemas.filter((problema) => problema.aba === id)}
              {...(id === "status"
                ? { todosProblemas: problemas, situacao: { statusAtual, rotuloDoStatus, publicacao, idExterno: infoDoML.idExterno, urlExterna: infoDoML.urlExterna } }
                : {})}
              {...(id === "catalogo" ? { visivel: abaVisivel === "catalogo", idExterno: infoDoML.idExterno ?? null } : {})}
              {...(id === "ficha" ? { completarPelaDescricao: !bloqueado } : {})}
              {...(id === "descricao" ? { formatoAntigo: publicado && publicacao?.enviado?.formato !== FORMATO_DA_DESCRICAO } : {})}
              {...(id === "preco" ? { precoDaLojaEnviado: publicacao?.enviado?.precoDaLoja ?? null, mudancas } : {})}
            />
            </div>
          </Painel>
        );
      })}
    </div>
  );

  const linkDoPainel = linkDoPainelML(infoDoML.idExterno);
  const linkDoAnuncio = linkDoAnuncioML(infoDoML.idExterno, infoDoML.urlExterna);

  const rodape = (
    // No padrao do rodape da LI e da janela do Bling (pedido do dono em 26/10/2026: "essas informacoes devem sair"): links
    // a esquerda, "Salvar e fechar" e a acao principal a direita. Status, estado e catalogo moram na aba Status.
    <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3 text-sm">
        {alterado && <span className="text-xs text-amber-700">Alterações não salvas</span>}
        {somenteLeitura && <span className="text-xs text-suave">{MOTIVO_DA_LEITURA}</span>}
        {/* O anuncio no painel do vendedor e no site do ML, em outra aba: so depois de o anuncio existir no ML. */}
        {linkDoPainel && (
          <a href={linkDoPainel} target="_blank" rel="noreferrer" title={`Abre ${infoDoML.idExterno} na lista de anúncios do painel do Mercado Livre`} className={CLASSE_DO_BOTAO}>
            Abrir no painel do ML <ExternalLink size={14} />
          </a>
        )}
        {linkDoAnuncio && (
          <a href={linkDoAnuncio} target="_blank" rel="noreferrer" title={`Abre a página do anúncio ${infoDoML.idExterno} no Mercado Livre`} className={CLASSE_DO_BOTAO}>
            Abrir no ML <ExternalLink size={14} />
          </a>
        )}
        {idAtual && acessos.editar && !travado && (
          modo === "pagina" ? (
            <Link href={`/canais-de-venda/mercado-livre/novo?clonar=${idAtual}`} className={CLASSE_DO_BOTAO} title="Abre um anúncio novo igual a este, do mesmo produto">
              <Copy size={14} /> Clonar anúncio
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => aoClonar?.(idAtual)}
              disabled={alterado || salvando}
              title={alterado ? "Salve as alterações antes de clonar." : "Abre um anúncio novo igual a este, do mesmo produto"}
              className={`${CLASSE_DO_BOTAO} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              <Copy size={14} /> Clonar anúncio
            </button>
          )
        )}
        {extraNoRodape}
        {/* O destrutivo por ultimo, sempre com o popup que lista o anuncio (padrao visual, regra 9). */}
        {idAtual && acessos.editar && (
          <button
            type="button"
            onClick={() => setExcluindo(true)}
            disabled={alterado || salvando || enviandoMudancas}
            title={alterado ? "Salve ou desfaça as alterações antes de excluir." : "Sem vendas, exclui do Mercado Livre, do Bling e do Rise; com vendas, encerra no ML e mantém no Rise como Encerrado"}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-red-200 px-3.5 py-2 font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 size={14} /> Excluir anúncio
          </button>
        )}
      </div>
      <div className="flex items-center gap-2">
        {/* "Voltar" a lista dos anuncios do produto (09/11/2026): so na janela aberta pela lista com mais de um anuncio. */}
        {aoVoltar && (
          <button
            type="button"
            onClick={pedirVoltar}
            disabled={salvando || enviandoMudancas}
            title="Volta à lista de anúncios deste produto"
            className="inline-flex items-center gap-2 rounded-md border border-borda px-4 py-2.5 text-base hover:bg-fundo disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ArrowLeft size={16} /> Voltar
          </button>
        )}
        {/* Sem permissao de editar nao ha o que salvar: o botao e so "Fechar" (na pagina, volta a lista). */}
        <button
          type="button"
          onClick={somenteLeitura || (publicado && !editaPublicado) ? fechar : salvarEFechar}
          disabled={salvando || enviandoMudancas}
          className="inline-flex items-center gap-2 rounded-md border border-borda px-5 py-2.5 text-base hover:bg-fundo disabled:cursor-not-allowed disabled:opacity-50"
        >
          {salvando && <Loader size={16} className="animate-spin" />}
          {somenteLeitura || (publicado && !editaPublicado) ? "Fechar" : salvando ? "Salvando..." : "Salvar e fechar"}
        </button>
        {!publicado && acessos.publicar && (
          <button
            type="button"
            onClick={pedirPublicar}
            disabled={salvando || motivosSemPublicar.length > 0}
            title={motivosSemPublicar.join(" ") || undefined}
            className={CLASSE_DA_ACAO}
          >
            {rotuloPublicar}
          </button>
        )}
        {publicado && acessos.publicar && (
          <button
            type="button"
            onClick={pedirEnvio}
            // Sempre ativo no publicado, como o "Sincronizar com a LI" (pedido do dono em 26/10/2026): abre o popup de etapas
            // mesmo sem mudanca, que termina em "Nada a enviar" (antes o botao ficava cinza e o popup nunca aparecia).
            disabled={salvando || enviandoMudancas}
            title={tituloDoEnvio}
            className={CLASSE_DA_ACAO}
          >
            {enviandoMudancas && <Loader size={16} className="animate-spin" />}
            {rotuloDoEnvio}
          </button>
        )}
      </div>
    </div>
  );

  // A ultima falha da publicacao, no topo: o dono abre o anuncio e ve por que ele parou.
  const faixaDaPublicacao = !publicado && publicacao?.erro && (
    <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
      <span className="font-semibold">Publicação parada: </span>
      {publicacao.erro}
    </div>
  );

  const faixaDaProposta = !publicado && contexto.proposta && (
    <FaixaDaProposta proposta={contexto.proposta} oQueFazer="Revise os campos marcados e publique; o P some no Publicar." />
  );

  const janelaDeExcluir = excluindo && idAtual && (
    <JanelaExcluirAnuncioML
      anuncioId={idAtual}
      aoFechar={() => setExcluindo(false)}
      aoConcluir={(resultado) => {
        setExcluindo(false);
        if (aoExcluido) aoExcluido(resultado);
        else aoFechar?.();
      }}
    />
  );

  const janelaDoPublicar = publicando && idAtual && (
    <JanelaPublicarML anuncioId={idAtual} rotuloDoBotao={rotuloPublicar} aoFechar={aoFecharPublicacao} />
  );

  // O produto mudou depois de publicar: uma linha, uma acao (a regra do padrao visual: aviso so do que pede acao).
  const faixaDasMudancas = (temMudancas || reutilizado) && (
    <div role="status" className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          {reutilizado
            ? "Reutilizado da conta: revise e clique em Publicar."
            : mudancas.naoConferido
              ? "Ainda não conferido com o produto."
              : `Mudou depois de publicar, falta enviar ao ML: ${textoDasPartes(mudancas.partes)}.`}
        </span>
        {botaoDeEnviar}
      </div>
      {erroDasMudancas && (
        <p role="alert" className="mt-1 text-red-700">
          {erroDasMudancas}
        </p>
      )}
    </div>
  );

  // O popup de etapas do "Enviar ao ML": deu certo, os botoes do painel, do anuncio e o Fechar, que fecha o popup E o editor;
  // falhou, "Voltar a janela" fecha so o popup, com o erro a vista na faixa.
  const fecharTudo = () => {
    setAndamento(null);
    fechar();
  };
  const popupDasMudancas = andamento && (
    <AndamentoDoEnvio
      canal="ml"
      larga
      tipo={andamento.tipo ?? "sincronizar"}
      sku={infoDoML.idExterno ?? contexto.produtos[rascunho.produtoId]?.sku ?? ""}
      etapas={andamento.etapas}
      fim={andamento.fim}
      resumo={andamento.resumo}
      aviso={andamento.aviso ?? null}
      aoFechar={fecharTudo}
      aoVoltar={() => {
        const era = andamento;
        setAndamento(null);
        // Publicar que falhou: a criacao incerta abre a janela do "Criar de novo"; o anuncio novo troca de endereco agora.
        if (era?.tipo === "publicar") {
          if (era.incerta) setPublicando(true);
          else aoFecharPublicacao(false);
        }
      }}
      acoesDoFim={<AcoesDoFimDoEnvio linkDoPainel={linkDoPainel} linkDoSite={linkDoAnuncio} aoFechar={fecharTudo} textos={TEXTOS_DO_FIM} />}
    />
  );

  // "Salvar antes de publicar/enviar?" (como a LI): o envio leva o anuncio salvo.
  const caixaDePergunta = pergunta && (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4 text-left font-normal normal-case" {...propsDoFundo(() => setPergunta(null))}>
      <section role="alertdialog" aria-modal="true" aria-labelledby="ml-pergunta-titulo" className="w-full max-w-md rounded-lg border border-borda bg-superficie p-4 shadow-2xl">
        <p id="ml-pergunta-titulo" className="text-sm font-semibold">
          Salvar antes de {pergunta === "publicar" ? "publicar" : pergunta === "voltar" ? "voltar" : "enviar"}?
        </p>
        <p className="mt-1 text-sm text-suave">
          {pergunta === "voltar"
            ? "As alterações deste anúncio ainda não foram salvas."
            : `${pergunta === "publicar" ? "A publicação" : "O envio"} leva o anúncio salvo. As alterações da tela precisam ser salvas antes.`}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" autoFocus onClick={() => setPergunta(null)} className="rounded border border-borda px-3 py-1.5 text-sm hover:bg-fundo">
            Cancelar
          </button>
          <button type="button" onClick={() => salvarEContinuar()} className="rounded bg-acento px-3 py-1.5 text-sm font-medium text-white hover:opacity-90">
            {pergunta === "publicar" ? "Salvar e publicar" : pergunta === "voltar" ? "Salvar e voltar" : "Salvar e enviar"}
          </button>
          {/* O destrutivo por ultimo (padrao visual, regra 9): volta e perde o que foi digitado. */}
          {pergunta === "voltar" && (
            <button
              type="button"
              onClick={() => {
                setPergunta(null);
                voltar();
              }}
              className="rounded border border-red-200 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50"
            >
              Voltar sem salvar
            </button>
          )}
        </div>
      </section>
    </div>
  );

  // "Mover o vinculo do Bling?" (08/11/2026): por cima do popup de etapas; Mover chama o envio de novo so com essa etapa.
  const caixaDoBling = perguntaDoBling && (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/50 p-4 text-left font-normal normal-case" {...propsDoFundo(() => setPerguntaDoBling(null))}>
      <section role="alertdialog" aria-modal="true" aria-labelledby="ml-bling-titulo" className="w-full max-w-md rounded-lg border border-borda bg-superficie p-4 shadow-2xl">
        <p id="ml-bling-titulo" className="text-sm font-semibold">
          Mover o vínculo do Bling?
        </p>
        <p className="mt-1 text-sm text-suave">
          {perguntaDoBling.antes
            ? `O anúncio ${perguntaDoBling.itemId} sai da loja antiga do ML no Bling e entra na Rise_ML, junto com o envio.`
            : perguntaDoBling.de === "ML_4h"
              ? `O anúncio ${perguntaDoBling.itemId} sai da loja ML_4h e entra na Rise_ML.`
              : `O anúncio ${perguntaDoBling.itemId} entra na loja Rise_ML do Bling.`}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => {
              const antes = perguntaDoBling.antes;
              setPerguntaDoBling(null);
              // Antes do envio, "Agora nao" segue com o envio sem mover; depois dele, so fecha.
              if (antes) {
                respondeuBling.current = true;
                moverEscolhido.current = false;
                pedirEnvio();
              }
            }}
            className="rounded border border-borda px-3 py-1.5 text-sm hover:bg-fundo"
          >
            Agora não
          </button>
          <button
            type="button"
            onClick={() => {
              const antes = perguntaDoBling.antes;
              setPerguntaDoBling(null);
              respondeuBling.current = true;
              moverEscolhido.current = true;
              if (antes) pedirEnvio();
              else enviarMudancas(true);
            }}
            className="rounded bg-acento px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
          >
            Mover
          </button>
        </div>
      </section>
    </div>
  );

  // "Subir o preco tira o anuncio da promocao": pergunta antes de o envio escrever; Cancelar fecha sem enviar nada.
  const caixaDaPromocao = perguntaDaPromocao && (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/50 p-4 text-left font-normal normal-case" {...propsDoFundo(() => setPerguntaDaPromocao(null))}>
      <section role="alertdialog" aria-modal="true" aria-labelledby="ml-promocao-titulo" className="w-full max-w-md rounded-lg border border-borda bg-superficie p-4 shadow-2xl">
        <p id="ml-promocao-titulo" className="text-sm font-semibold">
          {perguntaDaPromocao}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" autoFocus onClick={() => setPerguntaDaPromocao(null)} className="rounded border border-borda px-3 py-1.5 text-sm hover:bg-fundo">
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => {
              setPerguntaDaPromocao(null);
              enviarMudancas(moverEscolhido.current, true);
            }}
            className="rounded bg-acento px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
          >
            Enviar assim
          </button>
        </div>
      </section>
    </div>
  );

  if (!janela) {
    return (
      <div className="space-y-4">
        {aviso}
        {faixaDaProposta}
        {faixaDaPublicacao}
        {faixaDasMudancas}
        <div className="rounded-lg border border-borda bg-superficie">
          {barra}
          <div className="p-5">{paineis}</div>
        </div>
        {/* Fixo na base da tela: o Salvar fica ao alcance em qualquer aba, por mais que ela role. */}
        <div className="sticky bottom-0 z-10 rounded-lg border border-borda bg-superficie shadow-lg">{rodape}</div>
        {janelaDoPublicar}
        {janelaDeExcluir}
        {popupDasMudancas}
        {caixaDePergunta}
        {caixaDoBling}
        {caixaDaPromocao}
      </div>
    );
  }

  const principal = contexto.produtos[rascunho.produtoId];
  return (
    <div
      // Presa no alto, como a janela da LI e a do Bling (pedido do dono em 26/10/2026): trocar de aba nao move o topo.
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 p-4 pt-[4vh] text-left font-normal normal-case"
      {...propsDoFundo(() => pedirFechamento())}
    >
      <section
        ref={secaoDaJanela}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Anúncio do Mercado Livre"
        // Sempre na altura da tela (pedido do dono em 26/10/2026): com a janela do tamanho da aba, a calculadora do preco
        // abria e ficava cortada pela rolagem do corpo. Alta, o corpo tem espaco e a aba curta nao encolhe a janela.
        className="flex h-full w-full max-w-5xl flex-col rounded-lg border border-borda bg-superficie shadow-2xl focus:outline-none"
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-borda px-5 py-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold">Anúncio do Mercado Livre</p>
            {/* No kit, o topo diz qual anuncio esta aberto (pedido do dono em 22/11/2026: "mostre no topo que o anuncio que esta
                aberto e o kit de 2 unidades"): codigo e titulo do kit com o selo, e o produto base numa linha menor embaixo. */}
            {rascunho.composicao ? (
              <>
                <p className="mt-0.5 flex min-w-0 items-center gap-2 text-sm">
                  <span className="truncate">
                    <span className="font-mono">{String(rascunho.composicao.codigo ?? "").trim() || "—"}</span>
                    {" · "}
                    {String(rascunho.titulo ?? "").trim() || <span className="text-suave">Sem título</span>}
                  </span>
                  <span className="shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-medium text-sky-800 tabular-nums">{seloDoKit(rascunho)}</span>
                </p>
                {principal && (
                  <p className="mt-0.5 truncate text-xs text-suave">
                    Produto base: <span className="font-mono">{principal.sku}</span> · {principal.tituloBase}
                  </p>
                )}
              </>
            ) : (
              principal && (
                <p className="mt-0.5 truncate text-xs text-suave">
                  <span className="font-mono">{principal.sku}</span> · {principal.tituloBase}
                </p>
              )
            )}
          </div>
          <button type="button" onClick={pedirFechamento} aria-label="Fechar" className="rounded p-1 text-suave hover:bg-fundo">
            <X size={16} />
          </button>
        </header>
        {aviso && <div className="shrink-0 px-5 pt-3">{aviso}</div>}
        {faixaDaProposta && <div className="shrink-0 px-5 pt-3">{faixaDaProposta}</div>}
        {faixaDaPublicacao && <div className="shrink-0 px-5 pt-3">{faixaDaPublicacao}</div>}
        {faixaDasMudancas && <div className="shrink-0 px-5 pt-3">{faixaDasMudancas}</div>}
        <div className="shrink-0">{barra}</div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{paineis}</div>
        <div className="shrink-0 border-t border-borda">{rodape}</div>
      </section>

      {janelaDoPublicar}
      {janelaDeExcluir}
      {popupDasMudancas}
      {caixaDePergunta}
      {caixaDoBling}
      {caixaDaPromocao}

      {confirmandoSaida && (
        <div
          className="absolute inset-0 z-10 flex items-center justify-center bg-slate-900/50 p-4"
          {...propsDoFundo(() => setConfirmandoSaida(false))}
        >
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="ml-sair-titulo"
            className="w-full max-w-sm rounded-lg border border-borda bg-superficie p-4 shadow-2xl"
          >
            <p id="ml-sair-titulo" className="text-sm font-semibold">
              Sair sem salvar?
            </p>
            <p className="mt-1 text-sm text-suave">As alterações deste anúncio ainda não foram salvas e serão perdidas.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setConfirmandoSaida(false)}
                className="rounded border border-borda px-3 py-1.5 text-sm hover:bg-fundo"
              >
                Continuar editando
              </button>
              <button
                type="button"
                onClick={() => aoFechar?.()}
                className="rounded bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
              >
                Sair sem salvar
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
