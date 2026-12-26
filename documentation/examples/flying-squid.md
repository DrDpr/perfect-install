# flying-squid

[PrismarineJS/flying-squid](https://github.com/PrismarineJS/flying-squid), a Minecraft server written in Node. Run on 2026-12-24.

The repo describes itself as a command, so on its own `pfi` would only add that command to your terminals:

```
> pfi detect
Command-line tool (Node.js)
  package.json:13  adds a command
  pfi can install this.
```

To open the server from the Start menu instead, say how it starts, in `.perfect-install.json`:

```json
{ "start": "node app.js" }
```

Then:

```
> pfi install --yes --plain
step locate ok: ...\flying-squid (node-web)
step pull ok: fa02279 Release 1.12.0 (#706)
...
step packages ok: 39s
step build skip: nothing to build
...
step install ok: ...\flying-squid.lnk
result ok code=0: flying-squid 1.12.0 is installed. Open it from the Start menu.
```

Opening it starts the server for Minecraft 1.21.4 on port 25565. It answered a status request the way the game's server list sends one; nobody has joined with the game itself.

**Worth knowing:** `start` works for any Node command that keeps running, such as a bot or a game server.
