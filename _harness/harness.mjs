/* Harness headless: roda os parsers REAIS do index.html contra os itens de texto
   extraidos dos PDFs de amostra. Nao reimplementa nada — recorta o <script> do
   arquivo entregue e stub-a apenas o pdfjsLib. */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const W = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AQUI = path.dirname(fileURLToPath(import.meta.url));
const ITEMS = path.join(AQUI, 'items');

/* ---- recorta o motor (tudo antes do bloco de UI) ---- */
const html = fs.readFileSync(path.join(W, 'index.html'), 'utf8');
const ini = html.indexOf('<script>\n\'use strict\'');
if (ini < 0) throw new Error('bloco <script> do motor nao encontrado');
const corpo = html.slice(html.indexOf('>', ini) + 1);
const marcaUI = corpo.search(/\/\*\s*-+\s*UI\s*-+/);
if (marcaUI < 0) throw new Error('marca de inicio da UI nao encontrada');
let motor = corpo.slice(0, marcaUI);

/* exporta o que o harness precisa */
motor += `\nglobalThis.__M = {LIBRARY, normalizarTexto, rubricaFina,
  detectarTipo, PARSERS, dividir, chaveGrupo, _pv, _nd, _linhas, _rows, escaparHtml,
  parseBradesco, parseBB, parseCaixa, parseItau, parseC6, parseINSS};\n`;

/* ---- stub do PDF.js alimentado pelo JSON ---- */
let ATUAL = null;
globalThis.pdfjsLib = {
  GlobalWorkerOptions: {},
  getDocument() {
    const d = ATUAL;
    return { promise: Promise.resolve({
      numPages: d.paginas.length,
      getPage: (p) => Promise.resolve({
        getTextContent: () => Promise.resolve({
          items: d.paginas[p - 1].map(i => ({ str: i.str, transform: [1,0,0,1,i.x,i.y] }))
        })
      })
    })};
  }
};
const arquivoFake = (nome) => ({ name: nome, arrayBuffer: async () => new ArrayBuffer(0) });

const { default: vm } = await import('node:vm');
vm.runInThisContext(motor, { filename: 'motor.js' });
const M = globalThis.__M;

/* ------------------------------ execucao -------------------------------- */
const casos = fs.readdirSync(ITEMS).filter(f => f.endsWith('.json'));
const brl = v => 'R$ ' + v.toFixed(2).replace('.', ',');
const resumo = [];

for (const c of casos) {
  ATUAL = JSON.parse(fs.readFileSync(path.join(ITEMS, c), 'utf8'));
  const f = arquivoFake(ATUAL.arquivo);
  const tipo = await M.detectarTipo(f);
  let itens = [];
  let erro = null;
  try { itens = await (M.PARSERS[tipo] || M.parseBradesco)(f); }
  catch (e) { erro = e.message; }

  console.log('='.repeat(78));
  console.log(`${ATUAL.arquivo}  ->  tipo detectado: ${tipo}${erro ? '  ERRO: ' + erro : ''}`);
  console.log('='.repeat(78));
  const deb = itens.filter(i => i.tipo === 'D');
  const cre = itens.filter(i => i.tipo === 'C');
  const soma = a => a.reduce((s, i) => s + i.valor, 0);
  console.log(`  lancamentos: ${itens.length}  (D: ${deb.length} = ${brl(soma(deb))}` +
              `  |  C: ${cre.length} = ${brl(soma(cre))})`);
  const semData = itens.filter(i => !/^\d{4}-\d{2}-\d{2}$/.test(i.data || ''));
  if (semData.length) console.log(`  SEM DATA VALIDA: ${semData.length}`);
  const datas = itens.map(i => i.data).filter(Boolean).sort();
  if (datas.length) console.log(`  periodo: ${datas[0]} .. ${datas[datas.length - 1]}`);

  for (const it of itens.slice(0, 24)) {
    const r = M.rubricaFina(M.normalizarTexto(it.desc));
    console.log(`    ${it.data} ${it.tipo} ${String(brl(it.valor)).padStart(13)}  ` +
                `${(r || '-').padEnd(16)} ${it.desc.slice(0, 52)}`);
  }
  if (itens.length > 24) console.log(`    ... +${itens.length - 24} lancamentos`);

  const r = M.dividir(itens, '2021-01-01', { soDebitos: true, agrupar: 'rubrica' });
  console.log(`  DESCONTOS RECONHECIDOS  corte 2021-01-01: anterior ${brl(r.totAnt)} ` +
              `(${r.nAnt})  |  recente ${brl(r.totRec)} (${r.nRec})`);
  for (const l of r.linhas) {
    console.log(`     ${l.label.padEnd(38)} ant ${String(brl(l.ant)).padStart(12)}  ` +
                `rec ${String(brl(l.rec)).padStart(12)}  n=${l.n}`);
  }
  console.log(`  IDENTIFICADO fora do total (principal de operacao): ` +
              `${brl(r.idAnt + r.idRec)} em ${r.nId} lancamento(s)`);
  for (const l of r.identif) console.log(`     ${l.label.padEnd(38)} ` +
    `ant ${String(brl(l.ant)).padStart(12)}  rec ${String(brl(l.rec)).padStart(12)}  n=${l.n}`);
  console.log(`  NAO CLASSIFICADOS (movimentacao): ${brl(r.outAnt + r.outRec)} em ` +
              `${r.nOut} lancamento(s), ${r.naoClass.length} descricao(oes) distinta(s)`);
  const fecha = (r.totAnt + r.totRec) + (r.idAnt + r.idRec) + (r.outAnt + r.outRec) + r.valSemData;
  const debTot = soma(deb);
  console.log(`  FECHAMENTO: desconto+identificado+naoclass+semdata = ${brl(fecha)} ` +
              `vs total de debitos ${brl(debTot)}  ` +
              `${Math.abs(fecha - debTot) < 0.01 ? 'OK' : 'DIVERGE'}`);
  console.log(`  SEM DATA VALIDA: ${r.semData} lancamento(s) = ${brl(r.valSemData)}`);
  resumo.push({ arq: ATUAL.arquivo, tipo, n: itens.length, erro,
                totD: soma(deb), ant: r.totAnt, rec: r.totRec,
                out: r.outAnt + r.outRec });
  console.log();
}

console.log('#'.repeat(78));
console.log('RESUMO');
console.log('#'.repeat(78));
for (const r of resumo) {
  console.log(`  ${r.arq.padEnd(30)} ${r.tipo.padEnd(9)} n=${String(r.n).padStart(4)}  ` +
              `debitos ${String(brl(r.totD)).padStart(14)}  ` +
              `DESCONTO ant ${String(brl(r.ant)).padStart(12)} rec ${String(brl(r.rec)).padStart(12)}` +
              `  nao-class ${String(brl(r.out)).padStart(13)}${r.erro ? '  ERRO' : ''}`);
}
