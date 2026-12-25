# Contas a receber: decisões tomadas na execução e o que ficou para depois

Plano: `2026-12-25-contas-a-receber.md`. Execução de 25/12/2026, 13 tarefas, cada uma revisada, mais a revisão do conjunto. Aqui ficam
as decisões que a sessão tomou sozinha (R1 a R29) e as pendências, copiadas do diário da execução.

## Decisões

- **R1:** `config.desde` nulo => ML e LI `gera: false`; A prazo gera sempre — a spec so manda ML/LI a partir de `desde`, e antes da carga nada deve nascer sem o dono ver a simulacao — custo se errado: rodar a carga de novo.
- **R2:** `salvarContaBancariaAcao` = `conta.bancaria` e `salvarConfigFinanceiraAcao` = `conta.config` no registro de atividades — a constraint manda toda acao que grava — custo: um rotulo.
- **R3:** na T7 os botoes Receber / Nova conta / linha ja existem como pontos de encaixe; a T7 nao entrega botao morto: entrega a tabela sem eles e a T8 os acrescenta — custo: nenhum.
- **R4:** url do aviso = situacao=atrasadas se ha atrasada, senao situacao=hoje.
- **R5:** `sincronizarContasDoPedido` aceita `{ config }` opcional para a simulacao.
- **R6:** a baixa automatica acha a conta bancaria pelo id fixo "mercado-pago", nao pelo nome — o dono pode renomear na tela — custo: nenhum.
- **R7:** a revisao da tarefa N pode correr junto com a implementacao da N+1 (o revisor so le); achado grave volta antes da N+2.
- **R8:** T2 e T3 (puras, mesmo dominio) sao revisadas num pacote so — economia de um contexto inteiro — custo: achado da T2 chega uma tarefa depois.
- **R9:** ML sem Mercado Pago usa receita - comissao - tarifa - frete (e nao total - ...) — e a conta que ja bate ao centavo com o MP; o `total` leva o frete do comprador — custo: valor provisorio ate a leitura do MP.
- **R10:** pedido em mediacao: a sincronizacao nao toca nas contas ja gravadas — o dinheiro so esta preso — custo: conta parada ate a mediacao acabar.
- **R11:** estorno PARCIAL no ML nao cancela a conta: aviso "Estorno parcial no Mercado Pago: confira o valor" e o valor fica — cancelar tudo esconderia dinheiro que ficou — custo: o dono corrige a mao.
- **R12:** venda paga com valor esperado zero => `gera: true, contas: []`, e a regra da sobra cancela a conta aberta sem baixa.
- **R13:** em resumoDoMercadoPago, tentativa `cancelled` (Pix vencido) nao conta como estorno quando ha outro pagamento da VENDA aprovado — senao a conta nunca quita; melhora tambem a conferencia do lucro — custo: muda um caso da tela de Vendas (de "sem comparar" para comparado).
- **R14:** coluna nova `ContaFinanceira.valorDaVenda` (Decimal nulo, migration 20261225a_valor_da_venda): a base do "a venda mudou". Edicao a mao zera a base e a sincronizacao seguinte a refaz, sem aviso — senao editar o valor deixaria o "!" aceso para sempre.
- **R15:** resumoDoMercadoPago ganha `emMediacao` (pagamento in_mediation); vale como mediacao mesmo antes de a rotina marcar o pedido.
- **R16:** em conta de VENDA, `forma`, `descricao` e cliente sao so leitura na tela e no MCP (a sincronizacao os reescreve); a forma real do recebimento mora na baixa.
- **R17:** o chip "A prazo" mostra A_PRAZO e OUTRO (contas manuais), e "Todas" mostra tudo.
- **R18:** o VALOR de conta MERCADO_LIVRE (e de qualquer conta com baixa automatica viva) nao se edita: "O valor desta conta vem do Mercado Pago." — ele e o que o MP credita — custo: o dono nao corrige valor do ML a mao (usa observacao). O vencimento segue editavel.
- **R19:** receberConta/receberContas aceitam `faltaVista` opcional, comparado DEPOIS da trava; tela e MCP mandam.
- **R20:** aceito que o teto da baixa automatica conte tambem a baixa manual do ML (e o mesmo dinheiro) e que a conta do ML feche no liquido ao liberar.
- **R21:** o valor de conta do ML PODE ser editado quando o aviso e "estornoParcial" e nao ha baixa automatica viva (R11 manda o dono conferir o valor).
- **R22:** T8, T10 e T11 correm em paralelo — arquivos disjuntos (components/app; telegram; mcp), commit por caminho, testes em copias do banco — custo se errado: conflito pequeno de texto.
- **R23:** o MCP ganha tambem `receberContas` (lote), `lerConfiguracaoDoFinanceiro` e `configurarFinanceiro` (hora do Telegram, dias de repasse, contas bancarias) — a regra do dono de 25/12/2026 e acesso a TUDO o que a tela faz; a spec listava 9, a regra manda mais — so anexo fica fora. Atualizar a spec secao 10.
- **R24:** editar/observar pelo MCP recusa texto que contenha a mascara (senao regrava a mascara por cima do telefone real) — perda silenciosa de dado — custo: uma recusa a mais. Volta ao implementador antes da re-revisao.
- **R25:** proteger MLB so em atividadeDaChamadaMcp; TELEFONE do chat fica igual; id do Bling 279… mascarado e aceito — custo: resumo menos legivel num caso raro.
- **R26:** testes do Pagali em arquivo proprio (scripts/teste-pagali.js) — dois agentes no teste-financeiro.js misturariam commits — custo: um npm script a mais.
- **R27:** aba da venda pede so dado.financeiro; MCP pede tambem a tela — o brief pede assim e o MCP e o mais restrito — custo: diferenca pequena entre os dois.
- **R28:** guardar/remover a chave do Pagali entra no registro de atividades — a chave move dinheiro — custo: os irmaos continuam sem (diferenca).
- **R29:** conta encerrada (QUITADA/CANCELADA) nunca mostra falta; a cancelada com recebimento parcial vira QUITADA com o "!" — senao cobra quem a loja deve — custo: o "Recebida" com aviso em vez de uma situacao propria.

