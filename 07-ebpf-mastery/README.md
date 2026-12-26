# Module 07 — eBPF Mastery: From "What Is It?" to Rewriting Packets in the Kernel

> **Goal:** understand eBPF from zero: what it is, why it's safe, how programs, maps and hooks fit together. Then get your hands dirty: **explore Cilium's 800+ eBPF programs** on a live node, **write, load and attach your own XDP program** that counts and drops a Pod's packets, watch the **verifier reject** unsafe code, **trace every TCP connection** with bpftrace, and see how **Tetragon** can watch and even **kill** processes from the kernel.

![eBPF lifecycle](../docs/images/ebpf-lifecycle.svg)

> 📥 **Landed here directly?** Get the course code first; every command below runs from the repository root:
>
> ```bash
> git clone https://github.com/vellankikoti/k8s-networking-zero-to-hero.git
> cd k8s-networking-zero-to-hero
> ```
>
> No cluster yet? Build it in [Module 00](../00-setup/README.md): install each tool by hand (Step 1), then create the cluster (Steps 2–6). Already know how? `./scripts/setup-cluster.sh` does Steps 3–5 in one go.

---

> 🎬 **See it move first:** [eBPF redirect between Pods](https://network.learnk8s.in/animations/#same-node) · [eBPF socket load balancing](https://network.learnk8s.in/animations/#service). Step through the packet's journey and watch its headers change, then come back and prove it here. (Offline: open `docs/animations/index.html` from your clone.)

## What you will learn

- [ ] What eBPF is, in plain English
- [ ] The life of an eBPF program: **C → bytecode → verifier → JIT → hook**
- [ ] **Maps**: how kernel programs and user space share data
- [ ] **Hooks**: XDP, TC/TCX, cgroup/socket, tracepoints, kprobes
- [ ] How to inspect **every eBPF program Cilium loaded** with `bpftool`
- [ ] Write an **XDP program** that counts packets and drops `ping` on demand
- [ ] Why the **verifier** rejects unsafe programs (and see it happen)
- [ ] **bpftrace**: live kernel tracing in one line
- [ ] **Tetragon**: security observability and in-kernel enforcement

---

## The story: the airport security guard who can be reprogrammed ✈️

The Linux kernel is a huge airport. Every packet, file open and process start passes through checkpoints inside it. Changing the airport's rules used to mean **rebuilding the airport** (writing a kernel module, rebooting, praying it doesn't crash).

**eBPF** lets you **hand a small rulebook to a guard at any checkpoint** while the airport keeps running:

- Before the guard accepts the rulebook, an **inspector** (the **verifier**) reads every line: "Does it always finish? Does it only touch what it's allowed to? Can it crash anything?" If not: rejected.
- The rulebook is translated into the guard's native language (**JIT** compiler) so it runs at full speed.
- Guards write notes in shared **lockers** (**maps**) that the control room (user space) can read and write.

Cilium is the airport's security company: it hands out hundreds of rulebooks to guards at every door of every Pod.

---

## 🎙️ Watch it live

