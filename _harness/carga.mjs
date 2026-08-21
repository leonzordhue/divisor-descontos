/* Executa o <script> INTEIRO do index.html (motor + UI) com um DOM simulado,
   para pegar erro que só aparece no carregamento da página.

   Por que este arquivo existe: o `sintaxe.mjs` corta o script no marcador de UI
   e só compila o motor. O bloco de UI — onde ficam os addEventListener e o
   initDatas() — nunca era executado por gate nenhum. Um erro ali derruba o
   script todo e o botão "Calcular divisão" nunca sai de disabled, sem nenhum
   sintoma visível no resto da página. Foi exatamente o que aconteceu. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(AQUI, '..', 'index.html'), 'utf8');

const ini = html.indexOf("<script>\n'use strict'");
const corpo = html.slice(html.indexOf('>', ini) + 1);
const cru = corpo.slice(0, corpo.indexOf('</' + 'script>'));
const linhaBase = html.slice(0, ini).split('\n').length;

/* ---- o navegador NAO compila os bytes do arquivo -----------------------
   O HTML5 (13.2.5, "preprocessing the input stream") manda o parser trocar
   todo U+0000 do fluxo de entrada por U+FFFD. Logo, o codigo que o V8 recebe
   dentro de um <script> inline pode diferir do que esta gravado no arquivo.

   Ler o arquivo direto e compilar, como node e python fazem, NAO reproduz
   isso -- e foi por essa fresta que passou o defeito de 21/08/2026: um U+0000
   literal numa classe de caracteres de regex virou U+FFFD, inverteu a faixa,
   invalidou a regex e derrubou o <script> inteiro. Gate verde, pagina morta.

   Aqui a troca e' aplicada ANTES de compilar, para que o harness veja o mesmo
   codigo que o navegador ve. */
const script = cru.replace(/\u0000/g, '\uFFFD');
if (script !== cru) {
  const n = (cru.match(/\u0000/g) || []).length;
  console.log(`AVISO: ${n} U+0000 literal(is) no <script> — o navegador os ` +
              `troca por U+FFFD. Compilando como o navegador compila.`);
}

/* ---- ids realmente declarados no HTML ---------------------------------- */
const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));

/* ---- DOM mínimo: devolve elemento SÓ para id que existe no HTML -------- */
const criado = new Map();
const acessos = [];

function elemento(id) {
  if (!criado.has(id)) {
    const el = {
      id, value: '', textContent: '', innerHTML: '', disabled: false,
      checked: false, dataset: {}, children: [], files: [],
      style: {}, _ouvintes: {},
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      addEventListener(ev, fn) { this._ouvintes[ev] = fn; },
      closest() { return { classList: { add() {}, remove() {} } }; },
      querySelector() { return null; },
      appendChild() {}, remove() {}, click() {}, focus() {},
      getContext: () => ({ drawImage() {}, getImageData: () => ({ data: [] }) }),
      setAttribute() {}, getAttribute: () => null,
      toLocaleString() { return ''; },
    };
    criado.set(id, el);
  }
  return criado.get(id);
}

const doc = {
  querySelector(sel) {
    acessos.push(sel);
    const m = /^#([A-Za-z0-9_-]+)$/.exec(sel);
    if (m) return ids.has(m[1]) ? elemento(m[1]) : null;   // fiel ao HTML
    return elemento('_' + sel);
  },
  querySelectorAll: () => [],
  createElement: () => elemento('_novo'),
  getElementById(id) { return ids.has(id) ? elemento(id) : null; },
  body: elemento('_body'),
  addEventListener() {},
};

const ctx = {
  document: doc,
  window: { addEventListener() {}, matchMedia: () => ({ matches: false }) },
  location: { search: '', href: 'https://exemplo/' },
  navigator: { userAgent: 'node' },
  URLSearchParams,
  pdfjsLib: { GlobalWorkerOptions: {}, getDocument: () => ({ promise: Promise.resolve({}) }) },
  Tesseract: { createWorker: async () => ({}) },
  console, setTimeout, clearTimeout, setInterval, clearInterval,
  fetch: async () => ({ ok: true, text: async () => '' }),
  FileReader: class { readAsArrayBuffer() {} },
  Blob: class {}, URL: { createObjectURL: () => '', revokeObjectURL() {} },
  alert() {}, requestAnimationFrame(f) { f(); },
};
ctx.globalThis = ctx;
ctx.self = ctx;

let falhou = null;
try {
  vm.createContext(ctx);
  new vm.Script(script, { filename: 'index.html' }).runInContext(ctx);
} catch (e) {
  falhou = e;
}

console.log(`script do index.html: linhas ${linhaBase}–${linhaBase + script.split('\n').length}`);
console.log(`querySelector chamados no carregamento: ${acessos.length}`);

if (falhou) {
  console.log('\nERRO NO CARREGAMENTO: ' + falhou.name + ': ' + falhou.message);
  const st = (falhou.stack || '');
  const m = st.match(/index\.html:(\d+)/);
  if (m) {
    const rel = +m[1], abs = linhaBase + rel - 1;
    console.log(`em index.html linha ${abs}\n`);
    const L = script.split('\n');
    for (let i = Math.max(0, rel - 5); i < Math.min(L.length, rel + 4); i++)
      console.log((i === rel - 1 ? '>>> ' : '    ') + (linhaBase + i) + ': ' + L[i]);
  } else {
    console.log(st.split('\n').slice(0, 10).join('\n'));
  }
  // nulos encontrados ajudam a apontar a causa
  const nulos = [...new Set(acessos)].filter(s => {
    const mm = /^#([A-Za-z0-9_-]+)$/.exec(s);
    return mm && !ids.has(mm[1]);
  });
  if (nulos.length) console.log('\nseletores que devolveram null: ' + nulos.join(', '));
  process.exit(1);
}

/* ---- o carregamento tem de deixar a UI utilizável -------------------- */
let falhas = 0;
const erro = m => { console.log('  x ' + m); falhas++; };
const ok = m => console.log('  . ' + m);

console.log('\nestado da UI depois do carregamento:');
const corte = criado.get('corte');
if (!corte || !/^\d{4}-\d{2}-\d{2}$/.test(corte.value))
  erro(`#corte nao foi preenchido por initDatas() (valor: ${corte ? JSON.stringify(corte.value) : 'elemento nao tocado'})`);
else ok(`#corte preenchido: ${corte.value}`);

const arq = criado.get('arquivos');
if (!arq || typeof arq._ouvintes.change !== 'function')
  erro('#arquivos sem ouvinte de "change" — escolher arquivo nao habilita o botao');
else ok('#arquivos tem ouvinte de change');

const btn = criado.get('btnProc');
if (!btn || typeof btn._ouvintes.click !== 'function')
  erro('#btnProc sem ouvinte de "click" — o botao nao dispara o calculo');
else ok('#btnProc tem ouvinte de click');

/* simula o usuario escolhendo um arquivo: o botao TEM de habilitar */
if (arq && typeof arq._ouvintes.change === 'function') {
  btn.disabled = true;
  try {
    arq._ouvintes.change({ target: { files: [{ name: 'extrato.pdf', size: 2048 }] } });
    if (btn.disabled) erro('apos escolher arquivo o #btnProc CONTINUA disabled');
    else ok('apos escolher arquivo o #btnProc habilita');
  } catch (e) {
    erro('o ouvinte de change lancou: ' + e.message);
  }
}

console.log('\n' + (falhas ? `CARGA REPROVADA — ${falhas} problema(s).`
                           : 'CARGA OK — a pagina fica utilizavel.'));
process.exit(falhas ? 1 : 0);
