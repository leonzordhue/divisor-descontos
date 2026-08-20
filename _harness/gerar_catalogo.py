# -*- coding: utf-8 -*-
"""Gera LIBRARY.RUBRICS a partir da MATRIZ OFICIAL (rubricas_exported_1.xlsx, coluna
NOME_RUBRICA = texto literal que o banco imprime), mesclando os termos-variante que ja
foram validados contra extrato real. Reescreve index.html e rubricas-catalogo.md.

Ordem: termo mais longo primeiro, porque no codigo vence a PRIMEIRA rubrica que casa —
assim o especifico ganha do genarico sem depender de arrumacao manual.
"""
import io, os, re, unicodedata
import openpyxl

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
XLSX = os.path.join(RAIZ, "rubricas_exported_1 (1).xlsx")
HTML = os.path.join(RAIZ, "index.html")
MD = os.path.join(RAIZ, "rubricas-catalogo.md")

# Decisao do Paulo 20/08: principal de operacao fica FORA do total (identificado).
FORA = {'PARC_CRED_PESS', 'GASTO_C_CRED', 'AD_DEPOSITANTE', 'BX_ANT_FIN',
        'OP_VENCIDAS', 'REORG_FINAN', 'INV_FACIL'}
# Fora da analise por decisao do Paulo — nao recriar (o ehExcluido tambem barra).
EXCLUIDAS = {'RMC', 'RCC', 'CESTA'}


def norm(s):
    s = unicodedata.normalize('NFD', str(s or '')).encode('ascii', 'ignore').decode()
    return re.sub(r'[^A-Za-z0-9]+', ' ', s).upper().strip()


def cod_valido(c):
    c = norm(c).replace(' ', '_')
    return re.sub(r'_+', '_', c).strip('_')


def termos_atuais(html):
    i = html.index("RUBRICS: Object.freeze([")
    bloco = html[i:html.index("  ])", i)]
    d = {}
    for m in re.finditer(r"\['([A-Z0-9_]+)',\s*\[([^\]]*)\]\]", bloco):
        d[m.group(1)] = [t for t in re.findall(r"'([^']*)'", m.group(2)) if t]
    return d


def main():
    html = io.open(HTML, encoding='utf-8', newline='').read()
    antigos = termos_atuais(html)

    ws = openpyxl.load_workbook(XLSX, data_only=True)["rubricas"]
    cat = {}
    for r in ws.iter_rows(min_row=2, values_only=True):
        cod_raw, ativo, nome = r[0], r[1], r[4]
        if not cod_raw or str(ativo).lower() != 'true':
            continue
        cod = cod_valido(cod_raw)
        if cod in EXCLUIDAS:
            continue
        termos = set(antigos.get(cod, []))
        if nome:
            termos.add(norm(nome))            # texto oficial do banco
            # "TARIFA BANCARIA/CLASSIC/CESTA BRADESCO" -> tambem o trecho final, que e o
            # que costuma variar menos entre bancos
            partes = [norm(p) for p in re.split(r'[/|]', str(nome)) if norm(p)]
            if len(partes) > 1:
                termos.update(p for p in partes if len(p) >= 5)
        if not termos:
            termos.add(cod.replace('_', ' '))  # sem NOME_RUBRICA: usa o proprio codigo
        cat[cod] = sorted(termos, key=lambda t: (-len(t), t))

    # ordem global: rubrica cujo termo mais longo e maior vem primeiro
    ordem = sorted(cat, key=lambda c: (-max(len(t) for t in cat[c]), c))

    linhas = ["  RUBRICS: Object.freeze(["]
    for c in ordem:
        ts = ",".join("'%s'" % t for t in cat[c])
        linhas.append(f"    ['{c}',{' ' * max(1, 24 - len(c))}[{ts}]],")
    linhas[-1] = linhas[-1].rstrip(',')
    novo = "\n".join(linhas) + "\n"

    i = html.index("  RUBRICS: Object.freeze([")
    j = html.index("  ])", i)
    html = html[:i] + novo + html[j:]

    soma = [c for c in ordem if c not in FORA]
    lista = "\n".join("  " + ",".join("'%s'" % c for c in soma[k:k + 4]) + ","
                      for k in range(0, len(soma), 4)).rstrip(',')
    WL = ("const RUBRICAS_DESCONTO = new Set([\n" + lista + "\n]);")
    html = re.sub(r"const RUBRICAS_DESCONTO = new Set\(\[.*?\]\);", WL, html, flags=re.S)
    io.open(HTML, 'w', encoding='utf-8', newline='').write(html)

    # tabela de referencia
    cab = ("# Catálogo de Rubricas — base interna (NÃO versionar)\n\n"
           "**Fonte:** `rubricas_exported_1 (1).xlsx`, aba `rubricas`, coluna `NOME_RUBRICA`\n"
           "(texto literal que o banco imprime no extrato). Gerado por\n"
           "`_harness/gerar_catalogo.py` — **não editar à mão**: rode o script.\n\n"
           "Ordem = termo mais longo primeiro, porque vence a **primeira** rubrica que casa.\n\n"
           "**Fora da análise por decisão do escritório:** RMC, RCC e CESTA. Não recriar.\n\n"
           "| # | Código | Classe | Termos que casam (normalizados) |\n"
           "|---|--------|--------|----------------------------------|\n")
    corpo = "".join(
        f"| {n+1} | {c} | {'**soma**' if c not in FORA else 'fora do total'} | "
        + " · ".join(cat[c]) + " |\n" for n, c in enumerate(ordem))
    rodape = ("\n**Classe.** `soma` = cobrança, entra no total dos dois períodos. "
              "`fora do total` = principal de operação; fica identificada e rotulada num "
              "quadro próprio (decisão do Paulo, 19–20/08).\n\n"
              "`_harness/conferir_catalogo.mjs` falha se o `index.html` divergir daqui.\n")
    io.open(MD, 'w', encoding='utf-8', newline='').write(cab + corpo + rodape)

    print(f"rubricas no catálogo oficial (ativas, menos RMC/RCC/CESTA): {len(ordem)}")
    print(f"  somam: {len(soma)}  |  fora do total: {len(ordem)-len(soma)}")
    novas = [c for c in ordem if c not in antigos]
    print(f"  NOVAS (não existiam no código): {len(novas)}")
    for c in novas:
        print(f"     {c:24} {cat[c][0][:52]}")
    perdidas = [c for c in antigos if c not in cat and c not in EXCLUIDAS]
    if perdidas:
        print(f"  saíram (não estão no oficial): {', '.join(perdidas)}")


if __name__ == "__main__":
    main()
