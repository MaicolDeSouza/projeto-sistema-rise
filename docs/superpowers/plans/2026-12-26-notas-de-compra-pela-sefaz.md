# Notas de compra pela SEFAZ: plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline, sem subagentes: preferência do dono).

**Goal:** as notas emitidas contra o CNPJ da loja entram sozinhas no Rise e a certa se liga ao pedido de compra.

**Architecture:** um cliente SOAP que só consulta, regras puras (ler, parar, ligar), um banco que grava o lote e o cursor na
mesma transação e liga pelo `anexarNotaFiscal` de hoje; tela, worker e MCP chamam as mesmas funções.

**Tech Stack:** Next 16, Prisma 7, Postgres, node-forge (já instalado), `node:https`, `node:zlib`. Nenhuma dependência nova.

**Spec:** `docs/superpowers/specs/2026-12-26-notas-de-compra-pela-sefaz-design.md`

## Global Constraints

- Nenhuma função de manifestação existe no código. Nada escreve na SEFAZ.
- `SEFAZ_NOTAS` diferente de `true`: nenhuma chamada sai (`SefazDesligada`), nem pelo botão.
- `ultNSU` inicial `000000000003835`; nunca 0. 3 s entre chamadas, teto de 30, 4h de Brasília, 1 h de espera do botão.
- 656 ou erro: `proximaPermitidaEm` = 4h do dia seguinte. 137: 1 h.
- O `.pfx`, a senha e o XML inteiro nunca vão a log.
- Valor da nota só para quem tem `dado.custo`. Leitura `tela.compras.pedidos` ver; escrita, editar.
- Texto de tela com acento, dinheiro sem espaço, identificadores sem acento.

## Review Focus

- A resposta cai no meio da fila: o que já veio fica gravado e o cursor aponta para o último lote inteiro (Tarefa 2).
- O dono apaga no pedido uma nota ligada pela SEFAZ: ela volta para "Sem pedido" e a rotina não a liga de novo (Tarefa 3).
- O pedido com nota é excluído ou absorvido: a nota recebida continua, sem pedido (Tarefa 3).
- Duas leituras ao mesmo tempo, botão e rotina: só uma consulta (Tarefa 2).
- Nota de venda do ML com `xPed` de uma compra ainda não lida: espera, e liga na leitura seguinte (Tarefa 3).

## Tarefa 1: esquema e regras puras

**Files:** `prisma/schema.prisma`, `prisma/migrations/20261227_notas_de_compra_sefaz/`, `src/lib/compras/sefaz/regras.js`,
`scripts/teste-notas-sefaz.js`, `package.json` (`teste:notas-sefaz`).

**Produces:**
- `NotaRecebida { id, chave @unique, nsu, numero, serie, emitenteCnpj, emitenteNome, emitidaEm, valorTotal, xml?, itens Json, numerosDoML String[], canceladaEm?, situacao PENDENTE|LIGADA|SEM_PEDIDO, pedidoId? (SetNull), notaFiscalId? @unique (SetNull), ligadaPor NUMERO_ML|VALOR|MANUAL?, ligadaEm?, ligadaQuem?, naoLigarSozinha Boolean, criadoEm }`
- `LeituraDaSefaz { id "sefaz", ultNSU, maxNSU?, lidaEm?, proximaPermitidaEm?, ultimoErro?, bloqueios Int }`
- `CnpjDeFaturamento { id, fornecedorId (Cascade), cnpj, notaRecebidaId?, @@unique([fornecedorId, cnpj]) }`
- `lerResposta(xml) -> { cStat, motivo, ultNSU, maxNSU, documentos: [{ nsu, esquema, xml }] }`
- `documentoParaNota({ nsu, esquema, xml }, cnpjDaLoja) -> { tipo: "nota", dados } | { tipo: "cancelamento", chave, em } | null`
- `depoisDaResposta({ cStat, ultNSU, maxNSU }, { feitas, agora }) -> { seguir, proximaPermitidaEm, erro, bloqueio }`
- `proximas4h(agora) -> Date`
- `comoLigar(nota, pedidosML) -> { pedidoId, por: "NUMERO_ML"|"VALOR" } | null`; pedido = `{ id, status, compras: [numero], total, dataDaCompra, temNota }`; recebe também `notasPendentes` para a unicidade do valor
- `sugerir(nota, pedidos, cnpjsPorFornecedor) -> pedidoId | null`

