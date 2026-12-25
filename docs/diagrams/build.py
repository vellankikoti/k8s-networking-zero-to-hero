#!/usr/bin/env python3
"""
Builds every architecture diagram used in the course as clean SVG files.

    python3 docs/diagrams/build.py          # writes docs/images/*.svg
    node docs/diagrams/check.js             # verifies no text overlaps anything

Design rules (checked automatically by check.js):
  * no text overlaps other text
  * no line/arrow crosses text (arrow labels sit on their own white "pill")
  * every text stays inside the box it belongs to
"""
import html
import os

OUT = os.path.join(os.path.dirname(__file__), "..", "images")

FONT = "Inter, 'Segoe UI', Helvetica, Arial, sans-serif"
MONO = "'JetBrains Mono', Menlo, Consolas, 'DejaVu Sans Mono', monospace"

THEMES = {
    #           fill       stroke     title text
    "pod":     ("#EAF2FF", "#3B82F6", "#1E3A8A"),
    "node":    ("#F5F6F8", "#64748B", "#1F2937"),
    "host":    ("#FBFCFD", "#94A3B8", "#334155"),
    "svc":     ("#E8F8EE", "#16A34A", "#14532D"),
    "ebpf":    ("#FFF5E6", "#F59E0B", "#7C2D12"),
    "kernel":  ("#FFF9F2", "#FDBA74", "#7C2D12"),
    "mesh":    ("#F4EBFF", "#9333EA", "#4C1D95"),
    "ingress": ("#E6F8FA", "#0891B2", "#164E63"),
    "danger":  ("#FDECEC", "#DC2626", "#7F1D1D"),
    "ok":      ("#E8F8EE", "#16A34A", "#14532D"),
    "muted":   ("#F8FAFC", "#CBD5E1", "#94A3B8"),
    "white":   ("#FFFFFF", "#94A3B8", "#1F2937"),
    "note":    ("#FFFBEA", "#EAB308", "#713F12"),
}

ARROW_COLORS = {
    "gray": "#475569", "blue": "#2563EB", "green": "#16A34A", "red": "#DC2626",
    "orange": "#EA580C", "purple": "#9333EA", "teal": "#0891B2",
}


def est_width(s, size, bold=False, mono=False):
    """Rough text width estimate (only used to size pills generously)."""
    factor = 0.62 if mono else (0.60 if bold else 0.56)
    return len(s) * size * factor


class Diagram:
    def __init__(self, name, w, h, title=None):
        self.name, self.w, self.h = name, w, h
        self.parts = []
        self.edges = []      # lines drawn first (under boxes/pills)
        self.boxes = []
        self.texts = []
        self._id = 0
        if title:
            self.text(w / 2, 34, title, size=22, weight=700, color="#0F172A")

    def nid(self):
        self._id += 1
        return f"e{self._id}"

    # ---------- primitives ----------
    def rect(self, x, y, w, h, theme="white", rx=14, dashed=False, sw=2):
        fill, stroke, _ = THEMES[theme]
        bid = self.nid()
        dash = ' stroke-dasharray="7 6"' if dashed else ""
        self.boxes.append(
            f'<rect id="{bid}" x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" '
            f'fill="{fill}" stroke="{stroke}" stroke-width="{sw}"{dash}/>')
        return bid

    def text(self, x, y, s, size=14, weight=400, color="#1F2937", anchor="middle",
             mono=False, box=None, pill=False, italic=False):
        fam = MONO if mono else FONT
        attrs = f'data-box="{box}"' if box else ""
        if pill:
            attrs += ' data-pill="1"'
        st = ' font-style="italic"' if italic else ""
        self.texts.append(
            f'<text x="{x}" y="{y}" font-family="{fam}" font-size="{size}" '
            f'font-weight="{weight}" fill="{color}" text-anchor="{anchor}" '
            f'dominant-baseline="middle"{st} {attrs}>{html.escape(s)}</text>')

    def node(self, x, y, w, h, title, lines=(), theme="white", title_size=16,
             line_size=13, mono=False, dashed=False, title_top=False, align="middle",
             sw=2, rx=14):
        """A box with a bold title and optional extra lines, vertically centered
        (or title pinned to the top when title_top=True, for containers)."""
        bid = self.rect(x, y, w, h, theme, dashed=dashed, sw=sw, rx=rx)
        _, _, tcolor = THEMES[theme]
        tx = x + w / 2 if align == "middle" else x + 18
        if title_top:
            self.text(tx, y + 22, title, size=title_size, weight=700, color=tcolor,
                      box=bid, anchor=align if align == "middle" else "start")
            return bid
        n = len(lines)
        gap = line_size + 7
        block = title_size + (n * gap if n else 0)
        cy = y + h / 2 - block / 2 + title_size / 2
        if title:
            self.text(tx, cy, title, size=title_size, weight=700, color=tcolor, box=bid,
                      anchor=align if align == "middle" else "start")
        for i, ln in enumerate(lines):
            self.text(tx, cy + title_size / 2 + 6 + gap * i + line_size / 2, ln,
                      size=line_size, color="#334155", mono=mono, box=bid,
                      anchor=align if align == "middle" else "start")
        return bid

    def pill(self, cx, cy, s, color="gray", size=12, bold=True):
        stroke = ARROW_COLORS.get(color, color)
        w = est_width(s, size, bold) + 22
        h = size + 12
        pid = self.nid()
        self.boxes.append(
            f'<rect id="{pid}" x="{cx - w / 2:.1f}" y="{cy - h / 2:.1f}" width="{w:.1f}" '
            f'height="{h}" rx="{h / 2}" fill="#FFFFFF" stroke="{stroke}" stroke-width="1.5"/>')
        self.text(cx, cy, s, size=size, weight=700 if bold else 400, color=stroke,
                  box=pid, pill=True)

    def badge(self, cx, cy, s, theme="ebpf", size=12):
        fill, stroke, tcolor = THEMES[theme]
        w = est_width(s, size, True) + 22
        h = size + 12
        bid = self.nid()
        self.boxes.append(
            f'<rect id="{bid}" x="{cx - w / 2:.1f}" y="{cy - h / 2:.1f}" width="{w:.1f}" '
            f'height="{h}" rx="{h / 2}" fill="{stroke}" stroke="{stroke}"/>')
        self.text(cx, cy, s, size=size, weight=700, color="#FFFFFF", box=bid, pill=True)

    def arrow(self, pts, color="gray", label=None, label_at=None, dashed=False,
              both=False, width=2.2, label_color=None):
        c = ARROW_COLORS[color]
        d = "M " + " L ".join(f"{x} {y}" for x, y in pts)
        dash = ' stroke-dasharray="8 6"' if dashed else ""
        start = f' marker-start="url(#s-{color})"' if both else ""
        self.edges.append(
            f'<path class="edge" d="{d}" fill="none" stroke="{c}" stroke-width="{width}"'
            f'{dash} marker-end="url(#a-{color})"{start} stroke-linejoin="round"/>')
        if label:
            if label_at is None:
                (x1, y1), (x2, y2) = pts[0], pts[1]
                label_at = ((x1 + x2) / 2, (y1 + y2) / 2)
            self.pill(label_at[0], label_at[1], label, label_color or color)

    def line(self, pts, color="#94A3B8", width=2, dashed=False):
        d = "M " + " L ".join(f"{x} {y}" for x, y in pts)
        dash = ' stroke-dasharray="6 6"' if dashed else ""
        self.edges.append(f'<path class="edge" d="{d}" fill="none" stroke="{color}" '
                          f'stroke-width="{width}"{dash}/>')

    def save(self):
        defs = []
        for name, c in ARROW_COLORS.items():
            defs.append(
                f'<marker id="a-{name}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" '
                f'markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" '
                f'fill="{c}"/></marker>')
            defs.append(
                f'<marker id="s-{name}" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="8" '
                f'markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" '
                f'fill="{c}"/></marker>')
        body = "\n".join(
            [f'<svg xmlns="http://www.w3.org/2000/svg" width="{self.w}" height="{self.h}" '
             f'viewBox="0 0 {self.w} {self.h}">',
             f'<defs>{"".join(defs)}</defs>',
             f'<rect width="{self.w}" height="{self.h}" fill="#FFFFFF"/>']
            + self.parts + self.boxes_under + self.edges + self.boxes_over + self.texts
            + ["</svg>"])
        os.makedirs(OUT, exist_ok=True)
        with open(os.path.join(OUT, self.name + ".svg"), "w") as f:
            f.write(body + "\n")

    # container boxes are drawn under edges, pills/small boxes over edges
    @property
    def boxes_under(self):
        return [b for b in self.boxes if 'rx="14"' in b or 'rx="18"' in b or 'rx="10"' in b]

    @property
    def boxes_over(self):
        return [b for b in self.boxes if b not in self.boxes_under]


