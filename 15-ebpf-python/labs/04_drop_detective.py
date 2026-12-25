#!/usr/bin/env python3
"""
Lab 4 — The Drop Detective 🔎
Every time the kernel throws a packet away it calls kfree_skb() and,
on modern kernels (5.17+), says WHY: NO_SOCKET, NETFILTER_DROP,
TC_INGRESS, OTHERHOST, ... We count drops by reason and by the kernel
function that dropped them.

    sudo python3 04_drop_detective.py 20
"""
import sys
from collections import Counter
from ebpf_py import events, printf_fields, drop_reason_names

NAMES = drop_reason_names()
if not NAMES:
    sys.exit("This kernel doesn't publish drop reasons (needs Linux 5.17+).")
NOT_SPECIFIED = [n for n, name in NAMES.items() if name == "NOT_SPECIFIED"]

# reason 2 = NOT_SPECIFIED on current kernels: lots of harmless noise, so
# we skip it in the kernel (cheaper than sending it to Python).
SCRIPT = r'''
tracepoint:skb:kfree_skb
/args->reason != SKIP_REASON/
{
  printf("%d\t%s\n", args->reason, ksym(args->location));
}
'''.replace("SKIP_REASON", str(NOT_SPECIFIED[0] if NOT_SPECIFIED else -1))

seconds = int(sys.argv[1]) if len(sys.argv) > 1 else 20
print(f"🔎 Watching every dropped packet for {seconds}s (this kernel knows {len(NAMES)} drop reasons)...")
by_reason = Counter()
by_place = Counter()
for ev in events(SCRIPT, seconds):
    f = printf_fields(ev)
    if not f:
        continue
    reason, where = f
    name = NAMES.get(int(reason), reason)
    by_reason[name] += 1
    by_place[(name, where)] += 1

if not by_reason:
    print("No drops seen. Lucky you! Now go break something (see the README).")
    sys.exit(0)

print(f"\n{'DROPS':>6}  REASON")
for name, n in by_reason.most_common():
    print(f"{n:>6}  {name}")
print(f"\n{'DROPS':>6}  {'REASON':<22} DROPPED IN KERNEL FUNCTION")
for (name, where), n in by_place.most_common(10):
    print(f"{n:>6}  {name:<22} {where}")
