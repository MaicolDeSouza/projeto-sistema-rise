# Etiquetas de estoque (fase 1) — plano de implementação

> **Para quem executa:** execução **inline, sem subagentes** (preferência do dono desde 05/10/2026), com
> superpowers:executing-plans. Passos em caixa (`- [ ]`) para acompanhar.

**Objetivo:** lotes por chegada, saquinhos numerados no lote, a etiqueta 50×30 aprovada e a impressão direta na C3Tech
IT-200 por um programa do Rise no PC, com PDF de reserva.

**Arquitetura:** regras puras em `src/lib/etiquetas/` (código, desenho, linguagem da impressora), banco em quatro tabelas
novas, o lote nascendo dentro das transações que já lançam estoque (compra e produção), uma fila de impressão lida por um
programa no PC através de rotas com chave, e a rota pública `/q/<sku>` que redireciona para a loja.

**Tecnologia:** Next.js (do projeto), Prisma 7 + PostgreSQL, `sharp` e `pdfkit` (já instalados), e três dependências novas:
`bwip-js` (Code 128 e QR), `opentype.js` (texto em contorno) e `@fontsource/inter` (fonte Inter, OFL, com acentos).

**Spec:** [docs/superpowers/specs/2026-12-02-etiquetas-de-estoque-design.md](../specs/2026-12-02-etiquetas-de-estoque-design.md)
(aprovada pelo dono em 02/12/2026). Ler a spec antes de cada tarefa: o desenho da etiqueta e as regras do código moram lá.

## Restrições globais

- JavaScript, sem TypeScript. Identificadores e comentários **sem acento**; texto de tela **com acento**.
- Ler `node_modules/next/dist/docs/` antes de escrever rota, página ou ação (o `AGENTS.md` avisa que este Next mudou).
- Dependências com **versão exata** no `package.json`, como as demais.
- Migration nova: `prisma/migrations/20261202_etiquetas_de_estoque/`. O `migrate diff` vai propor apagar os três índices da
  busca ampla (`20261009_busca_ampla`): **tirar essas linhas** do SQL.
- Padrões do `CLAUDE.md`: Padrão visual (10 regras), `BolhaDeAjuda`, `propsDoFundo`, "Sair sem salvar?", `ConclusaoDoEnvio`
  só para envio que deu certo, `CabecalhoOrdenavel`, `NavegacaoDoTopo` ("100 por página"), `LembrarLista`, popup de
  exclusão listando os itens, `role="dialog"` em toda janela.
- Etiqueta: 50×30 mm, 2 colunas, 203 dpi (8 pontos/mm). Linha do rolo = 105×30 mm = **840×240 pontos**: margem lateral
  1,5 mm (12 pontos), etiqueta 400 pontos, espaço entre colunas 2 mm (16 pontos). Valores padrão de Configurações › Etiquetas.
- Barras: Code 128, módulo de 2 pontos, 6,5 mm de altura, largura máxima de **176 módulos** (início, dados, verificador e
  parada; sem as zonas de silêncio).
- Texto fixo da etiqueta: `Saiba mais` / `sobre o produto`. Lote como `Lote 3 - 1`. Código vendido como `100101_5 = 5un`.
- Commit só dos próprios arquivos (`git commit -- caminhos`); a árvore tem alterações de outras sessões. Sem push e sem
  deploy sem o ok do dono.
- Hook GateGuard: a 1ª edição de cada arquivo pede os 4 fatos; apresentar e repetir a mesma chamada.

## Foco da revisão

1. **Dois "Imprimir" ao mesmo tempo no mesmo lote** (duas abas, clique duplo): os números não podem repetir. → teste na
   Tarefa 6 com duas chamadas em paralelo.
2. **Programa do PC cai depois de pegar o trabalho:** a etiqueta não pode sair duas vezes sozinha; a tela mostra "sem
   confirmação" e oferece Reimprimir. → teste na Tarefa 7.
3. **Nome de 60 caracteres com palavra longa** (`ESP32-S3-WROOM-1-N16R8`, `Optoacoplador`): tem de caber em 3 linhas, reduzindo
   a letra até o piso; só corta com "…" abaixo do piso. → teste na Tarefa 2.
4. **SKU com letras e hífen** (`ZZ-ETQ-A`, `PL-2303`): o código bipado tem de ser lido de trás para frente, sem confundir o
   hífen do SKU com o separador. → teste na Tarefa 1.
5. **Lançamento desfeito depois de imprimir:** o lote fica desfeito e os saquinhos, cancelados; a janela não oferece mais
   imprimir nele. → teste na Tarefa 5.

---

### Tarefa 1: regras do código do saquinho

**Arquivos:**
- Criar: `src/lib/etiquetas/codigo.js`
- Criar: `scripts/teste-etiquetas.js` (molde de `scripts/teste-producao.js`: `register(resolver-alias)`, `conferir`, saída com
  código 1 se houver falha)
