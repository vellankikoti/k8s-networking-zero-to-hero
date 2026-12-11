#!/usr/bin/env python3
"""
Lab 2 — The Stopwatch ⏱️
Measure how long every TCP handshake takes (SYN sent -> connection
established), grouped by destination. Same node vs other node vs the
internet: you will SEE the difference.

    sudo python3 02_handshake_timer.py 20      # watch for 20 seconds, then report
"""
import sys
from collections import defaultdict
from ebpf_py import events, printf_fields, kind_of

# Start the stopwatch when a socket enters SYN_SENT, stop it when it
# reaches ESTABLISHED. The socket's kernel address (skaddr) is the key.
SCRIPT = r'''
tracepoint:sock:inet_sock_set_state
/args->family == 2 && args->newstate == 2/
{ @start[args->skaddr] = nsecs; }

tracepoint:sock:inet_sock_set_state
/args->family == 2 && args->oldstate == 2 && args->newstate == 1 && @start[args->skaddr]/
{
  printf("%d.%d.%d.%d:%d\t%d\n",
         args->daddr[0], args->daddr[1], args->daddr[2], args->daddr[3], args->dport,
         (nsecs - @start[args->skaddr]) / 1000);
  delete(@start[args->skaddr]);
}
'''

seconds = int(sys.argv[1]) if len(sys.argv) > 1 else 20
print(f"⏱️  Timing every TCP handshake for {seconds}s... make some connections now!")
times = defaultdict(list)
for ev in events(SCRIPT, seconds):
    f = printf_fields(ev)
    if f:
        dest, usecs = f
        times[dest].append(int(usecs))

if not times:
    print("No handshakes seen. Did you make any connections?")
    sys.exit(0)

print(f"\n{'DESTINATION':<22} {'KIND':<9} {'COUNT':>5} {'MIN µs':>8} {'AVG µs':>8} {'MAX µs':>8}  AVG (log scale)")
for dest, vals in sorted(times.items(), key=lambda kv: sum(kv[1]) / len(kv[1])):
    avg = sum(vals) / len(vals)
    bar = "█" * max(1, len(str(int(avg))) * 3)   # one step per power of ten
    print(f"{dest:<22} {kind_of(dest.split(':')[0]):<9} {len(vals):>5} {min(vals):>8} {int(avg):>8} {max(vals):>8}  {bar}")
