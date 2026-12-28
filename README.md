# HORIZON APEX — GitHub & Render Deploy Pack

## Option 1: GitHub Pages (Free Instant HTTPS — 30 Seconds)
1. Create a new public repository on GitHub (e.g. `horizon-apex`).
2. Upload `index.html` (and optionally all files in this folder) to the `main` branch.
3. Open **Repository Settings -> Pages**.
4. Under **Build and deployment -> Branch**, choose `main` and `/ (root)`, then click **Save**.
5. Wait ~30 seconds and open your live `https://<username>.github.io/horizon-apex/` link in Chrome on your phone — **real Gyro steering** and **Same Wi-Fi Multiplayer** will both work!

## Option 2: Render Web Service (Node.js Server)
1. Push `index.html`, `server.js`, and `package.json` to your GitHub repo.
2. On Render, click **New -> Web Service** and connect your GitHub repo.
3. Set **Build Command** to empty (no npm packages needed) and **Start Command** to `node server.js`.
4. Deploy and open the live `https://*.onrender.com` URL on your phone!
