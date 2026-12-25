# The test, in full

The numbers come from [page/results.json](../page/results.json). `npm run page` writes them here, on the product page and in the README, and a test fails when they differ.

<!-- results:start -->
On six of the ten sites we picked before testing, the rebuild has the same effect in a different design. On seven it has the same effect. Claude agents were the judges. We listed the ten sites, and the effect to rebuild on each, before the tool was built. One was swapped before any result: we had practised on stripe.com, so spline.design took its place.

Each site was run once and nothing was changed by hand. The judges were Claude agents who had not built the tool and were not told which side was the original. Three of them judged each rebuild on each question. The rebuilds and the judges both ran on Claude Sonnet. Counted are 6 rebuilds that most judges called the same effect and a different design, that passed every check, and whose original film shows the effect we had listed. Without the question about the design it is 7 of 10.

| Site | Effect | Result | Judges who said same |
|---|---|---|---|
| [activetheory.net](https://activetheory.net) | The portal scene with foliage | Counted as a miss. All three judges said same, but the film shows the logo ring, not the portal we had listed. | 3 of 3 |
| [NASA Eyes](https://eyes.nasa.gov/apps/solar-system/) | Starfield, sun and orbits | Same effect. Two of three design judges said it looks too much like the original, so it is not one of the six. | 3 of 3 |
| [messenger.abeto.co](https://messenger.abeto.co) | The small turning planet | Same effect. | 3 of 3 |
| [PlayCanvas game](https://playcanv.as/e/p/JtL2iqIH/) | The plane over the island | Same effect. | 2 of 3 |
| [atmos.leeroy.ca](https://atmos.leeroy.ca) | Sky and clouds in flight | Same effect. The clouds hardly show in the film, so this is mostly the sky. | 3 of 3 |
| [immersive-g.com](https://immersive-g.com) | White relief sculptures | Not the same effect. The original raises finely carved flowers, the rebuild raises torn flakes. The original's film is blank while the mouse moves. | 0 of 3 |
| [unseen.co](https://unseen.co) | The room after Enter | Same effect. The objects are new, the arrangement is largely the original's. | 3 of 3 |
| [samsy.ninja](https://www.samsy.ninja) | The neon keyboard | Same effect. The objects are new, the arrangement is largely the original's. | 3 of 3 |
| [windy.com](https://www.windy.com) | Wind particles over a map | Same effect. The wind streaks are faint in the film. | 2 of 3 |
| [spline.design](https://spline.design) | The scene on the first screen | Counted as a miss. It filmed a small flat strip of the page, not the 3D scene. | 1 of 3 |

Our own Claude instructions loaded in every run, so your rate may differ. Tested on 25 December 2026 with version 0.1.0, before its last corrections, on a Mac with Chrome 159 and Claude Code 2.1.358.

A different design, in the judges' eyes, can still keep the original's arrangement. On samsy.ninja both have one large figure among floating signs, an arc at its feet and a mirror image in the floor. On unseen.co both have a pearl ball right of the middle, steps leading up to it and a rock in the water. The design judges of unseen.co saw its entry screen as the original page, and the room only in the film. Change the arrangement before you publish a rebuild.

We do not show the originals here, because they are the work of those sites. Follow the links to compare.

The judges compared film stills, not the running pages. They also got five wrong pairs, an original beside the rebuild of another site, and called none of them the same. Those pairs were easy to tell apart, so that is a weak check.

While building we once opened a page that holds the PlayCanvas game, stopped within a minute and kept nothing of it.

We did not test whether recording a site gives a better rebuild than describing it to Claude in words.

### Is the report true?

A separate Claude agent compared every measured fact, and every sentence of the explanation, with the public source code of five demos. The tool had not been run on them before. Of 70 measured facts 65 are right, 4 are wrong and 1 could not be decided. Two of the demos also got an explanation: 9 of its 10 sentences are right.

| Demo | Facts that are right | Sentences that are right |
|---|---|---|
| [three.js birds](https://threejs.org/examples/webgl_gpgpu_birds.html) | 16 of 16 | 4 of 5 |
| [Seam transitions](https://tympanus.net/Demos/SeamTransitions/index.html) | 11 of 12 | 5 of 5 |
| [Breaking glass](https://tympanus.net/Demos/BreakingGlassTransitions/) | 4 of 5 | Not made |
| [gpu-curtains boids](https://martinlaxenaire.github.io/gpu-curtains/examples/compute-boids/index.html) | 10 of 13 | Not made |
| [COBE globe](https://cobe.vercel.app) | 24 of 24 | Not made |

What was wrong:

- Boids: a speed that is infinite for a moment was told as at most 0.0451.
- Boids: "no known 3D library", while gpu-curtains draws it.
- Boids and breaking glass: the count of loaded files held one that is not part of the demo. In boids it was the reply of a visitor counter.
- Birds: the explanation gave three distances the same size. They are not.

Since then a value that is infinite at times is left out and named as missing, the sentence about libraries says that the tool misses many, and the count of files says that some may not belong to the effect. The distances in birds were Claude's own mistake, and nothing was changed for them. The breaking glass effect needs a click: no shader drew while it was recorded, so two of its four right facts only say that nothing differed. The report now says so. The counts here, and the ten sites, are from before these changes and were not run again.
<!-- results:end -->

![Stills of the ten rebuilds, misses included, in the order of the table](ten.jpg)

These are the ten rebuilds, misses included, in the order of the table. The copy check found no code or files of the original sites in them.
