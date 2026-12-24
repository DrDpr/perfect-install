# Uptime Kuma

[louislam/uptime-kuma](https://github.com/louislam/uptime-kuma), a monitoring dashboard. Run on 2026-12-24.

```
> pfi detect
Server (Express, Node.js)
  package.json:99  uses Express
  pfi can install this.

Works with
  package.json:127  Can use SQL Server, PostgreSQL, MySQL, MongoDB or Redis, but can also keep its data in a file (SQLite), so it may run without.
...
Needs
  Node.js >= 26.2.0: you have 26.14.0

> pfi install --yes --plain
step locate ok: ...\uptime-kuma (node-web)
step pull ok: 90ad84f chore: Translations Update from Weblate (#8433)
step allow ok: allowed from now on
step packages ok: 43s
step build ok: 7s
...
step install ok: ...\uptime-kuma.lnk
result ok code=0: uptime-kuma 3.0.0-beta.4 is installed. Open it from the Start menu.
```

**Worth knowing:** it lists five databases, but none is required. `pfi` says so instead of asking you to set one up.