# =====================================================================
# 00  The big picture
# =====================================================================
def big_picture():
    d = Diagram("big-picture", 1200, 560, "One request, end to end: everything you will build")
    d.node(30, 110, 160, 110, "You", ["curl / browser"], "white")
    d.node(240, 110, 190, 110, "LoadBalancer IP", ["172.18.255.201", "Cilium LB IPAM"], "svc")
    d.node(480, 110, 190, 110, "Emissary", ["Envoy gateway", "routes /menu/"], "ingress")
    d.node(720, 110, 190, 110, "Service", ["ClusterIP", "eBPF load balancer"], "svc")
    pod = d.node(960, 80, 210, 170, "", [], "pod", title_top=True)
    d.text(1065, 102, "Pod", size=16, weight=700, color="#1E3A8A", box=pod)
    d.node(980, 120, 170, 50, "linkerd-proxy", [], "mesh", title_size=14)
    d.node(980, 185, 170, 50, "app container", [], "white", title_size=14)
    d.arrow([(190, 165), (240, 165)], "blue")
    d.arrow([(430, 165), (480, 165)], "blue")
    d.arrow([(670, 165), (720, 165)], "blue")
    d.arrow([(910, 165), (960, 165)], "blue")
    # module tags
    for x, s in [(110, "Module 00"), (335, "Module 05"), (575, "Module 10"),
                 (815, "Modules 05-06"), (1065, "Modules 02, 11")]:
        d.pill(x, 280, s, "gray", size=12)
    k = d.node(30, 330, 1140, 200, "", [], "kernel", title_top=True)
    d.text(600, 356, "Linux kernel on every node  —  Cilium eBPF datapath (Modules 01-04, 07-09)",
           size=16, weight=700, color="#7C2D12", box=k)
    items = [("Routing", "Pod to Pod, VXLAN"), ("Load balancing", "no kube-proxy"),
             ("Policy", "L3 / L4 / L7"), ("Observability", "Hubble flows"),
             ("Your programs", "XDP, bpftrace")]
    for i, (t, s) in enumerate(items):
        d.node(55 + i * 224, 400, 200, 100, t, [s], "ebpf", title_size=15)
    d.save()


# =====================================================================
# Course map
# =====================================================================
def course_map():
    d = Diagram("course-map", 1200, 660, "Your learning path: 16 modules, zero to hero")
    mods = [
        ("00", "Lab Setup", "kind + Cilium + Hubble"),
        ("01", "Linux Networking", "namespaces, veth, bridge"),
        ("02", "Pod Networking", "eth0, IPs, routes"),
        ("03", "Pod to Pod", "same node and VXLAN"),
        ("04", "Why Pod IPs Break", "the trouble, live"),
        ("05", "Services", "ClusterIP to LoadBalancer"),
        ("06", "DNS", "CoreDNS and ndots:5"),
        ("07", "eBPF Mastery", "write kernel programs"),
        ("08", "Observability", "Hubble, Prometheus"),
        ("09", "Network Policy", "zero trust, L7 rules"),
        ("10", "Ingress", "Emissary gateway"),
        ("11", "Service Mesh", "Linkerd and mTLS"),
        ("12", "3 AM Debugging", "war stories"),
        ("13", "Calico Deep Dive", "BGP, blocks, iptables"),
        ("14", "Cilium Deep Dive", "identities, WireGuard"),
        ("15", "eBPF with Python", "build a network X-ray"),
    ]
    W, H, G = 250, 104, 50
    rows = [80, 230, 380, 530]
    pos = []
    for i in range(16):
        r, c = divmod(i, 4)
        if r % 2 == 1:
            c = 3 - c
        pos.append((25 + c * (W + G), rows[r]))
    themes = ["node", "kernel", "pod", "pod", "danger", "svc", "svc", "ebpf", "ebpf",
              "ebpf", "ingress", "mesh", "note", "kernel", "ebpf", "ebpf"]
    for i, ((x, y), (num, t, s)) in enumerate(zip(pos, mods)):
        b = d.rect(x, y, W, H, themes[i])
        d.badge(x + 36, y + 24, num, themes[i] if themes[i] not in ("node", "note") else "pod")
        d.text(x + W / 2, y + 56, t, size=17, weight=700, color=THEMES[themes[i]][2], box=b)
        d.text(x + W / 2, y + 82, s, size=13, color="#334155", box=b)
    for i in range(15):
        (x1, y1), (x2, y2) = pos[i], pos[i + 1]
        if y1 == y2:
            if x2 > x1:
                d.arrow([(x1 + W, y1 + H / 2), (x2, y2 + H / 2)], "gray")
            else:
                d.arrow([(x1, y1 + H / 2), (x2 + W, y2 + H / 2)], "gray")
        else:
            d.arrow([(x1 + W / 2, y1 + H), (x2 + W / 2, y2)], "gray")
    d.save()


