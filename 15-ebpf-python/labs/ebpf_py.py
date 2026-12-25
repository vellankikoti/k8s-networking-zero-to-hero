"""
Tiny helper shared by every lab: Python is the brain, bpftrace is the hands.

bpftrace compiles a small script into eBPF, loads it into the kernel and
prints events as JSON lines (-f json). This module starts bpftrace, reads
those lines and hands each event to your Python code.

Where does the eBPF run?
  * ON_NODE unset          -> on this machine (a Linux host or VM). Loading eBPF
                              needs root: if you're not root, bpftrace is started
                              with sudo for you (you may be asked for your password)
  * ON_NODE="kubectl -n kube-system exec -i bpftrace --"
                           -> inside the kind node's kernel, through the
                              privileged bpftrace Pod (labs/bpftrace-pod.yaml)
"""
import ipaddress
import json
import os
import re
import shlex
import subprocess
import sys

ON_NODE = shlex.split(os.environ.get("ON_NODE", ""))
# Option A (this machine) needs root for eBPF. Rather than making you remember
# "sudo here, no sudo there", only the bpftrace process gets sudo, and only if needed.
WHERE = ON_NODE if ON_NODE else ([] if os.geteuid() == 0 else ["sudo"])

# The lab cluster's address plan (Module 00). Override with env vars if yours differs.
NETS = [
    ("pod", ipaddress.ip_network(os.environ.get("POD_CIDR", "10.244.0.0/16"))),
    ("service", ipaddress.ip_network(os.environ.get("SVC_CIDR", "10.96.0.0/16"))),
    ("node", ipaddress.ip_network(os.environ.get("NODE_CIDR", "172.18.0.0/16"))),
    ("loopback", ipaddress.ip_network("127.0.0.0/8")),
]

TCP_STATES = {1: "ESTABLISHED", 2: "SYN_SENT", 3: "SYN_RECV", 4: "FIN_WAIT1",
              5: "FIN_WAIT2", 6: "TIME_WAIT", 7: "CLOSE", 8: "CLOSE_WAIT",
              9: "LAST_ACK", 10: "LISTEN", 11: "CLOSING", 12: "NEW_SYN_RECV"}


def kind_of(ip):
    """'pod', 'service', 'node', 'loopback' or 'external'."""
    addr = ipaddress.ip_address(ip)
    for name, net in NETS:
        if addr in net:
            return name
    return "external"


def ip4(byte_list):
    """bpftrace prints a __u8[4] address as a list of 4 numbers."""
    return ".".join(str(b) for b in byte_list)


def run_on_node(cmd):
    """Run a command where the eBPF runs (locally or in the node Pod)."""
    return subprocess.run(WHERE + cmd, capture_output=True, text=True).stdout


def events(script, seconds=None):
    """
    Start bpftrace and yield one dict per JSON line it prints.
    Each event looks like {"type": "printf", "data": "..."} or
    {"type": "map", "data": {...}}.
    """
    if ON_NODE and not seconds:
        # Through kubectl, Ctrl-C stops kubectl but not the remote bpftrace,
        # so on a node we always set an end time.
        seconds = 300
        print("⏳ (running on the node: stops by itself after 5 minutes)", file=sys.stderr)
    if seconds:
        script += "\ninterval:s:%d { exit(); }" % seconds
    guard = ["timeout", str(seconds + 10)] if seconds else []
    cmd = WHERE + guard + ["bpftrace", "-f", "json", "-e", script]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    try:
        for line in proc.stdout:
            line = line.strip()
            if line.startswith("{"):
                yield json.loads(line)
    except KeyboardInterrupt:
        pass
    finally:
        proc.terminate()
        err = proc.stderr.read()
        proc.wait()
        real_errors = [l for l in err.splitlines() if "ERROR" in l and "RLIMIT_MEMLOCK" not in l]
        if real_errors:
            print("\n".join(real_errors), file=sys.stderr)
            print("💡 Is bpftrace installed? Can you use sudo? See 15-ebpf-python/README.md Part 1.",
                  file=sys.stderr)


def printf_fields(event):
    """Our scripts print tab-separated fields; split them back into a list."""
    if event.get("type") != "printf":
        return None
    return event["data"].rstrip("\n").split("\t")


def drop_reason_names():
    """
    The kernel publishes the name of every packet-drop reason in the
    tracepoint's format file. We read it so the names always match the
    kernel you are on (they change between versions).
    """
    for path in ("/sys/kernel/tracing/events/skb/kfree_skb/format",
                 "/sys/kernel/debug/tracing/events/skb/kfree_skb/format"):
        text = run_on_node(["cat", path])
        if "__print_symbolic" in text:
            return {int(n): name for n, name in re.findall(r'\{\s*(\d+),\s*"([A-Z0-9_]+)"\s*\}', text)}
    return {}
