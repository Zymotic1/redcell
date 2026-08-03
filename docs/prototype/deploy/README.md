# Hosting the RedCell prototype on nginx

The prototype (`../console.html`) is a **single self-contained file** — no build, no assets, no
external requests. Any static host serves it. Below, easiest first.

---

## Option A — Docker (recommended, works on Windows/Mac/Linux)
From this `deploy/` folder:

```bash
docker compose up -d
# open http://localhost:8080
```

Update the page anytime by re-editing `../console.html` and refreshing (it's mounted live).
Stop with `docker compose down`.

## Option B — nginx on a Linux server (VPS)
```bash
sudo mkdir -p /var/www/redcell-preview
sudo cp console.html /var/www/redcell-preview/index.html      # rename to index.html
sudo cp deploy/nginx.conf /etc/nginx/sites-available/redcell
sudo ln -s /etc/nginx/sites-available/redcell /etc/nginx/sites-enabled/
# edit the config's root to /var/www/redcell-preview if needed
sudo nginx -t && sudo systemctl reload nginx
```

## Option C — nginx for Windows (host from your PC)
1. Download nginx for Windows, unzip (e.g. `C:\nginx`).
2. Copy `console.html` → `C:\nginx\html\index.html`.
3. Merge `deploy/nginx.conf`'s `server { … }` into `C:\nginx\conf\nginx.conf`.
4. Run `start nginx` from `C:\nginx`; open `http://localhost/`.

---

## Make it reachable for reviewers

- **Same office/VPN:** share `http://<your-ip>:8080`.
- **Public URL without a server** (great for review): expose your local container with a tunnel —
  ```bash
  cloudflared tunnel --url http://localhost:8080
  ```
  gives an instant HTTPS link you can paste to reviewers. (`ngrok http 8080` works too.)
- **On a real domain:** put it behind HTTPS with Let's Encrypt —
  ```bash
  sudo certbot --nginx -d preview.yourdomain.com
  ```

## Restrict access (recommended for a private review)
```bash
# create a user/password file in this deploy/ folder
htpasswd -c ./.htpasswd reviewer
```
Then uncomment the `auth_basic` lines in `nginx.conf` **and** the `.htpasswd` mount in
`docker-compose.yml`, and restart. Everyone gets one shared login, or add more users with
`htpasswd ./.htpasswd anothername`.

---

## Collecting comments
Static HTML has no built-in commenting. Practical choices:
- **Simplest:** share the link + collect feedback in a shared doc / issue tracker / Slack thread.
- **Inline annotations:** tools like a review/annotation service can be layered on top of the URL.
- Or keep using the published **Claude artifact** link for review — it's already shareable with your
  team. Use this nginx copy when you want your own domain / access control.
