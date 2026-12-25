#!/usr/bin/env python3
"""The traffic narrator: Hubble's flow stream, told as a story.

Hubble (part of Cilium) sees every packet. One web request is 10-20 raw
events (SYN, ACK, data, FIN, on each node...). The narrator folds them into
ONE line per thing that happened:

  12:01:03  📦 pod-a ─▶ 🍽️ kitchen-6rtfp :80   🚇 across nodes (worker → worker2)  ✅ connected
  12:01:03  📦 pod-a ⇄ 🍽️ kitchen-6rtfp       💬 GET http://kitchen/ → 200 OK in 2 ms
  12:01:09  📦 pod-a ─▶ 📦 pod-b :80          🚫 BLOCKED by a network policy

Use it through:  ./scripts/watch-traffic.sh        (in a terminal)
                 ./scripts/visual-lab.sh up         (in the browser, port 8080)

It reads `hubble observe --follow -o json` on stdin, or runs it itself.
"""
import argparse, json, os, queue, re, subprocess, sys, threading, time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

POD_CIDR = os.environ.get("POD_CIDR_PREFIX", "10.244.")   # the course's Pod range (Module 00)
SYSTEM_NS = {"kube-system", "local-path-storage", "cilium-test", "linkerd", "linkerd-viz",
             "emissary-system", "monitoring", "calico-system", "tigera-operator", "calico-apiserver"}

# ---------------------------------------------------------------- the cluster's address book
class Book:
    """Pod IP -> (namespace, pod, node, services). Refreshed every few seconds."""
    def __init__(self):
        self.pods, self.svc_of_ip, self.svc_ips = {}, {}, {}
        threading.Thread(target=self._loop, daemon=True).start()

    def _kubectl(self, *args):
        try:
            return json.loads(subprocess.run(["kubectl", *args, "-o", "json"], capture_output=True,
                                             text=True, timeout=15).stdout or "{}")
        except Exception:
            return {}

    def _loop(self):
        while True:
            pods, svc_of_ip, svc_ips = {}, {}, {}
            for p in self._kubectl("get", "pods", "-A").get("items", []):
                ip = p.get("status", {}).get("podIP")
                if ip and not p["spec"].get("hostNetwork"):
                    pods[ip] = (p["metadata"]["namespace"], p["metadata"]["name"], p["spec"].get("nodeName", ""))
            for s in self._kubectl("get", "endpointslices", "-A").get("items", []):
                name = s["metadata"].get("labels", {}).get("kubernetes.io/service-name")
                for ep in s.get("endpoints") or []:
                    for ip in ep.get("addresses", []):
                        svc_of_ip.setdefault(ip, set()).add(name)
            for s in self._kubectl("get", "svc", "-A").get("items", []):
                for ip in s["spec"].get("clusterIPs") or []:
                    svc_ips[ip] = s["metadata"]["name"]
            self.pods, self.svc_of_ip, self.svc_ips = pods, svc_of_ip, svc_ips
            time.sleep(5)

    def node(self, ip):
        return self.pods.get(ip, ("", "", ""))[2]

    def short_node(self, ip):
        return self.node(ip).replace("k8s-networking-", "").replace("calico-lab-", "")


BOOK = None

# ---------------------------------------------------------------- how to call things
def who(ep, ip):
    """A short, friendly name for one end of a connection."""
    labels = ep.get("labels") or []
    name = ep.get("pod_name")
    ns = ep.get("namespace", "")
    if name:
        app = name
        m = re.match(r"^(.*)-[a-z0-9]{8,10}-([a-z0-9]{5})$", name)        # deployment pod: kitchen-59dc..-6rtfp
        if m:
            app = f"{m.group(1)}-{m.group(2)}"
        icon = "🍽️ " if BOOK and BOOK.svc_of_ip.get(ip) else "📦 "
        if "coredns" in name:
            icon, app = "📒 ", "CoreDNS"
        prefix = "" if ns in ("default", "") else f"{ns}/"
        return icon + prefix + app
    if "reserved:world" in labels:
        if ip.startswith(POD_CIDR):         # a Pod address that no Pod owns (any more)
            return f"👻 nobody at {ip} (no Pod has this IP now)"
        return "🌍 outside world " + ip
    if "reserved:host" in labels:
        return "🖥️  this node"
    if "reserved:remote-node" in labels:
        return "🖥️  another node"
    if "reserved:kube-apiserver" in labels:
        return "🏛️  Kubernetes API"
    if "reserved:health" in labels:
        return "🩺 health check"
    return "❓ " + ip


