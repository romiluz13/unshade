// Works on pictures in an empty Chrome tab, so no image library is needed.
export async function darkroom(browser) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const b64 = (buf) => Buffer.from(buf).toString('base64');
  return {
    // The share of pixels that differ between two pictures of the same size.
    change: (a, b) => page.evaluate(async (list) => {
      const [x, y] = await Promise.all(list.map(async (d) => {
        const m = await createImageBitmap(await (await fetch(`data:image/png;base64,${d}`)).blob());
        const c = new OffscreenCanvas(m.width, m.height).getContext('2d');
        c.drawImage(m, 0, 0);
        return c.getImageData(0, 0, m.width, m.height).data;
      }));
      let n = 0;
      for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 12) n++;
      return n / (x.length / 4);
    }, [b64(a), b64(b)]),
    sheet: async (pictures, columns, width) => Buffer.from(await page.evaluate(async (list, cols, w) => {
      const maps = await Promise.all(list.map(async (d) => createImageBitmap(await (await fetch(`data:image/jpeg;base64,${d}`)).blob())));
      const h = Math.round((w * maps[0].height) / maps[0].width), gap = 6, rows = Math.ceil(maps.length / cols);
      const c = document.createElement('canvas');
      c.width = cols * w + (cols - 1) * gap;
      c.height = rows * h + (rows - 1) * gap;
      const x = c.getContext('2d');
      maps.forEach((m, i) => x.drawImage(m, (i % cols) * (w + gap), Math.floor(i / cols) * (h + gap), w, h));
      return c.toDataURL('image/jpeg', 0.88).split(',')[1];
    }, pictures.map(b64), columns, width), 'base64'),
  };
}
