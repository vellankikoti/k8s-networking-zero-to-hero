# Kubernetes Networking: Zero to Hero (Cilium eBPF, Emissary-ingress & Linkerd)

Welcome to the **Zero-to-Hero Kubernetes Networking** hands-on repository!

Most engineers can run `kubectl apply -f deployment.yaml`. Very few truly understand **what happens inside the Linux kernel when a packet leaves Pod A, crosses a node, hits a Service, gets inspected by eBPF, passes through Emissary-ingress, and gets encrypted by Linkerd mTLS**. Mastering this layer is what turns a good engineer into a **Senior Platform Engineer or Cloud Architect**.

This lab modernizes the classic Kubernetes Networking 101 journey for **2026**—running on **Kubernetes 1.37**, **Cilium 1.20+ (eBPF)**, **Hubble**, **Emissary-ingress v4.2.0 (Envoy 1.40)**, and **Linkerd 2.20 (`edge-26.x`)**—with simple English, funny real-world analogies, deep Linux kernel explanations, and hands-on labs you can run right on your laptop.

---

## Learning Roadmap

| Module | Topic | What You Will Master |
| :--- | :--- | :--- |
| **[00-setup](./00-setup/README.md)** | Multi-Node Lab Setup | Spin up a 3-node Kind cluster with **no default CNI** and **no `kube-proxy`**, plus Cilium 1.20 + Hubble. |
| **[01-cilium-ebpf-kernel-deep-dive](./01-cilium-ebpf-kernel-deep-dive/README.md)** | Pod Networking & Linux Kernel eBPF | Network namespaces, `veth`/`netkit`, eBPF Verifier & JIT, XDP/TC/Socket hooks, BPF maps, and cross-node VXLAN/Geneve. |
| **[02-services-and-ebpf-loadbalancing](./02-services-and-ebpf-loadbalancing/README.md)** | Services & Killing `kube-proxy` | Why `iptables` collapses at scale ($O(n)$) vs. Cilium eBPF Socket-Level Load Balancing ($O(1)$), `EndpointSlice`, and `cilium-dbg`. |
| **[03-coredns-statefulsets-ndots](./03-coredns-statefulsets-ndots/README.md)** | CoreDNS, Headless Services & `ndots:5` | Cluster DNS resolution, StatefulSets with stable DNS identities, and solving the infamous `ndots:5` DNS storm. |
| **[04-cilium-observability-hubble-security](./04-cilium-observability-hubble-security/README.md)** | Why Cilium Is the Observability Expert | Kernel ring buffers, Hubble L3/L4/L7 & DNS visibility without sidecars, L7 `CiliumNetworkPolicy` lockdown, and Tetragon. |
| **[05-external-access-emissary-ingress](./05-external-access-emissary-ingress/README.md)** | External Access & Emissary-ingress v4.2 | NodePort, `externalTrafficPolicy: Local` vs `Cluster`, and Emissary-ingress v4.2.0 (`Listener`, `Mapping`, and `Ingress`). |
| **[06-service-mesh-linkerd-with-cilium](./06-service-mesh-linkerd-with-cilium/README.md)** | Linkerd 2.20 Proxy + Cilium Coexistence | Running Linkerd mTLS alongside Cilium eBPF (including the critical `socketLB.hostNamespaceOnly=true` production gotcha!). |
| **[07-3am-troubleshooting-war-stories](./07-3am-troubleshooting-war-stories/README.md)** | 3 AM PagerDuty Fire Drill | Debug a broken production stack live using Hubble, `cilium-dbg`, `dig`, and `nicolaka/netshoot`. |

---

## Quick Start (2 Minutes)

Prerequisites: `docker`, `kind`, `kubectl`, `helm`, `cilium` CLI, `hubble` CLI, and `linkerd` CLI.

```bash
# 1. Spin up the 3-node cluster with Cilium eBPF + Hubble
./scripts/setup-cluster.sh

# 2. Verify all 3 nodes are Ready and Cilium is healthy
kubectl get nodes
cilium status
```

Then start with **[Module 00: Setup](./00-setup/README.md)** and work your way through **Module 07**!

---

## Push This Repo to Your Own GitHub

```bash
git remote add origin https://github.com/<YOUR-USERNAME>/k8s-networking-zero-to-hero.git
git branch -M main
git push -u origin main
```
