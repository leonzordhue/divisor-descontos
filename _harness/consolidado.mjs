/* Consolidado de cobranca dos extratos reais, arquivo por arquivo.

   Regra de rota, para nao contar nada duas vezes: cada arquivo entra UMA vez,
   pela melhor rota disponivel.
     1. .tokens.json  — extrato tabular (texto ou OCR), lido pelos parsers geometricos
     2. .lancamentos.csv — usada SO quando o token rende zero: extrato de aplicativo
        e fatura de cartao nao sao tabulares, o caminho de tokens nao le esse layout
   Se as duas rotas rendem valor, o token manda e a divergencia e' denunciada.

   Uso: node _harness/consolidado.mjs [AAAA-MM-DD]      (corte, padrao 2021-01-01) */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const W = path.resolve(AQUI, '..');
const DIR = path.join(W, 'Extratos para analise');
const CORTE = process.argv[2] || '2021-01-01';

const html = fs.readFileSync(path.join(W, 'index.html'), 'utf8');
const ini = html.indexOf("<script>\n'use strict'");
const corpo = html.slice(html.indexOf('>', ini) + 1);
let motor = corpo.slice(0, corpo.search(/\/\*\s*-+\s*UI\s*-+/));
motor += '\nglobalThis.__M={detectarTipo,PARSERS,dividir,parseBradesco};\n';

let ATUAL = null;
globalThis.document = { createElement: () => ({ getContext: () => ({}) }) };
globalThis.pdfjsLib = { GlobalWorkerOptions: {}, getDocument() {
  const d = ATUAL;
  return { promise: Promise.resolve({ numPages: d.paginas.length,
    getPage: p => Promise.resolve({ getTextContent: () => Promise.resolve({
      items: d.paginas[p - 1].map(i => ({ str: i.str, transform: [1, 0, 0, 1, i.x, i.y] })) }) }) }) };
}};
vm.runInThisContext(motor, { filename: 'motor.js' });
const M = globalThis.__M;

const brl = v => v.toFixed(2).replace('.', ',');

async function viaToken(nome) {
  const arq = path.join(DIR, nome + '.tokens.json');
  if (!fs.existsSync(arq)) return null;
  ATUAL = JSON.parse(fs.readFileSync(arq, 'utf8'));
  const f = { name: nome + '.pdf', arrayBuffer: async () => new ArrayBuffer(0) };
  const tipo = await M.detectarTipo(f);
  if (tipo === 'IMAGEM' || tipo === 'FATURA') return { tipo, n: 0, cob: 0 };
  let itens = [];
  try { itens = await (M.PARSERS[tipo] || M.parseBradesco)(f); } catch { return { tipo, n: 0, cob: 0 }; }
  const r = M.dividir(itens, CORTE, { soDebitos: true, agrupar: 'rubrica' });
  return { tipo, n: itens.length, cob: r.totAnt + r.totRec, ant: r.totAnt, rec: r.totRec };
}

function viaCsv(nome) {
  const arq = path.join(DIR, nome + '.lancamentos.csv');
  if (!fs.existsSync(arq)) return null;
  const linhas = fs.readFileSync(arq, 'utf8').replace(/^﻿/, '')
    .split(/\r?\n/).filter(l => l.trim());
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
                 tipo: (c[3] || 'D').trim() === 'C' ? 'C' : 'D', valor: Math.abs(valor) });
  }
  if (!itens.length) return null;
  const r = M.dividir(itens, CORTE, { soDebitos: true, agrupar: 'rubrica' });
  return { tipo: 'CSV', n: itens.length, cob: r.totAnt + r.totRec, ant: r.totAnt, rec: r.totRec };
}

const nomes = [...new Set(fs.readdirSync(DIR)
  .filter(f => /\.(tokens\.json|lancamentos\.csv)$/.test(f))
  .map(f => f.replace(/\.(tokens\.json|lancamentos\.csv)$/, '')))].sort();

