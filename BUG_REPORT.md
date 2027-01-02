# Bug report: V46 to V50

Line numbers are for the V50 `index.html` unless another file is named. "Found in" is V46 unless stated.

## Still open
| # | Problem | Place | Severity | Status |
|---|---|---|---|---|
| R1 | A traffic car sometimes passes a light that has just turned red (2 to 7 of about 140 crossings, different in each run; the test allows 2%) | `wYield`, 13705 | Low | Open |
| R2 | People and traffic are not the same on every phone online. Each phone makes its own. | Design | Medium | Open. Players, event rivals and team missions are shared. |
| R3 | Real frame rate on a phone was not measured | - | Unknown | Needs a test on your phone |
| R4 | DOOMS CAR and the Thor car show comic-book characters (Doctor Doom, Thor) on the bonnet. They were in V46 and are unchanged. They belong to Marvel, so a public game needs permission. | Car list, 3764 | High for a public release | Your decision: keep, or swap for own badges |
| R5 | A message banner can wait 1 to 2 seconds when another banner is on screen | `wBanner` | Low | Open |

## Fixed
| # | Bug | Place | Severity | Fix | Check |
|---|---|---|---|---|---|
| 1 | Very heavy drawing: up to 3,409 draw calls on Low | City, add-on scenery | Critical | Old city removed, new one batched, far things hidden | Measured at 6 places, see PERFORMANCE_REPORT |
| 2 | Whole world drawn twice in the open world for the sea reflection, even on Low | Sea reflection | Critical | Only on High and Ultra, only near the sea | Measured |
| 3 | Lake shared the sea picture and gave a "feedback loop" graphics warning | Lake, river | High | Lake and river hidden in that pass | No warnings in the last runs |
| 4 | Two loops changed car paint and road material every frame | V25 and V31 blocks | High | Loops removed | Step time measured |
| 5 | Four parts fought over brightness and reflections; colours processed twice; a second sun | `applyWeather` 8990, `wRoadLook` 12923 | High | One place controls it all | All weathers photographed |
| 6 | Two graphics preset systems worked against each other, so automatic sharpness did not work | Settings | High | One system, Auto by default | Menu test 59/59 |
| 7 | Old "Harbor City" stood in the wrong place, with trees and crossings on grass | V46 city block | High | Removed, new city built on the real streets | Photos |
| 8 | Snow cones buried APEX HIGHWAY, a stadium wall crossed the highway, and a cone covered FROST ROAD | V46 scenery | Critical | Removed or moved | Roads driven by a test driver |
| 9 | Bay bridge and viaduct floated, not joined to any road | V46 scenery | Medium | Two real river bridges instead | Photos, driven |
| 10 | About 30 road joins had steps up to 1.2 m and threw the car up to 4 m high | `wLevelJunctions` 12699 | Critical | Joins levelled | Checked again, none left |
| 11 | VALLEY BARN hideout stood on the expressway; arch posts stood on the road | `W_HIDES` 12639 | High | Moved and turned | Hideout test passed |
| 12 | Map picture belonged to another game and did not match the roads | `wPaintMap` 14220 | High | Own map painted from the real roads | Photos |
| 13 | Wrong area names on screen | `wAreaName` 14233 | Medium | New area list | Photos |
| 14 | Landmarks stayed in memory after changing map; textures leaked | Map clean-up | High | Everything is removed | Counts stay the same after repeated map changes |
| 15 | "Hood" and "Bumper" cameras showed a message, but the view never changed | `cycleCamera` 11550 | High | One list of 5 working cameras | All 5 photographed |
| 16 | C, G, H, L and T each did two or three things | Key handlers | High | One key, one job | Every key pressed in a test |
| 17 | Team mission: the first phone to reach the goal could stop sharing its points, so friends did not win | `misStep` 14143 | High | The winner tells everybody | 4 runs, all three players won each time |
| 18 | Newest cars (numbers 20 to 28) became another car online | `server.js` | High | Limit raised | Online test 32/32 |
| 19 | Pause buttons were off the screen on phones | Pause menu | High | Menu scrolls, smaller rows | Photo at 844 x 390 |
| 20 | Radar for nearby cars sat in the middle of the road view | `v30-prox-radar` 18099 | Medium | Small, at the left, only when a car is close | Photo |
| 21 | Area name covered the race position and messages | Area label | Medium | Hidden during events and messages | Photo |
| 22 | Strong pink light on the road around the car at night | `v31BrakeLight` 16983 | Medium | Smaller and weaker | Photo |
| 23 | Two tyre mark and smoke systems at once | V39 block | Medium | One kept | No errors |
| 24 | Two sound engines at once | Sound | Medium | Joined into one | No errors |
| 25 | Cherry petals over the whole screen everywhere | V35 block | Low | Only in cherry areas | Photos |
| 26 | Names of another game were in the texts | Texts | Medium | Own names | Text search |
| 27 | Big groups of things vanished at the screen edge too early (two parked pickups showed only wheels) | `isInPlayerView` 4305 | High | Side limit corrected | Same view photographed again |

## Tests on the final files
| Test | Result |
|---|---|
| Open world: roads, lights, people, police hideout, 3D models | 21 or 22 of 22. The one that changes between runs is the red light check (R1). |
| Online race, 4 players: start, lost signal, rematch | 32 of 32 |
| Online open world, 3 players: team event, team missions | 23 of 23 |
| Menus and settings | 59 of 59 |
| Touch controls | 3 of 3 |
| Model files, official glTF checker | 13 of 13 without errors |

Two notes:
- An earlier solo-race test gave 12 of 14. The same two checks fail on V46 too. One is the test driver failing to escape the police; the other is an outdated expectation in the test.
- The tests run in a computer browser made to look like a phone. They do not replace playing on a real phone.
