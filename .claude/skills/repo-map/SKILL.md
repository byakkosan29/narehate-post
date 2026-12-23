---
name: repo-map
description: Find where things are in this repo, and keep its file map up to date. Use at the start of any task in this repo before searching the code, when asked to map the files or folders, and again after adding, moving, renaming or deleting files.
---

# Repo map

**At the start of a task**
- If `.claude/MAP.md` exists, read it, then open only the files it points to.
- If not, run `python3 .claude/skills/repo-map/map.py` (on Windows: `python`). It prints the map and changes nothing.

**After adding, moving, renaming or deleting files**
1. Start every new code file with a short comment: `FILE NOTE`, then `What:` (one line) and, if needed, `Careful:` (what must not be broken).
2. If a file you changed now does something else, correct its note.
3. If `.claude/MAP.md` exists, run `python3 .claude/skills/repo-map/map.py --write` and commit the map with your change.

Tell the owner which files the map lists without a note. Do not add notes to unrelated files unless asked.
