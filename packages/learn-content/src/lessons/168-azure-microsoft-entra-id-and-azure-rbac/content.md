## Overview

Microsoft Entra ID signs people and workloads in; Azure role-based access control (Azure RBAC) decides what they may do with Azure resources. Access is granted by role assignments, and Azure Resource Manager checks them on every management request. Here the Microsoft Entra security group report-analysts gets one role assignment, and an analyst sends five requests: view storage account streports, read a report blob in it, delete the account, read a payroll blob in account sthr in another resource group, and assign a role on resource group rg-reports. You choose the role, the scope and whether the storage accounts accept Shared Key (account key) requests. The subscription, group and account names are this example's.

## How it works

- **A role assignment has three parts:** a role assignment attaches one role definition to one security principal at one scope. The principal is a user, group, service principal or managed identity in Microsoft Entra ID; the role definition lists permissions; the scope says where they apply. Access is granted by creating an assignment and revoked by removing it.
- **Scope is inherited downwards:** a scope is a management group, a subscription, a resource group or a resource, in a parent and child hierarchy. A role assigned at a subscription reaches every resource group and resource in it, so the analysts' role on sub-analytics also reaches the payroll account in rg-hr.
- **Role assignments only add:** Azure RBAC is additive: effective permissions are the sum of all role assignments, including those reached through nested groups. NotActions only trims a role's own wildcard; it is not a deny, and a second role that grants the action allows it.
- **Actions and DataActions are separate:** a role definition lists control plane permissions in Actions and data plane permissions in DataActions, each minus its Not list. Owner has Actions * and no DataActions, so with a Microsoft Entra token it can delete a storage account but cannot read a blob in it. Storage Blob Data Reader carries the data action for reading blobs.
- **Account keys bypass data roles:** a role with Microsoft.Storage/storageAccounts/listkeys/action, such as Contributor or Owner, can fetch the account key, and the key opens every blob in the account. The Azure portal uses the key first when you hold that action, and Azure CLI tries to fetch it when --auth-mode is left out. Setting AllowSharedKeyAccess to false makes Azure Storage reject key requests with 403.
- **Deny assignments are checked first:** before looking at roles, Azure Resource Manager checks deny assignments, which block an action even when a role assignment grants it. You cannot create your own deny assignments outside a private preview; Azure creates them, for example for a deployment stack's deny settings.

## Try it

1. Press play at the defaults: Contributor on subscription sub-analytics, Shared Key access allowed. **Requests allowed** reads 4, **Reads via account key** 2 and **Payroll blob read** yes.
2. Turn **Shared Key access allowed** off. **Reads via account key** drops to 0, **Report blob read** reads denied and **Requests allowed** 2: Contributor still deletes the account but reads nothing.
3. Set **Role** to Storage Blob Data Reader. **Reads via Entra ID** reads 2 and **Control plane allowed** 0, but **Payroll blob read** is yes again.
4. Set **Scope** to Storage account streports. **Requests allowed** reads 1 and **Payroll blob read** no: only the report read is left.

## Sources

- [What is Azure role-based access control (Azure RBAC)? (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/role-based-access-control/overview): role assignment = security principal, role definition, scope; four scope levels; additive model; transitive groups; the steps Azure Resource Manager follows, deny assignments first
- [Understand Azure role definitions (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/role-based-access-control/role-definitions): Actions, NotActions, DataActions and NotDataActions; control plane access is not inherited to the data plane; Owner needs the access keys to read blobs; NotActions is not a deny rule
- [Azure built-in roles for Privileged (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/role-based-access-control/built-in-roles/privileged): the Contributor and Owner role definitions, Contributor's NotActions list
- [Azure built-in roles for Storage (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/role-based-access-control/built-in-roles/storage): the Storage Blob Data Reader and Reader and Data Access role definitions
- [Understand scope for Azure RBAC (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/role-based-access-control/scope-overview): management group, subscription, resource group and resource scopes; lower levels inherit role permissions
- [Choose how to authorize access to blob data in the Azure portal (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/storage/blobs/authorize-data-operations-portal): roles with listkeys/action; the portal tries the account key first, otherwise the Microsoft Entra account
- [Prevent Shared Key authorization for an Azure Storage account (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/storage/common/shared-key-authorization-prevent): AllowSharedKeyAccess, null or true permits Shared Key, false rejects it with 403; effect on SAS tokens
- [Understand Azure deny assignments (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/role-based-access-control/deny-assignments): deny assignments block actions a role assignment grants; created and managed by Azure; customer-managed ones in private preview
