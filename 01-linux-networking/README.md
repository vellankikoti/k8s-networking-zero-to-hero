# Module 01 — Linux Networking Basics: Build "Pod Networking" by Hand

> **Goal:** before touching Kubernetes networking, build the exact same thing **with your own hands** using plain Linux commands: private network "apartments" (namespaces), virtual cables (veth pairs), a virtual switch (bridge), a gateway and NAT. After this, a Pod's network will feel obvious.

![Namespaces, veth pairs and a bridge](../docs/images/netns-veth-bridge.svg)

> 📥 **Landed here directly?** Get the course code first; every command below runs from the repository root:
>
> ```bash
> git clone https://github.com/vellankikoti/k8s-networking-zero-to-hero.git
> cd k8s-networking-zero-to-hero
> ```
>
> This module needs **no cluster**: only Docker (you work inside a throwaway `netshoot` container).

---

## What you will learn

- [ ] IP address, subnet, MAC address, interface, route, ARP, port — explained with pizza
- [ ] What a **network namespace** is (the secret behind every Pod)
- [ ] What a **veth pair** is (the virtual cable every Pod uses)
- [ ] What a **bridge** is, what a **gateway** is, and what **NAT** does
- [ ] How to read `ip addr`, `ip route`, `ip neigh` and `ss` output like a pro

> **Do I need the cluster for this module?** No. We use a single throwaway Docker container as our "Linux lab". It works the same on Linux, macOS and Windows.

---

## Part 1 — The 8 words every network engineer uses

Think of a city full of apartment buildings delivering pizza.

| Word | Plain English | Pizza city |
|---|---|---|
| **Interface** | A network "socket in the wall" (real or virtual). `eth0`, `lo`, `veth-a`… | The door of an apartment |
| **IP address** | The address of an interface. `10.10.0.10` | Street address on the door |
| **Subnet** (`/24`) | A group of addresses that can reach each other directly | One street |
| **MAC address** | The hardware ID of an interface, used *on the local street* only. `42:5b:cf:e3:56:b9` | The face of the person who opens the door |
| **ARP** | "Who has IP 10.10.0.20? Tell me your MAC." | Shouting the house number down the street to see who waves |
| **Route** | A rule: "to reach network X, go through door Y (and maybe via gateway Z)" | A signpost at a crossroad |
| **Gateway** | The router you send packets to when the destination is **not** on your street | The post office at the end of the street |
| **Port** | A number that picks *which program* on a machine gets the packet. 80 = web, 53 = DNS | The apartment number inside the building |

And two more:

- **TCP** = registered mail: a handshake first (`SYN`, `SYN-ACK`, `ACK`), every packet acknowledged, nothing lost.
- **UDP** = a postcard: just send it, no handshake. DNS uses UDP.

---

## 🎙️ Watch it live