def noisy(f, show_all):
    if show_all:
        return False
    labels = (f["source"].get("labels") or []) + (f["destination"].get("labels") or [])
    if "reserved:health" in labels:
        return True
    ns = {f["source"].get("namespace"), f["destination"].get("namespace")} - {None, ""}
    if ns and ns <= SYSTEM_NS:                      # system talking to system
        return True
    if not ns:                                      # node <-> node, node <-> API
        return True
    # Cilium's own Envoy proxy passing on a request it inspected (L7 visibility):
    # no Pod name, but the calling Pod's labels. The HTTP line already tells that story.
    src_labels = f["source"].get("labels") or []
    if not f["source"].get("pod_name") and (not src_labels or
            any(l.startswith("k8s:io.kubernetes.pod.namespace=") for l in src_labels)):
        return True
    # kubelet health probes: the node itself calling a Pod
    if "reserved:host" in (f["source"].get("labels") or []) and not f.get("is_reply"):
        return True
    return False


# ---------------------------------------------------------------- the story
def workload(ep, ip):
    """kitchen-59dcddf65b-6rtfp -> kitchen: the app, not the one Pod."""
    name = ep.get("pod_name")
    if not name:
        return who(ep, ip)
    m = re.match(r"^(.*)-[a-z0-9]{8,10}-[a-z0-9]{5}$", name) or re.match(r"^(.*)-[a-z0-9]{5}$", name)
    return m.group(1) if m else name


