> This feature is turned off by `HTTPS_SETUP_ENABLED` and is not available in released builds.

# Tailscale HTTPS Setup for Offline Shopping

This guide sets up a trusted HTTPS address for the browser/PWA client so the installed app can launch offline, show a saved snapshot, and keep editing grocery lists while the server is unreachable. It assumes Tailscale is installed and both the server PC and the phone are on the same tailnet.

For the offline behaviour itself (tiers, snapshot contents, write lock), see "Offline behaviour" in `docs/lan-browser-access.md`.

## 1. What It Gives You

| Tier       | When                                                                | Offline behaviour                                                                                                  |
| ---------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `none`     | Desktop app (local or remote)                                       | Unchanged. Nothing offline-related activates.                                                                      |
| `readonly` | Browser over plain LAN HTTP                                         | Cached data stays visible; every write is disabled while the server is unreachable.                                |
| `full`     | Browser on a trusted HTTPS page with a service worker and IndexedDB | App shell launches offline, snapshot persists across restarts, grocery edits are queued and replayed on reconnect. |

## 2. Prerequisites

- LAN access and browser access are both enabled in Settings, Network.
- A machine token has been generated.
- MagicDNS and HTTPS certificates are enabled for your tailnet.

## 3. Proxy Setup

Serve one HTTPS origin that proxies two upstreams:

- `/` to `http://127.0.0.1:4173` (the browser UI process)
- `/api` to the API on port 3001, with the `/api` prefix preserved

`tailscale serve --set-path` strips the mount path by default, so the upstream for `/api` must be `http://127.0.0.1:3001/api`. **Verify on your device** with the checklist in section 9, because this behaviour depends on your Tailscale version.

```bash
tailscale serve --bg --set-path / http://127.0.0.1:4173
tailscale serve --bg --set-path /api http://127.0.0.1:3001/api
```

Caddy fallback (terminate TLS with a Tailscale certificate):

```caddyfile
my-pc.example.ts.net {
  tls /path/to/my-pc.example.ts.net.crt /path/to/my-pc.example.ts.net.key
  handle /api/* {
    reverse_proxy 127.0.0.1:3001 {
      flush_interval -1
    }
  }
  handle {
    reverse_proxy 127.0.0.1:4173
  }
}
```

## 4. App Setting

In Settings, Network, set **Public HTTPS address** to your origin, for example `https://my-pc.example.ts.net`, then save. Only an `https` origin is accepted (no path, query or credentials). The same-origin address is the only supported HTTPS topology.

## 5. Pairing and Installing

1. In Settings, Network, choose the link type **Secure (HTTPS)** and show the QR code or copy the link.
2. Scan or open the link on the phone. It has the form `<public address>/connect#api=...&token=...`.
3. Add the page to the home screen to install the PWA, then open it once online so the snapshot and app shell are saved.

Devices paired earlier on the LAN address must re-pair on the HTTPS address.

## 6. Live Updates (SSE)

The live-update stream goes through the same proxy. The proxy must not buffer responses on `/api/events`. The server sends a heartbeat roughly every 25 seconds.

## 7. Security Warnings

- Never use Tailscale Funnel or any public exposure. This setup is for devices on your tailnet only.
- The 4-digit pairing code is for a trusted network only. Prefer the link or QR.
- The server rate limiter keys on `X-Forwarded-For`. The proxy must set it, otherwise all clients share one bucket.

## 8. Troubleshooting

- **App does not open offline:** open it once online after installing, and confirm the service worker is active.
- **Banner says read-only and mentions the HTTPS setup:** the page is not a trusted HTTPS page; use the HTTPS link.
- **API calls fail with 404 through the proxy:** the `/api` prefix was stripped; fix the upstream as in section 3.
- **Live updates never arrive:** disable proxy buffering for `/api/events`.
- **"Not available offline yet":** connect once so the snapshot warms; large recipe libraries take a few minutes.

## 9. Verification Checklist (manual)

- (a) Tailscale routing: `https://<host>/api/health` returns ok, and live updates arrive.
- (b) The HTTPS QR pairs a phone.
- (c) The installed PWA opens in airplane mode showing grocery, recipes, meal plan and prep, with last synced.
- (d) Offline grocery check, add, edit, delete and list create, rename, delete survive a close and reopen.
- (e) Reconnect applies the changes once, and the notice lists an item deleted at home.
- (f) Non-grocery controls are disabled offline.
- (g) Home, pantry, stats and settings show needs-connection.
- (h) A plain-HTTP LAN client is read-only with the HTTPS message.
- (i) Desktop local and desktop remote are unchanged.
- (j) Plain-HTTP 4-digit pairing still works.
