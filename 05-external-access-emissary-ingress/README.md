# Module 05: External Access — NodePort & Latest Emissary-ingress v4.2.0

## Part A: NodePort & The `externalTrafficPolicy` Secret
A **NodePort** opens a port (`30000–32767`) on every node. In our `nodeport-service.yaml`, notice we set:
```yaml
externalTrafficPolicy: Local
```
- **`Cluster` (default):** Traffic can hit Node A, get SNAT'd (erasing the real client IP!), and bounce over the network to a Pod on Node B.
- **`Local`:** Traffic stays on the node it landed on, **preserving the real client IP** and avoiding an extra network hop!

Test NodePort (remember `kind-config.yaml` mapped port `31100` to your laptop's `localhost:31100`!):
```bash
kubectl apply -f 05-external-access-emissary-ingress/nodeport-service.yaml
curl -s http://localhost:31100
```
*(If running on a cloud VM, curl `http://<PUBLIC-VM-IP>:31100`.)*

---

## Part B: Latest Emissary-ingress v4.2.0 (Powered by Envoy 1.40)

Exposing every microservice on its own NodePort doesn't scale. **Emissary-ingress** (CNCF project built on **Envoy Proxy 1.40**) gives you a single, production-grade API Gateway that supports both **portable Kubernetes `Ingress`** and powerful **Emissary CRDs (`Listener`, `Mapping`)**.

### Step 1: Install Emissary-ingress v4.2.0 via Helm (Official Recommended Method)
```bash
kubectl create namespace emissary

# Install Emissary v4.2.0 CRDs
kubectl apply -f https://app.getambassador.io/yaml/emissary/4.2.0/emissary-crds.yaml
kubectl wait --timeout=90s --for=condition=available deployment emissary-apiext -n emissary-system

# Install Emissary-ingress v4.2.0 chart via OCI registry (1 replica + fixed NodePort 31211 for our lab)
helm install emissary-ingress oci://ghcr.io/emissary-ingress/emissary-ingress \
  --namespace emissary \
  --version 4.2.0 \
  --set replicaCount=1 \
  --set service.type=NodePort \
  --set service.ports[0].name=http \
  --set service.ports[0].port=80 \
  --set service.ports[0].targetPort=8080 \
  --set service.ports[0].nodePort=31211

kubectl -n emissary wait --for=condition=available --timeout=120s deploy/emissary-ingress
```

### Step 2: Deploy a Second Backend (`engine`)
```bash
kubectl create deployment engine --image=nginx:alpine
kubectl expose deployment engine --port=80
```

### Step 3: Route `/web/` via Emissary `Listener` + `Mapping`
```bash
kubectl apply -f 05-external-access-emissary-ingress/emissary-listener.yaml
kubectl apply -f 05-external-access-emissary-ingress/emissary-mapping.yaml

# Test /web/ through Envoy!
curl -i http://localhost:31211/web/
```
Look at the response headers—you'll see `server: envoy`!

### Step 4: Route `/engine` via Standard Kubernetes `Ingress`
```bash
kubectl apply -f 05-external-access-emissary-ingress/k8s-ingress.yaml

# Test /engine through the SAME Emissary Gateway!
curl -i http://localhost:31211/engine
```

You now have one Envoy-powered API Gateway routing to multiple backend services using both CRDs and standard `Ingress`—all running smoothly over Cilium eBPF!

Next up: **[Module 06: Service Mesh — Linkerd 2.20 Proxy + Cilium eBPF Coexistence](../06-service-mesh-linkerd-with-cilium/README.md)**
