# Final fix report - Conferencia de vendas, entrega 3 (ML)

Todos os testes em scripts/teste-conferencia.js. RED visto em todos (9 falhas antes), GREEN depois.

1. PassosDaVenda re-leitura em voo: "PassosDaVenda: releitura em voo depois do desmonte nao chama aoMudar" (texto-fonte). RED sim, GREEN. Ref `montado` em efeito separado.
2. Frase do 400: "ML etiqueta: 400 not_printable_status nao marca e da a frase" (frase nova). RED sim, GREEN. Passo fechado do passos.js intocado.
3. Nota cancelled no ML: "ML: nota cancelled diz cancelada no ML" + 3 de rejected/denied/error. RED sim (cancelled), GREEN.
4. Envio sem a chave id: "etiquetaDoML: envio antigo sem a chave id = Atualizar, nao deFora" + "ganha o botao Atualizar" + "id null segue deFora". RED sim, GREEN. Vale so com modo me2; `nuncaExiste` ajustado.
5. "Aguarde a nota.": "etiqueta ML com a nota esperando/incerta" + "nao gerada: Gere a nota primeiro.". RED sim, GREEN. Bling intocado.
6. Rota etiqueta-ml exige as duas permissoes: "rota etiqueta-ml: exige tambem acao.pedidos.conferir". RED sim, GREEN.
7. console.error: "ML etiqueta: erro generico loga o id do envio e o erro original". RED sim, GREEN. Loga em toda falha de download exceto o 400.

Verificacao: teste:conferencia, teste:pedidos, lint, todos OK (logs em dados/diag/).

## Correcao do fix 4 (registro real antigo: sem id e sem modo, com statusDaOrigem)
- Testes: "envio antigo sem a chave id = Atualizar, nao deFora", "envio antigo ganha o botao Atualizar", "envio antigo ja enviado = feito Ja saiu". RED sim (3 falhas), GREEN. Lint OK.
