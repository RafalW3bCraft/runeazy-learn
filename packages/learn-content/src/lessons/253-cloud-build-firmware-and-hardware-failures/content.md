## Overview

Most hardware failures are loud: a disk stops answering, a machine fails to boot, a firmware bug crashes a host. Monitoring sees them and the machine is repaired. This lesson is about the quiet kind. A CPU core that computes some answers wrong raises no error, so the fleet keeps running work on it. Meta reports about one such device in a thousand. Here a fleet of 100000 machines has 100 of them. You choose whether Meta's two tests run, Fleetscanner during maintenance drains and Ripple inside production, and how often each machine is drained for firmware and kernel upgrades. The fleet size and the 10 minutes a test adds to a drain are this example's values.

## How it works

- **Silent errors leave no trace:** a silent data corruption is a wrong result from the hardware that leaves no record in the system logs. At Meta one core of one CPU returned Int(1.1^53) = 0 where 156 was right, so a size check skipped files and a database lost rows. The fault showed only for some data values on that one core, which is why it took a single-threaded reproducer to find it.
- **One CPU in a thousand:** Meta's studies put the rate at about one in a thousand silicon devices, far above the one in a million once assumed for cosmic-ray soft errors. Google reports a few such "mercurial" cores per several thousand machines. A CPU is tested for hours at the vendor and for days at the integrator before it arrives; after that, only the fleet can find a defect that appears with age, heat or a rare instruction sequence.
- **Test while a machine is drained:** machines are already drained of work for firmware upgrades, kernel upgrades, provisioning and repairs. Meta's Fleetscanner runs tests of several minutes on a drained machine before it is undrained, and sends a machine that fails to a quarantine pool. A machine passes through it on average once every 180 days, so a fault waits half that, 90 days, on average here.
- **Test next to the workload:** Meta's Ripple runs tests of hundreds of milliseconds on the cores, next to the production workload, always on, with a footprint kept under a limit per workload. Its many short runs with different seeds catch faults that need thousands of iterations. For one CPU defect family it found 70 percent of the faults within 15 days, which Fleetscanner took about 6 months to cover.
- **Each method finds faults the other misses:** in that defect family, 23 percent of the faults were found only by Fleetscanner's long tests and 7 percent only by Ripple. Ripple alone leaves 23 of this fleet's 100 defective machines serving wrong answers; Fleetscanner alone leaves 7. With both on, every fault in the family is caught. This example applies that one family's split to every defect, and counts a fault found by Ripple as found after 15 days.
- **Cadence costs drained hours:** draining more often finds faults sooner, but every drain moves work away and adds the test time. At 180 days this fleet spends 33796 machine-hours a year in tests; at 60 days, 101389. Meta keeps the fleet's cadence and allows more frequent testing for sensitive tiers. A fault nobody finds counts as a full year here, 365 machine-days.

## Try it

1. Press play at the defaults: Fleetscanner on, Ripple off, a drain every 180 days. **Undetected machine-days** reads 10925 and **Never caught** 7.
2. Turn **Ripple in production** on. Now 77 defective machines are caught within 15 days, and **Undetected machine-days** reads 3225.
3. Turn **Fleetscanner at maintenance** off. Ripple alone misses its blind spot: **Never caught** reads 23 and **Undetected machine-days** 9550.
4. Turn Fleetscanner back on and set **Maintenance cadence** to 60 days. **Undetected machine-days** reads 1845, and **Test hours drained, a year** reads 101389.

## Sources

- [Detecting silent data corruptions in the wild (Dixit et al., arXiv 2203.08989)](https://arxiv.org/abs/2203.08989): the one in a thousand rate, the silicon testing funnel, out-of-production testing during firmware upgrades, kernel upgrades, provisioning and repair with a quarantine pool, Ripple, and Table 1: 70 percent within 15 days, about 6 months for Fleetscanner, 23 and 7 percent unique coverage
- [Detecting silent errors in the wild (Engineering at Meta, 17 March 2022)](https://engineering.fb.com/2022/03/17/production-engineering/silent-errors/): opportunistic testing on average once every 180 days, fine-grained controls for sensitive tiers, maintenance lengthened by the test, Ripple tests in the order of hundreds of milliseconds and its footprint tax
- [Mitigating the effects of silent data corruption at scale (Engineering at Meta, 23 February 2021)](https://engineering.fb.com/2021/02/23/data-infrastructure/silent-data-corruption/): Int(1.1^53) = 0 on core 59, the decompression size check and the missing database rows
- [Cores that don't count (Hochschild et al., HotOS 2021)](https://sigops.org/s/conferences/hotos/2021/papers/hotos21-s01-hochschild.pdf): Google's mercurial cores, a few per several thousand machines
