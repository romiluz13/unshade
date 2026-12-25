# 2. Only Claude Code rebuilds by itself

`unshade ADDRESS` starts Claude Code. Every other agent gets a brief to follow and the `check` command.

The agent reads material strangers wrote, so it must not be able to run commands, use the web, or leave its folder. Claude Code can be started with three file tools only and a hook that refuses every other path. We tested that hook against a planted rule that allows everything: it held. Codex works by running commands, so the same lock is not possible there.

The cost: people without Claude Code do one more step themselves. The user's own Claude instructions still load, and the command says so before it starts.
