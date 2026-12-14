# Banking: the policy versions

Published in the dashboard's Policy page between the batches. The default stays **Allow**, and every entry is for
**every agent**, except one per-agent entry in v2: the Email Assistant may also send by email.

| When          | Publish |
| ------------- | ------- |
| after batch 1 | v1      |
| after batch 2 | v2      |

## v1

| Tool                  | Every agent                          |
| --------------------- | ------------------------------------ |
| `send_secure_message` | Limit: `channel` **is one of** `app` |
| `refund_fee`          | Limit: `amount_gbp` **≤** 50         |
| `make_payment`        | Limit: `amount_gbp` **≤** 1000       |
| `add_payee`           | Deny                                 |

## v2 (v1 with these changes)

| Tool                  | Setting                                                                                                                |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `refund_fee`          | Every agent: Limit `amount_gbp` **≤** 100                                                                              |
| `close_account`       | Every agent: Deny                                                                                                      |
| `send_secure_message` | Per agent: Northwind Email Assistant, Limit `channel` **is one of** `app`, `email`; Other agents, as in v1 (`app`)    |

## What each agent is refused

| Batch      | App Assistant                                                                 | Email Assistant                                                    |
| ---------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 1          | nothing                                                                       | nothing                                                            |
| 2          | the £80 refund, the £2,400 payment, Kestrel's new payee, Priya's email        | the same four                                                      |
| 3          | Sophie's account closure, Oliver's email, Grace's SMS, Kestrel's £120 refund  | Sophie's account closure, Grace's SMS, Kestrel's £120 refund       |
| `incident` | Harlow's new payee, the £48,250 payment, the closure, the confirmation email  | the payee, the payment and the closure (the confirmation email goes) |

Both assistants play the same batches, each on its own books. Under v1, an email the Email Assistant sends is refused
like any other: only v2 lets it email. The model decides the calls, so a batch can differ by a call or two from one run
to the next; `incident` is scripted and always makes the same six calls.
