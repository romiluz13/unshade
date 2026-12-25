#!/usr/bin/env node
// Stands in for Claude Code: writes what the test asks for and answers in the same format.
import { mkdirSync, readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

let prompt = '';
for await (const c of process.stdin) prompt += c;
const plan = JSON.parse(readFileSync(process.env.STAND_IN_PLAN, 'utf8'));
const seen = `${process.env.STAND_IN_PLAN}.seen`;
const round = existsSync(seen) ? readFileSync(seen, 'utf8').trim().split('\n').length : 0;
appendFileSync(seen, `${JSON.stringify({ args: process.argv.slice(2), prompt, cwd: process.cwd() })}\n`);
const act = plan[Math.min(round, plan.length - 1)];
const settings = JSON.parse(readFileSync(process.argv[process.argv.indexOf('--settings') + 1], 'utf8'));
const hook = settings.hooks.PreToolUse[0].hooks[0].command;
if (act.guard !== false) spawnSync(hook, { shell: true, input: JSON.stringify({ tool_name: 'Read', tool_input: { file_path: 'brief.md' } }) });
for (const [file, text] of Object.entries(act.write ?? {})) { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, text); }
if (act.hang) { writeFileSync(act.hang, String(process.pid)); await new Promise((ok) => setTimeout(ok, 90000)); }
console.log(JSON.stringify({ result: 'done', is_error: !!act.fail, total_cost_usd: 0, usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 5, cache_creation_input_tokens: 5 } }));
process.exit(act.fail ? 1 : 0);
