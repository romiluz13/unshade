import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unlessStopping, whenStopped } from './stopping.js';
import { Trouble } from './trouble.js';

const guard = fileURLToPath(new URL('./guard.js', import.meta.url));
const MINUTES = 25;

// For a shell: a folder name may hold spaces, quotes or a dollar sign.
const quoted = (s) => (process.platform === 'win32' ? `"${s}"` : `'${s.replaceAll("'", "'\\''")}'`);
export const forShell = (s) => (/^[\w./:@+-]+$/.test(s) ? s : quoted(s));
export const claudeCommand = () => (process.env.UNSHADE_CLAUDE ? process.env.UNSHADE_CLAUDE.split(/\s+/) : ['claude']);

// One session of Claude Code that can read, write and edit files in one folder and nothing else.
export async function askClaude(work, prompt, { claude = claudeCommand(), env = {} } = {}) {
  const mark = `${work}.guard.log`, settings = `${work}.settings.json`;
  const before = existsSync(mark) ? readFileSync(mark, 'utf8').length : 0;
  const command = [process.execPath, guard, work, mark].map(quoted).join(' ');
  writeFileSync(settings, JSON.stringify({ hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command }] }] } }));
  const args = [...claude.slice(1), '-p', '--model', 'sonnet', '--strict-mcp-config', '--tools', 'Read,Write,Edit', '--permission-mode', 'acceptEdits', '--settings', settings, '--output-format', 'json'];
  const child = spawn(claude[0], args, { cwd: work, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  const forget = whenStopped(() => child.kill('SIGTERM'));
  let out = '', err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  child.stdin.on('error', () => {});
  child.stdin.end(prompt);
  const late = setTimeout(() => child.kill('SIGTERM'), MINUTES * 60000);
  const code = await new Promise((ok, no) => { child.once('error', (e) => no(new Trouble(e.code === 'ENOENT' ? 'no-claude' : 'agent-failed', e.code === 'ENOENT' ? '' : e.message))); child.once('close', ok); }).finally(() => { clearTimeout(late); forget(); });
  await unlessStopping();
  let answer;
  try { answer = JSON.parse(out); } catch { throw new Trouble('agent-failed', (err || out).trim().split('\n').at(-1)?.slice(0, 200)); }
  if (code || answer.is_error) throw new Trouble('agent-failed', String(answer.result).slice(0, 200));
  const calls = (existsSync(mark) ? readFileSync(mark, 'utf8') : '').slice(before).trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  if (!calls.length) throw new Trouble('no-guard');
  const u = answer.usage ?? {};
  return {
    tokens: ['input_tokens', 'output_tokens', 'cache_creation_input_tokens'].reduce((n, k) => n + (u[k] ?? 0), 0), reread: u.cache_read_input_tokens ?? 0,
    cost: answer.total_cost_usd ?? 0, calls: calls.length, refused: calls.map((c) => c.refused).filter(Boolean),
  };
}

export const workIn = (run) => path.join(run, 'work');