- Junção: `ligarSozinhas` só roda depois de um `lerComprasDoML` que deu certo (é ele que junta); não há marca por pedido.
- [ ] Testes com XML de mentira (CNPJ, nomes e chaves inventados): 138/137/656, resumo, XML, nota da própria loja ignorada,
      modelo diferente de 55 ignorado, cancelamento (110111 e `101`), `xPed`, valor único, valor em dois pedidos (null),
      dois lados com o mesmo valor (null), data fora de 0 a 10 dias (null).
- [ ] Rodar e ver falhar; implementar; rodar e ver passar; commit.

## Tarefa 2: cliente e leitura

**Files:** `src/lib/compras/sefaz/cliente.js`, `src/lib/compras/sefaz/leitura.js`, `src/lib/integracoes/config.js`, teste.

**Produces:**
- `clienteSefaz({ certificado, cnpj }) -> { consultar(ultNSU): Promise<string> }`; lança `SefazDesligada` com a trava fechada
- `lerNotasDaSefaz({ cliente, agora, pausaMs = 3000 }) -> { ok, lidas, notas, ligadas, motivo?, erro?, proximaPermitidaEm }`
- `situacaoDaLeitura(agora) -> { ligada, lidaEm, podeLerAgora, motivo, ultimoErro }`

- [ ] Testes com cliente falso: cursor avança por lote; exceção no 2º lote mantém o 1º; 656 grava bloqueio e recusa a volta
      seguinte; segunda leitura ao mesmo tempo devolve `motivo: "em_curso"`; trava desligada não chama; teto de 30.
- [ ] Ver falhar; implementar; ver passar; commit.

## Tarefa 3: ligar, desfazer e listar

**Files:** `src/lib/compras/sefaz/banco.js`, `src/lib/compras/banco.js` (`excluirNotaFiscal`), teste.

**Produces:** `ligarSozinhas()`, `ligarNota(notaId, pedidoId, quem)`, `desfazerLigacao(notaId, quem)`,
`marcarSemPedido(notaId, sim, quem)`, `listarNotas({ situacao, busca, pagina, porPagina, ordenar, direcao })`,
`lerNota(notaId)`, `buscarPedidosParaNota(termo)`, `notasDoResumo(desde)`.

- [ ] Testes: 7 notas num pedido; já anexada à mão só liga; ligar à mão aprende o CNPJ e a próxima vem sugerida; Desfazer
      apaga o anexo que a ligação criou e o CNPJ aprendido, nunca o anexo do dono; os cinco itens do Review Focus.
- [ ] Ver falhar; implementar; ver passar; `teste:compras`, `teste:compras-ml`; commit.

## Tarefa 4: tela

**Files:** `src/app/compras/notas/page.jsx`, `src/app/compras/notas/acoes.js`, `src/components/compras/notas/*`,
`src/app/api/compras/notas-recebidas/[id]/route.js`, `src/lib/compras/catalogo.js`, `src/components/compras/NotasFiscais.jsx`
(selo "SEFAZ"), `src/lib/tour/notasDeCompra.js`. Recurso de acesso: o próprio `tela.compras.pedidos`.

- [ ] Montar como o desenho; conferir a 1366 px; `teste:acessos`, `teste:navegacao`; commit.

## Tarefa 5: worker, Saúde, Telegram e atividades

**Files:** `scripts/worker-processo.js`, `src/lib/saude/regras.js`, `src/lib/telegram/{avisos,avisosTipos,texto}.js`,
`src/lib/atividades/regras.js`. Rotina `notasSefaz` sem `await`, só na VPS; `ligarSozinhas()` também depois de cada
`lerComprasDoML`.

- [ ] `teste:saude`, `teste:telegram`, `teste:atividades`; commit.

## Tarefa 6: MCP

**Files:** `src/lib/mcp/notasDeCompra.js`, registro das ferramentas. `listarNotasDeCompra`, `lerNotaDeCompra`,
`ligarNotaAoPedido`, `desfazerLigacaoDaNota`, `marcarNotaSemPedido` (escrita em dois passos).

- [ ] `teste:mcp`; commit.

## Tarefa 7: carga das 20 notas

**Files:** `scripts/notas-sefaz-carga.js --arquivo=... --simular | --confirmo`. Usa `documentoParaNota` e `ligarSozinhas`; não
consulta a SEFAZ; repetir não duplica.

- [ ] Simular no PC com o arquivo real; CLAUDE.md e memória; commit. **Subir, gravar a carga e ligar `SEFAZ_NOTAS`: com o dono.**