- Modificar: `package.json` (`"teste:etiquetas": "node scripts/teste-etiquetas.js"`, `bwip-js` em versão exata)

**Interfaces (produz):**
- `codigoDoSaquinho({ codigoVendido, lote, numero }) -> string` — `"100101_5-3-1"`.
- `modulosCode128(texto) -> number` — soma das larguras (`sbs`) de `bwipjs.raw({ bcid: "code128", text })`; conferir a API
  na versão instalada.
- `codigoDeBarras({ sku, unidades, lote, numero, sequencial }) -> { texto, forma: "normal" | "compacta" | "interno" }` —
  normal se `modulosCode128 <= 176`; senão compacta se `sku` é só dígitos com até 6, `unidades <= 999`, `lote <= 999` e
  `numero <= 9999` (`SKU(6) kit(3) lote(3) nº(4)`, com zeros à esquerda); senão `S${sequencial}`.
- `lerCodigoBipado(texto) -> { forma, codigoVendido?, sku?, unidades?, lote, numero } | { forma: "interno", sequencial } | null`
  — a forma normal é lida **de trás para frente** (os dois últimos grupos numéricos são lote e número; o resto é o código
  vendido, que pode ter hífen).
- `linhaDoCodigoVendido({ sku, unidades, unidadeDoProduto }) -> string` — `"100101_5 = 5un"`, `"100101 = 1un"`; unidade `UN`
  ou vazia vira `un`, as outras em minúsculas (`M` → `m`).
- `linhaDoLote({ lote, numero }) -> string` — `"Lote 3 - 1"`.
- `linkDoQr(sku, base) -> string` — `${base}/q/${encodeURIComponent(sku)}`, sem barra dupla.

- [ ] **Passo 1: escrever os testes**

```js
conferir("codigo normal", codigoDoSaquinho({ codigoVendido: "100101_5", lote: 3, numero: 1 }), "100101_5-3-1");
conferir("cabe", codigoDeBarras({ sku: "100101", unidades: 5, lote: 3, numero: 1, sequencial: 7 }).forma, "normal");
conferir("compacta", codigoDeBarras({ sku: "100101", unidades: 10, lote: 12, numero: 103, sequencial: 7 }),
  { texto: "1001010100120103", forma: "compacta" });
conferir("interno", codigoDeBarras({ sku: "ZZ-ETQ-LONGO-A", unidades: 10, lote: 12, numero: 103, sequencial: 7 }).texto, "S7");
conferir("ler normal", lerCodigoBipado("100101_5-3-1"), { forma: "normal", codigoVendido: "100101_5", lote: 3, numero: 1 });
conferir("ler sku com hifen", lerCodigoBipado("PL-2303_10-2-14"), { forma: "normal", codigoVendido: "PL-2303_10", lote: 2, numero: 14 });
conferir("ler compacta", lerCodigoBipado("1001010100120103"), { forma: "compacta", sku: "100101", unidades: 10, lote: 12, numero: 103 });
conferir("ler interno", lerCodigoBipado("S7"), { forma: "interno", sequencial: 7 });
conferir("ler lixo", lerCodigoBipado("abc"), null);
conferir("linha un", linhaDoCodigoVendido({ sku: "100101", unidades: 5, unidadeDoProduto: "UN" }), "100101_5 = 5un");
conferir("linha 1", linhaDoCodigoVendido({ sku: "100101", unidades: 1, unidadeDoProduto: null }), "100101 = 1un");
conferir("linha metro", linhaDoCodigoVendido({ sku: "930303", unidades: 5, unidadeDoProduto: "M" }), "930303_5 = 5m");
conferir("lote", linhaDoLote({ lote: 3, numero: 1 }), "Lote 3 - 1");
conferir("qr", linkDoQr("100101", "https://rise.4hobby.com.br/"), "https://rise.4hobby.com.br/q/100101");
conferir("12 simbolos cabem", modulosCode128("100101_5-3-1") <= 176, true);
```

- [ ] **Passo 2:** `npm run teste:etiquetas` → FALHA (módulo não existe).
- [ ] **Passo 3:** `npm install --save-exact bwip-js` e escrever `codigo.js` com as assinaturas acima (`codigoVendido` de
  `src/lib/pedidos/codigo.js` monta o `sku_N`).
- [ ] **Passo 4:** `npm run teste:etiquetas` → todas `ok`.
- [ ] **Passo 5:** commit `feat(etiquetas): regras do codigo do saquinho` (só os arquivos da tarefa e o `package-lock.json`).

### Tarefa 2: desenho da etiqueta (imagem e PDF)

