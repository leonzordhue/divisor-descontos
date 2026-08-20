/* Valida a sintaxe do script inteiro do index.html (motor + UI) e checa que todo
   id referenciado por $('#...') existe no HTML. */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const W = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(W, 'index.html'), 'utf8');
const ini = html.indexOf("<script>\n'use strict'");
const fim = html.lastIndexOf('</script>');
const script = html.slice(html.indexOf('>', ini) + 1, fim);

try {
  new vm.Script(script, { filename: 'index-inline.js' });
  console.log('sintaxe do <script>: OK  (' + script.split('\n').length + ' linhas)');
} catch (e) {
  console.log('sintaxe do <script>: FALHOU ->', e.message);
  process.exit(1);
}

const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
const usados = new Set([...script.matchAll(/\$\('#([A-Za-z0-9_-]+)'\)/g)].map(m => m[1]));
const faltando = [...usados].filter(u => !ids.has(u));
console.log('ids referenciados por $():', usados.size,
            '| ausentes no HTML:', faltando.length ? faltando.join(', ') : 'nenhum');

const declaradas = new Set([...script.matchAll(/^(?:async\s+)?function\s+([A-Za-z_]\w*)/gm)].map(m => m[1]));
const chamadas = new Set([...script.matchAll(/(?<![\w.$])([a-z_][\w]*)\s*\(/g)].map(m => m[1]));
const nativas = new Set(['if','for','while','switch','catch','return','typeof','await','function',
  'parseFloat','parseInt','isNaN','String','Number','Object','Array','Set','Map','Blob','require',
  'setTimeout','fetch','decodeURI','encodeURI','print','alert','confirm','escape']);
const suspeitas = [...chamadas].filter(c => !declaradas.has(c) && !nativas.has(c) &&
  !new RegExp('(?:const|let|var)\\s+' + c + '\\b').test(script));
console.log('chamadas sem definicao aparente:', suspeitas.length ? suspeitas.join(', ') : 'nenhuma');

for (const morta of ['_dedup']) {
  console.log(`referencia a ${morta}:`, script.includes(morta) ? 'AINDA EXISTE' : 'removida');
}

/* Identificadores que foram REMOVIDOS do projeto por serem nocivos ou mortos. Se
   reaparecerem, e porque alguem colou trecho antigo — e o codigo quebra em runtime.
   `_classificar` (morto, F7) e `_dedup` (apagava cobranca legitima, F2) ja voltaram
   duas vezes pela rota de OCR. */
const REMOVIDOS = ['_classificar', '_dedup'];
const voltaram = REMOVIDOS.filter(id => script.includes(id + '('));
if (voltaram.length) {
  console.log('IDENTIFICADOR REMOVIDO REAPARECEU: ' + voltaram.join(', ') +
              '  <<< isto quebra em runtime (ReferenceError)');
  process.exitCode = 1;
} else {
  console.log('identificadores removidos: nenhum reapareceu');
}
