# Module 08 — Observability: See Every Packet with Hubble, Prometheus and Grafana

> **Goal:** turn the network from a black box into a glass box. Use **Hubble** to see every flow (who → whom, allowed or dropped, why), turn on **Layer-7 visibility** to see every HTTP request and DNS query, explore the **Hubble UI** service map, and build **metrics and dashboards** with **Prometheus + Grafana** — all fed by eBPF, with zero changes to your apps.

![Hubble observability stack](../docs/images/hubble-stack.svg)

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

- [ ] How Hubble works: eBPF → agent → Relay → CLI / UI / metrics
- [ ] The `hubble observe` filters you'll use every day
- [ ] Reading a flow: identity, verdict, direction, observation point
- [ ] **L7 visibility**: HTTP method, path, status code, latency; DNS names
- [ ] **Hubble UI**: a live service map
- [ ] **Hubble metrics** in **Prometheus**, dashboards in **Grafana**
- [ ] JSON output + `jq` for your own reports

---

## The story: CCTV for the food court 📹

Before Hubble, debugging the network was like a mall with no cameras: "a customer says their order never arrived" and you have to **guess**.

Hubble puts a **camera at every door** (the eBPF programs Cilium already runs on every Pod interface). Every time someone walks through, it writes down: who, where to, when, and whether security let them in. You can **watch live**, **rewind** (the last few thousand events per node), get a **map** of who visits whom, and **count** everything for dashboards.

No app changes. No sidecars. No sampling.

---

## 🎙️ Watch it live

Keep the **live network console** open next to your terminal while you do this module: run `./scripts/visual-lab.sh up` from the course folder and open <http://localhost:8080> ([what it is](../big-picture/README.md#stop-0-build-the-lab-5-minutes)). Every connection your commands cause shows up there as one plain-English line. Press **— mark —** before a command to see exactly what *that* command did.

- The console **is** built on Hubble, the tool this module teaches. Put one console line next to the raw `hubble observe` lines for the same request: one sentence on the left, 10–20 events on the right. This module teaches you to read the right-hand side, which has far more detail.
- **🛰️ Traffic map tab:** this module's Hubble UI, inside the console.

---

## Before you start

You need the cluster from Module 00, `pod-a/b/c` (Module 02), the kitchen (3 replicas) + Service, and the pizza-shop pointing at `http://kitchen` (Module 05).

```bash
cilium hubble port-forward &      # Relay on localhost:4245 (keep it running)
sleep 3                           # give the port-forward a moment to start listening
hubble status
```

```text
Healthcheck (via localhost:4245): Ok
Current/Max Flows: 12,285/12,285 (100.00%)
Flows/s: 138.42
Connected Nodes: 3/3
```

| Piece | Where it runs | Job |
|---|---|---|
| eBPF datapath | Kernel, every node | Emits an event for every packet decision |
| **Hubble server** | Inside each **cilium-agent** | Turns events into **flows**, keeps a ring buffer (4,095 flows/node by default) |
| **Hubble Relay** | Deployment in `kube-system` | Merges all nodes into **one** cluster-wide stream |
| **hubble CLI** | Your laptop | Query and filter flows |
| **Hubble UI** | Deployment in `kube-system` | Service map in the browser |
| **Hubble metrics** | Each agent, port 9965 | Prometheus counters/histograms |

---

## Part 1 — `hubble observe`: your new best friend

### Everything, live

<!-- test: timeout 10 -->
```bash
hubble observe --follow
```

A firehose. Press `Ctrl-C`. Let's filter.

### Filters you'll use every day

<!-- test: timeout 90 -->
```bash
# Everything pod-a sent or received
hubble observe --pod default/pod-a --last 10

# Only what pod-a sent
hubble observe --from-pod default/pod-a --last 10

# Traffic to any Pod with label app=kitchen
hubble observe --to-label app=kitchen --last 10

# A whole namespace
hubble observe --namespace kube-system --last 10

# By protocol: tcp, udp, icmp, http, dns
hubble observe --protocol icmp --last 10

# Only drops (the #1 debugging filter!)
hubble observe --verdict DROPPED --last 20

# By port, by IP
hubble observe --port 53 --last 5
hubble observe --ip 10.96.0.10 --last 5

# Combine (AND) and follow
hubble observe --from-pod default/pizza-shop --to-label app=kitchen --follow
```

