# Pokémon Showdown

[smogon/pokemon-showdown](https://github.com/smogon/pokemon-showdown), a battle simulator server. Run on 2026-12-24.

The repo describes itself as a command, so say how it starts in `.perfect-install.json`:

```json
{ "start": "node pokemon-showdown start" }
```

Then:

```
> pfi detect
Command-line tool (Node.js)
  package.json:48  adds a command
  pfi can install this.

Works with
  package.json:9  Can use MySQL, but can also keep its data in a file (SQLite), so it may run without.

Needs
  Node.js >=22.18.0: you have 26.14.0

> pfi install --yes --plain
step locate ok: ...\pokemon-showdown (node-web)
step pull ok: 482fd0b Databases: Allow passing in a pool to PGDatabase
step allow ok: allowed from now on
step packages ok: 14s
step build ok: 3s
...
step install ok: ...\pokemon-showdown.lnk
result ok code=0: pokemon-showdown 0.11.11 is installed. Open it from the Start menu.
```

Opening it starts the server on port 8000 and opens its page. It ran without MySQL.

**Worth knowing:** anyone on your network may be able to reach it, because the server listens on every address by default.
