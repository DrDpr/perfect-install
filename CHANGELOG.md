# Changelog

## 0.1.1 (2026-12-25)

- `pfi list` shows the apps you installed, when, and how many new commits each one has. `pfi` opens the same list when you aren't in a repo.
- Install, try, plan, status, uninstall and history take an app's name, from any folder: `pfi install excalidraw`.
- `pfi history` shows past installs, with the version, the commit and how each one ended.

## 0.1.0 (2026-12-24)

First public version, for Windows.

- Installs Tauri desktop apps, Node servers and websites, Python apps and Android apps. Android hasn't been tried on a real phone yet.
- Gets the latest version, builds it, waits for the app to close and installs it. `pfi --here` installs the folder as it is.
- Shows the commands and asks before it builds a repo for the first time.
- Runs an app without installing it (`pfi try`), and removes one (`pfi uninstall`).
- Adds double-click install files to a repo (`pfi init`), with or without a copy of `pfi` inside.
- Prints plain lines or JSON, with exit codes, for scripts and agents.
