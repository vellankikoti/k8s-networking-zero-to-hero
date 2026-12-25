#!/usr/bin/env bash
# End-to-end test for the course modules: runs every Linux command block of each
# module's README, in order, each in a FRESH shell (like a learner pasting it
# into a terminal). Run it on a cluster built by Module 00.
#
#   ./scripts/test-modules.sh 01 02 03       these modules, in this order
#   ./scripts/test-modules.sh all            01 → 15
#   ./scripts/test-modules.sh big-picture    the 45-minute tour
#   KEEP_GOING=1 ./scripts/test-modules.sh all   don't stop at the first failure: list them all
#   BLOCK_TIMEOUT=90 ...                     per-block time limit (default 900 s)
#   PAUSE=2 ...                              seconds between blocks (default 2: a human reads before pasting the next one)
#
# How blocks run (defaults):
#   * bash -e (stops at the first failing command), stdin from /dev/null, 900 s limit
#   * from the repository root; background jobs (cmd &) keep running, as in a terminal
#   * skipped automatically: macOS blocks (after "**macOS:**") and `brew install`
#
# A README can steer the runner with an HTML comment right above a ```bash block
# (invisible on GitHub and on the website):
#   <!-- test: skip <why> -->          never run this block
#   <!-- test: timeout 20 -->          watch for 20 s then stop, like pressing Ctrl-C (success)
#   <!-- test: container netlab -->    run inside the running container "netlab" (docker exec)
#   <!-- test: instead <command> -->   run <command> instead (e.g. a detached version of `docker run -it`)
#   <!-- test: cwd <dir> -->           run from <dir> (relative to the repo), when the README says "run these from <dir>"
#   <!-- test: fails -->               this block is SUPPOSED to fail (it demonstrates an error): pass if it does
#
# Unusual host? SANDBOX_SED=/path/file.sed applies extra sed edits to every block. Leave unset normally.
set -uo pipefail

cd "$(dirname "$0")/.."
REPO=$(pwd)
WORK=$(mktemp -d)
cleanup() { pkill -f "kubectl .*port-forward" 2>/dev/null; pkill -f "cilium hubble port-forward" 2>/dev/null; rm -rf "$WORK"; }
trap cleanup EXIT

