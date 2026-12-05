# Estudo de importação (simulador de custo) — design

Data: 05/12/2026. Pedido do dono (Maicol) depois da análise do "Estudo de custos de importação - PR126-26.xlsx" da
CBW Assessoria para o pedido PC-0027 da NexMind.

## Intenção

A primeira importação da 4hobby (NexMind, China) foi orçada por uma consultoria (CBW) e deu ×4,26 sobre a mercadoria,
contra o ×2,2 que o dono usava de cabeça. A análise mostrou que a conta da CBW é correta e simples, e que a diferença era
o frete aéreo cobrado por volume (2 m³ = 334 kg cobrados para 90 kg reais). O dono quer **fazer esses estudos sozinho no
Rise**, sem pagar consultoria a cada cotação, comparando **aéreo, marítimo e courier** e os **três regimes tributários**.

## Metas

- Simulador próprio em **Compras › Estudos de importação**, com os estudos **salvos** no Rise.
- Itens entram de dois jeitos: **busca na lista do fornecedor** (produtos coletados da fonte, com preço em US$) e
  **"Iniciar estudo de importação"** a partir de um pedido de compra (cópia, sem vínculo vivo). Linha à mão também.
- **3 cenários** no mesmo estudo, mesmos itens: **Aéreo (carga)**, **Marítimo** e **Courier** (DHL/FedEx, regime de
  tributação simplificada). Cada cenário pode ser ligado ou desligado.
- Em cada cenário, o resultado pelos **3 regimes**: Simples Nacional, Lucro Presumido e Lucro Real.
- **Comparativo** lado a lado: total, multiplicador (total ÷ mercadoria em R$) e custo por peça.
- **Tabela de alíquotas por NCM** editável no Rise, semeada com os NCMs da aba "Planilha2" da CBW.
- **Modelos de despesas** salvos (ex. "Aéreo GRU → Caxias"), aplicáveis a um cenário.
- **PDF e Excel** do estudo.

## Não-metas

- **Não mexe em nada fora do estudo**: nem custo de produto, nem fator do fornecedor, nem pedido de compra (Opção 2 do
  dono). O pedido de origem fica só como referência.
- Não substitui o despachante (LI, DI/Duimp, Siscomex continuam com ele) nem classifica NCM.
- Não busca alíquotas na internet (Portal Único/TEC); a tabela é mantida à mão. Fica para depois, se o dono pedir.
- Sem ferramentas no MCP nesta fase.
- Sem CBS/IBS da reforma tributária: as alíquotas ficam editáveis para quando mudarem (2027).

## Anti-metas (falha mesmo funcionando)

- Para os mesmos dados da planilha da CBW, o total do Simples **tem que dar R$61.487,53**. Se não bater, está errado.
- Usar uma alíquota sem mostrar de onde veio (tabela de NCM, digitada na linha ou faltando).
- Esconder o peso cobrado: quando o volume manda no frete, a tela tem que dizer (o erro que motivou tudo isto).

## A conta (igual à da CBW; aba "Cálculo", linhas 201-351)

Por estudo: `taxa` (dólar; PTAX do dia pelo `cotacaoDoDia.js`, editável, com a data), `embalagemUsd` (opcional, rateada
pelo valor como o "Packaging cost" da CBW).

Por item i: `qtd`, `usd` (unitário, 4 casas), `ncm`, `pesoKg` (opcional, unitário), alíquotas `ii, ipi, pis, cofins,
icms` (copiadas da tabela de NCM ao entrar; editáveis na linha), `st` (sim/não) e `mva`.

### Aéreo e Marítimo (regime comum)

```
valorUsd_i   = usd_i × qtd_i + embalagemUsd × peso_i          (peso_i = fatia do item no rateio)
merc_i       = valorUsd_i × taxa
freteSeg_i   = (freteUsd + seguroUsd) × taxa × peso_i
CIF_i        = merc_i + freteSeg_i
II_i         = CIF_i × ii
IPI_i        = (CIF_i + II_i) × ipi
PIS_i        = CIF_i × pis
COFINS_i     = CIF_i × cofins
acess_i      = (soma das despesas marcadas "entra na base do ICMS", em R$) × peso_i
ICMS_i       = ((CIF_i + II_i + IPI_i + PIS_i + COFINS_i + acess_i) / (1 − icms)) × icms
ST_i         = st ? (((CIF+II+IPI+PIS+COFINS+acess)/(1−icms)) × (1+mva) × icms) − ICMS_i : 0
outras_i     = (soma das demais despesas, em R$) × peso_i
Simples_i    = CIF + II + IPI + PIS + COFINS + ICMS + ST + acess + outras
Presumido_i  = Simples_i − ICMS − IPI
Real_i       = Simples_i − IPI − PIS − COFINS − ICMS
```

