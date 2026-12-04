## Overview

A cell-based architecture runs several complete, independent copies of a service, called cells, and sends each customer to exactly one of them. A thin router reads the customer’s partition key, looks up its cell in a cell map and forwards the request. A fault, a bad deploy or a customer whose requests crash the service then reaches only the customers of the cells it touches. AWS describes the pattern in its guidance on reducing the scope of impact. Here an orders service runs as three cells behind an Envoy router; you choose a fault, how many cells a deploy reaches in its first wave, and how many tenants each cell holds.

## How it works

- **Cells are full copies:** each cell runs the whole service with its own compute and its own database, shares nothing with the others, and has a tested maximum size. To grow, add a cell.
- **A thin cell router:** the one shared layer only reads the partition key, finds the cell and forwards. It holds no business logic, so it rarely changes and is hard to break.
- **The cell map:** a table from partition key, here the tenant id, to cell, kept in a highly available store and cached by the router. Placing a tenant, and later moving it, are changes to this map.
- **Blast radius:** a fault inside one cell reaches only that cell’s tenants: 10 of 30, 33%, for a bad deploy in one of three cells. With more cells, each holds a smaller share.
- **Deploy one cell at a time:** cells contain a bad change only if it reaches them in waves, starting with one cell and waiting for alarms before the next. All three cells at once affects 30 tenants, as if there were no cells.
- **Poison tenants stay in their cell:** a tenant whose requests crash the service takes down only its own cell: 10 tenants, until the router quarantines it or it is moved to a cell of its own.

## Try it

1. Press play at the defaults: no fault, ten tenants per cell, deploys start with one cell. Each tenant’s requests go to its own cell after one lookup in the cell map; every answer is a 200. **Affected** reads 0 and **Tenants** 30.
2. Set **Fault** to bad deploy. Cell 1 answers 5xx from 5 s until its rollback at 15 s; cells 2 and 3 stay green. **Affected** reads 10 and **Share hit** 33%.
3. Keep the bad deploy and set **Cells in first wave** to 3. All three cells fail together. **Affected** reads 30 and **Failed requests** 300.
4. Set **Fault** to poison tenant and **Cells in first wave** back to 1. Tenant t-17’s request crashes cell 2 and its neighbours get 502 until the router quarantines t-17. **Affected** reads 10 and **Share hit** 33%.
5. Keep the poison tenant and set **Tenants per cell** to 50. The same crash now affects more tenants, but the same share. **Affected** reads 50 and **Share hit** 33%.

## Sources

- [AWS: Reducing the Scope of Impact with Cell-Based Architecture](https://docs.aws.amazon.com/wellarchitected/latest/reducing-scope-of-impact-with-cell-based-architecture/reducing-scope-of-impact-with-cell-based-architecture.html)
- [AWS Builders’ Library: Automating safe, hands-off deployments](https://aws.amazon.com/builders-library/automating-safe-hands-off-deployments/)
- [Envoy: route matching on headers](https://www.envoyproxy.io/docs/envoy/latest/api-v3/config/route/v3/route_components.proto)
- [What is a cell-based architecture? (AWS guidance, 2023-09-20)](https://docs.aws.amazon.com/wellarchitected/latest/reducing-scope-of-impact-with-cell-based-architecture/what-is-a-cell-based-architecture.html): cells as isolated instances sharing no state, partition key, thin routing layer, poison-pill requests
- [Cell routing](https://docs.aws.amazon.com/wellarchitected/latest/reducing-scope-of-impact-with-cell-based-architecture/cell-routing.html), [Cell sizing](https://docs.aws.amazon.com/wellarchitected/latest/reducing-scope-of-impact-with-cell-based-architecture/cell-sizing.html), [Cell deployment](https://docs.aws.amazon.com/wellarchitected/latest/reducing-scope-of-impact-with-cell-based-architecture/cell-deployment.html) and [Cell migration](https://docs.aws.amazon.com/wellarchitected/latest/reducing-scope-of-impact-with-cell-based-architecture/cell-migration.html): router without business logic, maximum cell size, deploying in waves, moving customers between cells
