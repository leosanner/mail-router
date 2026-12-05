# Each Domain routes all inbound mail to the Worker through one catch-all rule

Every Domain's Cloudflare Email Routing catch-all rule points at Mail Router's Worker, and the Worker decides everything else: which Address a Message belongs to, what counts as an Unmatched message, and which Forwarding destinations get a copy (it calls `forward()` once per destination). We rejected one Cloudflare rule per Address with Cloudflare's own `forward` action: a rule holds a single action, so it could not both store the Message and forward it. Per-Address rules would also have to stay in sync with Addresses, and Unmatched messages would never reach Mail Router at all.

## Consequences

- Forwarding depends on our Worker running. If the Worker fails, nothing is forwarded, which is why the inbound handler stores a Message before forwarding it.
- Cloudflare only supports catch-all rules on a zone's root domain, which is one reason a Domain is always a zone root.
- Forwarding destinations must still be verified Cloudflare destination addresses: the Worker can only `forward()` to verified ones.