| Flag | Meaning |
|---|---|
| `--last N` | The last N flows from the ring buffers |
| `--follow` / `-f` | Stream live |
| `--since 5m` | Time window |
| `--pod`, `--from-pod`, `--to-pod` | `namespace/pod-name` (prefix match) |
| `--label`, `--from-label`, `--to-label` | Kubernetes labels |
| `--verdict` | `FORWARDED`, `DROPPED`, `AUDIT`, `REDIRECTED`, `ERROR` |
| `--protocol` | `tcp`, `udp`, `icmp`, `http`, `dns`... |
| `--type` | `trace`, `drop`, `l7`, `policy-verdict` |
| `--http-status`, `--http-method`, `--http-path` | L7 filters (needs L7 visibility, Part 2) |
| `-o json` / `-o compact` / `-o dict` | Output format |

### Read a flow like a pro

```bash
POD_C=$(kubectl get pod pod-c -o jsonpath='{.status.podIP}')
kubectl exec pod-a -- curl -s -o /dev/null $POD_C
hubble observe --from-pod default/pod-a --to-pod default/pod-c --last 3
```

```text
Dec 10 03:56:24.444: default/pod-a:41452 (ID:21135) -> default/pod-c:80 (ID:4760) to-overlay FORWARDED (TCP Flags: ACK, PSH)
Dec 10 03:56:24.444: default/pod-a:41452 (ID:21135) -> default/pod-c:80 (ID:4760) to-endpoint FORWARDED (TCP Flags: ACK, PSH)
Dec 10 03:56:24.445: default/pod-a:41452 (ID:21135) -> default/pod-c:80 (ID:4760) to-endpoint FORWARDED (TCP Flags: ACK, FIN)
```

| Part | Meaning |
|---|---|
| `default/pod-a:51234` | Source Pod and port |
| `(ID:21135)` | Source **security identity** (Cilium labels → number) |
| `->` / `<-` | Request direction / reply direction |
| `to-overlay` | Observation point: going into the VXLAN tunnel (cross-node). `to-endpoint` = delivered to the Pod, `to-stack` = to the host stack, `to-proxy` = to the L7 proxy |
| `FORWARDED` | Verdict |
| `TCP Flags: ACK, PSH` | TCP flags: `SYN` (handshake), `PSH` (data), `FIN` (closing), live |

You see the same packet **twice**: leaving worker (`to-overlay`) and arriving on worker2 (`to-endpoint`). That's Module 03 in one command.

### Drops: the question Hubble answers best

```bash
hubble observe --verdict DROPPED --last 20
```

On a healthy cluster with no policies this is often empty (or shows a few drops of stray traffic). Every drop comes with a **reason**: `Policy denied`, `Stale or unroutable IP`, `No mapping for NAT masquerade`, `Unsupported L3 protocol`... In Module 09 you'll create drops on purpose and see `Policy denied DROPPED` here, and in Module 12 this one command solves two of the three incidents.

---

## Part 2 — Layer 7 visibility: see every HTTP request

By default Hubble sees **L3/L4**: IPs, ports, TCP flags. To see **HTTP** (method, path, status, latency), traffic must go through Cilium's built-in **Envoy proxy**. A policy with an HTTP rule does that. Read [`manifests/http-visibility.yaml`](./manifests/http-visibility.yaml): it allows **everything** (`fromEntities: all`, `http: [{}]`), so it **blocks nothing**; it only turns on the X-ray.

```bash
kubectl apply -f 08-observability-hubble/manifests/http-visibility.yaml
kubectl exec pod-a -- curl -s -o /dev/null kitchen/api/menu
kubectl exec pod-a -- curl -s -o /dev/null -X POST kitchen/order
hubble observe --to-label app=kitchen --protocol http --last 6
```

