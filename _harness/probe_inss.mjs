/* Verifica a atribuicao de datas do parseINSS REAL: as competencias saem
   cronologicas e sem o mes fantasma do cabecalho de pagina? */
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
motor += `\nglobalThis.__M={parseINSS,dividir,rubricaFina,normalizarTexto};\n`;

const dados = JSON.parse(fs.readFileSync(path.join(AQUI, 'items/amostra-contracheques.json'), 'utf8'));
globalThis.pdfjsLib = { GlobalWorkerOptions: {}, getDocument: () => ({ promise: Promise.resolve({
  numPages: dados.paginas.length,
  getPage: p => Promise.resolve({ getTextContent: () => Promise.resolve({
    items: dados.paginas[p-1].map(i => ({ str: i.str, transform: [1,0,0,1,i.x,i.y] })) }) }) }) }) };
vm.runInThisContext(motor, { filename: 'motor.js' });
const M = globalThis.__M;

const itens = await M.parseINSS({ name: 'x', arrayBuffer: async () => new ArrayBuffer(0) });
console.log('itens lidos:', itens.length);

const porMes = new Map();
for (const it of itens) {
  const k = it.data || '(sem data)';
  porMes.set(k, (porMes.get(k) || 0) + 1);
}
const meses = [...porMes.keys()].filter(k => k !== '(sem data)').sort();
console.log('meses distintos:', meses.length, ' de', meses[0], 'a', meses[meses.length-1]);
console.log('sem data:', porMes.get('(sem data)') || 0);

/* um Historico de Creditos e cronologico: cada mes deve ter uma contagem parecida.
   Um mes com contagem muito acima dos outros denuncia o vazamento do cabecalho. */
const cont = meses.map(m => porMes.get(m));
const mediana = [...cont].sort((a,b)=>a-b)[Math.floor(cont.length/2)];
console.log('itens por mes — mediana:', mediana);
const suspeitos = meses.filter(m => porMes.get(m) > mediana * 2.5);
console.log('meses com contagem anomala (>2,5x a mediana):',
  suspeitos.length ? suspeitos.map(m => `${m}=${porMes.get(m)}`).join('  ') : 'nenhum');

console.log('\nmeses ausentes na sequencia (lacunas):');
const falta = [];
for (let i = 1; i < meses.length; i++) {
  const [ay,am] = meses[i-1].split('-').map(Number);
  const [by,bm] = meses[i].split('-').map(Number);
  const dif = (by - ay) * 12 + (bm - am);
  if (dif > 1) falta.push(`${meses[i-1]} -> ${meses[i]} (${dif-1} mes(es))`);
}
console.log('  ', falta.length ? falta.join('; ') : 'nenhuma');

console.log('\ndistribuicao (mes: n):');
console.log('  ' + meses.map(m => `${m.slice(0,7)}:${porMes.get(m)}`).join('  '));

const r = M.dividir(itens, '2023-01-01', { soDebitos: true, agrupar: 'rubrica' });
console.log('\nDIVISAO corte 2023-01-01 (dentro da faixa de dados — testa a virada):');
console.log(`   anterior R$ ${r.totAnt.toFixed(2)} (${r.nAnt})  |  ` +
            `recente R$ ${r.totRec.toFixed(2)} (${r.nRec})  |  semData ${r.semData}`);
for (const l of r.linhas) {
  console.log(`   ${l.label.padEnd(36)} ant ${String(l.ant.toFixed(2)).padStart(11)}  ` +
              `rec ${String(l.rec.toFixed(2)).padStart(11)}  n=${l.n}`);
}
