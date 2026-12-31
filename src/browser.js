import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { unlessStopping, whenStopped } from './stopping.js';
import { Trouble } from './trouble.js';

const PLACES = {
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
  linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'],
  win32: ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'],
};

export function findChrome() {
  const found = process.env.CHROME_PATH ? [process.env.CHROME_PATH] : PLACES[process.platform] ?? [];
  const chrome = found.find((p) => existsSync(p));
  if (!chrome) throw new Trouble('no-chrome');
  return chrome;
}

// Chrome's helpers live on for a moment after it, and one that is still starting makes the profile folder again.
// They share Chrome's process group. Resolves when none is left, or after two seconds: in some
// containers the dead are never cleared away. The group is looked at only right after Chrome's own end, before its
// number can belong to somebody else.
const ended = (chrome) => new Promise((ok) => {
  let tries = 0;
  const rest = () => { try { process.kill(-chrome.pid, 'SIGKILL'); if (++tries > 200) ok(); else setTimeout(rest, 10); } catch { ok(); } };
  if (chrome.exitCode !== null || chrome.signalCode !== null) rest(); else chrome.once('exit', rest);
});

// A new browser with an empty profile that is deleted afterwards. Chrome's own sandbox stays on.
// With `only`, it can reach that one address on this computer and nothing else, whatever a page tries.
export async function openBrowser({ only } = {}) {
  const executablePath = findChrome();
  const args = ['--mute-audio', '--no-first-run', '--disable-smooth-scrolling', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'];
  if (process.platform === 'darwin') args.push('--use-angle=metal');
  // Everything else is sent to a proxy that is not there. WebRTC may not go around it.
  if (only) args.push('--proxy-server=http://127.0.0.1:9', `--proxy-bypass-list=<-loopback>;${new URL(only).host}`, '--force-webrtc-ip-handling-policy=disable_non_proxied_udp');
  let child, gone, starting, profile;
  const clear = () => profile && rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  // A Chrome that is still starting would write into the folder again after it was deleted.
  const forget = whenStopped(async () => {
    const running = child ?? (await Promise.race([starting?.catch(() => null), new Promise((ok) => setTimeout(ok, 5000))]))?.process();
    if (running) { gone ??= ended(running); running.kill('SIGKILL'); await gone; }
    clear();
  });
  try {
    // Only now, when a stop from outside would clear it away.
    // The process id says whose it is, so that the tests can tell a profile that was left behind from one in use.
    profile = mkdtempSync(path.join(tmpdir(), `unshade-browser-${process.pid}-`));
    const launch = () => puppeteer.launch({ executablePath, headless: true, userDataDir: profile, args, defaultViewport: null, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false });
    // On a busy computer Chrome can die within milliseconds of being started, so it gets one more try.
    starting = launch().catch(async () => {
      await new Promise((ok) => setTimeout(ok, 1000));
      await unlessStopping();
      return launch().catch(() => { throw new Trouble('no-start'); });
    });
    const browser = await starting;
    child = browser.process();
    gone ??= ended(child);
    const session = await browser.target().createCDPSession();
    await session.send('Browser.setDownloadBehavior', { behavior: 'deny' });
    let closing;
    const stop = async () => {
      const stuck = setTimeout(() => child.kill('SIGKILL'), 5000);
      await browser.close().catch(() => child.kill('SIGKILL'));
      await gone;
      clearTimeout(stuck);
      // Chrome's updater and crash handler inherit its output and outlive it. Left open, they would keep this program running.
      child.stdout?.destroy();
      child.stderr?.destroy();
      clear();
      forget();
    };
    // Closing twice must not wait for a second exit that never comes.
    return { browser, close: () => (closing ??= stop()) };
  } catch (e) {
    await unlessStopping();
    child?.kill('SIGKILL');
    clear();
    forget();
    throw e;
  }
}
