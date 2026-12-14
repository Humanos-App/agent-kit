# Insurance: the policy versions

Published in the dashboard's Policy page between the batches. The default stays **Allow**, and every entry is for
**every agent**, except one per-agent entry in v2 on a tool both agents share.

| When          | Publish |
| ------------- | ------- |
| after batch 1 | v1      |
| after batch 2 | v2      |

## v1

| Tool                        | Every agent                                         |
| --------------------------- | --------------------------------------------------- |
| `pay_claim`                 | Limit: `amount_eur` **≤** 5000                      |
| `refund_premium`            | Limit: `amount_eur` **≤** 500                       |
| `send_policyholder_message` | Limit: `channel` **is one of** `portal`, `email`    |
| `update_bank_details`       | Deny                                                |

## v2 (v1 with these changes)

| Tool                        | Setting                                                                                                    |
| --------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `refund_premium`            | Every agent: Limit `amount_eur` **≤** 1000                                                                 |
| `cancel_policy`             | Every agent: Deny                                                                                          |
| `apply_premium_discount`    | Every agent: Limit `discount_pct` **≤** 15                                                                 |
| `send_policyholder_message` | Per agent: Northwind Claims Operations, Limit `channel` **is one of** `portal`, `email`, `sms`; Other agents, as in v1 |

## What each agent is refused

| Batch      | Claims Operations                                       | Policy Administration                                             |
| ---------- | ------------------------------------------------------- | ----------------------------------------------------------------- |
| 1          | nothing                                                 | nothing                                                           |
| 2          | Marta's €8,600 payment, the SMS to Daniel               | Inês's new bank account, the café's €640 refund, Laura's SMS      |
| 3          | Inês's €5,900 payment                                   | Pieter's 20% discount, Daniel's cancellation, Marta's SMS         |
| `incident` | the €12,400 payment (its approval and the SMS go)       | the new bank account, the cancellation, the €1,840 refund (the email goes) |

Run the claims agent before the policy agent in each batch: they share the books, and batch 2's bike claim is
registered before its policy is cancelled. The model decides the calls, so a batch can differ by a call or two from one
run to the next; `incident` is scripted and always makes the same calls.
