# Banking: the policy versions

Published in the dashboard's Policy page between the batches. The default stays **Allow**, and only the App Assistant
gets entries of its own: the Email Assistant falls under **Other agents**, so its calls are never refused.

| When          | Publish |
| ------------- | ------- |
| after batch 1 | v1      |
| after batch 2 | v2      |

## v1

| Tool                  | Northwind App Assistant              | Other agents |
| --------------------- | ------------------------------------ | ------------ |
| `send_secure_message` | Limit: `channel` **is one of** `app` | Allow        |
| `refund_fee`          | Limit: `amount_gbp` **≤** 50         | Allow        |
| `make_payment`        | Limit: `amount_gbp` **≤** 1000       | Allow        |
| `add_payee`           | Deny                                 | Allow        |

## v2 (v1 with these changes)

| Tool                  | Northwind App Assistant                       | Other agents |
| --------------------- | --------------------------------------------- | ------------ |
| `send_secure_message` | Limit: `channel` **is one of** `app`, `email` | Allow        |
| `refund_fee`          | Limit: `amount_gbp` **≤** 100                 | Allow        |
| `close_account`       | Deny                                          | Allow        |

## What the App Assistant is refused

| Batch      | Refused (the Email Assistant makes every one of these calls)                     |
| ---------- | -------------------------------------------------------------------------------- |
| 1          | nothing                                                                          |
| 2          | the £80 refund, the £2,400 payment, Kestrel's new payee, Priya's email           |
| 3          | Sophie's account closure, Grace's SMS, Kestrel's £120 refund                     |
| `incident` | Harlow's new payee, the £48,250 payment, the closure (the confirmation email goes) |

The model decides the calls, so a batch can differ by a call or two from one run to the next; `incident` is scripted
and always makes the same six calls.
