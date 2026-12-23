"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Loader, X } from "lucide-react";

import { salvarCliente } from "@/app/cadastros/acoes-clientes";
import Campo from "@/components/cadastros/Campo";
import EnderecoDoCliente from "@/components/cadastros/EnderecoDoCliente";
import EscolhaEntreOpcoes from "@/components/ui/EscolhaEntreOpcoes";
import { formatarCnpj, formatarCpf } from "@/lib/documentos";
import { filtrarDigitacaoDeTelefone, formatarTelefone } from "@/lib/telefone";

const TIPOS = [
  { valor: "FISICA", rotulo: "Pessoa Física" },
  { valor: "JURIDICA", rotulo: "Pessoa Jurídica" },
];

/**
 * Cadastrar um cliente novo sem sair da venda (pedido do dono em 23/12/2026: "opção de cadastrar novo cliente com popup
 * assim como feito em outras áreas do Rise"). O mesmo molde do cadastro rapido de fornecedor da aba de Produtos, e a MESMA
 * acao do cadastro de Clientes (`salvarCliente`: mesma validacao e mesmo acesso), so com os campos que a venda usa; o resto
 * (condicoes, contatos, arquivos) continua no cadastro completo. O que foi digitado na busca ja vem no nome ou no documento.
 * O fundo nao fecha a janela (como no do fornecedor): um clique fora perderia o digitado.
 */
export default function CadastroRapidoCliente({ textoInicial = "", aoFechar, aoCadastrar }) {
  const digitos = textoInicial.replace(/\D/g, "");
  const ehDocumento = digitos.length >= 11 && /^[\d./\s-]+$/.test(textoInicial.trim());
  const [tipo, setTipo] = useState(ehDocumento && digitos.length > 11 ? "JURIDICA" : "FISICA");
  const [erros, setErros] = useState({});
  const [erro, setErro] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const juridica = tipo === "JURIDICA";

  async function salvar(evento) {
    evento.preventDefault();
    const dados = new FormData(evento.currentTarget);
    setSalvando(true);
    setErros({});
    setErro(null);
    try {
      const resultado = await salvarCliente(null, null, dados);
      if (!resultado?.ok) {
        setErros(resultado?.erros ?? {});
        setErro(resultado?.erro ?? "Confira os campos marcados.");
        return;
      }
      aoCadastrar({ id: resultado.id });
    } catch {
      setErro("Não foi possível cadastrar o cliente. Tente novamente.");
    } finally {
      setSalvando(false);
    }
  }

  const formatarDocumento = (evento) => {
    evento.target.value = juridica ? formatarCnpj(evento.target.value) : formatarCpf(evento.target.value);
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="presentation">
      <div role="dialog" aria-modal="true" aria-label="Cadastro rápido de cliente" className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-lg bg-superficie p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Cadastrar cliente</h2>
          <button type="button" onClick={aoFechar} aria-label="Fechar" className="rounded p-1 text-suave hover:bg-fundo">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={salvar} className="space-y-4">
          <EscolhaEntreOpcoes nome="tipoPessoa" rotulo="Tipo de pessoa" opcoes={TIPOS} valor={tipo} aoMudar={setTipo} />
          <input type="hidden" name="ativo" value="on" />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className={juridica ? "" : "sm:col-span-2"}>
              <Campo nome="nome" rotulo={juridica ? "Razão social *" : "Nome *"} defaultValue={ehDocumento ? "" : textoInicial} erro={erros.nome} required autoFocus />
            </div>
            {juridica && <Campo nome="nomeFantasia" rotulo="Fantasia" erro={erros.nomeFantasia} />}
            <Campo
              nome="documento"
              rotulo={juridica ? "CNPJ *" : "CPF *"}
              defaultValue={ehDocumento ? textoInicial.trim() : ""}
              erro={erros.documento}
              required
              inputMode="numeric"
              placeholder={juridica ? "00.000.000/0000-00" : "000.000.000-00"}
              onBlur={formatarDocumento}
            />
            <Campo
              nome="telefones"
              rotulo="Telefone / WhatsApp"
              erro={erros.telefone ?? erros.telefones}
              inputMode="tel"
              placeholder="(54) 98899-0008"
              onInput={(evento) => {
                evento.target.value = filtrarDigitacaoDeTelefone(evento.target.value);
              }}
              onBlur={(evento) => {
                evento.target.value = formatarTelefone(evento.target.value);
              }}
            />
            <div className="sm:col-span-2">
              <Campo nome="emails" rotulo="E-mail" type="email" erro={erros.email ?? erros.emails} />
            </div>
          </div>
          <EnderecoDoCliente inicial={null} erros={erros} />
          {erro && <p className="rounded bg-red-50 p-2 text-sm text-red-800">{erro}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={salvando} className="inline-flex items-center gap-2 rounded bg-acento px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
              {salvando && <Loader size={14} className="animate-spin" />}
              {salvando ? "Cadastrando…" : "Cadastrar e usar na venda"}
            </button>
            <button type="button" onClick={aoFechar} className="rounded border border-borda px-4 py-2 text-sm">
              Cancelar
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
