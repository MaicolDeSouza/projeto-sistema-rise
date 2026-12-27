"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Plus, Trash2, X } from "lucide-react";

import { excluirCaixaAcao, salvarCaixaAcao } from "@/app/cadastros/caixas-de-envio/acoes";
import Campo from "@/components/cadastros/Campo";
import PopupExclusao from "@/components/cadastros/PopupExclusao";
import CabecalhoOrdenavel from "@/components/ui/CabecalhoOrdenavel";
import { lerDecimal, medidasInternas, nomeDaCaixa, proximoNumero } from "@/lib/frete/regras";
import { propsDoFundo } from "@/lib/fundoDaJanela";

const cm = (valor) => String(valor ?? "").replace(".", ",");
const tresMedidas = (c, l, a) => `${cm(c)} × ${cm(l)} × ${cm(a)} cm`;
const temInterna = (caixa) => Boolean(caixa.comprimentoInternoCm && caixa.larguraInternaCm && caixa.alturaInternaCm);
const volume = (m) => m.comprimentoCm * m.larguraCm * m.alturaCm;

const TIPOS = [
  { valor: "CAIXA", rotulo: "Caixa" },
  { valor: "SAQUINHO", rotulo: "Saquinho" },
];
const rotuloDoTipo = (tipo) => (tipo === "SAQUINHO" ? "Saquinho" : "Caixa");

const ORDENS = {
  numero: (caixa) => caixa.numero,
  nome: (caixa) => caixa.nome,
  tipo: (caixa) => rotuloDoTipo(caixa.tipo),
  externas: (caixa) => volume(caixa),
  internas: (caixa) => volume(medidasInternas(caixa)),
  peso: (caixa) => caixa.pesoVazioKg,
  situacao: (caixa) => (caixa.ativo ? 0 : 1),
  // Pelo saldo do insumo, com a caixa sem insumo no fim: e a coluna que diz qual caixa esta acabando.
  insumo: (caixa) => (caixa.insumo ? caixa.insumo.estoque : Number.MAX_SAFE_INTEGER),
};

/**
 * A tabela das embalagens de envio (caixas e saquinhos), ordenada em memoria (sao poucas, sem paginacao), e a janela de
 * cadastro. O nome nunca e digitado: aparece montado pelas medidas enquanto se digita. O numero e o que esta escrito com
 * caneta na pilha, e a conferencia de vendas o mostra grande (entrega 2, 05/12/2026).
 */
