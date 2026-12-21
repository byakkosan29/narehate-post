# `tools/factory/check.py`

Source: [tools/factory/check.py](../../../../tools/factory/check.py) · Map of all files: [README.md](../../README.md)

**What it is:** The gate script. Plain Python, no dependencies, read only. Three checks: SECRET (passwords, tokens, keys typed in code; prints file and line, never the value), SYNTAX (js, json, py, php must parse), LINEEND (mixed CRLF and LF, or a change that rewrote almost a whole file). Exit 0 = green, 1 = red.

**Where it fits:** Run by `.github/workflows/gate.yml`. Run it yourself before a pull request: `python3 tools/factory/check.py . --base origin/main`.

**Works with:**
- `.github/workflows/gate.yml`

**Careful:** Each rule came from a real mistake. Add rules, do not remove them.