`peso_i` = valorUsd do item ÷ valorUsd total (**rateio pelo valor**, como a CBW). Chave no estudo "ratear pelo peso":
usa `pesoKg × qtd`; só liga se todos os itens tiverem peso.

O ICMS-ST entra no Simples como a CBW faz (coluna O; o dono só preenche se souber que o NCM tem ST). Presumido e Real
descontam só o ICMS próprio, como a CBW.

**Frete do aéreo:** `pesoCobrado = max(pesoBrutoKg, volumeM3 × divisor)`, divisor padrão 167 (editável).
`freteUsd = pesoCobrado × tarifaUsdKg + taxas de origem em US$` (linhas do cenário). Quando `volumeM3 × divisor >
pesoBrutoKg`, a tela avisa: "cobrado por volume: 334 kg; a carga pesa 90 kg".

**Frete do marítimo (LCL):** `unidadesCobradas = max(volumeM3, pesoBrutoKg / 1000)` (W/M),
`freteUsd = unidadesCobradas × tarifaUsd + taxas de origem`. **AFRMM** = frete marítimo (com as linhas `FRETE`) × 8% em
R$, linha automática que entra na base do ICMS. (A aba Fretes da CBW, E29, somava a capatazia; a coluna marítima dela
não foi usada no PR126-26, e o AFRMM incide sobre o frete. Decidido no plano, 05/12/2026.)

**IOF:** percentual do cenário (padrão 3,5%) sobre o frete, como a CBW (B7 = frete × 3,5%). Chave para incluir também
a mercadoria. Fica como "outras despesas" (fora da base do ICMS).

**Despesas:** linhas `{nome, moeda: USD|BRL, valor, entra: FRETE|BASE_ICMS|OUTRAS}`:
- `FRETE` soma ao frete internacional e entra no valor aduaneiro (paga II, IPI, PIS, COFINS, ICMS e IOF). Na CBW são as
  taxas de origem dentro de B5 (`(334*8.5)+35+25+30+185+25+65+40.08`): US$405,08.
- `BASE_ICMS` = "Despesas acessórias" da CBW: só entra na base do ICMS. Na CBW, só o Siscomex (R$786,54).
- `OUTRAS` = "Outras despesas": custo sem imposto (desconsolidação, BL, THC, TRS, DTA, armazenagens, transporte nacional,
  ad valorem, despachantes, contrato de câmbio).
Padrão ao criar a linha: Siscomex e AFRMM em `BASE_ICMS`, o resto em `OUTRAS`.

**Arredondamento:** a conta corre sem arredondar (como o Excel) e só a tela/PDF/Excel arredondam a 2 casas; é o que
faz o total bater com o da CBW.

### Courier (regime de tributação simplificada, RTS)

Fonte: Receita Federal, "Remessas postal e expressa › Tributação" (consultado em 05/12/2026).

```
VA_usd   = mercadoriaUsd + freteUsd + seguroUsd                 (valor aduaneiro)
VA       = VA_usd × taxa
II       = VA × 60%                                             (qualquer NCM; PJ não tem desconto)
ICMS     = ((VA + II) / (1 − icmsRemessa)) × icmsRemessa        (icmsRemessa do cenário, padrão 17%)
total    = VA + II + ICMS + taxa do courier e demais linhas (R$)
```

Sem IPI, PIS, COFINS, Siscomex, despachante, armazenagem. Rateio por item igual ao regime comum.
**Aviso** quando `VA_usd > 3.000`: "passa do limite de US$3.000 do courier; não pode ir por remessa simplificada".
**Regimes no courier:** os três dão o mesmo total (sem crédito de nada), por segurança: não está confirmado que o ICMS
da remessa vira crédito. A tela diz isso numa linha.

Frete do courier: `pesoCobrado = max(pesoBrutoKg, volumeM3 × divisor)`, divisor padrão 200 (editável), `× tarifaUsdKg`.

## Telas

- **Compras › Estudos de importação** (cartão novo em `lib/compras/catalogo.js`): lista com cabeçalho filtrável, busca,
  100 por página, número `EI-0001`, título, fornecedor, data, mercadoria US$, melhor cenário e multiplicador.
  "Novo estudo". Excluir com **Desfazer**.
- **Estudo** (`/compras/importacao/[id]`), abas:
  - **Itens:** busca na lista do fornecedor (produtos coletados das fontes do fornecedor escolhido; preço US$ do
    `prices.original`), linha à mão, quantidade, US$, NCM, peso, alíquotas com a origem ("tabela", "editada",
    "sem NCM" em vermelho). Totais: US$, R$, peso.
  - **Aéreo / Marítimo / Courier:** ligado/desligado, peso bruto, m³, divisor, tarifa, seguro, IOF, linhas de despesa,
    "Aplicar modelo" e "Salvar como modelo". Mostra o peso cobrado e o resultado (Simples/Presumido/Real).
  - **Comparativo:** tabela cenário × regime (total, multiplicador) e, embaixo, custo por peça de cada item em cada
    cenário (regime escolhido num seletor, padrão Simples). Botões **PDF** e **Excel**.
