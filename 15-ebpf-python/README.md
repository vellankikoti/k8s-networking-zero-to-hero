# Module 15 — eBPF with Python: Build Your Own Network X-Ray 🩻

> **Goal:** stop *using* eBPF tools and start **building** them. In five short labs you'll write Python programs that load eBPF into the Linux kernel and answer the questions every on-call engineer asks: *who is connecting where? how slow is it? is someone not answering? where did my packet die, and why?* The last lab combines them into your own mini-Hubble.

> **Take it after:** Module 07 (what eBPF is, hooks, maps, verifier). Module 14 helps but isn't required.

![Build your own X-ray](../docs/images/ebpf-python-xray.svg)

> 📥 **Landed here directly?** Get the course code first; every command below runs from the repository root:
>
> ```bash
> git clone https://github.com/vellankikoti/k8s-networking-zero-to-hero.git
> cd k8s-networking-zero-to-hero
> ```
>
> No cluster yet? Build it in [Module 00](../00-setup/README.md): install each tool by hand (Step 1), then create the cluster (Steps 2–6). Already know how? `./scripts/setup-cluster.sh` does Steps 3–5 in one go.

---

## What you will learn

- [ ] The **probe → filter → action → user space** pattern behind every eBPF tool
- [ ] How to drive eBPF from **Python** with bpftrace's JSON output (no kernel headers needed)
- [ ] **Tracepoints**: the kernel's stable, documented hooks for TCP and packet drops
- [ ] Track **TCP state changes** to catch new connections and time handshakes in microseconds
- [ ] Tell a **timeout** from a **refused** connection from inside the kernel
- [ ] Read the kernel's own **drop reasons** (`NO_SOCKET`, `NETFILTER_DROP`, `TC_INGRESS`, …)
- [ ] Combine everything into a **live network X-ray** and use it on your cluster

---

## The story: a doctor with an X-ray machine 🩺

`kubectl logs` is asking the patient how they feel. **eBPF is an X-ray.** You don't ask the application anything: you look *inside the kernel*, where every packet and every connection really happens, while it happens, without restarting anything.

In Module 07 you used finished tools (`bpftool`, one-line bpftrace, Tetragon). Here you build the machine yourself:

