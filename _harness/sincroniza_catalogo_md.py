# -*- coding: utf-8 -*-
"""Sincroniza as LINHAS DA TABELA de rubricas-catalogo.md com o LIBRARY.RUBRICS do
index.html, preservando cabecalho, notas e rodape.

Direcao de proposito: codigo -> markdown. O `gerar_catalogo.py` faz o contrario
(planilha -> codigo, reescrevendo o index.html) e ja custou caro: regerar do zero
reordenou o catalogo e o reconhecimento caiu de R$ 9.042 para R$ 529. Quando a
ordem do codigo e' ajustada a mao, com medicao, e' a .md que tem de acompanhar.

O `conferir_catalogo.mjs` compara os dois posicao por posicao, entao rodar isto
depois de mexer na ordem do codigo e' obrigatorio.
"""
import io
import os
import re
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.join(AQUI, '..')
HTML = os.path.join(RAIZ, 'index.html')
MD = os.path.join(RAIZ, 'rubricas-catalogo.md')

html = io.open(HTML, encoding='utf-8', newline='').read()
md = io.open(MD, encoding='utf-8', newline='').read()

# --- rubricas na ordem do codigo -----------------------------------------
i = html.index('RUBRICS: Object.freeze([')
bloco = html[i:html.index('])', i)]
codigo = [(m.group(1), [t for t in re.findall(r"'([^']*)'", m.group(2)) if t])
          for m in re.finditer(r"\['([A-Z0-9_]+)',\s*\[([^\]]*)\]\]", bloco)]

# --- rotulos ------------------------------------------------------------
j = html.index('RUBRICA_LABEL')
rot_bloco = html[j:html.index('};', j)]
rotulos = dict(re.findall(r"([A-Z0-9_]+)\s*:\s*'([^']*)'", rot_bloco))

# --- lista branca (classe) ----------------------------------------------
k = html.index('const RUBRICAS_DESCONTO = new Set([')
branca = set(re.findall(r"'([A-Z0-9_]+)'", html[k:html.index(']);', k)]))

# --- linhas antigas da .md, para conservar o rotulo ja escrito ----------
antigas = {}
for l in md.split('\n'):
    m = re.match(r'^\|\s*(\d+)\s*\|\s*([A-Z0-9_]+)\s*\|([^|]*)\|([^|]*)\|', l)
    if m:
        antigas[m.group(2).strip()] = m.group(3).strip()

novas = []
for n, (cod, termos) in enumerate(codigo, 1):
    rotulo = antigas.get(cod) or rotulos.get(cod) or cod.replace('_', ' ').title()
    classe = '**soma**' if cod in branca else 'fora do total'
    novas.append(f'| {n} | {cod} | {rotulo} | {classe} | ' +
                 ' · '.join(termos) + ' |')

# --- troca o bloco de linhas, preservando o resto -----------------------
linhas = md.split('\n')
ini = fim = None
for idx, l in enumerate(linhas):
    if re.match(r'^\|\s*\d+\s*\|\s*[A-Z0-9_]+\s*\|', l):
        if ini is None:
            ini = idx
        fim = idx
if ini is None:
    print('nao achei a tabela na .md'); sys.exit(1)

saida = linhas[:ini] + novas + linhas[fim + 1:]
io.open(MD, 'w', encoding='utf-8', newline='').write('\n'.join(saida))

print(f'rubricas-catalogo.md sincronizada: {len(novas)} rubricas '
      f'({sum(1 for c, _ in codigo if c in branca)} somam, '
      f'{sum(1 for c, _ in codigo if c not in branca)} fora do total)')
print(f'  linhas trocadas: {ini + 1} a {fim + 1}')