## Para o dono decidir

- **Backup externo (RESOLVIDO em 25/12/2026, "Pode fazer o item 1"):** `deploy/backup-externo.sh` passou a copiar
  `dados/financeiro` e, no mesmo dia ("Sim, pode incluir essas pastas e sobe"), as outras pastas de anexos. Faltou
  `dados/vendas-anexos` (os anexos das vendas, do merge do 209): incluída em 25/12/2026, vai no próximo "sobe".
- **Venda cancelada com dinheiro a devolver** sai da lista "Em aberto" (senão cobraria o cliente); o "!" vermelho fica em
  "Recebidas", em "Todas" e na venda. Se ele quiser, um número "A devolver" no topo.
- **Bling com parcelas mudadas:** 100 + 100 com a parcela 2 paga, reduzida a uma parcela de 100: a parcela 1 continua em aberto, e
  o único sinal é o "!" na 2.
- **Data digitada nos filtros de Vendas** (`FiltrosDePedidos.jsx`): o mesmo defeito que foi corrigido em Contas a receber.
- **Next.js 16.4.2:** 7 avisos públicos de segurança, todos "moderate", corrigidos depois da 16.4.4.

## Pendências pequenas

- `leitura.js:749-757`: pedido do ML com a lista de pagamentos vazia não avança o `lidoEm` e é relido a cada 5 min (adiar quando
  o resumo do Mercado Pago é nulo).
- O aviso `devolvidaML` não apaga se o ML cancelar a venda e deixar o dinheiro com a loja (o valor fica certo).
- `useFiltroNaUrl`: clicar num número do topo durante os 300 ms depois da última letra reenvia o texto.
- Lote de recebimentos recusado inteiro: a janela relê as contas uma a uma.
- Aviso do Telegram preso entre gravar e enviar sai só no dia seguinte (já era assim nos outros avisos).
- Pagali: a primeira chave colada com o Pagali fora do ar demora cerca de 2 minutos para salvar.
- `src/lib/mcp/servidor.js:174`: o erro interno diz "tente de novo", o que numa criação pode duplicar (texto antigo).
- Filtro por CPF sem `dado.pessoalDoCliente` nas outras ferramentas do MCP que usam `acharCliente` (só as de contas foram fechadas).
- `listarProdutos` (`src/lib/coleta/banco.js`): SQL inválido ("ORDER BY 0") quando nenhuma fonte da aba tem coleta (antigo).

## O que não foi visto

Nada rodou na VPS nem contra API real: o `--reler`, o Pagali, o aviso no celular, o MCP com o Claude conectado e a tela no celular.

## Carga inicial na VPS (25/12/2026, feita)

- `--confirmo --desde=2026-12-01`: 152 contas criadas; repetida em seguida, criou 0. Cópia do banco antes
  (`sistema_rise-20261225-184914.dump`).
- As vendas a prazo foram acertadas pelas contas a receber do Bling (só GET), Opção 1 do dono:
  `scripts/financeiro-situacao-do-bling.js`, uso único. Recebida lá = recebida; em aberto lá = em aberto, com o vencimento de
  lá; sem conta lá = recebida, menos as "Aguardando pagamento". 19 contas recebidas (R$3.985,44), 10 com vencimento novo.
- Em aberto por decisão do dono: Vendas 39, 40, 129, 187 e 371. A 371 tem no Bling só 2 parcelas de R$717,00 para R$2.000,00.
- API do Bling: `/contas/receber` com período maior que um ano devolve lista vazia, sem erro; a data do recebimento está no
  borderô (`/borderos/{id}`).
- A CR-1 (R$77,82), de uma venda excluída, está cancelada. O Excluir venda passa a cancelar as contas no commit `8d4f6422` (SEM deploy).

## Baixa automática da Loja Integrada (25/12/2026, autorizada pelo dono; SEM deploy)

- Pix recebido sozinho na conta bancária "Pagali", pelo líquido e no dia do pagamento; cartão, quando o Mercado Pago liberar.
- Taxa da conta e do lucro = a cobrada de verdade.
- Decidido na construção (conferir com o dono): estorno na LI só avisa; venda cancelada com estorno já lido avisa para conferir
  se o dinheiro já voltou, em vez de mandar devolver; boleto e o que não casar ficam com a baixa manual.
- As 5 contas em aberto (Vendas 1427 a 1431) entram como recebidas: R$680,49 líquidos.
