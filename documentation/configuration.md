# Configuration

`pfi` works without any setup. `pfi init` adds four files to a repo, and keeps any that are already there:

- `install.cmd`: double-click to open the menu.
- `install-here.cmd`: double-click to build and install the folder as it is.
- `INSTALL.md`: how to install this repo's app, by double-click, with an agent, or by hand.
- `.perfect-install.json`: the settings below.

The `.cmd` files need `pfi` on your PATH. With `pfi init --portable`, a copy of `pfi` goes into the repo's `perfect-install` folder and they use that instead, so other people need only Node and Git, plus whatever the app itself needs. Commit the folder with the rest. Run the same command again to update it.

## .perfect-install.json

Every setting is optional.

| Setting | What it does |
| :--- | :--- |
| `recipe` | The recipe to use, instead of the detected one |
| `path` | The app's folder, when the repo has more than one app |
| `build` | A build command to use instead of the recipe's |
| `start` | The command that starts a Node or Python app. It also lets `pfi` install a Node command-line tool that keeps running, such as a [game server](examples/flying-squid.md) |
| `open` | For a Node command-line tool with a screen of its own: adds a Start menu entry that opens it in a terminal window, with this text after the command. `pfi` uses `"list"` to open your apps. |
| `window` | `true` opens a website or server in its own window, `false` in the browser. `pfi` then doesn't ask. `--window`, `--browser` and what the person chose before come first. |
| `notes` | What `pfi init` found, for people to read. `pfi` ignores it. |

```json
{
  "recipe": "tauri-windows",
  "path": "apps/desktop"
}
```
