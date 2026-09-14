import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { parse } from 'parse5';

const root = path.resolve(import.meta.dirname, '../..');
const sha256 = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');

function simplified(node, omit = () => false) {
  if (node.nodeName === '#text') return { text: node.value };
  if (node.nodeName === '#comment') return { comment: node.data };
  const result = { node: node.nodeName };
  if (node.tagName) {
    result.tag = node.tagName;
    result.attrs = Object.fromEntries(
      (node.attrs || [])
        .filter((attr) => !omit(node, attr))
        .map((attr) => [attr.name, attr.value])
        .sort(([a], [b]) => a.localeCompare(b))
    );
  }
  if (node.childNodes) result.children = node.childNodes.map((child) => simplified(child, omit));
  return result;
}

function findElement(node, id) {
  if (node.tagName && node.attrs?.some((attr) => attr.name === 'id' && attr.value === id)) return node;
  for (const child of node.childNodes || []) {
    const found = findElement(child, id);
    if (found) return found;
  }
  return null;
}

function attribute(node, name) {
  return node.attrs?.find((attr) => attr.name === name)?.value ?? null;
}

function omitForPair(pair) {
  return (node, attr) => {
    const id = attribute(node, 'id');
    if (pair === 'R/L') return id === 'product-hero' && attr.name === 'loading';
    if (pair === 'R/D') return id === 'product-hero' && ['width', 'height'].includes(attr.name);
    if (pair === 'R/J') return node.tagName === 'script' && attribute(node, 'src') === '/assets/product.js' && attr.name === 'defer';
    return false;
  };
}

export async function validateVariants() {
  const ids = ['R', 'L', 'D', 'J'];
  const html = Object.fromEntries(await Promise.all(ids.map(async (id) => [
    id,
    await fs.readFile(path.join(root, 'variants', `${id}.html`), 'utf8')
  ])));
  const documents = Object.fromEntries(ids.map((id) => [id, parse(html[id])]));
  const pairs = [['R', 'L', 'R/L'], ['R', 'D', 'R/D'], ['R', 'J', 'R/J']];

  for (const [left, right, name] of pairs) {
    const a = JSON.stringify(simplified(documents[left], omitForPair(name)));
    const b = JSON.stringify(simplified(documents[right], omitForPair(name)));
    if (a !== b) throw new Error(`${name}: diferença estrutural fora do tratamento`);
  }

  const expected = {
    R: { loading: 'eager', width: '1200', height: '900', defer: true },
    L: { loading: 'lazy', width: '1200', height: '900', defer: true },
    D: { loading: 'eager', width: null, height: null, defer: true },
    J: { loading: 'eager', width: '1200', height: '900', defer: false }
  };
  for (const id of ids) {
    const hero = findElement(documents[id], 'product-hero');
    const script = (() => {
      const queue = [documents[id]];
      while (queue.length) {
        const item = queue.shift();
        if (item.tagName === 'script' && attribute(item, 'src') === '/assets/product.js') return item;
        queue.push(...(item.childNodes || []));
      }
    })();
    const observed = {
      loading: attribute(hero, 'loading'),
      width: attribute(hero, 'width'),
      height: attribute(hero, 'height'),
      defer: script.attrs.some((attr) => attr.name === 'defer')
    };
    if (JSON.stringify(observed) !== JSON.stringify(expected[id])) {
      throw new Error(`${id}: atributos experimentais inválidos: ${JSON.stringify(observed)}`);
    }
    if (/(?:src|href)="https?:\/\//i.test(html[id])) throw new Error(`${id}: recurso remoto encontrado`);
    if (Buffer.byteLength(html[id]) > 20 * 1024) throw new Error(`${id}: HTML excede 20 KiB`);
  }

  const requiredIds = [
    'site-header', 'cart-count', 'breadcrumb', 'product-hero', 'purchase-info',
    'product-title', 'rating', 'product-price', 'installments', 'color-options',
    'quantity', 'add-to-cart', 'cart-status', 'description', 'specifications',
    'secondary-gallery', 'thumbnails', 'delivery-details'
  ];
  for (const id of requiredIds) {
    if (!findElement(documents.R, id)) throw new Error(`ID obrigatório ausente: #${id}`);
  }
  const requiredText = [
    'Mochila Urbana 20 L', '4,8 de 5 — 128 avaliações', 'R$ 249,90',
    'ou 5x de R$ 49,98 sem juros', 'Adicionar ao carrinho',
    'Demonstração acadêmica. Produto e condições de compra fictícios.'
  ];
  for (const text of requiredText) {
    if (!html.R.includes(text)) throw new Error(`Texto obrigatório ausente: ${text}`);
  }
  const hero = findElement(documents.R, 'product-hero');
  for (const [name, value] of [
    ['src', '/assets/hero-front.jpg'], ['fetchpriority', 'auto'], ['decoding', 'auto']
  ]) {
    if (attribute(hero, name) !== value) throw new Error(`Hero: ${name} divergente`);
  }
  if (attribute(hero, 'srcset') !== null || attribute(hero, 'sizes') !== null) {
    throw new Error('Hero não pode usar srcset/sizes');
  }
  if (/<link\s+[^>]*rel="(?:preload|prefetch|preconnect)"/i.test(html.R)) {
    throw new Error('Resource hint proibido');
  }

  const assets = ['product.css', 'product.js', 'hero-front.jpg', 'side.jpg', 'back.jpg', 'compartments.jpg'];
  const hashes = {};
  for (const name of assets) {
    const body = await fs.readFile(path.join(root, 'app/assets', name));
    hashes[name] = { bytes: body.length, sha256: sha256(body) };
  }
  const css = await fs.readFile(path.join(root, 'app/assets/product.css'), 'utf8');
  if (/(?:animation|transition|content-visibility)\s*:|position\s*:\s*(?:absolute|sticky)/i.test(css)) {
    throw new Error('CSS contém recurso proibido');
  }
  const script = await fs.readFile(path.join(root, 'app/assets/product.js'), 'utf8');
  if (/\b(?:fetch|localStorage|sessionStorage|indexedDB|setTimeout|setInterval)\b/.test(script)) {
    throw new Error('product.js contém API proibida');
  }
  const marks = [...script.matchAll(/performance\.mark\('([^']+)'\)/g)].map((match) => match[1]);
  if (JSON.stringify(marks.sort()) !== JSON.stringify([
    'product-js-evaluation-end',
    'product-js-evaluation-start',
    'product-js-initialization-complete'
  ])) throw new Error('Marcas User Timing divergentes');
  if (hashes['product.css'].bytes > 12 * 1024) throw new Error('CSS excede 12 KiB');
  if (hashes['product.js'].bytes > 12 * 1024) throw new Error('JavaScript excede 12 KiB');
  if (hashes['hero-front.jpg'].bytes > 400 * 1024) throw new Error('Hero excede 400 KiB');
  for (const name of ['side.jpg', 'back.jpg', 'compartments.jpg']) {
    if (hashes[name].bytes > 100 * 1024) throw new Error(`${name} excede 100 KiB`);
  }
  return { variants: Object.fromEntries(ids.map((id) => [id, sha256(Buffer.from(html[id]))])), assets: hashes };
}

if (import.meta.url === `file:///${process.argv[1]?.replaceAll('\\', '/')}`) {
  console.log(JSON.stringify(await validateVariants(), null, 2));
}
