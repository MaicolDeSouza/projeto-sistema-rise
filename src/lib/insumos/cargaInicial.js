import { prisma } from "@/lib/db";
import { conferirInsumoNoSalvar } from "@/lib/insumos/cadastro";
import { TIPOS_UNICOS } from "@/lib/insumos/regras";

/**
 * A carga inicial dos insumos (spec 2026-12-03-insumos-design.md): os sete que o dono ja escolheu em 03/12/2026 (os
 * saquinhos zip N1, N2, N4 e N6 dos anuncios que ele mandou, a etiqueta couche 50x30 de 2 colunas, o ribbon de cera
 * 110 mm x 65 m e a etiqueta termica 10x15 do envio). Nascem com estoque 0 e sem minimo: a quantidade, o minimo, o
 * fornecedor com o link e o fator (pacote de 1.000, rolo de N) ficam com o dono, na tela, quando a compra chegar. As
 * caixas de envio tambem: cada uma e ligada a caixa cadastrada em Configuracoes > Envios, o que so ele sabe.
 *
 * Idempotente pelo codigo: SKU que ja existe (insumo ou nao) nao e tocado. Tipo de UM insumo so (etiqueta de estoque,
 * ribbon, etiqueta de envio) que ja tem insumo ativo tambem fica: o dono pode ter cadastrado a mao com outro codigo.
 * A criacao passa pela MESMA conferencia do Salvar do produto (`conferirInsumoNoSalvar`): as regras do cadastro valem
 * aqui sem copia.
 */

// O rendimento do ribbon e o da spec: cerca de 3.900 etiquetas no rolo de 65 m com a 50x30 em 2 colunas (cada linha
// de 2 etiquetas gasta uns 33 mm de fita). Se o rolo render diferente, o dono acerta no cadastro do produto.
const INSUMOS = [
  { sku: "N1", nome: "Saquinho zip N1 5×7", insumoTipo: "SAQUINHO_ZIP", insumoLarguraCm: 5, insumoAlturaCm: 7 },
  { sku: "N2", nome: "Saquinho zip N2 6×9", insumoTipo: "SAQUINHO_ZIP", insumoLarguraCm: 6, insumoAlturaCm: 9 },
  { sku: "N4", nome: "Saquinho zip N4 8,5×12", insumoTipo: "SAQUINHO_ZIP", insumoLarguraCm: 8.5, insumoAlturaCm: 12 },
  { sku: "N6", nome: "Saquinho zip N6 12×17,3", insumoTipo: "SAQUINHO_ZIP", insumoLarguraCm: 12, insumoAlturaCm: 17.3 },
  { sku: "ETQ-50X30", nome: "Etiqueta couchê 50×30 2 colunas", insumoTipo: "ETIQUETA_DE_ESTOQUE" },
  { sku: "RIBBON-110X65", nome: "Ribbon cera 110 mm × 65 m", insumoTipo: "RIBBON", insumoRendimento: 3900 },
  { sku: "ETQ-10X15", nome: "Etiqueta térmica 10×15", insumoTipo: "ETIQUETA_DE_ENVIO" },
];

/**
 * @param {{ confirmar?: boolean, prefixo?: string }} [opcoes]  sem `confirmar` so diz o que faria; `prefixo` e do teste
 * @returns {Promise<{ criar: string[], jaExistem: string[] }>}  os codigos, na ordem da lista
 */
export async function cargaInicialDeInsumos({ confirmar = false, prefixo = "" } = {}) {
  const criar = [];
  const jaExistem = [];
  for (const { sku: codigo, nome, ...campos } of INSUMOS) {
    const sku = `${prefixo}${codigo}`;
    const comOCodigo = await prisma.produto.findFirst({ where: { sku: { equals: sku, mode: "insensitive" } }, select: { id: true } });
    const doTipo = TIPOS_UNICOS.includes(campos.insumoTipo)
      ? await prisma.produto.findFirst({ where: { insumo: true, insumoTipo: campos.insumoTipo, ativo: true }, select: { id: true } })
      : null;
    if (comOCodigo || doTipo) {
      jaExistem.push(sku);
      continue;
    }
    criar.push(sku);
    if (!confirmar) continue;
    await prisma.$transaction(async (tx) => {
      const conferido = await conferirInsumoNoSalvar(tx, { dados: { insumo: true, ativo: true, ...campos } });
      if (!conferido.ok) throw new Error(`${sku}: ${Object.values(conferido.erros).join(" ")}`);
      // `gravar` traz os campos do insumo ja conferidos, a data de inicio (`insumoDesde`) e o rolo do ribbon em zero.
      await tx.produto.create({ data: { sku, tituloBase: `${prefixo}${nome}`, estoque: 0, ativo: true, ...conferido.gravar } });
    });
  }
  return { criar, jaExistem };
}

/**
 * A etiqueta de envio do Rise so desconta a 10x15 quando Configuracoes > Envios diz que ela sai na termica. O campo
 * nasceu vazio ("Não informado"); com a impressora termica comprada, a carga o marca. O que o dono ja escolheu (A4 ou
 * termica) nunca e trocado.
 *
 * @returns {Promise<{ marcar: boolean, atual: string | null }>}  `atual` = o que estava gravado antes
 */
export async function marcarEnvioNaTermica({ confirmar = false } = {}) {
  const config = await prisma.configDeFrete.findUnique({ where: { id: "frete" }, select: { formatoDeImpressao: true } });
  const atual = config?.formatoDeImpressao ?? null;
  // Sem a linha da configuracao (banco novo) nao ha o que marcar: ela nasce quando a tela de Envios e aberta.
  const marcar = Boolean(config) && !atual;
  if (marcar && confirmar) await prisma.configDeFrete.update({ where: { id: "frete" }, data: { formatoDeImpressao: "TERMICA" } });
  return { marcar, atual };
}
