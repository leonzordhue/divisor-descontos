# -*- coding: utf-8 -*-
"""Merge ADITIVO da matriz oficial (rubricas_exported_1.xlsx, coluna NOME_RUBRICA) no
LIBRARY.RUBRICS existente.

Aditivo de proposito: a ordem e os termos que ja estavam validados contra extrato real
NAO mudam. Termo oficial entra no FIM da lista da rubrica; rubrica nova entra no FIM do
RUBRICS. Assim o reconhecimento so pode subir — nunca cair.
(Uma tentativa anterior de REGERAR do zero, com reordenacao, derrubou o reconhecimento de
R$ 9.042 para R$ 529. Dai a regra.)
"""
import io, os, re, unicodedata
import openpyxl

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
XLSX = os.path.join(RAIZ, "rubricas_exported_1 (1).xlsx")
HTML = os.path.join(RAIZ, "index.html")

FORA = {'PARC_CRED_PESS', 'GASTO_C_CRED', 'AD_DEPOSITANTE', 'BX_ANT_FIN',
        'OP_VENCIDAS', 'REORG_FINAN', 'INV_FACIL'}
EXCLUIDAS = {'RMC', 'RCC', 'CESTA'}


def norm(s):
    s = unicodedata.normalize('NFD', str(s or '')).encode('ascii', 'ignore').decode()
    return re.sub(r'[^A-Za-z0-9]+', ' ', s).upper().strip()


def cod_valido(c):
    return re.sub(r'_+', '_', norm(c).replace(' ', '_')).strip('_')


def main():
    html = io.open(HTML, encoding='utf-8', newline='').read()
    i = html.index("  RUBRICS: Object.freeze([")
    j = html.index("  ])", i)
    bloco = html[i:j]

    ordem, termos = [], {}
    for m in re.finditer(r"\['([A-Z0-9_]+)',\s*\[([^\]]*)\]\]", bloco):
        c = m.group(1)
        ordem.append(c)
        termos[c] = [t for t in re.findall(r"'([^']*)'", m.group(2)) if t]

    ws = openpyxl.load_workbook(XLSX, data_only=True)["rubricas"]
    add_termo, novas = 0, []
    for r in ws.iter_rows(min_row=2, values_only=True):
        cod_raw, ativo, nome = r[0], r[1], r[4]
        if not cod_raw or str(ativo).lower() != 'true':
            continue
        cod = cod_valido(cod_raw)
        if cod in EXCLUIDAS:
            continue
        cands = []
        if nome:
            cands.append(norm(nome))
            cands += [norm(p) for p in re.split(r'[/|]', str(nome)) if len(norm(p)) >= 6]
        cands = [t for t in dict.fromkeys(cands) if t]
        if cod in termos:
            for t in cands:
                if t not in termos[cod]:
                    termos[cod].append(t)      # entra no FIM: precedencia intacta
                    add_termo += 1
        else:
            termos[cod] = cands or [cod.replace('_', ' ')]
            ordem.append(cod)                  # rubrica nova no FIM do RUBRICS
            novas.append(cod)

    linhas = ["  RUBRICS: Object.freeze(["]
    for c in ordem:
        ts = ",".join("'%s'" % t for t in termos[c])
        linhas.append(f"    ['{c}',{' ' * max(1, 26 - len(c))}[{ts}]],")
    linhas[-1] = linhas[-1].rstrip(',')
    html = html[:i] + "\n".join(linhas) + "\n" + html[j:]

    soma = [c for c in ordem if c not in FORA]
    lista = "\n".join("  " + ",".join("'%s'" % c for c in soma[k:k + 4]) + ","
                      for k in range(0, len(soma), 4)).rstrip(',')
    html = re.sub(r"const RUBRICAS_DESCONTO = new Set\(\[.*?\]\);",
                  "const RUBRICAS_DESCONTO = new Set([\n" + lista + "\n]);",
                  html, flags=re.S)
    io.open(HTML, 'w', encoding='utf-8', newline='').write(html)

    print(f"rubricas: {len(ordem)}  (somam {len(soma)} · fora {len(ordem)-len(soma)})")
    print(f"termos oficiais acrescentados: {add_termo}")
    print(f"rubricas novas ({len(novas)}): {', '.join(novas)}")


if __name__ == "__main__":
    main()
