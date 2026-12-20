# One Image: Santa's Reindeer Caught Napping on the Job

[![make.fun bounty](https://make.fun/badge/u-gemsen-one-image-santa-s-reindeer-caught-napping-on-b6bf37df.svg)](https://make.fun/bounty/u-gemsen-one-image-santa-s-reindeer-caught-napping-on-b6bf37df)
[![rank](https://make.fun/badge/u-gemsen-one-image-santa-s-reindeer-caught-napping-on-b6bf37df/bountyprojext/reindeer-nap-120/rank.svg)](https://make.fun/bounty/u-gemsen-one-image-santa-s-reindeer-caught-napping-on-b6bf37df)
[![reward](https://make.fun/badge/u-gemsen-one-image-santa-s-reindeer-caught-napping-on-b6bf37df/bountyprojext/reindeer-nap-120/reward.svg)](https://make.fun/bounty/u-gemsen-one-image-santa-s-reindeer-caught-napping-on-b6bf37df)

A single wordless picture, painted entirely in code: the sleigh is loaded,
the gift sack is full, Santa is standing with his hands on his hips — and
the reindeer is fast asleep on its side in the snow, harness only half on.
One collar strap made it around its neck, bells and all; the second strap
trails unbuckled across the snow, the saddle pad has slipped sideways, and
the reins end in slack coils that never got clipped on. Big Zzz, drool
bubble, legs in the air: caught napping on the biggest shift of the year.

## How it works

`main.ts` is a dependency-free Node program. It paints the scene with plain
geometry (rotated ellipses, thick line chains, polygons, rounded boxes)
into a 2x supersampled buffer, downsamples for soft edges, and encodes the
PNG by hand using Node's built-in zlib. No assets, no network, deterministic
output: a 1024x1024 PNG well under 1 MiB.

## Run

```sh
node main.ts
```

This writes `/output/entry.png`. For a local preview somewhere else, set
`ENTRY_PATH`:

```sh
ENTRY_PATH=./preview.png node main.ts
```
