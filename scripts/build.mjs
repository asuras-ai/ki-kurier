import { build } from 'esbuild';
import { mkdir, copyFile } from 'node:fs/promises';

await mkdir('dist', {recursive:true});
await build({entryPoints:['src/online.js'],bundle:true,format:'esm',target:['es2022'],outfile:'dist/online.js'});
await Promise.all([
  copyFile('index.html','dist/index.html'),
  copyFile('ki-kurier.html','dist/ki-kurier.html'),
  copyFile('src/online.css','dist/online.css'),
]);
