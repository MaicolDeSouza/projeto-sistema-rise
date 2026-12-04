"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { registrarAuditoria } from "@/lib/acessos/banco";
import { negarSemAcesso, negarSemAcessos, sessaoDeAcessos } from "@/lib/acessos/servidor";
import { pessoalPreservado } from "@/lib/acessos/projecoes";
import { indicadorIeDoFormulario, lerCondicoesDoFormulario } from "@/lib/clientes/condicoes";
import { senhaDoFormulario, senhaDoPortalDoCliente, senhaDoPortalParaGravar } from "@/lib/clientes/portal";
import { prisma } from "@/lib/db";
import { atualizarFiscalDoContatoNoBling } from "@/lib/propostas/cliente";
import {
  UFS,
  formatarCep,
  formatarCnpj,
  formatarCpf,
  validarCnpj,
  validarCpf,
} from "@/lib/documentos";
import { lerContatos, lerEmails, lerEndereco, lerTelefones } from "@/lib/formularios";
import { lerNivelDoCliente } from "@/lib/nivelDoCliente";
import { errosPorCampo, lerCampos, opcional } from "@/lib/validacao";

/**
 * Acoes do cadastro de Clientes.
 *
 * Este arquivo so exporta funcao assincrona: num modulo "use server", uma
 * constante exportada faz o Next recusar o modulo inteiro.
 *
 * Grava so no banco local. A unica chamada para fora e a consulta de CEP
 * (`buscarCep`), que manda so o CEP.
 */

const REGIMES = ["SIMPLES_NACIONAL", "SIMPLES_EXCESSO_SUBLIMITE", "REGIME_NORMAL"];

const ClienteSchema = z
  .object({
    nome: z.string().min(1, "Informe o nome."),
    tipoPessoa: z.enum(["FISICA", "JURIDICA"]).catch("FISICA"),
    documento: opcional(z.string()),
    clienteDesde: opcional(
      z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe uma data válida."),
    ),

    sexo: opcional(z.enum(["MASCULINO", "FEMININO"], { message: "Escolha uma opção." })),
    naturalidade: opcional(z.string()),

    nomeFantasia: opcional(z.string()),
    regimeTributario: opcional(z.enum(REGIMES, { message: "Escolha uma opção." })),
    inscricaoEstadual: opcional(z.string()),
    inscricaoMunicipal: opcional(z.string()),

    // Telefones e e-mails vem em listas (`telefones`, `emails`), lidas a parte em
    // `lerLista`: o formulario manda um campo por linha, com o mesmo nome.
    observacoes: opcional(z.string()),
    transportadoraId: opcional(z.string()),
  })
  // Documento OBRIGATORIO (19/09/2026) e conferido pelo tipo escolhido: um CNPJ
  // digitado como pessoa fisica nao e CPF, e a mensagem diz qual dos dois estava
  // sendo esperado. A coluna continua aceitando nulo: a regra e do cadastro, e
  // cliente antigo sem documento nao deve quebrar a leitura.
  .superRefine((dados, contexto) => {
    const fisica = dados.tipoPessoa === "FISICA";
    if (!dados.documento) {
      contexto.addIssue({
        code: "custom",
        path: ["documento"],
        message: fisica ? "Informe o CPF." : "Informe o CNPJ.",
      });
      return;
    }
    if (fisica ? !validarCpf(dados.documento) : !validarCnpj(dados.documento)) {
      contexto.addIssue({
        code: "custom",
        path: ["documento"],
        message: fisica ? "CPF inválido." : "CNPJ inválido.",
      });
    }
  });

/**
 * Cria (`id` nulo) ou atualiza um cliente, com seus enderecos e contatos, numa
 * transacao so.
 *
 * O servidor ZERA o que nao pertence ao tipo escolhido: a tela mantem montados os
 * campos dos dois tipos (trocar Fisica por Juridica e voltar nao perde o que foi
 * digitado), entao o formulario chega com os dois conjuntos e so um vale. Isso
 * inclui as pessoas de contato, que so existem para pessoa juridica.
 */
