## Overview

Azure Resource Manager organizes everything in four levels of scope: management groups, subscriptions, resource groups and resources. A setting applied at one level reaches everything below it. Resource locks show this clearly, and they also show what deleting a resource group really does. Here the management group corp holds the subscription prod, which holds the resource group rg-shop with this example's 4 resources: the storage account stshop01, a VM, its disk and its network interface. You choose where to place one lock, whether it is CanNotDelete or ReadOnly, and which operation the operator tries. In this model the operator has every Azure RBAC permission needed, so only the lock decides; a lock overrides permissions.

## How it works

- **Four levels of scope:** management groups sit above subscriptions, subscriptions hold resource groups, and every resource lives in exactly one resource group. A management group tree can be up to six levels deep under the root management group, and a subscription can hold up to 980 resource groups. Lower levels inherit settings applied at higher ones.
- **Deleting a group deletes its resources:** a resource group holds resources that share a lifecycle. Deleting the group deletes every resource in it, and a deleted resource group can't be recovered. Deleting rg-shop with no lock removes all 4 resources.
- **Locks flow down from the parent:** a lock can be set on a subscription, a resource group or a resource, but not on a management group. A lock at a parent scope is inherited by every resource in that scope, even resources added later, and the most restrictive lock in the chain wins.
- **One lock stops the whole delete:** if one resource in a group has a delete lock, deleting the group fails as a whole. Partial deletion isn't possible, so a CanNotDelete lock on stshop01 alone keeps all 4 resources.
- **ReadOnly also blocks POST calls:** CanNotDelete blocks deletes only. ReadOnly also blocks updates, and because locks block POST calls to Resource Manager, operations that look like reads fail too: listing a storage account's keys is a POST.
- **Locks guard the control plane only:** locks apply to requests sent to Resource Manager at management.azure.com, not to data plane requests sent to the resource itself. A lock on a storage account does not stop anyone deleting the blobs in it.

## Try it

1. Press play at the defaults: no lock, and the operator deletes the resource group. **Resources deleted** reads 4 and **Resources left in group** 0.
2. Set **Lock scope** to Storage account. **Request result** reads Blocked and **Resources deleted** 0.
3. Set **Lock scope** to Subscription and **Operation** to List account keys. **Request result** reads Allowed and **Operations blocked** 2 of 5.
4. Set **Lock type** to ReadOnly. **Request result** reads Blocked and **Operations blocked** 4 of 5.

## Sources

- [What is Azure Resource Manager? (Azure Resource Manager docs)](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/overview): four levels of management scope; lower levels inherit settings; each resource exists in only one resource group; deleting a resource group deletes all its resources; resource group tags are not inherited
- [Lock your Azure resources to protect your infrastructure (Azure Resource Manager docs)](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/lock-resources): CanNotDelete and ReadOnly; lock inheritance and the most restrictive lock; a locked resource blocks its resource group's deletion; locks apply to the control plane only; locks block POST calls such as listing storage account keys; no locks on management groups
- [What are Azure management groups? (Azure Governance docs)](https://learn.microsoft.com/en-us/azure/governance/management-groups/overview): a governance scope above subscriptions; up to six levels of depth; one parent each; the root management group
- [Azure Resource Manager resource group and resource deletion (Azure Resource Manager docs)](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/delete-resource-group): remove locks before deleting a resource group; deletion order; deletion is irreversible; only the resource group delete permission is needed
- [Azure control plane and data plane (Azure Resource Manager docs)](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/control-plane-and-data-plane): control plane requests go to management.azure.com, where locks are applied; data plane requests go to the resource's own endpoint
- [Azure subscription and service limits, quotas, and constraints (Azure Resource Manager docs)](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/azure-subscription-service-limits): 980 resource groups per subscription; 20 management locks per unique scope; management group limits
- [Storage Accounts - List Keys (Azure REST API reference)](https://learn.microsoft.com/en-us/rest/api/storagerp/storage-accounts/list-keys): POST .../storageAccounts/{accountName}/listKeys
- [az lock (Azure CLI reference)](https://learn.microsoft.com/en-us/cli/azure/lock): locks exist at subscription, resource group and resource scope; --lock-type CanNotDelete or ReadOnly
