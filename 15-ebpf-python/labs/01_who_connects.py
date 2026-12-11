#!/usr/bin/env python3
"""
Lab 1 — The Snitch 🕵️
Print every NEW outgoing TCP connection on the node: which process,
from where, to where, and what KIND of address the destination is
(a Pod, a Service, a node, or the outside world).

    sudo python3 01_who_connects.py            # run until Ctrl-C
    sudo python3 01_who_connects.py 30         # stop after 30 seconds
"""
import sys
from ebpf_py import events, printf_fields, ip4, kind_of

# The kernel fires sock:inet_sock_set_state on every TCP state change.
# CLOSE (7) -> SYN_SENT (2) happens INSIDE the connect() call, so `comm`
# and `pid` are really the process that asked for the connection.
SCRIPT = r'''
tracepoint:sock:inet_sock_set_state
/args->family == 2 && args->oldstate == 7 && args->newstate == 2/
{
  printf("%s\t%d\t%d.%d.%d.%d\t%d.%d.%d.%d\t%d\n", comm, pid,
         args->saddr[0], args->saddr[1], args->saddr[2], args->saddr[3],
         args->daddr[0], args->daddr[1], args->daddr[2], args->daddr[3],
         args->dport);
}
'''

ICON = {"pod": "📦 pod", "service": "🎯 service", "node": "🖥️  node",
        "loopback": "🔁 loopback", "external": "🌍 external"}

seconds = int(sys.argv[1]) if len(sys.argv) > 1 else None
print(f"{'PROCESS':<16} {'PID':>7}  {'FROM':<15} -> {'TO':<21} KIND")
for ev in events(SCRIPT, seconds):
    f = printf_fields(ev)
    if not f:
        continue
    comm, pid, src, dst, dport = f
    print(f"{comm:<16} {pid:>7}  {src:<15} -> {dst + ':' + dport:<21} {ICON[kind_of(dst)]}")