> 🧭 **See it as an animation:** [Network Explorer, Lesson 9: Build a Pod network by hand](https://network.learnk8s.in/explorer/?lesson=linux-by-hand) builds the four Linux pieces (namespace, veth, bridge, NAT) step by step, with the real output of this module's commands.

Keep the **live network console** open next to your terminal while you do this module: run `./scripts/visual-lab.sh up` from the course folder and open <http://localhost:8080> ([what it is](../big-picture/README.md#stop-0-build-the-lab-5-minutes)). Every connection your commands cause shows up there as one plain-English line. Press **— mark —** before a command to see exactly what *that* command did.

This module happens **before** Kubernetes, inside one Linux container, so there's no cluster traffic to narrate yet. Use the console's **🦈 Wiring (Edgeshark)** tab instead: after Part 4, click Edgeshark's refresh button and type `pizza` in its filter. Your two hand-made "apartments" appear, joined by the green cable you just created:

![Edgeshark drawing Module 01's hand-made veth cable](../docs/images/live/edgeshark-module01-cable.png)

That's the same picture you'll see for every Pod from Module 02 on: one box, one cable.

---

## Part 2 — Open your Linux lab

<!-- test: instead docker rm -f netlab >/dev/null 2>&1; docker run -d --rm --privileged --name netlab nicolaka/netshoot sleep infinity -->
```bash
docker run --rm -it --privileged --name netlab nicolaka/netshoot bash
```

`--privileged` gives this container the right to create network devices. Everything we build disappears when you `exit`.

Look around first:

<!-- test: container netlab -->
```bash
ip -br addr          # brief list of interfaces and their IPs
ip route             # the routing table (the signposts)
```

```text
lo      UNKNOWN  127.0.0.1/8
eth0@if9 UP      172.17.0.2/16
default via 172.17.0.1 dev eth0
172.17.0.0/16 dev eth0 proto kernel scope link src 172.17.0.2
```

How to read it:

- `lo` = **loopback**: a pretend interface that only talks to itself (`127.0.0.1` = "me").
- `eth0@if9` = an interface called `eth0`. The `@if9` means **"I am one end of a virtual cable; the other end is interface #9 in another namespace"**. Remember this, you'll see it in every Pod.
- `default via 172.17.0.1` = "for any address I don't know, send it to the gateway `172.17.0.1`".
- `172.17.0.0/16 dev eth0 ... scope link` = "this whole subnet is directly on `eth0` — no gateway needed".

---

## Part 3 — Create two "apartments" (network namespaces)

A **network namespace** is a completely separate copy of the networking stack: its own interfaces, IPs, routes, ARP table, firewall and ports. Programs inside can only see **their** copy.

> 🍕 **A Pod is literally this:** one network namespace that all its containers share.

<!-- test: container netlab -->
```bash
ip netns add pizza-a
ip netns add pizza-b
ip netns list
```

Look inside one:

<!-- test: container netlab -->
```bash
ip netns exec pizza-a ip -br addr
```

```text
lo  DOWN
```

A brand-new namespace has only `lo`, and even that is **DOWN**. Total isolation: no cables, no IP, no routes. Try to ping anything:

<!-- test: container netlab -->
<!-- test: fails -->
```bash
ip netns exec pizza-a ping -c1 8.8.8.8
```

```text
ping: connect: Network unreachable
```

---

## Part 4 — Connect them with a virtual cable (veth pair)

A **veth pair** is a virtual Ethernet cable with two ends. Whatever goes in one end comes out the other. We create the cable, then push each end into a different apartment.

<!-- test: container netlab -->
```bash
# 1. Create a cable with two ends: veth-a and veth-b
ip link add veth-a type veth peer name veth-b

# 2. Plug each end into a different namespace
ip link set veth-a netns pizza-a
ip link set veth-b netns pizza-b

# 3. Give each end an address on the same street (subnet 10.10.0.0/24)
ip netns exec pizza-a ip addr add 10.10.0.10/24 dev veth-a
ip netns exec pizza-b ip addr add 10.10.0.20/24 dev veth-b

# 4. Switch everything on
ip netns exec pizza-a ip link set veth-a up
ip netns exec pizza-a ip link set lo up
ip netns exec pizza-b ip link set veth-b up
ip netns exec pizza-b ip link set lo up
```

Ping across the cable:

<!-- test: container netlab -->
```bash
ip netns exec pizza-a ping -c2 10.10.0.20
```

```text
64 bytes from 10.10.0.20: icmp_seq=1 ttl=64 time=0.055 ms
64 bytes from 10.10.0.20: icmp_seq=2 ttl=64 time=0.041 ms
```

🎉 Two isolated apartments are talking. Now look at the **ARP table** in `pizza-a`:

<!-- test: container netlab -->
```bash
ip netns exec pizza-a ip neigh
ip netns exec pizza-b ip link show veth-b
```

```text
10.10.0.20 dev veth-a lladdr 42:5b:cf:e3:56:b9 REACHABLE
6: veth-b@if5: <BROADCAST,MULTICAST,UP,LOWER_UP> ... link/ether 42:5b:cf:e3:56:b9
```

Before the first ping, `pizza-a` shouted *"who has 10.10.0.20?"* (ARP). `pizza-b` answered with its MAC `42:5b:...`. Same MAC in both outputs. That's ARP working.

### Run a real web server inside an apartment

<!-- test: container netlab -->
```bash
ip netns exec pizza-b sh -c 'echo "hello from pizza-b" > /tmp/index.html; cd /tmp; python3 -m http.server 8080 >/dev/null 2>&1 &'
sleep 2
ip netns exec pizza-a curl -s http://10.10.0.20:8080/index.html
ip netns exec pizza-b ss -ltn       # who is LISTENING on which port, inside pizza-b
ip netns exec pizza-a ss -ltn       # pizza-a sees NOTHING listening: different namespace!
```

> 🧠 **Ports are per-namespace.** That's why two Pods can both listen on port 80 on the same node, and why two containers **inside one Pod** cannot (Module 02 shows the crash).

---

## Part 5 — Add a switch (bridge) so many apartments can talk

A direct cable connects only **two** namespaces. Real nodes run dozens of Pods. Classic CNIs (and Docker) solve this with a **Linux bridge**: a virtual switch. Each namespace gets a cable whose other end plugs into the bridge.

Let's rebuild properly. Delete the old cable first (deleting one end deletes both):

<!-- test: container netlab -->
```bash
ip netns exec pizza-a ip link del veth-a
```

Now build it with a bridge called `br0`:

<!-- test: container netlab -->
```bash
# The switch
ip link add br0 type bridge
ip link set br0 up

# Cable for pizza-a: one end in the apartment, one end in the switch
ip link add veth-a type veth peer name veth-a-br
ip link set veth-a netns pizza-a
ip link set veth-a-br master br0 up

# Cable for pizza-b
ip link add veth-b type veth peer name veth-b-br
ip link set veth-b netns pizza-b
ip link set veth-b-br master br0 up

# Addresses + up
ip netns exec pizza-a ip addr add 10.10.0.10/24 dev veth-a
ip netns exec pizza-b ip addr add 10.10.0.20/24 dev veth-b
ip netns exec pizza-a ip link set veth-a up
ip netns exec pizza-b ip link set veth-b up

ip netns exec pizza-a ping -c2 10.10.0.20
bridge link        # which cables are plugged into which switch
```

```text
veth-a-br@if5: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 master br0 state forwarding
veth-b-br@if7: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 master br0 state forwarding
```

---

## Part 6 — A gateway and the outside world (NAT)

Can `pizza-a` reach the internet? Not yet: it has no **default route**.

<!-- test: container netlab -->
```bash
ip netns exec pizza-a ip route
```

```text
10.10.0.0/24 dev veth-a proto kernel scope link src 10.10.0.10
```

Only one signpost: "my own street". Give the bridge an IP so it can be the **gateway** (post office), and add a default route:

<!-- test: container netlab -->
```bash
ip addr add 10.10.0.1/24 dev br0
ip netns exec pizza-a ip route add default via 10.10.0.1
ip netns exec pizza-b ip route add default via 10.10.0.1
ip netns exec pizza-a ping -c1 10.10.0.1           # the gateway answers
```

To reach the internet, two more things are needed:

<!-- test: container netlab -->
```bash
# 1. Let this machine forward packets between interfaces (act as a router)
sysctl -w net.ipv4.ip_forward=1

# 2. NAT: rewrite the private source address 10.10.0.x into this machine's
#    own address on the way out (like a company switchboard: everyone calls
#    out from the same main number)
iptables -t nat -A POSTROUTING -s 10.10.0.0/24 ! -o br0 -j MASQUERADE

ip netns exec pizza-a curl -sI https://example.com | head -1   # needs internet
```

> 🧠 **This is exactly what Docker does** for every container, and what many CNIs do for Pods: namespace + veth + bridge + gateway + NAT. Cilium replaces the bridge and most of the `iptables` part with **eBPF** (Modules 02, 03, 07).

Leave the lab when you're done (everything is deleted):

<!-- test: instead docker rm -f netlab -->
```bash
exit
```

---

## Part 7 — Map it to Kubernetes

| What you built by hand | In Kubernetes with Cilium |
|---|---|
| `ip netns add pizza-a` | The container runtime creates a namespace for each **Pod** (held open by the tiny `pause` container) |
| `veth-a` inside the namespace | The Pod's **`eth0`** |
| `veth-a-br` on the host | The **`lxc…`** interface on the node |
| `br0` (bridge) | **No bridge!** Cilium's eBPF on each `lxc` device forwards packets directly |
| `10.10.0.1` gateway | **`cilium_host`** interface on the node |
| `iptables MASQUERADE` | Cilium eBPF masquerading (when Pods talk to the outside world) |
| Who ran these commands? | **You**. In Kubernetes: the kubelet calls the **CNI plugin** (`cilium-cni`) for every new Pod |

---

## ✅ Recap

- A **network namespace** is a private copy of the network stack. A Pod = one network namespace.
- A **veth pair** is a virtual cable. `eth0@ifN` means "my other end is interface N somewhere else".
- A **bridge** is a virtual switch; a **gateway** handles anything not on your subnet; **NAT** hides private IPs behind one public IP.
- **ARP** turns an IP into a MAC on the local network. **Routes** decide where packets go. **Ports** decide which program gets them.

<details>
<summary><b>🧠 Quiz (click to see answers)</b></summary>

1. **Two namespaces each have a program listening on port 80. Conflict?**
   No. Ports are per network namespace.
2. **`ip route` shows no `default` line. What happens when you ping 8.8.8.8?**
   `Network unreachable`: the kernel has no signpost for that address.
3. **What does `@if9` mean in `eth0@if9`?**
   The interface is one end of a veth pair; the other end has index 9 in another namespace.
4. **What does MASQUERADE do?**
   Rewrites the source IP of outgoing packets to the host's own IP (source NAT), and reverses it for replies.

</details>

---

**Next →** [Module 02: Pod Networking — eth0, IPs, Routes and the Secret Life of a Pod](../02-pod-networking/README.md)
