# Module 11 — Service Mesh: Mastering Linkerd (mTLS, Traffic Splits, Retries, AuthZ)

> **Goal:** add a **service mesh** to the cluster and get superpowers **without changing a line of app code**: prove with `tcpdump` that traffic is **plaintext** before and **encrypted (mTLS)** after, see **golden metrics** per app, do **canary splits** and **header routing**, add **retries and timeouts**, lock down who may call whom by **identity**, **rate-limit** greedy clients, and automatically avoid a **sick Pod**.

![Linkerd architecture](../docs/images/linkerd-architecture.svg)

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

- [ ] What a service mesh is: **data plane** (proxies) vs **control plane**
- [ ] How a **sidecar proxy** is injected and how it captures traffic
- [ ] **mTLS**: automatic encryption + identity from **ServiceAccounts**
- [ ] **Golden metrics**: success rate, requests/s, latency per workload
- [ ] **Traffic splitting** and **header routing** with the Gateway API `HTTPRoute`
- [ ] **Retries** and **timeouts** per route
- [ ] **Authorization policy**: allow only specific identities
- [ ] **Rate limiting** and **circuit breaking** (failure accrual)
- [ ] How Linkerd and **Cilium** work together (and the one setting that matters)

---

## The story: a food court with personal bodyguards 🕴️

In Module 10 we put a concierge at the **front door** (north–south traffic). But inside the building, the **customer**, the **waiter** and the **chef** talk to each other all day (**east–west** traffic), shouting orders across the room in **plain language**. Anyone standing nearby can hear the customer's credit-card number.

A **service mesh** gives every worker a **personal bodyguard** (a **sidecar proxy**) who:

- **Checks ID badges** and speaks in a **secret code** with the other bodyguards (**mTLS**).
- **Writes down** every conversation: who, how long, success or failure (**metrics**).
- **Retries** politely if the chef drops a plate, **gives up** after 2 seconds (**timeouts**).
- **Refuses** to let a raccoon into the kitchen (**authorization**).
- **Stops** someone ordering 100 pizzas a second (**rate limiting**).
- **Avoids** the chef who keeps dropping everything (**failure accrual**).

The workers don't change at all. They still just "talk normally" — the bodyguards do the rest.

| Food court | Linkerd |
|---|---|
| Bodyguard next to each worker | `linkerd-proxy` **sidecar** container (written in Rust) |
| HQ issuing ID badges | `linkerd-identity` (a certificate authority) |
| HQ telling bodyguards the rules | `linkerd-destination` (routes, policies, endpoints) |
| A worker's badge | The Pod's **ServiceAccount** → `customer.food-court.serviceaccount.identity.linkerd.cluster.local` |

### Mesh vs ingress vs CNI

| Layer | Who | Handles |
|---|---|---|
| CNI (Cilium) | Kernel/eBPF | Pod networking, Services, L3–L7 policy, Hubble |
| Ingress (Emissary) | Edge proxy | Traffic **entering** the cluster |
| Mesh (Linkerd) | Per-Pod proxies | Traffic **between** services: mTLS, retries, per-request LB, golden metrics |

---

## 🎙️ Watch it live

