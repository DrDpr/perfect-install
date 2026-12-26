// Exit codes: the contract for agents. 0 is the only "installed".
export const EXIT = {
  installed: 0,
  failed: 1,        // anything unexpected
  usage: 2,         // bad flags, or --confirm with no terminal
  noProject: 3,     // no recipe recognizes the repo
  mainNotReady: 4,  // main isn't checked out, has diverged, or edits block the pull
  buildFailed: 5,   // packages or the build failed, or it made no fresh installer
  noInstaller: 6,   // --no-build and nothing built yet
  notTaken: 7,      // installer ran but the app did not change
  notSupported: 8,  // recipe can detect but not install yet
  whichApp: 9,      // the repo holds more than one app
  appRunning: 10,   // app is open and was not (or not long enough) waited for; nothing installed
  notAllowed: 12,   // the user hasn't allowed this repo to build here
  missing: 13,      // a program or device the install needs isn't there
  noDownload: 14,   // the repo couldn't be downloaded from GitHub
  elsewhere: 15,    // installing would replace an app from another folder, and --replace wasn't passed
  stopped: 11,      // user pressed Esc / Ctrl+C; nothing installed
};
