/* Apura o que o app extrai de um CSV do leitor Python (layout de APLICATIVO).

   Existe porque o extrato de aplicativo (print de celular) nao e' tabular: o
   caminho de tokens nao le esse layout, e o caminho do navegador tambem nao. A
   unica rota e' `ler_extrato.py <pdf>` -> CSV -> importar no app. Este probe
   confere que essa rota apura de verdade, em vez de a gente supor que apura.

   Uso: node _harness/probe_csv_app.mjs "<caminho do .lancamentos.csv>" [...]  */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const W = path.resolve(AQUI, '..');

const html = fs.readFileSync(path.join(W, 'index.html'), 'utf8');
const ini = html.indexOf("<script>\n'use strict'");
const corpo = html.slice(html.indexOf('>', ini) + 1);
let motor = corpo.slice(0, corpo.search(/\/\*\s*-+\s*UI\s*-+/));
motor += '\nglobalThis.__M={dividir,LIBRARY,RUBRICAS_DESCONTO,rubricaFina,' +
         'normalizarTexto,ehMovimentacao,ehExcluido};\n';
globalThis.document = { createElement: () => ({ getContext: () => ({}) }) };
globalThis.pdfjsLib = { GlobalWorkerOptions: {} };
vm.runInThisContext(motor, { filename: 'motor.js' });
const M = globalThis.__M;

/* mesma leitura de CSV do app (index.html, ouvinte de #arquivoCsv) */
function leCsv(txt, nomeArq) {
  const linhas = txt.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  const itens = [];
  for (let i = 1; i < linhas.length; i++) {
    const c = linhas[i].split(';');
    if (c.length < 3) continue;
    const p = (c[0] || '').trim().split('/');
    if (p.length !== 3) continue;
    const data = `${p[2]}-${p[1].padStart(2, '0')}-${p[0].padStart(2, '0')}`;
    const valor = parseFloat(String(c[2] || '').replace(/\./g, '').replace(',', '.'));
    if (isNaN(valor) || !/^\d{4}-\d{2}-\d{2}$/.test(data)) continue;
    itens.push({ data, desc: (c[1] || '').trim().toUpperCase(),
                 tipo: (c[3] || 'D').trim() === 'C' ? 'C' : 'D',
                 valor: Math.abs(valor), _arquivo: (c[5] || nomeArq).trim() });
  }
  return itens;
}

const brl = v => 'R$ ' + v.toFixed(2).replace('.', ',');
const CORTE = '2021-01-01';
let totalGeral = 0;

for (const arq of process.argv.slice(2)) {
  const itens = leCsv(fs.readFileSync(arq, 'utf8'), path.basename(arq));
  const r = M.dividir(itens, CORTE, { soDebitos: true, agrupar: 'rubrica' });
  const deb = itens.filter(i => i.tipo === 'D').reduce((s, i) => s + i.valor, 0);

  console.log('\n' + '='.repeat(84));
  console.log(path.basename(arq));
  console.log('='.repeat(84));
  console.log(`  lancamentos: ${itens.length}   debitos: ${brl(deb)}`);
  console.log(`  corte: ${CORTE}`);
  console.log('\n  CLASSIFICACAO LANCAMENTO POR LANCAMENTO');
  for (const it of itens) {
    const rub = M.rubricaFina(M.normalizarTexto(it.desc));
    const soma = rub && M.RUBRICAS_DESCONTO.has(rub);
    const mov = M.ehMovimentacao ? M.ehMovimentacao(M.normalizarTexto(it.desc)) : false;
    const exc = M.ehExcluido ? M.ehExcluido(M.normalizarTexto(it.desc)) : false;
    const marca = soma ? 'SOMA  ' : exc ? 'fora  ' : mov ? 'movim.' : '-     ';
    console.log(`    ${it.data}  ${it.tipo}  ${brl(it.valor).padStart(12)}  ` +
                `${marca} ${(rub || '').padEnd(14)} ${it.desc.slice(0, 40)}`);
  }
  const tot = r.totAnt + r.totRec;
  totalGeral += tot;
  console.log('\n  POR RUBRICA');
  for (const g of (r.grupos || [])) {
    console.log(`    ${(g.rubrica || g.chave || '?').padEnd(18)} ` +
                `ant ${brl(g.ant || 0).padStart(12)}  rec ${brl(g.rec || 0).padStart(12)}` +
                `  total ${brl((g.ant || 0) + (g.rec || 0)).padStart(12)}`);
  }
  console.log(`\n  anterior ao corte: ${brl(r.totAnt)}`);
  console.log(`  recente:           ${brl(r.totRec)}`);
  console.log(`  COBRANCA APURADA:  ${brl(tot)}`);
}

if (process.argv.length > 3)
  console.log('\n' + '='.repeat(84) + `\nTOTAL DE TODOS: ${brl(totalGeral)}`);