- **The kernel** (bpftrace's compiled eBPF) watches and counts. It's fast and tiny, and the verifier makes sure it can't crash anything.
- **Python** (on your laptop) receives the events, labels them (*"that IP is a Pod"*), keeps totals and prints a readable report.

That split, small eBPF in the kernel and smart logic in user space, is exactly how Cilium, Hubble, Falco, Pixie and Tetragon are built.

---

## 🎙️ Watch it live

> 🧭 **See it as an animation:** [Network Explorer, Lesson 13: eBPF with Python](https://network.learnk8s.in/explorer/?lesson=ebpf-python) runs this module's five tools on the course cluster and shows what each one caught.

Keep the **live network console** open next to your terminal while you do this module: run `./scripts/visual-lab.sh up` from the course folder and open <http://localhost:8080> ([what it is](../big-picture/README.md#stop-0-build-the-lab-5-minutes)). Every connection your commands cause shows up there as one plain-English line. Press **— mark —** before a command to see exactly what *that* command did.

- On the cluster, the console shows **what** connected; the small Python eBPF tools you'll write here answer the questions it can't, like **which process** inside a Pod opened the connection. Run both side by side.

---

## Part 0 — The pattern behind every eBPF tool (2 minutes)

Every lab script contains a small bpftrace program with the same four parts:

```text
tracepoint:sock:inet_sock_set_state          ← 1. PROBE: where in the kernel to attach
/args->oldstate == 7 && args->newstate == 2/  ← 2. FILTER: only these events (runs in the kernel)
{
  printf("%s\t%d\n", comm, args->dport);      ← 3. ACTION: what to record
}
                                              ← 4. USER SPACE: Python reads it as JSON
```

| Part | In the labs | Rule of thumb |
|---|---|---|
| **Probe** | Tracepoints `sock:inet_sock_set_state`, `tcp:tcp_retransmit_skb`, `skb:kfree_skb` | Prefer **tracepoints**: they're a stable kernel API. `kprobe`s attach to any function but can break between kernel versions. |
| **Filter** | `/args->family == 2/` (IPv4 only) | Filter in the kernel: every event you skip is one Python never has to process. |
| **Action** | `printf`, `@map[key] = count()`, `nsecs` | `printf` for events, maps for counting and for remembering state between events. |
| **User space** | `ebpf_py.events()` → Python dicts | Python adds meaning: names, Pod/Service classification, statistics. |

Once bpftrace is installed (Part 1, next), this shows all the arguments a tracepoint gives you:

<!-- test: skip bpftrace is installed in Part 1; the same command runs there -->
```bash
sudo bpftrace -lv tracepoint:sock:inet_sock_set_state
```

```text
tracepoint:sock:inet_sock_set_state
    const void * skaddr
    int oldstate
    int newstate
    __u16 sport
    __u16 dport
    __u16 family
    __u16 protocol
    __u8 saddr[4]
    __u8 daddr[4]
    ...
```

> 🧠 **Why bpftrace + Python and not `bcc`?** `bcc` compiles C at runtime and needs **kernel headers** installed for your exact kernel. Inside kind nodes, Docker Desktop VMs and many cloud images they aren't there, and you get `Unable to find kernel headers`. bpftrace uses **BTF** (a description of the kernel's types that ships inside modern kernels, `/sys/kernel/btf/vmlinux`), so it works on any kernel ≥ 5.x. Same eBPF, far fewer setup headaches.

---

## Part 1 — Set up your workbench

Pick **one** option.

### Option A — Linux laptop or VM (fastest)

```bash
sudo apt-get install -y bpftrace python3 iproute2 iptables curl   # Ubuntu/Debian; Fedora: sudo dnf install bpftrace iproute iptables curl
sudo bpftrace -e 'BEGIN { printf("eBPF works!\n"); exit(); }'
sudo bpftrace -lv tracepoint:sock:inet_sock_set_state    # the arguments from Part 0
```

> 🧠 **kind fact:** kind nodes are containers on **your laptop's kernel**. With Option A your scripts see your own processes **and** every Pod in the cluster. That's one kernel, seen from the top.

### Option B — any OS, through the cluster

Your Python runs on your laptop. The eBPF runs on the `worker` node through a privileged workbench Pod:

```bash
kubectl apply -f 15-ebpf-python/labs/bpftrace-pod.yaml
kubectl -n kube-system wait --for=condition=Ready pod/ebpf-py --timeout=300s    # installs bpftrace, ~1-2 min
export ON_NODE="kubectl -n kube-system exec -i ebpf-py --"
$ON_NODE bpftrace -e 'BEGIN { printf("eBPF works!\n"); exit(); }'
```

With `ON_NODE` set, every lab sends its eBPF program to the node instead of running it locally.

> 🔑 **No `sudo` needed in front of the labs.** Loading eBPF needs root. With Option A, the labs start `bpftrace` with `sudo` by themselves (you may be asked for your password once); with Option B the node Pod is already privileged. So every lab command is a plain `python3 ...`, whichever option you picked.

> 💡 You may see `couldn't set RLIMIT_MEMLOCK`. It's a harmless warning on modern kernels.

### The sandbox: a hand-built Pod (Linux only, optional)

To try each lab with **predictable** results before going to the cluster, create a fake "Pod" exactly like in Module 01: a network namespace at `10.244.9.10` with a web server on port **80**, a firewall that **silently drops** port **81**, and nothing on port **82**:

```bash
cd 15-ebpf-python/labs
sudo ./sandbox.sh up
```

```text
✅ 'pod1' is up at 10.244.9.10:  :80 answers, :81 is silently dropped, :82 is closed
✅ host web server on port 8088
```

Every "sandbox" output below was **captured for real** this way, on Ubuntu 24.04 with Linux 6.18 and bpftrace 0.20.

> All commands in the labs run from `15-ebpf-python/labs`.

Start Hubble's connection (it lets the `hubble` command see flows; harmless if it's already running from an earlier module):

```bash
cilium hubble port-forward &      # Hubble Relay on localhost:4245
sleep 3                           # give it a moment to start listening
hubble status
```

