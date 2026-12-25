#!/usr/bin/env bash
# Shortcut for Module 00, Step 1. It runs the same installs the README walks
# you through one tool at a time (with what each tool is for). If this is your
# first time, do Step 1 by hand instead: you'll know what's on your machine.
set -euo pipefail

USER="${USER:-$(id -un)}"   # some shells (containers, sudo, cron) don't set USER
OS=$(uname -s)
ARCH=$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/')

echo "🔍 Detected OS: ${OS} | Architecture: ${ARCH}"

if [ "${OS}" = "Darwin" ]; then
  if ! command -v brew >/dev/null 2>&1; then
    echo "❌ Homebrew is required on macOS. Install it from https://brew.sh and re-run."
    exit 1
  fi
  echo "🍺 Installing missing tools via Homebrew..."
  brew install kind kubectl helm cilium-cli hubble
  if ! command -v linkerd >/dev/null 2>&1; then
    echo "🔗 Installing Linkerd CLI (edge channel)..."
    curl --proto '=https' --tlsv1.2 -sSfL --retry 8 --retry-all-errors https://run.linkerd.io/install-edge | sh
    echo "   Add it to your PATH:  export PATH=\$HOME/.linkerd2/bin:\$PATH"
  fi
  echo "✅ macOS prerequisites installed. Make sure Docker Desktop (or OrbStack/Colima) is running."
  exit 0
fi

if [ "${OS}" != "Linux" ]; then
  echo "❌ Unsupported OS: ${OS}. Please install docker, kind, kubectl, helm, cilium, hubble and linkerd manually (on Windows, use WSL2)."
  exit 1
fi

ADDED_DOCKER_GROUP=false

# 1. Docker Engine
if ! command -v docker >/dev/null 2>&1; then
  echo "🐳 Installing Docker Engine..."
  curl -fsSL --retry 8 --retry-all-errors https://get.docker.com | sudo sh
  sudo systemctl enable --now docker
else
  echo "✅ docker already installed ($(docker --version))"
fi

if ! id -nG "$USER" | grep -qw docker; then
  echo "👤 Adding ${USER} to the docker group..."
  sudo usermod -aG docker "$USER"
  ADDED_DOCKER_GROUP=true
fi

# 2. Kind
if ! command -v kind >/dev/null 2>&1; then
  echo "📦 Installing kind..."
  curl --retry 8 --retry-all-errors -fsSLo /tmp/kind "https://kind.sigs.k8s.io/dl/v0.33.0/kind-linux-${ARCH}"
  chmod +x /tmp/kind
  sudo mv /tmp/kind /usr/local/bin/kind
else
  echo "✅ kind already installed ($(kind version))"
fi

# 3. kubectl
if ! command -v kubectl >/dev/null 2>&1; then
  echo "📦 Installing kubectl..."
  KUBECTL_VERSION=$(curl -fsSL --retry 8 --retry-all-errors https://dl.k8s.io/release/stable.txt)
  curl --retry 8 --retry-all-errors -fsSLo /tmp/kubectl "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/${ARCH}/kubectl"
  chmod +x /tmp/kubectl
  sudo mv /tmp/kubectl /usr/local/bin/kubectl
else
  echo "✅ kubectl already installed ($(kubectl version --client --short 2>/dev/null || kubectl version --client | head -n1))"
fi

# 4. Helm
if ! command -v helm >/dev/null 2>&1; then
  echo "📦 Installing Helm..."
  curl -fsSL --retry 8 --retry-all-errors https://raw.githubusercontent.com/helm/helm/main/scripts/get-helm-4 | bash
else
  echo "✅ helm already installed ($(helm version --short))"
fi

# 5. Cilium CLI
if ! command -v cilium >/dev/null 2>&1; then
  echo "🐝 Installing Cilium CLI..."
  CILIUM_CLI_VERSION=$(curl -fsSL --retry 8 --retry-all-errors https://raw.githubusercontent.com/cilium/cilium-cli/main/stable.txt)
  curl --retry 8 --retry-all-errors -fsSLo /tmp/cilium.tar.gz "https://github.com/cilium/cilium-cli/releases/download/${CILIUM_CLI_VERSION}/cilium-linux-${ARCH}.tar.gz"
  sudo tar xzvfC /tmp/cilium.tar.gz /usr/local/bin
  rm -f /tmp/cilium.tar.gz
else
  echo "✅ cilium already installed ($(cilium version --client | head -n1))"
fi

# 6. Hubble CLI
if ! command -v hubble >/dev/null 2>&1; then
  echo "🔭 Installing Hubble CLI..."
  HUBBLE_VERSION=$(curl -fsSL --retry 8 --retry-all-errors https://raw.githubusercontent.com/cilium/hubble/main/stable.txt)
  curl --retry 8 --retry-all-errors -fsSLo /tmp/hubble.tar.gz "https://github.com/cilium/hubble/releases/download/${HUBBLE_VERSION}/hubble-linux-${ARCH}.tar.gz"
  sudo tar xzvfC /tmp/hubble.tar.gz /usr/local/bin
  rm -f /tmp/hubble.tar.gz
else
  echo "✅ hubble already installed ($(hubble version | head -n1))"
fi

# 7. Linkerd CLI (needed in Module 11)
if ! command -v linkerd >/dev/null 2>&1; then
  echo "🔗 Installing Linkerd CLI (edge channel)..."
  # Linkerd's installer downloads the CLI itself, so retry the whole install
  # (up to 3 times) if a download site has a hiccup.
  for attempt in 1 2 3; do
    curl --proto '=https' --tlsv1.2 -sSfL --retry 8 --retry-all-errors https://run.linkerd.io/install-edge | sh && break
    [ "$attempt" = 3 ] && { echo "❌ Couldn't download the Linkerd CLI. Check your connection and run this script again."; exit 1; }
    echo "   ...download failed, trying again in 5 seconds"; sleep 5
  done
  sudo cp "$HOME/.linkerd2/bin/linkerd" /usr/local/bin/linkerd
else
  echo "✅ linkerd already installed ($(linkerd version --client --short 2>/dev/null || true))"
fi

echo ""
echo "🎉 All prerequisites are installed!"
if [ "${ADDED_DOCKER_GROUP}" = true ]; then
  echo ""
  echo "ℹ️  You were added to the 'docker' group. Linux only applies new group"
  echo "   membership to NEW login sessions, so THIS terminal can't use docker yet."
  echo "   ./scripts/setup-cluster.sh handles that for you automatically."
  echo "   To use docker/kind by hand, start a fresh login session first:"
  echo "     exec sudo -iu \$(whoami)     (then cd back to this folder)   or log out and back in."
fi
echo ""
echo "👉 Next: you have two ways to build the cluster (same result, pick one):"
echo "   A) Learn it:  follow 00-setup/README.md from Step 2 (type each command)."
echo "   B) Speed run: ./scripts/setup-cluster.sh  (narrates every step it runs)"