export default function TabelaDeCaixas({ caixas, podeEditar, podeExcluir }) {
  const router = useRouter();
  const [ordem, setOrdem] = useState({ ordenar: null, direcao: "asc" });
  const [editando, setEditando] = useState(null);
  const [excluindo, setExcluindo] = useState(null);
  const [erroDaExclusao, setErroDaExclusao] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [pendente, iniciar] = useTransition();

  const linhas = useMemo(() => {
    if (!ordem.ordenar) return caixas;
    const chave = ORDENS[ordem.ordenar];
    const fator = ordem.direcao === "asc" ? 1 : -1;
    return [...caixas].sort((a, b) => {
      const [x, y] = [chave(a), chave(b)];
      return (typeof x === "string" ? x.localeCompare(y) : x - y) * fator;
    });
  }, [caixas, ordem]);

  function ordenarPor(campo) {
    setOrdem((atual) =>
      atual.ordenar !== campo ? { ordenar: campo, direcao: "asc" } : atual.direcao === "asc" ? { ordenar: campo, direcao: "desc" } : { ordenar: null, direcao: "asc" },
    );
  }

  function confirmarExclusao() {
    iniciar(async () => {
      const resposta = await excluirCaixaAcao(excluindo.id);
      if (!resposta?.ok) return setErroDaExclusao(resposta?.erro ?? "Não foi possível excluir.");
      setAviso(resposta.desativada ? `${excluindo.nome} já foi usada em envio: ficou desativada.` : null);
      setExcluindo(null);
      router.refresh();
    });
  }

  // A coluna Insumo so existe quando alguma caixa esta ligada a um (o vinculo e feito no cadastro do produto insumo).
  const temInsumo = caixas.some((caixa) => caixa.insumo);

  const cabecalho = (campo, rotulo, className) => (
    <CabecalhoOrdenavel campo={campo} rotulo={rotulo} ordenar={ordem.ordenar} direcao={ordem.direcao} aoClicar={ordenarPor} className={className} />
  );

  return (
    <div className="rounded-lg border border-borda bg-superficie">
      <div className="flex items-center justify-between gap-3 border-b border-borda px-4 py-3">
        <span className="text-sm text-suave">{caixas.length === 1 ? "1 embalagem" : `${caixas.length} embalagens`}</span>
        {aviso && <span className="text-sm text-amber-700">{aviso}</span>}
        <button
          type="button"
          onClick={() => setEditando({ numero: proximoNumero(caixas) })}
          disabled={!podeEditar}
          title={podeEditar ? undefined : "Sem permissão para cadastrar embalagens"}
          className="inline-flex items-center gap-1.5 rounded bg-acento px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus size={15} /> Nova embalagem
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-borda text-left text-xs text-suave">
            <tr>
              {cabecalho("numero", "Nº", "w-16 text-center")}
              {cabecalho("nome", "Nome")}
              {cabecalho("tipo", "Tipo")}
              {cabecalho("externas", "Medidas externas")}
              {cabecalho("internas", "Medidas internas")}
              {cabecalho("peso", "Peso vazio", "text-right")}
              {cabecalho("situacao", "Situação")}
              {temInsumo && cabecalho("insumo", "Insumo")}
              <th className="w-20 px-3 py-2.5" aria-label="Ações" />
            </tr>
          </thead>
          <tbody>
            {linhas.map((caixa) => {
              const interna = medidasInternas(caixa);
              return (
                <tr key={caixa.id} className={`border-b border-borda last:border-0 ${caixa.ativo ? "" : "text-suave"}`}>
                  <td className="px-3 py-1.5 text-center text-xl font-bold tabular-nums">{caixa.numero}</td>
                  <td className="px-3 py-2.5 font-medium">{caixa.nome}</td>
                  <td className="px-3 py-2.5">{rotuloDoTipo(caixa.tipo)}</td>
                  <td className="px-3 py-2.5 tabular-nums">{tresMedidas(caixa.comprimentoCm, caixa.larguraCm, caixa.alturaCm)}</td>
                  <td className="px-3 py-2.5 tabular-nums" title={temInterna(caixa) ? undefined : "Calculada: a externa menos 0,5 cm de cada lado"}>
                    <span className={temInterna(caixa) ? "" : "text-suave"}>{tresMedidas(interna.comprimentoCm, interna.larguraCm, interna.alturaCm)}</span>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{Math.round(caixa.pesoVazioKg * 1000)} g</td>
                  <td className="px-3 py-2.5">
                    <span className="inline-flex items-center gap-1.5">
                      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${caixa.ativo ? "bg-emerald-500" : "bg-zinc-300"}`} />
                      {caixa.ativo ? "Ativa" : "Inativa"}
                    </span>
                  </td>
                  {temInsumo && (
                    <td className="px-3 py-2.5 tabular-nums">
                      {caixa.insumo && (
                        <Link href={`/produtos/${caixa.insumo.id}`} target="_blank" rel="noopener noreferrer" title={caixa.insumo.nome} className="text-acento hover:underline">
                          {caixa.insumo.sku} · {caixa.insumo.estoque} un.
                        </Link>
                      )}
                    </td>
                  )}
                  <td className="px-3 py-2.5">
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => setEditando(caixa)}
                        disabled={!podeEditar}
                        aria-label={`Editar ${caixa.nome}`}
                        title={podeEditar ? "Editar" : "Sem permissão para editar"}
                        className="rounded p-1.5 text-suave hover:bg-fundo hover:text-texto disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setErroDaExclusao(null);
                          setExcluindo(caixa);
                        }}
                        disabled={!podeExcluir}
                        aria-label={`Excluir ${caixa.nome}`}
                        title={podeExcluir ? "Excluir" : "Sem permissão para excluir"}
                        className="rounded p-1.5 text-suave hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {editando && (
        <JanelaDaCaixa
          caixa={editando}
          aoFechar={() => setEditando(null)}
          aoSalvar={() => {
            setEditando(null);
            setAviso(null);
            router.refresh();
          }}
        />
      )}
      {excluindo && (
        <PopupExclusao
          titulo="Excluir embalagem de envio"
          nome={`${excluindo.numero} · ${excluindo.nome}`}
          aviso="Se a embalagem já foi usada em algum envio ou conferência, ela só é desativada."
          erro={erroDaExclusao}
          pendente={pendente}
          aoConfirmar={confirmarExclusao}
          aoCancelar={() => setExcluindo(null)}
        />
      )}
    </div>
  );
}

const paraTexto = (valor) => (valor === null || valor === undefined ? "" : String(valor).replace(".", ","));

/** Janela de cadastro: numero, tipo, externas, internas (opcionais), peso vazio em gramas e se esta ativa. */
function JanelaDaCaixa({ caixa, aoFechar, aoSalvar }) {
  const [campos, setCampos] = useState({
    numero: caixa.numero ? String(caixa.numero) : "",
    tipo: caixa.tipo ?? "CAIXA",
    comprimentoCm: paraTexto(caixa.comprimentoCm),
    larguraCm: paraTexto(caixa.larguraCm),
    alturaCm: paraTexto(caixa.alturaCm),
    comprimentoInternoCm: paraTexto(caixa.comprimentoInternoCm),
    larguraInternaCm: paraTexto(caixa.larguraInternaCm),
    alturaInternaCm: paraTexto(caixa.alturaInternaCm),
    pesoGramas: caixa.pesoVazioKg ? String(Math.round(caixa.pesoVazioKg * 1000)) : "",
    ativo: caixa.ativo ?? true,
  });
  const [erros, setErros] = useState({});
  const [pendente, iniciar] = useTransition();
  const mudar = (campo, valor) => setCampos((atual) => ({ ...atual, [campo]: valor }));

  const medidas = { comprimentoCm: lerDecimal(campos.comprimentoCm), larguraCm: lerDecimal(campos.larguraCm), alturaCm: lerDecimal(campos.alturaCm) };
  const nome =
    medidas.comprimentoCm && medidas.larguraCm && medidas.alturaCm ? nomeDaCaixa({ ...medidas, tipo: campos.tipo }) : caixa.id ? caixa.nome : "Nova embalagem";

  function salvar(evento) {
    evento.preventDefault();
    const gramas = lerDecimal(campos.pesoGramas);
    const { pesoGramas: _gramas, ...resto } = campos;
    iniciar(async () => {
      const resposta = await salvarCaixaAcao({ ...resto, pesoVazioKg: gramas ? gramas / 1000 : "" }, caixa.id);
      if (resposta?.ok) return aoSalvar();
      setErros(resposta?.erros ?? { geral: resposta?.erro ?? "Não foi possível salvar." });
    });
  }

  const medida = (nomeDoCampo, rotulo) => (
    <Campo
      nome={nomeDoCampo}
      rotulo={rotulo}
      erro={erros[nomeDoCampo]}
      inputMode="decimal"
      value={campos[nomeDoCampo]}
      onChange={(e) => mudar(nomeDoCampo, e.target.value.replace(/[^\d.,]/g, ""))}
    />
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" {...propsDoFundo(aoFechar)}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label={caixa.id ? "Editar embalagem de envio" : "Nova embalagem de envio"}
        onSubmit={salvar}
        className="w-full max-w-lg rounded-lg border border-borda bg-superficie shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-borda px-4 py-3">
          <span className="font-semibold tabular-nums">{nome}</span>
          <button type="button" onClick={aoFechar} aria-label="Fechar" className="rounded p-1 text-suave hover:bg-fundo">
            <X size={16} />
          </button>
        </div>

        <div className="space-y-4 p-4">
          <div className="grid grid-cols-3 items-end gap-3">
            <Campo
              nome="numero"
              rotulo="Número"
              ajuda="O número escrito na pilha. A conferência de vendas mostra este número grande."
              erro={erros.numero}
              inputMode="numeric"
              value={campos.numero}
              onChange={(e) => mudar("numero", e.target.value.replace(/\D/g, "").slice(0, 3))}
            />
            <fieldset className="col-span-2">
              <legend className="mb-1 text-sm font-medium">Tipo</legend>
              <div className="flex gap-2">
                {TIPOS.map((tipo) => (
                  <label
                    key={tipo.valor}
                    className={`flex flex-1 cursor-pointer items-center justify-center rounded border px-3 py-2 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-acento ${
                      campos.tipo === tipo.valor ? "border-acento bg-acento/10 font-medium text-acento" : "border-borda hover:bg-fundo"
                    }`}
                  >
                    <input type="radio" name="tipo" value={tipo.valor} checked={campos.tipo === tipo.valor} onChange={() => mudar("tipo", tipo.valor)} className="sr-only" />
                    {tipo.rotulo}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {medida("comprimentoCm", "Comprimento (cm)")}
            {medida("larguraCm", "Largura (cm)")}
            {medida("alturaCm", "Altura (cm)")}
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold text-suave">Medidas internas (opcional)</p>
            <div className="grid grid-cols-3 gap-3">
              {medida("comprimentoInternoCm", "Comprimento")}
              {medida("larguraInternaCm", "Largura")}
              {medida("alturaInternaCm", "Altura")}
            </div>
          </div>
          <div className="grid grid-cols-3 items-end gap-3">
            <Campo
              nome="pesoGramas"
              rotulo="Peso vazio (g)"
              ajuda="A caixa vazia na balança. Entra no peso do pacote junto dos produtos."
              erro={erros.pesoVazioKg}
              inputMode="decimal"
              value={campos.pesoGramas}
              onChange={(e) => mudar("pesoGramas", e.target.value.replace(/[^\d.,]/g, ""))}
            />
            <label className="col-span-2 mb-2 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={campos.ativo} onChange={(e) => mudar("ativo", e.target.checked)} className="h-4 w-4" />
              Ativa (entra na sugestão de embalagem)
            </label>
          </div>
          {(erros.medidas || erros.geral) && (
            <p role="alert" className="text-sm text-red-600">
              {erros.medidas ?? erros.geral}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-borda px-4 py-3">
          <button type="button" onClick={aoFechar} className="rounded border border-borda px-3 py-1.5 text-sm hover:bg-fundo">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={pendente}
            className="inline-flex items-center gap-1.5 rounded bg-acento px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            {pendente && <Loader2 size={14} className="animate-spin" />}
            Salvar
          </button>
        </div>
      </form>
    </div>
  );
}
