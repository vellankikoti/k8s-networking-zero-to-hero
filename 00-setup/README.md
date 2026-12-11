# Module 00 — Build Your Lab: a 3-Node Cluster on Your Laptop

> **Goal:** by the end of this module you have a real, multi-node Kubernetes cluster running on your laptop, with **Cilium** as the network plugin (CNI), **no kube-proxy**, and **Hubble** ready to show you every packet. You will build it **by hand, one step at a time**, and understand what each step does.

![What kind builds on your laptop](../docs/images/kind-cluster.svg)

---

## What you will learn

- [ ] What each lab tool (**docker, kind, kubectl, helm, cilium, hubble**) does, and how to install it by hand
- [ ] What a **cluster**, a **node**, a **Pod** and a **CNI** are, in plain English
- [ ] How **kind** fakes three "machines" using Docker containers
- [ ] Why a brand-new cluster is **`NotReady`** until a CNI is installed
- [ ] How to install **Cilium** and verify it is healthy
- [ ] Why we run **without kube-proxy**

---

## The story: a pizza chain with no roads 🍕

Imagine you open a pizza chain with **three shops** (nodes). Each shop has ovens and cooks (containers in Pods). You hire a head office (the **control plane**) that decides which shop bakes which pizza.

On day one, everything is built... except **the roads**. Shops can't send pizzas to each other, delivery drivers have no addresses, nothing moves. The head office marks every shop as **"NotReady"**.

That road system is the **CNI** (Container Network Interface) plugin. Kubernetes itself does **not** ship with one. You must install one. We use **Cilium**, which builds its roads with **eBPF** — tiny programs that run inside the Linux kernel (Module 07 explains this in depth).

---

## Words you need (30-second glossary)

| Word | Plain English | Pizza version |
|---|---|---|
| **Cluster** | A group of machines managed together by Kubernetes | The whole pizza chain |
| **Node** | One machine (VM, server, or here: a Docker container) | One pizza shop |
| **Control plane** | The "brain": API server, scheduler, controllers, etcd database | Head office |
| **Pod** | The smallest thing Kubernetes runs: 1+ containers sharing one network identity | One cooking station with its own phone number |
| **CNI plugin** | Software that gives every Pod an IP address and connects Pods together | The road system + address book |
| **kube-proxy** | The classic component that implements Services with `iptables` rules | An old paper map at every crossroad |
| **Cilium** | A CNI that uses eBPF for routing, load balancing, security and visibility | Smart self-driving roads with cameras |
| **Hubble** | Cilium's observability layer: shows every network flow | The traffic cameras |
| **kind** | "Kubernetes IN Docker": runs each node as a Docker container | A model pizza chain on your kitchen table |

---

## Step 0 — Check your laptop

You need:

| Resource | Minimum | Recommended (all modules incl. Emissary + Linkerd + Grafana) |
|---|---|---|
| CPU | 4 cores | 6+ cores |
| RAM | 8 GB | 12–16 GB |
| Disk | 20 GB free | 30 GB free |
| OS | Linux, macOS, or Windows with **WSL2** | Linux gives the most features (see "macOS notes") |

---

## Step 1 — Get the course code and install the tools, one at a time

First, download this course to your laptop. **Every command in every module runs from this folder** (the repository root):

```bash
git clone https://github.com/vellankikoti/k8s-networking-zero-to-hero.git
cd k8s-networking-zero-to-hero
```

> Already cloned it earlier? Just `cd k8s-networking-zero-to-hero` and run `git pull` to get the latest version.

Now you'll install **six tools by hand**, one at a time. For each one you'll learn **what it is**, **why this course needs it**, and you'll **use it once** so you know what it really does. By the end of this step you'll know what each piece of your lab is for.

| # | Tool | Its job, in one line | Pizza version 🍕 |
|---|---|---|---|
| 1a | `docker` | Runs containers; kind uses them as fake "machines" | The land and buildings |
| 1b | `kind` | Turns Docker containers into a Kubernetes cluster | The construction company |
| 1c | `kubectl` | The remote control you use to talk to Kubernetes | Your phone line to head office |
| 1d | `helm` | Installs packaged apps (charts) into the cluster | A flat-pack furniture kit |
| 1e | `cilium` | Installs and inspects the Cilium CNI | The road-building crew's foreman |
| 1f | `hubble` | Shows every network flow in the cluster | The traffic camera screens |