export async function salvarCliente(id, _anterior, formData) {
  const negado = await negarSemAcesso("tela.cadastros.clientes", "editar");
  if (negado) return negado;

  // Sem o dado pessoal a tela nem desenha documento, telefones, e-mails, enderecos, contatos e observacoes: o que chega
  // sem eles NAO e "apagar", e as colunas vem do banco (`pessoalPreservado`), antes da validacao (o documento e
  // obrigatorio). Enderecos e contatos nem sao tocados. Cliente novo exige o documento, entao exige o dado.
  const sessao = await sessaoDeAcessos();
  const { pode } = sessao;
  const comPessoal = pode("dado.pessoalDoCliente", "editar");
  if (!comPessoal && !id) return { ok: false, erro: "Sem permissão para Dados pessoais do cliente." };
  let atual = null;
  if (!comPessoal) {
    atual = await prisma.cliente.findUnique({
      where: { id },
      select: {
        documento: true,
        observacoes: true,
        telefone: true,
        telefonesAdicionais: true,
        email: true,
        emailsAdicionais: true,
        emailsNotaFiscal: true,
        // O portal, o rastreio e a obs. da NF tambem sao dado pessoal (24/11/2026): quem nao os ve nao os apaga.
        emailsRastreio: true,
        notaFiscalObservacao: true,
        portalUrl: true,
        portalUsuario: true,
        portalObservacao: true,
      },
    });
    if (!atual) return { ok: false, erro: "Este cliente não existe mais. Volte para a lista." };
  }

  // O fiscal de antes (24/11/2026): mudou o ICMS ou os e-mails da NF de quem ja esta no Bling, o contato de la e atualizado.
  const fiscalAntes = id ? await prisma.cliente.findUnique({ where: { id }, select: { blingContatoId: true, indicadorIe: true, emailsNotaFiscal: true } }) : null;

  const campos = lerCampos(formData);
  if (!comPessoal) Object.assign(campos, { documento: atual.documento ?? "", observacoes: atual.observacoes ?? "" });

  const analise = ClienteSchema.safeParse(campos);
  const erros = analise.success ? {} : errosPorCampo(analise);
  // O documento gravado nao confere com o tipo escolhido (ou falta): so quem edita o dado pessoal o corrige, e o campo
  // nem esta na tela desta pessoa.
  if (!comPessoal && erros.documento) {
    return { ok: false, erro: "O CPF/CNPJ deste cliente não confere com o tipo escolhido. Só quem edita os dados pessoais pode corrigir." };
  }

  const geral = comPessoal ? lerEndereco(campos, "geral") : { erros: {}, dados: null };
  const entrega = comPessoal ? lerEndereco(campos, "entrega") : { erros: {}, dados: null };
  const entregaIgualGeral = campos.entregaIgualGeral === "on";
  Object.assign(erros, geral.erros, entregaIgualGeral ? {} : entrega.erros);

  // O primeiro valor de cada lista e o principal e fica em `telefone`/`email`; os
  // demais vao para as listas. Assim quem le so o principal continua funcionando.
  // Telefone: grava so os digitos (ver `src/lib/telefone.js`).
  const { telefones, erro: erroTelefones } = comPessoal ? lerTelefones(formData) : { telefones: [], erro: null };
  if (erroTelefones) erros.telefones = erroTelefones;
  const { emails, erro: erroEmails } = comPessoal ? lerEmails(formData) : { emails: [], erro: null };
  if (erroEmails) erros.emails = erroEmails;
  // Onde o cliente recebe a nota fiscal (18/11/2026): lista a parte, a mesma leitura dos e-mails; sem permissao nao muda.
  const { emails: emailsNotaFiscal, erro: erroEmailsNf } = comPessoal ? lerEmails(formData, "emailsNotaFiscal") : { emails: [], erro: null };
  if (erroEmailsNf) erros.emailsNotaFiscal = erroEmailsNf;

  // So a pessoa juridica tem pessoas de contato: para fisica a lista nem e lida (ela
  // pode chegar com o que ficou montado e oculto na tela), e a que estava gravada e
  // apagada.
  let contatos = [];
  if (comPessoal && campos.tipoPessoa === "JURIDICA") {
    const lido = lerContatos(campos.contatos);
    contatos = lido.contatos;
    if (lido.erro) erros.contatos = lido.erro;
  }

  // O nivel (Pedidos de venda, 04/11/2026): vazio = sem nivel; valor fora da lista e recusado no campo.
  const nivelLido = lerNivelDoCliente(campos.nivel);
  if (nivelLido.erro) erros.nivel = nivelLido.erro;

  // A aba "Condicoes comerciais" (24/11/2026): as condicoes da proposta, a NF, o rastreio e o portal.
  const condicoesLidas = lerCondicoesDoFormulario(campos, formData);
  Object.assign(erros, condicoesLidas.erros);

  if (Object.keys(erros).length > 0) return { ok: false, erros };

  const dados = pessoalPreservado(
    atual,
    {
      ...analise.data,
      telefone: telefones[0] ?? null,
      telefonesAdicionais: telefones.slice(1),
      email: emails[0] ?? null,
      emailsAdicionais: emails.slice(1),
      emailsNotaFiscal,
      ...condicoesLidas.dados,
    },
    pode,
  );
  // A senha do portal so muda com o dado pessoal e quando foi digitada (vazio = mantem; "Apagar" = zera). Vai cifrada.
  const senhaDoPortal = comPessoal ? senhaDoPortalParaGravar(senhaDoFormulario(formData)) : undefined;
  if (senhaDoPortal !== undefined) dados.portalSenhaCifrada = senhaDoPortal;
  const fisica = dados.tipoPessoa === "FISICA";

  if (dados.documento) {
    dados.documento = fisica ? formatarCpf(dados.documento) : formatarCnpj(dados.documento);
  }

  // Campos de um tipo nao ficam gravados no outro.
  if (fisica) {
    Object.assign(dados, {
      nomeFantasia: null,
      regimeTributario: null,
      inscricaoEstadual: null,
      inscricaoMunicipal: null,
      ieIsento: false,
      indicadorIe: null,
    });
  } else {
    // Contribuinte de ICMS (24/11/2026) no lugar da caixa "IE isenta": o `ieIsento` segue gravado por ele.
    Object.assign(dados, { sexo: null, naturalidade: null, ...indicadorIeDoFormulario(campos, "JURIDICA") });
    // IE isento e o oposto de ter inscricao: os dois juntos se contradizem.
    if (dados.ieIsento) dados.inscricaoEstadual = null;
  }
  dados.ativo = campos.ativo === "on";
  dados.nivel = nivelLido.nivel;
  // O padrao de proposta deixou de ser gravado (24/11/2026): as condicoes moram no proprio cliente.

  // Data de "cliente desde": vazia no cadastro novo vale hoje (padrao do banco);
  // vazia na edicao mantem a que ja estava.
  if (dados.clienteDesde) dados.clienteDesde = new Date(`${dados.clienteDesde}T00:00:00.000Z`);
  else delete dados.clienteDesde;

  // Condicao de pagamento preferida (voltou em 13/11/2026): UMA, que a proposta usa no Pagamento. A relacao e uma
  // lista no banco (de quando eram varias); a tela escolhe uma e a lista gravada passa a ser so ela. Formulario que
  // nao trouxe o campo (outra tela, versao antiga) nao mexe na relacao.
  if ("condicaoPagamentoId" in campos) {
    const condicaoId = String(campos.condicaoPagamentoId ?? "").trim();
    // Conferida antes: a condicao excluida no meio do caminho cairia no P2025, que o catch le como "cliente nao existe".
    if (condicaoId && !(await prisma.condicaoPagamento.findUnique({ where: { id: condicaoId }, select: { id: true } }))) {
      return { ok: false, erros: { condicaoPagamentoId: "Esta condição não existe mais. Atualize a página." } };
    }
    dados.condicoesPreferidas = id
      ? { set: condicaoId ? [{ id: condicaoId }] : [] }
      : condicaoId ? { connect: [{ id: condicaoId }] } : undefined;
  }
  try {
    const cliente = await prisma.$transaction(async (tx) => {
      const salvo = id
        ? await tx.cliente.update({ where: { id }, data: dados })
        : await tx.cliente.create({ data: dados });

      // Geral: grava, atualiza ou apaga se ficou em branco.
      // Entrega: "mesmo endereco do Geral" NAO grava nada — uma copia ficaria velha
      // quando o Geral mudasse.
      const gravar = (tipo, endereco) =>
        endereco
          ? tx.clienteEndereco.upsert({
              where: { clienteId_tipo: { clienteId: salvo.id, tipo } },
              create: { clienteId: salvo.id, tipo, ...endereco },
              update: endereco,
            })
          : tx.clienteEndereco.deleteMany({ where: { clienteId: salvo.id, tipo } });

      // A troca da senha do portal fica no Historico, sem o valor (24/11/2026).
      if (senhaDoPortal !== undefined) {
        await registrarAuditoria(tx, {
          quem: sessao.login || "pc",
          oQue: senhaDoPortal === null ? "cliente.portal.apagarSenha" : "cliente.portal.trocarSenha",
          alvo: salvo.id,
        });
      }

      // Sem o dado pessoal a tela nao tinha enderecos nem contatos: o que esta gravado fica como esta.
      if (!comPessoal) return salvo;

      await gravar("GERAL", geral.dados);
      await gravar("ENTREGA", entregaIgualGeral ? null : entrega.dados);

      // Contatos: a tela manda a lista inteira, e a lista gravada passa a ser
      // exatamente essa.
      await tx.clienteContato.deleteMany({ where: { clienteId: salvo.id } });
      if (contatos.length > 0) {
        await tx.clienteContato.createMany({
          data: contatos.map((contato) => ({ ...contato, clienteId: salvo.id })),
        });
      }

      return salvo;
    });

    revalidatePath("/cadastros", "layout");
    const mudouFiscal =
      fiscalAntes?.blingContatoId &&
      (fiscalAntes.indicadorIe !== cliente.indicadorIe || JSON.stringify(fiscalAntes.emailsNotaFiscal ?? []) !== JSON.stringify(cliente.emailsNotaFiscal ?? []));
    if (mudouFiscal) {
      // Falha do Bling nao desfaz o Salvar: o cadastro do Rise fica, e o aviso diz o que nao foi.
      const noBling = await atualizarFiscalDoContatoNoBling(cliente.id);
      if (!noBling.ok) return { ok: true, id: cliente.id, aviso: `Gravado no Rise; o Bling recusou os dados fiscais: ${noBling.erro}` };
    }
    return { ok: true, id: cliente.id };
  } catch (erro) {
    if (erro?.code === "P2002") {
      return {
        ok: false,
        erros: { documento: `Já existe um cliente com este ${fisica ? "CPF" : "CNPJ"}.` },
      };
    }
    if (erro?.code === "P2003") {
      return { ok: false, erros: { transportadoraId: "Esta transportadora não existe mais." } };
    }
    if (erro?.code === "P2025") {
      return { ok: false, erro: "Este cliente não existe mais. Volte para a lista." };
    }
    return { ok: false, erro: erro?.message ?? "Não foi possível salvar." };
  }
}

