# HORIZON APEX V50

Browser 3D racing game. One page (`index.html`), one small Node server (`server.js`), and a `models` folder. No npm packages to install.

## Update on Render
1. Keep a copy of your V46 files first.
2. In the GitHub repo, upload **everything** in this folder: `index.html`, `server.js`, `package.json`, the whole `models` folder and the `.md` files. Replace the old ones.
3. Replace `index.html` and `server.js` together. The old server has no `/models` and limits the newest cars.
4. Commit. Render deploys by itself, or press **Manual Deploy -> Deploy latest commit**.
5. Check: the menu shows **V50**, and `your-link/api/health` shows `"version":"v50"`.
6. Every player refreshes the page once.

First-time setup: **New -> Web Service**, Language `Node`, Build Command `echo ok`, Start Command `node server.js`.

If the `models` folder is missing the game still runs. It uses simpler built-in people and vehicles.

## Keys (computer)
| Key | Does |
|---|---|
| W A S D or arrows | Drive |
| Space | Drift / handbrake |
| Shift | Nitro |
| C | Camera: chase, far, bonnet, close, bumper |
| R | Back to road |
| Q | Rewind (when offered) |
| E | Start event / use |
| H | Horn |
| B | Headlights |
| L | Racing line |
| T | Next weather |
| G / M | Garage / map |
| V / F | Photo mode / drone |
| X | Next radio station |
| Y / I | Telemetry / hide screen info |
| J / N / U / K | Journal / next mission / quick tune / car meet |
| Esc or P | Pause |

## Phone
Steering wheel (or buttons, or tilt), gas, brake, nitro and lights are on the screen. Everything else is in **Pause**, including **Travel to** for the city, the suburb, the village and the other places.

## Graphics
**Settings -> Graphics: Auto** picks Low, Medium or High for the phone, and lowers sharpness by itself when the game gets slow. Ultra is only for a strong computer. **Traffic** can be Few, Normal or Many.

## Where things are in the code (`index.html`)
Search for these names:

| Name | What it is |
|---|---|
| `W_EVENTS` | Event list |
| `W_AREAS` | Area names on screen |
| `W_HIDES` | Police hideouts |
| `W_SKIES` | Weather and time of day |
| `wPaintMap` | Map picture |
| `wYield` | Traffic stopping for lights, people and cars |
