# perfect-install

![perfect-install installs an app from its repo with one command. It works out the build steps for you, updates the app when you run it again, and uses no agent and no tokens.](documentation/images/top.png)

Installs an app from its repo, so you don't need to know the build steps or ask an agent to do it.

Run `pfi` in the repo's folder. It works out what the project is, gets the latest version, builds it and installs it.

`pfi` installs Tauri, Node, Python and Android apps, and Node command-line tools. This is an early version.

If you build with coding agents, `pfi` can install each project's newest version without using any tokens. [Set it up for your projects](#use-it-with-your-own-projects). It's MIT licensed, so your agent can also teach it new kinds of apps.

## What you need

- Windows
- [Node](https://nodejs.org) 18 or later
- [Git](https://git-scm.com)
- Whatever the app itself needs, such as Rust for a Tauri app. If something is missing, `pfi` tells you before it builds.

## Set up pfi

1. Download it and go to its folder:

   ```
   git clone https://github.com/DrDpr/perfect-install
   cd perfect-install
   ```

2. Run `npm link`. This adds the `pfi` command.
3. Run `pfi install`, then press Enter to allow it. This adds `pfi` to the Start menu and to your list of apps.

To check that it worked, open a new terminal and run `pfi list`. You should see perfect-install in the list.

## Install your first app

This installs a small blog from GitHub.

1. Run `pfi install 11ty/eleventy-base-blog`. It downloads the repo to the `Apps` folder in your user folder.
2. Choose whether the app opens in its own window or in your browser.
3. Read the commands it shows. They run code from the repo, so only continue if you trust it. For Excalidraw, they look like this:

   ![pfi listing the commands Excalidraw would run, before asking](documentation/images/allow.png)

4. Press Enter to allow them.

When it's done, the last line says the app is installed, and you can open it from the Start menu. To remove it, run `pfi uninstall eleventy-base-blog`.

![The pfi display after installing Excalidraw](documentation/images/installed.png)

*A finished install of Excalidraw. Each line is one of the [steps of an install](#what-happens-during-an-install).*

## Use it with your own projects

![Your agent builds it, you merge it, pfi installs it and you use it. When you want a change, the loop starts again. pfi list shows which projects have new commits.](documentation/images/projects.png)

Once a project is set up, `pfi` installs its newest version whenever you ask. It doesn't use an agent or any tokens, so you can still install what your agents built after you hit a usage limit.

1. Run `pfi install` once in each project's folder.
2. After you merge an agent's work into the main branch, run `pfi list`.
3. Choose an app that has new commits, then choose **Get the latest main and install it**.

![The pfi menu in the Excalidraw repo](documentation/images/menu.png)

*The menu in the Excalidraw repo, with two new commits ready to install. Its main branch is called master.*

`pfi` remembers every app it installs, so you can reinstall any of them from that list, without finding its folder first. `pfi` is in the list too, because it installs itself the same way.

To test an agent's branch before you merge it, check it out and run `pfi --here`.

Your agent can use `pfi` too, so it doesn't have to work out the build each session. Add this to the project's `AGENTS.md` or `CLAUDE.md`:

> Use `pfi` to install this repo. Run `pfi plan` first and show me what it would do, then `pfi install --yes --plain` once I agree.

## What happens during an install

| Step | What `pfi` does |
| :--- | :--- |
| Find main | Finds the repo's main branch, which holds the project's finished work. |
| Pull | Gets the newest commits. |
| Allow | Shows you the commands and waits for your OK. It asks once for each repo, and again if the commands change. |
| Packages | Installs the packages the repo needs. |
| Build | Builds the app. If the build fails, `pfi` stops and installs nothing. |
| App closed | Waits for you to close the app if it's open. `pfi` never closes it for you. |
| Install | Installs the new build. |

## Commands

| You want to | Run |
| :--- | :--- |
| Install the app in this folder, or update it | `pfi install` |
| Install this folder as it is, without getting new commits | `pfi --here` |
| Install a repo from GitHub | `pfi install owner/repo` |
| Update an app from any folder | `pfi install excalidraw` |
| See your apps, and which have new commits | `pfi list` |
| See every past install, and how it went | `pfi history` |
| Open a web app in its own window | `pfi install --window` |
| Try an app without installing it | `pfi try` |
| See every command without running any | `pfi plan` |
| Let people install your repo with a double-click | `pfi init --portable` |
| Remove an app | `pfi uninstall` |
| Get the newest `pfi` | `pfi update` |

`pfi --help` lists the rest.

## When something goes wrong

**`pfi` doesn't know my kind of app.** Your agent can add it. Open the agent in the `perfect-install` folder you downloaded, and send it this:

> Read `documentation/recipes.md`. Add support for the kind of app in `<path to your repo>`, with a test, and run `npm test`.

If your change would help others, send a pull request with a test and an [example](documentation/examples/README.md#add-one).

**`pfi` can't tell how my app starts.** Put the command that starts it in [`.perfect-install.json`](documentation/configuration.md).

**The build failed.** The last line says where the full log is. You can give that file to your agent.

**I have unsaved changes.** If they're in the way of the new commits, `pfi` stops and leaves them alone. To install them, run `pfi --here`.

**PowerShell says running scripts is disabled.** Use `npm.cmd` and `pfi.cmd` instead of `npm` and `pfi`.

**Can I delete the repo after installing?** Only for Tauri and Android apps. Everything else runs from the repo's folder.

**Does it work with my phone?** Android support is new and hasn't been tried on a real phone yet.

## Repos to try

All of these were installed and opened with `pfi`, and each page shows what it printed.

| Repo | What you get | You also need |
| :--- | :--- | :--- |
| [Excalidraw](documentation/examples/excalidraw.md) | A whiteboard for sketches and diagrams | pnpm, a package manager for Node |
| [flying-squid](documentation/examples/flying-squid.md) | Your own Minecraft server, written in Node | One setting, shown on its page |
| [Pokémon Showdown](documentation/examples/pokemon-showdown.md) | A battle simulator server | One setting, shown on its page |
| [SillyTavern](documentation/examples/sillytavern.md) | A chat front end for AI models | Nothing |
| [Uptime Kuma](documentation/examples/uptime-kuma.md) | A dashboard that watches your sites and servers | Nothing |

## Documentation

- [How it works](documentation/how-it-works.md): each step in detail, and the safety rules
- [Configuration](documentation/configuration.md): `pfi init` and `.perfect-install.json`
- [Recipes](documentation/recipes.md): the kinds of apps it can install, and how to add more
- [Scripts and agents](documentation/scripts-and-agents.md): JSON output and exit codes, the numbers that say how an install went
- [Changelog](CHANGELOG.md): what's in each version

## License

[MIT](LICENSE)
