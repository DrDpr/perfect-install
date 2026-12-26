# Scripts and agents

Without a terminal, `pfi` never prompts. It prints plain lines, or JSON lines with `--json`, and the exit code says how it went.

A good order for a repo you don't know:

1. `pfi detect --json`: what is it?
2. `pfi plan --json`: what would run?
3. Show the plan to the person you're working for.
4. `pfi install --yes --json`: allow the repo and install. Only pass `--yes` with their agreement.

`install`, `try` and `plan` also take a GitHub address, such as `pfi plan owner/repo --json`. If the repo isn't on this PC yet, `pfi` downloads it to the person's `Apps` folder, or to `owner-repo` there if the name is taken. Downloading runs none of its code. The folder stays, even if the install stops.

If the same app was installed from another repo's folder, `pfi` exits with code 15 and changes nothing. `--replace` replaces it; only pass it with the person's agreement.

If the app is open, `pfi` exits with code 10. To wait for it to close, pass `--wait`, or `--wait 60` for up to 60 seconds.

To run a Node or Python app without installing it, use `pfi try --yes --json`. It keeps running until the app stops, and prints an `open` event with the address.

If the repo is in Downloads or a temporary folder, a Node or Python app stops working when that folder is deleted. `pfi plan --json` says so in `notes`. Add `--keep` to install it from a copy in the person's `Apps` folder.

`pfi uninstall --json` removes the installed app without asking, so check with the person first. It prints one `result`, and also ends with code 0 if there was nothing to remove.

`pfi list --json` prints one object with the installed `apps`: `name`, `version`, `installed`, `commit`, `new_commits` (`null` if `pfi` can't tell), `status` and `root`, the repo's folder. `pfi install <name> --json` installs the latest version of one of them, from any folder. `pfi history <name> --json` prints its past `installs`, the latest first.

`pfi detect --json` lists what else the app needs, such as a database, under `app.backend`.

With `--plain` or `--json`, `pfi` never checks for a newer version of itself, so its output stays the same from run to run. `pfi update --yes --json` gets the newest `pfi`; only run it with the person's agreement.

## Exit codes

| Code | Meaning |
| :--- | :--- |
| 0 | Installed. For other commands: done |
| 1 | Unexpected error |
| 2 | Bad options |
| 3 | Repo not recognized |
| 4 | Main isn't ready: not checked out, diverged, or blocked by local edits |
| 5 | The packages or the build failed |
| 6 | No build to install |
| 7 | The install step ran, but the app didn't change |
| 8 | Recognized, but `pfi` can't install this kind yet |
| 9 | More than one app; choose one with `--path` |
| 10 | The app is open |
| 11 | Stopped by the user |
| 12 | The repo hasn't been allowed yet |
| 13 | A program or device it needs is missing |
| 14 | The repo couldn't be downloaded |
| 15 | The app is already installed from another folder |

## JSON lines

An install prints one object per line, each with an `event`:

| Event | Fields |
| :--- | :--- |
| `step` | `step` (`locate`, `pull`, `allow`, `packages`, `build`, `wait`, `install`), `status` (`start`, `ok`, `skip`, `wait`, `fail`), `detail` |
| `app` | `name`, `version`, `exe`, `commit` and more |
| `downloaded` | `from` and `to`, when `pfi install` or `pfi try` downloads a repo |
| `copied` | `from` and `to`, with `--keep` |
| `log` | `line` of build output, with `--verbose` |
| `open` | `url` the app is on, with `pfi try` or `pfi run` |
| `result` | Last, except before `open`: `ok`, `code`, `message` |

`pfi detect --json` and `pfi plan --json` each print a single object.
