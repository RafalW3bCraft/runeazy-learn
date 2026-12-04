## Overview

A shared cloud must decide two things about every request: is this customer **allowed** this much, and is there **room** for it now. A **quota** answers the first, before anything is scheduled; a **limit** caps what a running workload may use; a **rate limit** caps how often an API may be called. Google's Borg makes the split explicit: quota checking is part of admission control, not scheduling. A job with insufficient quota is rejected the moment it is submitted, and quota alone does not promise a machine unless it was sold against real capacity.

## How it works

- **Admission, not scheduling:** Borg checks quota when a job is submitted. Jobs with insufficient quota are rejected immediately; admitted jobs then wait for the scheduler to find machines.
- **Quota is a vector:** a Borg quota is an amount of each resource, CPU, RAM, disk and so on, at a priority, for a period of time, typically months: for example, 20 TiB of RAM at production priority until the end of July in one cell.
- **Prod quota is real capacity:** Borg limits production-priority quota to the resources the cell actually has, so a production job that fits its quota can expect to run, apart from fragmentation and placement constraints. Allocation is tied to capacity planning, outside Borg itself.
- **Over-sold low priority:** many users buy more quota than they need. Borg over-sells lower priorities instead: every user has unlimited quota at priority zero, but such a job may be admitted and then sit pending because the machines are full.
- **Limits at run time:** a Borg job's resource limit is checked against quota at admission and against free machine resources at placement. At run time Borg normally kills a task that uses more RAM or disk than it asked for and throttles CPU to its request.
- **Cloud quotas:** OpenStack Nova enforces quotas per project and per user, counting usage at the moment of each operation and optionally rechecking afterwards to catch races. AWS defines a service quota as the maximum number of resources or operations per account or Region; many can be raised on request.

## Try it

1. Press play at the defaults: production priority, 10 TiB requested. **Admitted** and **Running** read Yes; **Prod quota left (TiB)** reads 10.
2. Set **RAM requested** to 30 TiB. **Admitted** reads No: the job is rejected on submission.
3. Set **RAM requested** to 20 TiB. **Admitted** reads Yes and **Prod quota left (TiB)** reads 0.
4. Set **Priority** to Priority zero (free) and **RAM requested** to 30 TiB. **Admitted** and **Running** read Yes.
5. Set **Spare RAM in cell** to 5 TiB. **Admitted** reads Yes but **Running** reads No: the job is pending.
6. Set **Priority** to Production and **RAM requested** to 20 TiB. **Running** reads Yes: production quota was sold against real capacity.

## Model limits

The model has one user, one resource and one cell with a fixed 20 TiB production quota, the example the Borg paper gives. It treats an admitted production job as always placed; real Borg can still leave it pending for fragmentation or constraints, and can preempt lower-priority work to make room. Rate limits, quota reservations and their release after failed requests are not modelled.

## Sources

- [Verma et al., Large-scale cluster management at Google with Borg (EuroSys 2015)](https://research.google/pubs/large-scale-cluster-management-at-google-with-borg/): section 2.5: quota decides which jobs to admit; a vector of resource quantities at a priority for a period of time, typically months, e.g. 20 TiB of RAM at prod priority; quota checking is part of admission control, not scheduling, and jobs with insufficient quota are rejected on submission; prod quota limited to the cell's actual resources; over-selling at lower priorities, infinite quota at priority zero, and admitted low-priority jobs that stay pending; quota allocation tied to capacity planning outside Borg. Section 5.5: the resource limit is used for both the quota and the placement check; Borg kills tasks that use more RAM or disk than requested and throttles CPU. PDF text extracted locally
- [OpenStack Nova documentation, Manage quotas (last updated 2023-10-02)](https://docs.openstack.org/nova/latest/admin/quotas.html): quotas enforced at project and project-user level; usage counted at the point of each operation; quota.recheck_quota performs a second check; the database quota driver is deprecated in favour of unified limits
- [AWS, What is Service Quotas?](https://docs.aws.amazon.com/servicequotas/latest/userguide/intro.html): a service quota is the maximum number of service resources or operations for an account or a Region; services set default values; adjustable quotas can be increased on request; VPCs per Region is a Region-based quota. No date shown