**Arquivos:**
- Criar: `src/lib/etiquetas/desenho.js`
- Modificar: `scripts/teste-etiquetas.js`, `package.json` (`opentype.js`, `@fontsource/inter`, versões exatas)

**Interfaces:**
- Consome: `codigoDeBarras`, `linhaDoCodigoVendido`, `linhaDoLote`, `linkDoQr` (Tarefa 1).
- Produz:
  - `MEDIDAS_PADRAO = { larguraMm: 50, alturaMm: 30, colunas: 2, margemLateralMm: 1.5, espacoEntreColunasMm: 2, dpi: 203 }`.
  - `quebrarNome(nome, { larguraPontos, fonte }) -> { linhas: string[], tamanho: number }` — até 3 linhas, quebra por
    palavra; palavra maior que a linha quebra dentro dela; reduz o tamanho de 20 pontos (~2,5 mm) até o piso de 16 pontos
    (2 mm) antes de cortar com "…".
  - `async desenharLinha(etiquetas, medidas = MEDIDAS_PADRAO) -> { largura, altura, bits: Buffer }` — `etiquetas` é uma lista
    de até `colunas` objetos `{ nome, sku, unidades, unidadeDoProduto, localizacao, lote, numero, codigoDeBarras, linkQr }`
    (posição vazia = etiqueta em branco); `bits` em 1 bit por ponto, linha a linha, **1 = ponto preto**, largura arredondada
    para múltiplo de 8.
  - `async pngDaLinha(etiquetas, medidas) -> Buffer` — para pré-visualização e conferência.
  - `async pdfDasEtiquetas(listaDeEtiquetas, medidas) -> Buffer` — uma página de 105×30 mm por linha, com o PNG da linha
    (pdfkit).

Como desenhar: montar um SVG da linha com o texto em `<path>` (opentype.js, Inter 400 e 700 dos `.woff` de
`@fontsource/inter/files/inter-latin-*-normal.woff`), barras e QR de `bwipjs.toSVG` (`bcid: "code128"` com `height` 6,5 mm e
`includetext: false`; `bcid: "qrcode"`, `eclevel: "M"`), rasterizar com `sharp` em cinza e limiarizar em 128. Posições
conforme a tabela "A etiqueta" da spec (código vendido em posição fixa, caixa preta da localização que some sem localização).

- [ ] **Passo 1: testes**

```js
const linha = await desenharLinha([etq("Módulo Relé 1 Canal 5V 10A com Optoacoplador para Arduino R3"), etq("Sensor de gás MQ-2")]);
conferir("tamanho da linha", [linha.largura, linha.altura], [840, 240]);
conferir("bits", linha.bits.length, (840 / 8) * 240);
conferir("60 caracteres em 3 linhas", quebrarNome("Conector JST-XH 2 Vias Fêmea com Cabo 20cm 22AWG Kit 10 Pçs", opcoes).linhas.length <= 3, true);
conferir("palavra longa", quebrarNome("ESP32-S3-WROOM-1-N16R8 Módulo WiFi Bluetooth Dual Core 240MHz", opcoes).linhas.every((l) => !l.endsWith("…")), true);
conferir("piso", quebrarNome("x".repeat(120), opcoes).tamanho, 16);
conferir("pdf", (await pdfDasEtiquetas([etq("A"), etq("B"), etq("C")])).subarray(0, 4).toString(), "%PDF");
```

  e gravar `dados/diag/etiquetas-amostra.png` (as 4 etiquetas do último desenho aprovado) para conferência visual.
- [ ] **Passo 2:** rodar → FALHA.
- [ ] **Passo 3:** instalar as duas dependências e escrever `desenho.js`.
- [ ] **Passo 4:** rodar → `ok`; abrir `dados/diag/etiquetas-amostra.png` e comparar com o desenho aprovado (arranjo, tamanhos
  relativos, acentos). Diferença de arranjo = corrigir antes do commit.
- [ ] **Passo 5:** commit `feat(etiquetas): desenho da etiqueta em imagem e PDF`.

### Tarefa 3: linguagem da impressora

**Arquivos:** criar `src/lib/etiquetas/linguagem.js`; modificar `scripts/teste-etiquetas.js`.

**Interfaces (produz):**
- `bytesTspl(linhas, medidas) -> Buffer` — por linha: `SIZE 105 mm,30 mm`, `GAP 3 mm,0 mm`, `DIRECTION 1`, `CLS`,
  `BITMAP 0,0,105,240,0,<bytes>`, `PRINT 1,1`. No `BITMAP` do TSPL **0 = preto**: inverter os bits do desenho.
- `bytesZpl(linhas, medidas) -> Buffer` — por linha: `^XA^PW840^LL240^FO0,0^GFA,<total>,<total>,105,<hex>^FS^XZ`.
- `bytesDaLinguagem(linguagem, linhas, medidas) -> Buffer` — `"TSPL" | "ZPL"`.

