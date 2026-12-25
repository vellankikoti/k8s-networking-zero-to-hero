# Module 10 — Ingress: Mastering Emissary (Envoy) with 14 Hands-on Scenarios

> **Goal:** give the outside world **one front door** to many apps. Install **Emissary-ingress** (an API gateway built on **Envoy**), then work through 14 real scenarios: path and host routing, rewrites, header routing, **canary releases**, **timeouts**, **retries**, header manipulation, **CORS**, **circuit breaking**, **sticky sessions**, **TLS/HTTPS**, and the portable Kubernetes **Ingress** object.

![Emissary architecture](../docs/images/emissary-architecture.svg)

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

- [ ] Why we need an ingress / API gateway when we already have LoadBalancer Services
- [ ] How Emissary works: **Listener → Host → Mapping → Service**
- [ ] L7 routing by **path**, **host**, and **header**
- [ ] **Canary** releases with weights
- [ ] Resilience: **timeouts**, **retries**, **circuit breakers**
- [ ] **CORS**, header add/remove, **sticky sessions**
- [ ] **TLS termination** and HTTP→HTTPS redirect
- [ ] Using the standard Kubernetes **`Ingress`** resource
- [ ] Debugging with Emissary's **diagnostics** and **Envoy stats**

---

## The story: the mall's front entrance 🏬

In Module 05, every shop that wanted customers from outside needed its **own** LoadBalancer — its own street entrance, its own IP, its own bill from the cloud. With 30 microservices, that's 30 entrances and 30 bills.

A mall has **one** main entrance with a **concierge** (the ingress). Customers walk in and say what they want:

- "`/menu/`" → the concierge points to the menu shop.
- "I'm here for `api.pizza.local`" → the API shop.
- "I'm a beta tester" → the new shop being tested.
- The concierge also enforces house rules: "if a shop doesn't answer in 2 seconds, apologize" (timeout), "try again if they slam the door" (retry), "no more than 2 people at the counter at once" (circuit breaker), and checks IDs at the HTTPS door (TLS).

| Mall | Kubernetes / Emissary |
|---|---|
| Main entrance (1 address) | Emissary's **LoadBalancer Service** |
| The concierge | **Envoy** proxy Pods |
| "Which doors are open?" | **Listener** (port + protocol) |
| "Which names do we answer to?" | **Host** (hostname + TLS) |
| Directions board | **Mapping** (prefix/host/header → Service) |
| The shops | Your **ClusterIP Services** |

### Service vs Ingress

| | LoadBalancer Service (L4) | Ingress / API gateway (L7) |
|---|---|---|
| Understands | IP + port | HTTP: hosts, paths, headers, methods |
| One per | app | cluster (shared by many apps) |
| TLS | No (passes bytes through) | Terminates TLS, manages certificates |
| Canary, retries, timeouts, CORS, auth | No | Yes |

---

## 🎙️ Watch it live

