# Recipes

A recipe knows how to build and install one kind of project.

| Recipe | For | What installing means |
| :--- | :--- | :--- |
| `tauri-windows` | Tauri desktop apps | Builds the NSIS installer and runs it silently |
| `node-web` | Node servers and websites | Installs packages, builds, and adds a Start menu entry |
| `python` | Python apps | Installs packages into the repo's own `.venv`, and adds a Start menu entry |
| `android` | Android apps built with Gradle | Builds a debug APK and sends it to the phone you connected. New; not yet tried on a real phone. |

Node and Python apps run from the repo, so keep the folder. The Start menu entry opens a window that runs the app, and opens your browser if the app prints a local address. Close the window to stop it. To remove one, use `pfi uninstall`. If you delete the folder first, delete the entry from the `perfect-install` folder in the Start menu.

`pfi try` runs one without the Start menu entry.

If `pfi` can't tell how an app starts, set `start` in [`.perfect-install.json`](configuration.md).

`pfi detect` also recognizes other kinds, such as Electron, .NET, Java, Go and Rust projects, which have no recipe yet.

`pfi` picks the recipe for you. To choose one yourself, use `--recipe <id>` or set it in [`.perfect-install.json`](configuration.md).

## Teaching it more

- **Recognize a framework:** add a line to [`lib/rules.mjs`](../lib/rules.mjs) and an example to [`test/detect.test.mjs`](../test/detect.test.mjs).
- **Install a new kind of project:** add a recipe in [`lib/recipes/`](../lib/recipes), using `tauri-windows.mjs` as the model, and list it in `index.mjs`. A recipe can't skip the open-app check or the question before a first build; those aren't its job.