/**
 * O "Mostrar" da senha do portal (24/11/2026): so quem edita o cliente E ve o dado pessoal; a vista fica no Historico, sem
 * a senha. A resposta leva so a senha, nunca a cifra.
 */
export async function senhaDoPortalAcao(clienteId) {
  const negado = await negarSemAcessos(["tela.cadastros.clientes", "editar"], ["dado.pessoalDoCliente", "ver"]);
  if (negado) return negado;
  const sessao = await sessaoDeAcessos();
  return senhaDoPortalDoCliente(String(clienteId ?? ""), { quem: sessao.login || "pc" });
}

/**
 * Bloquear e Desbloquear o comprador (pos-venda, 04/12/2026). O Desbloquear e o "desfazer" do Bloquear. As regras e a
 * chamada ao ML moram em `lib/clientes/reclamacoes.js`; aqui so o acesso, o login de quem clicou e a tela.
 */
export async function bloquearClienteAcao(id) {
  const negado = await negarSemAcesso("acao.clientes.bloquear", "executar");
  if (negado) return negado;
  const sessao = await sessaoDeAcessos();
  const { bloquearCliente, clienteTemReclamacoesParaBloquear } = await import("@/lib/clientes/reclamacoes");
  if (!(await clienteTemReclamacoesParaBloquear(String(id ?? "")))) return { ok: false, erro: "O cliente precisa ter 2 ou mais reclamações para ser bloqueado." };
  const resultado = await bloquearCliente(String(id ?? ""), { por: sessao.login || "pc" });
  revalidatePath("/cadastros", "layout");
  return resultado;
}

