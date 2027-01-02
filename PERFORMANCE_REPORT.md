# Performance report: V46 and V50

**Not measured: frame rate on a real phone.** The test machine has no graphics card, so its frame rate says nothing about yours. Below is the work the game gives to the phone. Less is better.

## Draw calls per frame
| Graphics | V46 | V50 |
|---|---|---|
| Low | up to 3,409 | 159 to 307 |
| High | 884 to 3,042 | 408 to 713 |

V50 by place:

| Place | Low | High | Triangles on Low | Triangles on High |
|---|---|---|---|---|
| City centre | 260 | 548 | 282,000 | 906,000 |
| City, second street | 265 | 604 | 168,000 | 646,000 |
| Festival | 175 | 408 | 109,000 | 405,000 |
| Maple Hill | 159 | 419 | 151,000 | 651,000 |
| Highway | 275 | 686 | 106,000 | 493,000 |
| Snow mountain | 307 | 713 | 107,000 | 399,000 |

These six are driving views. The heaviest view found in the photos is the mall front on High, with 824.

## Other numbers
| | V46 | V50 |
|---|---|---|
| Game logic per step, Low | 0.19 to 0.23 ms | 0.10 ms |
| Game logic per step, High | 0.19 to 0.23 ms | 0.40 ms (people and smarter traffic) |
| Textures after several map changes | 52 to 96, growing | 27, steady |
| Models folder | - | 1.4 MB, loaded after the game starts |

## What keeps it light
- Same things are drawn together (buildings, trees, lamps, people, cars).
- Simpler shapes far away, nothing beyond view distance.
- People and traffic are reused, not created again and again.
- Auto graphics, and sharpness that drops when the game gets slow.
- The sea reflection is drawn only on High and Ultra, near the sea.

## If it is slow on your phone
Settings -> Graphics **Low**, Traffic **Few**, and keep **Keep it smooth** on.
