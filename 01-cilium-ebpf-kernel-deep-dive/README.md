# Module 01: Pod Networking & How Cilium eBPF Works at the Linux Kernel Level

## The Funny Analogy: "The VIP Express Tunnel Inside the Airport"
Imagine a packet is a passenger trying to get from Gate A (Pod A) to Gate B (Pod B).

- **Traditional Linux Networking (`iptables` + Linux Bridge):** Every passenger has to walk out of the gate, go through 4 security checkpoints, stand in a single-file line while a guard reads a 10,000-line paper rulebook (`iptables`), take a slow shuttle bus (Linux bridge), and walk to Gate B.
- **Cilium + eBPF:** You install a super-smart, tamper-proof microchip **directly inside the airport's underground conveyor belt (the Linux Kernel)**. The millisecond a passenger steps out of Gate A, the microchip checks their digital badge in nanoseconds and shoots them through a direct pneumatic tube straight to Gate B—skipping the security lines and shuttle buses completely!

---

## What Is eBPF Really? (No Hand-Waving!)

**eBPF (extended Berkeley Packet Filter)** lets you run tiny, custom programs **inside the Linux kernel** without changing kernel source code and without loading dangerous kernel modules that can blue-screen (kernel panic) your server.

Here is the 4-step lifecycle of every Cilium eBPF program:

1. **Write & Compile:** Cilium compiles C code into eBPF bytecode (tailored dynamically to your node's exact config—if IPv6 is off, IPv6 code is literally compiled out!).
2. **The In-Kernel Verifier (The Strict Bouncer):** Before the Linux kernel runs a single instruction, the **eBPF Verifier** mathematically proves the program:
   - Cannot enter an infinite loop (must terminate).
   - Cannot read out-of-bounds kernel memory.
   - Cannot crash the kernel.
3. **JIT Compilation:** Once verified, the kernel's **Just-In-Time (JIT) compiler** translates the eBPF bytecode into native CPU machine code (x86_64 / ARM64). It runs at **native hardware speed**.
4. **BPF Maps (Shared Memory):** eBPF programs store routing tables, load-balancer backends, connection tracking (`conntrack`), and security policies in ultra-fast kernel **BPF Maps** (hash tables, ring buffers, LRU caches). User-space (`cilium-agent`) updates these maps atomically—zero packet drops, zero restarts!

---

## The 3 Kernel Hooks That Make Cilium Unstoppable

When a packet moves through a Linux node, Cilium attaches eBPF programs to three strategic kernel hooks:

1. **XDP (eXpress Data Path) — *At the NIC Driver***
   - Runs at the earliest possible moment when a packet hits the network card—**before the kernel even allocates a memory structure (`sk_buff`)**.
   - Perfect for dropping DDoS attacks and malformed packets at tens of millions of packets per second.
2. **TC / `tcx` (Traffic Control) — *At Every Pod's Virtual Cable***
   - Every Pod has its own **Linux Network Namespace** (private IP + routing table) connected to the host via a **`veth` pair** (or modern **`netkit`** device on newer kernels).
   - Cilium attaches an eBPF program to the host side (`lxc...`) of each Pod's virtual cable. The moment a packet leaves the Pod, eBPF enforces **identity-based security**, performs NAT/encapsulation, and redirects it straight to the destination interface—bypassing legacy `iptables`!
3. **Socket Layer (`cgroup/connect`, `sockops`) — *Before Packets Even Exist***
   - Intercepts `connect()` system calls when an application opens a TCP/UDP connection, redirecting ClusterIPs straight to Pod IPs at the socket layer!

---

## Hands-On Lab: Watch Cross-Node Pod Networking & Kernel State

### Step 1: Deploy Pods on TWO Different Worker Nodes
```bash
kubectl apply -f 01-cilium-ebpf-kernel-deep-dive/pod-cross-node.yaml
kubectl wait --for=condition=Ready pod/web pod/client --timeout=90s
kubectl get pods -o wide
```
Notice `web` is on `k8s-net-hero-worker` and `client` is on `k8s-net-hero-worker2`—two different nodes with different `/24` Pod CIDRs!

### Step 2: Inspect the Pod's Private Network Namespace
```bash
kubectl exec -it client -- ip addr
kubectl exec -it client -- ip route
```
You'll see `eth0@ifXX`—that `@ifXX` is the other end of the virtual Ethernet cable (`veth`) plugged into the host node!

### Step 3: Talk Across Nodes Without NAT
```bash
WEB_IP=$(kubectl get pod web -o jsonpath='{.status.podIP}')
kubectl exec -it client -- ping -c 3 "$WEB_IP"
kubectl exec -it client -- curl -s "http://${WEB_IP}" | head -n 5
```

### Step 4: Peek Inside Cilium's Brain (Security Identities & Tunneling)
Unlike traditional firewalls that rely on fragile Pod IPs (which change every time a Pod restarts), Cilium assigns every Pod label-set a **numeric Security Identity**. Look at the live Cilium endpoints on the node:

```bash
kubectl -n kube-system exec ds/cilium -- cilium-dbg endpoint list
```
Check how Cilium encapsulates cross-node traffic (VXLAN or Geneve):
```bash
cilium config view | grep -E "tunnel|routing-mode|ipam"
```
And check the actual eBPF datapath status on a node:
```bash
kubectl -n kube-system exec ds/cilium -- cilium-dbg status --brief
```

### Clean Up
```bash
kubectl delete -f 01-cilium-ebpf-kernel-deep-dive/pod-cross-node.yaml
```

Next up: **[Module 02: Services & Killing `kube-proxy` with eBPF](../02-services-and-ebpf-loadbalancing/README.md)**
