# HORIZON APEX — Online Multiplayer (Render)

## Update on Render
1. In your GitHub repo, replace `index.html`, `server.js`, `package.json` and `README.md` with these files.
2. Commit. Render deploys by itself (or press **Manual Deploy -> Deploy latest commit**).
3. Replace `index.html` and `server.js` together. The new game does not work with the old server.
4. Ask every player to refresh the page once.
5. Check: the title screen must show **V10**, and `your-link/api/health` must show `"version":"v10"`. If not, the old game is still running.

First-time setup: **New -> Web Service**, Language `Node`, Build Command `echo ok`, Start Command `node server.js`.

## Play with friends
Open the Render link -> **Multiplayer Rooms** -> **Create Online Room** -> share the 4-character code.
Multiplayer works only from the Render link, not from GitHub Pages or a downloaded file.
