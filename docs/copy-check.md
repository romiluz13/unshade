# The copy check

Every rebuild is compared with what was recorded from the original page. A match is reported with its file and line, and the agent is asked to write that place again. The check says "no copied code or files found". It is not a legal opinion, and it does not judge whether a design looks alike.

## What fails a rebuild

| Found in the rebuild | Limit |
|---|---|
| A run of code that also stands in the original's shaders | 12 tokens |
| The same run with other names | 48 tokens |
| A run of code that also stands in the page's scripts | 40 tokens |
| A file identical to one the page loaded | any |
| A file that is not text | any |
| A list of numbers long enough to be a model: flat, in threes, as lines of a model file, or as points made one by one | 600 numbers |
| A file written as text, also in many short pieces of 16 characters or more that do not look like names | 1,500 characters |
| An address of the original | any |
| A way to the internet that a request filter does not see, such as a WebSocket. The word alone counts, also in a remark | any |

A token is one name, number or sign. Code is read several ways, so a comment, an address on the same line, quoted pieces or `\n` cannot hide a copy. three.js, its addons and our building blocks are skipped only when the file's hash matches the original file. Runs that also stand in three.js or in our building blocks do not count, and neither do the `precision` lines that every shader opens with.

The page's scripts are the ones it loaded and the ones written inside its document, up to 40 MB together. When a script could not be kept, the report says how many.

Unusual numbers that both sides share are listed for a person to look at. They do not fail a rebuild.

## Where the limits come from

Measured on 25 December 2026 on code that has nothing in common: three rebuilds of practice sites (stripe.com, lusion.co, igloo.inc), each against the recordings of the other two, and 40 files of another project of ours against all three.

| Longest run shared by unrelated code | Rebuilds against other sites | The other project |
|---|---|---|
| Same code | 27 | 0 |
| Same code, other names | 28 | 0 |
| Page scripts, against two later recordings that kept them (lusion.co and a WebGL fluid demo) | 0 | 0 |

Different sites share runs of 184 to 262 tokens with each other, because they use the same public libraries. Such a run in a rebuild would still be reported.

The limit for the same code is stricter than unrelated code needs. Two sites that never met both end a shader with the same 13 tokens, and both draw a full-screen picture with the same 27. We keep 12 on purpose: rewriting a common line costs the agent one round, and missing a copy costs the user more.
