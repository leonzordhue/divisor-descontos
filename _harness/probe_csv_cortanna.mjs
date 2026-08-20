/* Classifica um CSV do leitor Python com o motor REAL do app (Cortanna, 20/08).
   Responde: do que o leitor extraiu, quanto entra como COBRANCA e o que fica de fora, e por
   que. Uso: node _harness/probe_csv_cortanna.mjs "<arquivo.lancamentos.csv>" [corte] */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
const W = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(W, 'index.html'), 'utf8');
const ini = html.indexOf("<script>\n'use strict'");
const corpo = html.slice(html.indexOf('>', ini) + 1);
let motor = corpo.slice(0, corpo.search(/\/\*\s*-+\s*UI\s*-+/));
motor += `\nglobalThis.__M={dividir,classificar:typeof classificar!=='undefined'?classificar:null};\n`;
globalThis.document = { createElement: () => ({ getContext: () => ({}) }) };
globalThis.pdfjsLib = { GlobalWorkerOptions: {}, getDocument(){ throw new Error('sem pdf'); } };
vm.runInThisContext(motor, { filename: 'motor.js' });
const M = globalThis.__M;
const brl = v => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const arq = process.argv[2], corte = process.argv[3] || '2021-01-01';
const linhas = fs.readFileSync(arq, 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/);
const cab = linhas.shift().split(';').map(c => c.trim().toLowerCase());
const iD = cab.indexOf('data'), iDesc = cab.indexOf('descricao'), iV = cab.indexOf('valor'),
      iT = cab.indexOf('tipo');
const itens = linhas.map(l => { const c = l.split(';');
  const [d, m, a] = (c[iD] || '').split('/');
  return { data: a ? `${a}-${m}-${d}` : '', desc: c[iDesc] || '',
           valor: parseFloat((c[iV] || '0').replace(/\./g, '').replace(',', '.')),
           tipo: iT >= 0 ? c[iT] : 'D' }; });
const r = M.dividir(itens, corte, { soDebitos: true, agrupar: 'rubrica' });
const deb = itens.filter(i => i.tipo === 'D').reduce((s, i) => s + i.valor, 0);
console.log(`${path.basename(arq)}  —  ${itens.length} lancamentos, R$ ${brl(deb)} de debito`);
console.log(`  COBRANCA (entra no total) : R$ ${brl(r.totAnt + r.totRec)}`);
console.log(`  identificado (nao soma)   : R$ ${brl(r.idAnt + r.idRec)}`);
console.log(`  nao classificado          : R$ ${brl(r.outAnt + r.outRec)}`);
console.log(`  sem data                  : R$ ${brl(r.valSemData)}`);
const soma = (r.totAnt+r.totRec)+(r.idAnt+r.idRec)+(r.outAnt+r.outRec)+r.valSemData;
console.log(`  fechamento: ${Math.abs(soma - deb) < 0.01 ? 'ok' : 'FALHA ('+brl(soma)+' vs '+brl(deb)+')'}`);
console.log('  por rubrica:');
for (const l of r.linhas) console.log(`    ${l.label.padEnd(42)} R$ ${brl(l.total)}`);