---

## Lab 1 — The Snitch 🕵️: who connects where?

**Question:** *Which process is opening connections, and to what kind of address?*

**The kernel hook:** every TCP socket goes through states (`CLOSE` → `SYN_SENT` → `ESTABLISHED` → …). The tracepoint `sock:inet_sock_set_state` fires on **every** change. The change `CLOSE (7) → SYN_SENT (2)` happens **inside the `connect()` call**, so at that moment `comm` and `pid` really are the process asking.

> ⚠️ **A trap most tutorials fall into:** the later change `SYN_SENT → ESTABLISHED` happens when the SYN-ACK arrives, usually in a network interrupt. At that moment `comm` is **whatever process happened to be running**, often `swapper/3` or `ksoftirqd`. Wrong state, wrong process name. Always ask: *in whose context does this probe fire?*

Open [`labs/01_who_connects.py`](./labs/01_who_connects.py): ~40 lines. The eBPF part is 9 lines; Python turns the destination into `📦 pod`, `🎯 service`, `🖥️ node`, `🔁 loopback` or `🌍 external` using the cluster's address plan from Module 00.

**Sandbox run:**

<!-- test: cwd 15-ebpf-python/labs -->
```bash
python3 01_who_connects.py 10 &
sleep 2
curl -s -o /dev/null 10.244.9.10                                  # host -> "pod"
curl -s -o /dev/null http://127.0.0.1:8088                        # host -> loopback
sudo ip netns exec pod1 curl -s -m1 -o /dev/null 10.244.9.1:8088  # "pod" -> host
wait
```

```text
PROCESS              PID  FROM            -> TO                    KIND
curl                1142  10.244.9.1      -> 10.244.9.10:80        📦 pod
curl                1144  127.0.0.1       -> 127.0.0.1:8088        🔁 loopback
curl                1146  10.244.9.10     -> 10.244.9.1:8088       📦 pod
```

Even the connection made **inside another network namespace** shows up: eBPF sees the whole kernel, not one namespace.

**Cluster experiment: the vanishing Service IP.** Predict before you run: Module 14 Part 8 said that Cilium's socket load balancer rewrites Service IPs inside `connect()` **in the host namespace only**. So what will the Snitch show for these two calls?

<!-- test: cwd 15-ebpf-python/labs -->
```bash
python3 01_who_connects.py 20 &
sleep 3
SVC=$(kubectl get svc kitchen -o jsonpath='{.spec.clusterIP}')     # the Service from Module 05
kubectl exec pod-a -- curl -s -o /dev/null $SVC                    # from a Pod
docker exec k8s-networking-worker curl -s -o /dev/null $SVC          # from the node
wait
```

Expected shape:

```text
PROCESS              PID  FROM            -> TO                    KIND
curl               48211  10.244.2.110    -> 10.96.123.45:80       🎯 service
curl               48302  10.244.2.181    -> 10.244.1.77:80        📦 pod
```

From the Pod, the socket was opened to the **Service** IP (eBPF translates it later, on the `lxc` cable). From the node, the kernel never even saw the Service IP: by the time the socket entered `SYN_SENT` its destination was already a **Pod**. You just watched the socket LB work, from inside the kernel.

> 🎯 **Make it yours:** add a `--only external` flag that shows just connections leaving the cluster. That's a 5-line "what is phoning home?" security tool.

---

## Lab 2 — The Stopwatch ⏱️: how long does a handshake take?

**Question:** *Is the network slow, or is the app slow?* A TCP handshake involves no application code at all. Slow handshakes mean the **network** (or a dropped SYN) is slow.

**The kernel hook:** same tracepoint, two events. On `→ SYN_SENT` we store `nsecs` (nanoseconds since boot) in a **map** keyed by the socket's kernel address. On `SYN_SENT → ESTABLISHED` we look it up, subtract, print and delete the entry.

```text
@start[args->skaddr] = nsecs;                       ← stopwatch start, kept in an eBPF map
...
(nsecs - @start[args->skaddr]) / 1000               ← elapsed µs
delete(@start[args->skaddr]);                       ← always clean up maps!
```

