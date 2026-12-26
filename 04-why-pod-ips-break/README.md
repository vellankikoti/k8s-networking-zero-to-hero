# Module 04 — Why Pod IPs Break: The Trouble, Live 🔥

> **Goal:** do the "obvious" thing — connect one app to another using a Pod IP — and then **watch it break** in four different, very realistic ways. Feeling this pain is the best way to understand *why* Kubernetes Services exist (Module 05 fixes every one of these).

![Why hard-coding a Pod IP is a trap](../docs/images/pod-ip-problem.svg)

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

- [ ] Pods are **cattle, not pets**: they are replaced, not repaired
- [ ] Why a Pod IP changes on **delete**, **rollout**, **node failure** and **rescheduling**
- [ ] Why a Pod IP gives you **no load balancing** and **no failover**
- [ ] The scariest bug of all: **IP reuse** (talking to the wrong app)
- [ ] The 3 things you actually need: **a stable name, load balancing, health awareness**

---

## The story: the pizza shop that saved a phone number 📵

The **pizza shop** (frontend) takes orders and sends them to the **kitchen** (backend). On Monday the shop writes the kitchen's direct phone number on a sticky note: `10.244.2.59`. Works great.

On Tuesday the kitchen is renovated. The cooks move to a brand-new room with a **new phone number**. Nobody tells the shop. The shop keeps calling the old number... ringing an empty room. Orders pile up. Customers riot.

That's exactly what happens when you hard-code a Pod IP.

---

## 🎙️ Watch it live

