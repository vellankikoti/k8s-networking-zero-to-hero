#!/usr/bin/env bash
# End-to-end test for Module 00: runs every Linux command block of
# 00-setup/README.md, in order, each in a FRESH shell (exactly like a learner
# pasting it into a terminal), then checks the speed-run script too.
#
#   ./scripts/test-module-00.sh          learning path (README blocks), then the speed run
#   SKIP_FAST_PATH=1 ./scripts/...       learning path only
#
# It deletes any existing 'k8s-networking' cluster first. It installs the tools
# into /usr/local/bin (with sudo), like the README does. Use a throwaway VM or CI.
#
# Not run: macOS (brew) blocks, the docker-group steps (they need a new login
# session), `git clone` (you're already in the repo), `cilium connectivity test`
# (optional, ~10 min) and the README's own speed-run block (tested separately below).
#
# Unusual host? SANDBOX_SED=/path/to/file.sed applies extra sed edits to every
# README block before it runs (e.g. a different kind config), and
# SANDBOX_SED_SETUP=/path/to/file.sed does the same for setup-cluster.sh.
# Leave both unset normally.
set -uo pipefail

cd "$(dirname "$0")/.."
REPO=$(pwd)
WORK=$(mktemp -d)
trap 'pkill -f "port-forward .*hubble-ui" 2>/dev/null; rm -rf "$WORK"' EXIT

python3 - "$WORK" <<'PY'
import re, sys
work = sys.argv[1]
lines = open("00-setup/README.md").read().split("\n")
SKIP = ("brew install", "exec sudo -iu", "usermod -aG docker", "git clone",
        "cilium connectivity test", "./scripts/setup-cluster.sh")
blocks, i = [], 0
while i < len(lines):
    if lines[i].strip() == "```bash":
        ind = len(lines[i]) - len(lines[i].lstrip())
        j = i + 1
        while lines[j].strip() != "```":
            j += 1
        body = "\n".join(l[ind:] for l in lines[i + 1:j])
        label = next((lines[k] for k in range(i - 1, max(0, i - 4), -1) if lines[k].strip()), "")
        if label.strip() != "**macOS:**" and not any(s in body for s in SKIP):
            blocks.append((i + 1, body))
        i = j
    i += 1
# A block that ends a background job started by the previous one (`kill %1`)
# must run in the same shell, just as it would in one terminal.
merged = []
for ln, body in blocks:
    if body.lstrip().startswith("kill %1") and merged:
        merged[-1] = (merged[-1][0], merged[-1][1] + "\n" + body)
    else:
        merged.append((ln, body))
for n, (ln, body) in enumerate(merged, 1):
    open(f"{work}/{n:03d}_line{ln}.sh", "w").write(body + "\n")
print(f"{len(merged)} README blocks to run")
PY

kind delete cluster --name k8s-networking >/dev/null 2>&1 || true

fail() { echo ""; echo "❌ FAILED: $1"; echo "   Block (00-setup/README.md, from $2):"; sed 's/^/   | /' "$3"; exit 1; }

for f in "$WORK"/*.sh; do
  name=$(basename "$f" .sh); line=${name#*_}
  [ -n "${SANDBOX_SED:-}" ] && sed -i -f "$SANDBOX_SED" "$f"
  echo ""
  echo "━━━━ $name: $(grep -v '^#' "$f" | head -1 | cut -c1-90)"
  # -e: stop the block at its first failing command, like a careful learner would notice
  if ! (cd "$REPO" && timeout 900 bash -e "$f"); then
    fail "a README command block exited with an error" "$line" "$f"
  fi
  pkill -f "port-forward .*hubble-ui" 2>/dev/null || true
done

echo ""
echo "━━━━ checks: the cluster the README built"
kubectl wait --for=condition=Ready nodes --all --timeout=180s || fail "nodes not Ready" "end" /dev/null
[ "$(kubectl get nodes --no-headers | wc -l)" = 3 ] || fail "expected 3 nodes" "end" /dev/null
kubectl -n kube-system wait --for=condition=Ready pods --all --timeout=300s || fail "kube-system Pods not Ready" "end" /dev/null
[ -z "$(kubectl -n kube-system get pods -l k8s-app=kube-proxy -o name)" ] || fail "kube-proxy should not exist" "end" /dev/null
kubectl get ciliumloadbalancerippool kind-pool >/dev/null || fail "LoadBalancer pool missing" "end" /dev/null
echo "✅ learning path: every README block ran, cluster healthy"

if [ "${SKIP_FAST_PATH:-0}" != 1 ]; then
  echo ""
  echo "━━━━ speed run: cleanup-all.sh, then setup-cluster.sh"
  ./scripts/cleanup-all.sh
  SETUP=scripts/setup-cluster.sh
  if [ -n "${SANDBOX_SED_SETUP:-}" ]; then   # keep the copy inside scripts/: the script finds the repo from its own path
    SETUP=scripts/.setup-cluster.sandbox.sh; sed -f "$SANDBOX_SED_SETUP" scripts/setup-cluster.sh > "$SETUP"
    trap 'pkill -f "port-forward .*hubble-ui" 2>/dev/null; rm -rf "$WORK" "$REPO/scripts/.setup-cluster.sandbox.sh"' EXIT
  fi
  bash "$SETUP" || fail "setup-cluster.sh exited with an error" "scripts/setup-cluster.sh" /dev/null
  kubectl -n kube-system wait --for=condition=Ready pods --all --timeout=300s || fail "kube-system Pods not Ready after speed run" "end" /dev/null
  echo "   re-running it on an existing cluster must be harmless:"
  bash "$SETUP" || fail "setup-cluster.sh failed when the cluster already exists" "scripts/setup-cluster.sh" /dev/null
  echo "✅ speed run: healthy cluster, safe to re-run"
fi

echo ""
echo "🎉 Module 00 works end to end."