# =====================================================================
# 00  kind cluster
# =====================================================================
def kind_cluster():
    d = Diagram("kind-cluster", 1200, 640, "What 'kind create cluster' builds on your laptop")
    lap = d.node(20, 60, 1160, 560, "", [], "host", title_top=True)
    d.text(40, 84, "Your laptop  —  ONE Linux kernel shared by every 'node'", size=16,
           weight=700, color="#334155", anchor="start", box=lap)
    d.node(50, 140, 210, 80, "kubectl", ["talks to API :6443"], "white")
    d.node(50, 300, 210, 80, "curl / browser", ["localhost:31211"], "white")
    dk = d.node(300, 110, 860, 490, "", [], "node", title_top=True, dashed=True)
    d.text(320, 134, "Docker network 'kind'  —  172.18.0.0/16", size=15, weight=700,
           color="#1F2937", anchor="start", box=dk)
    names = [("control-plane", "172.18.0.3", "10.244.0.0/24"),
             ("worker", "172.18.0.4", "10.244.2.0/24"),
             ("worker2", "172.18.0.2", "10.244.1.0/24")]
    for i, (n, ip, cidr) in enumerate(names):
        x = 325 + i * 275
        nb = d.rect(x, 160, 255, 350, "white")
        d.text(x + 127, 188, n, size=16, weight=700, color="#1F2937", box=nb)
        d.text(x + 127, 212, f"node IP {ip}", size=13, mono=True, color="#334155", box=nb)
        d.node(x + 18, 235, 219, 58, "Pod CIDR", [cidr], "pod", title_size=13, line_size=13,
               mono=False)
        d.node(x + 18, 305, 219, 50, "cilium agent", [], "ebpf", title_size=14)
        d.node(x + 18, 365, 219, 50, "kubelet + containerd", [], "node", title_size=14)
        if i == 0:
            d.node(x + 18, 425, 219, 70, "API server, etcd", ["scheduler"], "svc",
                   title_size=14)
        else:
            d.node(x + 18, 425, 219, 70, "your Pods", ["run here"], "pod", title_size=14)
        d.line([(x + 127, 510), (x + 127, 560)], "#64748B", 2)
    d.line([(452, 560), (1002, 560)], "#64748B", 3)
    d.pill(727, 580, "Docker bridge: nodes talk over 172.18.0.0/16", "gray")
    d.arrow([(260, 180), (325, 180)], "blue")
    d.arrow([(260, 340), (290, 340), (290, 470), (325, 470)], "blue",
            label="port mapping", label_at=(290, 410))
    d.save()


# =====================================================================
# 01  network namespaces + veth + bridge
# =====================================================================
def netns_veth():
    d = Diagram("netns-veth-bridge", 1200, 580, "Build 'Pod networking' by hand: namespaces + veth + bridge")
    host = d.node(20, 60, 1160, 500, "", [], "host", title_top=True)
    d.text(40, 84, "Host network namespace  (the apartment building)", size=16, weight=700,
           color="#334155", anchor="start", box=host)
    for i, (n, ip, nm) in enumerate([("pizza-a", "10.10.0.10/24", "veth-a"),
                                     ("pizza-b", "10.10.0.20/24", "veth-b")]):
        x = 60 + i * 700
        nb = d.rect(x, 110, 380, 200, "pod")
        d.text(x + 190, 134, f"netns {n}  (an apartment)", size=15, weight=700,
               color="#1E3A8A", box=nb)
        d.node(x + 30, 156, 320, 50, "lo  127.0.0.1", [], "white", title_size=14)
        d.node(x + 30, 220, 320, 64, nm, [ip], "white", title_size=15, mono=False)
    br = d.rect(330, 370, 540, 170, "svc")
    d.node(360, 385, 200, 56, "veth-a-br", ["port 1"], "white", title_size=14, line_size=12)
    d.node(640, 385, 200, 56, "veth-b-br", ["port 2"], "white", title_size=14, line_size=12)
    d.text(600, 476, "br0  —  the hallway switch (Linux bridge)", size=15, weight=700,
           color="#14532D", box=br)
    d.text(600, 504, "10.10.0.1/24  =  default gateway", size=13, color="#334155", box=br)
    d.arrow([(250, 284), (250, 335), (460, 335), (460, 385)], "blue", both=True,
            label="veth pair = virtual cable", label_at=(355, 335))
    d.arrow([(950, 284), (950, 335), (740, 335), (740, 385)], "blue", both=True,
            label="veth pair = virtual cable", label_at=(845, 335))
    d.save()


# =====================================================================
# 02  anatomy of a Pod
# =====================================================================
def pod_anatomy():
    d = Diagram("pod-anatomy", 1200, 620, "Anatomy of a Pod's network")
    nodeb = d.node(20, 60, 1160, 540, "", [], "node", title_top=True)
    d.text(40, 84, "Node k8s-networking-worker  (one Linux machine)", size=16, weight=700,
           color="#1F2937", anchor="start", box=nodeb)
    pod = d.rect(50, 110, 580, 460, "pod")
    d.text(340, 136, "Pod 'web'  —  ONE shared network namespace", size=16, weight=700,
           color="#1E3A8A", box=pod)
    d.node(80, 165, 160, 90, "pause", ["holds the netns"], "white", title_size=15)
    d.node(260, 165, 160, 90, "nginx", ["listens :80"], "white", title_size=15)
    d.node(440, 165, 160, 90, "sidecar", ["listens :9090"], "white", title_size=15)
    d.text(340, 282, "all containers share: IP address, ports, routes, interfaces",
           size=13, italic=True, color="#1E3A8A", box=pod)
    d.node(80, 310, 520, 70, "lo  127.0.0.1", ["containers reach each other on localhost"],
           "white", title_size=15)
    d.node(80, 400, 520, 140, "eth0  10.244.2.110/32", ["default via 10.244.2.181",
           "MAC of gateway = the lxc device", "routes use MTU 1450 (VXLAN room)"],
           "white", title_size=15)
    d.node(780, 110, 370, 90, "eth0  172.18.0.4", ["the node's real network card"], "white",
           title_size=15)
    d.node(780, 250, 370, 90, "cilium_host  10.244.2.181", ["every Pod's default gateway"],
           "ebpf", title_size=15)
    d.node(780, 420, 370, 120, "lxc0e7de4803e1c", ["host end of the Pod's cable",
           "eBPF program attached (tcx)"], "ebpf", title_size=15)
    d.arrow([(600, 470), (780, 470)], "blue", both=True, label="veth pair", label_at=(690, 470))
    d.arrow([(965, 420), (965, 340)], "orange", both=True)
    d.arrow([(965, 250), (965, 200)], "orange", both=True)
    d.save()