> 🧭 **See it as an animation:** [Network Explorer, Lesson 7: the shop that saved a phone number](https://network.learnk8s.in/explorer/?lesson=pod-ips-break) follows it hop by hop, with real captures and Radar's live map.

Keep the **live network console** open next to your terminal while you do this module: run `./scripts/visual-lab.sh up` from the course folder and open <http://localhost:8080> ([what it is](../big-picture/README.md#stop-0-build-the-lab-5-minutes)). Every connection your commands cause shows up there as one plain-English line. Press **— mark —** before a command to see exactly what *that* command did.

This module's whole lesson fits in four lines of the console. The shop calls the kitchen by its **Pod IP**; you delete that Pod; the shop keeps calling an address that nobody owns any more:

```text
12:12:27  📦 pizza-shop-jpfmg ⇄ 🍽️ kitchen-6rtfp   💬 GET http://10.244.1.65/ → ✅ 200 in 2 ms
12:12:34  📦 pizza-shop-jpfmg ─▶ 👻 nobody at 10.244.1.65 (no Pod has this IP now) :80   🚫 DROPPED: stale or unroutable ip
12:12:56  🔁 pizza-shop ─▶ 👻 nobody at 10.244.1.65 (no Pod has this IP now) :80  still 🚫 DROPPED: stale or unroutable ip  ×3 more in the last 10 s
12:13:05  📦 pizza-shop-knrtc ⇄ 🍽️ kitchen-flgdx   💬 GET http://kitchen/ → ✅ 200 in 3 ms
```

The last line is the happy ending you'll build in Module 05: call the kitchen by **name**.

---

## Meet the apps

| App | Image | What it does |
|---|---|---|
| **kitchen** (Deployment) | `traefik/whoami` | Answers every request with its own **Pod name** and IP. Perfect for seeing *who* answered. |
| **pizza-shop** (Deployment) | `nicolaka/netshoot` | Every second, calls `$KITCHEN_URL` and prints ✅ with the cook's name, or ❌ if the kitchen didn't answer. |

Open the two files in [`manifests/`](./manifests/) and read the comments.

---

## Step 1 — Deploy the kitchen and hard-code its Pod IP

```bash
kubectl apply -f 04-why-pod-ips-break/manifests/
kubectl rollout status deploy/kitchen
kubectl get pods -l app=kitchen -o wide
```

Grab the kitchen Pod's IP and give it to the pizza shop:

```bash
KITCHEN_IP=$(kubectl get pod -l app=kitchen -o jsonpath='{.items[0].status.podIP}')
echo "Kitchen phone number: $KITCHEN_IP"

kubectl set env deploy/pizza-shop KITCHEN_URL=http://$KITCHEN_IP
kubectl rollout status deploy/pizza-shop
```

> `kubectl set env` changes an environment variable in the Deployment. That creates a **new** pizza-shop Pod with the new setting (and removes the old one).

Open a **second terminal** and keep it open for the whole module. It's your "order screen":

<!-- test: timeout 20 -->
```bash
kubectl logs -f deploy/pizza-shop
```

```text
✅ 03:34:11 order cooked by kitchen-59dcddf65b-dxqdf
✅ 03:34:12 order cooked by kitchen-59dcddf65b-dxqdf
✅ 03:34:13 order cooked by kitchen-59dcddf65b-dxqdf
```

Everything works. Ship it to production? Let's see. 😈

---

## 💥 Scenario 1 — The Pod is deleted

Pods die all the time: a node is drained for maintenance, the Pod is evicted for using too much memory, someone runs `kubectl delete pod`, a spot instance disappears...

```bash
kubectl delete pod -l app=kitchen
kubectl get pods -l app=kitchen -o wide
```

The Deployment **immediately creates a replacement**. Look at its IP. Now look at your order screen:

```text
✅ 03:34:13 order cooked by kitchen-59dcddf65b-dxqdf
❌ 03:34:15 kitchen unreachable at http://10.244.2.61
❌ 03:34:18 kitchen unreachable at http://10.244.2.61
❌ 03:34:21 kitchen unreachable at http://10.244.2.61
```

**The kitchen is running and healthy — and the shop is completely down.** It will stay down forever, because the shop is still calling the old number:

```bash
echo "Shop calls:      $(kubectl get deploy pizza-shop -o jsonpath='{.spec.template.spec.containers[0].env[?(@.name=="KITCHEN_URL")].value}')"
echo "Kitchen now at:  http://$(kubectl get pod -l app=kitchen -o jsonpath='{.items[0].status.podIP}')"
```

(The first line reads the address straight from the pizza-shop's own configuration: that's the number it keeps dialing.)

### 🤔 Why does a new Pod get a new IP?

A Pod is not "restarted" — it is **replaced**. The new Pod gets a new name (`kitchen-59dcddf65b-nl789`), a new network namespace, a new veth cable and a **new IP** from the node's pool. It might even land on a **different node** with a completely different Pod CIDR.

> 🐄 **Cattle, not pets.** You don't nurse a sick Pod back to health; Kubernetes shoots it and brings a new one. Anything that depends on a specific Pod's identity (name, IP) will break.

Point the shop at the new IP to recover (we'll do this "manual fix" one more time, then never again):

```bash
KITCHEN_IP=$(kubectl get pod -l app=kitchen -o jsonpath='{.items[0].status.podIP}')
kubectl set env deploy/pizza-shop KITCHEN_URL=http://$KITCHEN_IP
kubectl rollout status deploy/pizza-shop
```

Your order screen stops when the shop Pod is replaced. Restart it: `kubectl logs -f deploy/pizza-shop`.

---

## 💥 Scenario 2 — A normal deployment (rollout)

Every time you ship a new version, change a config value, or rotate a secret, Kubernetes does a **rolling update**: new Pods come up, old Pods go away. Let's simulate one with a restart:

```bash
kubectl rollout restart deploy/kitchen
kubectl rollout status deploy/kitchen
kubectl get pods -l app=kitchen -o wide
```

Order screen:

```text
❌ 03:36:02 kitchen unreachable at http://10.244.2.137
❌ 03:36:03 kitchen unreachable at http://10.244.2.137
```

Broken again. **Every single deployment** of the kitchen team breaks the pizza shop. The teams start hating each other. 😤

---

## 💥 Scenario 3 — Scaling up does nothing (no load balancing)

Black Friday! The kitchen team scales to 3 cooks:

<!-- test: timeout 120 -->
```bash
kubectl scale deploy/kitchen --replicas=3
kubectl rollout status deploy/kitchen
kubectl get pods -l app=kitchen -o wide

# fix the shop one more time, pointing at the FIRST cook
KITCHEN_IP=$(kubectl get pod -l app=kitchen -o jsonpath='{.items[0].status.podIP}')
kubectl set env deploy/pizza-shop KITCHEN_URL=http://$KITCHEN_IP
kubectl rollout status deploy/pizza-shop
kubectl logs -f deploy/pizza-shop
```

```text
✅ 03:37:10 order cooked by kitchen-59dcddf65b-4kq2m
✅ 03:37:11 order cooked by kitchen-59dcddf65b-4kq2m
✅ 03:37:12 order cooked by kitchen-59dcddf65b-4kq2m
```

**Every** order goes to **the same cook**. The other two stand around eating the toppings. A Pod IP is one phone line to one person — there's no switchboard to spread calls.

Now kill **only that one** cook:

```bash
# the cook the shop is hard-wired to: read it from the shop's own config
KITCHEN_IP=$(kubectl get deploy pizza-shop -o jsonpath='{.spec.template.spec.containers[0].env[?(@.name=="KITCHEN_URL")].value}' | sed 's#http://##')
echo "The shop calls $KITCHEN_IP. Deleting that cook..."
kubectl delete pod -l app=kitchen --field-selector status.podIP=$KITCHEN_IP
```

Order screen: ❌❌❌. **Two perfectly healthy cooks are available, and the shop is still down.** No failover.

---

## 💥 Scenario 4 — The scariest one: IP reuse 👻

When a Pod dies, its IP goes **back into the pool**. Sooner or later, a **completely different Pod** — maybe from another team, another app, another namespace — gets that same IP.

Now the pizza shop's hard-coded number doesn't fail... **it connects to the wrong app.** Orders go to the *payments* service. Or worse: to a debugging Pod. No error, no alert, just silently wrong data.

This one is hard to trigger on purpose in a tiny lab (the pool is big), but it happens in real clusters with busy nodes and small Pod CIDRs. It's the reason security tools must never trust Pod IPs alone (Cilium uses **identities** instead, Module 03).

---

## 💥 Scenario 5 (thought experiment) — A node dies

If `worker` crashes, every Pod on it disappears. After about 5 minutes Kubernetes marks them lost and recreates them on `worker2` — with IPs from **`worker2`'s** Pod CIDR (`10.244.1.x`). Every hard-coded `10.244.2.x` in your config is now pointing at a dead network.

> Want to try it? `docker stop k8s-networking-worker`, wait ~5 minutes, watch `kubectl get pods -o wide`, then `docker start k8s-networking-worker`.

---

## 🧠 What we actually need

Write it down. To talk to "the kitchen" reliably, the pizza shop needs:

| Need | Why | Pod IP gives it? |
|---|---|---|
| **A stable name or address** that never changes | Pods are replaced constantly | ❌ |
| **Automatic tracking** of which Pods currently exist | Rollouts, crashes, scaling, node failures | ❌ |
| **Load balancing** across all healthy Pods | Use all 3 cooks, not 1 | ❌ |
| **Health awareness**: skip Pods that aren't ready | Don't send orders to a cook who's still putting on an apron | ❌ |
| **Service discovery** by name (DNS) | Humans and config files want `kitchen`, not `10.244.2.59` | ❌ |

All five are exactly what a **Kubernetes Service** provides. Leave everything running and continue to Module 05, where we fix the pizza shop **with a single command** and then try to break it again (spoiler: you can't).

---

## ✅ Recap

- A Pod IP belongs to **one Pod instance**. Delete, rollout, reschedule or node failure → **new Pod, new IP**.
- A Pod IP gives **no load balancing** (one Pod gets everything) and **no failover**.
- Old IPs get **reused** by other Pods → silently talking to the wrong app.
- Never hard-code Pod IPs in configs, env vars, or firewall rules.

<details>
<summary><b>🧠 Quiz (click to see answers)</b></summary>

1. **An app container crashes and is restarted by the kubelet. Does the Pod IP change?**
   No — the Pod (and its `pause`-held namespace) survives; only the container restarts. The IP changes when the **Pod** is replaced.
2. **`kubectl rollout restart` — new IPs or the same?** New Pods → new IPs.
3. **You hard-coded the IP of replica #1 of 3. Replica #1 dies. What happens?** Outage, even though 2 healthy replicas exist.
4. **Why is IP reuse more dangerous than a timeout?** It fails *silently* by talking to the wrong workload.

</details>

---

**Next →** [Module 05: Services — One Stable Address for Ever-Changing Pods](../05-services/README.md)
