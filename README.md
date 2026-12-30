# Unshade

**See how a 3D website is made. Get the effect, rebuilt with new content.**

[![Tests](https://github.com/romiluz13/unshade/actions/workflows/test.yml/badge.svg)](https://github.com/romiluz13/unshade/actions/workflows/test.yml) [![Licence: MIT](https://img.shields.io/badge/licence-MIT-0a6248)](LICENSE) [![Node 22.12 or newer](https://img.shields.io/badge/node-22.12%20or%20newer-0a6248)](#install)

<!-- The still is the first frame of the film: webpmux -get frame 1 docs/same-mouse.webp -o docs/same-mouse-still.webp -->
<a href="https://romiluz13.github.io/unshade/">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="https://raw.githubusercontent.com/romiluz13/unshade/main/docs/same-mouse-still.webp">
  <img src="docs/same-mouse.webp" alt="Two pages filmed under the same mouse path. Left, coloured smoke on black. Right, the same swirls as molten glaze, beside a paper notebook with a headline.">
</picture>
</a>

*The same mouse on two pages. Left: [WebGL Fluid Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation) by Pavel Dobryakov (MIT). Right: the page Claude Code wrote after Unshade had measured the left one. **[Drag it yourself](https://romiluz13.github.io/unshade/).***

You open a website and smoke curls after your mouse. You want to know how. So you look at the source, and often it is a megabyte of script with every name squeezed to one letter. The part that paints the picture, the shader, is in there somewhere, and nothing tells you what it is for.

Unshade goes in by another door. Whatever the script looks like, in the end the page has to tell the graphics card what to draw. Unshade opens the page in a clean Chrome, writes down what it tells the card, and visits four times: twice untouched, once with the mouse, once scrolling. Comparing the visits shows which values move by themselves, and which were different with the mouse or while scrolling.

Then it hands those measurements to Claude Code with one task: the same effect, with another subject. To learn the technique, Claude Code reads the page's shader code, with comments and long names removed, and stills of the film. It is told to copy no line, and a check compares its code with theirs.

```sh
npx unshade paveldogreat.github.io/WebGL-Fluid-Simulation
```

On 6 of the 10 sites we picked before testing, the rebuild had the same effect in a different design. The judges were Claude agents looking at film stills, and [the misses are listed too](#does-it-work). A site took 4 to 13 minutes, and Claude Code put that at $0.56 to $2.23.

Only want to see how it is made? `npx unshade look ADDRESS` measures and films the page, and needs no Claude.

Only have a post or a video, not the address? [3D-FOMO](https://3dfomo.pages.dev) is a wall of such posts, with the tools their authors named and the recipes they shared.

## What it tells you

This is from our run on that same page. Claude wrote the sentences on the left. Each names the measurements it rests on, and each measurement points to its place in the recording.

| In plain words, by Claude | One of the measurements behind it |
|---|---|
| The picture is not a set of objects but a flowing liquid that is worked out again every frame on hidden images before anything reaches the screen. | Each frame takes 48 draws. 46 of them go into 18 hidden buffers, 2 go to the screen. |
| The flow carries the colour along on a much finer image, and the colour slowly fades away. | dissipation in program 9 is different from draw to draw: 0.2, then 1. |
| Dragging the mouse drops a soft round dab of colour and gives the liquid a push in the direction you move. | It is drawn by 16 shader programs. 1 of them ran only in the visit with the mouse. |

You get it as a page, with the film of the original beside the rebuild, running:

![The result page: the original on film beside the running rebuild](docs/result.jpg)

## Install

You need:

- [Node.js](https://nodejs.org) 22.12 or newer. `node --version` tells you.
- [Google Chrome](https://www.google.com/chrome/).
- [Claude Code](https://code.claude.com), signed in, for the rebuild. It runs on your own plan. Without it you still get the measurements and the film.

**Try it without installing.** Put the address of another 3D website in place of the example:

```sh
npx unshade paveldogreat.github.io/WebGL-Fluid-Simulation
```

npm asks once whether it may download Unshade. Then it records for about a minute, lets Claude Code build, and opens the result in your browser. In the ten-site test one site took 4 to 13 minutes and 88,000 to 387,000 tokens, not counting text read again from the cache. Claude Code put that at $0.56 to $2.23.

**Only want the measurements?** `look` gives you the measured facts, the film and a brief for any coding agent. The sentences in plain words are written by Claude, so they come with the rebuild only. `look` needs no Claude Code and uses none of your plan:

```sh
npx unshade look paveldogreat.github.io/WebGL-Fluid-Simulation
```

**Keep it.** This gives you the command `unshade`:

```sh
npm install -g unshade
unshade --help
```

**Work on it.**

```sh
git clone https://github.com/romiluz13/unshade.git
cd unshade
npm install
node bin/unshade.js look paveldogreat.github.io/WebGL-Fluid-Simulation
npm test
```

These are all the commands. Without installing, write `npx unshade` in place of `unshade`.

| Command | What it does |
|---|---|
| `unshade ADDRESS` | record the page, explain it, and let Claude Code rebuild the effect |
| `unshade look ADDRESS` | record and measure only, and write a brief for any coding agent; needs no Claude |
| `unshade check FOLDER` | film and test a rebuild made from that brief |
| `unshade open FOLDER` | show a result again |

The result is a folder named `unshade-SITE` where you ran it. If the effect starts behind a button, add `--click "its text"`. `unshade --help` lists the rest.

## Give it to your coding agent

Unshade comes with a [skill](skills/unshade/SKILL.md) that takes an agent through recording, rebuilding and checking. In your project folder:

```sh
npx skills add romiluz13/unshade --skill unshade
```

This one step also needs [Git](https://git-scm.com), to fetch the skill.

Then ask: *how does the effect on this site work, and can we have something like it?* `--json` gives an answer a program can read, and the skill explains every exit code.

## Does it work?

<!-- results:start -->
On six of the ten sites we picked before testing, the rebuild has the same effect in a different design. On seven it has the same effect. Claude agents were the judges. Three of them judged each rebuild from film stills, without knowing which side was the original.

| Site and effect | Judges who said same, and why it counts or not |
|---|---|
| [activetheory.net](https://activetheory.net)<br>The portal scene with foliage | 3 of 3. Counted as a miss. All three judges said same, but the film shows the logo ring, not the portal we had listed. |
| [NASA Eyes](https://eyes.nasa.gov/apps/solar-system/)<br>Starfield, sun and orbits | 3 of 3. Same effect. Two of three design judges said it looks too much like the original, so it is not one of the six. |
| [messenger.abeto.co](https://messenger.abeto.co)<br>The small turning planet | 3 of 3. Same effect. |
| [PlayCanvas game](https://playcanv.as/e/p/JtL2iqIH/)<br>The plane over the island | 2 of 3. Same effect. |
| [atmos.leeroy.ca](https://atmos.leeroy.ca)<br>Sky and clouds in flight | 3 of 3. Same effect. The clouds hardly show in the film, so this is mostly the sky. |
| [immersive-g.com](https://immersive-g.com)<br>White relief sculptures | 0 of 3. Not the same effect. The original raises finely carved flowers, the rebuild raises torn flakes. The original's film is blank while the mouse moves. |
| [unseen.co](https://unseen.co)<br>The room after Enter | 3 of 3. Same effect. The objects are new, the arrangement is largely the original's. |
| [samsy.ninja](https://www.samsy.ninja)<br>The neon keyboard | 3 of 3. Same effect. The objects are new, the arrangement is largely the original's. |
| [windy.com](https://www.windy.com)<br>Wind particles over a map | 2 of 3. Same effect. The wind streaks are faint in the film. |
| [spline.design](https://spline.design)<br>The scene on the first screen | 1 of 3. Counted as a miss. It filmed a small flat strip of the page, not the 3D scene. |

On samsy.ninja and unseen.co the rebuild keeps the original's arrangement, so change that before you publish one. Our own Claude instructions loaded in every run, so your rate may differ. We did not test whether recording a site gives a better rebuild than describing it to Claude in words.

**Is the report true?** A separate Claude agent compared every measured fact, and every sentence of the explanation, with the public source code of five demos. The tool had not been run on them before. Of 70 measured facts 65 are right, 4 are wrong and 1 could not be decided. Two of the demos also got an explanation: 9 of its 10 sentences are right.

How we tested, what was wrong and what we changed since: [docs/results.md](docs/results.md).
<!-- results:end -->

![Stills of the ten rebuilds, misses included, in the order of the table](docs/ten.jpg)

These are the rebuilds, misses included, in the order of the table. We do not show the originals, because they are the work of those sites.

## How it works

```mermaid
flowchart TD
  A[Clean Chrome visits the address four times] --> B[Measured facts and film]
  B --> C[Claude Code builds, in one folder with three file tools]
  C --> D[Checks: it opens, it moves, no copied code found]
  D -- not yet, up to three rounds --> C
  D --> E[Film and rebuild, side by side]
```

- **It measures, then talks.** Shader programs, values and draws, in WebGL and WebGPU, on a clock that Unshade controls. A page that does not follow that clock is recorded in real time, and the report says so.
- **It is after the technique, not the art.** The page's pictures and models are not kept, only their size and a fingerprint. Claude Code gets the measurements, the cleaned shaders and stills of the film. A [copy check](docs/copy-check.md) compares every rebuild with the original's code and files.
- **It expects hostile pages.** A page can try to give orders to the agent that studies it. Comments and long names are removed first, and the agent can only read and write inside its own work folder.

The reasons are in [three short decision records](docs/adr), the words in the [glossary](GLOSSARY.md).

## What it cannot do

- Get past logins or checks for humans. It does not try.
- Read everything on a page. It measures canvases drawn with WebGL and WebGPU, and only films a flat (2D) one. Not covered: 3D made with CSS, SVG, video, a canvas drawn in a worker, and a frame from another site. When it finds no canvas it can read, it names which of these it met. Small ones, such as an SVG icon, are left out.
- See an effect that comes after its few seconds of watching, or after more than one click.
- Explain the page's own scripts. It explains what reached the graphics card.
- Prove a cause. It tells you that a value was different in the visit with the mouse. On a page that makes random numbers of its own, that can be chance.
- Compare shapes, the contents of pictures and cut-outs between the visits. A change there shows in the film, not in the report.

⚠️ What it records from a site stays in your result folder: do not publish that part. Some sites guess your town and show it, and then it is in the film too, so look at a result before you share it. The copy check cannot tell whether two designs look too much alike, and it is not legal advice.

## Status

Version 0.1, new. Built and tested on a Mac with Chrome 159; nobody has tried it on Windows or Linux yet. If a site breaks it, [open an issue](https://github.com/romiluz13/unshade/issues) with the address.

[MIT](LICENSE). Other people's work in this package is listed in [THIRD_PARTY.md](THIRD_PARTY.md).

The in-page recording and the controlled clock start from two files of [reanimate](https://github.com/NiazMorshed2007/reanimate) by Niaz Morshed (MIT), changed here. [THIRD_PARTY.md](THIRD_PARTY.md) lists everything borrowed.

## Also by me

- [3d-fomo](https://github.com/romiluz13/3d-fomo): which tools made the 3D posts you saw, and what they cost.
- [Mifal](https://github.com/romiluz13/mifal): Matt Pocock's skills from idea to retro, where a build step closes only with its evidence.
- [did-it-lie](https://github.com/romiluz13/did-it-lie): checks your agent's "tests pass" against the commands that really ran.
