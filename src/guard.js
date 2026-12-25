// Claude Code runs this before every tool call of a rebuild: guard.js WORK_FOLDER MARK_FILE
import { appendFileSync, existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { ORDERS } from './names.js';

const [work, mark] = process.argv.slice(2);

function refusal(call) {
  const { tool_name: tool, tool_input: { file_path: asked } } = call;
  if (!['Read', 'Write', 'Edit'].includes(tool)) return 'this tool is not allowed';
  if (typeof asked !== 'string' || asked.startsWith('~')) return 'this path is not allowed';
  const root = realpathSync(work);
  const wanted = path.resolve(root, asked);
  let there = wanted;
  while (!existsSync(there)) there = path.dirname(there);
  const parts = path.relative(root, path.join(realpathSync(there), path.relative(there, wanted))).split(path.sep);
  if (parts[0] === '..' || path.isAbsolute(parts.join(path.sep))) return 'outside the working folder';
  if (parts.some((p) => p.startsWith('.') || ORDERS.test(p))) return 'this name is not allowed';
  if (tool !== 'Read' && (parts[0] !== 'rebuild' || parts[1] === 'vendor')) return 'only your own files inside rebuild/ can be written';
  return null;
}

let raw = '';
for await (const chunk of process.stdin) raw += chunk;
let why;
try { why = refusal(JSON.parse(raw)); } catch { why = 'this call could not be checked'; }
if (why) console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: why } }));
// Exit code 2 stops the call. Any other failure would let it through, and nobody would know that the guard was there.
try { appendFileSync(mark, `${JSON.stringify({ refused: why })}\n`); } catch { console.error('The guard could not leave its mark.'); process.exitCode = 2; }
