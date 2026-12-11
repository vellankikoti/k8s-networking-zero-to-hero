#!/usr/bin/env bash
# Installs the command-line TOOLS the course needs. It does NOT create a
# cluster. After it finishes, continue with 00-setup/README.md (Step 2) and
# build the cluster yourself, one step at a time.
#
#   docker   runs the containers that act as our Kubernetes "machines"
#   kind     turns those containers into a Kubernetes cluster
#   kubectl  talks to the cluster
#   helm     installs packaged apps (Emissary, Tetragon)
#   cilium   installs and inspects Cilium, our network plugin (CNI)
#   hubble   watches every network flow
#   linkerd  the service mesh CLI (Module 11)
set -euo pipefail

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
    curl --proto '=https' --tlsv1.2 -sSfL https://run.linkerd.io/install-edge | sh
    echo "   Add it to your PATH:  export PATH=\$HOME/.linkerd2/bin:\$PATH"
  fi
  echo "✅ macOS tools installed. Make sure Docker Desktop (or OrbStack/Colima) is running: docker ps"
  echo "👉 Next: open 00-setup/README.md and continue at Step 2 (build the cluster by hand)."
  echo "⏩ Already know how to build it? ./scripts/setup-cluster.sh does Steps 3-5 in one go."
  exit 0
fi

if [ "${OS}" != "Linux" ]; then
  echo "❌ Unsupported OS: ${OS}. Please install docker, kind, kubectl, helm, cilium, hubble and linkerd manually (on Windows, use WSL2)."
  exit 1
fi

# 1. Docker Engine
if ! command -v docker >/dev/null 2>&1; then
  echo "🐳 Installing Docker Engine..."
  curl -fsSL https://get.docker.com | sudo sh
  sudo systemctl enable --now docker
else
  echo "✅ docker already installed ($(docker --version))"
fi

# Docker's control socket (/var/run/docker.sock) belongs to the "docker" group.
# Being in that group lets you run docker (and kind) without sudo.
if ! id -nG "$USER" | grep -qw docker; then
  echo "👤 Adding ${USER} to the docker group (so docker works without sudo)..."
  sudo usermod -aG docker "$USER"
fi

# 2. Kind
if ! command -v kind >/dev/null 2>&1; then
  echo "📦 Installing kind..."
  curl -fsSLo /tmp/kind "https://kind.sigs.k8s.io/dl/v0.33.0/kind-linux-${ARCH}"
  chmod +x /tmp/kind
  sudo mv /tmp/kind /usr/local/bin/kind
else
  echo "✅ kind already installed ($(kind version))"
fi

# 3. kubectl
if ! command -v kubectl >/dev/null 2>&1; then
  echo "📦 Installing kubectl..."
  KUBECTL_VERSION=$(curl -fsSL https://dl.k8s.io/release/stable.txt)
  curl -fsSLo /tmp/kubectl "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/${ARCH}/kubectl"
  chmod +x /tmp/kubectl
  sudo mv /tmp/kubectl /usr/local/bin/kubectl
else
  echo "✅ kubectl already installed ($(kubectl version --client --short 2>/dev/null || kubectl version --client | head -n1))"
fi

# 4. Helm
if ! command -v helm >/dev/null 2>&1; then
  echo "📦 Installing Helm..."
  curl -fsSL https://raw.githubusercontent.com/helm/helm/main/scripts/get-helm-3 | bash
else
  echo "✅ helm already installed ($(helm version --short))"
fi

# 5. Cilium CLI
if ! command -v cilium >/dev/null 2>&1; then
  echo "🐝 Installing Cilium CLI..."
  CILIUM_CLI_VERSION=$(curl -fsSL https://raw.githubusercontent.com/cilium/cilium-cli/main/stable.txt)
  curl -fsSLo /tmp/cilium.tar.gz "https://github.com/cilium/cilium-cli/releases/download/${CILIUM_CLI_VERSION}/cilium-linux-${ARCH}.tar.gz"
  sudo tar xzvfC /tmp/cilium.tar.gz /usr/local/bin
  rm -f /tmp/cilium.tar.gz
else
  echo "✅ cilium already installed ($(cilium version --client | head -n1))"
fi

# 6. Hubble CLI
if ! command -v hubble >/dev/null 2>&1; then
  echo "🔭 Installing Hubble CLI..."
  HUBBLE_VERSION=$(curl -fsSL https://raw.githubusercontent.com/cilium/hubble/master/stable.txt)
  curl -fsSLo /tmp/hubble.tar.gz "https://github.com/cilium/hubble/releases/download/${HUBBLE_VERSION}/hubble-linux-${ARCH}.tar.gz"
  sudo tar xzvfC /tmp/hubble.tar.gz /usr/local/bin
  rm -f /tmp/hubble.tar.gz
else
  echo "✅ hubble already installed ($(hubble version | head -n1))"
fi

# 7. Linkerd CLI (needed in Module 11)
if ! command -v linkerd >/dev/null 2>&1; then
  echo "🔗 Installing Linkerd CLI (edge channel)..."
  curl --proto '=https' --tlsv1.2 -sSfL https://run.linkerd.io/install-edge | sh
  sudo cp "$HOME/.linkerd2/bin/linkerd" /usr/local/bin/linkerd
else
  echo "✅ linkerd already installed ($(linkerd version --client --short 2>/dev/null || true))"
fi

echo ""
echo "🎉 All tools are installed. No cluster exists yet: building it is your first lesson."

# A shell's groups are fixed when you log in. If we just added you to the
# docker group, THIS shell still can't talk to Docker. Check, don't guess.
if ! docker info >/dev/null 2>&1; then
  echo ""
  if id -nG "$USER" | grep -qw docker && ! id -nG | grep -qw docker; then
    echo "⚠️  This terminal can't use Docker yet: you are now in the 'docker' group,"
    echo "    but a shell only learns its groups when it logs in. Start a fresh login shell:"
    echo ""
    echo "      exec sudo -iu \$USER        # then: cd $(pwd)"
    echo ""
    echo "    (or log out and back in). Check it worked with:  docker ps"
  else
    echo "⚠️  Docker isn't answering. Start it with:  sudo systemctl start docker"
    echo "    Check it worked with:  docker ps"
  fi
fi

echo ""
echo "👉 Next: open 00-setup/README.md and continue at Step 2."
echo "   You'll create the cluster by hand, see why its nodes are NotReady,"
echo "   and install the network plugin (Cilium) yourself."
echo ""
echo "⏩ Already know how to build it? ./scripts/setup-cluster.sh does Steps 3-5 in one go."
