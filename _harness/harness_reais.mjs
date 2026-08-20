/* Roda o motor real contra os 15 extratos REAIS de cliente (reais/*.json).
   Objetivo: mapa de cobertura do parser — o que e detectado, o que rende zero, o que
   precisa de OCR, e quais rubricas de cobranca aparecem. */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const W = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AQUI = path.dirname(fileURLToPath(import.meta.url));
const REAIS = path.join(AQUI, 'reais');
const html = fs.readFileSync(path.join(W, 'index.html'), 'utf8');
const ini = html.indexOf("<script>\n'use strict'");
const corpo = html.slice(html.indexOf('>', ini) + 1);
let motor = corpo.slice(0, corpo.search(/\/\*\s*-+\s*UI\s*-+/));
motor += `\nglobalThis.__M={detectarTipo,PARSERS,dividir,parseBradesco,LIBRARY};\n`;

let ATUAL = null;
globalThis.document = { createElement: () => ({ getContext: () => ({}) }) };
globalThis.pdfjsLib = { GlobalWorkerOptions: {}, getDocument() {
  const d = ATUAL;
  return { promise: Promise.resolve({ numPages: d.paginas.length,
    getPage: p => Promise.resolve({ getTextContent: () => Promise.resolve({
      items: d.paginas[p-1].map(i => ({ str: i.str, transform: [1,0,0,1,i.x,i.y] })) }) }) }) };
}};
vm.runInThisContext(motor, { filename: 'motor.js' });
const M = globalThis.__M;

const brl = v => v.toFixed(2).replace('.', ',');
const linhas = [];
const rubricasVistas = new Map();

for (const f of fs.readdirSync(REAIS).filter(f => f.endsWith('.json'))) {
  ATUAL = JSON.parse(fs.readFileSync(path.join(REAIS, f), 'utf8'));
  const arq = { name: ATUAL.arquivo, arrayBuffer: async () => new ArrayBuffer(0) };
  const tipo = await M.detectarTipo(arq);
  let itens = [], erro = null;
  if (tipo !== 'IMAGEM') {
    try { itens = await (M.PARSERS[tipo] || M.parseBradesco)(arq); }
    catch (e) { erro = e.message; }
  }
  const r = M.dividir(itens, '2021-01-01', { soDebitos: true, agrupar: 'rubrica' });
  const deb = itens.filter(i => i.tipo === 'D').reduce((s, i) => s + i.valor, 0);
  const fecha = (r.totAnt+r.totRec)+(r.idAnt+r.idRec)+(r.outAnt+r.outRec)+r.valSemData;
  for (const l of r.linhas) rubricasVistas.set(l.label,
    (rubricasVistas.get(l.label) || 0) + l.total);
  linhas.push({ arq: ATUAL.arquivo, pag: ATUAL.paginas.length, tipo, n: itens.length,
    deb, desc: r.totAnt + r.totRec, id: r.idAnt + r.idRec, out: r.outAnt + r.outRec,
    semData: r.semData, fecha: Math.abs(fecha - deb) < 0.01, erro });
}

console.log('='.repeat(112));
console.log('COBERTURA DO PARSER NOS EXTRATOS REAIS DE CLIENTE');
console.log('='.repeat(112));
console.log('arquivo'.padEnd(38) + 'pag'.padStart(5) + 'tipo'.padStart(10) +
  'lancts'.padStart(8) + 'debitos'.padStart(14) + 'COBRANCA'.padStart(12) +
  'identif.'.padStart(12) + 'nao-class'.padStart(13) + '  fecha');
console.log('-'.repeat(112));
for (const l of linhas) {
  console.log(l.arq.slice(0, 37).padEnd(38) + String(l.pag).padStart(5) +
    l.tipo.padStart(10) + String(l.n).padStart(8) + brl(l.deb).padStart(14) +
    brl(l.desc).padStart(12) + brl(l.id).padStart(12) + brl(l.out).padStart(13) +
    '  ' + (l.erro ? 'ERRO: ' + l.erro : (l.fecha ? 'OK' : 'DIVERGE')));
}
console.log('-'.repeat(112));
const zero = linhas.filter(l => l.n === 0);
const img = linhas.filter(l => l.tipo === 'IMAGEM');
console.log(`\nRESUMO: ${linhas.length} arquivos, ${linhas.reduce((s,l)=>s+l.pag,0)} paginas`);
console.log(`  precisam de OCR (sem camada de texto): ${img.length}`);
img.forEach(l => console.log(`      ${l.arq} (${l.pag} pag)`));
console.log(`  ZERO lancamentos apesar de ter texto: ${zero.filter(l=>l.tipo!=='IMAGEM').length}`);
zero.filter(l=>l.tipo!=='IMAGEM').forEach(l =>
  console.log(`      ${l.arq} — detectado ${l.tipo}, ${l.pag} pag`));
console.log(`  fechamento divergente: ${linhas.filter(l=>!l.fecha&&!l.erro&&l.tipo!=='IMAGEM').length}`);
console.log(`\nTOTAL DE COBRANCA identificado no conjunto: R$ ${brl(linhas.reduce((s,l)=>s+l.desc,0))}`);
console.log('rubricas de cobranca que apareceram:');
[...rubricasVistas.entries()].sort((a,b)=>b[1]-a[1])
  .forEach(([k,v]) => console.log(`   ${k.padEnd(34)} R$ ${brl(v)}`));
const tipos = {};
linhas.forEach(l => tipos[l.tipo] = (tipos[l.tipo]||0)+1);
console.log('\ndeteccao de layout:', JSON.stringify(tipos));
