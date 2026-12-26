# Module 12 — 3 AM Troubleshooting: Real Incidents, Real Fixes

> **Goal:** your phone rings at 3 AM. "Checkout is down!" This module gives you a **repeatable method** to debug any Kubernetes networking problem, then drops you into **three broken production scenarios** to fix yourself. Every tool you learned in Modules 00–11 comes together here.

![Troubleshooting flow](../docs/images/troubleshooting-flow.svg)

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

- [ ] A step-by-step method that works for almost every networking incident
- [ ] How to read curl's **exit codes** (they tell you which layer is broken)
- [ ] How to find **empty endpoints**, **wrong ports**, **policy drops** and **DNS failures**
- [ ] Using **Hubble** to turn "it doesn't work" into "this exact rule dropped this exact packet"
- [ ] A one-page **cheat sheet** of commands

---

## The method: walk the packet, layer by layer 🔦

Don't guess. Follow the packet from the client to the app, and at each step ask one question:

| # | Question | Command | If the answer is "no" |
|---|---|---|---|
| 1 | Does the **name** resolve? | `kubectl exec CLIENT -- nslookup SVC` | DNS problem → CoreDNS, egress policy to port 53 (Module 06) |
| 2 | Does the **Service** exist with the right **port**? | `kubectl get svc SVC -o wide` | Typo in name/namespace/port |
| 3 | Does it have **endpoints**? | `kubectl get endpointslices -l kubernetes.io/service-name=SVC` | Selector doesn't match Pod labels, or Pods not Ready (Module 05) |
| 4 | Does **`targetPort`** match the port the app **listens on**? | `kubectl exec POD -- netstat -tlnp` (or `ss -tlnp`) | Fix `targetPort` |
| 5 | Can you reach a **Pod IP directly**? | `kubectl exec CLIENT -- curl POD_IP:PORT` | Pod networking / policy problem |
| 6 | Is anything **dropped**? | `hubble observe --verdict DROPPED --from-pod NS/CLIENT` | Read the drop reason → policy (Module 09) |
| 7 | Is the **app** itself healthy? | `kubectl logs POD`, `kubectl exec POD -- curl localhost:PORT` | App bug, not network |

### curl exit codes are a free diagnosis

| Exit code | Message | What it usually means |
|---|---|---|
| **6** | Could not resolve host | **DNS**: name wrong, CoreDNS unreachable, egress policy blocks port 53 |
| **7** | Failed to connect / Connection refused | Reached an IP that **actively refused**: no endpoints behind a Service, or nothing listening on `targetPort` |
| **28** | Operation timed out | Packets **silently dropped**: network policy, routing, firewall |
| **52** | Empty reply from server | Connected, but the server closed without answering (crash, protocol mismatch, mesh/TLS mismatch) |
| **56** | Recv failure: Connection reset | Connection killed mid-way (proxy, policy, app crash) |
| HTTP **403** | | L7 policy (Cilium/Linkerd), authz |
| HTTP **503** | | Proxy has no healthy upstream / circuit breaker |
| HTTP **504** | | Proxy timeout: the backend is too slow |

Always use: `curl -sS -m 3 -o /dev/null -w "%{http_code}\n" URL; echo "exit=$?"`.

---

## 🎙️ Watch it live

