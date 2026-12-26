<img src="assets/icon.svg" width="56" alt="">

# perfect-install

Installs an app from its repo, so you don't need to know the build steps or ask an agent to do it.

Run `pfi` in the repo's folder. It works out what the project is, gets the latest version, builds it and installs it.

![The pfi menu in the Excalidraw repo](documentation/images/menu.png)

This is an early version, for Windows only. It installs Tauri, Node, Python and Android apps, and Node command-line tools. Android hasn't been tried on a real phone yet. It's MIT licensed, so you and your coding agent can change it to fit.

## Install

Needs Node 18 or later and Git.

```
git clone https://github.com/DrDpr/perfect-install
cd perfect-install
npm link
```

`npm link` adds the `pfi` command. Run `pfi install` in the same folder to add it to the Start menu and your app list too. After that, `pfi install pfi` updates it.

## What you can do with it

| You want to | Run |
| :--- | :--- |
| Get the latest version of an app you build | `pfi install` |
| Try a pull request you've checked out | `pfi --here` |
| Install a repo from GitHub | `pfi install owner/repo` |
| Install a repo you've downloaded | `pfi` |
| See your installed apps and which have new commits | `pfi list` |
| Get an app's latest version from any folder | `pfi install excalidraw` |
| Open a web app in its own window | `pfi install --window` |
| Try an app without installing it | `pfi try` |
| See every command before it runs | `pfi plan` |
| Let people install your repo with a double-click | `pfi init --portable` |
| Remove an app | `pfi uninstall` |

`pfi --help` lists the rest.

## Repos to try

You might be curious about these. Each one is set up differently, and all of them were installed and opened with `pfi`.

| Repo | What you get | Setup |
| :--- | :--- | :--- |
| [Excalidraw](documentation/examples/excalidraw.md) | A whiteboard for sketches and diagrams | pnpm |
| [flying-squid](documentation/examples/flying-squid.md) | Your own Minecraft server, written in Node | One setting |
| [Pokémon Showdown](documentation/examples/pokemon-showdown.md) | A battle simulator server | One setting |
| [SillyTavern](documentation/examples/sillytavern.md) | A chat front end for AI models | None |
| [Uptime Kuma](documentation/examples/uptime-kuma.md) | A dashboard that watches your sites and servers | None |

Each page shows what `pfi` printed. The [examples list](documentation/examples/README.md) also has one that fails, and how to add your own.

![The pfi display after installing Excalidraw](documentation/images/installed.png)

## How it behaves

- Builds the code that's in the repo, then installs that build. It reuses an older build only if you ask.
- Shows the version and commit it's installing.
- Runs without an agent, so it doesn't use any tokens.
- Works the same for you and your agents. You see a live display; they get plain text and an exit code.
- Stops if the build fails, and installs nothing.
- Never closes a running app or installs over it. It waits for you to close it, or stops with an exit code when an agent runs it.

## Safety

Building a repo runs its code, so `pfi` shows you the commands and asks before the first build. Only allow repos you trust.

![pfi listing the commands Excalidraw would run, before asking](documentation/images/allow.png)

## Use it with your agent

With `pfi`, an agent doesn't have to work out the build each session. Paste this into Claude or another coding agent, in the repo you want installed:

> Use `pfi` to install this repo. Run `pfi plan` first and show me what it would do, then `pfi install --yes --plain` once I agree.

If `pfi` doesn't know your kind of app, have your agent teach it. Paste this in your copy of perfect-install:

> Read `documentation/recipes.md`. Add support for the kind of app in `<path to your repo>`, with a test, and run `npm test`.

The MIT license lets you change it, ship it with your own project, or use it at work, as long as the license notice stays in. If your change would help others, send a pull request with a test and an [example](documentation/examples/README.md#add-one).

## Documentation

- [How it works](documentation/how-it-works.md): how it recognizes a repo, each step, and the safety rules
- [Configuration](documentation/configuration.md): `pfi init` and `.perfect-install.json`
- [Recipes](documentation/recipes.md): what it can install, and how to add more
- [Scripts and agents](documentation/scripts-and-agents.md): JSON output and exit codes

To work on `pfi` itself, `npm test` uses a fake app and installs nothing, and `npm run demo` shows the terminal display.

## License

[MIT](LICENSE)