```text
default/pizza-shop-5567559f89-2rfqm:56060 (ID:15005) -> default/kitchen-7b47984778-q494s:80 (ID:64687) http-request FORWARDED (HTTP/1.1 GET http://kitchen/)
10.244.2.181:40326 (host) -> default/kitchen-7b47984778-q494s:80 (ID:64687) http-request FORWARDED (HTTP/1.1 GET http://10.244.2.96:80/health)
default/pod-a:48126 (ID:21135) -> default/kitchen-7b47984778-q494s:80 (ID:64687) http-request FORWARDED (HTTP/1.1 POST http://kitchen/order)
```

And the responses, with **status code and latency**:

```bash
hubble observe --from-label app=kitchen --protocol http --last 4
```

```text
default/pizza-shop-...:60142 (ID:15005) <- default/kitchen-...-q494s:80 (ID:64687) http-response FORWARDED (HTTP/1.1 200 0ms (GET http://kitchen/))
10.244.1.181:43286 (host) <- default/kitchen-...-56479:80 (ID:64687) http-response FORWARDED (HTTP/1.1 200 0ms (GET http://10.244.1.149:80/health))
```

Look what you discovered for free:

- The **pizza-shop** calls `GET /` once a second.
- `pod-a` did a `POST /order`.
- The **host** (`10.244.x.181` = `cilium_host`, i.e. the **kubelet**) calls `GET /health` every 2 s on each Pod: those are the **readiness probes** from Module 05!

L7 filters:

```bash
hubble observe --to-label app=kitchen --http-method POST --last 5
hubble observe --to-label app=kitchen --http-path '/health' --last 5
hubble observe --from-label app=kitchen --http-status 200 --last 5
```

> ⚠️ L7 visibility routes traffic through a proxy: slightly more latency and CPU. Turn it on for the services you care about, not "everything, always".

### DNS visibility

Module 06's [`dns-visibility.yaml`](../06-dns-coredns/manifests/dns-visibility.yaml) does the same for DNS:

```bash
kubectl apply -f 06-dns-coredns/manifests/dns-visibility.yaml
kubectl exec pod-a -- curl -s -o /dev/null --max-time 3 http://example.com
hubble observe --from-pod default/pod-a --protocol dns --last 8
```

You'll see every query (including the `ndots` expansions) and every answer with the IPs returned.

---

## Part 3 — JSON + jq: build your own reports

Every flow is structured data:

```bash
hubble observe --to-label app=kitchen --last 1 -o json | jq .
```

Useful fields: `.flow.source.pod_name`, `.flow.destination.workloads`, `.flow.verdict`, `.flow.drop_reason_desc`, `.flow.l7.http`, `.flow.traffic_direction`, `.flow.node_name`.

**Who is calling the kitchen, and how often?**

```bash
hubble observe --to-label app=kitchen --last 200 -o json \
  | jq -r 'select(.flow.l7.http) | .flow.source.pod_name // "host"' | sort | uniq -c
```

```text
     24 host
     17 pizza-shop-5567559f89-2rfqm
      4 pod-a
```

**Top talkers to anywhere:**

```bash
hubble observe --last 2000 -o json \
  | jq -r '"\(.flow.source.namespace // "world")/\(.flow.source.workloads[0].name // .flow.source.pod_name // "?") -> \(.flow.destination.namespace // "world")/\(.flow.destination.workloads[0].name // .flow.destination.pod_name // "?")"' \
  | sort | uniq -c | sort -rn | head
```

**All drops, grouped by reason:**

```bash
hubble observe --verdict DROPPED --last 1000 -o json | jq -r '.flow.drop_reason_desc' | sort | uniq -c
```

---

## Part 4 — Hubble UI: the live service map 🗺️

<!-- test: timeout 15 -->
```bash
cilium hubble ui
```

This port-forwards the UI and opens `http://localhost:12000`. Choose the **default** namespace.

> 🌐 **Killercoda, iximiuz Labs or a remote VM?** `cilium hubble ui` listens on the VM's `127.0.0.1`, which your browser can't reach. Use this instead, then open port `12000` in the lab's port menu ([why, and how per platform](../00-setup/README.md#opening-a-web-ui-from-killercoda-iximiuz-labs-or-a-remote-vm)):
>
> ```bash
> kubectl -n kube-system port-forward --address 0.0.0.0 svc/hubble-ui 12000:80 &
> ```

