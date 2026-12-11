# Module 00 — Build Your Lab: a 3-Node Cluster on Your Laptop

> **Goal:** by the end of this module you have a real, multi-node Kubernetes cluster running on your laptop, with **Cilium** as the network plugin (CNI), **no kube-proxy**, and **Hubble** ready to show you every packet. You will build it **by hand, one step at a time**, and understand what each step does.

![What kind builds on your laptop](../docs/images/kind-cluster.svg)

---

## What you will learn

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

## Step 1 — Get the course code and install the tools

First, download this course to your laptop. **Every command in every module runs from this folder** (the repository root):

```bash
git clone https://github.com/vellankikoti/k8s-networking-zero-to-hero.git
cd k8s-networking-zero-to-hero
```

> Already cloned it earlier? Just `cd k8s-networking-zero-to-hero` and run `git pull` to get the latest version.

Now the tools:

| Tool | What it is for |
|---|---|
| `docker` | Runs the containers that pretend to be nodes |
| `kind` | Creates the cluster from those containers |
| `kubectl` | Talks to Kubernetes |
| `helm` | Installs packaged apps (Emissary, Tetragon) |
| `cilium` | Installs and inspects Cilium |
| `hubble` | Watches network flows |
| `linkerd` | Service mesh CLI (Module 11) |

One command installs whatever is missing (Linux `amd64`/`arm64` or macOS):

```bash
chmod +x scripts/*.sh
./scripts/install-prereqs.sh
```

> **Linux + fresh Docker install?** The script adds you to the `docker` group so you don't need `sudo`. Linux only applies new group membership to *new* login sessions, so your *current* terminal can't use `docker` yet. `./scripts/setup-cluster.sh` handles this by itself. If you want to type `docker`/`kind` commands by hand, run `newgrp docker` once (or log out and back in). If Docker was already set up, you can ignore this.

Check everything:

```bash
docker version --format '{{.Server.Version}}'
kind version
kubectl version --client
helm version --short
cilium version --client
hubble version
```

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
