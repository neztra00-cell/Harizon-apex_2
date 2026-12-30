# HORIZON APEX V19 — Open World Racing (Render)

## Update on Render
1. In your GitHub repo, replace `index.html`, `server.js`, `package.json` and `README.md` with these files.
2. Commit. Render deploys by itself (or press **Manual Deploy -> Deploy latest commit**).
3. Replace `index.html` and `server.js` together. The public world and team events do not work with the old server.
4. Ask every player to refresh the page once.
5. Check: the main menu must show **V19** (bottom right), and `your-link/api/health` must show `"version":"v19"`. If not, the old game is still running.

First-time setup: **New -> Web Service**, Language `Node`, Build Command `echo ok`, Start Command `node server.js`.

## Screen
- While driving you see only the small map, position, speed, steering, pedals, nitro and **Pause**.
- Everything else is in **Pause**: map, garage, settings, steering type, camera, weather, sound, radio, racing line, missions, lucky spin.
- Tap the small map: in the open world the big map opens, during a race the small map grows for 6 seconds.
- **REWIND** appears after a crash or when the car is stuck. One tap goes back 3 seconds, and the clock and rivals go back too. Not in knockout, police chases or online.
- When an event ends you simply drive on. Result and reward show at the top. **Pause -> Replay** starts the event again.
- Tap the middle of the steering wheel for the horn.

## Controls (keyboard)
W A S D or arrows drive, Space drift, Shift nitro, **Esc** or **P** pause, **E** start event, **Q** rewind, **F** horn, **X** next radio station, **M** map, R back to road, C camera, G garage, L racing line, T weather.

## Police and hideouts
- Drive at 350 km/h or more in the open world and the police chase you. The three police chase events do not need that speed.
- Follow the purple arrows to a hideout (green light, H on the map). Get out of their sight, drive in deep and stop. The door closes; stay 10 seconds.
- Sharp turns make police cars slide past you. If you stand still between them for about 4 seconds you are busted and pay a small fine.

## Shortcuts
Valley Loop, Canyon Rally, Blossom Circuit and Glacier Climb have one dirt shortcut each (yellow sign). Rivals never use it.

## Play with friends
**Public open world** needs no code: everybody who presses it meets in the same world (10 players per world).
- Start a race event near friends: they get a **JOIN** card. You race together against the bots.
- **Pause -> Team missions**: drift, air, smash, full speed, meet up, convoy.
- Big map: tap a player, then **Drive to** or **Go to player**.

With a code:
Open the Render link -> **Play with friends** -> **Create Online Room** -> share the 4-character code. Everybody taps **Ready Up**, then the host taps **Start Match**.
- The race starts for everybody at the same moment, after the slowest phone has loaded (20 seconds at most).
- Lost signal: the game reconnects by itself. Your place is kept for 25 seconds.
- If the host leaves, a friend becomes the host and the race goes on.
- **Race Again** waits until everybody has finished, then starts by itself.
- A friend who comes late waits in the room and joins the next race. In **APEX WORLD (Free Drive)** friends can join at any time.
- Multiplayer works only from the Render link, not from GitHub Pages or a downloaded file.

Menu font: Barlow Condensed, (c) 2017 The Barlow Project Authors, SIL Open Font License 1.1.
