## Overview

A scheduled job runs code on a timetable: export orders every five minutes, rotate keys nightly. On Kubernetes that is a CronJob. At each time its cron schedule matches, the CronJob controller creates a Job, and the Job runs a pod to completion. The hard parts are what happens when a run takes longer than the interval, when a run cannot start on time, and when a run happens twice. Here an order-export CronJob runs every five minutes against PostgreSQL, and you set how long each run takes and its concurrencyPolicy.

## How it works

- **From schedule to Job:** on each sync the CronJob controller finds the most recent scheduled time that has no Job yet and creates one through the API server. The Job's name is the CronJob's name plus the scheduled time in minutes since 1970, such as `order-export-29923320`, so a retry for the same time gets AlreadyExists instead of a duplicate. The Job controller then runs a pod and retries it up to `backoffLimit` times.
- **When a run outlasts the interval:** the schedule does not wait for the previous run. With `concurrencyPolicy: Allow`, the default, a 7-minute export every 5 minutes means 2 pods running at once, and a 12-minute one means 3, each holding a database connection and scanning orders.
- **Forbid skips, Replace kills:** `Forbid` does not start a schedule while a run is active, so with a 30-second starting deadline a 7-minute export exports only 3 of 6 windows in half an hour. `Replace` deletes the running Job and starts the new one, so 5 of 6 runs are killed and only the last finishes.
- **Missed schedules and the starting deadline:** `startingDeadlineSeconds` says how late a run may still start. Past it the controller records MissSchedule and skips that time. Without it, a run blocked by Forbid can start late, and a controller that missed more than 100 schedules records a TooManyMissedTimes warning and starts only the most recent one. Set `timeZone` explicitly; otherwise the schedule follows the controller manager's time zone.
- **Make every run safe to repeat:** the documentation says a CronJob creates a Job about once per schedule time; occasionally two, or none. Pod retries repeat work too. Read the scheduled time rather than the clock and replace that window in one transaction, so a second run or a late one changes nothing.

## Try it

1. Press play at the defaults: a 3-minute export every five minutes, concurrencyPolicy Allow. Each Job starts a pod, the pod copies its window and completes before the next schedule. **Running at once** reads 1 and **Exports done** 6.
2. Set **Run time** to 7 minutes. The 02:05 Job starts while 02:00 is still copying, and pods pile up two deep. **Running at once** reads 2 and **Jobs created** 6.
3. Keep **Run time** at 7 minutes and set **concurrencyPolicy** to Forbid. Every other schedule is turned away while a run is active. **Skipped** reads 3 and **Exports done** 3.
4. Keep **Run time** at 7 minutes and set **concurrencyPolicy** to Replace. Each new Job deletes the one still running, five minutes into its seven. **Killed** reads 5 and **Exports done** 1.

## Sources

- [CronJob](https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/): stable since v1.21; 52-character name limit because 11 characters are appended; Allow (default), Forbid and Replace, applying only to Jobs of the same CronJob; startingDeadlineSeconds; more than 100 missed schedules records TooManyMissedTimes and still starts the most recent; approximately once, two Jobs or none, so Jobs should be idempotent; timeZone stable since v1.27, otherwise the kube-controller-manager's local time zone; history limits 3 and 1; cronjob-scheduled-timestamp annotation since v1.32
- [kubernetes/pkg/controller/cronjob/utils.go (master)](https://github.com/kubernetes/kubernetes/blob/master/pkg/controller/cronjob/utils.go): scheduled time in Unix minutes as the Job name suffix; TooManyMissedTimes warning; scheduled-timestamp annotation set on the Job
- [kubernetes/pkg/controller/cronjob/cronjob_controllerv2.go (master)](https://github.com/kubernetes/kubernetes/blob/master/pkg/controller/cronjob/cronjob_controllerv2.go): Job name is the CronJob name plus that number; AlreadyExists handling; JobAlreadyActive, MissSchedule and SuccessfulCreate events; Replace deletes active Jobs
- [Jobs](https://kubernetes.io/docs/concepts/workloads/controllers/job/): backoffLimit defaults to 6; failed pods recreated with exponential back-off
- [kube-controller-manager](https://kubernetes.io/docs/reference/command-line-tools-reference/kube-controller-manager/): --leader-elect defaults to true; cronjob-controller is enabled by default
