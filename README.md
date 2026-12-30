# HORIZON APEX V18 — Open World Racing (Render)

## Update on Render
1. In your GitHub repo, replace `index.html`, `server.js`, `package.json` and `README.md` with these files.
2. Commit. Render deploys by itself (or press **Manual Deploy -> Deploy latest commit**).
3. Replace `index.html` and `server.js` together. Free drive with friends does not work with the old server.
4. Ask every player to refresh the page once.
5. Check: the main menu must show **V18** (bottom right), and `your-link/api/health` must show `"version":"v18"`. If not, the old game is still running.

First-time setup: **New -> Web Service**, Language `Node`, Build Command `echo ok`, Start Command `node server.js`.

## Screen
- While driving you see only the small map, position, speed, steering, pedals, nitro and **Pause**.
- Everything else is in **Pause**: map, garage, settings, steering type, camera, weather, sound, radio, racing line, missions, lucky spin.
- Open world: tap the small map to open the big map. **REWIND** appears for a few seconds after a crash.
- Tap the middle of the steering wheel for the horn.

## Controls (keyboard)
W A S D or arrows drive, Space drift, Shift nitro, **Esc** or **P** pause, **E** start event, **Q** hold to rewind, **F** horn, **X** next radio station, **M** map, R back to road, C camera, G garage, L racing line, T weather.

## Play with friends
Open the Render link -> **Play with friends** -> **Create Online Room** -> share the 4-character code. Everybody taps **Ready Up**, then the host taps **Start Match**.
- The race starts for everybody at the same moment, after the slowest phone has loaded (20 seconds at most).
- Lost signal: the game reconnects by itself. Your place is kept for 25 seconds.
- If the host leaves, a friend becomes the host and the race goes on.
- **Race Again** waits until everybody has finished, then starts by itself.
- A friend who comes late waits in the room and joins the next race. In **APEX WORLD (Free Drive)** friends can join at any time.
- Multiplayer works only from the Render link, not from GitHub Pages or a downloaded file.

Menu font: Barlow Condensed, (c) 2017 The Barlow Project Authors, SIL Open Font License 1.1.
