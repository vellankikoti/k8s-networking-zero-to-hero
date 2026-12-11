// xdp_lab.c — your first eBPF program
//  * counts every packet a Pod sends, per IP protocol (ICMP=1, TCP=6, UDP=17)
//  * drops ICMP (ping) packets when user space flips a switch in a BPF map
// Self-contained: no kernel headers needed.

#define SEC(name) __attribute__((section(name), used))
#define __uint(name, val) int (*name)[val]
#define __type(name, val) typeof(val) *name

typedef unsigned char      __u8;
typedef unsigned short     __u16;
typedef unsigned int       __u32;
typedef unsigned long long __u64;

struct xdp_md {
    __u32 data;
    __u32 data_end;
    __u32 data_meta;
    __u32 ingress_ifindex;
    __u32 rx_queue_index;
    __u32 egress_ifindex;
};

enum xdp_action { XDP_ABORTED = 0, XDP_DROP = 1, XDP_PASS = 2 };
#define BPF_MAP_TYPE_ARRAY 2

/* bpf_map_lookup_elem is kernel helper #1 */
static void *(*bpf_map_lookup_elem)(void *map, const void *key) = (void *)1;

/* Map 1: packet counter, indexed by IP protocol number */
struct {
    __uint(type, BPF_MAP_TYPE_ARRAY);
    __uint(max_entries, 256);
    __type(key, __u32);
    __type(value, __u64);
} proto_count SEC(".maps");

/* Map 2: the "control panel". key 0 = drop ping? (0 = no, 1 = yes) */
struct {
    __uint(type, BPF_MAP_TYPE_ARRAY);
    __uint(max_entries, 1);
    __type(key, __u32);
    __type(value, __u32);
} xdp_config SEC(".maps");

SEC("xdp")
int xdp_lab(struct xdp_md *ctx)
{
    __u8 *data     = (__u8 *)(long)ctx->data;
    __u8 *data_end = (__u8 *)(long)ctx->data_end;

    /* Ethernet header = 14 bytes. The verifier REJECTS us without this check */
    if (data + 14 > data_end)
        return XDP_PASS;

    /* bytes 12-13 = EtherType. 0x0800 = IPv4 */
    if (data[12] != 0x08 || data[13] != 0x00)
        return XDP_PASS;

    /* IPv4 header starts at byte 14; protocol is its 10th byte */
    if (data + 14 + 20 > data_end)
        return XDP_PASS;
    __u32 proto = data[14 + 9];

    __u64 *count = bpf_map_lookup_elem(&proto_count, &proto);
    if (count)
        __sync_fetch_and_add(count, 1);

    __u32 zero = 0;
    __u32 *drop_ping = bpf_map_lookup_elem(&xdp_config, &zero);
    if (drop_ping && *drop_ping == 1 && proto == 1)
        return XDP_DROP;          /* 💥 ping never leaves the Pod's cable */

    return XDP_PASS;
}

char LICENSE[] SEC("license") = "GPL";
