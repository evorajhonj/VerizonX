# What would make VerizonX better?

[Hardware tests](validation.md) · [Update tests](firmware-ota.md)

**No winner yet.** Inventory evidence is not benchmark evidence. Compare only legally available, configured systems with equivalent enabled features. Record exact builds, hardware, power settings, browser, rate table, test dates and trial counts. Use test credits and a bench network. Mark unavailable features or untested targets N/A, not zero.

| Customer or operator task | Measure | VerizonX proposed pass condition |
| --- | --- | --- |
| Two phones compete for a reader | Wrong-owner credits and duplicate awards over repeated races | Zero misattributions and no duplicate settlement |
| Pay under network load | Expected versus accepted value; p95 final pulse to confirmed UI | No unexplained monetary variance; target under 500 ms after burst |
| Lose power during purchase | Pending balance, granted time, unassigned events, operator interventions | No loss of committed credit; uncertain input flagged, never silently reassigned |
| Lose ISP then restore service | Seconds billed during confirmed outage and after manual pause | No deductions during protected interval; manual pause remains |
| Reconcile a day's revenue on a phone | Time and errors finding a sale, filtering a period and exporting | Correct totals at 320 px; no double count on voucher redemption |
| Change a rate or theme | Completion time, failed attempts, effect on live sales | No reflash and no active quote changes |
| Run on an old netbook | Idle/peak RSS, sustained clients, latency, crashes and writes over 24 hours | Meet the published hardware gates on physical devices |
| Interrupt an approved update | Time to local recovery, operator actions, ledger and voucher differences | No unexpected balance changes; boot recovery or explicit safe maintenance |
| Disconnect controller or station | Effect on local customers and queued sync after reconnect | Local sales continue; remote events reconcile once |

Use the same test scripts, record raw anonymized results and repeat each timing trial. Report medians and p95 alongside errors. Treat any payment integrity failure as a blocker, not a score offset by more features. Make only narrow claims supported by results on the tested hardware.