MODULES=("$@")
if [ ${#MODULES[@]} -eq 0 ]; then echo "usage: $0 <module numbers...> | all"; exit 2; fi
if [ "${MODULES[0]}" = all ]; then MODULES=(01 02 03 04 05 06 07 08 09 10 11 12 13 14 15); fi

FAILED=(); EMPTY=()
for M in "${MODULES[@]}"; do
  if [ -d "$M" ]; then DIR=$M; else DIR=$(ls -d "${M}"-*/ 2>/dev/null | head -1); DIR=${DIR%/}; fi
  [ -f "$DIR/README.md" ] || { echo "no module $M"; FAILED+=("$M: no such module"); continue; }
  rm -rf "$WORK/$M"; mkdir -p "$WORK/$M"
  python3 - "$DIR/README.md" "$WORK/$M" <<'PY'
import re, sys, json
readme, out = sys.argv[1], sys.argv[2]
lines = open(readme).read().split("\n")
n, i = 0, 0
while i < len(lines):
    if lines[i].strip() == "```bash":
        ind = len(lines[i]) - len(lines[i].lstrip())
        j = i + 1
        while lines[j].strip() != "```":
            j += 1
        body = "\n".join(l[ind:] for l in lines[i + 1:j])
        # look back (max 6 lines, stop at the previous code fence) for a label and a directive
        meta, label = {}, ""
        for k in range(i - 1, max(-1, i - 7), -1):
            t = lines[k].strip()
            if t.startswith("```"):
                break
            m = re.match(r"<!--\s*test:\s*(\w+)\s*(.*?)\s*-->", t)
            if m and m.group(1) not in meta:
                meta[m.group(1)] = m.group(2)
            if t and not label and not t.startswith("<!--"):
                label = t
        if label == "**macOS:**" or "brew install" in body:
            meta.setdefault("skip", "macOS")
        # `cmd; echo "exit=$?"` shows a learner cmd's exit code even when cmd fails on
        # purpose. Under bash -e a failing cmd would end the block before the echo, so
        # run it as an if-condition: same output, the block keeps going.
        body = re.sub(r'^(\s*)(\S.*?)\s*;\s*(echo\s+"[^"]*\$\?[^"]*")\s*(#.*)?$',
                      lambda m: f"{m.group(1)}if {m.group(2)}; then {m.group(3)}; else {m.group(3)}; fi {m.group(4) or ''}",
                      body, flags=re.M)
        n += 1
        open(f"{out}/{n:03d}.sh", "w").write(body + "\n")
        json.dump({"line": i + 1, **meta}, open(f"{out}/{n:03d}.json", "w"))
        i = j
    i += 1
print(n)
PY
  echo ""
  echo "████ Module $M ($DIR): $(ls "$WORK/$M"/*.sh 2>/dev/null | wc -l) blocks"
  for f in "$WORK/$M"/*.sh; do
    [ -e "$f" ] || continue
    meta="${f%.sh}.json"
    get() { python3 -c "import json,sys; print(json.load(open('$meta')).get('$1',''))"; }
    line=$(get line); skip=$(get skip); tmo=$(get timeout); ctr=$(get container); instead=$(get instead); cwd=$(get cwd)
    expectfail=$(python3 -c "import json,sys; print(1 if 'fails' in json.load(open('$meta')) else '')")
    title="$(grep -v '^\s*#' "$f" | grep -v '^\s*$' | head -1 | cut -c1-80)"
    if [ -n "$skip" ] || python3 -c "import json,sys; sys.exit(0 if 'skip' in json.load(open('$meta')) else 1)"; then
      echo "  ⏭  line $line: skipped (${skip:-marked skip}): $title"; continue
    fi
    [ -n "$instead" ] && echo "$instead" > "$f"
    [ -n "${SANDBOX_SED:-}" ] && sed -i -f "$SANDBOX_SED" "$f"
    out="${f%.sh}.out"
    sleep "${PAUSE:-2}"
    limit=${tmo:-${BLOCK_TIMEOUT:-900}}
    if [ -n "$ctr" ]; then
      (cd "$REPO" && timeout "$limit" docker exec -i "$ctr" bash -e < "$f" > "$out" 2>&1); rc=$?
    else
      (cd "$REPO/${cwd:-.}" && timeout "$limit" bash -e "$f" < /dev/null > "$out" 2>&1); rc=$?
    fi
    if [ -n "$tmo" ] && [ $rc -eq 124 ]; then rc=0; fi
    if [ -n "$expectfail" ]; then if [ $rc -ne 0 ]; then rc=0; else rc=99; echo "(expected this block to fail, but it succeeded)" >> "$out"; fi; fi
    if [ $rc -eq 0 ] && [ ! -s "$out" ] && [ -z "$tmo" ]; then
      echo "  ⚠️  line $line: passed but printed NOTHING (check it isn't silently doing nothing): $title"
      EMPTY+=("$M line $line: $title")
    elif [ $rc -eq 0 ]; then
      echo "  ✅ line $line: $title"
    else
      echo "  ❌ line $line (exit $rc): $title"
      echo "     ┌─ block"; sed 's/^/     │ /' "$f"
      echo "     ├─ output (last 25 lines)"; tail -25 "$out" | sed 's/^/     │ /'
      echo "     └─"
      FAILED+=("$M line $line: $title")
      [ "${KEEP_GOING:-0}" = 1 ] || { echo ""; echo "❌ stopped at the first failure (KEEP_GOING=1 to continue)"; exit 1; }
    fi
  done
done

echo ""
if [ ${#EMPTY[@]} -gt 0 ]; then echo "⚠️  ${#EMPTY[@]} block(s) printed nothing (review them):"; printf '   - %s\n' "${EMPTY[@]}"; fi
if [ ${#FAILED[@]} -eq 0 ]; then
  echo "🎉 All blocks passed: modules ${MODULES[*]}"
else
  echo "❌ ${#FAILED[@]} failing block(s):"; printf '   - %s\n' "${FAILED[@]}"; exit 1
fi
