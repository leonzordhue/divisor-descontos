# -*- coding: utf-8 -*-
"""Extrai os itens de texto dos PDFs de amostra no formato que o PDF.js entrega,
para alimentar o harness Node que roda os parsers REAIS do index.html.

PDF.js: item.str, item.transform[4]=x (esq.), item.transform[5]=y medido de BAIXO.
PyMuPDF: bbox = (x0, y0_topo, x1, y1_topo). Converte-se y = altura - y1.
"""
import json, os, sys
import pymupdf

MOD = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "modelos")
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "items")


def dump(caminho):
    d = pymupdf.open(caminho)
    paginas = []
    for pg in d:
        h = pg.rect.height
        itens = []
        for b in pg.get_text("dict")["blocks"]:
            for l in b.get("lines", []):
                for s in l["spans"]:
                    t = s["text"]
                    if not t.strip():
                        continue
                    x0, y0, x1, y1 = s["bbox"]
                    itens.append({"str": t, "x": round(x0, 2), "y": round(h - y1, 2)})
        paginas.append(itens)
    return {"arquivo": os.path.basename(caminho), "altura": round(d[0].rect.height, 1),
            "paginas": paginas}


def main():
    os.makedirs(OUT, exist_ok=True)
    for f in sorted(os.listdir(MOD)):
        if not f.lower().endswith(".pdf"):
            continue
        dados = dump(os.path.join(MOD, f))
        alvo = os.path.join(OUT, f.rsplit(".", 1)[0] + ".json")
        with open(alvo, "w", encoding="utf-8") as fh:
            json.dump(dados, fh, ensure_ascii=False)
        n = sum(len(p) for p in dados["paginas"])
        print(f"  {f:32} {len(dados['paginas']):>2} pag  {n:>5} itens de texto")


if __name__ == "__main__":
    main()
