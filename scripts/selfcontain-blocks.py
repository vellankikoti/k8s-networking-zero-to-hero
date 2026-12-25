#!/usr/bin/env python3
"""Make every ```bash block of a README work on its own, in a fresh terminal.

For each block that USES a shell variable it doesn't SET itself (e.g. $POD_C), copy
in that variable's most recent definition from an earlier block of the same README:
exactly what the learner's terminal would have held if they had run every block in
one sitting. Definitions it copies may themselves need variables: those are pulled in
too, in order.

    python3 scripts/selfcontain-blocks.py 03-pod-to-pod/README.md [--check]

--check only reports (exit 1 if a block would change). Variables with no earlier
definition are reported so a human can decide.
"""
import re, sys

IGNORE = {"HOME", "USER", "PATH", "PWD", "SHELL", "ARCH_IGNORED", "KUBECONFIG", "EDITOR", "TERM"}
USE = re.compile(r"\$\{?([A-Z][A-Z0-9_]*)\}?")
DEF = re.compile(r"^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)=")


def statements(body):
    """Split a block into logical statements (joining backslash continuations)."""
    out, cur = [], []
    for line in body.split("\n"):
        cur.append(line)
        if not line.rstrip().endswith("\\"):
            out.append("\n".join(cur))
            cur = []
    if cur:
        out.append("\n".join(cur))
    return out


def defined_and_used(body):
    defined, used = set(), []
    local = set(re.findall(r"\bfor\s+([A-Z][A-Z0-9_]*)\s+in\b", body)) | set(re.findall(r"\bread\s+(?:-\w+\s+)*([A-Z][A-Z0-9_ ]*)", body))
    for st in statements(body):
        code = st.split("#", 1)[0] if not st.lstrip().startswith("#") else ""
        # uses on the right-hand side count before the definition on the left
        for v in USE.findall(code):
            if v not in defined and v not in IGNORE and v not in local and v not in used:
                used.append(v)
        m = DEF.match(st)
        if m:
            defined.add(m.group(1))
    # inside single-quoted strings (e.g. sh -c '...'), $X belongs to another shell: ignore
    single = " ".join(re.findall(r"'[^']*'", body))
    in_single = set(USE.findall(single)) - set(USE.findall(re.sub(r"'[^']*'", "", body)))
    return defined, [u for u in used if u not in in_single]


def process(path, check):
    text = open(path).read()
    lines = text.split("\n")
    known = {}            # VAR -> definition statement (most recent so far)
    changes, missing = [], []
    i = 0
    while i < len(lines):
        if lines[i].strip() == "```bash":
            ind = lines[i][: len(lines[i]) - len(lines[i].lstrip())]
            j = i + 1
            while lines[j].strip() != "```":
                j += 1
            body = "\n".join(l[len(ind):] for l in lines[i + 1 : j])
            defined, used = defined_and_used(body)
            prepend, seen = [], set()

            def need(v):
                if v in seen or v in defined:
                    return
                seen.add(v)
                if v not in known:
                    missing.append((i + 1, v))
                    return
                # the definition's own inputs first
                _, inner = defined_and_used(known[v])
                for w in inner:
                    need(w)
                prepend.append(known[v])

            for v in used:
                need(v)
            if prepend:
                # keep a block's leading comment lines (e.g. "# Terminal 1: ...") on top
                body_lines = body.split("\n")
                k = 0
                while k < len(body_lines) and body_lines[k].lstrip().startswith("#"):
                    k += 1
                new_body = "\n".join(body_lines[:k] + prepend + body_lines[k:])
                changes.append((i + 1, [p.split("=")[0].strip() for p in prepend]))
                new_lines = [(ind + l) if l else l for l in new_body.split("\n")]
                lines[i + 1 : j] = new_lines
                j = i + 1 + len(new_lines)
                body = new_body
            for st in statements(body):
                m = DEF.match(st)
                if m and not st.lstrip().startswith("#"):
                    known[m.group(1)] = st.strip().split("  #")[0].rstrip() if "\n" not in st else st.strip()
            i = j
        i += 1
    for ln, vs in changes:
        print(f"{path}:{ln}: {'would add' if check else 'added'} {', '.join(vs)}")
    for ln, v in missing:
        print(f"{path}:{ln}: ${v} is used but never defined earlier in this README  ← fix by hand")
    if not check and changes:
        open(path, "w").write("\n".join(lines))
    return bool(changes) or bool(missing)


if __name__ == "__main__":
    check = "--check" in sys.argv
    paths = [a for a in sys.argv[1:] if a != "--check"]
    bad = False
    for p in paths:
        bad |= process(p, check)
    sys.exit(1 if (check and bad) else 0)