class Narrator:
    """Tells each new thing once. The same thing again (an app calling the same
    app every second) is counted and summed up every 10 seconds instead."""
    FOLD = 10.0

    def __init__(self, show_all=False, out=None):
        self.seen = {}                   # key -> time first told
        self.show_all = show_all
        self.raw_out = out or (lambda line, kind: print(line, flush=True))
        self.fold = {}                   # pattern -> [last told, repeats, summary text, kind]
        self.lock = threading.Lock()
        threading.Thread(target=self._flush_loop, daemon=True).start()

    def out(self, line, kind, pattern=None, summary=None):
        if pattern is None:
            return self.raw_out(line, kind)
        now = time.time()
        with self.lock:
            # [window start, told in window, folded count, summary, kind, last seen, is a loop, told in previous window]
            f = self.fold.get(pattern)
            if f and f[6] and now - f[5] < self.FOLD * 2:   # a known loop that keeps going
                f[2] += 1; f[5] = now
                return
            if not f or now - f[0] > self.FOLD:
                prev = f[1] if f and now - f[0] < self.FOLD * 2 else 0
                f = self.fold[pattern] = [now, 0, f[2] if f else 0, summary, kind, now, False, prev]
            f[5] = now
            # a loop: the 6th time in 10 s, or 3+ times in two 10 s windows in a row
            if f[1] >= 5 or (f[7] >= 3 and f[1] >= 2):
                f[2] += 1; f[6] = True
                return
            f[1] += 1
        self.raw_out(line, kind)

    def _flush_loop(self):
        while True:
            time.sleep(self.FOLD)
            now = time.time()
            with self.lock:
                for pat, f in list(self.fold.items()):
                    if f[2]:
                        t = time.strftime("%H:%M:%S", time.gmtime())
                        self.raw_out(f"{t}  🔁 {f[3]}  ×{f[2]} more in the last {self.FOLD:.0f} s", f[4])
                        f[2] = 0
                    elif now - f[5] > self.FOLD * 2:   # the loop stopped: forget it
                        del self.fold[pat]

    def once(self, key, ttl=3.0):
        now = time.time()
        if len(self.seen) > 5000:
            self.seen = {k: v for k, v in self.seen.items() if now - v < 30}
        if key in self.seen and now - self.seen[key] < ttl:
            return False
        self.seen[key] = now
        return True

    def path(self, sip, dip, f):
        a, b = BOOK.short_node(sip), BOOK.short_node(dip)
        if a and b:
            return "🏠 same node (" + a + ")" if a == b else f"🚇 across nodes ({a} → {b})"
        if f.get("trace_observation_point") == "TO_OVERLAY":
            return "🚇 across nodes"
        return ""

    def tell(self, f):
        if noisy(f, self.show_all):
            return
        ip = f.get("IP") or {}
        sip, dip = ip.get("source", ""), ip.get("destination", "")
        src, dst = who(f["source"], sip), who(f["destination"], dip)
        t = f.get("time", "")[11:19]
        l4 = f.get("l4") or {}
        tcp, udp = l4.get("TCP"), l4.get("UDP")
        sport = (tcp or udp or {}).get("source_port", 0)
        dport = (tcp or udp or {}).get("destination_port", 0)
        verdict = f.get("verdict")
        l7 = f.get("l7")

        # 🚫 drops: the most important line of all
        if verdict == "DROPPED":
            code = f.get("drop_reason_desc", "DROPPED")
            if "POLICY" in code:
                what = "🚫 BLOCKED by a network policy"
            else:
                what = "🚫 DROPPED: " + code.replace("_", " ").lower()
            if self.once(("drop", sip, dip, dport), 2):
                a, b = workload(f["source"], sip), workload(f["destination"], dip)
                self.out(f"{t}  {src} ─▶ {dst} :{dport}   {what}", "drop",
                         ("drop", a, b, dport), f"{a} ─▶ {b} :{dport}  still {what}")
            return

        # 💬 application layer (HTTP / DNS), when Cilium's L7 visibility is on
        if l7:
            if "http" in l7 and l7.get("type") == "RESPONSE":
                h = l7["http"]
                ms = int(l7.get("latency_ns", 0)) / 1e6
                code = h.get("code", 0)
                mark = "✅" if code and code < 400 else "⚠️ "
                # on a reply, source/destination are swapped: show client ⇄ server
                a, b = workload(f["destination"], dip), workload(f["source"], sip)
                self.out(f"{t}  {dst} ⇄ {src}   💬 {h.get('method','')} {h.get('url','')} → {mark} {code} in {ms:.0f} ms", "http",
                         ("http", a, b, h.get("method"), h.get("url"), code),
                         f"{a} ⇄ {b}  💬 {h.get('method','')} {h.get('url','')} → {mark} {code}")
            elif "dns" in l7 and l7.get("type") == "RESPONSE":
                d = l7["dns"]
                ips = ", ".join(d.get("ips") or []) or ("NXDOMAIN: no such name" if d.get("rcode") == 3 else "no answer")
                if self.once(("dns", dip, d.get("query")), 2):
                    self.out(f"{t}  {dst} asks 📒 \"{d.get('query','').rstrip('.')}\"   → {ips}", "dns")
            return

        if f.get("is_reply"):
            return

        # 📒 a DNS question (without L7 visibility we only see that it was asked)
        if udp and dport == 53:
            if self.once(("dns53", sip), 2):
                a = workload(f["source"], sip)
                self.out(f"{t}  {src} ─▶ 📒 CoreDNS   asks the phone book (DNS) for an address", "dns",
                         ("dns53", a), f"{a} ─▶ 📒 CoreDNS  DNS questions")
            return

        # 🔌 a new TCP connection: the first SYN
        if tcp and (tcp.get("flags") or {}).get("SYN") and not (tcp.get("flags") or {}).get("ACK"):
            if self.once(("syn", sip, sport, dip, dport), 10):
                svc = ""
                names = BOOK.svc_of_ip.get(dip)
                if names:
                    svc = f"  (a Pod of Service '{sorted(names)[0]}')"
                p = self.path(sip, dip, f)
                a, b = workload(f["source"], sip), (sorted(names)[0] if names else workload(f["destination"], dip))
                self.out(f"{t}  {src} ─▶ {dst} :{dport}{svc}   {p}  🔌 connecting", "conn",
                         ("conn", a, b, dport), f"{a} ─▶ {b} :{dport}  new connections")
            return

        # 🧊 UDP that isn't DNS
        if udp and self.once(("udp", sip, dip, dport), 5):
            self.out(f"{t}  {src} ─▶ {dst} :{dport}   UDP {self.path(sip, dip, f)}", "conn")