- [ ] **Passo 1: testes** — uma linha de 840×240 com um ponto preto no canto: o TSPL começa com `SIZE 105 mm,30 mm`, traz
  `BITMAP 0,0,105,240,0,` e o primeiro byte do bitmap é `0x7F`; o ZPL traz `^GFA,25200,25200,105,` e começa com `80`.
- [ ] **Passo 2:** rodar → FALHA. **Passo 3:** escrever. **Passo 4:** rodar → `ok`.
- [ ] **Passo 5:** commit `feat(etiquetas): bytes TSPL e ZPL da linha de etiquetas`.

### Tarefa 4: tabelas

**Arquivos:** modificar `prisma/schema.prisma`; criar `prisma/migrations/20261202_etiquetas_de_estoque/migration.sql`.

Modelos (nomes de coluna livres; estes campos e restrições são decisão):

```prisma
enum OrigemDoLote { INICIAL COMPRA PRODUCAO MANUAL }
enum SituacaoDoTrabalho { PENDENTE IMPRIMINDO IMPRESSO FALHOU SEM_CONFIRMACAO }
enum TipoDoTrabalho { SAQUINHOS TESTE }
enum LinguagemDaImpressora { TSPL ZPL }

model LoteDeEstoque {
  // id cuid; produtoId (Produto, Cascade); numero Int; origem OrigemDoLote; quantidade Int (pecas)
  // lancamentoId String? @unique; ordemDeProducaoId String? @unique; observacao String?; criadoPor String?
  // criadoEm DateTime @default(now()); desfeitoEm DateTime?
  // @@unique([produtoId, numero])
}
model Saquinho {
  // id cuid; sequencial Int @unique @default(autoincrement()); loteId (LoteDeEstoque, Cascade); numero Int; unidades Int
  // codigo String @unique; codigoDeBarras String; criadoEm; impressoEm DateTime?; reimpressoes Int @default(0)
  // canceladoEm DateTime?; criadoPor String?
  // @@unique([loteId, numero])
}
model TrabalhoDeImpressao {
  // id cuid; tipo TipoDoTrabalho; saquinhoIds String[]; bytes Bytes?; linguagem LinguagemDaImpressora; impressora String?
  // situacao SituacaoDoTrabalho @default(PENDENTE); erro String?; pedidoPor String?; criadoEm; pegoEm DateTime?; terminadoEm DateTime?
  // @@index([situacao, criadoEm])
}
model ConfigDeEtiquetas {
  // id String @id @default("etiquetas"); medidas do rolo com os padroes de MEDIDAS_PADRAO; linguagem @default(TSPL)
  // impressora String?; destinoQr String @default("loja"); destinoFixo String?; chaveHash String?
  // programaSinalEm DateTime?; programaVersao String?; programaImpressoras Json?
}
```

- [ ] **Passo 1:** escrever os modelos (relações de volta em `Produto`).
- [ ] **Passo 2:** gerar o SQL com `prisma migrate diff`, **tirar os `DROP INDEX` da busca ampla**, acrescentar a semente da
  linha `ConfigDeEtiquetas` (`id = 'etiquetas'`).
- [ ] **Passo 3:** `npx prisma migrate deploy` no banco do PC e `npx prisma generate` → sem erro; `npm run teste:acessos` e
  `npm run teste:compras` continuam passando.
- [ ] **Passo 4:** commit `feat(etiquetas): tabelas de lote, saquinho, fila de impressao e configuracao`.

### Tarefa 5: lotes

**Arquivos:**
- Criar: `src/lib/etiquetas/lotes.js`, `scripts/etiquetas-lote-inicial.js`
- Modificar: `src/lib/compras/lancamento.js` (`lancarEstoqueDoItem`, `desfazerUltimoLancamento`),
  `src/lib/producao/banco.js` (`concluir`), `scripts/teste-etiquetas.js`

**Interfaces (produz):**
- `async criarLoteNaTransacao(tx, { produtoId, origem, quantidade, lancamentoId, ordemDeProducaoId, observacao, criadoPor })
  -> { id, numero }` — trava a linha do produto (`SELECT ... FOR UPDATE`) e numera com o maior + 1.
- `async desfazerLoteDoLancamento(tx, lancamentoId) -> { saquinhosCancelados: number }` — marca `desfeitoEm` e cancela os
  saquinhos vivos do lote.
- `async criarLoteManual(produtoId, { quantidade, observacao, criadoPor }) -> { ok, lote } | { ok: false, erro }` — quantidade
  inteira ≥ 1.
- `async lotesDoProduto(produtoId) -> Array<{ id, numero, origem, quantidade, criadoEm, desfeitoEm, comEtiqueta, numeroDoPedido?, numeroDaOrdem? }>`
  — o mais recente primeiro; `comEtiqueta` = soma de `unidades` dos saquinhos não cancelados.
