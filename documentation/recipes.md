# Recipes

A recipe knows how to build and install one kind of project.

| Recipe | For | What installing means |
| :--- | :--- | :--- |
| `tauri-windows` | Tauri desktop apps | Builds the NSIS installer and runs it silently |
| `node-web` | Node servers and websites | Installs packages, builds, and adds a Start menu entry |
| `node-cli` | Node command-line tools | Installs packages, and adds the tool's commands to your terminals |
| `python` | Python apps | Installs packages into the repo's own `.venv`, and adds a Start menu entry |
| `android` | Android apps built with Gradle | Builds a debug APK and sends it to the phone you connected. New; not yet tried on a real phone. |

Node and Python apps run from the repo, so keep the folder. The Start menu entry opens a window that runs the app, and opens your browser if the app prints a local address. Close the window to stop it. To remove one, use `pfi uninstall`. If you delete the folder first, delete the entry from the `perfect-install` folder in the Start menu.

The entry uses the app's own icon: the one its web page links to, or a file such as `icon.svg`, `icon.png` or `favicon.ico` in the usual folders. `pfi` keeps a converted copy in `.perfect-install/icons` in your user folder. Without an icon it can use, the entry shows the Node icon.

`pfi try` runs one without the Start menu entry.

Command-line tools run from the repo too. `pfi` uses npm to link each command to the folder, so an edit there takes effect at once. It runs the repo's build only when the command itself is built code, and it won't replace a command that belongs to another program. If a tool has a screen of its own, the `open` [setting](configuration.md) also gives it a Start menu entry.

If `pfi` can't tell how an app starts, set `start` in [`.perfect-install.json`](configuration.md).

`pfi detect` also recognizes other kinds, such as Electron, .NET, Java, Go and Rust projects, which have no recipe yet.

`pfi` picks the recipe for you. To choose one yourself, use `--recipe <id>` or set it in [`.perfect-install.json`](configuration.md).

## A window of its own

A website or server can open in its own window, with no terminal and no browser tabs. `pfi` asks the first time you install one. To choose without being asked, pass `--window` or `--browser`; to change it later, use the menu.

- The window is Edge, or Chrome if Edge is missing, without tabs or an address bar. Nothing is added to the app.
- Closing the window stops the app and its server.
- The window keeps its own data. Anything the app saved in your browser, such as a sign-in, stays there, and the window starts empty.
- A Vite app that doesn't set a port gets one of its own, so that it finds its saved data each time. Moving the repo's folder changes that, and the window then starts empty.
- If the app can't start, a notification says so and links to its log.

## Teaching it more

- **Recognize a framework:** add a line to [`lib/rules.mjs`](../lib/rules.mjs) and an example to [`test/detect.test.mjs`](../test/detect.test.mjs).
- **Install a new kind of project:** add a recipe in [`lib/recipes/`](../lib/recipes), using `tauri-windows.mjs` as the model, and list it in `index.mjs`. A recipe can't skip the open-app check or the question before a first build; those aren't its job.

To check your changes, run `npm test`, which uses fake apps and installs nothing. `npm run demo` shows the terminal display.
