## Overview

Bicep describes Azure resources declaratively. When you deploy a Bicep file, the Bicep CLI converts it to an ARM JSON template and Azure Resource Manager makes the resource group match it: it creates what is missing and updates what changed. The harder question is what happens to a resource that is in the resource group but not in the file. Here the resource group rg-shop holds a web app, its App Service plan, an old storage account and a Log Analytics workspace the operations team created by hand in the portal. Version 2 of main.bicep changes a tag on the web app, adds a key vault and drops the old storage account. You choose how to deploy it, whether the storage account is removed, and whether to preview with what-if first.

## How it works

- **Bicep becomes an ARM template:** the Bicep CLI converts a Bicep file into a Resource Manager JSON template during deployment. Anything valid in an ARM template is valid in Bicep, and using one resource's symbolic name in another sets the dependency, so you rarely write dependsOn.
- **Incremental leaves what is left out:** incremental is the default and the recommended mode. Resources in the template are created or updated; resources in the resource group that the template leaves out are left unchanged. Remove the storage account from the file and it stays, still running, now outside any template. The model counts it as 1 orphaned resource.
- **Complete deletes what is left out:** complete mode deletes every resource in the resource group that is not in the template, not only the ones you removed. Here that is the storage account and the hand-made workspace: 2 deletes, 1 of them by mistake. Microsoft marks complete mode as not recommended and says it will be gradually deprecated.
- **What-if previews every change:** the what-if operation changes nothing and lists each resource as Create, Modify, NoChange, Ignore or, in complete mode, Delete. With --confirm-with-what-if the CLI shows that list and asks before it deploys. This example's reviewer answers no when the list deletes a resource nobody removed on purpose.
- **Stacks track what they manage:** a deployment stack records the resources it manages. When you drop one from the template, actionOnUnmanage decides: detachAll keeps it in Azure but stops managing it, deleteResources deletes it. Resources the stack never managed, like the workspace, are left alone.
- **Deny settings protect managed resources:** a stack can also add deny settings, DenyDelete or DenyWriteAndDelete, so nobody can delete or change its managed resources outside the stack. Up to 5 principals and 200 actions can be excluded, and setting them needs the Azure Deployment Stack Owner role or the matching permission.

## Try it

1. Press play at the defaults: incremental mode, the storage account removed from the template. **Orphaned resources** reads 1 and **Resources deleted** 0.
2. Set **Deployment** to Complete. **Resources deleted** reads 2 and **Deleted by mistake** 1.
3. Turn on **What-if first**. **What-if deletes** reads 2, **Deployment result** reads Cancelled at what-if and **Deleted by mistake** 0.
4. Set **Deployment** to Stack, deleteResources. **What-if deletes** reads 1, **Resources deleted** 1 and **Orphaned resources** 0.

## Sources

- [Azure Resource Manager deployment modes (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-resource-manager/templates/deployment-modes): incremental is the default and recommended mode and leaves resources not in the template unchanged; complete mode deletes them, is not recommended and will be gradually deprecated in favour of deployment stacks; run what-if before complete mode; root-level templates and resource group deployments only; a locked resource group is not cleaned up
- [Bicep what-if: preview changes before deployment (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-resource-manager/bicep/deploy-what-if): what-if makes no changes; change types Create, Delete (complete mode only), Ignore, NoChange, NoEffect, Modify and Deploy; --confirm-with-what-if
- [Create and deploy Azure deployment stacks in Bicep (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-resource-manager/bicep/deployment-stacks): actionOnUnmanage detachAll, deleteResources and deleteAll; deny settings None, DenyDelete and DenyWriteAndDelete; up to 5 excluded principals and 200 excluded actions; deny settings do not cover resources the stack does not manage
- [Preview deployment stack changes by using what-if (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-resource-manager/bicep/deployment-stacks-what-if): stack what-if reports Create, Modify, NoChange, Delete, Detach and Unsupported, and stores its result as a resource
- [What is Bicep? (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-resource-manager/bicep/overview): the Bicep CLI converts a Bicep file into a Resource Manager JSON template; symbolic names set dependencies
- [Deletion of Azure resources for complete mode deployments (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-resource-manager/templates/deployment-complete-mode-deletion): which resource types complete mode deletes, including storage accounts, Log Analytics workspaces, web apps and key vaults