- Script: `node scripts/etiquetas-lote-inicial.js --simular | --confirmo` cria o lote 1 (INICIAL, quantidade = estoque de
  hoje) para todo produto com estoque > 0 e sem lote, fora `servico` e fora kit de estoque calculado; idempotente.

Ligações: em `lancarEstoqueDoItem`, logo depois do `lancamentoDoItemDeCompra.create`, `criarLoteNaTransacao(tx, { origem:
"COMPRA", quantidade: unidadesNoRise(valida.quantidade, item), lancamentoId: lancamento.id })` e devolver `loteId` no
resultado. Em `desfazerUltimoLancamento`, depois de marcar `desfeitoEm`, `desfazerLoteDoLancamento(tx, ultimo.id)`. Em
`concluir`, depois do `ordemDeProducao.update`, lote `PRODUCAO` com a quantidade produzida.

- [ ] **Passo 1: testes** (produtos `ZZ-ETQ-*`, apagados no começo e no fim; Bling falso como no `teste-compras.js`):
  - primeira chegada de um produto sem lote → lote 1; segunda → lote 2;
  - script `--confirmo` num produto com estoque e sem lote → lote 1 INICIAL; rodar de novo → nada; chegada depois → lote 2;
  - desfazer o lançamento com 2 saquinhos impressos → lote com `desfeitoEm`, os 2 saquinhos com `canceladoEm`
    (**Foco da revisão 5**); o lote seguinte é o 3, não reaproveita o 2;
  - concluir ordem de produção → lote PRODUCAO com a quantidade produzida;
  - lote manual com quantidade 0 → recusa.
- [ ] **Passo 2:** rodar → FALHA. **Passo 3:** escrever e ligar. **Passo 4:** `teste:etiquetas`, `teste:compras`,
  `teste:producao` e `teste:aliexpress` → todos passam.
- [ ] **Passo 5:** commit `feat(etiquetas): lote por chegada, producao e manual; lote 1 do estoque antigo`.

### Tarefa 6: saquinhos

**Arquivos:** criar `src/lib/etiquetas/saquinhos.js`; modificar `scripts/teste-etiquetas.js`.

**Interfaces (produz):**
- `validarLinhas(linhas) -> { ok, linhas } | { ok: false, erro }` — `[{ unidades, quantos }]`, inteiros ≥ 1, junta tamanhos
  repetidos, total de saquinhos ≤ 500 por vez.
- `async criarSaquinhos(loteId, linhas, { criadoPor }) -> { ok, saquinhos: Saquinho[] } | { ok: false, erro }` — trava a
  linha do lote, recusa lote desfeito, numera a partir do maior + 1 na ordem das linhas, grava `codigo` (forma normal) e
  `codigoDeBarras` (Tarefa 1).
- `async saquinhosDoLote(loteId) -> Saquinho[]`; `async cancelarSaquinhos(ids) -> { cancelados }`;
  `async marcarReimpressao(ids) -> void` (soma 1 em `reimpressoes`).
- `async tamanhosSugeridos(produtoId) -> number[]` — `[1, ...unidades dos irmãos]` de `irmaosDosProdutosML([produtoId])`
  (`src/lib/canaisDeVenda/ml/banco.js`), sem repetidos, em ordem.
- `async dadosParaDesenho(saquinhoIds) -> etiquetas[]` — o formato de `desenharLinha`, na ordem dos números, com o link do
  QR pelo `APP_URL_PUBLICA`.

- [ ] **Passo 1: testes:** 20 de 5 un. e 10 de 10 un. num lote → números 1 a 30, códigos `ZZ-ETQ-1_5-1-1` … `ZZ-ETQ-1_10-1-30`;
  **duas `criarSaquinhos` em paralelo no mesmo lote (Foco da revisão 1)** → 2 × N números distintos e seguidos; cancelar o 3 →
  o próximo continua do maior; lote desfeito → recusa; `validarLinhas([{ unidades: 0, quantos: 1 }])` → recusa.
- [ ] **Passo 2:** FALHA. **Passo 3:** escrever. **Passo 4:** `ok`.
- [ ] **Passo 5:** commit `feat(etiquetas): saquinhos numerados no lote`.

### Tarefa 7: fila de impressão, chave e rotas do programa

**Arquivos:**
- Criar: `src/lib/etiquetas/fila.js`, `src/lib/etiquetas/chave.js`, `src/lib/etiquetas/config.js`,
  `src/app/api/impressao/sinal/route.js`, `src/app/api/impressao/proximo/route.js`, `src/app/api/impressao/resultado/route.js`
- Modificar: `deploy/caddy/Caddyfile`, `scripts/teste-etiquetas.js`

