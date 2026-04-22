import { createServer } from 'http';
import { readFile, writeFile, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import { join, extname } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { randomBytes } from 'crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = 3001;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

// In-memory sessions: token -> created timestamp
const sessions = new Map();
const SESSION_TTL = 24 * 60 * 60 * 1000;

function validateToken(headers) {
  const auth = headers['authorization'] || '';
  if (!auth.startsWith('Bearer ')) return false;
  const token = auth.slice(7);
  const created = sessions.get(token);
  if (!created) return false;
  if (Date.now() - created > SESSION_TTL) { sessions.delete(token); return false; }
  return true;
}

async function parseBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => { try { resolve(JSON.parse(body)); } catch { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  });
  res.end(body);
}

async function getProducts() {
  const raw = await readFile(join(__dirname, 'products.json'), 'utf8');
  return JSON.parse(raw);
}

async function saveProducts(data) {
  await writeFile(join(__dirname, 'products.json'), JSON.stringify(data, null, 2));
}

const server = createServer(async (req, res) => {
  const u = new URL(req.url, `http://localhost`);
  const path = u.pathname;
  const method = req.method;

  // CORS preflight
  if (method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE',
      'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    });
    return res.end();
  }

  // ── API ──────────────────────────────────────────────────────────────

  if (path === '/api/auth' && method === 'POST') {
    const body = await parseBody(req);
    const cfg = JSON.parse(await readFile(join(__dirname, 'admin-config.json'), 'utf8'));
    if (body.password !== cfg.password) return json(res, 401, { error: 'Wrong password' });
    const token = randomBytes(32).toString('hex');
    sessions.set(token, Date.now());
    return json(res, 200, { token });
  }

  if (path === '/api/products' && method === 'GET') {
    const data = await getProducts();
    const cat = u.searchParams.get('category');
    const featured = u.searchParams.get('featured');
    let list = data.products;
    if (cat) list = list.filter(p => p.category === cat);
    if (featured === 'true') list = list.filter(p => p.featured);
    return json(res, 200, { products: list });
  }

  if (path === '/api/products' && method === 'POST') {
    if (!validateToken(req.headers)) return json(res, 401, { error: 'Unauthorized' });
    const body = await parseBody(req);
    const data = await getProducts();
    const product = { ...body, id: randomBytes(6).toString('hex') };
    data.products.push(product);
    await saveProducts(data);
    return json(res, 201, product);
  }

  const idMatch = path.match(/^\/api\/products\/([^/]+)$/);
  if (idMatch && method === 'PUT') {
    if (!validateToken(req.headers)) return json(res, 401, { error: 'Unauthorized' });
    const id = idMatch[1];
    const body = await parseBody(req);
    const data = await getProducts();
    const i = data.products.findIndex(p => p.id === id);
    if (i === -1) return json(res, 404, { error: 'Not found' });
    data.products[i] = { ...data.products[i], ...body };
    await saveProducts(data);
    return json(res, 200, data.products[i]);
  }

  if (idMatch && method === 'DELETE') {
    if (!validateToken(req.headers)) return json(res, 401, { error: 'Unauthorized' });
    const id = idMatch[1];
    const data = await getProducts();
    const i = data.products.findIndex(p => p.id === id);
    if (i === -1) return json(res, 404, { error: 'Not found' });
    data.products.splice(i, 1);
    await saveProducts(data);
    return json(res, 200, { ok: true });
  }

  if (path === '/api/upload' && method === 'POST') {
    if (!validateToken(req.headers)) return json(res, 401, { error: 'Unauthorized' });
    const body = await parseBody(req);
    if (!body.dataUrl || !body.filename) return json(res, 400, { error: 'Missing fields' });
    const m = body.dataUrl.match(/^data:([A-Za-z+/-]+);base64,(.+)$/);
    if (!m) return json(res, 400, { error: 'Invalid data URL' });
    const uploadsDir = join(__dirname, 'uploads');
    if (!existsSync(uploadsDir)) await mkdir(uploadsDir, { recursive: true });
    const safe = body.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const fname = `${Date.now()}_${safe}`;
    await writeFile(join(uploadsDir, fname), Buffer.from(m[2], 'base64'));
    return json(res, 200, { url: `/uploads/${fname}` });
  }

  if (path === '/api/config' && method === 'PUT') {
    if (!validateToken(req.headers)) return json(res, 401, { error: 'Unauthorized' });
    const body = await parseBody(req);
    const cfg = JSON.parse(await readFile(join(__dirname, 'admin-config.json'), 'utf8'));
    if (body.newPassword) cfg.password = body.newPassword;
    await writeFile(join(__dirname, 'admin-config.json'), JSON.stringify(cfg, null, 2));
    return json(res, 200, { ok: true });
  }

  // ── Static / uploads ─────────────────────────────────────────────────

  if (path.startsWith('/uploads/')) {
    try {
      const data = await readFile(join(__dirname, path));
      res.writeHead(200, { 'Content-Type': MIME[extname(path)] || 'application/octet-stream' });
      return res.end(data);
    } catch { res.writeHead(404); return res.end('Not found'); }
  }

  try {
    const fp = join(__dirname, path === '/' ? '/index.html' : path);
    const data = await readFile(fp);
    res.writeHead(200, { 'Content-Type': MIME[extname(fp)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }
});

server.listen(PORT, () => console.log(`→ http://localhost:${PORT}  |  admin: http://localhost:${PORT}/admin.html`));
