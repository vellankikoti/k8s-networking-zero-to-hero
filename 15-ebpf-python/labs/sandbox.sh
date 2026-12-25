#!/usr/bin/env bash
# A tiny "Pod" built by hand (Module 01 style) so you can try every lab on any
# Linux machine, even without a cluster. Run as root.
#
#   sudo ./sandbox.sh up     create netns "pod1" (10.244.9.10) + web server on :80
#                            + a firewall rule that silently DROPS port 81
#                            + a host-side web server on 127.0.0.1:8088
#   sudo ./sandbox.sh down   remove everything
set -euo pipefail

case "${1:-}" in
  up)
    ip netns add pod1
    ip link add veth-host type veth peer name veth-pod
    ip link set veth-pod netns pod1
    ip addr add 10.244.9.1/24 dev veth-host
    ip link set veth-host up
    ip netns exec pod1 ip addr add 10.244.9.10/24 dev veth-pod
    ip netns exec pod1 ip link set veth-pod up
    ip netns exec pod1 ip link set lo up
    ip netns exec pod1 iptables -A INPUT -p tcp --dport 81 -j DROP     # 💥 port 81: silent drop
    # setsid + nohup: keep the servers running after this script (and sudo's
    # terminal) exits. Ubuntu's sudo runs commands in their own pseudo-terminal,
    # and plain background jobs die with it.
    setsid nohup ip netns exec pod1 python3 -m http.server 80 >/dev/null 2>&1 < /dev/null &   # port 80: a web server
    setsid nohup python3 -m http.server 8088 --bind 127.0.0.1 >/dev/null 2>&1 < /dev/null &  # a host-side server on 127.0.0.1:8088
    echo $! > /tmp/ebpf-sandbox-8088.pid
    sleep 2
    echo "✅ 'pod1' is up at 10.244.9.10:  :80 answers, :81 is silently dropped, :82 is closed"
    echo "✅ host web server on 127.0.0.1:8088"
    ;;
  down)
    ip netns pids pod1 2>/dev/null | xargs -r kill
    [ -f /tmp/ebpf-sandbox-8088.pid ] && kill "$(cat /tmp/ebpf-sandbox-8088.pid)" 2>/dev/null; rm -f /tmp/ebpf-sandbox-8088.pid
    ip netns del pod1 2>/dev/null || true
    ip link del veth-host 2>/dev/null || true
    echo "🧹 sandbox removed"
    ;;
  *)
    echo "usage: sudo $0 up|down"; exit 1 ;;
esac