# =====================================================================
# 03  pod to pod, same node
# =====================================================================
def pod_same_node():
    d = Diagram("pod-to-pod-same-node", 1200, 560, "Pod to Pod on the SAME node")
    nb = d.node(20, 60, 1160, 480, "", [], "node", title_top=True)
    d.text(40, 84, "Node k8s-networking-worker", size=16, weight=700, color="#1F2937",
           anchor="start", box=nb)
    d.node(60, 120, 330, 100, "Pod A  10.244.2.139", ["curl 10.244.2.190"], "pod")
    d.node(810, 120, 330, 100, "Pod B  10.244.2.190", ["nginx :80"], "pod")
    d.node(60, 300, 330, 80, "lxc (Pod A)", ["eBPF: from-container"], "ebpf")
    d.node(810, 300, 330, 80, "lxc (Pod B)", ["eBPF: to-container"], "ebpf")
    d.node(430, 290, 340, 100, "eBPF lookup", ["identity + policy + endpoint map",
           "then redirect directly"], "kernel", title_size=15)
    d.arrow([(225, 220), (225, 300)], "blue", label="1", label_at=(225, 260))
    d.arrow([(390, 340), (430, 340)], "orange")
    d.arrow([(770, 340), (810, 340)], "orange", label="2", label_at=(790, 400))
    d.arrow([(975, 300), (975, 220)], "blue", label="3", label_at=(975, 260))
    d.text(60, 440, "1  packet leaves Pod A's eth0 and appears on its lxc device",
           size=14, anchor="start", box=nb)
    d.text(60, 470, "2  Cilium's eBPF program finds Pod B in a BPF map and redirects the packet",
           size=14, anchor="start", box=nb)
    d.text(60, 500, "3  packet arrives on Pod B's eth0: no bridge, no iptables, no NAT",
           size=14, anchor="start", box=nb)
    d.save()


# =====================================================================
# 03  pod to pod, cross node (VXLAN)
# =====================================================================
def pod_cross_node():
    d = Diagram("pod-to-pod-cross-node", 1200, 720, "Pod to Pod across nodes: the VXLAN envelope")
    for i, (n, pod, eth, vx) in enumerate([
            ("Node worker", "Pod A  10.244.2.139", "eth0  172.18.0.4", "wrap: add outer headers"),
            ("Node worker2", "Pod C  10.244.1.143", "eth0  172.18.0.2", "unwrap: remove outer headers")]):
        x = 20 + i * 640
        nb = d.rect(x, 60, 520, 400, "node")
        d.text(x + 260, 84, n, size=16, weight=700, color="#1F2937", box=nb)
        d.node(x + 40, 110, 440, 60, pod, [], "pod", title_size=15)
        d.node(x + 40, 195, 440, 55, "lxc + eBPF", [], "ebpf", title_size=15)
        d.node(x + 40, 275, 440, 70, "cilium_vxlan", [vx], "ebpf", title_size=15)
        d.node(x + 40, 370, 440, 60, eth, [], "white", title_size=15)
    for a, b in [(170, 195), (250, 275), (345, 370)]:
        d.arrow([(280, a), (280, b)], "blue")
        d.arrow([(920, b), (920, a)], "blue")
    d.arrow([(500, 400), (680, 400)], "blue", label="UDP 8472", label_at=(600, 400))
    d.text(600, 500, "What actually travels between the nodes", size=17, weight=700)
    segs = [("Outer Ethernet", "node MACs", 150, "ebpf"),
            ("Outer IP", "172.18.0.4 → 172.18.0.2", 250, "ebpf"),
            ("UDP", "dst port 8472", 140, "ebpf"),
            ("VXLAN", "VNI = identity 21135", 190, "ebpf"),
            ("Inner IP", "10.244.2.139 → 10.244.1.143", 280, "pod"),
            ("TCP + HTTP", "GET /", 130, "pod")]
    x = 30
    for t, s, w, th in segs:
        d.node(x, 530, w, 80, t, [s], th, title_size=14, line_size=12)
        x += w
    d.line([(30, 630), (760, 630)], "#F59E0B", 3)
    d.line([(760, 630), (1170, 630)], "#3B82F6", 3)
    d.text(395, 655, "the envelope: added by cilium_vxlan", size=14, weight=700,
           color="#7C2D12")
    d.text(965, 655, "the letter: the original Pod packet", size=14, weight=700,
           color="#1E3A8A")
    d.text(600, 692, "Fun fact: Cilium puts the sender's security identity in the VNI field",
           size=13, italic=True, color="#475569")
    d.save()


# =====================================================================
# 04  why Pod IPs break
# =====================================================================
def pod_ip_problem():
    d = Diagram("pod-ip-problem", 1200, 520, "Why hard-coding a Pod IP is a trap")
    panels = [("10:00  all good", "ok"), ("10:05  Pod restarted", "note"),
              ("10:06  outage", "danger")]
    for i, (t, th) in enumerate(panels):
        x = 20 + i * 395
        pb = d.rect(x, 60, 375, 440, th)
        d.text(x + 187, 88, t, size=17, weight=700, color=THEMES[th][2], box=pb)
        d.node(x + 60, 120, 255, 80, "frontend", ["calls 10.244.2.59"], "white")
    # panel 1
    d.node(80, 340, 255, 90, "backend Pod", ["10.244.2.59"], "pod")
    d.arrow([(207, 200), (207, 340)], "green", label="200 OK", label_at=(207, 270))
    # panel 2
    d.node(435, 300, 150, 90, "old Pod", ["deleted"], "danger", title_size=14)
    d.node(605, 300, 150, 90, "new Pod", ["10.244.2.159"], "pod", title_size=14)
    d.text(602, 430, "Deployment made a new Pod", size=13, color="#713F12")
    d.text(602, 452, "with a NEW IP address", size=13, weight=700, color="#713F12")
    d.arrow([(602, 200), (602, 240), (510, 240), (510, 300)], "gray", dashed=True)
    # panel 3
    d.node(870, 340, 255, 90, "10.244.2.59", ["nobody lives here"], "muted", dashed=True)
    d.arrow([(997, 200), (997, 340)], "red", label="timeout", label_at=(997, 270))
    d.save()


# =====================================================================
# 05  Service ClusterIP
# =====================================================================
def service_clusterip():
    d = Diagram("service-clusterip", 1200, 640, "A Service: one stable address in front of changing Pods")
    d.node(30, 230, 200, 100, "client Pod", ["curl backend"], "pod")
    d.node(330, 200, 300, 160, "Service 'backend'", ["ClusterIP 10.96.191.90:80",
           "virtual: no Pod owns it", "never changes"], "svc")
    pods = [("backend-8plzm", "10.244.2.121"), ("backend-929pc", "10.244.2.153"),
            ("backend-nbsgb", "10.244.1.173")]
    for i, (n, ip) in enumerate(pods):
        d.node(870, 70 + i * 150, 300, 100, n, [ip], "pod", title_size=15, mono=False)
    d.arrow([(230, 280), (330, 280)], "blue", label="1", label_at=(280, 280))
    for i in range(3):
        d.arrow([(630, 280), (870, 120 + i * 150)], "green")
    d.pill(720, 190, "2  eBPF picks one", "green")
    d.node(30, 450, 340, 160, "EndpointSlice", ["10.244.2.121  ready", "10.244.2.153  ready",
           "10.244.1.173  ready"], "svc", mono=True, title_size=15)
    d.node(470, 450, 360, 160, "eBPF LB map (kernel)", ["10.96.191.90:80 →",
           "  1: 10.244.2.121:80", "  2: 10.244.2.153:80", "  3: 10.244.1.173:80"],
           "ebpf", mono=True, title_size=15, line_size=12)
    d.arrow([(480, 360), (480, 405), (200, 405), (200, 450)], "gray", dashed=True,
            label="selector app=backend", label_at=(340, 405))
    d.arrow([(370, 530), (470, 530)], "orange", label="sync", label_at=(420, 530))
    d.node(870, 520, 300, 90, "Pod dies or turns unready?", ["removed from the list in ~1s"],
           "note", title_size=14)
    d.save()


