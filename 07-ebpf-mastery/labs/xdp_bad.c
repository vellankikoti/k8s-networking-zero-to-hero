// xdp_bad.c — a program the eBPF verifier will REFUSE to load.
// We read packet bytes WITHOUT checking data_end first.
#define SEC(name) __attribute__((section(name), used))
typedef unsigned char __u8;
typedef unsigned int  __u32;
struct xdp_md { __u32 data; __u32 data_end; };

SEC("xdp")
int xdp_bad(struct xdp_md *ctx)
{
    __u8 *data = (__u8 *)(long)ctx->data;
    if (data[14 + 9] == 1)   /* no bounds check!  */
        return 1;            /* XDP_DROP */
    return 2;                /* XDP_PASS */
}
char LICENSE[] SEC("license") = "GPL";