- **Pedido de compra:** botão "Iniciar estudo de importação" copia itens (descrição, nome no fornecedor, produto,
  quantidade em unidades, preço US$ quando o fornecedor é em dólar; senão R$ ÷ taxa) e abre o estudo.
- **Tabela de NCM** (dentro de Estudos de importação, link "Alíquotas por NCM"): NCM, II, IPI, PIS, COFINS, ICMS,
  observação ("TEC", "LEBIT/BK"...), atualizada em. Semeada com os 50 NCMs da Planilha2 da CBW (ICMS 17%).
- Segue o Padrão visual das telas do CLAUDE.md.

## Dados (Prisma, migration aditiva)

- `EstudoImportacao`: id, numero (sequência EI-), titulo, fornecedorId?, pedidoDeCompraOrigemId?, cotacao, cotacaoData,
  cotacaoOrigem, embalagemUsd, rateio (`VALOR`|`PESO`), regimeDaVisao, observacao, excluidoEm?, criadoEm, atualizadoEm.
- `ItemEstudoImportacao`: estudoId, ordem, descricao, nomeNoFornecedor?, produtoId?, produtoColetadoId?, ncm?,
  quantidade, precoUsd (Decimal 12,4), pesoKg?, ii, ipi, pis, cofins, icms (Decimal 7,4), origemAliquotas, st, mva.
- `CenarioEstudoImportacao`: estudoId, tipo (`AEREO`|`MARITIMO`|`COURIER`), ativo, pesoBrutoKg, volumeM3, divisor,
  tarifaUsd, seguroUsd, iofPercentual, iofSobreMercadoria, icmsRemessa, despesas Json.
- `ModeloDespesasImportacao`: nome, tipo, despesas Json.
- `AliquotaNcm`: ncm (único), ii, ipi, pis, cofins, icms, observacao, atualizadoEm.

A conta fica em `src/lib/importacao/calculo.js`, **pura** (sem banco), devolvendo por cenário, por regime e por item.
O que se grava são as entradas; o resultado é sempre recalculado.

## Acesso

Tela nova `tela.compras.importacao` (ver/editar/excluir) no cadastro de acessos; exige `dado.custo` "ver", como os
Estudos de viabilidade.

## Testes (`teste:importacao`)

- Entradas da planilha da CBW (150 itens, taxa 5,6065, frete US$3.244,08, seguro 35, despesas da aba Fretes,
  despachantes 3.998, câmbio 25): Simples **R$61.487,53**, Presumido e Real iguais às somas das colunas Z e AE da CBW
  (R$49.473,92 e R$45.618,75), e custo unitário do item 1 R$13,68.
- O mesmo com 90 kg cobrados: **R$42.272,31** (o IOF acompanha o frete; a CBW o deixava preso ao frete de 334 kg, o que daria R$42.679,29).
- Aviso de peso cobrado por volume; AFRMM no marítimo; courier com o exemplo da Receita (R$500 + R$10 de frete:
  II R$306,00) e aviso dos US$3.000.
- Rateio pelo peso só com peso em todos os itens.
- Cópia a partir do pedido de compra não altera o pedido.

## Abordagens consideradas

1. **Tela no Rise com a conta numa biblioteca pura testada** — escolhida: salva os estudos, lê a lista do fornecedor e
   os pedidos, e a conta é conferida contra a CBW.
2. Gerar uma planilha Excel modelo pelo Rise — descartada: o estudo não ficaria salvo no Rise (pedido do dono).
3. Página fora do Rise (artifact) — descartada: não teria a lista do fornecedor nem os pedidos.

Escolhas do dono na conversa: simulador separado (não preso ao pedido); itens pela lista do fornecedor ou a partir de
um pedido; 3 cenários (aéreo, marítimo, courier); 3 regimes; resultado só no estudo (Opção 2), salvo no Rise.

## Decisões minhas (o dono pode corrigir)

- Rateio pelo valor como padrão, com chave para o peso.
- Courier sem crédito em nenhum regime.
- Despesas na base do ICMS: só Siscomex e AFRMM por padrão (como a CBW).
- IOF 3,5% só sobre o frete por padrão (como a CBW); o dono deve confirmar a alíquota com a consultoria.
- Divisores 167 (aéreo) e 200 (courier); marítimo W/M de 1 t = 1 m³.
- Excluir estudo com Desfazer; sem MCP nesta fase.

## Fica para quem constrói

Layout fino das abas, nomes de componentes, formato do Excel/PDF (seguir `exceljs`/`pdfkit` já usados), como a busca
encontra as fontes de um fornecedor.