# =====================================================================
# 05  Service types
# =====================================================================
def service_types():
    d = Diagram("service-types", 1200, 620, "The Service family: each type builds on the one inside it")
    lb = d.rect(30, 60, 730, 530, "ingress")
    d.text(395, 86, "LoadBalancer  —  a real external IP (Cilium LB IPAM: 172.18.255.200)",
           size=15, weight=700, color="#164E63", box=lb)
    npb = d.rect(60, 110, 670, 460, "note")
    d.text(395, 136, "NodePort  —  every node opens one port (30000-32767)", size=15,
           weight=700, color="#713F12", box=npb)
    cb = d.rect(90, 160, 610, 390, "svc")
    d.text(395, 186, "ClusterIP  —  virtual IP, reachable only inside the cluster", size=15,
           weight=700, color="#14532D", box=cb)
    for i in range(3):
        d.node(120 + i * 195, 240, 165, 80, "Pod", [f"10.244.x.{11 + i}"], "pod")
    d.text(395, 370, "curl backend  →  10.96.191.90:80", size=14, mono=True, box=cb)
    d.text(395, 400, "curl 172.18.0.4:31100  →  same Pods", size=14, mono=True, box=cb)
    d.text(395, 430, "curl 172.18.255.200  →  same Pods", size=14, mono=True, box=cb)
    d.text(395, 480, "One set of Pods, three doors to reach them", size=14, weight=700,
           color="#14532D", box=cb)
    d.node(800, 60, 370, 240, "Headless", ["clusterIP: None", "no virtual IP at all",
           "DNS returns every Pod IP", "used by StatefulSets"], "pod")
    d.node(800, 340, 370, 250, "ExternalName", ["just a DNS alias (CNAME)",
           "pizza-db  →  db.example.com", "no proxy, no load balancing", "no ports opened"],
           "kernel")
    d.save()


# =====================================================================
# 05  externalTrafficPolicy
# =====================================================================
def traffic_policy():
    d = Diagram("external-traffic-policy", 1200, 600,
                "externalTrafficPolicy: Cluster vs Local")
    for p, (title, th) in enumerate([("Cluster (default)", "svc"), ("Local", "ingress")]):
        ox = 20 + p * 590
        pb = d.rect(ox, 60, 570, 520, th)
        d.text(ox + 285, 86, title, size=18, weight=700, color=THEMES[th][2], box=pb)
        d.node(ox + 185, 110, 200, 70, "you", ["172.18.0.1"], "white")
        nodes = [("control-plane", "no Pod"), ("worker", "Pod"), ("worker2", "Pod")]
        for i, (n, s) in enumerate(nodes):
            d.node(ox + 20 + i * 185, 300, 160, 100, n, [s], "pod" if s == "Pod" else "muted")
    # Cluster panel
    d.arrow([(225, 180), (100, 300)], "blue", label="1  hits any node", label_at=(140, 240))
    d.arrow([(120, 400), (120, 435), (305, 435), (305, 400)], "orange",
            label="2  forwarded + SNAT", label_at=(212, 435))
    d.text(305, 485, "Always works, even on a node without a Pod", size=14, box=None)
    d.text(305, 515, "but the app sees the NODE's IP, not yours", size=14, weight=700,
           color="#B91C1C")
    # Local panel
    ox = 610
    d.arrow([(ox + 235, 180), (ox + 100, 300)], "red", label="blackhole", label_at=(ox + 150, 240))
    d.arrow([(ox + 335, 180), (ox + 300, 300)], "green", label="kept", label_at=(ox + 330, 240))
    d.text(ox + 285, 485, "Real client IP 172.18.0.1 reaches the app", size=14,
           weight=700, color="#15803D")
    d.text(ox + 285, 515, "but a node without a Pod drops the traffic", size=14,
           weight=700, color="#B91C1C")
    d.save()


# =====================================================================
# 06  DNS ndots
# =====================================================================
def dns_ndots():
    d = Diagram("dns-ndots", 1200, 560, "The ndots:5 trap: one lookup becomes four")
    d.node(30, 200, 240, 130, "Pod", ["curl api.github.com", "only 2 dots < 5"], "pod")
    qs = [("api.github.com.default.svc.cluster.local", "NXDOMAIN", "red"),
          ("api.github.com.svc.cluster.local", "NXDOMAIN", "red"),
          ("api.github.com.cluster.local", "NXDOMAIN", "red"),
          ("api.github.com.", "FOUND", "green")]
    for i, (q, r, c) in enumerate(qs):
        y = 70 + i * 110
        d.node(340, y, 480, 80, "", [], "white")
        d.text(360, y + 28, f"query {i + 1}", size=13, weight=700, anchor="start",
               color="#475569")
        d.text(360, y + 54, q, size=13, mono=True, anchor="start")
        d.badge(780 - 30, y + 28, r, "danger" if c == "red" else "ok", size=11)
        d.arrow([(270, 265), (305, 265), (305, y + 40), (340, y + 40)], "gray")
    d.node(880, 70, 290, 410, "How to fix it", [], "note", title_top=True)
    fixes = ["1  add a trailing dot", "   api.github.com.", "",
             "2  lower ndots in the Pod", "   dnsConfig: ndots \"2\"", "",
             "3  cache on every node", "   NodeLocal DNSCache"]
    for i, f in enumerate(fixes):
        if f:
            d.text(900, 130 + i * 38, f, size=14, anchor="start",
                   mono=f.startswith("   "), weight=400 if f.startswith("   ") else 700)
    d.save()


