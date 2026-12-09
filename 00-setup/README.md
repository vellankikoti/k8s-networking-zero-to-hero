# Module 00: Lab Setup (Multi-Node Cluster Without `kube-proxy`)

## Why Multi-Node?
Practicing Kubernetes networking on a 1-node cluster is like practicing international travel inside your bedroom—packets never leave the host! With **1 control-plane + 2 worker nodes**, you will witness real **cross-node Pod traffic**, VXLAN/Geneve encapsulation, and distributed eBPF load balancing.

## Option A: Local 3-Node Cluster with Kind (Recommended — 2 Minutes)

1. Install the required CLIs (macOS Homebrew example; on Linux download the latest release binaries from GitHub):
   ```bash
   brew install kind kubectl helm cilium-cli hubble
   ```
   Or on Ubuntu/Linux (`amd64`):
   ```bash
   # Cilium CLI
   CILIUM_CLI_VERSION=$(curl -s https://raw.githubusercontent.com/cilium/cilium-cli/main/stable.txt)
   curl -L --fail --remote-name-all "https://github.com/cilium/cilium-cli/releases/download/${CILIUM_CLI_VERSION}/cilium-linux-amd64.tar.gz"
   sudo tar xzvfC cilium-linux-amd64.tar.gz /usr/local/bin && rm cilium-linux-amd64.tar.gz

   # Hubble CLI
   HUBBLE_VERSION=$(curl -s https://raw.githubusercontent.com/cilium/hubble/master/stable.txt)
   curl -L --fail --remote-name-all "https://github.com/cilium/hubble/releases/download/${HUBBLE_VERSION}/hubble-linux-amd64.tar.gz"
   sudo tar xzvfC hubble-linux-amd64.tar.gz /usr/local/bin && rm hubble-linux-amd64.tar.gz
   ```

2. Run the setup script from the root of this repository:
   ```bash
   ./scripts/setup-cluster.sh
   ```

> **Why did we pass `--set socketLB.hostNamespaceOnly=true`?**
> Keep this secret in your pocket until Module 06! It lets Cilium run full eBPF load balancing while still allowing **Linkerd's sidecar proxy** to see the original ClusterIP inside Pod namespaces. Most people hit a mysterious outage when combining Cilium + Linkerd—you just prevented it before it happened.

## Option B: Cloud VM (Ubuntu 24.04 LTS + `containerd` + `kubeadm`)
If you are using an Ubuntu 24.04 cloud VM instead of Kind:
- Use **`containerd`** as the CRI (`dockershim` was removed in Kubernetes 1.24).
- Initialize with `kubeadm init --skip-phases=addon/kube-proxy --pod-network-cidr=10.0.0.0/8`.
- Untaint the control-plane node (`kubectl taint nodes --all node-role.kubernetes.io/control-plane-`) if single-node, then run the exact same `cilium install` command above!

Next up: **[Module 01: Cilium & eBPF Kernel Deep Dive](../01-cilium-ebpf-kernel-deep-dive/README.md)**
