#!/usr/bin/env python3
"""
Lab 5 — Capstone: the Network X-Ray 🩻
Labs 1-4 in ONE eBPF program and ONE live screen:
  🔌 new connection  (who -> where)
  ✅ handshake done   (how long it took)
  🔁 retransmit       (someone isn't answering)
  🗑️ packet dropped   (and the kernel's reason)

    sudo python3 05_xray.py            # until Ctrl-C
    sudo python3 05_xray.py 60         # for 60 seconds
"""
import sys
import time
from collections import Counter
from ebpf_py import events, printf_fields, kind_of, drop_reason_names, TCP_STATES

NAMES = drop_reason_names()
SKIP = [n for n, name in NAMES.items() if name == "NOT_SPECIFIED"] or [-1]

# Each printf starts with a tag (C, E, R, D) so Python knows which probe spoke.
SCRIPT = r'''
tracepoint:sock:inet_sock_set_state
/args->family == 2 && args->oldstate == 7 && args->newstate == 2/
{
  @start[args->skaddr] = nsecs;
  printf("C\t%s\t%d.%d.%d.%d\t%d.%d.%d.%d:%d\n", comm,
         args->saddr[0], args->saddr[1], args->saddr[2], args->saddr[3],
         args->daddr[0], args->daddr[1], args->daddr[2], args->daddr[3], args->dport);
}

tracepoint:sock:inet_sock_set_state
/args->family == 2 && args->oldstate == 2 && args->newstate == 1 && @start[args->skaddr]/
{
  printf("E\t%d.%d.%d.%d:%d\t%d\n",
         args->daddr[0], args->daddr[1], args->daddr[2], args->daddr[3], args->dport,
         (nsecs - @start[args->skaddr]) / 1000);
  delete(@start[args->skaddr]);
}

tracepoint:tcp:tcp_retransmit_skb
/args->family == 2/
{
  printf("R\t%d\t%d.%d.%d.%d:%d\n", args->state,
         args->daddr[0], args->daddr[1], args->daddr[2], args->daddr[3], args->dport);
}

tracepoint:skb:kfree_skb
/args->reason != SKIP_REASON && args->protocol == 0x0800/
{
  printf("D\t%d\t%s\n", args->reason, ksym(args->location));
}
'''.replace("SKIP_REASON", str(SKIP[0]))
# 0x0800 = IPv4 (ETH_P_IP); the tracepoint stores it in host byte order

seconds = int(sys.argv[1]) if len(sys.argv) > 1 else None
stats = Counter()
t0 = time.time()
print("🩻 Network X-Ray is on. Make some traffic! (Ctrl-C to stop)\n")
for ev in events(SCRIPT, seconds):
    f = printf_fields(ev)
    if not f:
        continue
    t = f"{time.time() - t0:6.1f}s"
    tag = f[0]
    if tag == "C":
        _, comm, src, dst = f
        stats["connections"] += 1
        print(f"{t} 🔌 {comm:<14} {src:>15} -> {dst:<21} [{kind_of(dst.split(':')[0])}]")
    elif tag == "E":
        _, dst, usecs = f
        stats["handshakes"] += 1
        print(f"{t} ✅ handshake with {dst:<21} took {int(usecs):>7} µs")
    elif tag == "R":
        _, state, dst = f
        stats["retransmits"] += 1
        print(f"{t} 🔁 retransmit to {dst:<21} in {TCP_STATES.get(int(state), state)}")
    elif tag == "D":
        _, reason, where = f
        stats["drops"] += 1
        print(f"{t} 🗑️  dropped: {NAMES.get(int(reason), reason):<20} in {where}")

print("\nTotals:", ", ".join(f"{k}={v}" for k, v in stats.items()) or "nothing seen")
