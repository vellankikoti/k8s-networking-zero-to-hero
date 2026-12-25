# Module 09 — Network Policies: Zero Trust from L3 to L7

> **Goal:** by default every Pod can talk to every Pod — like an office with no locked doors. Lock it down step by step: **default deny**, allow exactly one caller, filter **HTTP methods and paths** (L7), and control **egress** by **DNS name** (FQDN). Watch every allow and deny live in Hubble.

![Network policy layers](../docs/images/network-policy-layers.svg)

> 📥 **Landed here directly?** Get the course code first; every command below runs from the repository root:
>
> ```bash
> git clone https://github.com/vellankikoti/k8s-networking-zero-to-hero.git
> cd k8s-networking-zero-to-hero
> ```
>
> No cluster yet? Build it in [Module 00](../00-setup/README.md): install each tool by hand (Step 1), then create the cluster (Steps 2–6). Already know how? `./scripts/setup-cluster.sh` does Steps 3–5 in one go.

---

> 🎬 **See it move first:** [How a NetworkPolicy drops a packet](https://network.learnk8s.in/animations/#policy). Step through the packet's journey and watch its headers change, then come back and prove it here. (Offline: open `docs/animations/index.html` from your clone.)

## What you will learn

- [ ] Why Kubernetes is "allow all" by default, and why that's dangerous
- [ ] How **NetworkPolicy** works: selectors, ingress, egress, the "allow-list" model
- [ ] **Default deny** and the "invite only" pattern
- [ ] **CiliumNetworkPolicy**: L7 HTTP rules, DNS rules, `toFQDNs`, entities
- [ ] How Cilium enforces policy with **identities** (not IPs)
- [ ] Debugging policy with **Hubble** (`Policy denied DROPPED`, `policy-verdict`)

---

## The story: the kitchen door 🚪

Right now, anyone in the building can walk into the kitchen: the pizza shop (fine), the tester `pod-a` (hmm), and any hacked Pod (very bad). If an attacker gets into **one** Pod, they can reach **every** database, every admin page.

**Zero trust** = every door is locked, and each person gets a key **only** for the doors they need:

1. Lock every door (**default deny**).
2. Give the pizza shop a key to the kitchen (**allow by label**).
3. Let the tester read the menu but not open the safe (**L7: GET /api only**).
4. Let the tester call only one outside supplier (**egress by DNS name**).

---

## Part 0 — Concepts in 2 minutes

| Idea | Meaning |
|---|---|
| **No policy selects a Pod** | Everything is allowed, in and out |
| **A policy selects a Pod** (for ingress) | Now **only** what some policy explicitly allows comes in. Everything else is dropped |
| Policies are **additive** | Many policies on one Pod = the **union** of their allows. You can't write "deny X" in a standard NetworkPolicy; you only add allows |
| **Ingress** / **Egress** | Traffic **into** the Pod / **out of** the Pod. Separate switches |
| **Selectors, not IPs** | Rules say `app: pizza-shop`, not `10.244.2.13`. Pods come and go (Module 04!), labels stay |
| **Replies are automatic** | Policies are **stateful**: if a connection is allowed, its replies are too |

How Cilium enforces it: every Pod gets a **security identity** (a number derived from its labels — the `ID:21135` in Hubble). Policies are compiled into **per-Pod eBPF policy maps** of "allowed identity + port". When a packet arrives, eBPF looks up `(source identity, port)` — one hash lookup, no matter how many Pods exist. On cross-node traffic the identity even travels **inside the VXLAN header** (Module 03).

| | Kubernetes `NetworkPolicy` | `CiliumNetworkPolicy` (CNP) |
|---|---|---|
| L3/L4 (who, which port) | ✅ | ✅ |
| L7 HTTP / gRPC / Kafka rules | ❌ | ✅ |
| DNS-aware egress (`toFQDNs`) | ❌ | ✅ |
| Entities (`world`, `host`, `kube-apiserver`, `cluster`) | ❌ | ✅ |
| Explicit **deny** rules | ❌ | ✅ (`ingressDeny` / `egressDeny`) |
| Cluster-wide | ❌ (namespaced) | ✅ (`CiliumClusterwideNetworkPolicy`) |
| Portable to other CNIs | ✅ | ❌ |

---

## 🎙️ Watch it live

> 🧭 **See it as an animation:** [Network Explorer, Lesson 3: locked doors](https://network.learnk8s.in/explorer/?lesson=network-policy) follows a real request through this module's idea, hop by hop.

Keep the **live network console** open next to your terminal while you do this module: run `./scripts/visual-lab.sh up` from the course folder and open <http://localhost:8080> ([what it is](../big-picture/README.md#stop-0-build-the-lab-5-minutes)). Every connection your commands cause shows up there as one plain-English line. Press **— mark —** before a command to see exactly what *that* command did.

This is the module where the console shines. Every packet a policy stops is a red line, with the reason:

```text
12:11:18  📦 pod-a ─▶ 📦 pod-b :80   🚫 BLOCKED by a network policy
```

- Apply the default-deny policy: the shop's `🔁 … ✅ 200` heartbeat turns into red `🚫 BLOCKED` lines.
- Add each allow rule: watch exactly which arrows turn green again, and which stay red.
- **🛰️ Traffic map tab:** the same drops as red lines on Hubble UI's map.

---

## Before you start

You need `pod-a`, `pod-c`, the `kitchen` (3 replicas) + Service, and `pizza-shop` → `http://kitchen`.

**Important:** remove the "visibility" policies from Modules 06 and 08. They **allow everything** — and since policies are additive, they would cancel the lockdown you're about to build:

```bash
kubectl delete cnp kitchen-http-visibility dns-visibility --ignore-not-found
kubectl get networkpolicy,cnp          # should be empty
```

Open two extra terminals:

<!-- test: timeout 15 -->
```bash
# Terminal 2: the order screen
kubectl logs -f deploy/pizza-shop

# Terminal 3: everything Hubble drops
hubble observe --verdict DROPPED --follow
```

Baseline — everybody can reach everybody:

```bash
kubectl exec pod-a -- curl -s -o /dev/null -w "%{http_code}\n" kitchen
```

```text
200
```

Start Hubble's connection (it lets the `hubble` command see flows; harmless if it's already running from an earlier module):

```bash
cilium hubble port-forward &      # Hubble Relay on localhost:4245
sleep 3                           # give it a moment to start listening
hubble status
```

---

## Step 1 — Lock every door: default deny ingress

Read [`manifests/01-default-deny.yaml`](./manifests/01-default-deny.yaml): `podSelector: {}` (every Pod in the namespace) with `policyTypes: [Ingress]` and **no** ingress rules = nothing gets in.

<!-- test: fails -->
```bash
kubectl apply -f 09-network-policy/manifests/01-default-deny.yaml
sleep 3                     # give Cilium a moment to start enforcing the policy
kubectl exec pod-a -- curl -s -o /dev/null -w "%{http_code}\n" --max-time 2 kitchen
```

```text
000
command terminated with exit code 28
```

Exit code **28 = timeout**. The packet was silently dropped (no "connection refused"). The order screen dies too:

```text
❌ 03:57:03 kitchen unreachable at http://kitchen
❌ 03:57:06 kitchen unreachable at http://kitchen
```

Hubble tells you exactly why:

```text
default/pizza-shop-...:35638 (ID:15005) <> default/kitchen-...-q494s:80 (ID:64687) policy-verdict:none INGRESS DENIED (TCP Flags: SYN)
default/pizza-shop-...:35638 (ID:15005) <> default/kitchen-...-q494s:80 (ID:64687) Policy denied DROPPED (TCP Flags: SYN)
```

`policy-verdict:none INGRESS DENIED` = "no rule allows identity 15005 into identity 64687". Only the first `SYN` is ever seen: the connection never starts.

But notice — **DNS still works**:

```bash
kubectl exec pod-a -- dig +short kitchen.default.svc.cluster.local
```

```text
10.96.143.30
```

We only denied **ingress** in the `default` namespace. CoreDNS lives in `kube-system`, and `pod-a`'s **egress** is still open.

> 🧠 **Golden rule:** a timeout (`000`, exit code 28) after adding policies → look at `hubble observe --verdict DROPPED` first.

---

## Step 2 — Give the pizza shop a key

Read [`manifests/02-allow-shop-to-kitchen.yaml`](./manifests/02-allow-shop-to-kitchen.yaml): Pods `app: kitchen` accept TCP/80 **only** from Pods `app: pizza-shop`.

```bash
kubectl apply -f 09-network-policy/manifests/02-allow-shop-to-kitchen.yaml
```

Order screen, within a second:

```text
✅ 03:57:11 order cooked by kitchen-7b47984778-q494s
✅ 03:57:12 order cooked by kitchen-7b47984778-56479
```

And the tester?

<!-- test: fails -->
```bash
kubectl exec pod-a -- curl -s -o /dev/null -w "%{http_code}\n" --max-time 2 kitchen
```

```text
000
```

Still locked out. Same kitchen, same Service, same port — the only difference is **who** is asking (their **labels**).

Notice also: the **readiness probes** still work. Cilium always allows the node's own health checks (`host` identity) by default, so your Pods don't go unready when you lock things down.

---

## Step 3 — L7: let the tester read the menu, but not open the safe

L3/L4 policy is all-or-nothing per port. What if `pod-a` should **read** (`GET`) but never **write** (`POST`) or touch `/admin`? That's an **HTTP-aware** policy.

Read [`manifests/03-kitchen-l7.yaml`](./manifests/03-kitchen-l7.yaml):

```yaml
- fromEndpoints: [{matchLabels: {app: pod-a}}]
  toPorts:
    - ports: [{port: "80", protocol: TCP}]
      rules:
        http:
          - {method: GET, path: "/"}
          - {method: GET, path: "/api/.*"}      # path is a regular expression
```

```bash
kubectl apply -f 09-network-policy/manifests/03-kitchen-l7.yaml
sleep 3                     # give Cilium a moment to start enforcing the policy
for p in / /api/menu /admin; do
  echo -n "GET $p -> "; kubectl exec pod-a -- curl -s -o /dev/null -w "%{http_code}\n" kitchen$p
done
echo -n "POST / -> "; kubectl exec pod-a -- curl -s -o /dev/null -w "%{http_code}\n" -X POST kitchen/
kubectl exec pod-a -- curl -s kitchen/admin; echo
```

```text
GET / -> 200
GET /api/menu -> 200
GET /admin -> 403
POST / -> 403
Access denied
```

This time it's not a timeout: the **TCP connection is allowed**, and Cilium's built-in **Envoy** proxy reads the HTTP request and answers **`403 Access denied`** itself. The kitchen never even sees the forbidden request.

```bash
hubble observe --from-pod default/pod-a --protocol http --last 4
```

```text
default/pod-a:44216 -> default/kitchen-...-56479:80 http-request FORWARDED (HTTP/1.1 GET http://kitchen/)
default/pod-a:44232 -> default/kitchen-...-q494s:80 http-request FORWARDED (HTTP/1.1 GET http://kitchen/api/menu)
default/pod-a:44248 -> default/kitchen-...-sqxsb:80 http-request DROPPED (HTTP/1.1 GET http://kitchen/admin)
default/pod-a:44252 -> default/kitchen-...-q494s:80 http-request DROPPED (HTTP/1.1 POST http://kitchen/)
```

The pizza shop is unaffected: rule 2 of the same CNP gives it full L4 access.

| Denied at | What the client sees | Hubble shows |
|---|---|---|
| L3/L4 (Steps 1–2) | Timeout (packets dropped) | `Policy denied DROPPED (TCP Flags: SYN)` |
| L7 (Step 3) | Fast `403 Access denied` | `http-request DROPPED (HTTP/1.1 GET .../admin)` |

---

## Step 4 — Egress: control what goes **out**, by DNS name

Attackers who get into a Pod want to **call home** (download tools, upload stolen data). Egress policy stops that. But external services change IPs constantly — you can't write `api.github.com` as an IP list.

Cilium solves this with a **DNS proxy**: it watches DNS answers, and when `pod-a` resolves `api.github.com`, Cilium learns the returned IPs and allows **exactly those IPs** for that Pod, for the TTL of the answer.

Read [`manifests/04-egress-fqdn.yaml`](./manifests/04-egress-fqdn.yaml): `pod-a` may only (1) ask CoreDNS about `api.github.com` and (2) connect to `api.github.com:443`.

```bash
kubectl apply -f 09-network-policy/manifests/04-egress-fqdn.yaml
```

Allowed name:

```bash
kubectl exec pod-a -- dig +short api.github.com
```

```text
140.82.112.5
```

Any other name is **refused by Cilium's DNS proxy** — fast and clear:

<!-- test: fails -->
```bash
kubectl exec pod-a -- nslookup example.com
```

```text
** server can't find example.com.default.svc.cluster.local: REFUSED
```

Even other Pods inside the cluster are now off-limits for `pod-a`:

<!-- test: fails -->
```bash
kubectl exec pod-a -- curl -s -o /dev/null -w "%{http_code}\n" --max-time 2 http://$(kubectl get pod pod-c -o jsonpath='{.status.podIP}')
```

```text
000
```

```text
default/pod-a:60530 (ID:21135) <> default/pod-c:80 (ID:4760) policy-verdict:none EGRESS DENIED (TCP Flags: SYN)
default/pod-a:57952 -> kube-system/coredns-...:53 dns-request proxy DROPPED (DNS Query example.com.default.svc.cluster.local. A)
default/pod-a:34419 -> kube-system/coredns-...:53 dns-request proxy FORWARDED (DNS Query api.github.com. A)
```

See what Cilium learned from DNS (the FQDN cache):

```bash
CILIUM_WORKER=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=k8s-networking-worker -o name)
kubectl -n kube-system exec $CILIUM_WORKER -c cilium-agent -- cilium-dbg fqdn cache list | grep github
```

```text
797        lookup       api.github.com.        30    2026-12-10T03:58:00.391Z   140.82.112.5
```

Now from a normal internet connection:

<!-- test: fails -->
```bash
kubectl exec pod-a -- curl -s -o /dev/null -w "%{http_code}\n" --max-time 5 https://api.github.com   # allowed
kubectl exec pod-a -- curl -s -o /dev/null -w "%{http_code}\n" --max-time 5 https://example.com      # blocked
```

The first one succeeds; the second fails at DNS (`exit code 6: could not resolve host`).

> ⚠️ **Egress gotcha:** as soon as a Pod has **any** egress policy, it's default-deny for egress. **Always allow DNS** (to `kube-dns` port 53), or every call by name breaks. That's exactly Module 12, incident 3.

---

## Clean up

```bash
kubectl delete -f 09-network-policy/manifests/ --ignore-not-found
sleep 5                     # give Cilium a few seconds to remove the policy and its DNS rules
kubectl exec pod-a -- curl -s -o /dev/null -w "%{http_code}\n" kitchen     # 200 again
```

Turn the HTTP visibility from Module 08 back on if you like:

```bash
kubectl apply -f 08-observability-hubble/manifests/http-visibility.yaml
```

---

## Production checklist ✅

1. Start in **audit mode** to see what *would* be dropped (`policyAuditMode` on an endpoint or cluster-wide in Cilium), using Hubble to build your allow-list.
2. **Default deny** per namespace (ingress **and** egress), then add allows.
3. Always allow **DNS egress** to `kube-dns`.
4. Allow **from the ingress controller** to front-end apps, and **to the kube-apiserver** for operators (`toEntities: [kube-apiserver]`).
5. Use **labels** that describe roles (`app`, `tier`), not Pod names.
6. Use **L7 rules** for sensitive APIs (admin paths, write methods).
7. Use **`toFQDNs`** for external dependencies instead of opening `0.0.0.0/0`.
8. Test with Hubble: `hubble observe --verdict DROPPED`, and `cilium policy get` / `cilium-dbg endpoint list` to see which Pods have enforcement on.

---

## ✅ Recap

- Kubernetes allows all traffic until a policy **selects** a Pod; then only explicitly allowed traffic passes.
- Policies are **additive allow-lists**, based on **labels** (identities), and **stateful**.
- **CiliumNetworkPolicy** adds **L7** HTTP rules (fast `403`s), **DNS-aware egress** (`toFQDNs`), entities and explicit deny.
- Hubble shows **`policy-verdict ... DENIED`** and **`Policy denied DROPPED`** with source and destination identities.

<details>
<summary><b>🧠 Quiz (click to see answers)</b></summary>

1. **You add an "allow from app=frontend" policy to the database. What happens to traffic from app=backend?** It's now denied: once a policy selects the Pod for ingress, anything not allowed is dropped.
2. **Two policies select the same Pod: one allows A, one allows B. Who gets in?** Both A and B (union).
3. **After adding egress policy, calls by IP work but by name fail. Why?** DNS egress (port 53 to kube-dns) isn't allowed.
4. **Why is an L7 denial a fast 403 but an L3 denial a timeout?** L7 rules terminate the connection in Envoy, which answers the request; L3/L4 denials drop the packets silently.
5. **Why can't you just allow api.github.com by IP?** Its IPs change; `toFQDNs` learns the current IPs from DNS answers.

</details>

---

**Next →** [Module 10: Ingress — Mastering Emissary (Envoy) with 14 Hands-on Scenarios](../10-ingress-emissary/README.md)
