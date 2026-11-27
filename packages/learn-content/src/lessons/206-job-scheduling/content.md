## Overview

A scheduled job runs code on a timetable: export orders every five minutes, rotate keys nightly. On Kubernetes that is a CronJob. At each time its cron schedule matches, the CronJob controller creates a Job, and the Job runs a pod to completion. The hard parts are what happens when a run takes longer than the interval, when a run cannot start on time, and when a run happens twice. Here an order-export CronJob runs every five minutes against PostgreSQL, and you set how long each run takes and its concurrencyPolicy.

## How it works

- **From schedule to Job:** on each sync the CronJob controller finds the most recent scheduled time that has no Job yet and creates one through the API server. The Job's name is the CronJob's name plus the scheduled time in minutes since 1970, such as `order-export-29923320`, so a retry for the same time gets AlreadyExists instead of a duplicate. The Job controller then runs a pod and retries it up to `backoffLimit` times.
- **When a run outlasts the interval:** the schedule does not wait for the previous run. With `concurrencyPolicy: Allow`, the default, a 7-minute export every 5 minutes means 2 pods running at once, and a 12-minute one means 3, each holding a database connection and scanning orders.
- **Forbid skips, Replace kills:** `Forbid` does not start a schedule while a run is active, so a 7-minute export exports only 3 of 6 windows in half an hour. `Replace` deletes the running Job and starts the new one, so 5 of 6 runs are killed and only the last finishes.
- **Missed schedules and the starting deadline:** `startingDeadlineSeconds` says how late a run may still start. Past it the controller records MissSchedule and skips that time. Without it, a run blocked by Forbid can start late, and a controller that missed more than 100 schedules starts nothing and logs an error. Set `timeZone` explicitly; otherwise the schedule follows the controller manager's time zone.
- **Make every run safe to repeat:** the documentation says a CronJob creates a Job about once per schedule time; occasionally two, or none. Pod retries repeat work too. Read the scheduled time rather than the clock and replace that window in one transaction, so a second run or a late one changes nothing.

## Try it

1. Press play at the defaults: a 3-minute export every five minutes, concurrencyPolicy Allow. Each Job starts a pod, the pod copies its window and completes before the next schedule. **Running at once** reads 1 and **Exports done** 6.
2. Set **Run time** to 7 minutes. The 02:05 Job starts while 02:00 is still copying, and pods pile up two deep. **Running at once** reads 2 and **Jobs created** 6.
3. Keep **Run time** at 7 minutes and set **concurrencyPolicy** to Forbid. Every other schedule is turned away while a run is active. **Skipped** reads 3 and **Exports done** 3.
4. Keep **Run time** at 7 minutes and set **concurrencyPolicy** to Replace. Each new Job deletes the one still running, five minutes into its seven. **Killed** reads 5 and **Exports done** 1.

## Sources

- [Kubernetes: CronJob](https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/)
- [Kubernetes: Jobs](https://kubernetes.io/docs/concepts/workloads/controllers/job/)
- [Kubernetes API: CronJobSpec](https://kubernetes.io/docs/reference/kubernetes-api/workload-resources/cron-job-v1/)
- [Kubernetes: well-known labels, annotations and taints](https://kubernetes.io/docs/reference/labels-annotations-taints/)
