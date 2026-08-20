/* Amarra o codigo a tabela de referencia.
   `rubricas-catalogo.md` e a FONTE. `LIBRARY.RUBRICS` no index.html tem de refletir ela.
   Qualquer divergencia — codigo a mais, codigo a menos, termo inventado, termo perdido,
   ordem trocada — sai como erro. Assim "se atenham a tabela" nao depende de disciplina. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const W = path.resolve(AQUI, '..');

const norm = s => s.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^A-Z0-9]+/g, ' ').trim();

/* ---- tabela de referencia ---- */
const md = fs.readFileSync(path.join(W, 'rubricas-catalogo.md'), 'utf8');
const tabela = [];
for (const l of md.split('\n')) {
  const m = l.match(/^\|\s*(\d+)\s*\|\s*([A-Z0-9_]+)\s*\|([^|]*)\|([^|]*)\|([^|]*)\|/);
  if (!m) continue;
  tabela.push({ num: +m[1], cod: m[2].trim(), rotulo: m[3].trim(),
                classe: m[4].replace(/\*/g, '').trim(),
                termos: m[5].split('·').map(t => norm(t)).filter(Boolean) });
}

/* ---- catalogo no codigo ---- */
const html = fs.readFileSync(path.join(W, 'index.html'), 'utf8');
const i = html.indexOf('RUBRICS: Object.freeze([');
const bloco = html.slice(i, html.indexOf('])', i));
const codigo = [];
for (const m of bloco.matchAll(/\['([A-Z0-9_]+)',\s*\[([^\]]*)\]\]/g)) {
  codigo.push({ cod: m[1],
    termos: [...m[2].matchAll(/'([^']*)'/g)].map(x => norm(x[1])).filter(Boolean) });
}

let falhas = 0;
const err = m => { console.log('  ✗ ' + m); falhas++; };
const ok = m => console.log('  ✓ ' + m);

console.log(`tabela de referencia: ${tabela.length} rubricas · codigo: ${codigo.length}`);

const codsT = tabela.map(r => r.cod), codsC = codigo.map(r => r.cod);
const faltando = codsT.filter(c => !codsC.includes(c));
const sobrando = codsC.filter(c => !codsT.includes(c));
if (faltando.length) err(`na tabela e NAO no codigo: ${faltando.join(', ')}`);
if (sobrando.length) err(`no codigo e NAO na tabela (inventado): ${sobrando.join(', ')}`);
if (!faltando.length && !sobrando.length) ok('mesmo conjunto de codigos');

/* ordem importa: vence a primeira rubrica que casa */
if (!faltando.length && !sobrando.length) {
  const fora = codsT.filter((c, k) => codsC[k] !== c);
  if (fora.length) err(`ordem diferente da tabela a partir de "${fora[0]}" ` +
    `(a ordem define qual rubrica vence)`);
  else ok('mesma ordem de precedencia');
}

/* termos: todo termo da tabela tem de existir no codigo */
let perdidos = 0, extras = 0;
for (const r of tabela) {
  const c = codigo.find(x => x.cod === r.cod);
  if (!c) continue;
  const falta = r.termos.filter(t => !c.termos.includes(t));
  const mais = c.termos.filter(t => !r.termos.includes(t));
  if (falta.length) { perdidos++; err(`${r.cod}: termo da tabela ausente no codigo -> ` +
    falta.map(t => `"${t}"`).join(', ')); }
  if (mais.length) { extras++; console.log(`  ! ${r.cod}: termo no codigo fora da tabela -> ` +
    mais.map(t => `"${t}"`).join(', ')); }
}
if (!perdidos) ok('nenhum termo da tabela ficou de fora do codigo');
if (extras) err(`${extras} rubrica(s) com termo no codigo que nao esta na tabela — ` +
  `a tabela e a referencia, registre lá`);
else if (!perdidos) ok('nenhum termo inventado no codigo');

/* a coluna Classe da tabela tem de bater com a lista branca do codigo */
const k = html.indexOf('const RUBRICAS_DESCONTO = new Set([');
const wl = new Set([...html.slice(k, html.indexOf(']);', k)).matchAll(/'([A-Z0-9_]+)'/g)]
  .map(m => m[1]));
const divergem = tabela.filter(r => (r.classe.toLowerCase() === 'soma') !== wl.has(r.cod));
if (divergem.length) err('coluna Classe diverge da lista branca: ' +
  divergem.map(r => `${r.cod} (tabela diz "${r.classe}")`).join(', '));
else ok(`classe confere: ${wl.size} somam, ${tabela.length - wl.size} fora do total`);

/* Fecha o laço com a PLANILHA OFICIAL. A tabela .md é gerada a partir do código, então
   comparar só os dois seria tautológico — passaria mesmo se ambos estivessem errados.
   Aqui confere que todo código ATIVO do rubricas_exported_1.xlsx existe no código. */
const OFIC = fs.readFileSync(path.join(AQUI, 'catalogo_oficial.txt'), 'utf8')
  .split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'));
const EXCL = ['RMC', 'RCC', 'CESTA'];
const esperados = OFIC.filter(c => !EXCL.includes(c));
const semCod = esperados.filter(c => !codsC.includes(c));
if (semCod.length) err('código ATIVO na planilha oficial e ausente no index.html: ' +
                       semCod.join(', '));
else ok(`os ${esperados.length} códigos ativos da planilha oficial estão no código`);

console.log('\n' + (falhas ? `CATALOGO DIVERGE — ${falhas} problema(s).`
                           : 'CATALOGO EM DIA com rubricas-catalogo.md') + '\n');
process.exit(falhas ? 1 : 0);