> 🧠 This "remember on event A, compute on event B" trick is the core of almost every latency tool (`tcpconnlat`, `biolatency`, `runqlat`). The map is the memory between two moments in the kernel.

**Sandbox run:**

<!-- test: cwd 15-ebpf-python/labs -->
```bash
python3 02_handshake_timer.py 8 &
sleep 2
for i in 1 2 3; do curl -s -o /dev/null 10.244.9.10; curl -s -o /dev/null 127.0.0.1:8088; done
curl -s -o /dev/null -m 3 https://pypi.org
wait
```

```text
⏱️  Timing every TCP handshake for 8s... make some connections now!

DESTINATION            KIND      COUNT   MIN µs   AVG µs   MAX µs  AVG (log scale)
127.0.0.1:8088         loopback      3       21       23       28  ██████
10.244.9.10:80         pod           3       22       32       51  ██████
151.101.64.223:443     external      1      186      186      186  █████████
```

**Cluster experiment: same node vs other node vs internet.**

<!-- test: cwd 15-ebpf-python/labs -->
```bash
POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
POD_C=$(kubectl get pod pod-c -o jsonpath='{.status.podIP}')
python3 02_handshake_timer.py 25 &
sleep 3
for i in $(seq 10); do
  kubectl exec pod-a -- curl -s -o /dev/null $POD_B          # same node
  kubectl exec pod-a -- curl -s -o /dev/null $POD_C          # other node, through VXLAN
done
kubectl exec pod-a -- curl -s -o /dev/null https://example.com
wait
```

Look at the ratios, not the exact numbers. Cross-node should cost more than same-node (the VXLAN trip), and the internet costs orders of magnitude more.

> 💥 **Break it:** turn on WireGuard (Module 14 Part 7) and run the experiment again. Does encryption show up in the handshake time? Then turn it off again.

---

## Lab 3 — The Retransmit Radar 📡: timeout or refused?

