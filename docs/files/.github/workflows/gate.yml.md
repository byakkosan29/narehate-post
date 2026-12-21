# `.github/workflows/gate.yml`

Source: [.github/workflows/gate.yml](../../../../.github/workflows/gate.yml) · Map of all files: [README.md](../../README.md)

**What it is:** The GitHub Actions workflow named `gate`. It runs `tools/factory/check.py` on every pull request (comparing against the base branch) and on every push to `main`.

**Where it fits:** Repo safety net. It does not build or deploy anything; Cloudflare Pages deploys on its own.

**Works with:**
- `tools/factory/check.py` (the script it runs)

**Careful:** A red `gate` means do not merge. Fix the cause; never weaken the check to make it green.