# =====================================================================
# 07  eBPF lifecycle
# =====================================================================
def ebpf_lifecycle():
    d = Diagram("ebpf-lifecycle", 1200, 640, "Life of an eBPF program")
    u = d.rect(20, 60, 1160, 200, "host")
    d.text(40, 84, "User space  (normal programs)", size=15, weight=700, color="#334155",
           anchor="start", box=u)
    k = d.rect(20, 280, 1160, 340, "kernel")
    d.text(40, 304, "Kernel space  (the engine room)", size=15, weight=700, color="#7C2D12",
           anchor="start", box=k)
    d.node(50, 120, 220, 100, "1  Write", ["xdp_lab.c"], "white")
    d.node(330, 120, 240, 100, "2  Compile", ["clang -target bpf", "→ bytecode .o"], "white")
    d.node(860, 120, 290, 100, "bpftool / cilium-agent", ["read + write maps"], "white",
           title_size=15)
    d.node(330, 340, 240, 110, "3  Verifier", ["proves it is safe", "no crashes, no loops"],
           "ebpf")
    d.node(630, 340, 220, 110, "4  JIT", ["→ native CPU code"], "ebpf")
    d.node(910, 340, 240, 110, "5  Attach", ["to a hook: XDP, tc,", "socket, tracepoint"],
           "ebpf")
    d.node(630, 500, 520, 90, "BPF maps  —  shared memory", ["counters, config switches, LB tables"],
           "ebpf")
    d.arrow([(270, 170), (330, 170)], "gray")
    d.arrow([(450, 220), (450, 340)], "orange", label="bpf() syscall", label_at=(450, 280))
    d.arrow([(570, 395), (630, 395)], "orange")
    d.arrow([(850, 395), (910, 395)], "orange")
    d.arrow([(1030, 450), (1030, 500)], "orange", both=True)
    d.arrow([(1100, 220), (1100, 500)], "blue", both=True, dashed=True,
            label="update / dump", label_at=(1100, 280))
    d.arrow([(450, 450), (450, 545), (330, 545)], "red")
    d.node(60, 510, 270, 70, "unsafe program", ["REJECTED (EACCES)"], "danger", title_size=14)
    d.save()


# =====================================================================
# 07  eBPF hook points
# =====================================================================
def ebpf_hooks():
    d = Diagram("ebpf-hooks", 1200, 700, "Where eBPF programs can hook into a packet's journey")
    layers = [("Application", "nginx, curl, your code", "pod"),
              ("Socket layer", "connect(), send(), recv()", "white"),
              ("TCP / IP stack", "routing, TCP state machine", "white"),
              ("netfilter / iptables", "the old way", "muted"),
              ("Traffic Control (tc)", "per-interface in / out", "white"),
              ("NIC driver", "packet just arrived", "white")]
    hooks = [("uprobes", "trace functions inside apps"),
             ("cgroup/connect, sockops", "Cilium socket LB: ClusterIP → Pod IP"),
             ("kprobes / tracepoints", "bpftrace: watch every TCP connection"),
             ("skipped by Cilium", "no iptables rules needed"),
             ("tc / tcx", "Cilium datapath: policy, NAT, redirect"),
             ("XDP", "earliest hook: drop DDoS, xdp_lab.c")]
    for i, ((t, s, th), (h, hs)) in enumerate(zip(layers, hooks)):
        y = 70 + i * 100
        d.node(60, y, 440, 76, t, [s], th, title_size=15)
        d.node(640, y, 520, 76, h, [hs], "muted" if i == 3 else "ebpf", title_size=15)
        d.arrow([(500, y + 38), (640, y + 38)], "orange" if i != 3 else "gray", dashed=True)
        if i < 5:
            d.arrow([(280, y + 100), (280, y + 76)], "blue")
    d.text(30, 680, "Packets travel UP from the wire to the app; each layer is a place to plug in a tiny program.",
           size=13, italic=True, anchor="start", color="#475569")
    d.save()


# =====================================================================
# 08  Hubble stack
# =====================================================================
def hubble_stack():
    d = Diagram("hubble-stack", 1200, 640, "The Cilium observability stack")
    for i, n in enumerate(["control-plane", "worker", "worker2"]):
        x = 40 + i * 390
        nb = d.rect(x, 460, 340, 150, "kernel")
        d.text(x + 170, 484, f"node {n}", size=15, weight=700, color="#7C2D12", box=nb)
        d.node(x + 20, 505, 300, 40, "eBPF datapath → ring buffer", [], "ebpf", title_size=13)
        d.node(x + 20, 555, 300, 40, "Hubble server (in cilium agent)", [], "ebpf",
               title_size=13)
    d.node(430, 290, 340, 90, "Hubble Relay", ["merges flows from all nodes"], "ingress")
    d.node(40, 80, 300, 90, "hubble CLI", ["hubble observe -f"], "white")
    d.node(430, 80, 340, 90, "Hubble UI", ["live service map"], "white")
    d.node(860, 290, 300, 90, "Prometheus", ["scrapes metrics"], "note")
    d.node(860, 80, 300, 90, "Grafana", ["dashboards + alerts"], "note")
    for i in range(3):
        d.arrow([(210 + i * 390, 460), (600, 380)], "teal")
    d.arrow([(600, 290), (190, 170)], "teal", label="gRPC :4245", label_at=(380, 220))
    d.arrow([(600, 290), (600, 170)], "teal")
    d.arrow([(990, 380), (990, 460)], "orange", dashed=True, label="metrics :9965",
            label_at=(1080, 420))
    d.arrow([(1010, 290), (1010, 170)], "orange")
    d.save()


# =====================================================================
# 09  network policy decision grid
# =====================================================================
def policy_grid():
    d = Diagram("network-policy-layers", 1200, 520, "How one CiliumNetworkPolicy judges three requests")
    heads = ["Request", "L3: who?", "L4: port?", "L7: HTTP call?", "Result"]
    xs = [30, 300, 520, 740, 960]
    ws = [230, 180, 180, 180, 210]
    for x, w, h in zip(xs, ws, heads):
        d.text(x + w / 2, 80, h, size=15, weight=700, color="#334155")
    rows = [("pod-a  GET /", ["ok", "ok", "ok"], ("200 OK", "ok")),
            ("pod-a  GET /admin", ["ok", "ok", "danger"], ("403 Forbidden", "danger")),
            ("rogue  GET /", ["danger", "muted", "muted"], ("DROPPED", "danger"))]
    marks = {"ok": "allowed", "danger": "blocked", "muted": "never reached"}
    for r, (req, cells, (res, rth)) in enumerate(rows):
        y = 110 + r * 130
        d.node(xs[0], y, ws[0], 90, req, [], "pod", title_size=15)
        for c in range(3):
            d.node(xs[c + 1], y, ws[c + 1], 90, marks[cells[c]], [], cells[c], title_size=15)
        d.node(xs[4], y, ws[4], 90, res, [], rth, title_size=16)
        for c in range(4):
            color = "gray"
            d.arrow([(xs[c] + ws[c], y + 45), (xs[c + 1], y + 45)], color)
    d.text(600, 500, "L3/L4 are enforced in eBPF; L7 HTTP rules go through Cilium's embedded Envoy",
           size=13, italic=True, color="#475569")
    d.save()


