DRAMABOX WEB — ad-free web recreation of the DramaBox app
==========================================================

START
-----
Double-click:  start.bat
It launches the local server and opens your browser at  http://localhost:3000
(If port 3000 is busy, the next free port up to 3015 is used — check the console window for the URL.)
Keep the black console window open while you use the site. Close it (or Ctrl+C) to stop.

No install needed: Node 26 is bundled in node\node-v26.15.1-win-x64\node.exe.
No npm packages, no build step, no external dependencies at runtime.

ONLINE NOW (24-HOUR PUBLIC LINK)
---------------------------------
Current public URL:  https://deviation-settings-bull-fibre.trycloudflare.com
It is a Cloudflare Quick Tunnel from this PC to the local server at http://localhost:3000.
Both processes run hidden in the background (server.js on port 3000 + tools\cloudflared.exe).
Keep the PC on and awake (sleep/hibernate pauses both; shutdown drops the link).
The URL changes if cloudflared is restarted; the current one is saved in data\public-url.txt.
Checked live: home page 200, CSP headers present, /api/health ok, catalog 310 dramas, real Chrome
unlocked a locked episode ("Unlock free · NO AD") and played video with 0 console errors.

NETLIFY DEPLOYMENT (files ready, account blocked for now)
---------------------------------------------------------
Netlify site already created (new, existing 6 sites untouched): dramabox-adfree-777
Target URL:  https://dramabox-adfree-777.netlify.app
Config is complete in:
  netlify.toml, netlify\functions\api.mjs, netlify\functions\catalog-data.mjs, public\_headers
Deploy attempt on 2026-12-26 failed at Netlify with HTTP 403:
  "Account credit usage exceeded - new deploys are blocked until credits are added"
This is an account/team-level billing block (team roaster-vai, Free plan), not a code issue.
Existing sites on that team keep working and were not modified.
To go live on Netlify:
  1) Add credits / payment method in the Netlify team dashboard (or wait for the cycle reset on Dec 30).
  2) Regenerate the catalog bundle: node\node-v26.15.1-win-x64\node.exe tools\gen-catalog.cjs
  3) Redeploy:
     set NETLIFY_AUTH_TOKEN=<token>
     npx netlify-cli deploy --prod --dir=public --functions=netlify/functions --site=dramabox-adfree-777
Once the Netlify deploy works, stop the tunnel (taskkill /IM cloudflared.exe /F) and use the Netlify URL.

Netlify layout (existing sites on the account untouched):
  public\                       -> static site (publish dir)
  netlify\functions\api.mjs     -> every /api/* request (same logic as server.js routeApi)
  netlify\functions\catalog-data.mjs -> bundled catalog snapshot generated from data\catalog.json
  netlify.toml                  -> publish/functions config + /api/* rewrite to the function
  public\_headers               -> CSP + security headers on static files (Netlify edge)
The function is stateless: sessions live in the browser (localStorage token), upstream device id is
fixed in api.mjs (same h5-... id as local data\device-id.txt), detail/plans caches are per warm
instance. /api/catalog?refresh=1 pulls a fresh catalog from upstream and returns it for that instance.

WHAT'S INSIDE
-------------
public\index.html, styles.css, app.js + js\ + vendor\hls.min.js  -> the web app (dark DramaBox UI,
  bottom tabs Home / For You / Member / My List / Profile, hash routing, 480px phone frame on desktop).
server.js   -> zero-dependency Node HTTP server: serves public\ and proxies the public
  DramaBoxBox API (/v1/*) same-origin at /api/* with the required X-Device-Id header.
data\catalog.json  -> cached catalog (310 dramas), refreshed from upstream at startup and every 30 min.
public\js\store.js -> localStorage state: favorites, history, per-episode progress, preferences, recent searches.

ZERO ADS
--------
This site loads no ad SDK, no ad slot, no rewarded-video step, no analytics, no third-party scripts.
The only external resource is hls.js bundled locally in public\vendor\hls.min.js.
Episode unlocking uses the upstream /v1/unlock/ad endpoint, which unlocks the episode server-side
without any ad ever being requested or shown ("Unlock free · NO AD").
Coin unlock (5-6 coins) is only a manual fallback button.

ENFORCED, NOT PROMISED (Content-Security-Policy)
------------------------------------------------
Every response from server.js carries a Content-Security-Policy header (plus the same policy as a
meta tag in public\index.html). The browser itself refuses anything outside this allowlist:
  script-src  'self'        -> only this site's JS. No inline script, no eval, no third-party script.
  script-src-attr 'none'    -> no inline event handlers (onclick=, onerror= ...).
  frame-src   'none'        -> no iframes at all.
  object-src  'none'        -> no plugins / embeds.
  img-src     'self' data: https://dramaboxbox.com https://*.dramaboxbox.com   (covers only)
  media-src   'self' blob: https://*.b-cdn.net                                (HLS stream only)
  connect-src 'self' https://*.b-cdn.net                                      (local API + segments)
Result: an ad script, ad iframe or ad-network call cannot load even if something tried to inject
it — the request is blocked by the browser before it leaves the machine.
If the upstream video CDN ever changes host, add the new host to media-src/connect-src in the CSP
array in server.js and in the meta tag in public\index.html, then restart.

HOW UNLOCKING WORKS
-------------------
- Episodes 1..N (the drama's free_episode_count, usually 3-5) play with no account at all. 1134 free
  episode entries exist across the catalog.
- Locked episodes: tap Unlock free -> sign in once with any email (we send a one-time code to that
  inbox; new accounts get 80 coins) -> the app calls /v1/unlock/ad and the episode unlocks instantly.
  It stays unlocked on that account. No ad is played at any point.
- If the daily free-unlock limit (5/day) is ever hit, the "Use coins" button can unlock with coins.
- The email code is a normal DramaBoxBox sign-in code. Use any inbox you can read (Gmail etc.);
  the code usually arrives in seconds, check spam if not.

ACCOUNT NOTE
------------
Sign-in is handled entirely by the upstream DramaBoxBox API. This site only stores the returned
session token in your browser's localStorage. Sign out any time in Profile -> Sign out.

KEYBOARD (watch page)
---------------------
Space / K = play-pause   Left/Right = seek 5s   M = mute   F = fullscreen
Tap video = show/hide controls   Double-tap left/right = seek 10s

VERIFY FROM THE COMMAND LINE (optional)
---------------------------------------
  node\node-v26.15.1-win-x64\node.exe server.js          (foreground server)
  curl http://localhost:3000/api/health                  -> {"ok":true,...}
  curl http://localhost:3000/api/catalog                 -> 297 dramas
  curl http://localhost:3000/api/drama/24                -> detail + episode list
  POST http://localhost:3000/api/playback {"drama_id":24,"episode_id":<id>,"lang":"en"} -> m3u8 + inline subtitles

TROUBLESHOOTING
---------------
- "Upstream unreachable": dramaboxbox.com is not answering; check your internet and reload.
- Port in use: the server auto-picks 3001-3015; the console prints the real URL.
- No subtitles: subtitles come inline from /v1/playback (cues), so they work even though the .vtt CDN
  blocks cross-origin reads. Toggle CC in the watch top bar.