**Question:** *My `curl` hangs. Is something dropping my packets, or is nothing listening?* This is the single most useful distinction in network debugging (Module 12's curl exit codes: `28` vs `7`).

| What happens on the wire | What the client sees | curl exit |
|---|---|---|
| SYN → nobody answers → TCP **re-sends** the SYN (1s, 2s, 4s, …) | hangs, then **timeout** | `28` |
| SYN → the other side answers **RST** at once | **connection refused** instantly | `7` |

**The kernel hook:** `tcp:tcp_retransmit_skb` fires every time TCP re-sends a segment, with the socket's **state**. A retransmit in **`SYN_SENT`** means *"I knocked and nobody answered."*

**Sandbox run:** port 81 drops silently, port 82 is closed.

<!-- test: cwd 15-ebpf-python/labs -->
```bash
python3 03_retransmit_radar.py 8 &
sleep 2
curl -s -m 4 10.244.9.10:81 ; echo "curl exit $?"
curl -s -m 2 10.244.9.10:82 ; echo "curl exit $?"
wait
```

```text
curl exit 28
curl exit 7
📡 Listening for TCP retransmits (Ctrl-C to stop)...
retransmit #1   10.244.9.1:36906 -> 10.244.9.10:81 (pod) in SYN_SENT  🚫 nobody answers the SYN: dropped by policy/firewall, or host gone
retransmit #2   10.244.9.1:36906 -> 10.244.9.10:81 (pod) in SYN_SENT  🚫 nobody answers the SYN: dropped by policy/firewall, or host gone
retransmit #3   10.244.9.1:36906 -> 10.244.9.10:81 (pod) in SYN_SENT  🚫 nobody answers the SYN: dropped by policy/firewall, or host gone

Summary:
    3 x  10.244.9.10:81         SYN_SENT
```

Port 81: three SYN retransmits (after ~1s, ~2s, ~4s… cut short by `-m 4`). Port 82: **zero** retransmits, because the RST came back immediately.

**Cluster experiment: a NetworkPolicy looks exactly like a firewall.**

<!-- test: cwd 15-ebpf-python/labs -->
```bash
POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
kubectl apply -f ../../14-cilium-deep-dive/manifests/allow-a-to-b.yaml     # only pod-a may reach pod-b
python3 03_retransmit_radar.py 20 &
sleep 3
kubectl exec pod-c -- curl -s -m 5 -o /dev/null $POD_B ; echo "pod-c exit=$?"    # denied
kubectl exec pod-a -- curl -s -m 5 -o /dev/null $POD_B:8080 ; echo "pod-a exit=$?"  # allowed by policy? (port 8080!)
wait
kubectl delete -f ../../14-cilium-deep-dive/manifests/allow-a-to-b.yaml
```

Both hang with exit `28` and SYN retransmits. The second one is sneaky: nginx doesn't listen on 8080, so you'd expect *refused*. But the policy only allows **port 80**, so Cilium drops the SYN **before** it reaches `pod-b`'s kernel, and nobody ever sends a RST. **"Refused" proves the packet arrived. "Timeout" proves it didn't.**

> 🧠 Retransmits in **`ESTABLISHED`** are a different disease: the connection worked, then packets got lost mid-stream (congestion, a flapping link, or the classic **MTU black hole** from Module 03). The radar prints a different hint for those.

---

## Lab 4 — The Drop Detective 🔎: where did my packet die, and why?

**Question:** *The packet was dropped. By whom? Why?*

**The kernel hook:** whenever the kernel throws a packet away it calls `kfree_skb()`, and the `skb:kfree_skb` tracepoint fires. Since Linux 5.17 it carries a **reason**: one of ~130 values such as `NO_SOCKET`, `NETFILTER_DROP`, `TCP_CSUM`, `OTHERHOST`, `TC_INGRESS`. We also print `ksym(args->location)`: the **kernel function** that did the dropping.

Where do the reason **names** come from? The kernel publishes them in the tracepoint's own format file, and the script reads them from there, so they always match *your* kernel:

<!-- test: cwd 15-ebpf-python/labs -->
```bash
sudo grep -o '{ [0-9]*, "[A-Z_]*" }' /sys/kernel/tracing/events/skb/kfree_skb/format | head -5    # this folder is root-only
```

```text
{ 2, "NOT_SPECIFIED" }
{ 3, "NO_SOCKET" }
{ 4, "SOCKET_CLOSE" }
{ 5, "SOCKET_FILTER" }
{ 6, "SOCKET_RCVBUFF" }
```

**Sandbox run:** a silently-dropped TCP port, a closed TCP port and a closed UDP port:

<!-- test: cwd 15-ebpf-python/labs -->
```bash
python3 04_drop_detective.py 8 &
sleep 2
curl -s -m 2 10.244.9.10:81 ; echo "curl exit $?"      # 28 = timed out (dropped)
curl -s -m 1 10.244.9.10:82 ; echo "curl exit $?"      # 7 = refused (closed)
for i in 1 2 3; do echo hi > /dev/udp/10.244.9.10/9999; done
wait
```

```text
🔎 Watching every dropped packet for 8s (this kernel knows 129 drop reasons)...

 DROPS  REASON
     4  NO_SOCKET
     2  NETFILTER_DROP

 DROPS  REASON                 DROPPED IN KERNEL FUNCTION
     3  NO_SOCKET              __udp4_lib_rcv
     2  NETFILTER_DROP         nft_do_chain
     1  NO_SOCKET              tcp_v4_rcv
```

Read it like a detective:

| Evidence | Verdict |
|---|---|
| `NETFILTER_DROP` in `nft_do_chain` ×2 | The firewall rule on port 81 (iptables uses the nftables engine here; with legacy iptables you'll see `ipt_do_table`). Two = the SYN and its first retransmit. |
| `NO_SOCKET` in `tcp_v4_rcv` ×1 | The SYN to port 82: nobody listening. (The kernel also sent a RST, that's why curl said *refused*.) |
| `NO_SOCKET` in `__udp4_lib_rcv` ×3 | The three UDP datagrams to 9999: nobody listening. |

**Cluster experiment: what does a Cilium policy drop look like to the kernel?**

<!-- test: cwd 15-ebpf-python/labs -->
```bash
POD_B=$(kubectl get pod pod-b -o jsonpath='{.status.podIP}')
kubectl apply -f ../../14-cilium-deep-dive/manifests/allow-a-to-b.yaml
python3 04_drop_detective.py 15 &
sleep 3
kubectl exec pod-c -- curl -s -m 4 -o /dev/null $POD_B ; echo "pod-c exit=$?"    # denied by the policy
wait
hubble observe --verdict DROPPED --last 5      # Hubble's answer to the same question
kubectl delete -f ../../14-cilium-deep-dive/manifests/allow-a-to-b.yaml
```

Write down the reason and function **your** kernel reports. On recent kernels it's typically a `TC_*` reason (dropped by a program on the traffic-control hook, which is where Cilium's eBPF sits); on older ones it may be hidden as `NOT_SPECIFIED`. Then compare with Hubble:

| Tool | Tells you |
|---|---|
| Your Drop Detective | **Where** in the kernel and the **kernel's** reason ("a tc program said drop") |
| Hubble | **Cilium's** reason ("`Policy denied`, identity 15005 → 64687") |

Real experts use both: the kernel view catches drops **outside** Cilium (iptables, sockets, MTU, checksums); Hubble explains Cilium's own decisions.

---

## Lab 5 — Capstone: the Network X-Ray 🩻

[`labs/05_xray.py`](./labs/05_xray.py) loads **four probes in one eBPF program** and tags each event (`C`onnect, `E`stablished, `R`etransmit, `D`rop), so one Python loop can show the whole story of a connection on one screen.

**Sandbox run:** one good request, one firewalled, one closed port, one UDP to nowhere:

<!-- test: cwd 15-ebpf-python/labs -->
```bash
python3 05_xray.py 8 &
sleep 2
curl -s -o /dev/null 10.244.9.10                         # port 80: answers
curl -s -m 2 10.244.9.10:81 ; echo "curl exit $?"       # port 81: dropped
curl -s -m 1 10.244.9.10:82 ; echo "curl exit $?"       # port 82: refused
echo x > /dev/udp/10.244.9.10/9999
wait
```

```text
🩻 Network X-Ray is on. Make some traffic! (Ctrl-C to stop)

   2.0s 🔌 curl                10.244.9.1 -> 10.244.9.10:80        [pod]
   2.0s ✅ handshake with 10.244.9.10:80        took      87 µs
   2.0s 🗑️  dropped: QUEUE_PURGE          in sk_stream_kill_queues
   2.0s 🔌 curl                10.244.9.1 -> 10.244.9.10:81        [pod]
   2.0s 🗑️  dropped: NETFILTER_DROP       in nft_do_chain
   3.0s 🔁 retransmit to 10.244.9.10:81        in SYN_SENT
   3.0s 🗑️  dropped: NETFILTER_DROP       in nft_do_chain
   4.0s 🔌 curl                10.244.9.1 -> 10.244.9.10:82        [pod]
   4.0s 🗑️  dropped: NO_SOCKET            in tcp_v4_rcv
   4.0s 🗑️  dropped: NO_SOCKET            in __udp4_lib_rcv

Totals: connections=3, handshakes=1, drops=5, retransmits=1
```

Three different stories, told by the kernel:

- **Port 80:** connect → handshake in 87 µs → success. (The `QUEUE_PURGE` is harmless: leftover data freed when curl closed the socket. Not every "drop" is a problem!)
- **Port 81:** connect → **drop by the firewall** → **retransmit** → drop again. A timeout in the making.
- **Port 82:** connect → **NO_SOCKET** → refused.

**On the cluster:** keep the X-Ray running in one terminal while you work through the [Module 12 incidents](../12-troubleshooting-3am/README.md). Before reading any solution, write down what the X-Ray told you. That's how you train your 3 AM instincts.

---

## Challenges: make it yours 🏆

Each one is a few lines. Hints only, no answers: you know enough now.

| # | Challenge | Hint |
|---|---|---|
| 1 | **Per-Pod connection counter**: count connections per *Pod name*, not IP | Python: `kubectl get pods -A -o json` once, build an `IP → namespace/name` dict |
| 2 | **Slow handshake alarm**: print only handshakes slower than 10 ms | Filter in the kernel: `/... && (nsecs - @start[args->skaddr]) > 10000000/` |
| 3 | **Who listens?** Show every new listening socket | `inet_sock_set_state` with `newstate == 10` (`LISTEN`) |
| 4 | **Connection lifetime**: how long each connection lived and how it ended | Start at `ESTABLISHED`, stop at `CLOSE`; key by `skaddr` |
| 5 | **Drop heat map**: a live top-5 of drop reasons, refreshed every second | Use a map `@[args->reason] = count()` plus `interval:s:1 { print(@); clear(@); }`; parse `"type": "map"` events |
| 6 | **Export to Prometheus** | `pip install prometheus-client`, turn counters into a `Counter`, serve on `:9100`, scrape it from Module 08's Prometheus |

---

## eBPF in the real world: where your new skill is used

| Who | Uses eBPF for |
|---|---|
| **Cilium**, **Calico eBPF dataplane** | Pod networking, Services, policy (Modules 00–14) |
| **Hubble**, **Pixie**, **Retina** | Network observability, built from probes like yours |
| **Tetragon**, **Falco** | Runtime security: process, file and network events (Module 07) |
| **Meta's Katran**, **Cloudflare** | XDP load balancing and DDoS dropping at millions of packets per second |
| **Netflix**, **Brendan Gregg's tools** (`tcpconnect`, `tcpretrans`, `tcpdrop`) | Production performance analysis: Labs 1, 3 and 4 are their little siblings |

You now know the pattern under all of them: **pick a hook, filter in the kernel, keep state in maps, make sense of it in user space.**

---

## Clean up

<!-- test: cwd 15-ebpf-python/labs -->
```bash
sudo ./sandbox.sh down                                    # if you used the sandbox
kubectl delete -f bpftrace-pod.yaml --ignore-not-found    # if you used Option B
unset ON_NODE
cd ../..                                                  # back to the repository root
```

---

## ✅ Recap

- An eBPF tool = **probe + filter + action** in the kernel, + **logic** in user space. Here: bpftrace (kernel) + Python (user space), joined by JSON.
- **Tracepoints** are stable kernel hooks. `sock:inet_sock_set_state` (TCP states), `tcp:tcp_retransmit_skb` (re-sends), `skb:kfree_skb` (drops with reasons).
- Check **whose context** a probe fires in before trusting `comm`/`pid`.
- **Maps** carry state between two kernel events: that's how you measure latency.
- **Retransmits in `SYN_SENT`** = nobody answers (policy/firewall/dead host) = **timeout**. **RST** = nothing listening = **refused**.
- The kernel tells you **why** it dropped a packet; Hubble tells you **why Cilium** did.

<details>
<summary><b>🧠 Quiz (click to see answers)</b></summary>

1. **Why do the labs use bpftrace + BTF instead of bcc?**
   bcc compiles C at runtime and needs kernel headers for the exact running kernel, which kind nodes, Docker Desktop and many cloud images don't have. bpftrace with BTF only needs a modern kernel.
2. **Your tool prints `comm = swapper/2` for a new outgoing connection. What went wrong?**
   You captured a state change that runs in interrupt context (e.g. `SYN_SENT → ESTABLISHED`). Capture `CLOSE → SYN_SENT` instead, which runs inside `connect()`.
3. **`curl` to a Pod hangs and the Retransmit Radar shows retransmits in `SYN_SENT`. Name two possible causes.**
   A NetworkPolicy/firewall dropping the SYN, or the destination IP doesn't exist / is unreachable.
4. **The Drop Detective shows `NO_SOCKET` in `__udp4_lib_rcv` every few seconds for port 53. What's happening?**
   DNS packets arrive where nothing is listening on UDP 53: for example a resolver pointing at a dead DNS server or a Pod that isn't running CoreDNS.
5. **Why delete the map entry after computing the handshake time?**
   Otherwise the map fills with dead sockets: memory grows, and once the map is full new entries fail.
6. **From the node, the Snitch shows a Pod IP although you curled a ClusterIP. Why?**
   Cilium's socket load balancer rewrote the destination inside `connect()` before the socket entered `SYN_SENT`.

</details>

---

**🎓 You've finished the master class.** Go back to the [course map](../README.md) and pick the module whose quiz felt hardest. Doing it a second time is where the real expertise comes from.
