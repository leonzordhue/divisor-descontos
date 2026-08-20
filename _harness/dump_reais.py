# -*- coding: utf-8 -*-
"""Extrai itens de texto dos extratos REAIS de cliente para o harness.
Marca quais paginas nao tem camada de texto (precisam de OCR)."""
import json, os
import pymupdf

BASE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..",
                    "Extratos para analise")
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "reais")


def main():
    os.makedirs(OUT, exist_ok=True)
    print(f"{'arquivo':44} {'pag':>4} {'tokens':>7} {'p/imagem':>9}")
    print("-" * 68)
    for f in sorted(os.listdir(BASE)):
        if not f.lower().endswith(".pdf"):
            continue
        d = pymupdf.open(os.path.join(BASE, f))
        paginas, semTexto = [], 0
        for pg in d:
            h = pg.rect.height
            itens = []
            for b in pg.get_text("dict")["blocks"]:
                for l in b.get("lines", []):
                    for s in l["spans"]:
                        if not s["text"].strip():
                            continue
                        x0, y0, x1, y1 = s["bbox"]
                        itens.append({"str": s["text"], "x": round(x0, 2),
                                      "y": round(h - y1, 2)})
            if len("".join(i["str"] for i in itens).strip()) < 30:
                semTexto += 1
            paginas.append(itens)
        n = sum(len(p) for p in paginas)
        alvo = os.path.join(OUT, f.rsplit(".", 1)[0].replace(" ", "_") + ".json")
        with open(alvo, "w", encoding="utf-8") as fh:
            json.dump({"arquivo": f, "paginas": paginas}, fh, ensure_ascii=False)
        print(f"{f[:44]:44} {d.page_count:>4} {n:>7} {semTexto:>9}")
        d.close()


if __name__ == "__main__":
    main()
