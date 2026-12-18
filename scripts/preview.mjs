import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';

const root = resolve('dist');
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css' };
createServer(async (req, res) => {
  if (req.url === '/health') { res.end('ready'); return; }
  let file;
  try { file = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname)); }
  catch { res.writeHead(400).end(); return; }
  if (file === root) file = resolve(root, 'index.html');
  if (!file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
  try {
    const content = await readFile(file);
    res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
    res.end(content);
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Preview read failed:', error.code);
    res.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
  }
}).listen(4173, '127.0.0.1');
