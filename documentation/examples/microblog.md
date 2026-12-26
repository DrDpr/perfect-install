# Microblog

[miguelgrinberg/microblog](https://github.com/miguelgrinberg/microblog), the app from a well-known Flask tutorial. Run on 2026-12-24 with Python 3.13.

```
> pfi install --yes --plain
step locate ok: ...\microblog (python)
step pull ok: a975ef6 Update README file
step allow ok: allowed from now on
step packages fail: failed
...
  | ERROR: Failed to build 'psycopg2-binary' when getting requirements to build wheel
result failed code=5: The packages couldn't be installed; nothing was installed. psycopg2-binary couldn't be built for Python 3.13. This repo probably expects an older Python. Install Python 3.12 from https://python.org, run "py -3.12 -m venv --clear .venv" in ...\microblog, then try again. Full log: ...
```

**Worth knowing:** the repo asks for exact package versions from before Python 3.13. `pfi` doesn't change them; it stops, installs nothing, and says what to try.
