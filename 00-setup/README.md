# Module 00: Lab Setup (Multi-Node Cluster Without `kube-proxy`)

## Why Multi-Node?
Practicing Kubernetes networking on a 1-node cluster is like practicing international travel inside your bedroom—packets never leave the host! With **1 control-plane + 2 worker nodes**, you will witness real **cross-node Pod traffic**, VXLAN/Geneve encapsulation, and distributed eBPF load balancing.

## Option A: Automated 3-Node Kind Cluster (Recommended — 2 Minutes)

### Step 1: Install All Prerequisites (One Command)
The installer auto-detects Linux (`amd64`/`arm64`) or macOS and installs only what is missing (`docker`, `kind`, `kubectl`, `helm`, `cilium`, and `hubble`):

```bash
chmod +x scripts/install-prereqs.sh scripts/setup-cluster.sh scripts/cleanup-all.sh
./scripts/install-prereqs.sh
```

*(On Linux, if Docker was just installed, run `newgrp docker` so your current shell picks up the `docker` group without logging out.)*

### Step 2: Spin Up the 3-Node Cluster + Cilium eBPF + Hubble
```bash
./scripts/setup-cluster.sh
```

> **Why did we pass `--set socketLB.hostNamespaceOnly=true`?**
> Keep this secret in your pocket until Module 06! It lets Cilium run full eBPF load balancing while still allowing **Linkerd's sidecar proxy** to see the original ClusterIP inside Pod namespaces. Most engineers hit a mysterious outage when combining Cilium + Linkerd—you just prevented it before it happened.

## Option B: Cloud VM (Ubuntu 24.04 LTS + `containerd` + `kubeadm`)
If you prefer a bare-metal or cloud VM cluster instead of Kind:

1. Install **`containerd`** as the CRI (`dockershim` was removed in Kubernetes 1.24).
2. Initialize without `kube-proxy`:
   ```bash
   sudo kubeadm init --skip-phases=addon/kube-proxy --pod-network-cidr=10.0.0.0/8
   ```
3. If running a single node, untaint the control plane:
   ```bash
   kubectl taint nodes --all node-role.kubernetes.io/control-plane-
   ```
4. Install Cilium with the exact same `cilium install` command from `scripts/setup-cluster.sh`.

Next up: **[Module 01: Cilium \& eBPF Kernel Deep Dive](https://www.google.com/search?q=..%2F01-cilium-ebpf-kernel-deep-dive%2FREADME.md)**
