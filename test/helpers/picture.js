import { readFileSync } from 'node:fs';
import { openBrowser } from '../../src/browser.js';

// How many pixels of a picture are the bright pink that our test pages use for words.
export async function pinkIn(file) {
  const chrome = await openBrowser();
  try {
    const page = await chrome.browser.newPage();
    return await page.evaluate(async (data) => {
      const m = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${data}`)).blob()), c = new OffscreenCanvas(m.width, m.height).getContext('2d');
      c.drawImage(m, 0, 0);
      const d = c.getImageData(0, 0, m.width, m.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] > 180 && d[i + 2] > 180 && d[i + 1] < 90) n++;
      return n;
    }, readFileSync(file).toString('base64'));
  } finally { await chrome.close(); }
}
