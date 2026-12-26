import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { exigirAcessoNaPagina } from "@/lib/acessos/servidor";
import { projetarCliente } from "@/lib/acessos/projecoes";
import { prisma } from "@/lib/db";
import { listarCategorias } from "@/lib/financeiro/pagar/banco";
import { recursoDaSecao } from "@/lib/secoesDeCadastros";
import { PARCEIROS } from "@/lib/cadastros";
import { ordenarCondicoes } from "@/lib/condicoesDePagamento";
import { formatarTelefone } from "@/lib/telefone";
import { listarArquivosDoCliente } from "@/lib/clientes/arquivos";
import PageHeader from "@/components/ui/PageHeader";
import AvisoBanco from "@/components/ui/AvisoBanco";
import FormularioCliente from "@/components/cadastros/FormularioCliente";
import { listarPedidosDeVenda } from "@/lib/pedidos/banco";
import { licencasDoCliente } from "@/lib/ferramentas/licencas/banco";
import { projetarLinhaDaLista } from "@/lib/pedidos/projecao";
import { reclamacoesDoCliente } from "@/lib/clientes/reclamacoes";
import { abaInicialDoCliente } from "@/lib/clientes/abaReclamacoes";
import FormularioParceiro from "@/components/cadastros/FormularioParceiro";
import FormularioTransportadora from "@/components/cadastros/FormularioTransportadora";

export const dynamic = "force-dynamic";

/** Nulo vira "" — os campos controlados do endereco e dos contatos nao aceitam `value={null}`. */
const texto = (valor) => valor ?? "";

const CAMPOS_DE_ENDERECO = ["cep", "uf", "cidade", "bairro", "logradouro", "numero", "complemento"];

function enderecoParaTela(endereco) {
  if (!endereco) return null;
  return Object.fromEntries(CAMPOS_DE_ENDERECO.map((campo) => [campo, texto(endereco[campo])]));
}

/**
 * Carrega o cliente com o que a tela precisa e o devolve em forma simples: sem
 * `Date` de banco nem `null` nos campos de texto.
 *
 * A transportadora que ele ja tem entra na lista MESMO inativa — senao editar um
 * cliente apagaria, ao salvar, uma preferencia que a tela nem chegou a mostrar.
 */
async function carregarCliente(id) {
  const cliente = await prisma.cliente.findUnique({
    where: { id },
    include: {
      enderecos: true,
      contatos: { orderBy: { criadoEm: "asc" } },
      condicoesPreferidas: { orderBy: { nome: "asc" }, take: 1, select: { id: true } },
    },
  });
  if (!cliente) return null;
  const condicaoPagamentoId = cliente.condicoesPreferidas[0]?.id ?? "";
  const condicoes = ordenarCondicoes(
    await prisma.condicaoPagamento.findMany({
      where: { OR: [{ ativo: true }, { id: condicaoPagamentoId }] },
      select: { id: true, nome: true },
    }),
  );

  const transportadoras = await prisma.transportadora.findMany({
    where: { OR: [{ ativo: true }, { id: cliente.transportadoraId ?? "" }] },
    orderBy: { nome: "asc" },
    select: { id: true, nome: true },
  });

  return {
    transportadoras,
    condicoes,
    cliente: {
      condicaoPagamentoId,
      id: cliente.id,
      nome: cliente.nome,
      tipoPessoa: cliente.tipoPessoa,
      documento: texto(cliente.documento),
      clienteDesde: cliente.clienteDesde.toISOString().slice(0, 10),
      sexo: texto(cliente.sexo),
      naturalidade: texto(cliente.naturalidade),
      nomeFantasia: texto(cliente.nomeFantasia),
      regimeTributario: texto(cliente.regimeTributario),
      inscricaoEstadual: texto(cliente.inscricaoEstadual),
      ieIsento: cliente.ieIsento,
      inscricaoMunicipal: texto(cliente.inscricaoMunicipal),
      // O principal vem primeiro; os adicionais, na ordem em que foram guardados.
      // Grava-se so os digitos; a tela mostra "(54) 98899-0008" (src/lib/telefone.js).
      telefones: [cliente.telefone, ...cliente.telefonesAdicionais].filter(Boolean).map(formatarTelefone),
      emails: [cliente.email, ...cliente.emailsAdicionais].filter(Boolean),
      emailsNotaFiscal: cliente.emailsNotaFiscal ?? [],
      observacoes: texto(cliente.observacoes),
      ativo: cliente.ativo,
      transportadoraId: texto(cliente.transportadoraId),
      // Condicoes comerciais (24/11/2026). A senha do portal NUNCA vai a tela: so se existe; o "Mostrar" a pede ao servidor.
      indicadorIe: texto(cliente.indicadorIe),
      propostaValidadeDias: cliente.propostaValidadeDias ?? "",
      propostaFormaPagamento: texto(cliente.propostaFormaPagamento),
      propostaPagamentoTexto: texto(cliente.propostaPagamentoTexto),
      propostaFretePorConta: texto(cliente.propostaFretePorConta),
      propostaFreteDiluido: cliente.propostaFreteDiluido,
      propostaGarantia: texto(cliente.propostaGarantia),
      propostaAc: texto(cliente.propostaAc),
      propostaMarcaModelo: cliente.propostaMarcaModelo,
      propostaAssinar: cliente.propostaAssinar,
      propostaFaturamentoMinimo: cliente.propostaFaturamentoMinimo,
      propostaObservacoes: texto(cliente.propostaObservacoes),
      propostaExigencias: texto(cliente.propostaExigencias),
      notaFiscalObservacao: texto(cliente.notaFiscalObservacao),
      emailsRastreio: cliente.emailsRastreio ?? [],
      portalUrl: texto(cliente.portalUrl),
      portalUsuario: texto(cliente.portalUsuario),
      portalObservacao: texto(cliente.portalObservacao),
      temSenhaDoPortal: Boolean(cliente.portalSenhaCifrada),
      enderecos: {
        geral: enderecoParaTela(cliente.enderecos.find((e) => e.tipo === "GERAL")),
        entrega: enderecoParaTela(cliente.enderecos.find((e) => e.tipo === "ENTREGA")),
      },
      contatos: cliente.contatos.map((contato) => ({
        nome: contato.nome,
        cargo: texto(contato.cargo),
        telefone: formatarTelefone(texto(contato.telefone)),
        email: texto(contato.email),
      })),
    },
  };
}