> 🧭 **See it as an animation:** [Network Explorer, Lesson 8: a bodyguard for every Pod](https://network.learnk8s.in/explorer/?lesson=service-mesh) follows it hop by hop, with real captures and Radar's live map.

Keep the **live network console** open next to your terminal while you do this module: run `./scripts/visual-lab.sh up` from the course folder and open <http://localhost:8080> ([what it is](../big-picture/README.md#stop-0-build-the-lab-5-minutes)). Every connection your commands cause shows up there as one plain-English line. Press **— mark —** before a command to see exactly what *that* command did.

- Keep the console open before and after you mesh the apps: the calls are the same, but with Linkerd each one now travels through a **proxy** next to each Pod. Watch how the ports and the HTTP lines change.
- Linkerd's own dashboard (`linkerd viz`, later in this module) adds success rates and latency per route.

---

## Before you start

You need the cluster from Module 00. Recall one Cilium flag we set there: `socketLB.hostNamespaceOnly=true`. Cilium normally translates Service IPs at the socket level **inside Pods**, so the Pod would connect straight to a backend Pod IP. Linkerd's proxy needs to see the **Service** the app asked for (to apply routes, retries and per-request balancing), so we restrict Cilium's socket LB to the host. **If you use Cilium + Linkerd, set this flag.**

### Step 1 — Install the Linkerd CLI

`scripts/install-prereqs.sh` installs it. Or manually:

```bash
curl --proto '=https' --tlsv1.2 -sSfL --retry 5 --retry-all-errors https://run.linkerd.io/install-edge | sh
export PATH=$HOME/.linkerd2/bin:$PATH
linkerd version --client
```

### Step 2 — Gateway API CRDs, then Linkerd

Linkerd uses the Kubernetes **Gateway API** (`HTTPRoute`) for routing:

```bash
kubectl apply --server-side -f https://github.com/kubernetes-sigs/gateway-api/releases/download/v1.6.1/standard-install.yaml

linkerd check --pre                                  # is the cluster ready?
linkerd install --crds | kubectl apply -f -          # Linkerd's own CRDs
linkerd install | kubectl apply -f -                 # control plane
linkerd check                                        # wait for all √
```

```bash
kubectl -n linkerd get pods
```

```text
NAME                                      READY   STATUS    RESTARTS   AGE
linkerd-destination-6d8c8d7b9c-2k7xq      4/4     Running   0          2m
linkerd-identity-7b9f6c5d4-x9m2l          2/2     Running   0          2m
linkerd-proxy-injector-5c7d8f9b6-q4w8n    2/2     Running   0          2m
```

### Step 3 — The viz extension (metrics dashboard)

```bash
linkerd viz install | kubectl apply -f -
linkerd viz check
```

---

## Part 1 — The food court, before the mesh

Read [`manifests/00-food-court.yaml`](./manifests/00-food-court.yaml). Each workload has its **own ServiceAccount** — that will become its mesh identity.

| Workload | Image | Service |
|---|---|---|
| `customer` | netshoot | — (the client) |
| `waiter` (2 replicas, v1) | whoami | `waiter` |
| `waiter-v2` (1 replica) | whoami | `waiter-v2` |
| `chef` (2 replicas) | go-httpbin on 8080 | `chef` (80 → 8080) |

```bash
kubectl apply -f 11-service-mesh-linkerd/manifests/00-food-court.yaml
kubectl -n food-court rollout status deploy/customer
kubectl -n food-court rollout status deploy/waiter
kubectl -n food-court get pods
```

`READY 1/1`: one container per Pod, no mesh yet.

### 🕵️ Eavesdrop on a plaintext secret

The customer sends a secret token to the waiter. Let's listen on the **waiter's** network interface with an **ephemeral debug container** (it joins the Pod's network namespace, Module 02):

```bash
WAITER=$(kubectl -n food-court get pod -l app=waiter,version=v1 -o jsonpath='{.items[0].metadata.name}')
kubectl -n food-court debug $WAITER --profile=netadmin --image=nicolaka/netshoot \
  --target=whoami -c sniff -- timeout 20 tcpdump -i eth0 -nn -A "tcp port 80"
# wait until the sniffer is really running (pulling the image can take a few seconds)
for i in $(seq 60); do
  kubectl -n food-court get pod $WAITER -o jsonpath='{.status.ephemeralContainerStatuses[?(@.name=="sniff")].state.running}' | grep -q . && break
  sleep 1
done
sleep 2   # and give tcpdump a moment to start listening
```

The sniffer now records for **20 seconds**, in the background. Right away, place three orders. Send them **straight to that waiter Pod**: the `waiter` Service would spread them over both waiters, and some would miss the one you're listening to.

```bash
WAITER=$(kubectl -n food-court get pod -l app=waiter,version=v1 -o jsonpath='{.items[0].metadata.name}')
WAITER_IP=$(kubectl -n food-court get pod $WAITER -o jsonpath='{.status.podIP}')
for i in 1 2 3; do
  kubectl -n food-court exec deploy/customer -- curl -s -o /dev/null -w "%{http_code}\n" \
    -H "Authorization: Bearer SECRET-PIZZA-TOKEN" http://$WAITER_IP/
done
```

Wait for the capture to finish, then read what the sniffer caught:

```bash
WAITER=$(kubectl -n food-court get pod -l app=waiter,version=v1 -o jsonpath='{.items[0].metadata.name}')
sleep 20                                   # the capture lasts 20 seconds
kubectl -n food-court logs $WAITER -c sniff | grep -a -E "GET / HTTP|Authorization"
```

```text
IP 10.244.2.67.33250 > 10.244.1.110.80: Flags [P.], ... length 117: HTTP: GET / HTTP/1.1
..&GET / HTTP/1.1
Authorization: Bearer SECRET-PIZZA-TOKEN
```

😱 The token travels across the network **in plain text**. Anyone who can capture packets on a node (a compromised Pod with `NET_ADMIN`, a misconfigured debug tool...) can read it.

---

## Part 2 — Join the mesh

Tell Linkerd to inject proxies into every new Pod in the namespace, then restart the Pods:

```bash
kubectl annotate ns food-court linkerd.io/inject=enabled
kubectl -n food-court rollout restart deploy
kubectl -n food-court rollout status deploy/customer deploy/waiter deploy/waiter-v2 deploy/chef
# wait until the old, un-meshed Pods are gone (else later steps can pick a dying one)
kubectl -n food-court wait --for=delete pod -l '!linkerd.io/control-plane-ns' --timeout=120s
kubectl -n food-court get pods
```

```text
NAME                         READY   STATUS    RESTARTS   AGE
chef-8547d59cb-fhszz         2/2     Running   0          30s
chef-8547d59cb-xp4lj         2/2     Running   0          34s
customer-9797c76d8-cw7pf     2/2     Running   0          34s
waiter-76fccb989d-7gjw4      2/2     Running   0          34s
waiter-76fccb989d-w5ghp      2/2     Running   0          30s
waiter-v2-7bfcd6b66c-xqtsg   2/2     Running   0          34s
```

**`2/2`**: your container **plus `linkerd-proxy`**. Look inside one:

```bash
kubectl -n food-court get pod -l app=waiter,version=v1 -o jsonpath='{.items[0].spec.initContainers[*].name}{"\n"}{.items[0].spec.containers[*].name}{"\n"}'
```

```text
linkerd-init linkerd-proxy
whoami
```

### How does the proxy capture traffic?

Remember: all containers in a Pod share **one network namespace** (Module 02). The `linkerd-init` container runs once at startup and adds **iptables rules inside the Pod's namespace**:

- **Outbound**: anything the app sends → redirected to the proxy on port **4140**.
- **Inbound**: anything arriving for the app → redirected to the proxy on port **4143**.

So `curl http://waiter/` from the customer goes: customer app → customer's proxy → (mTLS over the network to port 4143) → waiter's proxy → waiter app on localhost:80. The apps never know.

| Port | Proxy listener |
|---|---|
| 4140 | Outbound (from the app) |
| 4143 | Inbound (from other proxies) |
| 4191 | Admin: metrics, readiness |

### 🕵️ Eavesdrop again

```bash
WAITER=$(kubectl -n food-court get pod -l app=waiter,version=v1 -o jsonpath='{.items[0].metadata.name}')
kubectl -n food-court debug $WAITER --profile=netadmin --image=nicolaka/netshoot \
  --target=whoami -c sniff2 -- timeout 20 tcpdump -i eth0 -nn -A "tcp port 4143 or tcp port 80"
# wait until the sniffer is really running (pulling the image can take a few seconds)
for i in $(seq 60); do
  kubectl -n food-court get pod $WAITER -o jsonpath='{.status.ephemeralContainerStatuses[?(@.name=="sniff2")].state.running}' | grep -q . && break
  sleep 1
done
sleep 2   # and give tcpdump a moment to start listening
```

Again, right away, three orders straight to that waiter Pod:

```bash
WAITER=$(kubectl -n food-court get pod -l app=waiter,version=v1 -o jsonpath='{.items[0].metadata.name}')
WAITER_IP=$(kubectl -n food-court get pod $WAITER -o jsonpath='{.status.podIP}')
for i in 1 2 3; do
  kubectl -n food-court exec deploy/customer -c netshoot -- curl -s -o /dev/null -w "%{http_code}\n" \
    -H "Authorization: Bearer SECRET-PIZZA-TOKEN" http://$WAITER_IP/
done
```

Wait for the capture to finish, then look at the packets:

```bash
WAITER=$(kubectl -n food-court get pod -l app=waiter,version=v1 -o jsonpath='{.items[0].metadata.name}')
sleep 20
kubectl -n food-court logs $WAITER -c sniff2 | grep -a " IP " | head -5
```

```text
IP 10.244.2.171.49114 > 10.244.2.183.4143: Flags [S], ...
IP 10.244.2.183.4143 > 10.244.2.171.49114: Flags [S.], ...
IP 10.244.2.171.49114 > 10.244.2.183.4143: Flags [P.], seq 1:1515, ... length 1514
..........$...x.k.....?.N.E.w.............   (random-looking bytes)
```

Count it:

```bash
WAITER=$(kubectl -n food-court get pod -l app=waiter,version=v1 -o jsonpath='{.items[0].metadata.name}')
kubectl -n food-court logs $WAITER -c sniff2 | grep -a SECRET | wc -l      # lines containing the token
```

```text
0
```

- The traffic now goes to port **4143** (the waiter's proxy), not 80.
- The payload is **TLS-encrypted** gibberish. **0** lines contain the token.
- The waiter app still received the header (the proxy decrypts it locally) — check `kubectl -n food-court exec deploy/customer -c netshoot -- curl -s -H "Authorization: Bearer X" waiter | grep Authorization`.

That's **mutual TLS**: both sides present certificates issued by `linkerd-identity` for their ServiceAccount, certificates rotate automatically every 24 h, and you wrote zero code.

---

## Part 3 — Golden metrics and live traffic

Generate traffic:

```bash
kubectl -n food-court exec deploy/customer -c netshoot -- sh -c \
  'for i in $(seq 1 60); do curl -s -o /dev/null waiter; curl -s -o /dev/null chef/get; done'
```

### Per-workload success rate, RPS, latency

```bash
linkerd viz stat deploy -n food-court
```

```text
NAME        MESHED   SUCCESS      RPS   LATENCY_P50   LATENCY_P95   LATENCY_P99   TCP_CONN
chef           2/2   100.00%   1.4rps           1ms           1ms           1ms          7
customer       1/1   100.00%   0.3rps           1ms           2ms           2ms          1
waiter         2/2   100.00%   0.6rps           1ms           1ms           1ms          2
waiter-v2      1/1   100.00%   0.3rps           1ms           1ms           1ms          1
```

These are the **golden signals** (success, traffic, latency) for every app — measured by the proxies, no instrumentation.

### Who talks to whom, and is it encrypted?

```bash
linkerd viz edges deploy -n food-court
```

```text
SRC          DST         SRC_NS        DST_NS       SECURED
customer     chef        food-court    food-court   √
customer     waiter      food-court    food-court   √
prometheus   chef        linkerd-viz   food-court   √
```

### Watch individual requests live: `tap`

<!-- test: timeout 20 -->
```bash
linkerd viz tap deploy/chef -n food-court
# in another terminal:
kubectl -n food-court exec deploy/customer -c netshoot -- curl -s -o /dev/null chef/get
```

```text
req id=0:0 proxy=in  src=10.244.2.171:44296 dst=10.244.1.17:8080 tls=true :method=GET :authority=chef :path=/get
rsp id=0:0 proxy=in  src=10.244.2.171:44296 dst=10.244.1.17:8080 tls=true :status=200 latency=632µs
end id=0:0 proxy=in  src=10.244.2.171:44296 dst=10.244.1.17:8080 tls=true duration=46µs response-length=0B
```

`tls=true` on every request. Open the dashboard with `linkerd viz dashboard &`.

> Hubble still works too! Cilium sees the encrypted TCP flows (to port 4143); Linkerd sees the HTTP requests. Together you get both views.

---

## Part 4 — Traffic splitting: canary the new waiter 🐤

[`manifests/02-traffic-split.yaml`](./manifests/02-traffic-split.yaml) is a Gateway API **HTTPRoute** whose `parentRef` is the **Service `waiter`**. It tells every client proxy: "when someone calls `waiter`, send 80% to `waiter` and 20% to `waiter-v2`".

```bash
kubectl apply -f 11-service-mesh-linkerd/manifests/02-traffic-split.yaml
kubectl -n food-court exec deploy/customer -c netshoot -- sh -c \
  'for i in $(seq 50); do curl -s waiter | grep Name; done | sort | uniq -c'
```

```text
     42 Name: waiter-v1 (polite)
     8 Name: waiter-v2 (new hire, tells jokes)
```

Same as the Emissary canary in Module 10 — but this works for **internal** calls between services, which never pass through the ingress.

### Header routing: VIPs get the new waiter

Remove the split, apply [`manifests/03-header-routing.yaml`](./manifests/03-header-routing.yaml) (`x-vip: true` → v2, everyone else → v1):

```bash
kubectl delete -f 11-service-mesh-linkerd/manifests/02-traffic-split.yaml
kubectl apply -f 11-service-mesh-linkerd/manifests/03-header-routing.yaml
kubectl -n food-court exec deploy/customer -c netshoot -- curl -s waiter | grep Name
kubectl -n food-court exec deploy/customer -c netshoot -- curl -s -H "x-vip: true" waiter | grep Name
kubectl delete -f 11-service-mesh-linkerd/manifests/03-header-routing.yaml
```

```text
Name: waiter-v1 (polite)
Name: waiter-v2 (new hire, tells jokes)
```

---

## Part 5 — Retries and timeouts 🔁⏱️

The chef (httpbin) can fail on purpose: `/status/200,503` returns 200 or 503 at random.

**Without** retries:

```bash
kubectl -n food-court exec deploy/customer -c netshoot -- sh -c \
  'for i in $(seq 20); do curl -s -o /dev/null -w "%{http_code}\n" chef/status/200,503; done | sort | uniq -c'
```

```text
     10 200
     10 503
```

[`manifests/04-retries-timeouts.yaml`](./manifests/04-retries-timeouts.yaml) attaches an HTTPRoute to the `chef` Service with annotations:

| Annotation | Meaning |
|---|---|
| `retry.linkerd.io/http: 5xx` | Retry when the response is a 5xx |
| `retry.linkerd.io/limit: "3"` | At most 3 retries per request |
| `timeout.linkerd.io/request: 2s` | Fail any request that takes more than 2 s |

```bash
kubectl apply -f 11-service-mesh-linkerd/manifests/04-retries-timeouts.yaml
sleep 5
kubectl -n food-court exec deploy/customer -c netshoot -- sh -c \
  'for i in $(seq 20); do curl -s -o /dev/null -w "%{http_code}\n" chef/status/200,503; done | sort | uniq -c'
```

```text
     19 200
      1 503
```

10 failures → 1 (a request fails only if all 4 attempts fail: 0.5⁴ ≈ 6%). And the timeout:

```bash
kubectl -n food-court exec deploy/customer -c netshoot -- \
  curl -s -o /dev/null -w "%{http_code} in %{time_total}s\n" chef/delay/3
```

```text
504 in 2.00s
```

Remove it before the next parts: `kubectl delete -f 11-service-mesh-linkerd/manifests/04-retries-timeouts.yaml`.

---

## Part 6 — Authorization: only customers may talk to the chef 🛂

Meet two intruders ([`manifests/01-intruders.yaml`](./manifests/01-intruders.yaml)):

- `food-critic`: **meshed**, but with its **own** ServiceAccount (a different identity).
- `raccoon`: **not meshed** (`linkerd.io/inject: disabled`): no proxy, no certificate.

```bash
kubectl apply -f 11-service-mesh-linkerd/manifests/01-intruders.yaml
kubectl -n food-court wait --for=condition=Ready pod/food-critic pod/raccoon
```

Before any policy, everyone gets in:

```bash
for who in deploy/customer pod/food-critic pod/raccoon; do
  echo -n "$who -> "; kubectl -n food-court exec $who -c netshoot -- curl -s -o /dev/null -w "%{http_code}\n" chef/get
done
```

```text
deploy/customer -> 200
pod/food-critic -> 200
pod/raccoon -> 200
```

[`manifests/05-authorization.yaml`](./manifests/05-authorization.yaml) has three parts:

| Resource | Says |
|---|---|
| **Server** `chef-http` | "Pods `app=chef`, port **8080**, speak HTTP/1" |
| **MeshTLSAuthentication** `only-customers` | "The identity `customer.food-court.serviceaccount.identity.linkerd.cluster.local`" |
| **AuthorizationPolicy** | "On `chef-http`, require `only-customers`" |

```bash
kubectl apply -f 11-service-mesh-linkerd/manifests/05-authorization.yaml
sleep 5
for who in deploy/customer pod/food-critic pod/raccoon; do
  echo -n "$who -> "; kubectl -n food-court exec $who -c netshoot -- curl -s -o /dev/null -w "%{http_code}\n" chef/get
done
```

```text
deploy/customer -> 200
pod/food-critic -> 403
pod/raccoon -> 403
```

- The **food critic** has a valid certificate, but the **wrong identity** → 403.
- The **raccoon** has **no** certificate at all → 403.
- Rules are based on **cryptographic identity** (ServiceAccount), not IP addresses or labels that an attacker could copy.

Compare with Cilium's policies (Module 09): Cilium decides by **labels → security identity** in the kernel; Linkerd decides by **mTLS certificate** in the proxy. Many teams use both (defense in depth).

---

## Part 7 — Rate limiting: one pizza at a time 🚦

[`manifests/06-rate-limit.yaml`](./manifests/06-rate-limit.yaml): on the chef's `Server`, at most **5 requests/s total** and **2 requests/s per client identity**.

```bash
kubectl apply -f 11-service-mesh-linkerd/manifests/06-rate-limit.yaml
sleep 5
kubectl -n food-court exec deploy/customer -c netshoot -- sh -c \
  'for i in $(seq 15); do curl -s -o /dev/null -w "%{http_code}\n" chef/get; done | sort | uniq -c'
```

```text
      4 200
     11 429
```

`429 Too Many Requests`, answered by the **chef's proxy** — the chef app never sees the flood. Remove it: `kubectl delete -f 11-service-mesh-linkerd/manifests/06-rate-limit.yaml`.

---

## Part 8 — Failure accrual: stop sending orders to the sick chef 🤧

[`manifests/07-sick-chef.yaml`](./manifests/07-sick-chef.yaml) adds a third "chef" Pod (same `app: chef` label, so the Service includes it) that answers **every** request with **500**. It passes its readiness checks, so Kubernetes happily keeps it in the Service (Module 05 can't help here!).

```bash
kubectl apply -f 11-service-mesh-linkerd/manifests/07-sick-chef.yaml
kubectl -n food-court rollout status deploy/chef-sick
kubectl -n food-court exec deploy/customer -c netshoot -- sh -c \
  'for i in $(seq 30); do curl -s -o /dev/null -w "%{http_code}\n" chef/get; done | sort | uniq -c'
```

```text
     19 200
     11 500
```

About a third of the orders get dropped. Now turn on **failure accrual** (a circuit breaker per endpoint) on the chef Service:

```bash
kubectl -n food-court annotate svc chef \
  balancer.linkerd.io/failure-accrual=consecutive \
  balancer.linkerd.io/failure-accrual-consecutive-max-failures=3 \
  balancer.linkerd.io/failure-accrual-consecutive-min-penalty=30s
sleep 5
kubectl -n food-court exec deploy/customer -c netshoot -- sh -c \
  'for i in $(seq 30); do curl -s -o /dev/null -w "%{http_code}\n" chef/get; done | sort | uniq -c'
```

```text
     27 200
      3 500
```

After **3 consecutive failures**, the client's proxy **benches** the sick endpoint for at least 30 s, then carefully tries it again. Only the first 3 requests failed. Combine with retries (Part 5) and customers would see **zero** errors.

Clean up the sick chef:

```bash
kubectl delete -f 11-service-mesh-linkerd/manifests/07-sick-chef.yaml
```

---

## Part 9 — Linkerd + Cilium: who does what?

| Feature | Cilium | Linkerd |
|---|---|---|
| Pod IPs, routing, VXLAN | ✅ | — |
| Service load balancing | ✅ per connection (eBPF) | ✅ **per request** (HTTP/2, gRPC aware) |
| Encryption | WireGuard/IPsec (node to node) | **mTLS** with per-workload identity |
| Policy | L3/L4/L7 by labels, FQDN | By **mTLS identity**, routes |
| Observability | Hubble: all flows, drops, DNS | Golden metrics, per-route, `tap` |
| Retries/timeouts/canary for internal calls | — | ✅ |

**Gotchas when combining them:**

1. Set `socketLB.hostNamespaceOnly=true` in Cilium (we did in Module 00).
2. Cilium L7 policies and Linkerd both want to proxy HTTP: Cilium sees encrypted traffic on 4143 between meshed Pods, so its HTTP rules can't read it. Use Cilium for L3/L4 and Linkerd for L7 between meshed workloads.
3. Allow port **4143** (and 4191 for probes/metrics) in your Cilium/Kubernetes NetworkPolicies for meshed Pods.

---

## Clean up

```bash
kubectl delete ns food-court
linkerd viz uninstall | kubectl delete -f -
linkerd uninstall | kubectl delete -f -
```

---

## ✅ Recap

- A mesh adds a **proxy next to every Pod**; `linkerd-init` redirects traffic into it with iptables inside the Pod's namespace.
- **mTLS** is automatic: you saw `SECRET-PIZZA-TOKEN` in plaintext before, and **0** matches after.
- Identity = **ServiceAccount**; authorization policies use it (`403` for the critic and the raccoon).
- `HTTPRoute` gives canary splits and header routing for **internal** calls; annotations add retries and timeouts.
- Rate limiting returns **429**; failure accrual benches a misbehaving Pod that readiness probes miss.

<details>
<summary><b>🧠 Quiz (click to see answers)</b></summary>

1. **What does `2/2` mean after injection?** Your container plus the `linkerd-proxy` sidecar.
2. **Why did the sniffed traffic go to port 4143 instead of 80?** The client's proxy connects to the server's proxy inbound port, which then forwards to the app on localhost.
3. **The food critic is meshed. Why did it still get 403?** Its identity (ServiceAccount) isn't in the `MeshTLSAuthentication`.
4. **Readiness probes didn't remove the sick chef. What did?** Linkerd failure accrual: the client proxies stopped sending to an endpoint after 3 consecutive failures.
5. **Why does Linkerd need `socketLB.hostNamespaceOnly=true` in Cilium?** So Pods connect to the Service IP and the proxy can apply per-route config, instead of Cilium rewriting the destination to a Pod IP at `connect()`.

</details>

---

**Next →** [Module 12: 3 AM Troubleshooting — Real Incidents, Real Fixes](../12-troubleshooting-3am/README.md)