# ---------------------------------------------------------------- the browser console
PAGE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "console.html")

class Hub:
    def __init__(self):
        self.lines, self.subs, self.lock = [], [], threading.Lock()
    def push(self, line, kind):
        msg = json.dumps({"line": line, "kind": kind})
        with self.lock:
            self.lines = (self.lines + [msg])[-300:]
            for q in list(self.subs):
                q.put(msg)

HUB = Hub()

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass
    def do_GET(self):
        if self.path.startswith("/events"):
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            q = queue.Queue()
            with HUB.lock:
                backlog = list(HUB.lines)
                HUB.subs.append(q)
            try:
                for m in backlog:
                    self.wfile.write(f"data: {m}\n\n".encode())
                self.wfile.flush()
                while True:
                    try:
                        m = q.get(timeout=15)
                        self.wfile.write(f"data: {m}\n\n".encode())
                    except queue.Empty:
                        self.wfile.write(b": keep-alive\n\n")
                    self.wfile.flush()
            except Exception:
                pass
            finally:
                with HUB.lock:
                    HUB.subs.remove(q)
            return
        body = open(PAGE, "rb").read()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(body)


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--all", action="store_true", help="also show system traffic (kube-system, node probes)")
    ap.add_argument("--web", metavar="PORT", type=int, help="serve the browser console on this port")
    ap.add_argument("--address", default="127.0.0.1", help="address for --web (0.0.0.0 in a browser lab)")
    ap.add_argument("--stdin", action="store_true", help="read hubble JSON from stdin")
    a, filters = ap.parse_known_args()     # anything else goes to hubble observe, e.g. --pod pod-a

    global BOOK
    BOOK = Book()
    time.sleep(1.5)                     # let the address book load once

    color = sys.stdout.isatty()
    COLORS = {"drop": "\033[1;31m", "http": "\033[32m", "dns": "\033[36m", "conn": ""}
    def to_terminal(line, kind):
        print((COLORS.get(kind, "") + line + "\033[0m") if color else line, flush=True)

    if a.web:
        srv = ThreadingHTTPServer((a.address, a.web), Handler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        out = HUB.push
    else:
        out = to_terminal
        print("🎙️  The traffic narrator is listening. Run commands in another terminal; Ctrl+C to stop.\n", flush=True)

    n = Narrator(show_all=a.all, out=out)
    if a.stdin:
        src = sys.stdin
    else:
        proc = subprocess.Popen(["hubble", "observe", "--follow", "-o", "json", *filters],
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        src = proc.stdout
    for raw in src:
        try:
            f = json.loads(raw).get("flow")
        except ValueError:
            continue
        if f:
            try:
                n.tell(f)
            except Exception as e:      # a strange flow must never stop the story
                print(f"(narrator skipped a flow: {e})", file=sys.stderr)
    if not a.stdin:
        msg = ("❌ Lost the connection to Hubble, so there's nothing to narrate. Is the cluster up "
               "(kubectl get nodes)? Then reconnect: cilium hubble port-forward &  and check: hubble status")
        out(msg, "drop")                # on the page in --web mode, on screen otherwise
        if a.web:
            print(msg, file=sys.stderr)     # and in the visual lab's log
            time.sleep(2)                   # let the page receive it
        sys.exit(1)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
