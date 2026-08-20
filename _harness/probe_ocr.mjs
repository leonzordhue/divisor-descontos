/* Testa a rota de OCR sem depender do Tesseract real: stub-a o Tesseract devolvendo
   data.words[] com bbox derivado dos itens REAIS do amostra-bb-2022 (rasterizacao
   simulada). Se a conversao de coordenadas estiver certa, o parser do Bradesco tem de
   reproduzir cesta 8,91 e saque 550,00 — os mesmos valores da camada de texto. */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const W = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AQUI = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(W, 'index.html'), 'utf8');
const ini = html.indexOf("<script>\n'use strict'");
const corpo = html.slice(html.indexOf('>', ini) + 1);
let motor = corpo.slice(0, corpo.search(/\/\*\s*-+\s*UI\s*-+/));
motor += `\nglobalThis.__M={parseOCR,dividir,_itensOCR,OCR_ESCALA,detectarTipo,PARSERS};\n`;

const dados = JSON.parse(fs.readFileSync(path.join(AQUI, 'items/amostra-bb-2022.json'), 'utf8'));
const ALTURA = 841.92;                     // altura da pagina em pontos
const ESCALA = 3;

/* ---- stubs de ambiente de navegador ---- */
globalThis.document = { createElement: () => ({ width: 0, height: 0,
  getContext: () => ({}) }) };
globalThis.pdfjsLib = { GlobalWorkerOptions: {}, getDocument: () => ({ promise:
  Promise.resolve({ numPages: dados.paginas.length,
    getPage: n => Promise.resolve({
      getViewport: ({scale}) => ({ width: 595 * scale, height: ALTURA * scale }),
      render: () => ({ promise: Promise.resolve() }),
      getTextContent: () => Promise.resolve({ items: [] })
    }) }) }) };

/* Tesseract falso: devolve cada token da pagina como "palavra" reconhecida, com bbox
   em pixels de canvas (y de cima para baixo) — o inverso da conversao que o codigo faz. */
let PAG = 0;
globalThis.Tesseract = { createWorker: async () => ({
  recognize: async () => {
    const itens = dados.paginas[PAG++] || [];
    return { data: { words: itens.map(i => ({
      text: i.str, confidence: 92,
      bbox: { x0: i.x * ESCALA, x1: (i.x + 40) * ESCALA,
              y0: (ALTURA - i.y - 8) * ESCALA, y1: (ALTURA - i.y) * ESCALA }
    })) } };
  },
  terminate: async () => {}
})};

vm.runInThisContext(motor, { filename: 'motor.js' });
const M = globalThis.__M;

const arqFalso = { name: 'raster.pdf', arrayBuffer: async () => new ArrayBuffer(0) };
const itens = await M.parseOCR(arqFalso, () => {});
console.log('itens via OCR:', itens.length);
for (const it of itens)
  console.log(`   ${it.data} ${it.tipo} R$ ${it.valor.toFixed(2).padStart(9)}  ` +
              `ocr=${it._ocr} layout=${it._tipoOcr}  ${it.desc}`);

const r = M.dividir(itens, '2021-01-01', { soDebitos: true, agrupar: 'rubrica' });
console.log(`\nDESCONTOS: ant R$ ${r.totAnt.toFixed(2)}  rec R$ ${r.totRec.toFixed(2)}`);
for (const l of r.linhas) console.log(`   ${l.label} -> R$ ${l.total.toFixed(2)} (n=${l.n})`);
console.log(`NAO CLASSIFICADO: R$ ${(r.outAnt + r.outRec).toFixed(2)}`);

/* Invariantes da rota de OCR — independem de quais rubricas estao no catalogo.
   O que se verifica e a CONVERSAO DE COORDENADAS: se ela estiver certa, o parser do
   Bradesco extrai exatamente o que extrai da camada de texto. */
const acha = (v, tipo) => itens.find(i => Math.abs(i.valor - v) < 0.01 && i.tipo === tipo);
const cred = acha(742.26, 'C');
const cesta = acha(8.91, 'D');
const saque = acha(550, 'D');
const debitos = itens.filter(i => i.tipo === 'D').reduce((s, i) => s + i.valor, 0);
console.log('\nCONFERENCIA contra a camada de texto (o mesmo PDF, lido pelos dois caminhos):');
console.log(`   3 lancamentos                    -> ${itens.length === 3 ? 'OK' : 'FALHOU (' + itens.length + ')'}`);
console.log(`   credito 742,26 lido como CREDITO -> ${cred ? 'OK' : 'FALHOU (credito virou debito)'}`);
console.log(`   debito 8,91 com descricao inteira-> ${cesta && /PACOTE DE SERVICOS PACOTE SERVICO PADRO/.test(cesta.desc) ? 'OK' : 'FALHOU (descricao multi-linha)'}`);
console.log(`   debito 550,00 separado do 8,91   -> ${saque && /SAQUE/.test(saque.desc) ? 'OK' : 'FALHOU (transacoes coladas)'}`);
console.log(`   soma dos debitos = 558,91        -> ${Math.abs(debitos - 558.91) < 0.01 ? 'OK' : 'FALHOU (' + debitos.toFixed(2) + ')'}`);
console.log(`   todo item marcado _ocr           -> ${itens.every(i => i._ocr) ? 'OK' : 'FALHOU'}`);
