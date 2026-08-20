/* Por que 06/2022 reaparece em quase toda pagina? Mostra, por pagina, todo token
   MM/AAAA que cai na banda xComp [35,145] com a linha em que aparece. */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const d = JSON.parse(fs.readFileSync(path.join(AQUI, 'items/amostra-contracheques.json'), 'utf8'));

for (const [pi, itens] of d.paginas.entries()) {
  if (pi > 13) break;
  const comps = itens.filter(i => /^\d{2}\/\d{4}$/.test(i.str.trim()) && i.x >= 35 && i.x <= 145);
  console.log(`--- pagina ${pi + 1} ---`);
  for (const c of comps) console.log(`    ${c.str}   x=${c.x}  y=${c.y}`);
  // contexto: o que mais existe perto do topo da pagina
  const topo = [...itens].sort((a, b) => b.y - a.y).slice(0, 9)
    .map(i => `${i.str}@x${Math.round(i.x)}`).join(' | ');
  console.log(`    topo: ${topo.slice(0, 150)}`);
}
