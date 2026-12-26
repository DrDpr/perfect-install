# How it works

## Recognizing a repo

`pfi detect` reads a repo's files and tells you what it is, with the file and line that say so:

```
Server (Flask, Python)
  requirements.txt:2  uses Flask
  pfi can install this.
```

It never runs anything from the repo.

- A repo can have several parts. A desktop app with a Python engine is one app, and the engine is listed under it.
- If two apps fit equally well, `pfi` stops and lists them. Choose one in the menu, with `--path`, or in [`.perfect-install.json`](configuration.md).
- It also lists the runtimes the repo needs and the versions you have. A program that is missing altogether stops an install before anything runs; a version that doesn't match is only a warning.

## The menu

In a terminal, `pfi` on its own shows where your copy stands and what you can do:

```
  On main, no unsaved changes
  main is 1 commit behind

  › 1  Get the latest main and install it  1 new commit
    2  Install this folder as it is  main
    3  Show the commands first  runs nothing
    4  Close
```

If you have changes of your own, it starts on "Install this folder as it is".

For a website, it starts on "Run it here, without installing". If the repo is set up to publish somewhere, the menu says so and offers to open the address. The files can't show whether the site is really online.

## Backends

Some apps don't work alone. `pfi` looks for that and tells you in the menu, `pfi detect` and `pfi plan`:

| What it finds | What it does |
| :--- | :--- |
| A database package, such as for SQL Server or PostgreSQL | Tells you the database has to be running |
| Pages that get their data from another local server | Names the address, and the folder in the repo that looks like it |
| Pages that ask `/api` for data when nothing in the repo answers | Warns that parts of the site won't work |
| An online service such as Supabase or Firebase | Tells you it needs the internet and that project's keys |
| `/api` answered by Vite's own dev server | Starts the dev server instead of a build, which would leave the backend out |
| An `.env.example` with no `.env` | Tells you there are settings to fill in |

These are clues from the files, not a guarantee. It doesn't start a second server or a database for you.

## Installing

| Step | What happens |
| :--- | :--- |
| Find main | Finds the folder or Git worktree that has the main branch checked out. If there isn't one, it stops. |
| Pull | Updates main, by fast-forward only. If main has diverged, or your edits are in the way, it stops. If the remote can't be reached, it builds what is there. |
| Allow | The first time, shows the commands and asks. |
| Packages | Installs the packages the repo needs, if they are missing or out of date. |
| Build | Runs the build, if there is one. |
| Wait | If the app is open, waits for you to close it. |
| Install | Depends on the [recipe](recipes.md): runs the installer, adds a Start menu entry, or sends the app to your phone. |

`pfi --here` skips the first two steps and builds the folder as it is, on any branch, including uncommitted edits.

`pfi plan` shows the exact commands without running any.

If a build fails, the message says where the full log is.

## Your apps

`pfi list` shows the apps you installed with `pfi`, the latest first. Choosing one opens its menu, where you can reinstall it or see its past installs. Running `pfi` in your home folder, or anywhere that isn't a repo, opens the same list.

The number of new commits compares the installed commit with the main branch, here and on the remote. `pfi` asks each repo's remote when you open the list, and changes no files.

A name works in place of the folder: `pfi install excalidraw`. It can be the app's name, its folder's name, or the start of the app's name if only one app fits.

`pfi` writes a line to `.perfect-install/history.jsonl` in your user folder each time an install ends, and each time you uninstall an app. The file stays on your PC, and you can delete it. An install that stopped before running anything isn't in it.

## Where an app lives

Node and Python apps run from the repo's folder. If that folder is in Downloads or a temporary folder, `pfi` offers to copy it to `Apps` in your user folder and install it from there. The original stays, and installed packages aren't copied, since they are installed again. Without a terminal, use `--keep`.

Desktop apps choose their own folder, so this doesn't apply to them.

## Uninstalling

`pfi uninstall`, or **Uninstall it** in the menu, undoes an install:

- **Node and Python apps:** removes the Start menu entry and its icon.
- **Desktop apps:** runs the app's own uninstaller. If the app was installed for everyone, Windows asks for permission.
- **Android apps:** uninstall them on the phone.

It keeps the repo folder, and it doesn't ask a desktop app's uninstaller to delete the app's data. It won't uninstall an open app, or one that was installed from another folder.

## Notifications

An install ends with one Windows notification that names the app: installed, not installed and why, or waiting for your OK. A failed build has a button that opens the log. Success and failure have different sounds, and failures stay up longer. Stopping an install yourself sends nothing, and `--no-ping` turns them off.

The first notification adds `perfect-install` to the senders Windows knows, under `HKCU\Software\Classes\AppUserModelId`, so you can silence it on its own in Windows' settings.

## Safety

- It never closes an app, and never installs over one that is open.
- It never merges, rebases or discards your work.
- Building runs the repo's code, and so does its installer. `pfi` asks once per repo, and again if the repo's remote, or the command that builds or starts it, changes. Your answers are kept in `~/.perfect-install/allowed.json`.
- Allowing a repo means trusting it. It isn't a sandbox, and later code changes in that repo build without asking.
- A repo made with `pfi init --portable` carries its own copy of `pfi`. That copy asks the same questions, but it is still code from that repo, so only double-click `install.cmd` in a repo you trust.
- `pfi` doesn't install programs such as Node, Python or Rust. It tells you what's missing and where to get it.

## Updating pfi

In a terminal, `pfi` asks its own repo for its newest release at most once a day. It does this in the background, so nothing waits on it, and it names a newer release when the command ends. The answer is kept in `.perfect-install/update.json` in your user folder. Set `PFI_NO_UPDATE_CHECK=1` or `NO_UPDATE_NOTIFIER=1` to turn it off. It is always off with `--plain`, `--json` and in CI.

`pfi update` installs `pfi` again from its own folder: it pulls the newest code and keeps the `pfi` command pointing at it. A copy that came inside another repo, from `pfi init --portable`, isn't a clone of its own, so it never checks and can't update itself. That repo's owner updates it by running `pfi init --portable` again.