/**
 * A transportadora em forma simples para a tela: sem `null` nos campos de texto, com
 * o endereco agrupado e telefones e e-mails em UMA lista (o principal primeiro).
 * Quantos clientes a usam vem junto: e o que impede a exclusao.
 */
async function carregarTransportadora(id) {
  const transportadora = await prisma.transportadora.findUnique({
    where: { id },
    include: {
      contatos: { orderBy: { criadoEm: "asc" } },
      _count: { select: { clientes: true } },
    },
  });
  if (!transportadora) return null;

  return {
    usos: transportadora._count.clientes,
    transportadora: {
      id: transportadora.id,
      nome: transportadora.nome,
      nomeFantasia: texto(transportadora.nomeFantasia),
      cnpj: texto(transportadora.cnpj),
      inscricaoEstadual: texto(transportadora.inscricaoEstadual),
      ieIsento: transportadora.ieIsento,
      modalidade: texto(transportadora.modalidade),
      urlRastreamento: texto(transportadora.urlRastreamento),
      site: texto(transportadora.site),
      observacoes: texto(transportadora.observacoes),
      ativo: transportadora.ativo,
      endereco: enderecoParaTela(transportadora),
      // Grava-se so os digitos; a tela mostra "(54) 98899-0008" (src/lib/telefone.js).
      telefones: [transportadora.telefone, ...transportadora.telefonesAdicionais]
        .filter(Boolean)
        .map(formatarTelefone),
      emails: [transportadora.email, ...transportadora.emailsAdicionais].filter(Boolean),
      contatos: transportadora.contatos.map((contato) => ({
        nome: contato.nome,
        cargo: texto(contato.cargo),
        telefone: formatarTelefone(texto(contato.telefone)),
        email: texto(contato.email),
      })),
    },
  };
}