What to look for:

1. **Boxes** = workloads (`pizza-shop`, `kitchen`, `pod-a`...). **Arrows** = who talks to whom. You get an architecture diagram that draws itself.
2. Click the `kitchen` box: the flow table below filters to it. With L7 visibility on, the arrow is labeled with HTTP methods/paths.
3. Run some traffic and watch arrows appear:

   ```bash
   for i in $(seq 20); do kubectl exec pod-a -- curl -s -o /dev/null kitchen; done
   ```
4. Filter by **verdict: dropped** to see red arrows when you start applying policies in Module 09.

> If the UI page is empty, check `kubectl -n kube-system get pods -l k8s-app=hubble-ui` and that `hubble status` shows 3/3 nodes.

---

## Part 5 — Metrics: Prometheus + Grafana 📈

Flows are great for **"what happened?"**. Metrics answer **"how much, how fast, trending where?"**. In Module 00 we enabled Hubble metrics (`dns, drop, tcp, flow, port-distribution, icmp, httpV2` with workload labels). Each agent exposes them on port **9965**.

### Install Prometheus and Grafana

Cilium ships an example monitoring stack with dashboards preloaded:

```bash
kubectl apply -f https://raw.githubusercontent.com/cilium/cilium/v1.20.3/examples/kubernetes/addons/prometheus/monitoring-example.yaml
kubectl -n cilium-monitoring rollout status deploy/prometheus
kubectl -n cilium-monitoring rollout status deploy/grafana
```

### Explore in Prometheus

```bash
kubectl -n cilium-monitoring port-forward svc/prometheus 9090:9090 &
sleep 3                           # give the port-forward a moment to start listening
```