**Interfaces (produz):**
- `config.js`: `async lerConfigDeEtiquetas() -> config` e `async salvarConfigDeEtiquetas(dados) -> { ok } | { ok: false, erros }`
  (medidas entre 10 e 120 mm, colunas 1 a 3).
- `chave.js` (molde de `src/lib/compras/aliexpress/chave.js`, mas o hash em `ConfigDeEtiquetas.chaveHash`):
  `async gerarChaveDaImpressora() -> { chave }` (`rise_imp_…`), `async conferirChaveDaImpressora(request) -> { ok } | { ok: false, status: 401, erro }`.
- `fila.js`:
  - `async enfileirarSaquinhos(saquinhoIds, { pedidoPor }) -> { ok, trabalhoId }` e `async enfileirarTeste({ pedidoPor })`
    — desenha (Tarefa 2), converte (Tarefa 3) e grava `bytes`.
  - `async pegarProximoTrabalho(agora) -> { id, impressora, bytes } | null` — primeiro passa a `SEM_CONFIRMACAO` todo
    `IMPRIMINDO` com `pegoEm` há mais de **2 min**; depois `UPDATE … WHERE id = (SELECT … FOR UPDATE SKIP LOCKED)` para
    `IMPRIMINDO`.
  - `async registrarResultado(id, { ok, erro }) -> void` — `IMPRESSO` (grava `impressoEm` dos saquinhos que ainda não têm)
    ou `FALHOU`; apaga `bytes` em qualquer fim.
  - `async registrarSinal({ versao, impressoras }) -> void`; `async estadoDoTrabalho(id) -> { situacao, erro }`;
    `async estadoDaImpressora(agora) -> { conectada: boolean, sinalEm, pendentes }` (conectada = sinal há menos de 30 s).
- Rotas (POST `sinal` e `resultado`, GET `proximo` com 204 quando vazio e os bytes em base64), todas com
  `conferirChaveDaImpressora` primeiro.
- Caddy: bloco `@programaDeImpressao { path /api/impressao/sinal /api/impressao/proximo /api/impressao/resultado }` antes do
  ramo com login, no molde de `@extensaoAliExpress`.

- [ ] **Passo 1: testes:** chave errada → 401; enfileirar → `proximo` devolve os bytes e o trabalho fica `IMPRIMINDO`; segundo
  `proximo` → vazio; `resultado ok` → `IMPRESSO`, saquinhos com `impressoEm`, `bytes` nulo; **trabalho pego e sem resultado,
  `agora` + 3 min → `SEM_CONFIRMACAO` e nunca volta a `PENDENTE` (Foco da revisão 2)**; o Caddyfile tem o bloco com os três
  caminhos exatos.
- [ ] **Passo 2:** FALHA. **Passo 3:** escrever (ler os docs de route handler do Next antes). **Passo 4:** `ok`;
  `npm run teste:mcp` (confere o Caddyfile) continua passando.
- [ ] **Passo 5:** commit `feat(etiquetas): fila de impressao e rotas do programa do PC`.

### Tarefa 8: programa de impressão no PC

**Arquivos:**
- Criar: `scripts/impressao-pc.js`, `scripts/impressao-pc/imprimir-cru.ps1`
- Modificar: `package.json` (`"impressao:pc": "node scripts/impressao-pc.js"`), `.env.example` (`RISE_IMPRESSAO_URL`,
  `RISE_IMPRESSAO_CHAVE`)

Comportamento: a cada 2 s manda o sinal (versão e impressoras de `Get-Printer | ConvertTo-Json`), pede o próximo trabalho,
escreve os bytes crus na impressora pelo `imprimir-cru.ps1` (`winspool.drv`: `OpenPrinter`, `StartDocPrinter` com tipo
`RAW`, `WritePrinter`) e devolve o resultado. `--arquivo=<pasta>` grava `<id>.prn` em vez de imprimir (teste sem a IT-200).
Log em `dados/logs/impressao-pc-AAAA-MM-DD.log`. Ctrl+C encerra. Sem a chave no `.env`, sai com a mensagem. **Ligar com o
Windows** (tarefa do Agendador "Sistema Rise - Impressão" ao fazer logon) só com o ok do dono: muda configuração do PC.

- [ ] **Passo 1:** com o `npm run dev` no ar, gerar a chave (Tarefa 10 ou um script de uso único), pôr no `.env` do PC,
  enfileirar um teste e rodar `npm run impressao:pc -- --arquivo=dados/diag/prn` → aparece um `.prn` que começa com
  `SIZE 105 mm,30 mm` e o trabalho fica `IMPRESSO`.
- [ ] **Passo 2:** derrubar o programa no meio (sem resultado) → depois de 2 min a tela mostra "sem confirmação".
- [ ] **Passo 3:** commit `feat(etiquetas): programa de impressao no PC`.

### Tarefa 9: rota pública do QR