export default async function EditarCadastroPage({ params, searchParams }) {
  const { tipo, id } = await params;
  const consulta = (await searchParams) ?? {};
  const config = PARCEIROS[tipo];
  if (!config && tipo !== "clientes") notFound();

  // Acessos: abrir pede ver; sem editar o formulario abre so para leitura. Sem o dado pessoal, o cliente chega sem
  // documento, telefones, e-mails, enderecos, contatos e observacoes (cortados aqui, antes de ir ao navegador).
  const recurso = recursoDaSecao(tipo);
  const { pode } = await exigirAcessoNaPagina(recurso, "ver");
  const somenteLeitura = !pode(recurso, "editar");
  const semPessoal = !pode("dado.pessoalDoCliente", "ver");

  let registro = null;
  let dadosDoCliente = null;
  let dadosDaTransportadora = null;
  let fontes = [];
  let categorias = [];
  let usos = 0;
  let erro = null;

  try {
    if (tipo === "clientes") {
      dadosDoCliente = await carregarCliente(id);
      // A aba Pedidos (Pedidos de venda, spec 5.10): os 50 mais recentes do cliente, so para quem ve a tela de Pedidos.
      if (dadosDoCliente && pode("tela.pedidos", "ver")) {
        const pedidos = await listarPedidosDeVenda({ clienteId: id, porPagina: 50 });
        dadosDoCliente.pedidos = { ...pedidos, linhas: pedidos.linhas.map((linha) => projetarLinhaDaLista(linha, pode)) };
      }
      // A aba Reclamacoes (Pos-venda, 04/12/2026): so existe com 1+ reclamacao; o bloqueio mostra o login e a data.
      if (dadosDoCliente) {
        dadosDoCliente.reclamacoes = JSON.parse(JSON.stringify(await reclamacoesDoCliente(id)));
        const bloqueio = await prisma.cliente.findUnique({ where: { id }, select: { bloqueadoEm: true, bloqueadoPor: true, bloqueioMl: true } });
        dadosDoCliente.bloqueio = bloqueio?.bloqueadoEm
          ? { em: bloqueio.bloqueadoEm.toISOString(), por: bloqueio.bloqueadoPor ?? "", ml: bloqueio.bloqueioMl ?? "" }
          : null;
      }
      // A ficha cadastral (13/11/2026). A ficha traz dado pessoal: so com o dado.
      if (dadosDoCliente) {
        dadosDoCliente.arquivos = semPessoal ? null : JSON.parse(JSON.stringify(await listarArquivosDoCliente(id)));
      }
      // A aba Licencas (Licencas Softwares, 05/11/2026): as vagas de licenca do cliente, para quem ve a tela de Licencas.
      if (dadosDoCliente && pode("tela.ferramentas.licencas", "ver")) {
        dadosDoCliente.licencas = JSON.parse(JSON.stringify(await licencasDoCliente(id)));
      }
    } else if (tipo === "transportadoras") {
      dadosDaTransportadora = await carregarTransportadora(id);
    } else {
      registro = await prisma[config.modelo].findUnique({ where: { id } });

      if (registro) {
        if (config.tiposDeFonte.length > 0) {
          fontes = await prisma.fonteColeta.findMany({
            where: { tipo: { in: config.tiposDeFonte } },
            orderBy: { nome: "asc" },
            select: { id: true, nome: true, dominio: true },
          });
        }
        if (tipo === "fornecedores") {
          usos = await prisma.produtoFornecedor.count({ where: { fornecedorId: id } });
          // A que ele ja tem entra mesmo desativada, senao salvar outro campo a apagaria.
          categorias = (await listarCategorias()).filter((categoria) => categoria.ativa || categoria.id === registro.categoriaDeDespesaId);
        }
      }
    }
  } catch (excecao) {
    erro = excecao;
  }

  if (!erro && !registro && !dadosDoCliente && !dadosDaTransportadora) notFound();

  // Decimal do Prisma nao atravessa a fronteira servidor/cliente: converta aqui.
  const parceiro = registro && {
    ...registro,
    pedidoMinimo: registro.pedidoMinimo != null ? Number(registro.pedidoMinimo) : null,
    ...("fatorImportacao" in registro
      ? { fatorImportacao: registro.fatorImportacao != null ? Number(registro.fatorImportacao) : null }
      : {}),
  };

  const plural = tipo === "clientes" ? "Clientes" : config.plural;
  const titulo =
    dadosDoCliente?.cliente.nome ?? dadosDaTransportadora?.transportadora.nome ?? parceiro?.nome ?? plural;
  const singular = tipo === "clientes" ? "cliente" : config.singular;

  return (
    <>
      <Link
        href={`/cadastros/${tipo}`}
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-suave hover:text-texto"
      >
        <ArrowLeft size={15} />
        Voltar para {plural}
      </Link>

      <PageHeader
        titulo={titulo}
        descricao={`Cadastro de ${singular}.`}
        somenteLeitura={somenteLeitura ? `Seu acesso a ${plural} é de leitura` : null}
      />

      {erro ? (
        <AvisoBanco erro={erro} />
      ) : tipo === "clientes" ? (
        <FormularioCliente
          cliente={projetarCliente(dadosDoCliente.cliente, pode)}
          semPessoal={semPessoal}
          somenteLeitura={somenteLeitura}
          transportadoras={dadosDoCliente.transportadoras}
          condicoes={dadosDoCliente.condicoes}
          arquivos={dadosDoCliente.arquivos}
          pedidos={dadosDoCliente.pedidos ?? null}
          licencas={dadosDoCliente.licencas ?? null}
          reclamacoes={dadosDoCliente.reclamacoes}
          bloqueio={dadosDoCliente.bloqueio}
          podeBloquear={pode("acao.clientes.bloquear", "executar")}
          abaInicial={abaInicialDoCliente({ aba: consulta.aba, total: dadosDoCliente.reclamacoes.length })}
          veLucro={pode("dado.custo", "ver")}
          hoje={new Date().toLocaleDateString("sv-SE")}
        />
      ) : tipo === "transportadoras" ? (
        <FormularioTransportadora
          transportadora={dadosDaTransportadora.transportadora}
          usos={dadosDaTransportadora.usos}
          somenteLeitura={somenteLeitura}
        />
      ) : (
        <FormularioParceiro slug={tipo} parceiro={parceiro} fontes={fontes} categorias={categorias} usos={usos} somenteLeitura={somenteLeitura} />
      )}
    </>
  );
}
