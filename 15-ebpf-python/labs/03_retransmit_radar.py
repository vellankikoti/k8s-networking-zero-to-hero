#!/usr/bin/env python3
"""
Lab 3 — The Retransmit Radar 📡
TCP re-sends a packet when it gets no answer. A retransmit in state
SYN_SENT means "I knocked and NOBODY answered": a firewall/policy is
silently dropping, or the destination doesn't exist. That's a TIMEOUT.
(A closed port answers with a reset instantly: "connection refused".)

    sudo python3 03_retransmit_radar.py 30
"""
import sys
from collections import Counter
from ebpf_py import events, printf_fields, kind_of, TCP_STATES

SCRIPT = r'''
tracepoint:tcp:tcp_retransmit_skb
/args->family == 2/
{
  printf("%d\t%d.%d.%d.%d:%d\t%d.%d.%d.%d:%d\n", args->state,
         args->saddr[0], args->saddr[1], args->saddr[2], args->saddr[3], args->sport,
         args->daddr[0], args->daddr[1], args->daddr[2], args->daddr[3], args->dport);
}
'''

seconds = int(sys.argv[1]) if len(sys.argv) > 1 else None
print("📡 Listening for TCP retransmits (Ctrl-C to stop)...")
seen = Counter()
for ev in events(SCRIPT, seconds):
    f = printf_fields(ev)
    if not f:
        continue
    state, src, dst = f
    state = TCP_STATES.get(int(state), state)
    seen[(dst, state)] += 1
    hint = "🚫 nobody answers the SYN: dropped by policy/firewall, or host gone" \
        if state == "SYN_SENT" else "🐢 packet lost mid-conversation: congestion or MTU trouble"
    print(f"retransmit #{seen[(dst, state)]:<3} {src} -> {dst} ({kind_of(dst.split(':')[0])}) "
          f"in {state}  {hint}")

if seen:
    print("\nSummary:")
    for (dst, state), n in seen.most_common():
        print(f"  {n:>3} x  {dst:<22} {state}")
