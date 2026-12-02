# Player identity API benchmark

The baseline is main at `a9e57af439c1e5fc39d6dfd27a9b4d09f0836650`. The feature is the player identity overview in this branch.

Both processes used the same host and PostgreSQL server with separate databases cloned from one deterministic synthetic seed. Each database had 704 identities, 24 league seasons, 240 divisions, 48 knockout tournaments, 28,800 scored league fixtures, 3,024 scored tournament matches, and 3,978 Autodarts imports. The imports included partial throw history. No production data was used.

The primary run covered 12 players, four per cohort. Each path warmed up three times and then ran 20 times per player. The harness interleaved paths in a deterministic shuffled order and used persistent loopback HTTP connections. Calls within a path ran sequentially and the timer included reading each response body. The primary run recorded 640 page data loads and 1,120 HTTP requests. Asset loads, images, browser rendering, WAN latency, and concurrent load are outside these timings.

## Initial player stats load

Cells show median and 95th percentile. Each measured cell has 80 samples. The new endpoint returns the full career summary and all competition summaries. The old league entry loaded one season's statistics and best placements. The old tournament entry first fetched tournament placements, then loaded the same league view when the player had league history.

| History | Main via league | Main via tournament | Identity overview |
| --- | ---: | ---: | ---: |
| Heavy, 24 seasons plus 14–21 tournaments | 86.0 / 92.5 ms | 165.1 / 175.3 ms | 94.8 / 102.6 ms |
| Typical, 3–4 seasons plus 3–6 tournaments | 42.8 / 47.4 ms | 77.8 / 84.5 ms | 14.7 / 19.6 ms |
| Tournament only, 3–16 tournaments | N/A | 28.1 / 32.0 ms | 3.8 / 9.9 ms |

HTTP data calls dropped from two to one via league and from three to one via tournament for linked league players. Tournament-only profiles still used one call. Chromium independently confirmed the two-to-one change on the league entry. The new response excludes per-match history and individual throws. Median uncompressed response size on the heavy cohort was 38,660 bytes for the career overview and 6,459 bytes for the two original league requests combined.

## Fetching all linked league seasons

A separate run used ten measurements per player after warmup. The main path fetched placements and then each linked league season's full statistics. Main exposes placements for linked tournaments through this path. It has no equivalent per-player tournament statistics for this comparison. Cells show median and 95th percentile over 40 measurements each.

| History | Main all league seasons | Identity overview |
| --- | ---: | ---: |
| Heavy, 25 main calls | 234.3 / 246.7 ms | 92.9 / 104.2 ms |
| Typical, 4–5 main calls | 56.0 / 61.7 ms | 14.0 / 21.0 ms |

## Sample players

| Identity | League seasons | Tournaments | Scored career matches | Main league median | Main tournament median | Identity overview median |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 24 | 21 | 407 | 85.7 ms | 164.6 ms | 96.0 ms |
| 8 | 24 | 16 | 391 | 86.4 ms | 163.1 ms | 91.5 ms |
| 16 | 24 | 14 | 391 | 86.5 ms | 166.6 ms | 93.5 ms |
| 24 | 24 | 19 | 392 | 84.3 ms | 168.6 ms | 95.4 ms |
| 71 | 4 | 5 | 74 | 43.9 ms | 80.1 ms | 18.2 ms |
| 123 | 3 | 6 | 56 | 43.0 ms | 76.4 ms | 14.5 ms |
| 240 | 3 | 4 | 53 | 41.0 ms | 76.3 ms | 13.3 ms |
| 418 | 3 | 3 | 50 | 41.9 ms | 76.4 ms | 14.3 ms |
| 641 | 0 | 6 | 14 | N/A | 26.8 ms | 3.4 ms |
| 654 | 0 | 6 | 16 | N/A | 28.2 ms | 4.6 ms |
| 680 | 0 | 3 | 3 | N/A | 28.4 ms | 2.2 ms |
| 701 | 0 | 16 | 30 | N/A | 28.2 ms | 8.7 ms |
