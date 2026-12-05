## Overview

Google Cloud arranges resources in a tree: an organization at the root, optional folders, then projects, which hold service resources such as VMs. Organization policies attach to any of those nodes and flow down. Here the organization example.com has a folder, americas, holding the project us-shop, and a project, analytics, directly under the organization. One constraint is in play: gcp.resourceLocations, which limits where new resources can be created. Each project's team tries to create a VM in europe-west1, us-central1 and asia-south1. You choose the organization's policy, the folder's policy, and whether analytics is moved into the folder. The readings show the state once a change has taken effect, which Google says can take up to 15 minutes. In this model the projects set no policy of their own and IAM allows every create.

## How it works

- **Every resource has one parent:** every resource except the top one has exactly one parent. The organization is the root; folders are optional, nest up to 10 levels deep and hold projects or other folders; projects hold the service resources.
- **Policies flow down the tree:** an organization policy set on a node is inherited by every descendant. A node with no policy uses that of its nearest ancestor that has one, or else the constraint default, which for gcp.resourceLocations is any location. With Europe allowed at the organization, each project can create in europe-west1 only: 4 of the 6 creates are denied.
- **A lower policy replaces by default:** a policy set on a folder or project supersedes the inherited one unless it sets inheritFromParent: true. Allowing the US on the folder this way leaves us-shop with the US only. A reset goes further and returns the folder to the constraint default. IAM allow policies differ: the effective one is the union down the tree, so a lower level only adds access.
- **Inherit merges the lists:** with inheritFromParent: true the parent's effective policy is merged with the node's own list rules. Europe allowed at the organization plus the US allowed on the folder gives Europe and the US: us-shop reads 2 of 3.
- **Deny always wins:** when merged lists disagree, a denied value takes precedence. If the organization denies the US and the folder allows the US and inherits, the only allowed value is also denied, and us-shop can create nowhere.
- **Moving a project changes its rules:** policies attached to a project move with it, but inherited ones come from its new parent. Move analytics into the folder and it follows the folder's effective policy, with no change on the project itself.

## Try it

1. Press play at the defaults: the organization allows Europe only. **Creates denied** reads 4 of 6 and **us-shop VM in us-central1** Denied.
2. Set **Folder policy** to Allow US, merge with parent. **us-shop open locations** reads 2 of 3 and **Creates denied** 3 of 6.
3. Set **Organization policy** to Deny US. **Folder allows** reads Nothing and **us-shop open locations** 0 of 3.
4. Set **Folder policy** to Allow US, replace and switch on **Analytics in the folder**. **us-shop open locations** reads 1 of 3, and **analytics open locations** drops from 2 to 1.

## Sources

- [About resource hierarchy (Resource Manager docs)](https://docs.cloud.google.com/resource-manager/docs/cloud-platform-resource-hierarchy): every resource except the top one has exactly one parent; the organization is the root, folders are optional, projects hold service resources; access and organization policies flow down the hierarchy
- [Hierarchy evaluation (Organization Policy docs)](https://docs.cloud.google.com/organization-policy/hierarchy-evaluation): descendants inherit by default; a policy set on a resource supersedes its parent's; inheritFromParent: true merges list rules and DENY values always take precedence; default behaviour is never merged; a reset restores the constraint default, which children inherit
- [Restrict resource locations (Organization Policy docs)](https://docs.cloud.google.com/organization-policy/restrict-locations): gcp.resourceLocations is a legacy managed constraint with list rules; value groups such as in:europe-locations; it applies only to newly created resources; the error message format
- [Organization policy constraints (Organization Policy docs)](https://docs.cloud.google.com/organization-policy/reference/org-policy-constraints): by default, resources can be created in any location
- [Create organization policies (Organization Policy docs)](https://docs.cloud.google.com/organization-policy/create-organization-policies): gcloud org-policies set-policy, describe --effective, reset and delete; the Organization Policy Administrator role; changes can take up to 15 minutes to be fully enforced
- [Organization Policy overview](https://docs.cloud.google.com/organization-policy/overview): IAM focuses on who, Organization Policy on what; constraints, list rules and the in: prefix; violations are usually not retroactive
- [Create folders (Resource Manager docs)](https://docs.cloud.google.com/resource-manager/docs/creating-managing-folders): folders nest up to 10 levels deep; a parent folder holds at most 300 direct child folders
- [Move a project (Resource Manager docs)](https://docs.cloud.google.com/resource-manager/docs/moving-projects-folders): a moved project inherits policies from its new parent; directly attached policies move with it; the Project Mover role
- [Using resource hierarchy for access control (IAM docs)](https://docs.cloud.google.com/iam/docs/resource-hierarchy-access-control): the effective allow policy is the union of the policy set on a resource and the one inherited from its parent
