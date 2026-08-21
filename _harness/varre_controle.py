# -*- coding: utf-8 -*-
"""Varre o index.html em busca de caractere de controle LITERAL.

Motivo: caractere de controle literal dentro de <script> inline e' uma bomba
silenciosa. O HTML5 obriga o parser a trocar U+0000 por U+FFFD, entao o codigo
que o navegador compila NAO e' o codigo que esta' no arquivo. Ferramenta que le
o arquivo direto (node, python) nao ve o problema; o navegador quebra.

Foi o que derrubou o botao "Calcular divisao": a regex da linha 413 tinha
U+0000 literal, virou U+FFFD no navegador e a faixa ficou invertida.
"""
import io
import os
import re
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
ALVO = os.path.join(AQUI, '..', 'index.html')

PERIGOSOS = []
texto = io.open(ALVO, encoding='utf-8', newline='').read()

for n, linha in enumerate(texto.split('\n'), 1):
    for col, ch in enumerate(linha):
        o = ord(ch)
        # \t e' aceitavel; o resto do C0, o DEL e todo o C1 nao sao
        if (o < 0x20 and ch != '\t') or o == 0x7F or 0x80 <= o <= 0x9F:
            # ascii(): o console do Windows e' cp1252 e engasgaria justamente no
            # caractere que estamos denunciando
            PERIGOSOS.append((n, col, o, ascii(linha.strip()[:70])))

print('varredura de caractere de controle literal em index.html')
if PERIGOSOS:
    for n, col, o, ctx in PERIGOSOS:
        print(f'  x linha {n}, coluna {col}: U+{o:04X}')
        print(f'      {ctx}')
    print(f'\nREPROVADO — {len(PERIGOSOS)} caractere(s) de controle literal.')
    print('Troque por escape (\\u00XX): o navegador compila algo diferente do')
    print('que esta' + chr(39) + ' no arquivo e o <script> inteiro pode nao rodar.')
    sys.exit(1)

print('  . nenhum caractere de controle literal')

# A checagem de faixa invertida saiu daqui: tentar reconhecer classe de
# caracteres por texto confunde indice de vetor ([n-1]) com regex. Quem faz essa
# verificacao agora e' o _harness/carga.mjs, que aplica a troca U+0000 -> U+FFFD
# exigida do parser de HTML e MANDA O V8 COMPILAR. Reproduz o navegador em vez
# de imitar o parser dele.

print('APROVADO')
