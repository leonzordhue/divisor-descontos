/* Raia C — engenharia reversa da matriz de rubricas a partir do dado do cliente.
   Percorre os 15 extratos reais e ranqueia por VALOR as descricoes que hoje caem em
   "nao classificado". O topo dessa lista e o que o banco de fato imprime — e portanto o
   que os termos de match precisam cobrir. Descarta o que e claramente movimentacao. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const W = path.resolve(AQUI, '..');
const REAIS = path.join(AQUI, 'reais');
const html = fs.readFileSync(path.join(W, 'index.html'), 'utf8');
const ini = html.indexOf("<script>\n'use strict'");
const corpo = html.slice(html.indexOf('>', ini) + 1);
let motor = corpo.slice(0, corpo.search(/\/\*\s*-+\s*UI\s*-+/));
motor += `\nglobalThis.__M={detectarTipo,PARSERS,dividir,parseBradesco,normalizarTexto,
  ehMovimentacao,rubricaFina};\n`;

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

const acc = new Map();   // descricao normalizada -> {valor, n, mov, arquivos:Set}
for (const f of fs.readdirSync(REAIS).filter(f => f.endsWith('.json'))) {
  ATUAL = JSON.parse(fs.readFileSync(path.join(REAIS, f), 'utf8'));
  const arq = { name: ATUAL.arquivo, arrayBuffer: async () => new ArrayBuffer(0) };
  const tipo = await M.detectarTipo(arq);
  if (tipo === 'IMAGEM') continue;
  let itens = [];
  try { itens = await (M.PARSERS[tipo] || M.parseBradesco)(arq); } catch { continue; }
  for (const it of itens) {
    if (it.tipo !== 'D') continue;
    const norm = M.normalizarTexto(it.desc);
    if (M.rubricaFina(norm) && !M.ehMovimentacao(norm)) continue;   // já classificado
    // agrupa tirando numeros e nomes proprios longos do fim
    const chave = norm.replace(/\d+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 46);
    if (!chave) continue;
    const a = acc.get(chave) || { valor: 0, n: 0, mov: M.ehMovimentacao(norm), arqs: new Set() };
    a.valor += it.valor; a.n++; a.arqs.add(ATUAL.arquivo);
    acc.set(chave, a);
  }
}

const brl = v => v.toFixed(2).replace('.', ',');
const todas = [...acc.entries()].sort((a, b) => b[1].valor - a[1].valor);
const naoMov = todas.filter(([, v]) => !v.mov);
const mov = todas.filter(([, v]) => v.mov);

console.log('#'.repeat(100));
console.log('DESCRICOES NAO CLASSIFICADAS que NAO sao movimentacao — candidatas a rubrica');
console.log('#'.repeat(100));
console.log('valor'.padStart(14) + '  n'.padStart(6) + '  arq'.padStart(5) + '  descricao');
console.log('-'.repeat(100));
for (const [k, v] of naoMov.slice(0, 45))
  console.log(brl(v.valor).padStart(14) + String(v.n).padStart(6) +
              String(v.arqs.size).padStart(5) + '  ' + k);
console.log('-'.repeat(100));
console.log(`${naoMov.length} descricoes distintas, R$ ${brl(naoMov.reduce((s,[,v])=>s+v.valor,0))}`);

console.log('\n' + '#'.repeat(100));
console.log('Bloqueadas por ehMovimentacao (prefixo COMPRA/PIX/SAQUE/PAGTO...) — conferir se');
console.log('alguma e tarifa disfarcada de movimentacao');
console.log('#'.repeat(100));
for (const [k, v] of mov.slice(0, 15))
  console.log(brl(v.valor).padStart(14) + String(v.n).padStart(6) + '  ' + k);
console.log(`\n${mov.length} descricoes, R$ ${brl(mov.reduce((s,[,v])=>s+v.valor,0))}`);