**Arquivos:** criar `src/app/q/[codigo]/route.js`, `src/lib/etiquetas/destinoDoQr.js`; modificar `deploy/caddy/Caddyfile`,
`scripts/teste-etiquetas.js`.

**Interfaces (produz):** `async destinoDoQr(codigo) -> string` — destino `"fixo"` com endereço → ele; senão o
`urlLojaIntegrada` do produto pelo SKU (sem diferença de maiúsculas); sem produto, sem página ou SKU inválido → a página
inicial da loja (`LI_DOMINIO`). A rota responde **302** e nada mais. Caddy: `@qrPublico { method GET HEAD; path_regexp
^/q/[A-Za-z0-9_.-]{1,64}$ }` antes do ramo com login.

- [ ] **Passo 1: testes:** produto com página → a página; sem página → a loja; código inexistente e `../x` → a loja; destino
  fixo → ele; o Caddyfile tem o bloco.
- [ ] **Passo 2:** FALHA. **Passo 3:** escrever. **Passo 4:** `ok`; abrir `https://localhost:3000/q/100101` no navegador →
  cai na página do produto.
- [ ] **Passo 5:** commit `feat(etiquetas): link publico do QR`.

### Tarefa 10: acessos e Configurações › Etiquetas

**Arquivos:**
- Modificar: `src/lib/acessos/recursos.js` (`sub("tela.estoque.etiquetas", "Estoque › Etiquetas", "tela.estoque")` depois do
  Mapa; `sub("tela.configuracoes.etiquetas", "Configurações › Etiquetas", "tela.configuracoes")`), `src/app/configuracoes/page.jsx`
  (cartão), `src/lib/saude/regras.js` e `src/lib/saude/coletar.js` (linha "Impressora de etiquetas")
- Criar: `src/app/configuracoes/etiquetas/page.jsx`, `src/app/configuracoes/etiquetas/acoes.js`,
  `src/components/etiquetas/FormularioDeEtiquetas.jsx`

Tela: medidas do rolo, linguagem (TSPL/ZPL), impressora (lista das que o programa mandou), destino do QR, "Gerar chave" (mostra
a chave **uma vez**), estado do programa e **Imprimir teste** (ação principal; enfileira o teste). Ações:
`salvarConfigDeEtiquetasAcao(dados)`, `gerarChaveDaImpressoraAcao()`, `imprimirTesteAcao()`, todas conferindo
`tela.configuracoes.etiquetas` editar como as outras ações de Configurações. Saúde: `avaliarImpressora({ sinalEm, pendentes },
agora)` → `info` "Programa não instalado" sem sinal nunca; `atencao` com trabalho pendente e sinal há mais de 5 min; `ok`.

- [ ] **Passo 1: testes:** `avaliarImpressora` nos três casos; `teste:acessos` com os dois recursos novos (o guarda estático
  de `src/app` passa).
- [ ] **Passo 2:** FALHA. **Passo 3:** escrever. **Passo 4:** `teste:etiquetas`, `teste:acessos`, `teste:saude` → passam; na
  tela (largura de notebook): salvar medidas, gerar chave, Imprimir teste com o programa em `--arquivo`.
- [ ] **Passo 5:** commit `feat(etiquetas): configuracoes do rolo, chave da impressora e Saude`.

### Tarefa 11: Estoque › Etiquetas e a janela

**Arquivos:**
- Criar: `src/lib/etiquetas/lista.js`, `src/app/estoque/etiquetas/page.jsx`, `src/app/estoque/etiquetas/acoes.js`,
  `src/app/api/etiquetas/pdf/route.js`, `src/components/etiquetas/JanelaEtiquetas.jsx`, `src/components/etiquetas/TabelaDeEtiquetas.jsx`
- Modificar: `src/app/estoque/page.jsx` (cartão "Etiquetas", ícone `Tags`, `veEtiquetas`), `src/app/acoes-cartoes.js` se o mapa
  de recursos pedir, `scripts/teste-etiquetas.js`

**Interfaces:**
- `async listarProdutosParaEtiquetas({ busca, ordenar, direcao, pagina, porPagina }) -> { linhas, total }` — produtos com
  estoque > 0 (fora serviço), colunas `sku`, `nome`, `localizacao`, `estoque`, `comEtiqueta`; ordena por qualquer uma no banco.
- Ações (conferem `tela.estoque.etiquetas`; ver para ler, editar para o resto): `lerJanelaDeEtiquetasAcao(produtoId, loteId)` →
  produto, lotes, tamanhos sugeridos, saquinhos do lote e estado da impressora; `criarLoteManualAcao(produtoId, dados)`;
  `imprimirSaquinhosAcao(loteId, linhas)` → cria os saquinhos e enfileira; `reimprimirSaquinhosAcao(ids)`;
  `cancelarSaquinhosAcao(ids)`; `estadoDoTrabalhoAcao(id)`.
