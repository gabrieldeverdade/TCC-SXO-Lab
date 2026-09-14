import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = path.resolve(import.meta.dirname, '../..');
const chrome = path.join(root, '.tools/chrome/chrome.exe');
const baseUrl = 'http://127.0.0.1:4173';

async function withBrowser(label, action) {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), `sxo-qa-${label}-`));
  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    userDataDir: profile,
    args: ['--no-first-run', '--disable-default-apps', '--disable-extensions', '--no-sandbox']
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 412, height: 823, deviceScaleFactor: 1.75, isMobile: true });
    return await action(page);
  } finally {
    await browser.close();
    await fs.rm(profile, { recursive: true, force: true });
  }
}

function normalizeExperimentalHtml(html) {
  return html
    .replace(/\sloading="(?:eager|lazy)"/g, '')
    .replace(/\swidth="1200"/g, '')
    .replace(/\sheight="900"/g, '')
    .replace(/\sdefer=""/g, '')
    .replace(/\sdefer(?=[ >])/g, '');
}

export async function runFunctionalQa() {
  const results = [];
  const normalized = [];
  let expectedMessage = null;
  for (const variant of ['R', 'L', 'D', 'J']) {
    const result = await withBrowser(`functional-${variant}`, async (page) => {
      const pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await page.goto(`${baseUrl}/${variant}.html`, { waitUntil: 'load' });
      const initialQuantity = await page.$eval('#quantity', (element) => element.value);
      if (initialQuantity !== '1') throw new Error(`${variant}: quantidade inicial não é 1`);
      await page.select('#quantity', '2');
      await page.click('[data-color="Cinza"]');
      await page.click('#add-to-cart');
      const state = await page.evaluate(() => ({
        cart: document.getElementById('cart-count').textContent,
        message: document.getElementById('cart-status').textContent,
        grayPressed: document.querySelector('[data-color="Cinza"]').getAttribute('aria-pressed')
      }));
      if (state.cart !== 'Carrinho: 2' || state.grayPressed !== 'true') {
        throw new Error(`${variant}: carrinho/cor divergente`);
      }
      expectedMessage ??= state.message;
      if (state.message !== expectedMessage) throw new Error(`${variant}: mensagem divergente`);
      await page.click('#delivery-details summary');
      if (!(await page.$eval('#delivery-details', (element) => element.open))) {
        throw new Error(`${variant}: details não abriu`);
      }
      await page.click('.thumbnail[data-image="/assets/side.jpg"]');
      const heroPath = await page.$eval('#product-hero', (element) => new URL(element.src).pathname);
      if (heroPath !== '/assets/side.jpg') throw new Error(`${variant}: miniatura não trocou o hero`);
      if (pageErrors.length) throw new Error(`${variant}: exceção: ${pageErrors.join('; ')}`);
      const html = await page.$eval('html', (element) => element.outerHTML);
      return { variant, state, heroPath, normalizedHtml: normalizeExperimentalHtml(html) };
    });
    normalized.push(result.normalizedHtml);
    delete result.normalizedHtml;
    results.push(result);
  }
  if (!normalized.every((html) => html === normalized[0])) {
    throw new Error('DOM funcional não equivalente após normalização dos atributos experimentais');
  }
  return { status: 'pass', expectedMessage, variants: results };
}

export async function runGeometricQa() {
  const observations = {};
  for (const variant of ['R', 'D']) {
    observations[variant] = await withBrowser(`geometry-${variant}`, async (page) => {
      await page.setRequestInterception(true);
      let heldRequest;
      let release;
      const held = new Promise((resolve) => { release = resolve; });
      page.on('request', (request) => {
        if (request.url().endsWith('/assets/hero-front.jpg')) {
          heldRequest = request;
          release();
        } else {
          request.continue();
        }
      });
      const navigation = page.goto(`${baseUrl}/${variant}.html`, { waitUntil: 'domcontentloaded' });
      await held;
      await navigation;
      const pending = await page.$eval('#product-hero', (element) => element.getBoundingClientRect().toJSON());
      await heldRequest.continue();
      await page.waitForFunction(() => document.getElementById('product-hero').complete);
      const loaded = await page.$eval('#product-hero', (element) => element.getBoundingClientRect().toJSON());
      return { pending, loaded };
    });
  }
  if (Math.abs(observations.R.pending.height - 285) > 1) {
    throw new Error(`R pendente: altura ${observations.R.pending.height}, esperado ≈285`);
  }
  if (Math.abs(observations.D.pending.height) > 1) {
    throw new Error(`D pendente: altura ${observations.D.pending.height}, esperado ≈0`);
  }
  for (const key of ['x', 'y', 'width', 'height']) {
    if (Math.abs(observations.R.loaded[key] - observations.D.loaded[key]) > 1) {
      throw new Error(`geometria final divergente em ${key}`);
    }
  }
  return { status: 'pass', observations };
}
