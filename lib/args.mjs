import { EXIT } from './codes.mjs';

export const HELP = `pfi: build an app from its repo and install it.

Commands
  pfi               open a menu for this repo, or your apps when you aren't in one
                    (without a terminal: same as install)
  pfi install       pull main, build, install
  pfi try           run this folder's app without installing it
  pfi uninstall     remove the installed app; keeps this folder and the app's data
  pfi list          show the apps pfi installed, and which have new commits
  pfi history       show past installs of this repo's app, or of every app
  pfi run           start an app that runs from its repo
  pfi detect        show what the repo is, and why
  pfi plan          show every command an install would run, without running any
  pfi init          set the repo up: add install files and .perfect-install.json
  pfi status        show the version, last build, and whether the app is running
  pfi update        get the newest pfi: pulls its own folder and installs it again

  Install, try, plan, status, uninstall and history also take the name of an app
  you installed before, from any folder: pfi install "My App"
  Install, try and plan also take a GitHub address: pfi install owner/repo

  pfi says when a newer pfi is out, at most once a day, and only in a terminal.
  PFI_NO_UPDATE_CHECK=1 or NO_UPDATE_NOTIFIER=1 turns that off.

Options
  --repo <dir>      the repo to use (default: current folder)
  --here            use this checkout as it is: no pull, no switch to main
  --no-build        install the last build (same as --skip)
  --yes             allow this repo to build here, without asking
  --confirm         ask before installing (needs a terminal)
  --wait [secs]     without a terminal, wait for an open app to close (no number: forever)
  --keep            copy the repo to your Apps folder first, and install from there
  --replace         replace an app that was installed from another folder
  --window          open a website or server's page in a window of its own
  --browser         open it in the browser, with a terminal window for the server
  --path <folder>   the app to use, when the repo has several
  --portable        let init copy pfi into the repo, so others don't need to install it
  --recipe <id>     choose a recipe instead of detecting one
  --force           let init replace files that already exist
  --json, --plain   print JSON lines or plain lines
  --tui             use the terminal display
  --verbose         include build output with --json or --plain
  --no-ping         no notification or sound
  -h, --help        show this help

Exit codes
  0 installed           5 build failed          10 app is open
  1 unexpected error    6 no build to install   11 stopped by you
  2 bad options         7 app didn't change
  3 repo not recognized 8 recipe can't install yet
  4 main isn't ready    9 more than one app     12 repo not allowed yet
                                                13 something needed is missing
                                                14 repo couldn't be downloaded
                                                15 installed from another folder`;

export function parseArgs(argv) {
  const o = { repo: process.cwd(), build: true, confirm: false, here: false, status: false,
    wait: null, mode: null, cmd: null, name: null, elsewhere: false, recipe: null, path: null, portable: false, keep: false, force: false, yes: false, replace: false, window: null, verbose: false, ping: true, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--repo') { o.repo = argv[++i]; o.elsewhere = true; }
    else if (a === '--no-build' || a === '--skip') o.build = false;
    else if (a === '--confirm') o.confirm = true;
    else if (a === '--path') o.path = argv[++i];
    else if (a === '--portable') o.portable = true;
    else if (a === '--keep') o.keep = true;
    else if (a === '--yes') o.yes = true;
    else if (a === '--replace') o.replace = true;
    else if (a === '--window') o.window = true;
    else if (a === '--browser') o.window = false;
    else if (a === '--here') o.here = true;
    else if (a === '--status') o.status = true;
    else if (a === '--wait') {
      const n = argv[i + 1];
      if (n && /^\d+$/.test(n)) { o.wait = Number(n); i++; } else o.wait = Infinity;
    }
    else if (a === '--recipe') o.recipe = argv[++i];
    else if (a === '--force') o.force = true;
    else if (a === '--json') o.mode = 'json';
    else if (a === '--plain') o.mode = 'plain';
    else if (a === '--tui') o.mode = 'tui';
    else if (a === '--verbose') o.verbose = true;
    else if (a === '--no-ping') o.ping = false;
    else if (['install', 'detect', 'plan', 'init', 'status', 'run', 'try', 'uninstall', 'list', 'history', 'update'].includes(a) && !o.cmd) { o.cmd = a; if (a === 'status') o.status = true; }
    else if (a === '-h' || a === '--help') o.help = true;
    else if (!a.startsWith('-') && !o.name && ['install', 'try', 'plan', 'status', 'uninstall', 'history'].includes(o.cmd)) o.name = a;
    else return { error: `Unknown option: ${a}` };
  }
  if (o.name && o.elsewhere) return { error: 'Use --repo or the name of an app, not both.' };
  if (!o.repo) return { error: '--repo needs a folder.' };
  if (process.env.PFI_NO_PING) o.ping = false;
  const tty = process.stdout.isTTY && process.stdin.isTTY;
  if (!o.mode) o.mode = tty ? 'tui' : 'plain';
  if (o.mode === 'tui' && !tty) return { error: '--tui needs a terminal. Use --plain or --json.' };
  if (o.cmd === 'try') o.here = true;
  o.interactive = o.mode === 'tui';
  // Saying what to do skips the menu.
  if (!o.cmd) o.cmd = o.interactive && !o.status && !o.here && o.build && !o.confirm && o.wait === null && !o.yes && !o.keep ? 'menu' : 'install';
  if (['detect', 'plan', 'init', 'run', 'uninstall', 'list', 'history'].includes(o.cmd)) return { opts: o };
  if (o.keep && o.cmd !== 'install') return { error: '--keep only goes with install.' };
  if (o.confirm && !o.interactive) return { error: '--confirm needs a terminal.', code: EXIT.usage };
  return { opts: o };
}