# =====================================================================
# 10  Emissary
# =====================================================================
def emissary():
    d = Diagram("emissary-architecture", 1200, 660, "Emissary-ingress: one front door, many apps")
    d.node(30, 240, 170, 100, "customer", ["curl / browser"], "white")
    d.node(250, 240, 210, 100, "Service", ["LoadBalancer", "172.18.255.201:80"], "svc",
           title_size=15)
    em = d.rect(510, 60, 380, 470, "ingress")
    d.text(700, 86, "Emissary pods  (Envoy inside)", size=16, weight=700, color="#164E63",
           box=em)
    d.node(540, 115, 320, 70, "Listener", [":8080 HTTP, :8443 HTTPS"], "white", title_size=15)
    d.node(540, 205, 320, 70, "Host", ["which domains? TLS? redirect?"], "white",
           title_size=15)
    mp = d.rect(540, 295, 320, 210, "white")
    d.text(700, 320, "Mappings  (the routing rules)", size=15, weight=700, box=mp)
    rules = ["/menu/    →  menu-v1  80%", "/menu/    →  menu-v2  20%",
             "/orders/  →  orders", "retries, timeouts, CORS..."]
    for i, r in enumerate(rules):
        d.text(560, 360 + i * 36, r, size=13, mono=True, anchor="start", box=mp)
    for i, (n, s) in enumerate([("menu-v1", "classic menu"), ("menu-v2", "new menu (canary)"),
                                ("orders", "go-httpbin")]):
        d.node(960, 120 + i * 140, 210, 90, n, [s], "pod", title_size=15)
    d.arrow([(200, 290), (250, 290)], "blue")
    d.arrow([(460, 290), (510, 290)], "blue")
    for i in range(3):
        d.arrow([(890, 360 + i * 36), (960, 165 + i * 140)], "teal")
    d.node(510, 570, 380, 70, "Kubernetes API", ["Listener, Host, Mapping CRDs"], "node",
           title_size=15)
    d.arrow([(700, 570), (700, 530)], "gray", dashed=True)
    d.save()


# =====================================================================
# 11  Linkerd
# =====================================================================
def linkerd():
    d = Diagram("linkerd-architecture", 1200, 660, "Linkerd: a tiny bodyguard proxy next to every app")
    cp = d.rect(20, 60, 1160, 170, "mesh")
    d.text(40, 84, "Control plane  (namespace linkerd)", size=15, weight=700, color="#4C1D95",
           anchor="start", box=cp)
    d.node(60, 110, 320, 100, "destination", ["endpoints, routes, policy"], "white")
    d.node(440, 110, 320, 100, "identity", ["issues mTLS certificates"], "white")
    d.node(820, 110, 320, 100, "proxy-injector", ["adds the proxy to new Pods"], "white")
    dp = d.rect(20, 300, 1160, 340, "host")
    d.text(40, 324, "Data plane  (namespace food-court)", size=15, weight=700,
           color="#334155", anchor="start", box=dp)
    for i, (pod, app) in enumerate([("Pod customer", "curl"), ("Pod chef", "httpbin :8080")]):
        x = 60 + i * 600
        pb = d.rect(x, 350, 480, 230, "pod")
        d.text(x + 240, 374, pod, size=15, weight=700, color="#1E3A8A", box=pb)
        if i == 0:
            d.node(x + 25, 410, 190, 120, "app", [app], "white")
            d.node(x + 265, 410, 190, 120, "linkerd-proxy", ["Rust, ~10 MB"], "mesh",
                   title_size=15)
            d.arrow([(x + 215, 470), (x + 265, 470)], "gray", both=True)
        else:
            d.node(x + 25, 410, 190, 120, "linkerd-proxy", ["Rust, ~10 MB"], "mesh",
                   title_size=15)
            d.node(x + 265, 410, 190, 120, "app", [app], "white")
            d.arrow([(x + 215, 470), (x + 265, 470)], "gray", both=True)
    d.arrow([(515, 470), (685, 470)], "purple", both=True, label="mTLS :4143",
            label_at=(600, 470))
    d.text(600, 610, "app ↔ proxy is plain HTTP inside the Pod;  proxy ↔ proxy is always encrypted",
           size=13, italic=True, color="#475569")
    d.arrow([(220, 210), (420, 410)], "purple", dashed=True, label="routes + policy",
            label_at=(280, 270))
    d.arrow([(600, 210), (780, 410)], "purple", dashed=True, label="certificates",
            label_at=(648, 270))
    d.arrow([(980, 210), (900, 350)], "purple", dashed=True, label="injects proxy",
            label_at=(946, 270))
    d.save()


# =====================================================================
# 12  troubleshooting flow
# =====================================================================
def troubleshooting():
    d = Diagram("troubleshooting-flow", 1200, 720, "The 3 AM checklist: walk the packet, one hop at a time")
    steps = [
        ("1  Does the name resolve?", "dig svc.ns.svc.cluster.local", "no", "CoreDNS down? typo? ndots?"),
        ("2  Does the Service have endpoints?", "kubectl get endpointslices", "no",
         "selector vs labels, readiness probe"),
        ("3  Does the Pod answer directly?", "curl <podIP>:<port>", "no",
         "app crashed? wrong targetPort?"),
        ("4  Does Hubble show DROPPED?", "hubble observe --verdict DROPPED", "yes",
         "a NetworkPolicy blocks it"),
        ("5  Gateway or mesh in the path?", "Envoy stats, linkerd viz tap", "yes",
         "route, timeout, authz, mTLS"),
    ]
    for i, (q, cmd, word, fix) in enumerate(steps):
        y = 70 + i * 125
        d.node(40, y, 520, 95, q, [cmd], "white", title_size=16, mono=False)
        d.node(720, y, 450, 95, "Root cause", [fix], "danger" if word else "ok", title_size=15)
        d.arrow([(560, y + 47), (720, y + 47)], "red", label=word, label_at=(640, y + 47))
        if i < 4:
            other = "yes" if word == "no" else "no"
            d.arrow([(300, y + 95), (300, y + 125)], "green")
            d.pill(360, y + 110, other, "green")
    d.save()


# =====================================================================
# 13  Calico: routed Pod networking with BGP
# =====================================================================
def calico_bgp():
    d = Diagram("calico-bgp", 1200, 700, "Calico: a fake gateway, real routes, and nodes that gossip with BGP")
    nodes = [("Node worker  172.18.0.5", "web-a  192.168.120.4/32", "cali1b2c…  MAC ee:ee:ee:ee:ee:ee",
              ["192.168.33.64/26 via 172.18.0.7  proto bird", "blackhole 192.168.120.0/26",
               "192.168.120.4 dev cali1b2c…"]),
             ("Node worker2  172.18.0.7", "web-c  192.168.33.70/32", "cali9f8e…  MAC ee:ee:ee:ee:ee:ee",
              ["192.168.120.0/26 via 172.18.0.5  proto bird", "blackhole 192.168.33.64/26",
               "192.168.33.70 dev cali9f8e…"])]
    for i, (n, pod, cali, routes) in enumerate(nodes):
        x = 20 + i * 640
        nb = d.rect(x, 60, 520, 470, "node")
        d.text(x + 260, 84, n, size=16, weight=700, color="#1F2937", box=nb)
        d.node(x + 40, 108, 440, 66, pod, ["gateway: 169.254.1.1 (exists nowhere!)"], "pod",
               title_size=15, line_size=12)
        d.node(x + 40, 196, 440, 66, cali, ["proxy_arp = 1: answers ARP for any IP"], "white",
               title_size=14, line_size=12)
        d.node(x + 40, 284, 440, 110, "Linux routing table", routes, "kernel", title_size=15,
               line_size=12, mono=True)
        d.node(x + 40, 416, 210, 92, "BIRD", ["BGP speaker", "in calico-node"], "svc", title_size=15,
               line_size=12)
        d.node(x + 270, 416, 210, 92, "Felix", ["iptables + ipsets", "for policy"], "danger",
               title_size=15, line_size=12)
    for a, b in [(174, 196), (262, 284)]:
        d.arrow([(260, a), (260, b)], "blue")
        d.arrow([(900, b), (900, a)], "blue")
    d.arrow([(270, 416), (270, 394)], "green")
    d.arrow([(910, 416), (910, 394)], "green")
    d.arrow([(500, 470), (680, 470)], "green", label="BGP: my blocks", label_at=(590, 470), both=True)
    d.arrow([(500, 350), (680, 350)], "blue", label="plain IP packet", label_at=(590, 350))
    d.text(600, 568, "On the wire (encapsulation: None):  192.168.120.4 → 192.168.33.70, no outer header",
           size=15, weight=700, color="#1E3A8A")
    d.text(600, 604, "Pod IPs come in /26 blocks per node (Calico IPAM), not node.spec.podCIDR",
           size=14, color="#334155")
    d.text(600, 640, "Across subnets/clouds: switch the pool to IPIP or VXLAN (UDP 4789), or the CrossSubnet modes",
           size=14, color="#334155")
    d.text(600, 676, "BIRD learns, the kernel routes, Felix guards: everything is standard Linux you can inspect",
           size=13, italic=True, color="#475569")
    d.save()