**Linux and WSL2 users:** set this once. Most downloads below need your CPU architecture:

```bash
ARCH=$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/')
echo $ARCH          # amd64 (Intel/AMD) or arm64 (ARM, e.g. Raspberry Pi, Graviton)
```

> **Windows:** install WSL2 with Ubuntu (`wsl --install` in PowerShell), install Docker Desktop with "WSL integration" turned on, then follow the **Linux** instructions inside the Ubuntu terminal.
>
> **macOS:** we use [Homebrew](https://brew.sh). Install it first if `brew --version` fails.

---

### 1a — Docker: the land everything is built on 🐳

**What it is.** Docker runs **containers**: processes that get their own filesystem, their own network namespace and their own process list, but **share the host's Linux kernel**.

**Why this course needs it.** kind (next step) doesn't create virtual machines. It starts **one Docker container per Kubernetes node**. Every "node" in your cluster is a container, and every Pod runs *inside* those containers.

**Install it:**

| OS | How |
|---|---|
| Linux | `curl -fsSL https://get.docker.com \| sudo sh` (Docker's official install script), then `sudo systemctl enable --now docker` |
| macOS | Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or OrbStack / Colima). In Settings → Resources give it **8 GB RAM or more** |
| Windows | Docker Desktop with WSL2 integration (see above) |

**Linux only: can you use Docker without `sudo`?** Check first: on many lab VMs and cloud images this is already set up, and then there's nothing to do.

```bash
docker ps
```

| What you see | Meaning | Do this |
|---|---|---|
| `CONTAINER ID   IMAGE ...` (a table, maybe empty) | ✅ You already have access | Nothing. Skip to **Check it** below |
| `permission denied while trying to connect to the Docker daemon socket` | Your user isn't allowed to use Docker yet | Do the two steps below |
| `Cannot connect to the Docker daemon` | Docker isn't running | `sudo systemctl start docker`, then check again |

**Why "permission denied"?** The Docker daemon listens on a socket file, `/var/run/docker.sock`. Look at who may use it:

```bash
ls -l /var/run/docker.sock
```

```text
srw-rw---- 1 root docker 0 Dec 11 10:00 /var/run/docker.sock
```

`rw-rw----` + `root docker`: only `root` and members of the **`docker` group** can read and write it. So:

1. **Add yourself to the group:**

   ```bash
   sudo usermod -aG docker $USER
   id -nG                     # 🤔 "docker" is NOT in the list yet!
   ```

2. **Start a fresh login session so it takes effect.** Linux gives a process its groups **when you log in**, and your current shell was started before the change. `usermod` updated the user database, not your running shell. Pick one:

   ```bash
   exec sudo -iu $USER        # replaces this shell with a fresh login (you just used sudo, so this works)
   cd ~/k8s-networking-zero-to-hero    # a fresh login starts in your home folder: go back to the course
   ```

   or simply **log out and log back in** (close the SSH session / terminal and open a new one).

   ```bash
   id -nG                     # now "docker" is in the list
   docker ps                  # and this works without sudo
   ```

> 💡 You may have read about `newgrp docker` elsewhere. It does the same thing, but it lives in the `login` package, which isn't installed on many minimal images (you get `newgrp: command not found`). `exec sudo -iu $USER` (or logging out and in) works on any machine where you have `sudo`.

> ⚠️ Being in the `docker` group is effectively **root access** (you can start a container that mounts `/`). Fine on your own lab machine, never something to hand out casually on shared servers.

**Check it:**

```bash
docker version --format 'client {{.Client.Version}} / server {{.Server.Version}}'
docker run --rm hello-world | head -3
```

If you see `Cannot connect to the Docker daemon`, the server part isn't running (start Docker Desktop, or `sudo systemctl start docker`). If you see `permission denied ... docker.sock`, your current shell doesn't have the `docker` group yet: redo step 2 above (`exec sudo -iu $USER`, or log out and in).

**🧪 Feel it: containers share your kernel.** Ask a container which kernel it runs on, then ask your machine:

```bash
docker run --rm alpine uname -r
uname -r                              # on macOS/Windows: compare with `docker info --format '{{.KernelVersion}}'`
```

Same kernel version. A container isn't a mini computer, it's a fenced-off process on **one shared kernel**. Remember this: it's why, in Module 07, an eBPF program loaded on one kind "node" is visible from all of them.

---

### 1b — kind: Kubernetes IN Docker 🏗️

**What it is.** `kind` creates a Kubernetes cluster where each node is a Docker container. Inside each container it runs `containerd`, the `kubelet` and (on the control-plane node) the API server, etcd, scheduler and controller manager. It uses `kubeadm`, the same tool used to build real clusters.

**Why this course needs it.** A real 3-node cluster on your laptop in about a minute, for free, that you can delete and rebuild whenever you break it (you will!).

**Install it** (on Linux we also **check the download's SHA-256 checksum**: a habit worth having for every binary you put on a machine):

```bash
# Linux / WSL2 (official release binary + its checksum)
curl -fsSLO "https://github.com/kubernetes-sigs/kind/releases/download/v0.33.0/kind-linux-${ARCH}"
curl -fsSLO "https://github.com/kubernetes-sigs/kind/releases/download/v0.33.0/kind-linux-${ARCH}.sha256sum"
sha256sum --check kind-linux-${ARCH}.sha256sum                  # must print: kind-linux-...: OK
sudo install -m 0755 kind-linux-${ARCH} /usr/local/bin/kind
rm kind-linux-${ARCH}*

# macOS
brew install kind
```

**Check it:**

```bash
kind version
kind get clusters
```

```text
kind v0.33.0 go1.26.7 linux/amd64
No kind clusters found.
```

No clusters yet: you'll create one in Step 3 and then see it with `docker ps`.

---

### 1c — kubectl: your remote control for Kubernetes 🎮

**What it is.** `kubectl` is a **client**. It never runs containers itself: it sends HTTPS requests to the cluster's **API server** and prints the answers. Every `kubectl get pods` is a `GET /api/v1/namespaces/default/pods` behind the scenes.

**Why this course needs it.** It's how you'll create, inspect, break and fix everything.

**Install it** (on Linux we **verify the download's checksum** again: it proves the file wasn't corrupted or swapped on the way):

```bash
# Linux / WSL2
KUBECTL_VERSION=$(curl -fsSL https://dl.k8s.io/release/stable.txt)
curl -fsSLO "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/${ARCH}/kubectl"
curl -fsSLO "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/${ARCH}/kubectl.sha256"
echo "$(cat kubectl.sha256)  kubectl" | sha256sum --check      # must print: kubectl: OK
sudo install -m 0755 kubectl /usr/local/bin/kubectl
rm kubectl kubectl.sha256

# macOS
brew install kubectl
```

**Check it:**

```bash
kubectl version --client
kubectl config get-contexts
```

```text
Client Version: v1.37.4
Kustomize Version: v5.8.1
CURRENT   NAME   CLUSTER   AUTHINFO   NAMESPACE
```

The second command prints an empty table: `kubectl` doesn't know any cluster yet. Its address book lives in **`~/.kube/config`** (the *kubeconfig*). In Step 3, kind will write your cluster's address and credentials there, and `kubectl` will suddenly "know" your cluster. Nothing else connects them.

> 💡 **See the API calls yourself** once your cluster exists: `kubectl get nodes -v=6` prints every HTTP request kubectl makes.

---

### 1d — Helm: the package manager for Kubernetes 📦

**What it is.** A Kubernetes app is often dozens of YAML files (Deployments, Services, RBAC, CRDs…). A **Helm chart** packages them as templates plus a `values.yaml` of settings. `helm install` fills in the templates with your values and applies the result.

**Why this course needs it.** Emissary-ingress (Module 10), Tetragon (Module 07) and Prometheus/Grafana (Module 08) are installed as Helm charts. The `cilium` CLI also uses Helm internally: every `--set` you'll pass in Step 4 is a Helm value.

**Install it:**

```bash
# Linux / WSL2 (Helm's official installer script: downloads, verifies and installs the binary)
curl -fsSL https://raw.githubusercontent.com/helm/helm/main/scripts/get-helm-4 | bash

# macOS
brew install helm
```

**Check it:**

```bash
helm version --short
```

> 🧠 Helm runs entirely on your laptop. There's no Helm server in the cluster. It renders YAML and sends it to the API server, just like `kubectl apply` would. It remembers each install as a "release" stored in a Secret in the cluster (`helm list -A` shows them).

---

### 1e — cilium CLI: the road crew's foreman 🐝

**What it is.** The `cilium` command on your laptop **installs, configures and checks** Cilium. It is **not** Cilium itself: the real Cilium (the agent that loads eBPF into the kernel) runs as Pods inside the cluster. You'll meet the agent's own tool, `cilium-dbg`, in Modules 05–14.

**Why this course needs it.** `cilium install` (Step 4), `cilium status`, `cilium config view`, `cilium connectivity test` and `cilium hubble port-forward` are all used throughout the course.

**Install it** (Linux, with checksum check):

```bash
# Linux / WSL2
CILIUM_CLI_VERSION=$(curl -fsSL https://raw.githubusercontent.com/cilium/cilium-cli/main/stable.txt)
curl -fsSLO "https://github.com/cilium/cilium-cli/releases/download/${CILIUM_CLI_VERSION}/cilium-linux-${ARCH}.tar.gz"
curl -fsSLO "https://github.com/cilium/cilium-cli/releases/download/${CILIUM_CLI_VERSION}/cilium-linux-${ARCH}.tar.gz.sha256sum"
sha256sum --check cilium-linux-${ARCH}.tar.gz.sha256sum            # must print: ...: OK
sudo tar xzvfC cilium-linux-${ARCH}.tar.gz /usr/local/bin
rm cilium-linux-${ARCH}.tar.gz*

# macOS
brew install cilium-cli
```

**Check it:**

```bash
cilium version --client
```

```text
cilium-cli: v0.20.3 compiled with go1.27.3 on linux/amd64
cilium image (default): v1.20.3
cilium image (stable): v1.20.5
```

> 🧠 Two different version numbers: **`v0.20.3`** is the tool, **`v1.20.3`** is the Cilium it installs by default. In Step 4 we pin `--version 1.20.3` so everyone in the course runs the same Cilium, even when a newer "stable" one appears.

---

### 1f — hubble CLI: the traffic camera screens 🔭

**What it is.** Hubble is Cilium's observability layer. The Cilium agent on each node records every network flow; **Hubble Relay** collects them cluster-wide; the **`hubble` CLI** on your laptop connects to Relay and shows you the flows: who talked to whom, on which port, and whether it was **forwarded or dropped** (and why).

**Why this course needs it.** From Module 03 on, `hubble observe` is how you'll *see* packets you're reasoning about. In Modules 09 and 12 it's how you'll find out why traffic was dropped.

**Install it** (same pattern as the cilium CLI):

```bash
# Linux / WSL2
HUBBLE_VERSION=$(curl -fsSL https://raw.githubusercontent.com/cilium/hubble/main/stable.txt)
curl -fsSLO "https://github.com/cilium/hubble/releases/download/${HUBBLE_VERSION}/hubble-linux-${ARCH}.tar.gz"
curl -fsSLO "https://github.com/cilium/hubble/releases/download/${HUBBLE_VERSION}/hubble-linux-${ARCH}.tar.gz.sha256sum"
sha256sum --check hubble-linux-${ARCH}.tar.gz.sha256sum
sudo tar xzvfC hubble-linux-${ARCH}.tar.gz /usr/local/bin
rm hubble-linux-${ARCH}.tar.gz*

# macOS
brew install hubble
```

**Check it:**

```bash
hubble version
```

> There's nothing to watch yet: no cluster, no Cilium, no Relay. You'll connect it in Module 03 with `cilium hubble port-forward &`.

---

### ✅ Checkpoint: your toolbox

```bash
docker version --format '{{.Server.Version}}'
kind version
kubectl version --client
helm version --short
cilium version --client
hubble version
```

Six answers, no errors. Can you say in one sentence what each tool does, and which ones run **on your laptop** versus **inside the cluster**? (Answer: all six run on your laptop. Inside the cluster you'll soon have the kubelet, the API server, the Cilium agent and Hubble Relay, which are what `kubectl`, `cilium` and `hubble` talk to.)

> 🔗 **One more tool later:** the `linkerd` CLI is only needed in Module 11, and that module shows how to install it.

> ⏩ **Rebuilding your laptop, or already know all this?** [`scripts/install-prereqs.sh`](../scripts/install-prereqs.sh) runs the same installs in one go. Read it first: it's the commands above, plus checks that skip tools you already have.

---

## Step 2 — Read the cluster blueprint

Open [`kind-config.yaml`](./kind-config.yaml). Every line is commented. The four networking lines that matter most:

```yaml
networking:
  disableDefaultCNI: true        # we install the road system (CNI) ourselves
  kubeProxyMode: "none"          # Cilium eBPF replaces kube-proxy
  podSubnet: "10.244.0.0/16"     # Pod IPs come from here
  serviceSubnet: "10.96.0.0/16"  # Service IPs come from here
```

Remember these two address ranges. You will see them **everywhere**:

| Range | Used for | Example |
|---|---|---|
| `10.244.0.0/16` | Pod IPs (each node gets a `/24` slice, e.g. `10.244.1.0/24`) | `10.244.2.139` |
| `10.96.0.0/16` | Service ClusterIPs (virtual, Module 05) | `10.96.191.90` |
| `172.18.0.0/16` | The Docker network the "nodes" live on | `172.18.0.4` |

> **What is `/24`?** It says how many leading bits are fixed. `10.244.1.0/24` = the first 24 bits (`10.244.1`) are fixed, the last 8 bits are free: 256 addresses, `10.244.1.0` → `10.244.1.255`. `/16` = 65,536 addresses. Bigger number after the slash = smaller network.

---

## Step 3 — Create the cluster

```bash
kind create cluster --config 00-setup/kind-config.yaml
```

This takes 1–2 minutes. kind pulls a node image, starts 3 containers and runs `kubeadm` inside them.

**Look at your "machines". They are just containers:**

```bash
docker ps --format 'table {{.Names}}\t{{.Status}}'
```

```text
NAMES                        STATUS
k8s-net-hero-control-plane   Up 1 minute
k8s-net-hero-worker          Up 1 minute
k8s-net-hero-worker2         Up 1 minute
```

**Ask Kubernetes about its nodes:**

```bash
kubectl get nodes -o wide
```

```text
NAME                         STATUS     ROLES           VERSION   INTERNAL-IP
k8s-net-hero-control-plane   NotReady   control-plane   v1.37.0   172.18.0.3
k8s-net-hero-worker          NotReady   <none>          v1.37.0   172.18.0.4
k8s-net-hero-worker2         NotReady   <none>          v1.37.0   172.18.0.2
```

### 🤔 Why `NotReady`?

Ask the node itself:

```bash
kubectl describe node k8s-net-hero-worker | grep -A2 "Ready"
```

You will see a message like **`container runtime network not ready ... no CNI configuration file`**. The kubelet looked in `/etc/cni/net.d/` for road instructions and found nothing. No CNI = no Pod network = the node refuses to run normal Pods.

Look at CoreDNS (the cluster's phone book). It is stuck too:

```bash
kubectl get pods -n kube-system -o wide
```

`coredns-...` Pods are **`Pending`**: they cannot get an IP address yet. Also notice: there is **no `kube-proxy`** Pod at all. That's on purpose.

Peek inside a node to prove the CNI folder is empty:

```bash
docker exec k8s-net-hero-worker ls -la /etc/cni/net.d/
```

---

## Step 4 — Install Cilium (build the roads)

```bash
cilium install --version 1.20.3 \
  --set kubeProxyReplacement=true \
  --set socketLB.hostNamespaceOnly=true \
  --set l2announcements.enabled=true \
  --set externalIPs.enabled=true \
  --set k8sClientRateLimit.qps=20 \
  --set k8sClientRateLimit.burst=40 \
  --set prometheus.enabled=true \
  --set operator.prometheus.enabled=true \
  --set hubble.relay.enabled=true \
  --set hubble.ui.enabled=true \
  --set hubble.metrics.enableOpenMetrics=true \
  --set hubble.metrics.enabled="{dns,drop,tcp,flow,port-distribution,icmp,httpV2:exemplars=true;labelsContext=source_ip\,source_namespace\,source_workload\,destination_ip\,destination_namespace\,destination_workload\,traffic_direction}"
```

What every flag means:

| Flag | Why |
|---|---|
| `kubeProxyReplacement=true` | Cilium's eBPF does Service load balancing (Module 05). No `iptables` rules. |
| `socketLB.hostNamespaceOnly=true` | Keeps socket-level load balancing out of Pods so Linkerd's proxy can still see Service IPs (Module 11). A famous production gotcha, avoided on day one. |
| `l2announcements.enabled=true` | Lets Cilium answer ARP for LoadBalancer IPs, so `type: LoadBalancer` works on kind (Module 05). |
| `externalIPs.enabled=true` | Supports Services with `externalIPs`. |
| `k8sClientRateLimit.*` | L2 announcements use Kubernetes leases a lot; these give the agent enough API budget. |
| `prometheus.enabled`, `operator.prometheus.enabled` | Expose Cilium's own metrics (Module 08). |
| `hubble.relay.enabled`, `hubble.ui.enabled` | Turn on Hubble's cluster-wide relay and web UI (Module 08). |
| `hubble.metrics.*` | Export flow metrics (DNS, drops, TCP, HTTP) for Prometheus/Grafana (Module 08). |

Wait for Cilium to become healthy:

```bash
cilium status --wait
```

```text
    /¯¯\
 /¯¯\__/¯¯\    Cilium:             OK
 \__/¯¯\__/    Operator:           OK
 /¯¯\__/¯¯\    Envoy DaemonSet:    OK
 \__/¯¯\__/    Hubble Relay:       OK
    \__/       ClusterMesh:        disabled
```

### What just got installed?

```bash
kubectl get pods -n kube-system -o wide
```

| Pod | Runs on | Job |
|---|---|---|
| `cilium-xxxxx` (DaemonSet) | **every** node | The agent: loads eBPF programs into the kernel, gives Pods IPs, enforces policy |
| `cilium-envoy-xxxxx` (DaemonSet) | every node | An Envoy proxy used for Layer-7 (HTTP) policy and visibility |
| `cilium-operator-...` | one node | Cluster-wide housekeeping (IP pools, garbage collection) |
| `hubble-relay-...` | one node | Collects flows from all nodes for the `hubble` CLI |
| `hubble-ui-...` | one node | The web UI with a live service map |

Now look at the nodes again:

```bash
kubectl get nodes
```

```text
NAME                         STATUS   ROLES           AGE   VERSION
k8s-net-hero-control-plane   Ready    control-plane   5m    v1.37.0
k8s-net-hero-worker          Ready    <none>          5m    v1.37.0
k8s-net-hero-worker2         Ready    <none>          5m    v1.37.0
```

🎉 **Ready!** And the CNI folder now has a file:

```bash
docker exec k8s-net-hero-worker ls /etc/cni/net.d/
```

```text
05-cilium.conflist
```

That file tells the kubelet: *"when you create a Pod, call the `cilium-cni` binary to plug it into the network."* Module 02 shows exactly what that plug-in does.

---

## Step 5 — Give Cilium some LoadBalancer IPs

In the cloud, AWS/GCP/Azure hand out public IPs for `type: LoadBalancer` Services. On kind, **Cilium** does it. We give it a small pool of addresses from the Docker `kind` network:

```bash
# Find your Docker 'kind' network (usually 172.18.0.0/16)
docker network inspect kind -f '{{range .IPAM.Config}}{{.Subnet}} {{end}}'

# Create the pool (x.y.255.200 - x.y.255.250) and the ARP announcement policy
PREFIX=$(docker network inspect kind -f '{{range .IPAM.Config}}{{.Subnet}} {{end}}' | tr ' ' '\n' | grep -m1 '\.' | cut -d. -f1-2)
sed "s/PREFIX/${PREFIX}/g" 05-services/manifests/lb-ip-pool.yaml.tpl | kubectl apply -f -
kubectl apply -f 05-services/manifests/l2-announcement.yaml
kubectl get ciliumloadbalancerippools
```

```text
NAME        DISABLED   CONFLICTING   IPS AVAILABLE   AGE
kind-pool   false      False         51              3s
```

We will use this pool in Module 05.

---

## Step 6 — Final health check

```bash
cilium status
kubectl get pods -n kube-system -l k8s-app=kube-proxy   # → No resources found (good!)
cilium config view | grep -E "^(kube-proxy-replacement|routing-mode|tunnel-protocol|ipam) "
```

```text
ipam                     kubernetes
kube-proxy-replacement   true
routing-mode             tunnel
tunnel-protocol          vxlan
```

| Setting | Meaning (you will see each one live later) |
|---|---|
| `ipam kubernetes` | Each node's Pod range comes from Kubernetes (`node.spec.podCIDR`) |
| `routing-mode tunnel` + `vxlan` | Pods on different nodes talk through a VXLAN tunnel (Module 03) |
| `kube-proxy-replacement true` | Services are handled by eBPF (Module 05) |

**Optional, thorough check (takes ~5–10 minutes, creates its own test namespace):**

```bash
cilium connectivity test
```

---

## Two ways to build it — pick one

| | **A. Learn it (recommended first time)** | **B. Speed run** |
|---|---|---|
| For | You want to understand *why* each step exists | You already know kind + CNI + Cilium, or you're rebuilding after a cleanup |
| How | Follow **Steps 2 → 6** above, typing every command | `./scripts/setup-cluster.sh` |
| You will see | Nodes `NotReady` → you install Cilium → nodes `Ready` | The same journey, narrated, in ~3 minutes |

```bash
./scripts/setup-cluster.sh              # run straight through
GUIDED=1 ./scripts/setup-cluster.sh     # pause after each step so you can read it
./scripts/cleanup-all.sh                # delete everything
```

The script performs exactly **Steps 3, 4 and 5** of this README and prints the same evidence (`NotReady` + empty `/etc/cni/net.d/` → install Cilium → `Ready` + `05-cilium.conflist`).

> ⚠️ **Don't be surprised:** if you read Step 3 *after* running the script, your nodes are already `Ready`, so your screen won't match the `NotReady` output shown there. That's not a bug: the script already installed Cilium (Step 4) for you. The `NotReady` snapshot is printed in the script's Step 2 output (scroll up) and you can reproduce it any time: `./scripts/cleanup-all.sh`, then follow Steps 3–4 by hand.

**Rule of thumb:** if you can explain what a CNI is and why a fresh cluster is `NotReady`, run the script. If not, do Steps 3–4 by hand once, then use the script forever after.

---

## Troubleshooting setup

| Symptom | Fix |
|---|---|
| `kind create cluster` fails with **`kubelet is configured to not run on a host using cgroup v1`** | Your Linux host still uses cgroup v1. Best fix: enable cgroup v2. Quick fix: add this to `kind-config.yaml` and retry:<br>`kubeadmConfigPatches:`<br>`  - \|`<br>`    kind: KubeletConfiguration`<br>`    failCgroupV1: false` |
| `too many open files` / Pods crash on Linux | `sudo sysctl fs.inotify.max_user_watches=524288 fs.inotify.max_user_instances=512` |
| `cilium status` shows `ImagePullBackOff` | Your network can't reach `quay.io`. Check proxy/firewall. |
| Ports 31100/31211/31443 already in use | Change `hostPort` in `kind-config.yaml` (and in the commands later). |
| Docker Desktop is slow / Pods `Pending` | Give Docker more RAM (Settings → Resources): 8 GB+. |

### macOS / Windows notes

On macOS and Windows, Docker runs inside a small VM, so the `172.18.x.x` addresses are **not** reachable from your laptop's terminal. Two easy workarounds used throughout the course:

1. **Port mappings:** `curl localhost:31100` (NodePort) and `curl localhost:31211` (Emissary) always work.
2. **A throwaway container on the `kind` network** can reach every node IP and LoadBalancer IP:

   ```bash
   docker run --rm --network kind nicolaka/netshoot curl -s http://172.18.255.200
   ```

---

## ✅ Recap

- A **node** is a machine; on kind it's a Docker container. All three share **your laptop's Linux kernel**.
- A new cluster is **`NotReady`** until a **CNI** installs its config into `/etc/cni/net.d/`.
- **Cilium** runs an agent on every node that programs **eBPF** into the kernel.
- We run **without kube-proxy**: Cilium handles Services.
- Pod IPs: `10.244.0.0/16`. Service IPs: `10.96.0.0/16`. Node IPs: `172.18.0.0/16`.

<details>
<summary><b>🧠 Quiz (click to see answers)</b></summary>

1. **Why were the nodes `NotReady` right after `kind create cluster`?**
   No CNI plugin was installed, so the kubelet had no way to give Pods network access.
2. **Which component normally implements Services, and what replaced it here?**
   `kube-proxy` (with iptables rules). Here Cilium's eBPF programs replace it.
3. **Is `10.244.1.77` a Pod IP, a Service IP, or a node IP?**
   A Pod IP (it's inside `10.244.0.0/16`).
4. **How many addresses does a `/24` contain?** 256.

</details>

---

**Next →** [Module 01: Linux Networking Basics — Build "Pod Networking" by Hand](../01-linux-networking/README.md)
