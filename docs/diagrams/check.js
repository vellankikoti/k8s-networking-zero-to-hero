// Verifies every diagram in docs/images is clean:
//   1. no two text labels overlap
//   2. no line/arrow passes through a text label (labels on pills are exempt)
//   3. every label stays inside the box it belongs to
//   4. nothing spills outside the canvas
// Usage:  node docs/diagrams/check.js   (needs Playwright + Chromium)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'images');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  let failures = 0;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.svg')).sort()) {
    await page.goto('file://' + path.join(dir, f));
    const problems = await page.evaluate(() => {
      const out = [];
      const svg = document.querySelector('svg');
      const W = +svg.getAttribute('width');
      const H = +svg.getAttribute('height');
      const texts = [...document.querySelectorAll('text')].map((t) => {
        const b = t.getBBox();
        return { el: t, s: t.textContent, x1: b.x, y1: b.y, x2: b.x + b.width, y2: b.y + b.height,
                 box: t.getAttribute('data-box'), pill: t.getAttribute('data-pill') };
      }).filter((t) => t.s.trim().length);
      const pad = 1;
      const hit = (a, b) => a.x1 < b.x2 - pad && b.x1 < a.x2 - pad && a.y1 < b.y2 - pad && b.y1 < a.y2 - pad;
      for (let i = 0; i < texts.length; i++) {
        const a = texts[i];
        if (a.x1 < 0 || a.y1 < 0 || a.x2 > W || a.y2 > H) out.push(`off-canvas: "${a.s}"`);
        for (let j = i + 1; j < texts.length; j++) {
          if (hit(a, texts[j])) out.push(`text overlap: "${a.s}" <> "${texts[j].s}"`);
        }
        if (a.box) {
          const r = document.getElementById(a.box).getBBox();
          const m = a.pill ? 2 : 4;
          if (a.x1 < r.x + m || a.x2 > r.x + r.width - m || a.y1 < r.y + 1 || a.y2 > r.y + r.height - 1) {
            out.push(`outside its box: "${a.s}"`);
          }
        }
      }
      // sample each edge path and test the points against non-pill texts
      for (const p of document.querySelectorAll('path.edge')) {
        const L = p.getTotalLength();
        for (let s = 0; s <= L; s += 2) {
          const pt = p.getPointAtLength(s);
          for (const t of texts) {
            if (t.pill) continue;
            if (pt.x > t.x1 + 1 && pt.x < t.x2 - 1 && pt.y > t.y1 + 1 && pt.y < t.y2 - 1) {
              out.push(`line crosses text: "${t.s}"`);
              t.pill = 'reported';
            }
          }
        }
      }
      return [...new Set(out)];
    });
    if (problems.length) {
      failures += problems.length;
      console.log(`✗ ${f}`);
      problems.forEach((p) => console.log('    ' + p));
    } else {
      console.log(`✓ ${f}`);
    }
  }
  await browser.close();
  if (failures) {
    console.log(`\n${failures} problem(s) found`);
    process.exit(1);
  }
  console.log('\nAll diagrams are clean.');
})();