> 🧭 **See it as an animation:** [Network Explorer, Lesson 10: The programs inside the kernel](https://network.learnk8s.in/explorer/?lesson=ebpf) lists the eBPF programs on every cable of a real node, reads Cilium's maps and traces a drop to its source line.

Keep the **live network console** open next to your terminal while you do this module: run `./scripts/visual-lab.sh up` from the course folder and open <http://localhost:8080> ([what it is](../big-picture/README.md#stop-0-build-the-lab-5-minutes)). Every connection your commands cause shows up there as one plain-English line. Press **— mark —** before a command to see exactly what *that* command did.

- Everything the console shows comes from the eBPF programs you'll read in this module: Cilium's programs on each `lxc` cable report every packet to Hubble, and the narrator just tells it in words.
- When you attach your own programs (Part 5 onward), compare: your bpftrace output and the console are looking at the **same** packets from two angles.

---

## Part 1 — eBPF in 5 minutes of theory

### What is it?

**eBPF** (extended Berkeley Packet Filter) is a tiny, safe **virtual machine inside the Linux kernel**. You write small programs (usually in restricted C), and the kernel runs them **when an event happens**: a packet arrives, a function is called, a process starts.

| Without eBPF | With eBPF |
|---|---|
| Change kernel behaviour = kernel module (can crash the machine) | Verified programs that **cannot** crash the kernel |
| Packet processing via long iptables chains | Purpose-built programs + hash maps |
| Observability = sampling, logs, guessing | See **every** event, as it happens, with context |
| Reboot / reload to change rules | Swap programs and map entries **live** |

### The life of a program

| Step | What happens | Tool |
|---|---|---|
| 1. Write | Restricted C (no unbounded loops, no arbitrary pointers) | your editor |
| 2. Compile | C → **eBPF bytecode** in an ELF `.o` file | `clang -target bpf` |
| 3. Load | User space hands bytecode to the kernel via the `bpf()` system call | `bpftool`, libbpf, cilium-agent |
| 4. **Verify** | Kernel checks **every possible path**: bounds, termination, allowed helpers, types | the verifier |
| 5. JIT | Bytecode → native x86/ARM machine code | the kernel JIT |
| 6. Attach | Program is hooked to an event (a device, a cgroup, a tracepoint...) | `bpftool net attach`, `ip link`, ... |
| 7. Run | Runs on every event, nanoseconds each. Reads/writes **maps** | — |

### Maps: shared lockers

Programs forget everything between runs. **Maps** are key/value stores that keep state and are shared between eBPF programs and user space.

| Map type | Like | Cilium uses it for |
|---|---|---|
| `HASH` | a dictionary | Services → backends, conntrack, policy |
| `ARRAY` | a fixed-size array | config, counters |
| `LRU_HASH` | a dictionary that evicts old entries | connection tracking, NAT |
| `PERCPU_*` | one copy per CPU (no locking) | metrics |
| `LPM_TRIE` | longest-prefix match (CIDRs!) | IP → identity cache |
| `RINGBUF` / `PERF_EVENT_ARRAY` | a conveyor belt to user space | Hubble events |
| `PROG_ARRAY` | a table of other programs (tail calls) | chaining big programs |

### Hooks: where programs can sit

![eBPF hooks](../docs/images/ebpf-hooks.svg)

| Hook | When it fires | Can it change things? | Used for |
|---|---|---|---|
| **XDP** | The earliest point: packet just arrived at the driver, before the kernel allocates anything | Drop / pass / redirect / rewrite | DDoS protection, fast load balancers |
| **TC / TCX** (ingress, egress) | Packet entering or leaving a device, with full kernel metadata | Drop / rewrite / redirect | **Cilium's main datapath**: policy, LB, NAT, encapsulation |
| **cgroup / socket** (`connect`, `sendmsg`, `bind`...) | A process calls a socket system call | Change destination before any packet exists | Cilium's socket-level Service LB |
| **Tracepoints** | Stable, documented kernel events (e.g. `sock:inet_sock_set_state`) | Observe only | bpftrace, monitoring |
| **kprobes / fentry** | Almost any kernel function | Observe (and with some helpers, send signals) | Tetragon, deep debugging |
| **uprobes** | A function in a user-space program (e.g. OpenSSL `SSL_write`) | Observe | Seeing data before encryption |
| **LSM** | Security decision points | Allow / deny | Runtime security |

### What can't eBPF do?

- Programs must **finish** (bounded loops only) and are limited in size (1 million verified instructions).
- They can only call approved **helper functions** (no random kernel functions, no sleeping in most hooks).
- Every memory access must be **proven safe** in advance. This is what makes them safe and why writing them takes practice.

---

## Part 2 — Set up your eBPF workbench

We'll use a privileged Pod on the `worker` node (next to `pod-a` and `pod-b`). It uses the Cilium image because it already includes `clang` and `bpftool`.

```bash
kubectl apply -f 07-ebpf-mastery/labs/ebpf-lab.yaml
kubectl -n kube-system wait --for=condition=Ready pod/ebpf-lab
LAB="kubectl -n kube-system exec -i ebpf-lab --"
$LAB bpftool version
```

> 💡 `$LAB` is just a shortcut: a variable holding the long `kubectl ... exec` command, so `$LAB bpftool ...` runs `bpftool` inside the workbench Pod. Later blocks set it again on their first line, so each one works even in a new terminal.

```text
bpftool v7.7.0
using libbpf v1.7
```

> 🧠 **kind fact:** all kind "nodes" are containers on **one** Linux kernel (your laptop's / Docker VM's). eBPF programs live in the kernel, so `bpftool` in this Pod sees programs loaded by **all three** nodes' Cilium agents. On real servers, each node has its own kernel.

You also need `pod-a` and `pod-b` from Module 02 and the Hubble port-forward.

---

## Part 3 — Explore Cilium's eBPF programs on a live node

### How many programs are running?

```bash
LAB="kubectl -n kube-system exec -i ebpf-lab --"
$LAB sh -c 'bpftool prog show | grep -oE "^[0-9]+: [a-z_]+" | awk "{print \$2}" | sort | uniq -c'
```

```text
      6 cgroup_skb
      6 cgroup_sock
     12 cgroup_sock_addr
    804 sched_cls
      6 tracing
```

Hundreds of `sched_cls` programs: these are **TC programs**, one set per Pod interface (and per node), with tail calls splitting big logic into many small programs.

### What's attached to a Pod's cable?

Find `pod-a`'s host-side `lxc` interface (the "follow the cable" trick from Module 02):

```bash
LAB="kubectl -n kube-system exec -i ebpf-lab --"
IDX=$(kubectl exec pod-a -- cat /sys/class/net/eth0/iflink)
LXC=$($LAB ip -o link | awk -F': ' -v i=$IDX '$1==i{print $2}' | cut -d@ -f1)
echo $LXC
$LAB bpftool net show dev $LXC
```

```text
lxcb33bcef9156f
xdp:

tc:
lxcb33bcef9156f(75) tcx/ingress cil_from_container prog_id 2452 link_id 74
```

`cil_from_container` runs on **every packet leaving pod-a** (it's "ingress" from the host's point of view: the packet enters the host side of the veth). This is where Cilium does Service load balancing, policy checks and the decision "local Pod or VXLAN tunnel?".

And on the node's real network card:

```bash
LAB="kubectl -n kube-system exec -i ebpf-lab --"
$LAB bpftool net show dev eth0
```

```text
tc:
eth0(2) tcx/ingress cil_from_netdev prog_id 2484 link_id 33
eth0(2) tcx/egress cil_to_netdev prog_id 2485 link_id 34
```

| Program | Where | Job |
|---|---|---|
| `cil_from_container` | Pod's `lxc`, ingress | Packets **from** a Pod: LB, egress policy, routing |
| `cil_to_container` | (tail-called / to Pod) | Packets **to** a Pod: ingress policy |
| `cil_from_netdev` / `cil_to_netdev` | Node `eth0` | NodePort, host firewall, masquerading |
| `cil_from_overlay` / `cil_to_overlay` | `cilium_vxlan` | Decapsulate / encapsulate tunnel traffic |
| `cil_sock4_connect` etc. | cgroup | Socket-level Service LB (`connect()` rewrite) |

### The maps: Cilium's brain

```bash
CILIUM_WORKER=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o name)
kubectl -n kube-system exec $CILIUM_WORKER -c cilium-agent -- cilium-dbg map list | head -12
```

```text
Name                       Num entries   Num errors   Cache enabled
cilium_lb4_reverse_nat     46            0            true
cilium_lb4_affinity        2             0            true
cilium_ct4_global          7961          0            true
cilium_ct_any4_global      5583          0            true
cilium_policy_v3_00158     13            0            true
...
```

| Map | What's inside | You saw it in |
|---|---|---|
| `cilium_lb4_services_v2` / `_backends_v3` | Service frontends and backends | Module 05 (`cilium-dbg bpf lb list`) |
| `cilium_lb4_reverse_nat` | How to rewrite replies back to the Service IP | Module 05 |
| `cilium_ct4_global` | Connection tracking: every live connection | below |
| `cilium_ipcache` | IP → security identity → node | Module 03 (`bpf ipcache get`) |
| `cilium_lxc` | Local Pod endpoints | Module 03 (`bpf endpoint list`) |
| `cilium_policy_v3_<endpoint>` | Per-Pod allowed identities/ports | Module 09 |

See the **Service translation** from Module 05 recorded in the conntrack map:

```bash
CILIUM_WORKER=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o name)
POD_A=$(kubectl get pod pod-a -o jsonpath='{.status.podIP}')
SVC_IP=$(kubectl get svc kitchen -o jsonpath='{.spec.clusterIP}')
kubectl exec pod-a -- curl -s -o /dev/null kitchen
# pod-a's connections to the kitchen Service, as Cilium remembers them
kubectl -n kube-system exec $CILIUM_WORKER -c cilium-agent -- \
  cilium-dbg bpf ct list global | grep "SVC $POD_A:.* -> $SVC_IP:80" | head -2
```

```text
TCP SVC 10.244.2.110:45958 -> 10.96.143.30:80 expires=3946 ... RevNAT=52 ... BackendID=68
```

That line says: "pod-a's connection to the kitchen Service (ID 52) was sent to backend #68". That's the **per-connection** load balancing decision, stored in a map.

### Watch the datapath live: `cilium-dbg monitor`

The eBPF programs send events to user space through a ring buffer. Watch them raw (Hubble is the pretty version of this):

```bash
CILIUM_WORKER=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o name)
kubectl -n kube-system exec $CILIUM_WORKER -c cilium-agent -- cilium-dbg monitor --type trace &
sleep 2                                     # let the monitor connect first
kubectl exec pod-a -- curl -s -o /dev/null kitchen
sleep 2                                     # let the events arrive
kill %1
```

---

## Part 4 — Lab: write your own XDP program 🛠️

Read [`labs/xdp_lab.c`](./labs/xdp_lab.c). It is ~70 lines and does two things:

1. Counts every IPv4 packet by protocol (ICMP=1, TCP=6, UDP=17) in a map called `proto_count`.
2. **Drops ICMP** (ping) when a "control panel" map `xdp_config[0]` is set to `1`.

Key parts:

```c
if (data + 14 > data_end)        // "prove" the Ethernet header is inside the packet
    return XDP_PASS;
...
__u32 proto = data[14 + 9];      // byte 9 of the IPv4 header = protocol
__u64 *count = bpf_map_lookup_elem(&proto_count, &proto);
if (count) __sync_fetch_and_add(count, 1);
...
if (drop_ping && *drop_ping == 1 && proto == 1)
    return XDP_DROP;             // ping never leaves the Pod's cable
```

### Step 1 — Copy and compile

```bash
LAB="kubectl -n kube-system exec -i ebpf-lab --"
$LAB sh -c 'cat > /tmp/xdp_lab.c' < 07-ebpf-mastery/labs/xdp_lab.c
$LAB sh -c 'cat > /tmp/xdp_bad.c' < 07-ebpf-mastery/labs/xdp_bad.c
$LAB sh -c 'cd /tmp && clang -O2 -g -target bpf -c xdp_lab.c -o xdp_lab.o && clang -O2 -g -target bpf -c xdp_bad.c -o xdp_bad.o && ls -l *.o'
```

```text
-rw-r--r-- 1 root root 4200 Dec 10 03:52 xdp_bad.o
-rw-r--r-- 1 root root 7488 Dec 10 03:52 xdp_lab.o
```

### Step 2 — Meet the verifier 👮

[`labs/xdp_bad.c`](./labs/xdp_bad.c) reads the IP protocol byte **without** checking that the packet is long enough. It compiles fine. Now try to load it:

<!-- test: fails -->
```bash
LAB="kubectl -n kube-system exec -i ebpf-lab --"
$LAB bpftool prog load /tmp/xdp_bad.o /sys/fs/bpf/xdp_bad type xdp
```

```text
1: (71) r1 = *(u8 *)(r1 +23)
invalid access to packet, off=23 size=1, R1(id=0,off=23,r=0)
R1 offset is outside of the packet
processed 2 insns (limit 1000000) ...
libbpf: prog 'xdp_bad': failed to load: -EACCES
Error: failed to load object file
```

The kernel refused: "you read byte 23 but never proved the packet has 23 bytes". A tiny 14-byte packet could make it read random memory. **This is why eBPF is safe**: unsafe programs never run.

### Step 3 — Load the good program

```bash
LAB="kubectl -n kube-system exec -i ebpf-lab --"
$LAB bpftool prog load /tmp/xdp_lab.o /sys/fs/bpf/xdp_lab type xdp pinmaps /sys/fs/bpf/xdp_lab_maps
$LAB bpftool prog show pinned /sys/fs/bpf/xdp_lab
$LAB ls /sys/fs/bpf/xdp_lab_maps
```

```text
4864: xdp  name xdp_lab  tag 0ef02bb467f7fd3a  gpl
	loaded_at 2026-12-10T03:52:54+0000  uid 0
	xlated 400B  jited 247B  memlock 4096B  map_ids 3453,3454
proto_count
xdp_config
```

`xlated 400B` = verified bytecode, `jited 247B` = native machine code. **Pinning** in `/sys/fs/bpf` keeps the program and maps alive after `bpftool` exits.

### Step 4 — Attach it to pod-a's cable

```bash
LAB="kubectl -n kube-system exec -i ebpf-lab --"
IDX=$(kubectl exec pod-a -- cat /sys/class/net/eth0/iflink)
LXC=$($LAB ip -o link | awk -F': ' -v i=$IDX '$1==i{print $2}' | cut -d@ -f1)
$LAB bpftool net attach xdpgeneric pinned /sys/fs/bpf/xdp_lab dev $LXC
$LAB bpftool net show dev $LXC
```

```text
xdp:
lxcb33bcef9156f(75) generic id 4864

tc:
lxcb33bcef9156f(75) tcx/ingress cil_from_container prog_id 2452 link_id 74
```

Your program now runs **before** Cilium's, on every packet `pod-a` sends. (`xdpgeneric` = XDP in software mode, which works on veth devices; physical NICs support faster "native" XDP.)

### Step 5 — Ping works, and gets counted

```bash
LAB="kubectl -n kube-system exec -i ebpf-lab --"
POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
kubectl exec pod-a -- ping -c3 -W1 $POD_B
$LAB bpftool map lookup pinned /sys/fs/bpf/xdp_lab_maps/proto_count key 1 0 0 0
```

```text
3 packets transmitted, 3 received, 0% packet loss
{
    "key": 1,
    "value": 3
}
```

(Keys are 4 bytes, little-endian: `1 0 0 0` = protocol 1 = ICMP.)

### Step 6 — Flip the switch: drop ping, from user space, live

```bash
LAB="kubectl -n kube-system exec -i ebpf-lab --"
POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
$LAB bpftool map update pinned /sys/fs/bpf/xdp_lab_maps/xdp_config key 0 0 0 0 value 1 0 0 0
kubectl exec pod-a -- ping -c3 -W1 $POD_B || echo "✋ every ping dropped: the switch works"
kubectl exec pod-a -- curl -s -o /dev/null -w "%{http_code}\n" $POD_B
$LAB bpftool map lookup pinned /sys/fs/bpf/xdp_lab_maps/proto_count key 1 0 0 0
```

```text
3 packets transmitted, 0 received, 100% packet loss
200
{
    "key": 1,
    "value": 6
}
```

🎯 **Ping dies, HTTP still works**, and the counter shows the 3 dropped pings were still seen. You just changed kernel networking behaviour **without restarting anything**, by writing one number into a map. This is exactly how Cilium applies a new network policy: it updates map entries, and the already-loaded programs immediately behave differently.

Check the TCP counter too (`key 6 0 0 0`) and UDP (`key 17 0 0 0` — DNS queries).

### Step 7 — Clean up

```bash
LAB="kubectl -n kube-system exec -i ebpf-lab --"
IDX=$(kubectl exec pod-a -- cat /sys/class/net/eth0/iflink)
LXC=$($LAB ip -o link | awk -F': ' -v i=$IDX '$1==i{print $2}' | cut -d@ -f1)
POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
$LAB bpftool map update pinned /sys/fs/bpf/xdp_lab_maps/xdp_config key 0 0 0 0 value 0 0 0 0
$LAB bpftool net detach xdpgeneric dev $LXC
$LAB rm -rf /sys/fs/bpf/xdp_lab /sys/fs/bpf/xdp_lab_maps
kubectl exec pod-a -- ping -c2 -W1 $POD_B
```

> 💡 Dropping pings with XDP sounds silly, but the same 70 lines, extended, are how companies drop **millions of DDoS packets per second** per core before the kernel spends any effort on them.

---

## Part 5 — bpftrace: "awk for the kernel" 🔍

**bpftrace** writes, compiles, loads and attaches eBPF programs from a one-line script, then prints the results.

```bash
kubectl apply -f 07-ebpf-mastery/labs/bpftrace.yaml
kubectl -n kube-system wait --for=condition=Ready pod/bpftrace
BT="kubectl -n kube-system exec -i bpftrace --"
```

> bpftrace may print a warning about `RLIMIT_MEMLOCK`. It's harmless.

### One-liner 1 — Who is opening network connections?

```bash
BT="kubectl -n kube-system exec -i bpftrace --"
$BT bpftrace -e 'tracepoint:syscalls:sys_enter_connect { @[comm] = count(); } interval:s:10 { exit(); }' &
kubectl exec pod-a -- curl -s -o /dev/null kitchen
wait
```

```text
@[kubectl]: 4
@[envoy]: 7
@[linkerd2-proxy]: 12
@[coredns]: 12
@[cilium-agent]: 15
@[curl]: 24
@[kubelet]: 74
```

Every process on the kernel that called `connect()` in 10 seconds, counted **in the kernel** (`@` is a map!). Why does one `curl` call `connect()` several times? DNS! It "connects" UDP sockets to the nameserver for each of the search-domain queries from Module 06.

### One-liner 2 — Watch every TCP connection, live

[`labs/tcp-watch.bt`](./labs/tcp-watch.bt) hooks the stable tracepoint `sock:inet_sock_set_state`, which fires on every TCP state change:

<!-- test: timeout 20 -->
```bash
BT="kubectl -n kube-system exec -i bpftrace --"
$BT sh -c 'cat > /tmp/tcp-watch.bt' < 07-ebpf-mastery/labs/tcp-watch.bt
$BT bpftrace /tmp/tcp-watch.bt
```

In another terminal:

```bash
kubectl exec pod-a -- curl -s -o /dev/null -w "%{http_code}\n" http://$(kubectl get pod pod-c -o jsonpath='{.status.podIP}')
```

```text
CONNECT   curl         10.244.2.139:0 -> 10.244.1.143:80
ACCEPTED  (server)     10.244.1.143:80 <- 10.244.2.139:51234
```

You see the client side (`curl` in pod-a) **and** the server side (nginx in pod-c, on another "node") — because on kind, all nodes share one kernel. Press `Ctrl-C` to stop.

### One-liner 3 — Why are packets being dropped?

```bash
BT="kubectl -n kube-system exec -i bpftrace --"
$BT bpftrace -e 'tracepoint:skb:kfree_skb { @drop_reason[args->reason] = count(); } interval:s:10 { exit(); }'
```

The kernel records a **reason code** for every dropped packet (`enum skb_drop_reason`: e.g. `NO_SOCKET`, `NETFILTER_DROP`, `TCP_INVALID_SEQUENCE`). Map numbers to names with `grep -n` in your kernel's `include/net/dropreason-core.h`. Newer bpftrace versions print the names for you.

### More one-liners to try

```bash
# Bytes sent per process
BT="kubectl -n kube-system exec -i bpftrace --"
$BT bpftrace -e 'tracepoint:net:net_dev_queue { @bytes[comm] = sum(args->len); } interval:s:10 { exit(); }'

# New processes started anywhere (great for "what is this container doing?")
$BT bpftrace -e 'tracepoint:sched:sched_process_exec { printf("%s -> %s\n", comm, str(args->filename)); } interval:s:10 { exit(); }'

# DNS-style UDP sends by process
$BT bpftrace -e 'tracepoint:syscalls:sys_enter_sendto { @[comm] = count(); } interval:s:5 { exit(); }'

# List every tracepoint about TCP
$BT bpftrace -l 'tracepoint:tcp:*'
```

> **Tracepoints vs kprobes:** tracepoints are stable, documented hooks. **kprobes** can attach to almost **any** kernel function (e.g. `kprobe:tcp_connect`), more powerful but they can change between kernel versions. Some locked-down kernels (and some cloud sandboxes) disable kprobes; tracepoints usually still work.

---

## Part 6 — Tetragon: watch and enforce at the kernel level 🛡️

**Tetragon** (a sister project of Cilium) uses eBPF kprobes/tracepoints/LSM hooks to report **security events with Kubernetes context** (namespace, Pod, container, binary, parent process) and can **block or kill** in the kernel — before the action completes.

> ⚠️ Tetragon requires a kernel with **kprobes** enabled (`/sys/kernel/tracing/kprobe_events` must exist). Standard Linux and Docker Desktop kernels have them. If the Tetragon Pod crash-loops with a kprobe error, your environment doesn't support it — read along instead.

### Install

```bash
helm repo add cilium https://helm.cilium.io
helm repo update
helm install tetragon cilium/tetragon -n kube-system --version 1.8.0
kubectl -n kube-system rollout status ds/tetragon
```

### See every process in pod-a (no policy needed)

```bash
# each node has its own Tetragon, which only sees that node: use the one next to pod-a
TETRA=$(kubectl -n kube-system get pod -l app.kubernetes.io/name=tetragon \
  --field-selector spec.nodeName=$(kubectl get pod pod-a -o jsonpath='{.spec.nodeName}') -o name)
kubectl -n kube-system exec $TETRA -c tetragon -- tetra getevents -o compact --pods pod-a &
sleep 3                                   # let the event stream connect
kubectl exec pod-a -- curl -s -o /dev/null kitchen
sleep 3                                   # let the events arrive
kill %1                                   # stop watching
```

You'll see `🚀 process default/pod-a /usr/bin/curl kitchen` and `💥 exit` events, with the full command line.

### Policy 1 — Observe every outgoing TCP connection

[`labs/tetragon-watch-connect.yaml`](./labs/tetragon-watch-connect.yaml) hooks the kernel function `tcp_connect` and reports the socket (source, destination, ports):

```bash
kubectl apply -f 07-ebpf-mastery/labs/tetragon-watch-connect.yaml
sleep 3                                   # Tetragon loads the new kprobe
# each node has its own Tetragon, which only sees that node: use the one next to pod-a
TETRA=$(kubectl -n kube-system get pod -l app.kubernetes.io/name=tetragon \
  --field-selector spec.nodeName=$(kubectl get pod pod-a -o jsonpath='{.spec.nodeName}') -o name)
kubectl -n kube-system exec $TETRA -c tetragon -- tetra getevents -o compact --pods pod-a &
sleep 3                                   # let the event stream connect
kubectl exec pod-a -- curl -s -o /dev/null kitchen
sleep 3                                   # let the events arrive
kill %1                                   # stop watching
```

The event stream shows `🔌 connect default/pod-a /usr/bin/curl tcp 10.244.2.110:45958 -> 10.244.1.149:80`: **which binary**, in **which Pod**, connected **where** — note the destination is already the **backend Pod**, because Cilium translated the Service IP at the socket layer.

### Policy 2 — Kill a "reverse shell" in the kernel 💀

[`labs/tetragon-kill-bad-connect.yaml`](./labs/tetragon-kill-bad-connect.yaml): if **any process** in a Pod labeled `app=pod-a` calls `tcp_connect` to **port 4444**, send it `SIGKILL`.

```bash
POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
kubectl apply -f 07-ebpf-mastery/labs/tetragon-kill-bad-connect.yaml
sleep 3                                   # Tetragon loads the new policy
# each node has its own Tetragon, which only sees that node: use the one next to pod-a
TETRA=$(kubectl -n kube-system get pod -l app.kubernetes.io/name=tetragon \
  --field-selector spec.nodeName=$(kubectl get pod pod-a -o jsonpath='{.spec.nodeName}') -o name)
kubectl -n kube-system exec $TETRA -c tetragon -- tetra getevents -o compact --pods pod-a &
sleep 3                                   # let the event stream connect
kubectl exec pod-a -- curl -s --max-time 3 http://$POD_B:4444; echo "exit code: $?"
sleep 3                                   # let the events arrive
kill %1                                   # stop watching
```

Expected: `exit code: 137` (128 + 9 = killed by SIGKILL), and the event stream shows the `tcp_connect` call followed by curl's exit with `SIGKILL`. The process died **inside the kernel**, before the connection attempt left the Pod. Normal traffic (`curl $POD_B`) still works.

Remove the policies:

```bash
kubectl delete -f 07-ebpf-mastery/labs/tetragon-kill-bad-connect.yaml \
               -f 07-ebpf-mastery/labs/tetragon-watch-connect.yaml
```

| Tool | Sees | Best for |
|---|---|---|
| **Hubble** | Network flows (L3/L4/L7), DNS, policy verdicts | "Who talks to whom, and was it allowed?" |
| **Tetragon** | Processes, syscalls, files, kernel functions | "Which **binary** did it, and stop it" |
| **bpftrace** | Anything, ad hoc | Debugging, one-off investigations |
| **bpftool** | Loaded programs and maps | "What eBPF is running here?" |

---

## Clean up

```bash
kubectl delete -f 07-ebpf-mastery/labs/bpftrace.yaml -f 07-ebpf-mastery/labs/ebpf-lab.yaml
helm uninstall tetragon -n kube-system     # if you installed it
```

---

## ✅ Recap

- eBPF = safe, verified, JIT-compiled programs that run **in the kernel** at **hooks**, sharing state via **maps**.
- Cilium attaches programs to every Pod interface (`cil_from_container`), node device, tunnel and cgroup, and keeps Services, conntrack, identities and policies in **maps**.
- You **wrote, verified, loaded and attached** an XDP program and changed its behaviour live via a map.
- The **verifier** rejected a program that could read outside the packet.
- **bpftrace** gives instant kernel visibility; **Tetragon** adds process context and in-kernel enforcement.

<details>
<summary><b>🧠 Quiz (click to see answers)</b></summary>

1. **Why can't an eBPF program crash the kernel like a buggy module?** The verifier proves every path is safe (bounds, termination, allowed helpers) before it runs.
2. **Which is earliest: XDP or TC?** XDP (driver level, before the kernel builds an `sk_buff`). TC runs later but has richer metadata.
3. **How did you make the XDP program start dropping ping without reloading it?** Wrote `1` into the `xdp_config` map from user space.
4. **Cilium updates a NetworkPolicy. Does it recompile programs?** Usually not: it updates **policy map** entries; programs read the new values immediately.
5. **Tracepoint or kprobe for a tool that must work across kernel upgrades?** Tracepoint (stable ABI).

</details>

---

**Next →** [Module 08: Observability — See Every Packet with Hubble, Prometheus and Grafana](../08-observability-hubble/README.md)
