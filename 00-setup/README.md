# Module 00 — Build Your Lab: a 3-Node Cluster on Your Laptop

[![Module 00 tested end to end](https://github.com/vellankikoti/k8s-networking-zero-to-hero/actions/workflows/module-00-e2e.yml/badge.svg)](https://github.com/vellankikoti/k8s-networking-zero-to-hero/actions/workflows/module-00-e2e.yml) Every Linux command on this page is run automatically, in order, on a fresh Ubuntu machine every week and on every change.

> **Goal:** by the end of this module you have a real, multi-node Kubernetes cluster running on your laptop, with **Cilium** as the network plugin (CNI), **no kube-proxy**, and **Hubble** ready to show you every packet. You will build it **by hand, one step at a time**, and understand what each step does.

![What kind builds on your laptop](../docs/images/kind-cluster.svg)


> 🗺️ **Brand new to all of this?** Take [the 45-minute big picture tour](../big-picture/README.md) first: it builds the lab with one script and shows you the whole network live. Then come back here and build it again by hand, understanding every step.
---

> 🎬 **See it move first:** [Where a Pod IP comes from](https://network.learnk8s.in/animations/#pod-ip) · [Why some Pods have the node's IP](https://network.learnk8s.in/animations/#host-network) · [Why port-forward fails in browser labs](https://network.learnk8s.in/animations/#port-forward). Step through the packet's journey and watch its headers change, then come back and prove it here. (Offline: open `docs/animations/index.html` from your clone.)

## What you will learn

- [ ] What each lab tool (**docker, kind, kubectl, helm, cilium, hubble**) does, and how to install it by hand
- [ ] What a **cluster**, a **node**, a **Pod** and a **CNI** are, in plain English
- [ ] How **kind** fakes three "machines" using Docker containers
- [ ] Why a brand-new cluster is **`NotReady`** until a CNI is installed
- [ ] **Decode every IP** in the cluster: who assigns node IPs, Pod IPs and Service IPs, why some Pods share their node's IP, and how to reach each kind from outside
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

**Linux and WSL2 users:** most downloads below come in two builds, one per CPU type. See which one your machine needs:

```bash
uname -m      # x86_64 = Intel/AMD (downloads say "amd64"), aarch64 = ARM (downloads say "arm64")
```

Every Linux install block below starts by saving that answer in a variable, `ARCH`, so each block works on its own, even in a new terminal. (A variable only lives in the shell that created it: open a new terminal, or start a fresh login shell in the Docker step, and it's gone. That's why the blocks don't rely on one set earlier.)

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
| Linux | Docker's official install script: see the block right below this table |
| macOS | Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or OrbStack / Colima). In Settings → Resources give it **8 GB RAM or more** |
| Windows | Docker Desktop with WSL2 integration (see above) |

**Linux:** (does nothing if Docker is already installed)

```bash
if ! command -v docker >/dev/null; then
  curl -fsSL --retry 5 --retry-all-errors https://get.docker.com | sudo sh     # Docker's official install script
  sudo systemctl enable --now docker             # start it now and at every boot
fi
docker --version
```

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
   sudo usermod -aG docker $(whoami)
   id -nG                     # 🤔 "docker" is NOT in the list yet!
   ```

2. **Start a fresh login session so it takes effect.** Linux gives a process its groups **when you log in**, and your current shell was started before the change. `usermod` updated the user database, not your running shell. Pick one:

   ```bash
   exec sudo -iu $(whoami)    # replaces this shell with a fresh login (you just used sudo, so this works)
   cd ~/k8s-networking-zero-to-hero    # a fresh login starts in your home folder: go back to the course
   ```

   or simply **log out and log back in** (close the SSH session / terminal and open a new one).

   ```bash
   id -nG                     # now "docker" is in the list
   docker ps                  # and this works without sudo
   ```

> 💡 You may have read about `newgrp docker` elsewhere. It does the same thing, but it lives in the `login` package, which isn't installed on many minimal images (you get `newgrp: command not found`). `exec sudo -iu $(whoami)` (or logging out and in) works on any machine where you have `sudo`.

> ⚠️ Being in the `docker` group is effectively **root access** (you can start a container that mounts `/`). Fine on your own lab machine, never something to hand out casually on shared servers.

**Check it:**

```bash
docker version --format 'client {{.Client.Version}} / server {{.Server.Version}}'
docker run --rm hello-world | head -3
```

If you see `Cannot connect to the Docker daemon`, the server part isn't running (start Docker Desktop, or `sudo systemctl start docker`). If you see `permission denied ... docker.sock`, your current shell doesn't have the `docker` group yet: redo step 2 above (`exec sudo -iu $(whoami)`, or log out and in).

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

> 💡 Every download in this module uses `curl -fsSL --retry 5 --retry-all-errors`: `-f` fail on an HTTP error instead of saving the error page, `-sS` quiet but still show errors, `-L` follow redirects, and `--retry 5 --retry-all-errors` try again (up to 5 times) when a download site has a hiccup, which happens more often than you'd think.

**Linux / WSL2:**

```bash
# official release binary + its checksum
ARCH=$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/')   # amd64 or arm64: picks the right download
curl -fsSLO --retry 5 --retry-all-errors "https://github.com/kubernetes-sigs/kind/releases/download/v0.33.0/kind-linux-${ARCH}"
curl -fsSLO --retry 5 --retry-all-errors "https://github.com/kubernetes-sigs/kind/releases/download/v0.33.0/kind-linux-${ARCH}.sha256sum"
sha256sum --check kind-linux-${ARCH}.sha256sum                  # must print: kind-linux-...: OK
sudo install -m 0755 kind-linux-${ARCH} /usr/local/bin/kind
rm kind-linux-${ARCH}*
```

**macOS:**

```bash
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

**Linux / WSL2:**

```bash
ARCH=$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/')   # amd64 or arm64: picks the right download
KUBECTL_VERSION=$(curl -fsSL --retry 5 --retry-all-errors https://dl.k8s.io/release/stable.txt)
curl -fsSLO --retry 5 --retry-all-errors "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/${ARCH}/kubectl"
curl -fsSLO --retry 5 --retry-all-errors "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/${ARCH}/kubectl.sha256"
echo "$(cat kubectl.sha256)  kubectl" | sha256sum --check      # must print: kubectl: OK
sudo install -m 0755 kubectl /usr/local/bin/kubectl
rm kubectl kubectl.sha256
```

**macOS:**

```bash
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

**Linux / WSL2:**

```bash
# Helm's official installer script: downloads, verifies and installs the binary
curl -fsSL --retry 5 --retry-all-errors https://raw.githubusercontent.com/helm/helm/main/scripts/get-helm-4 | bash
```

**macOS:**

```bash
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

**Linux / WSL2:**

```bash
ARCH=$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/')   # amd64 or arm64: picks the right download
CILIUM_CLI_VERSION=$(curl -fsSL --retry 5 --retry-all-errors https://raw.githubusercontent.com/cilium/cilium-cli/main/stable.txt)
curl -fsSLO --retry 5 --retry-all-errors "https://github.com/cilium/cilium-cli/releases/download/${CILIUM_CLI_VERSION}/cilium-linux-${ARCH}.tar.gz"
curl -fsSLO --retry 5 --retry-all-errors "https://github.com/cilium/cilium-cli/releases/download/${CILIUM_CLI_VERSION}/cilium-linux-${ARCH}.tar.gz.sha256sum"
sha256sum --check cilium-linux-${ARCH}.tar.gz.sha256sum            # must print: ...: OK
sudo tar xzvfC cilium-linux-${ARCH}.tar.gz /usr/local/bin
rm cilium-linux-${ARCH}.tar.gz*
```

**macOS:**

```bash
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

**Linux / WSL2:**

```bash
ARCH=$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/')   # amd64 or arm64: picks the right download
HUBBLE_VERSION=$(curl -fsSL --retry 5 --retry-all-errors https://raw.githubusercontent.com/cilium/hubble/main/stable.txt)
curl -fsSLO --retry 5 --retry-all-errors "https://github.com/cilium/hubble/releases/download/${HUBBLE_VERSION}/hubble-linux-${ARCH}.tar.gz"
curl -fsSLO --retry 5 --retry-all-errors "https://github.com/cilium/hubble/releases/download/${HUBBLE_VERSION}/hubble-linux-${ARCH}.tar.gz.sha256sum"
sha256sum --check hubble-linux-${ARCH}.tar.gz.sha256sum
sudo tar xzvfC hubble-linux-${ARCH}.tar.gz /usr/local/bin
rm hubble-linux-${ARCH}.tar.gz*
```

**macOS:**

```bash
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
NAMES                          STATUS
k8s-networking-control-plane   Up 1 minute
k8s-networking-worker          Up 1 minute
k8s-networking-worker2         Up 1 minute
```

**Ask Kubernetes about its nodes:**

```bash
kubectl get nodes -o wide
```

```text
NAME                           STATUS     ROLES           VERSION   INTERNAL-IP
k8s-networking-control-plane   NotReady   control-plane   v1.37.0   172.18.0.3
k8s-networking-worker          NotReady   <none>          v1.37.0   172.18.0.4
k8s-networking-worker2         NotReady   <none>          v1.37.0   172.18.0.2
```

### 🤔 Where did these node IPs come from?

Kubernetes did **not** choose them. Your nodes are Docker containers, so **Docker** gave them addresses from its `kind` network, the same way your home Wi-Fi router gives your phone an IP:

```bash
docker network inspect kind -f '{{range .IPAM.Config}}{{.Subnet}}  gateway {{.Gateway}}{{"\n"}}{{end}}'
for n in $(kind get nodes --name k8s-networking); do
  echo "$n  $(docker inspect -f '{{.NetworkSettings.Networks.kind.IPAddress}}' $n)"
done
```

```text
172.18.0.0/16  gateway 172.18.0.1
fc00:f853:ccd:e793::/64  gateway fc00:f853:ccd:e793::1
k8s-networking-control-plane  172.18.0.3
k8s-networking-worker  172.18.0.4
k8s-networking-worker2  172.18.0.2
```

- `172.18.0.1` is the gateway (your laptop's side of the Docker network).
- The nodes get the next free addresses, `.2`, `.3`, `.4`, in the order their containers happened to start. kind starts them at the same time, so **which node gets which number is random**. Yours may differ from the screenshots in this course; always check your own.

> 🏢 **On real servers** this is your datacenter or cloud network (DHCP, an AWS VPC subnet…). Kubernetes never picks node IPs; it just reads them (`kubectl get nodes -o wide` → `INTERNAL-IP`).

### 🤔 The Pod address book is already split, before any CNI

Even though nothing can use them yet, Kubernetes already cut the Pod network (`podSubnet: 10.244.0.0/16` in `kind-config.yaml`) into **one `/24` slice per node**. The **kube-controller-manager** did it when each node joined:

```bash
kubectl get nodes -o custom-columns=NODE:.metadata.name,NODE_IP:.status.addresses[0].address,POD_SLICE:.spec.podCIDR
```

```text
NODE                           NODE_IP      POD_SLICE
k8s-networking-control-plane   172.18.0.3   10.244.0.0/24
k8s-networking-worker          172.18.0.4   10.244.1.0/24
k8s-networking-worker2         172.18.0.2   10.244.2.0/24
```

🍕 Every pizza shop now owns a block of 256 phone numbers, but no phone lines are installed yet. Installing the lines is the CNI's job (Step 4).

### 🤔 Why `NotReady`?

Ask the node itself:

```bash
kubectl describe node k8s-networking-worker | grep -A2 "Ready"
```

You will see **`container runtime network not ready`** followed by **`cni plugin not initialized`** (older versions say **`no CNI configuration file`**). Same meaning: the kubelet looked in `/etc/cni/net.d/` for road instructions and found nothing. No CNI = no Pod network = the node refuses to run normal Pods.

Look at CoreDNS (the cluster's phone book). It is stuck too:

```bash
kubectl get pods -n kube-system -o wide
```

`coredns-...` Pods are **`Pending`**: they cannot get an IP address yet. Also notice: there is **no `kube-proxy`** Pod at all. That's on purpose.

But look again: `etcd`, `kube-apiserver`, `kube-scheduler` and `kube-controller-manager` are already **`Running`, with an IP**: the **node's** IP (`172.18.0.x`). How can they have an IP when there's no CNI? Hold that question; Step 4b answers it.

Peek inside a node to prove the CNI folder is empty:

```bash
docker exec k8s-networking-worker ls -la /etc/cni/net.d/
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

> Waiting more than ~5 minutes, with `hubble-ui ... not ready`? Check `kubectl -n kube-system logs deploy/hubble-ui -c frontend`. If it says `Address family not supported by protocol`, your machine has IPv6 switched off: see the fix in [Troubleshooting setup](#troubleshooting-setup).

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

| Pod | Kind | Runs on | IP it shows | Job |
|---|---|---|---|---|
| `cilium-xxxxx` | DaemonSet | **every** node | its **node's** IP | The agent: loads eBPF programs into the kernel, gives Pods IPs, enforces policy |
| `cilium-envoy-xxxxx` | DaemonSet | every node | its **node's** IP | An Envoy proxy for Layer-7 (HTTP) policy and visibility (see below) |
| `cilium-operator-...` | Deployment | one node | that **node's** IP | Cluster-wide housekeeping (IP pools, garbage collection) |
| `hubble-relay-...` | Deployment | one node | a **Pod** IP (`10.244.x.x`) | Collects flows from all nodes for the `hubble` CLI |
| `hubble-ui-...` | Deployment | one node | a **Pod** IP | The web UI with a live service map |
| `coredns-...` | Deployment | was `Pending`, now `Running` | a **Pod** IP | The cluster's DNS server, finally able to get an IP |

Two kinds of IP in one list. Step 4b explains exactly why.

> **🧠 What is `cilium-envoy`?** Cilium's eBPF programs are great at Layers 3–4 (IPs, ports, allow/drop), but reading a whole HTTP request (method, path, headers) is a job for a full proxy. So Cilium runs **one [Envoy](https://www.envoyproxy.io/) proxy per node**. eBPF sends it **only** the connections that match an HTTP-level policy (Module 09) or that you asked to see at Layer 7 (Module 08); everything else never touches it.
>
> ```text
> pod-a ──► eBPF on pod-a's cable
>             ├─ no L7 rule ─────────────────────────────► pod-b      (most traffic)
>             └─ L7 rule ──► cilium-envoy (same node) ──► pod-b      reads "GET /menu": allow / 403
> ```
>
> It's a **separate DaemonSet** (since Cilium 1.16) so it can be restarted, upgraded and resource-limited without touching the agent. Compare: a service mesh like Linkerd (Module 11) puts a proxy **inside every Pod**; Cilium shares **one per node**.

Now look at the nodes again:

```bash
kubectl get nodes
```

```text
NAME                           STATUS   ROLES           AGE   VERSION
k8s-networking-control-plane   Ready    control-plane   5m    v1.37.0
k8s-networking-worker          Ready    <none>          5m    v1.37.0
k8s-networking-worker2         Ready    <none>          5m    v1.37.0
```

🎉 **Ready!** And the CNI folder now has a file:

```bash
docker exec k8s-networking-worker ls /etc/cni/net.d/
```

```text
05-cilium.conflist
```

That file tells the kubelet: *"when you create a Pod, call the `cilium-cni` binary to plug it into the network."* Module 02 shows exactly what that plug-in does.

---

## Step 4b — Decode every IP address in your cluster 🗺️

Run this and really **look** at the IP column:

```bash
kubectl get pods -n kube-system -o wide
```

Here's a real run (yours will have different numbers, same pattern):

```text
NAME                                                   READY   STATUS    IP             NODE
cilium-8svjj                                           1/1     Running   172.18.0.2     k8s-networking-worker
cilium-cvjwq                                           1/1     Running   172.18.0.4     k8s-networking-control-plane
cilium-df2ps                                           1/1     Running   172.18.0.3     k8s-networking-worker2
cilium-envoy-8nq97                                     1/1     Running   172.18.0.3     k8s-networking-worker2
cilium-envoy-9bnnm                                     1/1     Running   172.18.0.2     k8s-networking-worker
cilium-envoy-ttzkt                                     1/1     Running   172.18.0.4     k8s-networking-control-plane
cilium-operator-5567b69dbc-blbxd                       1/1     Running   172.18.0.3     k8s-networking-worker2
coredns-559f6c778d-c26rh                               1/1     Running   10.244.0.146   k8s-networking-control-plane
coredns-559f6c778d-wdfq4                               1/1     Running   10.244.0.106   k8s-networking-control-plane
etcd-k8s-networking-control-plane                      1/1     Running   172.18.0.4     k8s-networking-control-plane
hubble-relay-6cd684f4dc-hwqf2                          1/1     Running   10.244.1.51    k8s-networking-worker
hubble-ui-7b5f75765b-zhk2z                             2/2     Running   10.244.1.137   k8s-networking-worker
kube-apiserver-k8s-networking-control-plane            1/1     Running   172.18.0.4     k8s-networking-control-plane
kube-controller-manager-k8s-networking-control-plane   1/1     Running   172.18.0.4     k8s-networking-control-plane
kube-scheduler-k8s-networking-control-plane            1/1     Running   172.18.0.4     k8s-networking-control-plane
```

Three questions everyone asks, and almost nobody answers:

1. Why do **CoreDNS and Hubble** have `10.244.x.x` IPs, but everything else has `172.18.0.x`?
2. Why do **so many Pods have the same IP** as their node? Don't they clash?
3. If they share one IP, **how does anyone reach them** from outside?

By the end of this step you'll answer all three from evidence, not memory.

![Three address systems in one cluster](../docs/images/ip-address-map.svg)

### The big idea: three address systems, three different "owners"

| Range | Handed out by | Given to | Pizza version 🍕 |
|---|---|---|---|
| `172.18.0.0/16` | **Docker** (Step 3) | the **nodes** | each shop's street address |
| `10.244.0.0/16` | **Kubernetes** cuts one `/24` per node; **Cilium** picks each Pod's IP from its node's slice | **normal Pods** | a phone number for each cooking station |
| `10.96.0.0/16` | the **API server** | **Services** (Module 05) | the chain's hotline number: it rings a station, but no station *is* it |

Now let's prove each part.

### 1. Normal Pods get an IP from their node's slice

Put each Pod next to the slice of the node it runs on. This loop does the matching for you:

```bash
for p in $(kubectl get pods -n kube-system -o name | grep -E "coredns|hubble"); do
  NODE=$(kubectl get -n kube-system $p -o jsonpath='{.spec.nodeName}')
  IP=$(kubectl get -n kube-system $p -o jsonpath='{.status.podIP}')
  SLICE=$(kubectl get node $NODE -o jsonpath='{.spec.podCIDR}')
  printf "%-32s %-14s on %-30s slice %s\n" "${p#pod/}" "$IP" "$NODE" "$SLICE"
done
```

Two real runs of this exact command, on two different days:

```text
coredns-559f6c778d-blrw5         10.244.1.74    on k8s-networking-worker2         slice 10.244.1.0/24
coredns-559f6c778d-kktvj         10.244.1.227   on k8s-networking-worker2         slice 10.244.1.0/24
hubble-relay-6cd684f4dc-52b7q    10.244.1.87    on k8s-networking-worker2         slice 10.244.1.0/24
hubble-ui-7b5f75765b-2glkd       10.244.1.237   on k8s-networking-worker2         slice 10.244.1.0/24
```

```text
coredns-559f6c778d-p7jqn         10.244.0.144   on k8s-networking-control-plane   slice 10.244.0.0/24
coredns-559f6c778d-s4ddf         10.244.0.38    on k8s-networking-control-plane   slice 10.244.0.0/24
hubble-relay-6cd684f4dc-526bk    10.244.1.40    on k8s-networking-worker          slice 10.244.1.0/24
hubble-ui-6f98566685-jszxt       10.244.1.69    on k8s-networking-worker          slice 10.244.1.0/24
```

Yours will look different again, and that's the point. Two things change from cluster to cluster:

- **Which node a Pod lands on.** The **scheduler** picks, at the moment the Pod is created, a node with room for it. CoreDNS is even allowed on the control-plane (it tolerates the control-plane taint), so it can end up on any of the three nodes. Nothing in this course depends on where it lands.
- **Which slice a node gets.** The controller manager hands out `/24` slices in the order the nodes join. The control-plane joins first, so it always gets `10.244.0.0/24`; the two workers join at the same moment, so whether `worker` gets `.1` or `.2` is a coin toss.

What **never** changes: the Pod's IP is inside the slice of the node it runs on. Check every line of your output: the IP starts with the same three numbers as the slice.

So in any one cluster, the **third number tells you the node** (in *your* cluster: look up which slice each node got); the last number is just a free address Cilium picked. Cilium keeps a record of every Pod IP it handed out:

```bash
kubectl get ciliumendpoints -n kube-system
```

So **CoreDNS isn't in "a different network"**: it's a completely ordinary Pod, exactly like Hubble and every app you'll deploy. It was `Pending` in Step 3 because it needed this Pod IP, and only a CNI can provide one. It's the *other* Pods that are special.

### 2. The special ones use the node's own network (`hostNetwork: true`)

Ask Kubernetes which Pods have the flag:

```bash
kubectl get pods -n kube-system -o custom-columns=POD:.metadata.name,IP:.status.podIP,HOST_NETWORK:.spec.hostNetwork
```

```text
POD                                           IP             HOST_NETWORK
cilium-8svjj                                  172.18.0.2     true
cilium-envoy-9bnnm                            172.18.0.2     true
cilium-operator-5567b69dbc-blbxd              172.18.0.3     true
coredns-559f6c778d-c26rh                      10.244.0.146   <none>
etcd-k8s-networking-control-plane             172.18.0.4     true
hubble-relay-6cd684f4dc-hwqf2                 10.244.1.51    <none>
kube-apiserver-k8s-networking-control-plane   172.18.0.4     true
...
```

`hostNetwork: true` means: **"don't build me a private network. Run me directly in the node's."** Such a Pod gets no cable and no Pod IP. It *is* just a process on the node, so Kubernetes shows the node's address.

Why each of them needs it:

| Pods | Why they can't use a normal Pod IP |
|---|---|
| `etcd`, `kube-apiserver`, `kube-scheduler`, `kube-controller-manager` | The cluster's brain. They run **before any CNI exists** (they were `Running` in Step 3!). Cilium needs the API server to start, so the API server can't wait for Cilium. kubeadm starts them as **static Pods** from files on the control-plane node: `docker exec k8s-networking-control-plane ls /etc/kubernetes/manifests/` |
| `cilium` (one per node) | It **builds** the Pod network: cables, routes, eBPF. You can't stand on a road while you're still paving it. |
| `cilium-envoy` (one per node) | It has to catch traffic on the node itself. |
| `cilium-operator` | Hands out IP ranges and cleans up. It must work even when Pod networking is broken. |

> 🍕 The shop's own staff (manager, phone engineer) live **inside the shop building** and use the shop's street address. Customers (normal Pods) each get their own phone number.

Prove it with network namespaces. Every network namespace has an ID number; same number = same network.

First the API server, on the control-plane node:

```bash
CP=k8s-networking-control-plane
docker exec $CP readlink /proc/1/ns/net                                      # the control-plane node
docker exec $CP sh -c 'readlink /proc/$(pgrep -x kube-apiserver)/ns/net'    # the API server
```

```text
net:[4026532317]      ← node
net:[4026532317]      ← kube-apiserver: SAME → it lives in the node's network
```

Now a normal Pod next to a hostNetwork one. The scheduler decides where CoreDNS runs, so it can be on **any** node: the block finds it first.

```bash
# CoreDNS can land on ANY node. Find out which one, and look there.
NODE=$(kubectl -n kube-system get pod -l k8s-app=kube-dns -o jsonpath='{.items[0].spec.nodeName}')
echo "CoreDNS runs on: $NODE"
# crictl talks to the node's container runtime: find a container's process ID (PID)
pid_of() { docker exec $NODE crictl inspect -o go-template --template '{{.info.pid}}' $(docker exec $NODE crictl ps -q --name $1 | head -1); }

docker exec $NODE readlink /proc/1/ns/net                        # the node itself
docker exec $NODE readlink /proc/$(pid_of cilium-agent)/ns/net   # the Cilium agent (hostNetwork, like kube-apiserver)
docker exec $NODE readlink /proc/$(pid_of coredns)/ns/net        # CoreDNS (a normal Pod)
```

```text
CoreDNS runs on: k8s-networking-worker2
net:[4026532309]      ← node
net:[4026532309]      ← cilium-agent: SAME → hostNetwork, it lives in the node's network
net:[4026532619]      ← coredns: DIFFERENT → its own private network with its own IP
```

> 💡 **Rule of thumb for any cluster:** a Pod whose IP equals its node's IP is `hostNetwork: true`. Every other Pod IP came from the CNI, out of that node's slice. [Module 02, Step 7](../02-pod-networking/README.md) has you create your own hostNetwork Pod and break it.

### 3. Many Pods, one IP: why don't they clash?

On the control-plane node, `etcd`, `kube-apiserver`, `kube-scheduler`, `kube-controller-manager`, `cilium` and `cilium-envoy` **all** show `172.18.0.4`. They don't clash because **each one listens on its own port**. One IP is a building's street address; ports are the apartment numbers.

See who lives in which apartment:

```bash
docker exec k8s-networking-control-plane ss -tlnp | awk '{print $4, $6}' | sort -u | grep -v "^Local"
```

You'll see lines like these (process names in `users:((...))`):

| Port | Who | What it's for |
|---|---|---|
| `6443` | kube-apiserver | the Kubernetes API (everything `kubectl` does) |
| `2379`, `2380` | etcd | the cluster database (clients, and other etcd members) |
| `10250` | kubelet | the node agent's API (`kubectl logs`/`exec` go through it) |
| `10257` | kube-controller-manager | its health/metrics endpoint |
| `10259` | kube-scheduler | its health/metrics endpoint |
| `4240` | cilium-agent | node-to-node health checks |
| `4244` | cilium-agent | Hubble server (Hubble Relay collects flows from here) |
| `9962`, `9963`, `9964` | cilium-agent, cilium-operator, cilium-envoy | Prometheus metrics (Module 08). `9963` only shows up on the one node where `cilium-operator` runs |

> ⚠️ Two hostNetwork Pods **can never use the same port on the same node**. That's why there is exactly one `cilium` Pod per node, and why you should use `hostNetwork` only for infrastructure.

### 4. How do you reach these Pods from outside?

It depends on which kind of IP the Pod has.

**A) The API server (`<control-plane IP>:6443`, e.g. `172.18.0.4:6443`, hostNetwork).** You already do this every time you run `kubectl`. kind published that port on your laptop:

```bash
kubectl config view --minify -o jsonpath='{.clusters[0].cluster.server}'; echo
docker port k8s-networking-control-plane
```

```text
https://127.0.0.1:41235
6443/tcp -> 127.0.0.1:41235
```

`kubectl` → `127.0.0.1:41235` on your laptop → Docker forwards it → `<control-plane IP>:6443` → the API server. (Your port number after `127.0.0.1:` is random too.) (On real clusters there's usually a load balancer in front of the control-plane nodes instead.) Try it without kubectl:

```bash
curl -sk https://127.0.0.1:$(docker port k8s-networking-control-plane 6443/tcp | cut -d: -f2)/version
```

**B) Other hostNetwork Pods (`172.18.0.x:<port>`).** Anything that can reach the **node's IP** can reach them. On **Linux**, your laptop sits on the `kind` Docker network, so it works directly:

```bash
CP_IP=$(docker inspect -f '{{.NetworkSettings.Networks.kind.IPAddress}}' k8s-networking-control-plane)
echo "control-plane IP: $CP_IP"
curl -sk https://$CP_IP:6443/version
```

On **macOS/Windows** the `172.18.x` network lives inside Docker's VM; go through a container on that network instead:

```bash
CP_IP=$(docker inspect -f '{{.NetworkSettings.Networks.kind.IPAddress}}' k8s-networking-control-plane)
docker run --rm --network kind nicolaka/netshoot curl -sk https://$CP_IP:6443/version
```

> ⚠️ This is why, in production, node firewalls/security groups matter so much: hostNetwork Pods are reachable on the node's real IP.

**C) Normal Pods (`10.244.x.x`, like CoreDNS and Hubble UI).** You **don't** reach them directly from outside. Pod IPs exist only inside the cluster, and they **change** every time a Pod is recreated (Module 04 makes you suffer this on purpose). There are three proper doors:

| Door | Example | Used for | Module |
|---|---|---|---|
| `kubectl port-forward` | `kubectl -n kube-system port-forward svc/hubble-ui 12000:80` → <http://localhost:12000> (browser lab? [see below](#opening-a-web-ui-from-killercoda-iximiuz-labs-or-a-remote-vm)) | debugging, admin UIs | 08 |
| A **Service** (NodePort / LoadBalancer) | port `31100` on your laptop (mapped in `kind-config.yaml`) | real traffic | 05 |
| **Ingress / API gateway** | Emissary on port `31211` | HTTP routing by host/path | 10 |

### Opening a web UI from Killercoda, iximiuz Labs or a remote VM

`port-forward` "works" there, but the browser shows nothing. Read the output again:

```text
Forwarding from 127.0.0.1:12000 -> 8081
Forwarding from [::1]:12000 -> 8081
```

`127.0.0.1` is the **loopback** address: it only accepts connections that start **on the same machine**. On your own laptop that's fine, because the browser is on that machine. In a browser-based lab it isn't:

```text
 Your browser ──► lab proxy (https://...-12000.killercoda.com) ──► VM's network card (eth0) :12000 ──✗ nobody listening there
                                                                    VM's loopback 127.0.0.1:12000 ──► kubectl ──► hubble-ui Pod
```

The lab's proxy reaches the VM through its network card, not through loopback, so it never finds `kubectl`. Same networking lesson as Step 4b: **an address you listen on decides who can reach you.**

**1. Prove it is the listen address, not the UI.** Inside the VM:

```bash
kubectl -n kube-system port-forward svc/hubble-ui 12000:80 &
sleep 2
curl -s -o /dev/null -w "from the VM itself: %{http_code}\n" http://127.0.0.1:12000/
ss -tlnp | grep 12000
```

```text
from the VM itself: 200
LISTEN 0  4096   127.0.0.1:12000   0.0.0.0:*   users:(("kubectl",pid=4321,fd=8))
LISTEN 0  4096       [::1]:12000      [::]:*   users:(("kubectl",pid=4321,fd=9))
```

`200` = the UI is fine. `127.0.0.1:12000` = it's only listening on loopback.

> `ss: command not found`? It's part of `iproute2`: `sudo apt-get install -y iproute2` (Debian/Ubuntu), or use `sudo netstat -tlnp | grep 12000`.

**2. Listen on every interface instead.** Stop it and start it again with `--address 0.0.0.0`:

```bash
kill %1
kubectl -n kube-system port-forward --address 0.0.0.0 svc/hubble-ui 12000:80 &
sleep 2
ss -tlnp | grep 12000
```

```text
LISTEN 0  4096   0.0.0.0:12000   0.0.0.0:*   users:(("kubectl",pid=4388,fd=8))
```

`0.0.0.0` = "any address this machine has", including `eth0`, which is where the proxy arrives.

**3. Open the port in the lab's UI.**

| Where you are | How to open port `12000` |
|---|---|
| **Killercoda** | Top-right menu (☰) → **Traffic / Ports** → type `12000` → **Access**. A new tab opens on a URL like `https://<id>-12000.<region>.killercoda.com`. |
| **iximiuz Labs** | In the playground, use the machine's menu → **Expose HTTP port** (or the **+** next to the tabs) → `12000`, then open the link it gives you. |
| **Remote VM over SSH** (cloud, Multipass, a server) | Skip `--address`. From your laptop: `ssh -L 12000:127.0.0.1:12000 <user>@<vm>`, keep the session open, browse `http://localhost:12000`. The tunnel arrives on the VM's loopback, so the default is right. |

The same recipe works for every UI in the course. Only the Service and the port change:

| UI | Command (add `--address 0.0.0.0` in a browser lab) | Port to open | Module |
|---|---|---|---|
| Hubble UI | `kubectl -n kube-system port-forward svc/hubble-ui 12000:80` | 12000 | 08 |
| Prometheus | `kubectl -n cilium-monitoring port-forward svc/prometheus 9090:9090` | 9090 | 08 |
| Grafana | `kubectl -n cilium-monitoring port-forward svc/grafana 3000:3000` | 3000 | 08 |
| Emissary diagnostics | `kubectl -n emissary port-forward deploy/emissary-ingress 8877:8877` | 8877 | 10 |
| Calico Whisker (HTTPS: open `https://`) | `kubectl -n calico-system port-forward svc/whisker 8081:8443` | 8081 | 13 |

> ⚠️ `0.0.0.0` means **anyone who can reach the VM** can reach the UI. That's fine on a throwaway lab VM. On a cloud VM with a public IP, use the SSH tunnel instead. It's the same reason hostNetwork Pods need firewalls (B above).

> 💡 The `hubble` **CLI** (`cilium hubble port-forward &`) doesn't need any of this: the CLI runs on the VM itself, so loopback is exactly right.

Even inside the cluster, nobody uses CoreDNS's Pod IP. Pods use its **Service** IP, from the third address system:

```bash
kubectl -n kube-system get svc kube-dns
kubectl run dnscheck --restart=Never --image=busybox:1.36 -- cat /etc/resolv.conf
kubectl wait --for=jsonpath='{.status.phase}'=Succeeded pod/dnscheck --timeout=120s
kubectl logs dnscheck          # what the Pod printed: its own /etc/resolv.conf
kubectl delete pod dnscheck
```

```text
NAME       TYPE        CLUSTER-IP   EXTERNAL-IP   PORT(S)
kube-dns   ClusterIP   10.96.0.10   <none>        53/UDP,53/TCP,9153/TCP

search default.svc.cluster.local svc.cluster.local cluster.local
nameserver 10.96.0.10
options ndots:5
```

Every Pod is told *"your DNS server is `10.96.0.10`"*: a stable Service IP that stays the same no matter how often the CoreDNS Pods (and their `10.244` IPs) are replaced. Modules 05 and 06 take this apart.

### ✅ The whole picture

| What | Example | Range | Assigned by | Reachable from |
|---|---|---|---|---|
| Node | `172.18.0.2`, `.3`, `.4` | `172.18.0.0/16` | Docker (real clusters: your network/cloud) | the node network |
| hostNetwork Pod | `kube-apiserver`, `etcd`, `cilium` | = its node's IP | nobody: it *uses* the node's | the node network, on its own port |
| Normal Pod | `coredns` `10.244.0.146` | `10.244.0.0/16`, a `/24` per node | Kubernetes slices it, **Cilium** picks the IP | inside the cluster only |
| Service | `kube-dns` `10.96.0.10` | `10.96.0.0/16` | the API server | inside the cluster (NodePort/LB/Ingress to go outside) |

> 🧪 **Test yourself:** look at your own `kubectl get pods -A -o wide`. For every Pod, say out loud which of the four rows it belongs to and why. If you can do that for any cluster you ever log in to, you understand more about Kubernetes addressing than most people running it in production.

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

## Step 7 — Turn on the live network console 🎙️

From now on you don't just read about traffic: you **watch** it. One command starts three open-source tools and one page that puts them together:

```bash
./scripts/visual-lab.sh up
```

Open **<http://localhost:8080>** and keep it open next to your terminal for the rest of the course (browser lab: `ADDRESS=0.0.0.0 ./scripts/visual-lab.sh up`, then open port 8080 in the lab's port menu, see [Opening a web UI](#opening-a-web-ui-from-killercoda-iximiuz-labs-or-a-remote-vm)).

| Part of the page | Shows | Built on |
|---|---|---|
| 🎙️ **The story** | Every connection, one plain-English line: who called whom, same node or through the tunnel, the HTTP answer, the DNS question, or 🚫 blocked and why | [Cilium Hubble](https://github.com/cilium/hubble) + the course's narrator |
| 🛰️ **Traffic map** tab | Boxes and arrows: who talks to whom, red when dropped | Hubble UI |
| 🦈 **Wiring** tab | Every node, Pod and virtual cable, drawn | [Edgeshark](https://github.com/siemens/edgeshark) |

It's quiet for now: no apps are running yet. Module 02 gives it its first story. Every module from here has a **🎙️ Watch it live** box telling you what to look for. Prefer a terminal? `./scripts/watch-traffic.sh` prints the same story.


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
| `kind create cluster` fails with **`kubelet is configured to not run on a host using cgroup v1`** | Your Linux host still uses cgroup v1. Best fix: enable cgroup v2. Quick fix: see [cgroup v1](#fix-kind-on-a-cgroup-v1-host) below. |
| `curl: (22) The requested URL returned error: 404` while installing a tool | A variable like `ARCH` or `KUBECTL_VERSION` was empty, so the URL was incomplete. Copy the **whole** block, starting from its first line (each block sets its own variables), and paste it again. |
| `kind create cluster` says **`node(s) already exist for a cluster with the name "k8s-networking"`** | You already have this lab. Keep using it, or start over: `kind delete cluster --name k8s-networking` (or `./scripts/cleanup-all.sh`), then create it again. |
| `hubble-ui` Pod in `CrashLoopBackOff`; its log says **`socket() [::]:8081 failed (97: Address family not supported by protocol)`** | Your host has IPv6 switched off, and the UI's web server also listens on IPv6. See [hubble-ui and IPv6](#fix-hubble-ui-on-a-host-without-ipv6) below. (`./scripts/setup-cluster.sh` does this for you automatically.) |
| `ss: command not found` | `sudo apt-get install -y iproute2` (Debian/Ubuntu). |
| `too many open files` / Pods crash on Linux | `sudo sysctl fs.inotify.max_user_watches=524288 fs.inotify.max_user_instances=512` |
| `cilium status` shows `ImagePullBackOff` | Your network can't reach `quay.io`. Check proxy/firewall. |
| Ports 31100/31211/31443 already in use | Change `hostPort` in `kind-config.yaml` (and in the commands later). |
| Docker Desktop is slow / Pods `Pending` | Give Docker more RAM (Settings → Resources): 8 GB+. |

### Fix: hubble-ui on a host without IPv6

The UI's web server is told to listen on both IPv4 and IPv6. Remove the IPv6 line from its config, then restart it:

```bash
kubectl -n kube-system get cm hubble-ui-nginx -o yaml | sed '/listen *\[::\]:8081;/d' | kubectl replace -f -
kubectl -n kube-system rollout restart deploy/hubble-ui
kubectl -n kube-system rollout status deploy/hubble-ui
```

### Fix: kind on a cgroup v1 host

Add this at the end of `00-setup/kind-config.yaml`, then run `kind create cluster --config 00-setup/kind-config.yaml` again:

```yaml
kubeadmConfigPatches:
  - |
    kind: KubeletConfiguration
    failCgroupV1: false
```

### macOS / Windows notes

On macOS and Windows, Docker runs inside a small VM, so the `172.18.x.x` addresses are **not** reachable from your laptop's terminal. Two easy workarounds used throughout the course:

1. **Port mappings:** `curl localhost:31100` (NodePort) and `curl localhost:31211` (Emissary) always work.
2. **A throwaway container on the `kind` network** can reach every node IP (and, from Module 05 on, every LoadBalancer IP):

   ```bash
   CP_IP=$(docker inspect -f '{{.NetworkSettings.Networks.kind.IPAddress}}' k8s-networking-control-plane)
   docker run --rm --network kind nicolaka/netshoot curl -sk https://$CP_IP:6443/version
   ```

---

## ✅ Recap

- A **node** is a machine; on kind it's a Docker container. All three share **your laptop's Linux kernel**.
- A new cluster is **`NotReady`** until a **CNI** installs its config into `/etc/cni/net.d/`.
- **Cilium** runs an agent on every node that programs **eBPF** into the kernel.
- We run **without kube-proxy**: Cilium handles Services.
- **Three address systems:** node IPs (`172.18.0.0/16`) come from **Docker**; Pod IPs (`10.244.0.0/16`, one `/24` slice per node) are sliced by **Kubernetes** and picked by **Cilium**; Service IPs (`10.96.0.0/16`) come from the **API server**.
- **`hostNetwork: true`** Pods (control plane, `cilium`, `cilium-envoy`, `cilium-operator`) use their node's IP and share it by using **different ports**. Normal Pods (CoreDNS, Hubble, your apps) get their own Pod IP.
- From outside you reach hostNetwork Pods on **node IP + port** (the API server via kind's port mapping), and normal Pods only through **port-forward, Services or Ingress**.
- **`cilium-envoy`** is one L7 proxy per node; eBPF sends it only traffic that needs HTTP-level rules or visibility.

<details>
<summary><b>🧠 Quiz (click to see answers)</b></summary>

1. **Why were the nodes `NotReady` right after `kind create cluster`?**
   No CNI plugin was installed, so the kubelet had no way to give Pods network access.
2. **Which component normally implements Services, and what replaced it here?**
   `kube-proxy` (with iptables rules). Here Cilium's eBPF programs replace it.
3. **Is `10.244.1.77` a Pod IP, a Service IP, or a node IP?**
   A Pod IP (it's inside `10.244.0.0/16`).
4. **How many addresses does a `/24` contain?** 256.
5. **Who chose the node IP `172.18.0.4`: Kubernetes, Cilium or Docker?**
   Docker, from its `kind` network. Kubernetes only reads node IPs.
6. **`kube-apiserver` and `etcd` both show `172.18.0.4`. Why don't they clash?**
   They're `hostNetwork` Pods sharing the node's IP, but they listen on different ports (`6443` and `2379/2380`).
7. **Why was CoreDNS `Pending` before Cilium, while `kube-apiserver` was already `Running`?**
   CoreDNS is a normal Pod and needs a Pod IP from the CNI. `kube-apiserver` is a hostNetwork static Pod: it uses the node's network and needs no CNI.
8. **A teammate wants to open Hubble UI (`10.244.1.137`) from their browser. What do you tell them?**
   Pod IPs aren't reachable from outside and change on restart: use `kubectl -n kube-system port-forward svc/hubble-ui 12000:80` (or expose it with a Service/Ingress).
9. **Pods resolve DNS through `10.96.0.10`. Which Pod has that IP?**
   None. It's the `kube-dns` **Service** IP; it forwards to the CoreDNS Pods, whatever their Pod IPs are today.

</details>

---

**Next →** [Module 01: Linux Networking Basics — Build "Pod Networking" by Hand](../01-linux-networking/README.md)
