// Every way a run can end badly: what to say, what to do next, and the exit code.
const KINDS = {
  usage: [2, 'That command could not be understood.', 'Run it again with --help to see what it takes.'],
  'not-there': [2, 'This page does not have what you asked for.', 'Run it again without --canvas or --click to see what is there.'],
  'no-chrome': [10, 'Chrome was not found.', 'Install Google Chrome, or set CHROME_PATH to a Chromium browser.'],
  'no-start': [10, 'Chrome was found, but it did not start.', 'Try again when the computer is less busy, or set CHROME_PATH to another Chromium browser.'],
  'did-not-load': [11, 'The page did not load.', 'Check the address, then try again.'],
  blocked: [12, 'The page keeps strangers out.', 'This tool does not get past logins or checks. Try a public page.'],
  'timed-out': [13, 'The page took too long.', 'Try again, or try a page with less on it.'],
  'not-readable': [15, 'There is something on this page that this tool cannot read.', 'Open the address of the frame itself, if there is one, or try another page.'],
  'no-claude': [16, 'Claude Code was not found, so nothing was rebuilt.', 'Install it from claude.com/claude-code, or give brief.md to another agent.'],
  'agent-failed': [17, 'Claude Code stopped before it was done.', 'Run claude once by itself to see that it is signed in, then try again.'],
  'no-guard': [18, 'The lock around Claude Code did not run, so the rebuild was stopped.', 'Hooks may be switched off in your Claude Code settings.'],
  'not-passed': [19, 'The rebuild did not pass its checks.', 'Open the result to see what failed, or run the command again.'],
  'chrome-stopped': [20, 'Chrome stopped in the middle.', 'Try again. If it happens again, try a page with less on it.'],
  'no-3d': [14, 'No canvas that draws was found on this page.', 'If the effect starts after a button, add --click "its text".'],
};

export class Trouble extends Error {
  constructor(kind, detail) {
    const [code, what, next] = KINDS[kind];
    super(detail ? `${what} ${detail}` : what);
    Object.assign(this, { kind, code, next });
  }
}