> 🧭 **See it as an animation:** [Network Explorer, Lesson 4: the front door](https://network.learnk8s.in/explorer/?lesson=ingress) follows a real request through this module's idea, hop by hop.

Keep the **live network console** open next to your terminal while you do this module: run `./scripts/visual-lab.sh up` from the course folder and open <http://localhost:8080> ([what it is](../big-picture/README.md#stop-0-build-the-lab-5-minutes)). Every connection your commands cause shows up there as one plain-English line. Press **— mark —** before a command to see exactly what *that* command did.

- Traffic from outside comes in through the gateway Pods in the `emissary` namespace; watch the console for the gateway calling the `menu` Pods when you curl the front door.
- When a route sends a share of requests to v2 (canary), count the console lines for each version.

---

## Before you start

You need the cluster from Module 00 (with Cilium **LB IPAM** for the external IP) and **helm**.

### Step 1 — Install Emissary's CRDs

Emissary adds its own resource types (`Listener`, `Host`, `Mapping`...). They are installed with their own chart:

```bash
helm install emissary-crds oci://ghcr.io/emissary-ingress/emissary-crds-chart \
  --version 4.2.0 -n emissary-system --create-namespace --wait
kubectl get crd | grep getambassador.io
```

### Step 2 — Install Emissary

Read [`emissary-values.yaml`](./emissary-values.yaml): 2 replicas, `type: LoadBalancer`, and fixed node ports **31211** (HTTP) and **31443** (HTTPS) that `kind-config.yaml` maps to your laptop.

```bash
helm install emissary-ingress oci://ghcr.io/emissary-ingress/emissary-ingress \
  --version 4.2.0 -n emissary --create-namespace \
  -f 10-ingress-emissary/emissary-values.yaml --wait
kubectl -n emissary get pods,svc
```

```text
NAME                                    READY   STATUS    RESTARTS   AGE
pod/emissary-ingress-6c9c5b9f8d-7x2kq   1/1     Running   0          60s
pod/emissary-ingress-6c9c5b9f8d-q8wlz   1/1     Running   0          60s
pod/emissary-ingress-agent-...          1/1     Running   0          60s

NAME                             TYPE           CLUSTER-IP     EXTERNAL-IP      PORT(S)
service/emissary-ingress         LoadBalancer   10.96.88.12    172.18.255.201   80:31211/TCP,443:31443/TCP
service/emissary-ingress-admin   ClusterIP      10.96.201.7    <none>           8877/TCP,8005/TCP
```

The front door has an **external IP** from Cilium LB IPAM (Module 05).

### Step 3 — Choose how you'll knock on the door

<!-- test: fails -->
```bash
GW=localhost:31211          # works on every OS (kind maps the NodePort to your laptop)
# Linux only, the "real" external IP:
# GW=$(kubectl -n emissary get svc emissary-ingress -o jsonpath='{.status.loadBalancer.ingress[0].ip}')
curl -s -o /dev/null -w "%{http_code}\n" http://$GW/
```

You'll probably get **`000`** (connection refused/reset). That's expected: since Emissary 2.0, **nothing listens until you create a Listener.**

### Step 4 — Deploy the pizza apps

Read [`manifests/00-pizza-apps.yaml`](./manifests/00-pizza-apps.yaml): in namespace `pizza`:

| App | Image | Purpose |
|---|---|---|
| `menu-v1` (2 replicas) | whoami | Current menu. Prints its name and **the headers it received** |
| `menu-v2` (1 replica) | whoami | The **new** menu, for canary/beta |
| `orders` (2 replicas) | go-httpbin | Can be **slow** (`/delay/5`) or **fail** (`/status/503`) on demand |

```bash
kubectl apply -f 10-ingress-emissary/manifests/00-pizza-apps.yaml
kubectl -n pizza rollout status deploy/menu-v1
kubectl -n pizza rollout status deploy/orders
```

---

## Scenario 1 — Open the doors: Listener + Host

[`manifests/01-listener-host.yaml`](./manifests/01-listener-host.yaml):

- **Listener** `http-listener`: Envoy listens on port **8080** (the Service's port 80 → 8080), protocol HTTP, accepts Hosts from all namespaces.
- **Host** `any-host`: answer for **any** hostname (`*`), plain HTTP allowed (`insecure.action: Route`).

```bash
GW=localhost:31211
kubectl apply -f 10-ingress-emissary/manifests/01-listener-host.yaml
sleep 5
curl -s -i http://$GW/ | head -3
```

```text
HTTP/1.1 404 Not Found
date: ...
server: envoy
```

A **404 from Envoy**: the door is open, but there are no directions yet. Progress!

---

## Scenario 2 — Path routing (Mappings)

[`manifests/02-mapping-basic.yaml`](./manifests/02-mapping-basic.yaml): `/menu/` → `menu-v1`, `/orders/` → `orders`.

```bash
GW=localhost:31211
kubectl apply -f 10-ingress-emissary/manifests/02-mapping-basic.yaml
sleep 3
curl -s http://$GW/menu/ | grep -E "Name|Hostname|GET"
curl -s http://$GW/orders/get | grep -E '"url"'
```

```text
Name: menu-v1 (classic margherita)
Hostname: menu-v1-5d8f9c7b6d-pp8gt
GET / HTTP/1.1
"url": "http://172.18.255.201/get"
```

Look closely at `GET / HTTP/1.1`: you asked for `/menu/`, but the app received **`/`**. By default **Emissary strips the matched prefix** (rewrites it to `/`). For `/orders/get` the app received `/get`. That's handy (the app doesn't need to know its public path) but surprising — Scenario 4 shows how to control it.

Call a few more times and watch `Hostname` change: Envoy load-balances across both `menu-v1` Pods.

---

## Scenario 3 — Host-based routing: one IP, many websites

[`manifests/03-host-routing.yaml`](./manifests/03-host-routing.yaml): `pizza.local` → menu, `api.pizza.local` → orders.

```bash
GW=localhost:31211
kubectl apply -f 10-ingress-emissary/manifests/03-host-routing.yaml
sleep 3
curl -s -H "Host: pizza.local" http://$GW/ | grep Name
curl -s -H "Host: api.pizza.local" http://$GW/headers | grep -A1 '"Host"'
```

```text
Name: menu-v1 (classic margherita)
    "Host": [
      "api.pizza.local"
```

Same IP, same port — Envoy picks the backend from the HTTP **`Host`** header. That's how one load balancer serves hundreds of domains. (In real life DNS points `pizza.local` and `api.pizza.local` at the gateway IP; here `-H "Host: ..."` fakes it.)

---

## Scenario 4 — Path rewrites

[`manifests/04-rewrite.yaml`](./manifests/04-rewrite.yaml):

- `/keep/` with `rewrite: ""` → path passed **unchanged**.
- `/v1/orders/` with `rewrite: /anything/` → `/v1/orders/42` becomes `/anything/42` (httpbin echoes it back).

```bash
GW=localhost:31211
kubectl apply -f 10-ingress-emissary/manifests/04-rewrite.yaml
sleep 3
curl -s http://$GW/keep/specials | grep "GET "
curl -s http://$GW/v1/orders/42 | grep '"url"'
```

```text
GET /keep/specials HTTP/1.1
  "url": "http://172.18.255.201/anything/42",
```

> 💡 Rewrites let you **version public APIs** (`/v1/...`, `/v2/...`) while backends keep simple paths.

---

## Scenario 5 — Header-based routing: beta testers see the new menu

[`manifests/05-header-routing.yaml`](./manifests/05-header-routing.yaml): a second `/menu/` Mapping that only matches if the request has `x-beta-tester: yes`, and sends it to `menu-v2`.

```bash
GW=localhost:31211
kubectl apply -f 10-ingress-emissary/manifests/05-header-routing.yaml
sleep 3
curl -s http://$GW/menu/ | grep Name
curl -s -H "x-beta-tester: yes" http://$GW/menu/ | grep Name
```

```text
Name: menu-v1 (classic margherita)
Name: menu-v2 (NEW pineapple special)
```

Employees, QA or a mobile app build can test v2 **in production** while customers see v1. Remove it before the next scenario:

```bash
kubectl delete -f 10-ingress-emissary/manifests/05-header-routing.yaml
```

---

## Scenario 6 — Canary release: 20% to the new version 🐤

[`manifests/06-canary.yaml`](./manifests/06-canary.yaml): another `/menu/` Mapping to `menu-v2` with **`weight: 20`**. The original `menu` Mapping gets the remaining 80%.

```bash
GW=localhost:31211
kubectl apply -f 10-ingress-emissary/manifests/06-canary.yaml
sleep 3
for i in $(seq 50); do curl -s http://$GW/menu/ | grep Name; done | sort | uniq -c
```

```text
     39 Name: menu-v1 (classic margherita)
     11 Name: menu-v2 (NEW pineapple special)
```

~20% go to the canary. If its error rate stays low, raise the weight (50, then 100) and finally delete the old Mapping. If customers hate pineapple: delete the canary Mapping and **100%** instantly go back to v1. No redeploys.

```bash
kubectl delete -f 10-ingress-emissary/manifests/06-canary.yaml
```

---

## Scenario 7 — Timeouts: don't keep customers waiting ⏱️

[`manifests/07-timeouts.yaml`](./manifests/07-timeouts.yaml): `/impatient/` → orders, with `timeout_ms: 2000`.

httpbin's `/delay/N` waits N seconds before answering.

```bash
GW=localhost:31211
kubectl apply -f 10-ingress-emissary/manifests/07-timeouts.yaml
sleep 3
curl -s -o /dev/null -w "%{http_code} in %{time_total}s\n" http://$GW/impatient/delay/1
curl -s -o /dev/null -w "%{http_code} in %{time_total}s\n" http://$GW/impatient/delay/5
```

```text
200 in 1.01s
504 in 2.00s
```

The slow request was cut off at exactly 2 s with **`504 Gateway Timeout`**. Without a timeout, slow backends tie up connections everywhere and one slow service can freeze your whole site.

---

## Scenario 8 — Retries: hide flaky failures 🔁

[`manifests/08-retries.yaml`](./manifests/08-retries.yaml): both Mappings rewrite to httpbin's `/status/200,503`, which returns 200 **or** 503 at random. Only `/flaky-retry/` has `retry_policy: {retry_on: 5xx, num_retries: 3}`.

```bash
GW=localhost:31211
kubectl apply -f 10-ingress-emissary/manifests/08-retries.yaml
sleep 3
echo "no retry:";   for i in $(seq 30); do curl -s -o /dev/null -w "%{http_code}\n" http://$GW/flaky/; done | sort | uniq -c
echo "with retry:"; for i in $(seq 30); do curl -s -o /dev/null -w "%{http_code}\n" http://$GW/flaky-retry/; done | sort | uniq -c
```

```text
no retry:
     17 200
     13 503
with retry:
     30 200
```

13 failures → **0**. Envoy quietly retried the 503s (each retry had a 50% chance) and the customer never noticed.

> ⚠️ Only retry **idempotent** requests (GET, PUT with the same body...). Retrying a `POST /pay` can charge a card twice. And retries multiply load on a struggling backend — combine them with circuit breakers.

---

## Scenario 9 — Add and remove headers

[`manifests/09-headers.yaml`](./manifests/09-headers.yaml): `/headers/` → menu-v1, adding request headers `x-pizza-gateway`, `x-customer-tier`, **removing** `x-secret-debug`, and adding response headers `x-served-by`, `cache-control`.

```bash
GW=localhost:31211
kubectl apply -f 10-ingress-emissary/manifests/09-headers.yaml
sleep 3
curl -s -i -H "x-secret-debug: password123" http://$GW/headers/ | grep -iE "x-served-by|cache-control|x-pizza|x-customer|x-secret"
```

```text
cache-control: public, max-age=60
x-served-by: slice-of-heaven-gateway
X-Customer-Tier: gold
X-Pizza-Gateway: emissary
```

- The **response** got `x-served-by` and `cache-control` (top, lowercase — from Envoy).
- The **app** received `X-Customer-Tier` and `X-Pizza-Gateway` (whoami prints the headers it got).
- `x-secret-debug` is **gone**: the app never saw it.

Typical uses: inject a user/tenant ID after authentication, add security headers (`strict-transport-security`), strip internal headers.

---

## Scenario 10 — CORS: which websites may call your API? 🌐

Browsers block JavaScript on `shop.example.com` from calling `api.yoursite.com` unless the API says it's OK (**CORS**). The browser first sends an `OPTIONS` "preflight" request.

[`manifests/10-cors.yaml`](./manifests/10-cors.yaml): `/cors/` allows only the origin `https://shop.example.com`.

```bash
GW=localhost:31211
kubectl apply -f 10-ingress-emissary/manifests/10-cors.yaml
sleep 3
for o in https://shop.example.com https://evil.example.com; do
  echo "== $o"
  curl -s -i -X OPTIONS -H "Origin: $o" -H "Access-Control-Request-Method: POST" http://$GW/cors/ \
    | grep -iE "^HTTP|access-control-allow-origin"
done
```

```text
== https://shop.example.com
HTTP/1.1 200 OK
access-control-allow-origin: https://shop.example.com
== https://evil.example.com
HTTP/1.1 200 OK
```

The evil site gets **no** `access-control-allow-origin` header, so the **browser** refuses to give its JavaScript the response. (CORS protects browser users; `curl` ignores it. It is not authentication.)

---

## Scenario 11 — Circuit breaker: protect a struggling kitchen 🔌

[`manifests/11-circuit-breaker.yaml`](./manifests/11-circuit-breaker.yaml): `/breaker/` allows at most **2 requests in flight** to `orders` (per Envoy Pod), with a queue of 1, and **no** retries.

Send 10 slow requests **at the same time**:

```bash
GW=localhost:31211
kubectl apply -f 10-ingress-emissary/manifests/11-circuit-breaker.yaml
sleep 3
for i in $(seq 10); do curl -s -o /dev/null -w "%{http_code}\n" http://$GW/breaker/delay/2 & done; wait
```

```text
200
200
200
200
503
503
503
503
503
503
```

About **4 × 200** (2 Emissary Pods × 2 slots each) and the rest rejected **instantly** with `503`, instead of piling up. The breaker trips so the backend can recover; clients fail fast and can retry later.

See it in Envoy's own counters (Scenario "Diagnostics" below): `upstream_rq_pending_overflow`.

---

## Scenario 12 — Sticky sessions: same user, same Pod 🍯

[`manifests/12-sticky-sessions.yaml`](./manifests/12-sticky-sessions.yaml): consistent hashing (`ring_hash`) on the `x-user` header. Envoy must see **individual Pod IPs** for this, so we add a `KubernetesEndpointResolver` (Emissary watches EndpointSlices itself instead of using the Service's ClusterIP).

```bash
GW=localhost:31211
kubectl apply -f 10-ingress-emissary/manifests/12-sticky-sessions.yaml
kubectl -n pizza scale deploy/menu-v1 --replicas=3
sleep 5
for u in alice bob carol dave erin frank; do
  echo "$u -> $(for i in 1 2 3; do curl -s -H "x-user: $u" http://$GW/sticky/ | grep Hostname | cut -d- -f4; done | tr '\n' ' ')"
done
echo "no sticky: $(for i in $(seq 6); do curl -s http://$GW/menu/ | grep Hostname | cut -d- -f4; done | tr '\n' ' ')"
```

```text
alice -> pp8gt pp8gt pp8gt
bob -> pp8gt pp8gt pp8gt
carol -> pp8gt pp8gt pp8gt
dave -> pp8gt pp8gt pp8gt
erin -> kbm9l kbm9l kbm9l
frank -> kbm9l kbm9l kbm9l
no sticky: pp8gt pp8gt pp8gt kbm9l jrtfq jrtfq
```

Each user always lands on the **same** Pod; without the header, requests spread. Useful for in-memory caches and session state. (Better: keep state out of Pods. But sometimes you can't.)

Compare with Module 05's `sessionAffinity: ClientIP`: that's L4 (by IP); this is L7 (by any header or cookie).

---

## Scenario 13 — TLS / HTTPS 🔒

Create a self-signed certificate and store it as a Kubernetes TLS Secret:

```bash
openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
  -keyout /tmp/tls.key -out /tmp/tls.crt \
  -subj "/CN=secure.pizza.local" -addext "subjectAltName=DNS:secure.pizza.local"
kubectl -n emissary create secret tls pizza-tls --cert=/tmp/tls.crt --key=/tmp/tls.key
```

[`manifests/13-tls-https.yaml`](./manifests/13-tls-https.yaml):

- **Listener** `https-listener` on port **8443** (Service 443 → 8443).
- **Host** `secure.pizza.local` using `tlsSecret: pizza-tls`, with `insecure.action: Redirect` (HTTP → HTTPS).
- **Mapping** for that hostname → menu-v1.

```bash
GW=localhost:31211
kubectl apply -f 10-ingress-emissary/manifests/13-tls-https.yaml
sleep 5

# Plain HTTP gets redirected
curl -s -o /dev/null -w "%{http_code} -> %{redirect_url}\n" -H "Host: secure.pizza.local" http://$GW/

# HTTPS works, verified against our certificate. Envoy needs a few seconds to
# load a new certificate and route, so try for up to two minutes.
# -H "Host: ..." : curl would send "secure.pizza.local:31443" (with the port),
# which doesn't match the Mapping's hostname, and Envoy would answer 404.
for i in $(seq 40); do
  curl -s --cacert /tmp/tls.crt --resolve secure.pizza.local:31443:127.0.0.1 \
    -H "Host: secure.pizza.local" https://secure.pizza.local:31443/ | grep -q Name && break
  sleep 3
done
curl -sS --cacert /tmp/tls.crt \
  --resolve secure.pizza.local:31443:127.0.0.1 -H "Host: secure.pizza.local" \
  https://secure.pizza.local:31443/ | grep -E "Name|X-Forwarded-Proto"
```

```text
301 -> https://secure.pizza.local/
Name: menu-v1 (classic margherita)
X-Forwarded-Proto: https
```

- `--resolve` makes curl send the right **SNI** name (`secure.pizza.local`), so Envoy picks the right certificate.
- `-H "Host: secure.pizza.local"`: on a non-standard port, curl puts the port in the `Host` header (`secure.pizza.local:31443`). Routes match the hostname **exactly**, so without this header Envoy finds no route and answers `404` with an empty body. A real-world classic: TLS works, the certificate is right, and you still get 404. Behind a real load balancer on port 443, the port isn't added and this problem disappears.
- Envoy **terminates TLS**: the app gets plain HTTP plus `X-Forwarded-Proto: https`, so it knows the user was secure.
- Inspect the certificate: `curl -vk --resolve secure.pizza.local:31443:127.0.0.1 https://secure.pizza.local:31443/ 2>&1 | grep -E "subject|issuer"`.

> 🏭 In production use **cert-manager** + Let's Encrypt to create and renew these Secrets automatically. Inside the cluster (Pod ↔ Pod), use a service mesh for mTLS (Module 11).

---

## Scenario 14 — The portable way: Kubernetes `Ingress`

Mappings are powerful but Emissary-specific. Kubernetes has a standard **`Ingress`** resource that every controller understands (with fewer features). The Emissary chart registers the IngressClass `ambassador`.

[`manifests/14-k8s-ingress.yaml`](./manifests/14-k8s-ingress.yaml): host `ingress.pizza.local`, `/menu` → menu-v1, `/orders` → orders.

```bash
GW=localhost:31211
kubectl get ingressclass
kubectl apply -f 10-ingress-emissary/manifests/14-k8s-ingress.yaml
sleep 5
kubectl -n pizza get ingress
curl -s -H "Host: ingress.pizza.local" http://$GW/menu | grep -E "Name|GET "
```

```text
NAME            CLASS        HOSTS                 ADDRESS          PORTS   AGE
pizza-ingress   ambassador   ingress.pizza.local   172.18.255.201   80      8s
Name: menu-v1 (classic margherita)
GET / HTTP/1.1
```

Emissary turned the Ingress into Mappings behind the scenes.

| | Kubernetes `Ingress` | Emissary `Mapping` | Gateway API (`HTTPRoute`) |
|---|---|---|---|
| Portable | ✅ any controller | ❌ Emissary only | ✅ newer standard |
| Host/path routing | ✅ | ✅ | ✅ |
| Weights, headers, retries, timeouts | ❌ (annotations, non-portable) | ✅ | ✅ (most) |
| Circuit breakers, CORS, rate limits, auth | ❌ | ✅ | Partly / via extensions |

> The **Gateway API** is the successor to Ingress. You'll use its `HTTPRoute` with Linkerd in Module 11.

---

## Diagnostics: what is Envoy thinking? 🩺

Emissary has an admin port (8877) with a **diagnostics UI**, and Envoy itself has an admin port (8001) with **stats**:

```bash
kubectl -n emissary port-forward deploy/emissary-ingress 8877:8877 8001:8001 &
sleep 3                           # give the port-forward a moment to start listening
curl -s localhost:8877/ambassador/v0/check_ready
```

- Open **http://localhost:8877/ambassador/v0/diag/** in a browser (Killercoda / iximiuz Labs: add `--address 0.0.0.0` to the port-forward and open port `8877` in the lab's port menu, [see Module 00](../00-setup/README.md#opening-a-web-ui-from-killercoda-iximiuz-labs-or-a-remote-vm)): every Mapping, which Host/Listener it belongs to, and **configuration errors** (the first place to look when a route "doesn't work").
- Envoy counters for our scenarios:

```bash
curl -s localhost:8001/stats | grep -E "upstream_rq_retry:|upstream_rq_timeout:|upstream_rq_pending_overflow:" | grep -v ": 0"
```

```text
cluster.cluster_orders_pizza_80_pizza.upstream_rq_retry: 14
cluster.cluster_orders_pizza_80_pizza.upstream_rq_timeout: 1
cluster.cluster_orders_pizza_80_pizza-1.upstream_rq_pending_overflow: 3
```

(Exact cluster names vary; numbers are **per Emissary Pod**.)

| Symptom | Check |
|---|---|
| Connection refused on the gateway port | No **Listener** for that port |
| `404` from `server: envoy` | No **Mapping** matches (prefix, hostname, headers). Check `/diag/` |
| Mapping ignored | Its `hostname` doesn't match a **Host**; YAML error shown in `/diag/` |
| `503 no healthy upstream` | Service has no ready endpoints (Module 05) or wrong port |
| `504` | Backend slower than `timeout_ms` |
| HTTPS fails, HTTP works | Secret name/namespace, SNI name, HTTPS Listener |

Hubble sees the gateway too: `hubble observe --namespace pizza --from-label app.kubernetes.io/name=emissary-ingress --last 10`.

---

## Clean up

```bash
kubectl delete -f 10-ingress-emissary/manifests/ --ignore-not-found
kubectl -n emissary delete secret pizza-tls
helm uninstall emissary-ingress -n emissary
helm uninstall emissary-crds -n emissary-system
```

---

## ✅ Recap

- An **ingress/API gateway** is one L7 front door for many Services: routing by host, path and header, plus TLS.
- Emissary = **Envoy** + Kubernetes CRDs: **Listener** (ports) → **Host** (names, TLS) → **Mapping** (routes).
- Emissary strips the matched **prefix** by default (`rewrite` controls it).
- Canary (`weight`), timeouts (`timeout_ms`), retries (`retry_policy`), circuit breakers, CORS, header edits and sticky sessions are a few lines of YAML each.
- The standard Kubernetes **Ingress** works too, with fewer features.

<details>
<summary><b>🧠 Quiz (click to see answers)</b></summary>

1. **You installed Emissary but get "connection refused". Why?** No `Listener` exists; Emissary 2+ listens on nothing by default.
2. **`/menu/specials` reaches the app as `/specials`. Bug?** Default prefix rewrite to `/`. Set `rewrite: ""` to keep the path.
3. **How do you roll back a 20% canary instantly?** Delete (or set weight 0 on) the canary Mapping.
4. **Why are retries dangerous for `POST /pay`?** Non-idempotent: a retry can repeat the payment.
5. **CORS denied an origin, but curl still gets data. Is CORS broken?** No; CORS is enforced by browsers, not servers. It is not access control.

</details>

---

**Next →** [Module 11: Service Mesh — Mastering Linkerd (mTLS, Traffic Splits, Retries, AuthZ)](../11-service-mesh-linkerd/README.md)
