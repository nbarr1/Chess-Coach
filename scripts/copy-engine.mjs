import { copyFileSync, mkdirSync } from 'node:fs';

mkdirSync('public/engine', { recursive: true });
for (const ext of ['js', 'wasm']) {
  const file = `stockfish-19-lite-single.${ext}`;
  copyFileSync(`node_modules/stockfish/bin/${file}`, `public/engine/${file}`);
}
copyFileSync('node_modules/stockfish/Copying.txt', 'public/engine/LICENSE.txt');
