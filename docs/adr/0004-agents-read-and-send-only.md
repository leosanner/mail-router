# Agents read and send mail only; their sends are Drafts by default

Agents act through their own Agent keys and may only read Messages and write outbound mail. They cannot add or change Domains, Addresses, Forwarding destinations or keys. Each Agent key has a Send policy that is Draft by default (the Owner reviews and sends) and can be switched to immediate send. Drafts therefore exist in v1, before Agents do, so the data model does not change when Agents arrive.
