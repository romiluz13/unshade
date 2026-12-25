// What must be cleared away when somebody stops this program from outside: a browser, or an agent that costs money.
const CODES = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };
const tasks = new Set();
let stopping = false;
const stop = async (signal) => {
  stopping = true;
  await Promise.allSettled([...tasks].map(async (task) => task()));
  process.exit(CODES[signal]);
};

export function whenStopped(task) {
  if (!tasks.size) for (const s of Object.keys(CODES)) process.on(s, stop);
  tasks.add(task);
  return () => { if (tasks.delete(task) && !tasks.size) for (const s of Object.keys(CODES)) process.off(s, stop); };
}

// What fails because we are being stopped is no failure to report. The program ends while this waits.
export const unlessStopping = () => (stopping ? new Promise(() => {}) : undefined);
