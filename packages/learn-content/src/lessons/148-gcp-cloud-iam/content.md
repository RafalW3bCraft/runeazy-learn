## Overview

Identity and Access Management (IAM) decides, for every Google Cloud API call, whether the principal making it has the permission that call needs on that resource. Access is granted by allow policies: lists of role bindings attached to a resource and inherited by everything below it. Here the group analysts@example.com is granted one Cloud Storage role, and an analyst sends five requests: read this year's export, delete last year's, read a file in a second bucket of the same project, read a salaries file in another project, and change a bucket's allow policy. You choose the role, the level it is granted on, and a guardrail. The folder, project and bucket names are this example's.

## How it works

- **A role binding grants a role:** an allow policy is a list of role bindings, each tying one or more principals to a single role, with an optional condition. Each resource has one allow policy. A permission cannot be granted directly, only a role that contains it.
- **A role is a bundle of permissions:** granting a role gives every permission in it. Storage Object Viewer lists 8 permissions, Storage Object User 28 and Storage Admin 113 (as listed on 2026-12-05). Basic roles such as Editor include thousands across all services, and Google says not to grant them in production unless there is no alternative.
- **Inheritance only adds access:** the effective allow policy of a resource is the union of its own policy and those of its project, folders and organization. A role granted on folder data reaches every bucket in both projects, and no allow policy lower down can take it away.
- **Deny policies are checked first:** a deny policy is a separate policy, attached to an organization, folder or project and inherited downwards. IAM checks deny policies before allow policies, so a denied permission cannot be used whatever roles are granted. That is how one project is carved out of a folder-level grant.
- **A condition narrows one binding:** a conditional binding grants its role only when a Common Expression Language expression is true, for example on the start of the resource name or on the request time. It does not override an unconditional binding for the same role, and the legacy basic roles Owner, Editor and Viewer cannot carry conditions.
- **Grant at the smallest scope:** Google's advice is to grant roles at the smallest scope needed. Storage Object Viewer on the one bucket allows the one read the analysts need and nothing else.

## Try it

1. Press play at the defaults: Storage Object Viewer on bucket reports-exports, no guardrail. Only the read of this year's export is allowed. **Requests allowed** reads 1 and **Not granted** 4.
2. Set **Granted on** to Folder data. The role is inherited by both projects. **Requests allowed** reads 3 and **Salaries file read** yes.
3. Set **Guardrail** to Deny policy on hr-prod. **Stopped by deny policy** reads 1, **Requests allowed** 2 and **Salaries file read** no.
4. Set **Role granted** to Storage Admin. **Permissions in role** reads 113 and **Requests allowed** 4: the deny still holds, everything else opens.

## Sources

- [IAM policy types (Google Cloud IAM docs)](https://docs.cloud.google.com/iam/docs/policy-types): allow, deny, Principal Access Boundary and Unified Access Policies; the evaluation stages: Principal Access Boundary policies, then deny policies, then allow policies, each including inherited ones
- [Understanding allow policies (Google Cloud IAM docs)](https://docs.cloud.google.com/iam/docs/allow-policies): one allow policy per resource; role bindings of principals, one role and an optional condition; the effective policy is the union of the resource's policy and its ancestors'; a conditional binding does not override an unconditional one
- [Using resource hierarchy for access control (Google Cloud IAM docs)](https://docs.cloud.google.com/iam/docs/resource-hierarchy-access-control): allow policies propagate down the hierarchy; grant roles at the smallest scope needed; grant roles to groups
- [Deny policies (Google Cloud IAM docs)](https://docs.cloud.google.com/iam/docs/deny-overview): deny rules name principals and permissions; attached to an organization, folder or project and inherited; always checked before allow policies; up to 500 deny policies per resource
- [Overview of IAM Conditions (Google Cloud IAM docs)](https://docs.cloud.google.com/iam/docs/conditions-overview): conditions are Common Expression Language expressions on resource and request attributes; legacy basic roles cannot be granted with conditions
- [Roles overview (Google Cloud IAM docs)](https://docs.cloud.google.com/iam/docs/roles-overview): basic, predefined and custom roles; basic roles include thousands of permissions and should not be granted in production unless there is no alternative
- [IAM roles for Cloud Storage (Cloud Storage docs)](https://docs.cloud.google.com/storage/docs/access-control/iam-roles): the permissions in Storage Object Viewer, Storage Object User and Storage Admin
- [Access change propagation (Google Cloud IAM docs)](https://docs.cloud.google.com/iam/docs/access-change-propagation): a policy change typically takes 2 minutes to take effect, potentially 7 minutes or longer
