## Overview

Azure App Service runs web apps on the VM instances of an App Service plan. In the Standard, Premium and Isolated tiers an app can have deployment slots: live apps with their own host names, such as a staging slot beside production. You deploy a new build to staging and swap it into production. Here a shop's web app runs on 3 instances that serve 300 requests a second, 100 each. Its new build answers / at once but loads its product catalog on the first request to /api/products. You choose how to release it, whether its database connection string is a deployment slot setting, and how long the catalog takes to load. The rates, the 10 second restart and the load time are this example's.

## How it works

- **Slots are live apps:** a deployment slot is a live app with its own host name and its own configuration. The Standard tier allows 5 slots per app and Premium and Isolated 20. Slots cost nothing extra, and all slots of an app run on the same VM instances of its plan.
- **A swap prepares the source first:** a swap first applies the target slot's slot-specific app settings and connection strings to every instance of the source slot. That restarts them, and the swap waits for every restart; if one fails, it reverts the source slot and stops. Production keeps serving the whole time.
- **Any response counts as warm:** the swap then sends an HTTP request to the application root of each source instance, or to the path in WEBSITE_SWAP_WARMUP_PING_PATH. Any HTTP response counts as warmed unless WEBSITE_SWAP_WARMUP_PING_STATUSES lists the valid codes. If / answers before the app has loaded what its pages need, the first real requests are still cold: 300 a second for a 20 second load is 6000 cold requests.
- **Routing switches only at the end:** only when every source instance is warm does App Service switch the routing rules of the two slots, so production gets an app that is already running. The old build moves to the staging slot, and swapping the same two slots again brings it back.
- **Settings travel with the code:** app settings and connection strings swap with the content unless they are marked as deployment slot settings. A database connection string left unmarked moves from staging into production with the new build. Custom domains, scale settings and managed identities never swap.
- **Deploying in place hits production:** Microsoft's deployment guidance is to swap into production instead of deploying to it, which prevents downtime. This model treats a deploy straight to production as all 3 instances restarting on the new build while they serve: 10 seconds to restart plus the catalog load, 30 seconds of cold requests, 9000 of them.

## Try it

1. Press play at the defaults: swap with a warm-up of /api/products, Orders a slot setting, a 20 second load. **Cold requests** reads 0 and **Production database** orders-prod.
2. Set **Release** to Deploy to production. **Cold requests** reads 9000 and **Instances warmed** 0 of 3.
3. Set **Release** to Swap, warm / (default). **Instances warmed** reads 3 of 3, yet **Cold requests** reads 6000.
4. Set **Release** back to Swap, warm /api/products and switch off **Deployment slot setting**. **Production database** reads orders-staging and **Live traffic on staging DB** 300/s.

## Sources

- [Set up staging environments in Azure App Service (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/app-service/deploy-staging-slots): slots in the Standard, Premium and Isolated tiers; the swap steps (apply the target's slot-specific settings to the source and restart it, warm up each instance with a request to the root or the custom path, any response counts, then switch routing); which settings swap and which do not; marking a setting as a deployment slot setting; the 90 second wait and five retries of a warm-up request
- [Deployment best practices (Azure App Service docs)](https://learn.microsoft.com/en-us/azure/app-service/deploy-best-practices): use deployment slots; the swap warms up worker instances to match production scale; swapping into production instead of deploying to it prevents downtime and allows a rollback by swapping again; never enable continuous deployment on the production slot
- [Environment variables and app settings reference (Azure App Service docs)](https://learn.microsoft.com/en-us/azure/app-service/reference-app-settings): WEBSITE_SWAP_WARMUP_PING_PATH (default /) and WEBSITE_SWAP_WARMUP_PING_STATUSES (by default all response codes are valid) apply to warm-up during a swap
- [Azure subscription and service limits, quotas, and constraints (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/azure-subscription-service-limits): App Service limits, staging slots per app: 5 in Standard, 20 in Premium and Isolated
- [Azure App Service plans (Azure App Service docs)](https://learn.microsoft.com/en-us/azure/app-service/overview-hosting-plans): all deployment slots of an app run on the same VM instances of its App Service plan