- PDF: `GET /api/etiquetas/pdf?ids=a,b` (com login e o acesso) → `pdfDasEtiquetas`; grava `impressoEm` de quem não tem.

Janela (`role="dialog"`, `propsDoFundo`): abas **Imprimir** e **Saquinhos**, como na seção 3 da spec. Imprimir: seletor de
lote (número, data, origem, peças; lote desfeito não aparece), "Novo lote manual", linhas sugeridas e "outro tamanho", "N de M
peças do lote" com aviso âmbar quando passa, **Imprimir N etiquetas** (único botão principal), rodapé com o estado da impressora
e "Baixar PDF". Depois de imprimir, acompanha o trabalho: `IMPRESSO` → `ConclusaoDoEnvio`; `FALHOU`/`SEM_CONFIRMACAO` → faixa
vermelha/âmbar na janela com Reimprimir. Saquinhos: tabela com número, tamanho, impresso em, situação; Reimprimir e Cancelar
(popup listando os códigos).

- [ ] **Passo 1: testes:** `listarProdutosParaEtiquetas` ordenando por localização e com busca; `comEtiqueta` ignora cancelados.
- [ ] **Passo 2:** FALHA. **Passo 3:** escrever (docs do Next para página e server action antes). **Passo 4:** `ok`; na tela:
  abrir pelo cartão, imprimir 3 saquinhos (programa em `--arquivo`), ver a conclusão, reimprimir 1, cancelar 1, baixar o PDF e
  conferir as 4 etiquetas com o desenho aprovado; passar por `ecc:make-interfaces-feel-better`.
- [ ] **Passo 5:** commit `feat(etiquetas): tela Estoque > Etiquetas e janela de impressao`.

### Tarefa 12: atalhos na compra e em Produtos

**Arquivos:** modificar `src/components/compras/EditorDoPedidoCompleto.jsx`, `src/components/compras/PopupLancarEstoque.jsx`,
`src/components/compras/PopupLancarTodos.jsx`, o menu ⋮ da lista de Produtos (achar pelo item "Ajustar estoque"), e a página
que os monta (para passar `podeEtiquetas`).

- Item de compra com lançamento vivo → botão **Etiquetas** na linha, que abre a `JanelaEtiquetas` no lote daquele lançamento
  (`lancamentoId` → lote). Depois de lançar, o resultado já traz o `loteId` (Tarefa 5).
- Menu ⋮ de Produtos → "Etiquetas" abre a janela do produto.
- Os dois só para quem vê `tela.estoque.etiquetas`.

- [ ] **Passo 1:** na tela, com o banco do PC: lançar 1 item de um pedido de teste, clicar Etiquetas → janela no lote certo;
  o mesmo pelo menu ⋮; login sem o acesso não vê os botões ("Ver como").
- [ ] **Passo 2:** `teste:compras` e `teste:acessos` → passam.
- [ ] **Passo 3:** commit `feat(etiquetas): atalhos no pedido de compra e na lista de Produtos`.

### Tarefa 13: fechamento

- [ ] **Passo 1:** `npm run lint` sem erro novo; `teste:etiquetas`, `teste:compras`, `teste:producao`, `teste:acessos`,
  `teste:saude`, `teste:mcp`, `teste:aliexpress` e os 4 do ritual de fim de sessão (memória "Ritual de fim de sessão").
- [ ] **Passo 2:** `CLAUDE.md`: linha do Estoque na tabela "Estado", seção "Etiquetas de estoque (02/12/2026)" (o que existe, o
  programa do PC, o lote 1 do estoque antigo, o que não foi medido na IT-200) e as linhas `teste:etiquetas`, `impressao:pc` e
  `etiquetas-lote-inicial` em "Rodar".
- [ ] **Passo 3:** commit `docs: etiquetas de estoque no CLAUDE.md`.
- [ ] **Passo 4:** entregar ao dono com "O que foi feito" + "Testes que fazer", com links; pedir o ok para o deploy (migration
  com backup antes, a linha nova do Caddy) e para rodar o `etiquetas-lote-inicial.js --confirmo` **na VPS**.

### Tarefa 14: primeira impressão na IT-200 (quando a impressora chegar)

Com o dono, no PC da impressora: instalar o driver, rodar `npm run impressao:pc`, escolher a impressora em Configurações ›
Etiquetas e **Imprimir teste**. Conferir: alinhamento das duas colunas (ajustar margem e espaço), nitidez das barras com o
leitor, o QR com dois celulares (se falhar em minúsculas, testar maiúsculas), acentos e a caixa preta. Se o TSPL falhar,
trocar para ZPL; se os dois falharem, o PDF resolve enquanto se investiga. Anotar o resultado no `CLAUDE.md`.
