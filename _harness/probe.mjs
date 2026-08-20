/* Sondagens pontuais sobre o motor entregue. */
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
motor += `\nglobalThis.__M={LIBRARY,normalizarTexto,rubricaFina,
  detectarTipo,PARSERS,dividir,_pv,_nd,_linhas,_rows,parseINSS};\n`;

let ATUAL = null;
globalThis.pdfjsLib = { GlobalWorkerOptions: {}, getDocument() {
  const d = ATUAL;
  return { promise: Promise.resolve({ numPages: d.paginas.length,
    getPage: p => Promise.resolve({ getTextContent: () => Promise.resolve({
      items: d.paginas[p-1].map(i => ({ str: i.str, transform: [1,0,0,1,i.x,i.y] })) }) }) }) };
}};
vm.runInThisContext(motor, { filename: 'motor.js' });
const M = globalThis.__M;

console.log('### 1. rubricaFina — descricoes reais que importam ao escritorio');
const casos = ['CONSIGNACAO - CARTAO', 'CONSIGNACAO CARTAO', 'EMPRESTIMO SOBRE A RMC',
  'DESC. RMC', 'RESERVA DE MARGEM CONSIGNAVEL', 'EMPRESTIMO SOBRE A RCC',
  'CESTA BASICA DE SERVICO', 'PACOTE DE SERVICOS 10722', 'SEGURO PRESTAMISTA VIDA',
  'TARIFA DE CADASTRO', 'SAQUE BANCO24HORAS', 'COMPRA ELO DEBITO VISTA MEGA SUPERMERCADOS',
  'TRANSFERENCIA PIX DES: ALINE SOUZA', 'APLICACAO CDB', 'PAGTO ELETRON COBRANCA TERRENO',
  'CONSIG.CARTAO', 'RCC-CARTAO', 'SEG/PREST', 'MENSALIDADE  PACOTE'];
for (const c of casos) {
  const n = M.normalizarTexto(c);
  console.log(`   ${(M.rubricaFina(n) || '(nenhuma)').padEnd(17)} <- ${c}`);
}

console.log('\n### 2. normalizarTexto preserva pontuacao?');
console.log('   ', JSON.stringify(M.normalizarTexto('Consignação - Cartão/Débito  x')));

console.log('\n### 3. parseINSS: todo item sai como tipo D?');
ATUAL = JSON.parse(fs.readFileSync(path.join(AQUI, 'items/amostra-contracheques.json'), 'utf8'));
const it = await M.parseINSS({ name: 'x', arrayBuffer: async () => new ArrayBuffer(0) });
const tipos = {};
for (const i of it) tipos[i.tipo] = (tipos[i.tipo] || 0) + 1;
console.log('   tipos:', JSON.stringify(tipos), ' total:', it.length);
const semD = it.filter(i => i.tipo !== 'D');
console.log('   amostra nao-D:', semD.slice(0, 3).map(i => `${i.tipo}|${i.desc}|${i.valor}`));
console.log('   datas distintas:', [...new Set(it.map(i => i.data))].sort().slice(0, 6), '...');
console.log('   itens com data de HOJE (comp vazia):',
  it.filter(i => i.data === new Date().toISOString().slice(0, 10)).length);
console.log('   descricoes que sao TOTAL/agregado:',
  it.filter(i => /TOTAL|LIQUIDO|BRUTO|MR DO PERIODO/.test(i.desc)).length);

console.log('\n### 4. dedup por conteudo: removido — 3 cobrancas iguais devem somar');
const rep = [
  {data:'2024-01-10',desc:'TARIFA PACOTE',tipo:'D',valor:12.9,_arquivo:'a.pdf'},
  {data:'2024-01-10',desc:'TARIFA PACOTE',tipo:'D',valor:12.9,_arquivo:'a.pdf'},
  {data:'2024-01-10',desc:'TARIFA PACOTE',tipo:'D',valor:12.9,_arquivo:'a.pdf'}];
const dr = M.dividir(rep, '2021-01-01', {soDebitos:true, agrupar:'rubrica'});
console.log(`   3 x R$ 12,90 -> recente R$ ${dr.totRec.toFixed(2)} em ${dr.nRec} lancamentos`);

console.log('\n### 5. comparador de ordenacao e transitivo?');
const yGap = 8;
const mk = (y, x) => ({ transform: [1,0,0,1,x,y], str: `y${y}x${x}` });
const itens = [mk(100,10), mk(106,5), mk(112,1), mk(94,20), mk(88,30)];
console.log('   entrada :', itens.map(i=>i.str).join(' '));
console.log('   _linhas :', JSON.stringify(M._linhas(itens, yGap)));
console.log('   (y 112,106,100,94,88 estao a 6 de distancia: cada par "empata" mas os');
console.log('    extremos nao — ordem fica indefinida)');

console.log('\n### 6. _nd em casos de borda');
for (const d of ['27/07/2022','27/07/99','5/7/2022','27/07','texto qualquer','']) {
  console.log(`   ${JSON.stringify(d).padEnd(18)} -> ${JSON.stringify(M._nd(d))}`);
}

console.log('\n### 7. categoria/confidence sao usados em algum lugar?');
const usa = /it\.categoria|\.confidence|categoria:/g;
const todoScript = corpo.slice(0, corpo.lastIndexOf('</script'));
const ocorr = [...todoScript.matchAll(/^.*(?:it\.categoria|\.confidence).*$/gm)].map(m=>m[0].trim());
console.log('   linhas que leem categoria/confidence fora dos parsers:');
ocorr.forEach(l => console.log('     ', l.slice(0, 100)));