Open `http://localhost:9090` (browser lab: add `--address 0.0.0.0` and open port `9090`, [see Module 00](../00-setup/README.md#opening-a-web-ui-from-killercoda-iximiuz-labs-or-a-remote-vm)) and try these queries (or use curl as below):

| Question | PromQL |
|---|---|
| Flows/s by verdict | `sum(rate(hubble_flows_processed_total[1m])) by (verdict)` |
| Drops/s by reason | `sum(rate(hubble_drop_total[5m])) by (reason)` |
| HTTP requests/s per workload and status | `sum(rate(hubble_http_requests_total[5m])) by (destination_workload, status)` |
| HTTP error ratio for the kitchen | `sum(rate(hubble_http_requests_total{destination_workload="kitchen",status=~"5.."}[5m])) / sum(rate(hubble_http_requests_total{destination_workload="kitchen"}[5m]))` |
| p95 latency for the kitchen | `histogram_quantile(0.95, sum(rate(hubble_http_request_duration_seconds_bucket{destination_workload="kitchen"}[5m])) by (le))` |
| DNS queries/s | `sum(rate(hubble_dns_queries_total[5m])) by (qtypes)` |
| DNS errors (NXDOMAIN...) | `sum(rate(hubble_dns_responses_total{rcode!="No Error"}[5m])) by (rcode)` (e.g. `Non-Existent Domain` = NXDOMAIN) |
| New TCP connections/s | `sum(rate(hubble_tcp_flags_total{flag="SYN"}[1m]))` |

From the terminal:

```bash
# a fresh Prometheus needs a minute or two to collect data: wait until it has Hubble flows
for i in $(seq 24); do
  curl -s localhost:9090/api/v1/query --data-urlencode 'query=hubble_flows_processed_total' | grep -q '"result":\[{' && break
  sleep 5
done
curl -s localhost:9090/api/v1/query \
  --data-urlencode 'query=sum(rate(hubble_flows_processed_total[1m])) by (verdict)' \
  | jq -c '.data.result[] | [.metric.verdict, .value[1]]'
```

```text
["DROPPED","0"]
["FORWARDED","138.34"]
["REDIRECTED","3.58"]
["TRACED","0"]
```

(`REDIRECTED` = traffic sent to the L7 proxy because of our visibility policy.)

List every Hubble metric:

```bash
curl -s localhost:9090/api/v1/label/__name__/values | jq -r '.data[]' | grep ^hubble_
```

### Dashboards in Grafana

```bash
kubectl -n cilium-monitoring port-forward svc/grafana 3000:3000 &
sleep 3                           # give the port-forward a moment to start listening
```

Open `http://localhost:3000` (browser lab: add `--address 0.0.0.0` and open port `3000`) (anonymous access is enabled in this example). Go to **Dashboards** and open:

| Dashboard | Shows |
|---|---|
| **Hubble** | Flows, drops, DNS, TCP, ICMP across the cluster |
| **Hubble L7 HTTP Metrics by Workload** | Requests/s, error rate, latency per workload (pick `kitchen`) |
| **Cilium Metrics** | Agent health, BPF map pressure, policy, endpoints |
| **Cilium Operator** | IPAM and operator health |

### Make the graphs move

Generate load with a mix of good and bad requests:

```bash
kubectl exec pod-a -- sh -c 'for i in $(seq 300); do curl -s -o /dev/null kitchen/api; curl -s -o /dev/null kitchen/does-not-exist; done' &
```

Then make a kitchen Pod "sick" (Module 05 trick) and watch the **Hubble L7** dashboard and the drops panel react:

```bash
SICK_IP=$(kubectl get pod -l app=kitchen --sort-by=.metadata.creationTimestamp -o jsonpath='{.items[-1:].status.podIP}')   # the newest cook
kubectl exec pod-a -- curl -s -X POST -d 500 http://$SICK_IP/health
# ...watch a minute, then heal it:
kubectl exec pod-a -- curl -s -X POST -d 200 http://$SICK_IP/health
```

The readiness probes now return 500: you'll see `5xx` responses from the host to that Pod in the L7 panels.

---

## Part 6 — The observability toolbox at a glance

| Question | Tool |
|---|---|
| "Is traffic from A reaching B?" | `hubble observe --from-pod A --to-pod B` |
| "Why was it dropped?" | `hubble observe --verdict DROPPED` (reason included) |
| "What HTTP calls hit my service?" | L7 visibility + `hubble observe --protocol http` |
| "What is the error rate / latency?" | Prometheus `hubble_http_*`, Grafana |
| "What does my architecture look like?" | Hubble UI service map |
| "Which process made the connection?" | Tetragon (Module 07) |
| "What does the eBPF datapath think?" | `cilium-dbg monitor`, `cilium-dbg bpf ...` |

---

## Clean up

Keep Hubble running (you'll use it in every module). Keep `http-visibility` for now (Module 09 replaces it). If your laptop is struggling:

```bash
kubectl delete ns cilium-monitoring
```

---

## ✅ Recap

- Hubble turns Cilium's eBPF events into **flows**: source, destination, identity, verdict, reason, L7 details.
- `hubble observe` with `--from-pod`, `--to-label`, `--verdict DROPPED`, `--protocol http/dns` answers most networking questions in seconds.
- **L7 visibility** routes traffic via Envoy to show HTTP methods, paths, status codes and latency — no app changes.
- **Hubble metrics** + Prometheus + Grafana give rates, error ratios and latency percentiles per workload.

<details>
<summary><b>🧠 Quiz (click to see answers)</b></summary>

1. **You see `to-overlay` then `to-endpoint` for the same packet. Why two lines?** It was observed leaving the source node into the VXLAN tunnel and again arriving at the destination Pod on another node.
2. **Why do you see `GET /health` from `(host)` every 2 seconds?** Kubelet readiness probes; kubelet runs in the node's network namespace.
3. **Your HTTP filter shows nothing for a service. What's missing?** L7 visibility (an HTTP rule in a CiliumNetworkPolicy) for that service's port.
4. **Which metric gives the p95 latency per workload?** `hubble_http_request_duration_seconds_bucket` with `histogram_quantile`.
5. **Hubble only shows the last ~4,000 flows per node. How do you keep history?** Metrics in Prometheus, or export flows (Hubble exporter / Timescape / a log pipeline).

</details>

---

**Next →** [Module 09: Network Policies — Zero Trust from L3 to L7](../09-network-policy/README.md)