# =====================================================================
# 15  eBPF with Python: the X-ray
# =====================================================================
def ebpf_python():
    d = Diagram("ebpf-python-xray", 1200, 600, "Build your own X-ray: eBPF in the kernel, Python on top")
    kb = d.rect(20, 60, 700, 520, "kernel")
    d.text(370, 84, "Linux kernel (one per node; shared by all kind nodes)", size=16, weight=700,
           color="#7C2D12", box=kb)
    probes = [("sock:inet_sock_set_state", "CLOSE→SYN_SENT: who connects", "Lab 1, 2"),
              ("sock:inet_sock_set_state", "SYN_SENT→ESTABLISHED: handshake time", "Lab 2"),
              ("tcp:tcp_retransmit_skb", "nobody answers? re-send", "Lab 3"),
              ("skb:kfree_skb", "packet freed + the kernel's reason", "Lab 4")]
    for i, (tp, what, lab) in enumerate(probes):
        y = 110 + i * 95
        d.node(50, y, 400, 75, tp, [what], "white", title_size=14, line_size=12, mono=False)
        d.badge(408, y + 18, lab, "ebpf", size=11)
        d.arrow([(450, y + 37), (500, y + 37)], "orange")
    d.node(500, 110, 190, 355, "eBPF program", ["filter in kernel", "", "maps:", "@start[socket]", "= nsecs",
                                                "", "printf events"], "ebpf", title_size=15, line_size=12)
    d.node(50, 495, 640, 62, "Tracepoints: stable kernel hooks, described by BTF (no headers needed)", [],
           "note", title_size=13)
    d.node(800, 110, 370, 150, "bpftrace -f json", ["compiles + loads the program", "streams JSON lines",
                                                    "(via kubectl exec: ON_NODE)"], "white", title_size=15,
           line_size=12)
    d.node(800, 300, 370, 200, "Your Python", ["names: pod / service / node", "statistics + histograms",
                                               "drop reason names", "a live X-ray screen", "→ Prometheus (challenge)"],
           "pod", title_size=16, line_size=12)
    d.arrow([(690, 280), (800, 185)], "orange", label="events", label_at=(745, 232))
    d.arrow([(985, 260), (985, 300)], "blue")
    d.save()


# =====================================================================
# 00  IP address map: nodes, hostNetwork Pods, Pod IPs, Service IPs
# =====================================================================
def ip_address_map():
    d = Diagram("ip-address-map", 1200, 740, "Who gets which IP: three address systems in one cluster")
    lb = d.rect(20, 56, 1160, 60, "white")
    d.text(600, 76, "Your laptop  ·  kubectl → https://127.0.0.1:41235 → Docker forwards → 172.18.0.4:6443",
           size=14, weight=700, color="#1F2937", box=lb)
    d.text(600, 98, "Normal Pods are reached only through doors: port-forward · NodePort/LoadBalancer · Ingress",
           size=12, color="#475569", box=lb)
    net = d.rect(20, 140, 1160, 450, "host", dashed=True)
    d.text(600, 162, "Docker network \"kind\"  172.18.0.0/16  (Docker hands out the NODE IPs, gateway .1)",
           size=15, weight=700, color="#334155", box=net)
    nodes = [("control-plane", "172.18.0.4", "10.244.0.0/24",
              ["kube-apiserver :6443", "etcd :2379", "cilium · envoy"], ["coredns 10.244.0.146", "coredns 10.244.0.106"]),
             ("worker", "172.18.0.2", "10.244.1.0/24",
              ["cilium :4240 :4244", "cilium-envoy"], ["hubble-relay 10.244.1.51", "hubble-ui 10.244.1.137"]),
             ("worker2", "172.18.0.3", "10.244.2.0/24",
              ["cilium · envoy", "cilium-operator"], ["(your apps later)"])]
    for i, (name, ip, cidr, host_pods, pods) in enumerate(nodes):
        x = 40 + i * 380
        nb = d.rect(x, 184, 360, 390, "node")
        d.text(x + 180, 206, f"{name}   {ip}", size=15, weight=700, color="#1F2937", box=nb)
        d.node(x + 20, 226, 320, 150, "hostNetwork Pods: IP = " + ip, host_pods + ["no own network, no Pod IP"],
               "ebpf", title_size=13, line_size=12)
        d.node(x + 20, 394, 320, 160, "Pod slice " + cidr, pods + ["own network · IP picked by Cilium"],
               "pod", title_size=14, line_size=12)
    svc = d.rect(20, 610, 1160, 110, "svc")
    d.text(600, 634, "Services  10.96.0.0/16  (handed out by the API server)", size=15, weight=700,
           color="#14532D", box=svc)
    d.text(600, 662, "kube-dns  10.96.0.10  →  the CoreDNS Pods  ·  a stable number that belongs to no Pod",
           size=13, color="#334155", box=svc)
    d.text(600, 690, "Rule of thumb: Pod IP = node IP → hostNetwork.  Otherwise it came from the CNI, out of its node's slice.",
           size=13, italic=True, color="#14532D", box=svc)
    d.save()


if __name__ == "__main__":
    for fn in [big_picture, course_map, kind_cluster, netns_veth, pod_anatomy, pod_same_node,
               pod_cross_node, pod_ip_problem, service_clusterip, service_types,
               traffic_policy, dns_ndots, ebpf_lifecycle, ebpf_hooks, hubble_stack,
               policy_grid, emissary, linkerd, troubleshooting, calico_bgp, ebpf_python, ip_address_map]:
        fn()
    print("diagrams written to", os.path.abspath(OUT))