export async function desbloquearClienteAcao(id) {
  const negado = await negarSemAcesso("acao.clientes.bloquear", "executar");
  if (negado) return negado;
  const sessao = await sessaoDeAcessos();
  const { desbloquearCliente } = await import("@/lib/clientes/reclamacoes");
  const resultado = await desbloquearCliente(String(id ?? ""), { por: sessao.login || "pc" });
  revalidatePath("/cadastros", "layout");
  return resultado;
}

/** Exclui o cliente; enderecos, contatos e arquivos vao junto (`Cascade`; a pasta dos arquivos e apagada). */
export async function excluirCliente(id) {
  const negado = await negarSemAcesso("tela.cadastros.clientes", "excluir");
  if (negado) return negado;
  try {
    await prisma.cliente.delete({ where: { id } });
    const { pastaDoCliente } = await import("@/lib/clientes/arquivos");
    const pasta = pastaDoCliente(id);
    if (pasta) await (await import("node:fs/promises")).rm(pasta, { recursive: true, force: true }).catch(() => {});
  } catch (erro) {
    // Ja excluido por outra aba: o resultado que o operador queria.
    if (erro?.code !== "P2025") {
      return { ok: false, erro: erro?.message ?? "Não foi possível excluir." };
    }
  }

  revalidatePath("/cadastros", "layout");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// CEP
// ---------------------------------------------------------------------------

/**
 * Preenche o endereco a partir do CEP, pela consulta publica do ViaCEP (pedido do
 * dono em 18/09/2026).
 *
 * **So o CEP sai daqui** — nenhum outro dado do cliente. O valor vem do navegador,
 * entao e reduzido a 8 digitos ANTES de entrar na URL: sem isso, um texto qualquer
 * escolheria o caminho da requisicao. O endereco base e fixo.
 *
 * Toda chamada externa e auditada em `LogIntegracao`. O CEP em si NAO vai no log
 * (o endpoint registrado e o modelo `/ws/{cep}/json/`): e dado de onde alguem mora.
 * Falha nunca trava o cadastro — devolve o recado e o operador digita a mao.
 */
export async function buscarCep(cep) {
  const negado = await negarSemAcesso("tela.cadastros.clientes", "editar");
  if (negado) return negado;
  const digitos = String(cep ?? "").replace(/\D/g, "");
  if (digitos.length !== 8) return { ok: false, erro: "Informe um CEP com 8 dígitos." };

  const inicio = Date.now();
  let statusHttp = null;
  let resumo = null;
  let falha = null;

  try {
    const resposta = await fetch(`https://viacep.com.br/ws/${digitos}/json/`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    statusHttp = resposta.status;
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);

    const corpo = await resposta.json();

    // O ViaCEP responde 200 com {"erro": true} quando o CEP tem formato certo e
    // nao existe.
    if (corpo?.erro) {
      resumo = "CEP não encontrado";
      return { ok: false, erro: "CEP não encontrado. Confira o número ou preencha à mão." };
    }

    resumo = "CEP encontrado";
    return {
      ok: true,
      endereco: {
        cep: formatarCep(digitos),
        uf: UFS.includes(corpo.uf) ? corpo.uf : "",
        cidade: corpo.localidade ?? "",
        bairro: corpo.bairro ?? "",
        logradouro: corpo.logradouro ?? "",
      },
    };
  } catch (erro) {
    falha = erro?.message ?? "erro desconhecido";
    return { ok: false, erro: "Não foi possível consultar o CEP agora. Preencha à mão." };
  } finally {
    // Auditoria nao pode derrubar a consulta: se o log falhar, segue.
    await prisma.logIntegracao
      .create({
        data: {
          servico: "VIACEP",
          metodo: "GET",
          endpoint: "/ws/{cep}/json/",
          statusHttp,
          duracaoMs: Date.now() - inicio,
          responseResumo: resumo,
          erro: falha,
        },
      })
      .catch(() => {});
  }
}

// --------------------------------------------------------------------------- arquivos do cliente (13/11/2026)

/** Anexa a ficha cadastral (ou outro documento). A ficha traz dado pessoal: pede editar o cadastro E o dado pessoal. */
export async function anexarArquivoDoClienteAcao(formData) {
  const negado = await negarSemAcesso("tela.cadastros.clientes", "editar");
  if (negado) return negado;
  const { pode } = await sessaoDeAcessos();
  if (!pode("dado.pessoalDoCliente", "editar")) return { ok: false, erro: "Sem permissão para Dados pessoais do cliente." };
  const { anexarArquivosDoCliente, listarArquivosDoCliente } = await import("@/lib/clientes/arquivos");
  const clienteId = String(formData.get("clienteId") ?? "");
  const resultado = await anexarArquivosDoCliente(clienteId, formData.getAll("arquivo"), String(formData.get("tipo") ?? "FICHA_CADASTRAL"));
  if (!resultado.ok) return resultado;
  revalidatePath("/cadastros", "layout");
  return { ok: true, arquivos: JSON.parse(JSON.stringify(await listarArquivosDoCliente(clienteId))) };
}

export async function excluirArquivoDoClienteAcao(clienteId, arquivoId) {
  const negado = await negarSemAcesso("tela.cadastros.clientes", "editar");
  if (negado) return negado;
  const { pode } = await sessaoDeAcessos();
  if (!pode("dado.pessoalDoCliente", "editar")) return { ok: false, erro: "Sem permissão para Dados pessoais do cliente." };
  const { excluirArquivoDoCliente, listarArquivosDoCliente } = await import("@/lib/clientes/arquivos");
  const resultado = await excluirArquivoDoCliente(clienteId, arquivoId);
  if (!resultado.ok) return resultado;
  revalidatePath("/cadastros", "layout");
  return { ok: true, arquivos: JSON.parse(JSON.stringify(await listarArquivosDoCliente(clienteId))) };
}
