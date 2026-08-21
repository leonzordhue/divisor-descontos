/* GATE ÚNICO — rode antes de commitar qualquer mudança no index.html.
   Uso:  node _harness/verificar.mjs
   Sai com código 1 se algo quebrou; imprime o que mudou em relação ao esperado. */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const roda = (f) => spawnSync(process.execPath, [path.join(AQUI, f)],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

let falhas = 0;
const erro = (m) => { console.log('  ✗ ' + m); falhas++; };
const ok = (m) => console.log('  ✓ ' + m);

console.log('\n[0/6] a página CARREGA no navegador (script inteiro, motor + UI)');
{
  // Este passo é o primeiro de propósito. Os outros conferem se a conta está
  // certa; este confere se o código chega a rodar. Em 21/08/2026 um U+0000
  // literal numa regex derrubou o <script> inteiro: a conta estava certa, o
  // gate estava verde e a página estava morta — o botão "Calcular divisão"
  // nunca saía de disabled. Conta certa em página que não abre vale zero.
  const rc = spawnSync('python', [path.join(AQUI, 'varre_controle.py')],
                       { encoding: 'utf8' });
  if (rc.status !== 0) {
    erro('caractere de controle literal no index.html:\n' +
         (rc.stdout || '').split('\n').filter(l => l.trim())
           .map(l => '      ' + l).join('\n'));
  } else ok('nenhum caractere de controle literal');

  const r = roda('carga.mjs');
  const s = (r.stdout || '') + (r.stderr || '');
  if (r.status !== 0) {
    erro('a página não carrega:\n' +
         s.split('\n').filter(l => l.trim()).slice(0, 14)
          .map(l => '      ' + l).join('\n'));
  } else {
    ok('o script inteiro executa com o DOM simulado');
    if (/#btnProc habilita/.test(s)) ok('escolher arquivo habilita "Calcular divisão"');
    else erro('escolher arquivo NÃO habilita "Calcular divisão"');
  }
}

console.log('\n[1/6] sintaxe do <script> e ids do HTML');
{
  const r = roda('sintaxe.mjs');
  const s = r.stdout || '';
  if (!/sintaxe do <script>: OK/.test(s)) erro('o <script> do index.html não compila\n' +
    (s + (r.stderr || '')).split('\n').slice(0, 6).map(l => '      ' + l).join('\n'));
  else ok('compila');
  const m = s.match(/ausentes no HTML: (.+)/);
  if (m && m[1].trim() !== 'nenhum') erro('$(\'#id\') sem elemento no HTML: ' + m[1]);
  else ok('todo id referenciado existe');
  const rm = s.match(/IDENTIFICADOR REMOVIDO REAPARECEU: ([^<]+)/);
  if (rm) erro('função removida do projeto voltou a ser chamada: ' + rm[1].trim() +
    ' — quebra em runtime (ReferenceError). Trecho antigo colado junto.');
  else if (/identificadores removidos: nenhum/.test(s)) ok('nenhuma função removida reapareceu');
}

console.log('\n[2/6] amostras de modelos/ — fechamento e regressão');
{
  const r = roda('harness.mjs');
  const s = r.stdout || '';
  if (!s.trim()) { erro('harness não rodou\n      ' + (r.stderr || '').split('\n')[0]); }
  const fech = [...s.matchAll(/FECHAMENTO:.*?(OK|DIVERGE)/g)].map(m => m[1]);
  if (!fech.length) erro('nenhum fechamento apurado');
  else if (fech.includes('DIVERGE'))
    erro(`fechamento DIVERGE em ${fech.filter(x => x === 'DIVERGE').length} amostra(s): ` +
         'valor sumiu ou foi contado duas vezes entre o parser e a tela');
  else ok(`fechamento fecha nas ${fech.length} amostras`);
  // nenhuma amostra deve deixar de render lançamentos
  const zeradas = [...s.matchAll(/^(\S+\.pdf)\s+->.*\n\s+lancamentos: 0\b/gm)].map(m => m[1]);
  if (zeradas.length) console.log('  ! amostras com 0 lançamentos: ' + zeradas.join(', '));
}

console.log('\n[3/6] catálogo de rubricas x rubricas-catalogo.md');
{
  const r = roda('conferir_catalogo.mjs');
  const s = r.stdout || '';
  if (/CATALOGO EM DIA/.test(s)) ok('LIBRARY.RUBRICS reflete a tabela de referência');
  else {
    erro('o catálogo do código divergiu da tabela de referência:');
    s.split('\n').filter(l => /✗/.test(l)).forEach(l => console.log('    ' + l.trim()));
  }
}

console.log('\n[4/6] caminho .tokens.json (leitor Python) x caminho PDF');
{
  const r = roda('validar_tokens.mjs');
  const s = r.stdout || '';
  if (/TODOS OS ARQUIVOS BATEM/.test(s)) ok('tokens do Python reproduzem o caminho PDF');
  else if (!/^\S/m.test(s) || !/via/.test(s))
    console.log('  ! nenhum .tokens.json gerado — rode `python ler_extrato.py --tokens <pdf>`');
  else {
    erro('o caminho de tokens divergiu do caminho PDF:');
    s.split('\n').filter(l => /DIVERGE|ERRO/.test(l)).forEach(l => console.log('    ' + l.trim()));
  }
}

console.log('\n[5/6] rota de OCR (Tesseract stub-ado)');
{
  const r = roda('probe_ocr.mjs');
  const s = r.stdout || '';
  const falhou = [...s.matchAll(/-> (FALHOU[^\n]*)/g)].map(m => m[1]);
  if (!/CONFERENCIA/.test(s)) erro('probe de OCR não completou\n      ' +
    (r.stderr || '').split('\n')[0]);
  else if (falhou.length) erro('OCR: ' + falhou.join(' | '));
  else ok('OCR reproduz a camada de texto (valor, tipo e coordenadas)');
}

console.log('\n' + (falhas ? `FALHOU — ${falhas} problema(s). Não commite.`
                           : 'TUDO OK — pode commitar.') + '\n');
process.exit(falhas ? 1 : 0);
