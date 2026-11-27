// Usage:
//   node render.cjs stills 0.5 1.5 3.2 ...   -> work/stills/t<time>.jpg
//   node render.cjs video                    -> work/silent.mp4
const pp = require('/Users/aboagyehenry/.npm/_npx/702923228c2ce1e6/node_modules/puppeteer-core');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = process.env.HOME + '/.cache/hyperframes/chrome/chrome-headless-shell/mac_arm-152.0.7977.30/chrome-headless-shell-mac-arm64/chrome-headless-shell';
const FPS = 30, DUR = 20;

(async () => {
  const [mode, ...rest] = process.argv.slice(2);
  const browser = await pp.launch({ executablePath: CHROME, headless: 'shell', args: ['--allow-file-access-from-files', '--force-color-profile=srgb', '--font-render-hinting=none'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.error('PAGE ERROR', e.message));
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
  await page.goto('file://' + path.join(__dirname, 'index.html'));
  await page.evaluate(() => window.ready);

  const shot = async t => {
    await page.evaluate(x => window.seek(x), t);
    return page.screenshot({ type: 'jpeg', quality: 95, optimizeForSpeed: true });
  };

  if (mode === 'stills') {
    const dir = path.join(__dirname, 'stills');
    fs.mkdirSync(dir, { recursive: true });
    for (const s of rest) fs.writeFileSync(path.join(dir, `t${(+s).toFixed(2)}.jpg`), await shot(+s));
  } else {
    const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', path.join(__dirname, 'silent.mp4')], { stdio: ['pipe', 'inherit', 'inherit'] });
    const total = FPS * DUR;
    for (let i = 0; i < total; i++) {
      const buf = await shot(i / FPS);
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
      if (i % 60 === 0) console.log(`frame ${i}/${total}`);
    }
    ff.stdin.end();
    await new Promise(r => ff.on('close', r));
    console.log('done');
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
