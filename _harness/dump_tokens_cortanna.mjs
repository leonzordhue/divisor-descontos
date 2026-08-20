/* Amostra do que o parser extraiu de um .tokens.json — conferencia manual (Cortanna). */
import fs from 'node:fs'; import { fileURLToPath } from 'node:url';
import path from 'node:path'; import vm from 'node:vm';
const W = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(W, 'index.html'), 'utf8');
const ini = html.indexOf("<script>\n'use strict'");
const corpo = html.slice(html.indexOf('>', ini) + 1);
let motor = corpo.slice(0, corpo.search(/\/\*\s*-+\s*UI\s*-+/));
motor += `\nglobalThis.__M={detectarTipo,PARSERS,dividir,parseBradesco};\n`;
let ATUAL = null;
globalThis.document = { createElement: () => ({ getContext: () => ({}) }) };
globalThis.pdfjsLib = { GlobalWorkerOptions: {}, getDocument(){ const d=ATUAL;
  return { promise: Promise.resolve({ numPages: d.paginas.length,
    getPage: p => Promise.resolve({ getTextContent: () => Promise.resolve({
      items: d.paginas[p-1].map(i => ({ str:i.str, transform:[1,0,0,1,i.x,i.y] })) }) }) }) }; }};
vm.runInThisContext(motor, { filename: 'motor.js' });
const M = globalThis.__M;
const brl = v => v.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
ATUAL = JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const arq = { name: ATUAL.arquivo, arrayBuffer: async()=>new ArrayBuffer(0) };
const tipo = await M.detectarTipo(arq);
const itens = await (M.PARSERS[tipo]||M.parseBradesco)(arq);
const datas = itens.map(i=>i.data).filter(Boolean).sort();
console.log(`${tipo} · ${itens.length} lancamentos · ${itens.filter(i=>!i.data).length} sem data`);
console.log(`periodo: ${datas[0]} a ${datas[datas.length-1]}`);
const porMes = new Map();
for(const i of itens){ const k=(i.data||'sem-data').slice(0,7);
  porMes.set(k,(porMes.get(k)||0)+1); }
console.log('por mes: ' + [...porMes.entries()].sort().map(([k,v])=>`${k}:${v}`).join('  '));
console.log('\nprimeiros 12:');
for(const i of itens.slice(0,12)) console.log(`  ${i.data} ${i.tipo} ${brl(i.valor).padStart(11)}  ${i.desc.slice(0,52)}`);
const r = M.dividir(itens,'2021-01-01',{soDebitos:true,agrupar:'rubrica'});
console.log(`\nCOBRANCA R$ ${brl(r.totAnt+r.totRec)} | identif R$ ${brl(r.idAnt+r.idRec)} | nao-class R$ ${brl(r.outAnt+r.outRec)} | semData R$ ${brl(r.valSemData)}`);
for(const l of r.linhas) console.log(`    ${l.label.padEnd(40)} R$ ${brl(l.total)}`);
