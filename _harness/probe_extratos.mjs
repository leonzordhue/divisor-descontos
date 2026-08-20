/* O encadeamento de sub-linhas do Bradesco pode ter colado a descricao de uma
   transacao na seguinte e fabricado rubrica. Lista TODO item reconhecido do arquivo
   grande com a descricao integral, e procura descricoes suspeitas de fusao. */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const W = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AQUI = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(W, 'index.html'), 'utf8');
const ini = html.indexOf('<script>\n\'use strict\'');
const corpo = html.slice(html.indexOf('>', ini) + 1);
let motor = corpo.slice(0, corpo.search(/\/\*\s*-+\s*UI\s*-+/));
motor += `\nglobalThis.__M={parseBradesco,dividir,rubricaFina,normalizarTexto,chaveGrupo};\n`;

const dados = JSON.parse(fs.readFileSync(path.join(AQUI, 'items/amostra-extratos.json'), 'utf8'));
globalThis.pdfjsLib = { GlobalWorkerOptions: {}, getDocument: () => ({ promise: Promise.resolve({
  numPages: dados.paginas.length,
  getPage: p => Promise.resolve({ getTextContent: () => Promise.resolve({
    items: dados.paginas[p-1].map(i => ({ str: i.str, transform: [1,0,0,1,i.x,i.y] })) }) }) }) }) };
vm.runInThisContext(motor, { filename: 'motor.js' });
const M = globalThis.__M;

const itens = await M.parseBradesco({ name: 'x', arrayBuffer: async () => new ArrayBuffer(0) });
const deb = itens.filter(i => i.tipo === 'D');
console.log(`itens: ${itens.length}  debitos: ${deb.length}`);

console.log('\n--- TODO debito com rubrica de DESCONTO reconhecida ---');
for (const it of deb) {
  const g = M.chaveGrupo(it, 'rubrica');
  if (g.rec) console.log(`   ${it.data}  R$ ${it.valor.toFixed(2).padStart(9)}  ` +
                         `[${g.label}]  ${it.desc}`);
}

console.log('\n--- descricoes anormalmente longas (indicio de fusao de transacoes) ---');
const longas = itens.filter(i => i.desc.length > 90)
  .sort((a, b) => b.desc.length - a.desc.length);
console.log(`   ${longas.length} de ${itens.length} itens com descricao > 90 chars`);
for (const it of longas.slice(0, 8)) console.log(`   ${it.desc.length}ch: ${it.desc.slice(0,150)}`);

console.log('\n--- itens com DOIS valores no texto (transacoes coladas?) ---');
const doisVal = itens.filter(i => (i.desc.match(/\d{1,3}(\.\d{3})*,\d{2}/g) || []).length >= 2);
console.log(`   ${doisVal.length} item(ns)`);
for (const it of doisVal.slice(0, 5)) console.log(`   ${it.desc.slice(0,140)}`);

console.log('\n--- conferencia de totais do proprio extrato ---');
const somaD = deb.reduce((s, i) => s + i.valor, 0);
const somaC = itens.filter(i => i.tipo === 'C').reduce((s, i) => s + i.valor, 0);
console.log(`   debitos lidos: R$ ${somaD.toFixed(2)}   creditos lidos: R$ ${somaC.toFixed(2)}`);

console.log('\n--- top 12 nao classificados (conferir se algum e desconto) ---');
const r = M.dividir(itens, '2021-01-01', { soDebitos: true, agrupar: 'rubrica' });
for (const l of r.naoClass.slice(0, 12))
  console.log(`   R$ ${l.total.toFixed(2).padStart(11)}  n=${String(l.n).padStart(3)}  ${l.label.slice(0,72)}`);
