# 1. Record with reanimate's tracer

We ship two in-page files from [reanimate](https://github.com/NiazMorshed2007/reanimate) (MIT, notice kept in `src/page/LICENSE-reanimate`), changed and driven by our own code.

They already recorded WebGL, WebGPU and three.js on a clock that can stand still, and they did better than our own first recorder on the same sites. We added multi-draw calls, a way to start and stop, one canvas at a time, and waiting for hidden loading work. Our driver visits the page four times and compares, because one visit cannot tell time, mouse and scrolling apart.

The cost: we maintain changes to somebody else's files. The recorder runs inside the page, so a page that wants to fool it can. Every report says so.