> 🧭 **Symptom → lesson.** Each failure in this module has a Network Explorer lesson that shows it happening, hop by hop, with real captures:
>
> | You see | Watch |
> |---|---|
> | curl hangs, then exit 28 (timeout) | [Lesson 3: locked doors](https://network.learnk8s.in/explorer/?lesson=network-policy) (a policy drop) |
> | `403` from Envoy, not from your app | [Lesson 3, step 8](https://network.learnk8s.in/explorer/?lesson=network-policy#8) (an L7 rule) |
> | Hubble says `Stale or unroutable IP` | [Lesson 7: why Pod IPs break](https://network.learnk8s.in/explorer/?lesson=pod-ips-break) |
> | `NXDOMAIN`, or slow lookups for outside names | [Lesson 6: one name, eight questions](https://network.learnk8s.in/explorer/?lesson=dns-ndots) |
> | Works inside, not from your laptop | [Lesson 2: NodePort](https://network.learnk8s.in/explorer/?lesson=nodeport) |
> | 404 from the gateway | [Lesson 4: Ingress](https://network.learnk8s.in/explorer/?lesson=ingress) (no matching route) |

Keep the **live network console** open next to your terminal while you do this module: run `./scripts/visual-lab.sh up` from the course folder and open <http://localhost:8080> ([what it is](../big-picture/README.md#stop-0-build-the-lab-5-minutes)). Every connection your commands cause shows up there as one plain-English line. Press **— mark —** before a command to see exactly what *that* command did.

**At 3 AM, open the console first.** Every incident in this module leaves a trace there before you've typed a single debugging command:

- `🚫 BLOCKED by a network policy`: a policy (Module 09).
- `🚫 DROPPED: …` with another reason, or `👻 nobody at …`: a dead Pod IP or a broken route (Modules 04, 05).
- `asks 📒 … → NXDOMAIN`: a DNS name that doesn't exist (Module 06).
- **Nothing at all** when you curl: the request never left the Pod. Look at the Pod itself.

---

## Before you start

You need the cluster from Module 00 and the Hubble port-forward (`cilium hubble port-forward &`). Each incident lives in its own namespace.

> 🙈 **Don't read the YAML files first.** Deploy, observe the symptoms, and investigate with the method. Solutions are in collapsible sections.

Start Hubble's connection (it lets the `hubble` command see flows; harmless if it's already running from an earlier module):

```bash
cilium hubble port-forward &      # Hubble Relay on localhost:4245
sleep 3                           # give it a moment to start listening
hubble status
```

---

## 🚨 Incident 1 — "Checkout is down!"

```bash
kubectl apply -f 12-troubleshooting-3am/incident-1-checkout-down.yaml
kubectl -n prod-incident rollout status deploy/checkout-api
kubectl -n prod-incident wait --for=condition=Ready pod/storefront
```

**The report:** "The storefront can't reach the checkout service. All Pods are green. Nobody changed anything (they say)."

Reproduce it:

```bash
kubectl -n prod-incident exec storefront -- curl -sS -m 3 http://checkout-svc; echo "exit=$?"
```

```text
curl: (7) Failed to connect to checkout-svc port 80 after 2 ms: Could not connect to server
exit=7
```

Exit code **7**, instantly: the name resolved (not DNS) and something **refused** the connection. Walk the steps.

<details>
<summary><b>💡 Hint 1</b></summary>

```bash
kubectl -n prod-incident get pods --show-labels
kubectl -n prod-incident get svc checkout-svc -o wide
kubectl -n prod-incident get endpointslices
```

Compare the Service's **SELECTOR** with the Pods' **labels**.

</details>

<details>
<summary><b>✅ Root cause #1 and fix</b></summary>

```text
NAME           TYPE        CLUSTER-IP     PORT(S)   SELECTOR
checkout-svc   ClusterIP   10.96.31.8     80/TCP    app=checkout

NAME                 ADDRESSTYPE   PORTS     ENDPOINTS   AGE
checkout-svc-x7k2p   IPv4          <unset>   <unset>     1m
```

The Service selects `app=checkout`, but the Pods are labeled `app=checkout-api`. **No endpoints** → Cilium has a Service with zero backends → the connection is refused immediately.

```bash
kubectl -n prod-incident patch svc checkout-svc -p '{"spec":{"selector":{"app":"checkout-api"}}}'
kubectl -n prod-incident get endpointslices
```

The EndpointSlice now lists 2 Pod IPs.

</details>

Try again:

```bash
kubectl -n prod-incident exec storefront -- curl -sS -m 3 http://checkout-svc; echo "exit=$?"
```

```text
curl: (28) Connection timed out after 3002 milliseconds
exit=28
```

Progress! But a **different** error: now it's a **timeout** (28). Something is silently dropping packets. There was a second bug.

<details>
<summary><b>💡 Hint 2</b></summary>

```bash
hubble observe --namespace prod-incident --verdict DROPPED --last 5
kubectl -n prod-incident get networkpolicy,ciliumnetworkpolicy
```

</details>

<details>
<summary><b>✅ Root cause #2 and fix</b></summary>

```text
prod-incident/storefront:41820 (ID:...) <> prod-incident/checkout-api-...:80 (ID:...) Policy denied DROPPED (TCP Flags: SYN)
```

```bash
kubectl -n prod-incident get cnp deny-storefront -o yaml
```

The policy `deny-storefront` selects the checkout Pods and only allows ingress from `role: internal-batch-only`. The storefront has `role: storefront` → dropped.

Fix it properly: allow the storefront (or, as the incident's quick fix, delete the bad policy):

```bash
kubectl -n prod-incident delete cnp deny-storefront
sleep 2                     # give Cilium a moment to apply the change
kubectl -n prod-incident exec storefront -- curl -sS -m 3 -o /dev/null -w "%{http_code}\n" http://checkout-svc
```

```text
200
```

</details>

**Lesson:** one symptom ("checkout down") can hide **several** causes. The error **changing** (7 → 28) is a sign of progress, not failure. The exit code told you which layer to look at each time.

---

## 🚨 Incident 2 — "The menu is down, but every Pod is Running and Ready!"

```bash
kubectl apply -f 12-troubleshooting-3am/incident-2-menu-down.yaml
kubectl -n incident-2 rollout status deploy/menu
kubectl -n incident-2 wait --for=condition=Ready pod/customer
kubectl -n incident-2 exec customer -- curl -sS -m 3 http://menu; echo "exit=$?"
```

```text
curl: (7) Failed to connect to menu port 80 after 1 ms: Could not connect to server
exit=7
```

This time the endpoints look fine:

```bash
kubectl -n incident-2 get endpointslices -l kubernetes.io/service-name=menu
```

```text
NAME         ADDRESSTYPE   PORTS   ENDPOINTS                   AGE
menu-4hq9z   IPv4          8080    10.244.1.51,10.244.2.207    1m
```

<details>
<summary><b>💡 Hint</b></summary>

Look at the **PORTS** column above. Then ask the Pod which port it really listens on, and call a Pod IP directly:

```bash
POD_IP=$(kubectl -n incident-2 get pod -l app=menu -o jsonpath='{.items[0].status.podIP}')
kubectl -n incident-2 exec customer -- curl -sS -m 3 -o /dev/null -w "%{http_code}\n" http://$POD_IP:80
kubectl -n incident-2 exec customer -- curl -sS -m 3 http://$POD_IP:8080; echo "exit=$?"
```

</details>

<details>
<summary><b>✅ Root cause and fix</b></summary>

```text
200
curl: (7) Failed to connect to 10.244.1.51 port 8080 ...
```

The Service sends traffic to **`targetPort: 8080`**, but nginx listens on **80**. The Pods are perfectly healthy (no readiness probe checks port 8080), the endpoints exist, and every request is refused by the Pod's kernel because nothing listens on 8080.

```bash
kubectl -n incident-2 patch svc menu --type=json \
  -p '[{"op":"replace","path":"/spec/ports/0/targetPort","value":80}]'
sleep 2                     # give Cilium a moment to apply the change
kubectl -n incident-2 exec customer -- curl -sS -m 3 -o /dev/null -w "%{http_code}\n" http://menu
```

```text
200
```

**Prevent it:** use **named ports** (`containerPort: 80` with `name: http`, and `targetPort: http` in the Service), and give Pods a **readiness probe** on the real port — then a wrong port would show up as `0/1 Ready` instead of hiding.

</details>

**Lesson:** "Running and Ready" only means what your probes check. Exit **7** with **non-empty endpoints** = wrong `targetPort` (or the app isn't listening).

---

## 🚨 Incident 3 — "Nothing works by NAME. IPs work fine!"

```bash
kubectl apply -f 12-troubleshooting-3am/incident-3-dns-blackout.yaml
kubectl -n incident-3 rollout status deploy/payments
kubectl -n incident-3 wait --for=condition=Ready pod/shop
```

The shop calls payments by name, then by IP:

```bash
kubectl -n incident-3 exec shop -- curl -sS -m 5 http://payments; echo "exit=$?"
PAY_IP=$(kubectl -n incident-3 get svc payments -o jsonpath='{.spec.clusterIP}')
kubectl -n incident-3 exec shop -- curl -sS -m 5 -o /dev/null -w "%{http_code}\n" http://$PAY_IP
```

```text
curl: (6) Could not resolve host: payments
exit=6
200
```

Exit **6** → DNS. But CoreDNS is fine for everyone else:

```bash
kubectl run dns-check --restart=Never --image=nicolaka/netshoot -- nslookup kubernetes.default
kubectl wait --for=jsonpath='{.status.phase}'=Succeeded pod/dns-check --timeout=120s
kubectl logs dns-check          # a Pod in the default namespace resolves names fine
kubectl delete pod dns-check
```

<details>
<summary><b>💡 Hint</b></summary>

```bash
hubble observe --namespace incident-3 --verdict DROPPED --last 5
kubectl -n incident-3 get networkpolicy -o yaml
```

</details>

<details>
<summary><b>✅ Root cause and fix</b></summary>

```text
incident-3/shop:44120 (ID:...) <> kube-system/coredns-...:53 (ID:...) policy-verdict:none EGRESS DENIED (UDP)
incident-3/shop:44120 (ID:...) <> kube-system/coredns-...:53 (ID:...) Policy denied DROPPED (UDP)
```

The "security hardening" policy `shop-egress-lockdown` turned on **egress** filtering for the shop and allowed **only** TCP/80 to payments. DNS queries to CoreDNS (UDP/TCP 53, in `kube-system`) are now **denied**. Calls by IP don't need DNS, so they keep working, which makes this bug very confusing.

Fix: add an egress rule for DNS ([`solutions/incident-3-allow-dns.yaml`](./solutions/incident-3-allow-dns.yaml)). Policies are additive, so the new one just adds DNS:

```bash
kubectl apply -f 12-troubleshooting-3am/solutions/incident-3-allow-dns.yaml
sleep 2                     # give Cilium a moment to apply the change
kubectl -n incident-3 exec shop -- curl -sS -m 5 -o /dev/null -w "%{http_code}\n" http://payments
```

```text
200
```

</details>

**Lesson:** whenever you add **any** egress policy, **always** allow DNS. "Works by IP, not by name" = DNS, every time.

---

## Clean up

```bash
kubectl delete ns prod-incident incident-2 incident-3
```

---

## 🗂️ The 3 AM cheat sheet

### "Is it DNS?"

<!-- test: skip cheat-sheet template with placeholders (POD, NS...) -->
```bash
kubectl exec POD -- cat /etc/resolv.conf
kubectl exec POD -- nslookup SVC.NAMESPACE
kubectl -n kube-system get pods -l k8s-app=kube-dns
hubble observe --protocol dns --from-pod NS/POD --last 20
```

### Services and endpoints

<!-- test: skip cheat-sheet template with placeholders (POD, NS...) -->
```bash
kubectl get svc SVC -o wide                                  # selector, ports
kubectl get endpointslices -l kubernetes.io/service-name=SVC # who's behind it
kubectl get pods -l KEY=VALUE -o wide                        # do labels match?
kubectl describe pod POD | grep -A5 Readiness                # why not Ready?
```

### "Which IP is this?" (30 seconds to classify any address)

| The IP is… | It's a… | Then check |
|---|---|---|
| equal to a node's `INTERNAL-IP` (`kubectl get nodes -o wide`) | node, or a `hostNetwork` Pod on it | `kubectl get pods -A -o wide --field-selector spec.nodeName=<node>`, `ss -tlnp` on the node for the port |
| inside a node's `podCIDR` (`kubectl get nodes -o custom-columns=N:.metadata.name,CIDR:.spec.podCIDR`) | normal Pod on that node | `kubectl get pods -A -o wide \| grep <ip>`, `cilium-dbg bpf ipcache get <ip>` |
| inside the Service range (`10.96.0.0/16` here) | Service ClusterIP | `kubectl get svc -A \| grep <ip>`, then its EndpointSlices |
| anything else | outside the cluster (`world`) | DNS, egress policy, NAT (Modules 03, 09) |

### Pod networking

<!-- test: skip cheat-sheet template with placeholders (POD, NS...) -->
```bash
kubectl exec POD -- ip addr; kubectl exec POD -- ip route
kubectl exec POD -- ss -tlnp                                 # what is listening?
kubectl debug POD -it --image=nicolaka/netshoot --target=CONTAINER   # tools in any Pod
kubectl -n NS debug POD --profile=netadmin --image=nicolaka/netshoot --target=CONTAINER -- tcpdump -i eth0 -nn
```

### Cilium and Hubble

<!-- test: skip cheat-sheet template with placeholders (POD, NS...) -->
```bash
cilium status
hubble observe --verdict DROPPED --last 50
hubble observe --from-pod NS/A --to-pod NS/B --follow
kubectl get networkpolicy,cnp,ccnp -A
kubectl -n kube-system exec ds/cilium -c cilium-agent -- cilium-dbg service list
kubectl -n kube-system exec ds/cilium -c cilium-agent -- cilium-dbg endpoint list
kubectl -n kube-system exec ds/cilium -c cilium-agent -- cilium-dbg bpf ipcache get IP
cilium connectivity test                                     # full self-test (slow)
```

### Ingress and mesh

<!-- test: skip cheat-sheet template with placeholders (POD, NS...) -->
```bash
kubectl -n emissary port-forward deploy/emissary-ingress 8877 &   # then /ambassador/v0/diag/
linkerd check; linkerd viz stat deploy -n NS; linkerd viz tap deploy/X -n NS
linkerd viz edges deploy -n NS                                     # is it mTLS?
```

### Symptom → most likely cause

| Symptom | Most likely cause | Module |
|---|---|---|
| Pods stuck `ContainerCreating`, nodes `NotReady` | CNI not installed / Cilium not ready | 00 |
| Works by IP, not by name | DNS / egress policy missing port 53 | 06, 09 |
| Exit 7, empty endpoints | Selector/label mismatch, Pods not Ready | 05 |
| Exit 7, endpoints exist | Wrong `targetPort` / app not listening | 05 |
| Exit 28 timeouts | Network policy drop (check Hubble) | 09 |
| Works after Pod restart, breaks later | Hard-coded Pod IP | 04 |
| Some requests fail during rollout | No readiness probe / single replica | 05 |
| App sees node IP instead of client IP | `externalTrafficPolicy: Cluster` SNAT | 05 |
| NodePort works on some nodes only | `externalTrafficPolicy: Local` without Pods there | 05 |
| Large requests hang, small ones work | MTU (VXLAN overhead) | 03 |
| `404` from `server: envoy` | No matching Emissary Mapping/Host | 10 |
| `403` from a proxy | Cilium L7 policy or Linkerd authorization | 09, 11 |
| `503`/`504` from a proxy | No healthy upstream / timeout / circuit breaker | 10, 11 |

---

## ✅ Recap

- Follow the packet: **DNS → Service → endpoints → targetPort → Pod IP → policy → app**.
- The curl **exit code** points to the broken layer: **6** DNS, **7** refused (endpoints/port), **28** dropped (policy/routing).
- **Hubble** turns silent drops into explicit `Policy denied DROPPED` lines with source and destination.
- Fix one thing at a time and re-test: a **changing** error means progress.

🎓 **Congratulations!** You've gone from "what is a network namespace?" to debugging production incidents with eBPF, Hubble, an API gateway and a service mesh. Go back to the [course home](../README.md) for the full map, and re-run any module whenever you want to touch it again.

**Ready for the mastery track?** The next three modules take Calico, Cilium and eBPF apart, one command at a time.

**Next →** [Module 13: Calico Deep Dive — BGP, Blocks, Fake Gateways and iptables](../13-calico-deep-dive/README.md)
