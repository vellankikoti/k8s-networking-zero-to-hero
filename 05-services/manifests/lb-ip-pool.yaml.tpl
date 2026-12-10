# Template: the setup step replaces PREFIX with the first two numbers of
# your Docker 'kind' network (usually 172.18 -> 172.18.255.200 - .250).
apiVersion: cilium.io/v2
kind: CiliumLoadBalancerIPPool
metadata:
  name: kind-pool
spec:
  blocks:
    - start: PREFIX.255.200
      stop: PREFIX.255.250