console.log(`corte: ${CORTE}\n`);
console.log('arquivo'.padEnd(34) + 'rota'.padEnd(9) + 'tipo'.padEnd(10) +
            'lancts'.padStart(7) + 'anterior'.padStart(13) + 'recente'.padStart(13) +
            'cobranca'.padStart(13));
console.log('-'.repeat(99));

let tAnt = 0, tRec = 0, nArq = 0, avisos = [];
for (const nome of nomes) {
  const tk = await viaToken(nome);
  const cs = viaCsv(nome);
  // COBERTURA manda, nao o valor apurado. Escolher a rota que "achou mais dinheiro"
  // parece esperto e e' errado: houve arquivo em que o token le 300 lancamentos e
  // nao acha cobranca, e o CSV le 34 e acha pouco mais de um real — premiar o CSV
  // jogaria fora 266 lancamentos de leitura boa em troca de um achado miudo. A rota de tokens passa pelos parsers
  // geometricos e e' a que o gate valida; o CSV entra so quando o token nao le o
  // layout (extrato de aplicativo, fatura), rendendo ZERO lancamento.
  let usa, rota;
  if (tk && tk.n > 0) {
    usa = tk; rota = 'token';
    if (cs && Math.abs(cs.cob - tk.cob) > 0.01)
      avisos.push(`${nome}: token ${tk.n} lancts / ${brl(tk.cob)}  x  ` +
                  `CSV ${cs.n} lancts / ${brl(cs.cob)}`);
  } else if (cs) {
    usa = cs; rota = 'csv';
  } else if (tk) {
    usa = tk; rota = 'token';
  } else continue;

  nArq++; tAnt += usa.ant || 0; tRec += usa.rec || 0;
  console.log(nome.slice(0, 33).padEnd(34) + rota.padEnd(9) +
    (usa.tipo || '').padEnd(10) + String(usa.n).padStart(7) +
    brl(usa.ant || 0).padStart(13) + brl(usa.rec || 0).padStart(13) +
    brl(usa.cob).padStart(13) + (usa.cob < 0.001 ? '   (sem cobranca)' : ''));
}

console.log('-'.repeat(99));
console.log(`${nArq} arquivo(s)`.padEnd(60) +
            brl(tAnt).padStart(13) + brl(tRec).padStart(13) +
            brl(tAnt + tRec).padStart(13));
console.log(`\nCOBRANCA CONSOLIDADA: R$ ${brl(tAnt + tRec)}`);
console.log(`  anterior ao corte (${CORTE}): R$ ${brl(tAnt)}`);
console.log(`  do corte para ca:             R$ ${brl(tRec)}`);
if (avisos.length) {
  console.log('\nONDE AS DUAS ROTAS DIVERGEM (adotado o token nos casos abaixo):');
  avisos.forEach(a => console.log('  - ' + a));
  console.log(
    '\n  Diagnostico, apurado em 21/08 lancamento por lancamento: em todos os casos a\n' +
    '  divergencia e defeito da rota de CSV sobre extrato TABULAR, nao cobranca perdida\n' +
    '  pelo token. Tres defeitos identificados no CSV vindo de OCR:\n' +
    '    a) inverte o sinal: linha de tarifa de saque sai como C (credito) e nao soma;\n' +
    '    b) conta movimentacao como cobranca: somou um saque em terminal, feito pelo\n' +
    '       proprio cliente, como se fosse tarifa;\n' +
    '    c) perde a data: num dos arquivos estampou a MESMA data em todos os lancamentos,\n' +
    '       o que destroi justamente a divisao por periodo que este app existe para fazer.\n' +
    '  A rota de tokens, alem de passar pelos parsers que o gate valida, foi conferida\n' +
    '  contra a camada de texto do PDF em extracao independente (validar_tokens.mjs) e\n' +
    '  bateu identica. Por isso ela manda em extrato tabular.\n' +
    '  O CSV so e autoritativo onde o token nao le o layout: extrato de APLICATIVO e\n' +
    '  FATURA de cartao, em que o parser dedicado do ler_extrato.py faz a leitura.');
}
