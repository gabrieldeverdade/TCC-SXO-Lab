import { CdpPage } from 'puppeteer-core/internal/cdp/Page.js';

const originalClose = CdpPage.prototype.close;

CdpPage.prototype.close = async function (options) {
  const url = this.url();
  if (/^http:\/\/127\.0\.0\.1:4173\/[RLDJ]\.html$/.test(url)) return;
  return originalClose.call(this, options);
};
