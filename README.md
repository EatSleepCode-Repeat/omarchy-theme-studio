# Omarchy Theme Studio

A local web app for tweaking Omarchy/Hyprland themes without playing guess-and-check in a terminal.

It reads your installed themes directly from disk, renders a live frosted-glass mock of `foot` over the theme's actual wallpaper, flags conflicting blur/alpha overrides in your config, and writes changes back cleanly.

## What it does

- **Discovers user & system themes** across `~/.config/omarchy/themes`, `~/.local/share/omarchy/themes`, and `/usr/share/omarchy/themes`.
- **Live glass & blur preview** with sliders for `foot` alpha, Hyprland blur `size`, and `passes` over the theme's own wallpapers.
- **Core & 16-color ANSI editor** (handles both `color0–15` and `regular0–7` / `bright0–7` naming) with a live syntax-highlighted terminal preview and WCAG contrast ratio badge.
- **Override diagnostics** — checks `~/.config/hypr/looknfeel.lua` and `~/.config/foot/foot.ini` and warns you when global settings will stomp on theme values.
- **Clone themes** straight into `~/.config/omarchy/themes/` (useful when you want to tweak a read-only system theme without touching the original).
- **Apply live** — clears `~/.cache/omarchy/{theme,image}-selector`, runs `omarchy-theme-set`, and reloads Hyprland.

## Stack

- **Frontend:** Vite, React 19, TypeScript, Tailwind CSS v4
- **Backend:** Fastify (local bridge on `127.0.0.1:4173`)

## Setup

```bash
git clone [https://github.com/EatSleepCode-Repeat/omarchy-theme-studio.git](https://github.com/EatSleepCode-Repeat/omarchy-theme-studio.git)
cd omarchy-theme-studio

npm install
cd server && npm install && cd ..
```

Run both the frontend and local API together:

```bash
npm run dev:all
```

Then open `http://localhost:5173`.

## Running it as a native-ish Hyprland pane

If you don't want it sitting in a normal browser tab, drop a small launcher in `~/.local/bin/omarchy-studio` (swap `google-chrome-stable` for `chromium` or `brave` if that's what you use):

```bash
#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$HOME/Projects/software/omarchy-theme-studio"
URL="http://localhost:5173"
LOG_FILE="/tmp/omarchy-studio.log"

if ! ss -tln | grep -q ':5173 '; then
  (cd "$APP_DIR" && npm run dev:all >"$LOG_FILE" 2>&1 &)
  for _ in $(seq 1 40); do
    curl -s "$URL" >/dev/null 2>&1 && break
    sleep 0.25
  done
fi

exec /usr/bin/google-chrome-stable \
  --app="$URL" \
  --class=omarchy-studio \
  --name=omarchy-studio \
  --user-data-dir="/tmp/omarchy-studio-profile"
```

```bash
chmod +x ~/.local/bin/omarchy-studio
```

And in `~/.config/hypr/looknfeel.lua`:

```lua
hl.window_rule({
  name = "omarchy-studio",
  match = { class = "^omarchy-studio$" },
  float = true,
  size = { 1200, 760 },
  center = true,
  opacity = { 0.94, 0.88 },
})
```

Run `hyprctl reload`, then launch with `omarchy-studio` (or bind it to a key).

## Notes

- System themes under `/usr/share/omarchy/themes` and `~/.local/share/omarchy/themes` are read-only here by design. Hit **Clone** to copy one into `~/.config/omarchy/themes/` before saving edits.
- Saving updates `colors.toml`, `hyprland.lua` (inside the `blur = { ... }` block), and `alpha` in `~/.config/foot/foot.ini` in place so your comments and formatting stay intact.
- The backend only binds to `127.0.0.1` — nothing is exposed outside your machine.

## License

MIT

## Contributing

Issues and PRs are welcome. If you spot a bug or want to add support for another terminal/config file, open an issue first or just send a PR with a clear description of what changed.

Keep the backend bound to `127.0.0.1` and avoid hardcoding personal paths or theme names.
