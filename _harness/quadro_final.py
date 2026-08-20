# -*- coding: utf-8 -*-
"""Quadro final: lê os .lancamentos.csv gerados e aplica o catálogo (19 soma / fora)
para mostrar, por arquivo, o que entra no total de descontos e o que fica fora.
Uso: python _harness/quadro_final.py
"""
import csv, glob, os, re, unicodedata, sys

PASTA = 'Extratos para analise'

def norm(s):
    s = unicodedata.normalize('NFD', s or '').encode('ascii', 'ignore').decode('ascii').upper()
    return re.sub(r'[^A-Z0-9]+', ' ', s).strip()

def carregar_catalogo():
    """Lê rubricas-catalogo.md: código, classe (soma/fora) e termos."""
    rub = []
    for ln in open('rubricas-catalogo.md', encoding='utf-8'):
        if not ln.startswith('|'):
            continue
        c = [x.strip() for x in ln.strip().strip('|').split('|')]
        if len(c) < 5 or c[0] in ('#', '---') or set(c[0]) <= set('-'):
            continue
        cod, classe, termos = c[1], c[3].replace('*', '').strip().lower(), c[4]
        if not cod or cod.upper() == 'CODIGO':
            continue
        pats = [norm(t) for t in termos.split('·') if norm(t)]
        rub.append((cod, 'soma' if classe.startswith('soma') else 'fora', pats))
    return rub

EXCLUI = ['RMC', 'RCC', 'CESTA', 'PACOTE DE SERVICOS', 'RESERVA DE MARGEM',
          'CONSIGNACAO CARTAO', 'CONSIG CARTAO', 'CARTAO CONSIG']
MOV = ('COMPRA', 'SAQUE', 'PAGTO', 'PAGAMENTO', 'PGTO', 'TRANSFERENCIA', 'PIX',
       'TED', 'DOC', 'APLICACAO', 'RESGATE', 'DEPOSITO', 'ENVIO')

def classificar(desc, rub):
    n = norm(desc)
    w = ' %s ' % n
    if ' RMC ' in w or ' RCC ' in w or any(m in n for m in EXCLUI):
        return None, 'excluida'
    if any(n == m or n.startswith(m + ' ') for m in MOV):
        return None, 'movimentacao'
    for cod, classe, pats in rub:
        if any(p and p in n for p in pats):
            return cod, classe
    return None, 'nao'

def main():
    rub = carregar_catalogo()
    tot_geral = 0.0
    print('%-38s %7s %12s %12s  %s' % ('ARQUIVO', 'LANCTS', 'DESCONTOS', 'FORA', 'TOP RUBRICAS'))
    print('-' * 108)
    for f in sorted(glob.glob(os.path.join(PASTA, '*.lancamentos.csv'))):
        try:
            rows = list(csv.reader(open(f, encoding='utf-8-sig'), delimiter=';'))[1:]
        except Exception:
            continue
        soma, fora, por_rub = 0.0, 0.0, {}
        for r in rows:
            if len(r) < 4 or r[3] != 'D':
                continue
            try:
                v = float(r[2].replace('.', '').replace(',', '.'))
            except Exception:
                continue
            cod, classe = classificar(r[1], rub)
            if classe == 'soma':
                soma += v
                por_rub[cod] = por_rub.get(cod, 0) + v
            else:
                fora += v
        tot_geral += soma
        top = ', '.join('%s %.0f' % (k, v) for k, v in
                        sorted(por_rub.items(), key=lambda t: -t[1])[:3]) or '-'
        nome = os.path.basename(f).replace('.lancamentos.csv', '')
        print('%-38s %7d %12.2f %12.2f  %s' % (nome[:38], len(rows), soma, fora, top))
    print('-' * 108)
    print('%-38s %7s %12.2f' % ('TOTAL DE DESCONTOS (todos)', '', tot_geral))

if __name__ == '__main__':
    main()
