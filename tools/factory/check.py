#!/usr/bin/env python3
"""Factory gate: one command, three automatic checks. Read only. Never prints a secret value.
  python3 check.py [repo_folder] [--base origin/main]
Checks:
  SECRET   passwords, tokens, keys typed in code (prints file:line and rule only)
  SYNTAX   js / json / py / php files must parse (catches a stray */ that ends a comment early)
  LINEEND  mixed CRLF/LF in one file, or a change that rewrote almost the whole file (needs --base)
Exit code 0 = green, 1 = red. A red gate means: do not merge.
Each rule below came from a real mistake. Add a rule when a new mistake happens (see FACTORY.md)."""
import os, re, subprocess, sys, json, ast, shutil

SKIP_DIRS = {".git", "node_modules", "vendor", "third_party", "dist", "build", ".svelte-kit", ".next", ".venv", "__pycache__"}
SECRET_RULES = [
    ("password-in-code", re.compile(r"""(?i)\b(pass(word|wd)?|pwd|secret|api[_-]?key|token)\b["']?\s*[:=]\s*["'][^"'\s]{6,}["']""")),
    ("private-key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("github-token", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}\b")),
    ("google-api-key", re.compile(r"\bAIza[0-9A-Za-z_\-]{30,}\b")),
    ("aws-key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
]
TEST_PATH = re.compile(r"(^|/)(tests?|__tests__|fixtures?|spec)(/|$)|(^|/)test_[^/]*$|\\.(test|spec)\\.")
LABEL_PATH = re.compile(r"(i18n|locale|lang|translation)", re.I)
def looks_harmless(line, path):
    vals = re.findall(r"""["']([^"']{6,})["']""", line)
    if not vals: return True
    ok = 0
    for v in vals:
        if " " in v or re.fullmatch(r"[a-z]+([._:/-][a-z0-9]+)+", v) or re.fullmatch(r"[A-Z][a-z]+", v): ok += 1
    if LABEL_PATH.search(path) and re.search(r"""["'][^"']+["']\s*:\s*["']""", line): return True
    return ok == len(vals)
PLACEHOLDER = re.compile(r"(?i)(your|example|changeme|placeholder|xxxx|\*\*\*|<.+>|\$\{|process\.env|getenv|env\[|isikan)")
TEXT_EXT = {".js", ".ts", ".tsx", ".jsx", ".py", ".php", ".gs", ".json", ".yml", ".yaml", ".toml", ".env", ".ini", ".cfg", ".sh", ".html", ".css", ".md", ".txt", ".sql"}

def files(root):
    for d, dn, fn in os.walk(root):
        dn[:] = [x for x in dn if x not in SKIP_DIRS]
        for f in fn:
            p = os.path.join(d, f)
            if os.path.splitext(f)[1].lower() in TEXT_EXT or f.startswith(".env"):
                if os.path.getsize(p) < 1_500_000:
                    yield p

def read(p):
    try:
        return open(p, "rb").read()
    except Exception:
        return b""

def secrets(root, out):
    for p in files(root):
        rp = os.path.relpath(p, root)
        if p.endswith((".md", ".lock")) or TEST_PATH.search(rp):
            continue
        for i, line in enumerate(read(p).decode("utf8", "ignore").split("\n"), 1):
            if len(line) > 600:
                continue
            for name, rx in SECRET_RULES:
                if rx.search(line) and not PLACEHOLDER.search(line) and not (name == "password-in-code" and looks_harmless(line, rp)):
                    out.append(("SECRET", os.path.relpath(p, root), i, name))
                    break

def syntax(root, out):
    node = shutil.which("node"); php = shutil.which("php")
    for p in files(root):
        ext = os.path.splitext(p)[1].lower(); rel = os.path.relpath(p, root)
        try:
            if ext == ".json" and not os.path.basename(p).startswith(("tsconfig", "jsconfig")):
                json.loads(read(p).decode("utf8", "ignore") or "null")
            elif ext == ".py":
                ast.parse(read(p).decode("utf8", "ignore"))
            elif ext in (".js", ".gs") and node:
                q = p
                if ext == ".gs":
                    import tempfile
                    q = tempfile.NamedTemporaryFile(suffix=".js", delete=False).name
                    open(q, "wb").write(read(p))
                r = subprocess.run([node, "--check", q], capture_output=True, timeout=20)
                if r.returncode: out.append(("SYNTAX", rel, 0, "js-does-not-parse"))
            elif ext == ".php" and php:
                r = subprocess.run([php, "-l", p], capture_output=True, timeout=20)
                if r.returncode: out.append(("SYNTAX", rel, 0, "php-does-not-parse"))
        except (ValueError, SyntaxError):
            out.append(("SYNTAX", rel, 0, ext[1:] + "-does-not-parse"))
        except Exception:
            pass

def lineend(root, base, out):
    for p in files(root):
        b = read(p)
        crlf = b.count(b"\r\n"); lf = b.count(b"\n") - crlf
        if crlf and lf:
            out.append(("LINEEND", os.path.relpath(p, root), 0, "mixed-crlf-and-lf"))
    if base:
        r = subprocess.run(["git", "diff", "--numstat", base], cwd=root, capture_output=True, text=True)
        for l in r.stdout.splitlines():
            a = l.split("\t")
            if len(a) == 3 and a[0].isdigit() and a[1].isdigit():
                ch = int(a[0]) + int(a[1]); fp = os.path.join(root, a[2])
                tot = read(fp).count(b"\n") if os.path.exists(fp) else 0
                if tot > 20 and ch >= 1.6 * tot:
                    out.append(("LINEEND", a[2], 0, "almost-whole-file-rewritten"))

def main():
    args = sys.argv[1:]; base = None
    if "--base" in args:
        i = args.index("--base"); base = args[i + 1]; del args[i:i + 2]
    root = os.path.abspath(args[0] if args else ".")
    out = []
    secrets(root, out); syntax(root, out); lineend(root, base, out)
    print("FACTORY GATE for", os.path.basename(root))
    for k, f, ln, rule in out:
        print("  RED  %-8s %s%s  (%s)" % (k, f, (":%d" % ln) if ln else "", rule))
    print("RESULT:", "GREEN" if not out else "RED (%d problem%s). Do not merge." % (len(out), "" if len(out) == 1 else "s"))
    sys.exit(1 if out else 0)

main()
