# Excalidraw

[excalidraw/excalidraw](https://github.com/excalidraw/excalidraw), a whiteboard. Needs pnpm. Run on 2026-12-24.

```
> pfi detect
Website (Vite, Node.js), in excalidraw-app
  excalidraw-app/package.json:64  uses Vite
  pfi can install this.

Works with
  excalidraw-app/package.json:39  Uses Firebase, so it needs the internet and that project's keys.

Also in this repo
  top folder  Library (Node.js)
  dev-docs  Library (Node.js)
  packages/common  Library (Node.js)
...

> pfi install --yes --plain
step locate ok: ...\excalidraw (node-web)
step pull ok: c2afe49 fix(editor): draw the lasso as one smooth outline (#13148)
step allow ok: allowed from now on
step packages ok: 56s
step build ok: 47s
...
step install ok: ...\excalidraw-app.lnk
result ok code=0: excalidraw-app 1.0.0 is installed. Open it from the Start menu.
```

**Worth knowing:** the repo holds one app and many packages. `pfi` picks the app, and installs packages from the top folder, where the repo expects it.
