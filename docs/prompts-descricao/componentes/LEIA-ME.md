# Prompts de descrição — Componentes

- [Bornes de placa](01-bornes.txt) (27/10/2026, pedido do dono com os exemplos 900902, 902202 e 900904_z): bornes de
  parafuso (KRE, KF301, KF350, KF128), plugáveis macho e fêmea (2EDG, KF2EDG, 15EDG) e de pressão de placa. Feito a partir
  dos 284 bornes de placa coletados de 15 concorrentes (Mamute, Solda Fria, Saravati, Smartkits, Ryndack, Eletrus,
  Eletrogate, Usinainfo...): passo, vias, corrente, tensão, bitola, fixação do fio, materiais e cor são os campos que mais
  aparecem. Parágrafos simples e diretos (o 1º até 200 caracteres, o 2º até 300), pedido do dono. Ficam de fora os bornes de
  trilho DIN, os bornes para pino banana e as barras de emenda (sindal). Na biblioteca da VPS, o nome "Componentes-Bornes".
  Aprovado pelo dono em 27/10/2026; o roteiro da proposta (v14) passou a deixar o tamanho de parágrafo do prompt valer.
- [Barras de pinos](02-barras-de-pinos.txt) (27/10/2026, pedido do dono com o exemplo 900212, fêmea 1x18): macho e fêmea,
  torneadas, de uma ou duas fileiras, retas ou 90°, e empilháveis para shield. O de bornes não servia (Tipo de Borne,
  Fixação e Bitola do Fio não existem numa barra). Mesmo molde e mesmo tamanho de parágrafo do de bornes; os campos vêm das
  fichas de Ryndack, Smartkits, Eletrogate e Curto Circuito (passo, vias, fileiras, ângulo, cor, corrente, tensão). Regra
  própria: barra da mesma família com outra quantidade de vias confirma passo, corrente, tensão, materiais e cor, mas nunca
  medida e peso. Na biblioteca da VPS, o nome "Componentes-Barras de Pinos". Esperando a aprovação do dono.
  **Peso e dimensões são OBRIGATÓRIOS** (pedido do dono no mesmo dia: o Rise calcula o frete com eles): referências do
  mesmo número de vias, depois datasheet/desenho do fabricante pela internet, depois loja do mesmo número de vias e, por
  último, cálculo pela família (comprimento pela fórmula do desenho, peso proporcional às vias), registrado em decisoes.
- [Conectores de fio para placa](04-conectores.txt) (09/12/2026, pedido do dono com o exemplo 900315, JST-XH 2 vias
  completo): "teremos vários modelos e tipos variados dessas famílias". Cobre os de terminal crimpado: JST (XH, PH, SH, ZH,
  GH, EH, VH, PA), Dupont, Molex KK/KF2510, PicoBlade e Micro-Fit, em par, carcaça, macho de placa, terminal, cabo e kit.
  Feito a partir dos 208 conectores dessas famílias coletados dos concorrentes (os campos que mais aparecem: modelo,
  fabricante, passo, cor, corrente, tensão, temperatura, resistências, vias, ângulo, fileiras). Regras próprias: a família
  decide o encaixe, e o passo vem do datasheet da família (o XH é 2,5mm, as lojas escrevem 2,54mm). Mesmo tamanho de
  parágrafo do de bornes. Ficam de fora GX/Mike, DB, SMA, P4, XT60, banana e emendas. Na biblioteca da VPS, o nome
  "Componentes-Conectores", aprovado e gravado lá em 09/12/2026 (1º uso: a proposta do 900315).
- [Resistores](06-resistores.txt) (25/12/2026, pedido do dono com o exemplo 920327, 560R 1/4W 5%): resistores fixos axiais
  de furo passante (filme de carbono CR25/CFR-25, filme metálico MF/MFR/SFR e de fio cerâmicos), de 1/8W a 10W. Ficam de fora
  SMD, redes SIP, potenciômetros, trimpots, NTC/PTC, LDR e kits sortidos. Campos: resistência, tolerância, potência, tipo,
  código de cores (conferido pela conta), tensão máxima, temperatura, terminais e corpo. Regra própria: o datasheet da série
  com a mesma potência e o mesmo tipo vale para todos os valores (o CFR-25 de 1kΩ confirma o de 560Ω), nunca para outra
  potência. Mesmo tamanho de parágrafo do de bornes. Na biblioteca da VPS, o nome "Componentes-Resistores" (ainda não gravado
  lá: esperando a aprovação do dono).

Segue as regras dos prompts de Embarcados (ver `../embarcados/LEIA-ME.md`): campo sem dado confirmado sai da descrição,
nomes padronizados por campo, "possui" em vez de "tem" e " / " entre informações distintas no mesmo valor. Diferença: aqui
Cor e os materiais entram nas características, porque decidem a compra de um borne.

- **09/11/2026:** a seção PARÁGRAFOS de todos os prompts desta pasta passou a trazer o bloco ESTILO DOS PARÁGRAFOS (regras comuns em `../LEIA-ME.md`, pedido do dono: o texto não fluía); o conteúdo de cada parágrafo continua o mesmo.
