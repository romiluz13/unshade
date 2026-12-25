// What keeps a rebuild from passing. The one place that decides it; others only put it into words.
export const faults = (checks, notes) => [
  !checks.opens && 'broken',
  checks.opens && !checks.moves && 'still',
  checks.asked.length && 'asked',
  checks.copies.length && 'copied',
  !notes && 'untold',
].filter(Boolean);
