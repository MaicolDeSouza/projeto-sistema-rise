# Prompts de descrição — CNC / Laser / 3D

- [Fresas de topo](01-fresas-de-topo.txt) (08/11/2026, pedido do dono com o 120919, fresa espiral 1 corte 2x17mm haste
  3,175mm): fresas de topo de haste cilíndrica que cortam pela lateral e pela ponta (espiral de 1 a 4 cortes, cortes retos
  paralelos, downcut, up e down e as de topo para alumínio). Feito a partir das fichas de 799 fresas coletadas de 13 lojas
  (Código G 533, Engenharia FSI 161, Cnc Fresas 45, Prado 21...): haste, comprimento total, comprimento e diâmetro do
  corte e sentido do corte são os campos que mais aparecem; rotação, cobertura e dureza vêm em poucas. Regras: as quatro
  medidas decidem a compra e nunca se copiam de outra medida; "aço de tungstênio" é metal duro; sentido do corte só com
  fonte, nunca pela foto; rotação só da mesma fresa; marca que só aparece no anúncio do marketplace vira OEM; peso pelo
  volume de dois cilindros cheios (metal duro 14,5g/cm³), arredondado ao grama. Ficam de fora V-bit, V carving, ballnose,
  raiadas para placa, desbaste de superfície, meia cana, fresas com rolamento, brocas, pinças e kits. Parágrafos até 250 e
  400. Na biblioteca da VPS, o nome "CNC-Fresas de Topo". Esperando a aprovação do dono.
  No mesmo dia, depois de ver o 120919, o dono achou os parágrafos difíceis ("escreva como se tivesse escrevendo para uma
  criança de 5 anos") e pediu o sentido de corte: parágrafos de frases curtas (até 15 palavras, o 1º com 2 frases até 200
  caracteres, o 2º com 3 ou 4 frases até 350), termos técnicos trocados (spindle = motor da máquina, usinar = cortar), no
  estilo direto da Código G e da Engenharia FSI. Sentido do Corte virou OBRIGATÓRIO: a fonte da mesma fresa; sem ela, a
  espiral sem "down" ou "up e down" no nome é Up (o padrão das duas lojas: 322 up contra 18 down na Código G), conferido na
  hélice da foto; a fresa de cortes retos leva "Reto (não puxa nem empurra)".
  APROVADO pelo dono em 08/11/2026 ("aprovo. Apenas mudar de raspa para cavaco"): o texto escreve sempre "cavaco", nunca
  "raspas". Gravado na biblioteca da VPS com o nome "CNC-Fresas de Topo".

- [Acoplamentos](02-acoplamentos.txt) (01/12/2026, pedido do dono com os rígidos 121110, 121111 e 121112 de 14x25mm em
  alumínio): acoplamentos de eixo rígidos, flexíveis helicoidais, de garra (jaw) e de fole. A furação ("5x8mm" = um lado
  de 5mm e o outro de 8mm), o diâmetro externo e o comprimento decidem a compra; a mesma família (tipo e corpo iguais)
  confirma material, cor, fixação e medidas do corpo; rígido nunca "absorve desalinhamento"; rotação, torque e
  desalinhamento só da mesma peça (as lojas dão 3.000 a 19.000RPM para o mesmo rígido genérico); peso pelo cilindro de
  alumínio menos os furos (o 5x8mm dá 8g, o mesmo da Mamute). APROVADO pelo dono em 01/12/2026 ("Aprovo") e gravado
  na biblioteca da VPS com o nome "CNC-Acoplamentos" (o texto da biblioteca é o arquivo sem a quebra de linha final, que a
  gravação tira).
- [Hotends](03-hotends.txt) (01/12/2026, pedido do dono com o 180601 e o 180612, E3D V6 Bowden e Direct Drive): a
  garganta (PTFE ou all metal) decide a temperatura e os filamentos; bico, filamento, termistor e aquecedor só da mesma
  versão. APROVADO pelo dono em 01/12/2026 ("Aprovo os 4") e gravado na biblioteca da VPS como "CNC-Hotends".

Segue as regras dos prompts de Embarcados e de Componentes (ver `../embarcados/LEIA-ME.md` e
`../componentes/LEIA-ME.md`): campo sem dado confirmado sai da descrição, nomes padronizados por campo, "possui" em vez
de "tem" e " / " entre informações distintas no mesmo valor.

- **09/11/2026:** a seção PARÁGRAFOS de todos os prompts desta pasta passou a trazer o bloco ESTILO DOS PARÁGRAFOS (regras comuns em `../LEIA-ME.md`, pedido do dono: o texto não fluía); o conteúdo de cada parágrafo continua o mesmo. Nas fresas saíram as frases de no máximo 15 palavras, e o tamanho voltou ao da loja (330 e 550).
