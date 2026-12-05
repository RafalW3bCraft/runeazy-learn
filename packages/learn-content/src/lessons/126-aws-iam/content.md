## Overview

AWS Identity and Access Management decides, for every API request, whether the principal making it may perform that action on that resource. It does so by evaluating every policy that applies, in a documented order. Here an orders application on EC2 runs as the IAM role orders-app and sends four S3 requests: read and write an invoice in orders-bucket, delete an invoice, and read a file in payroll-bucket. You choose the role's identity policy, whether it has a permissions boundary, and whether the bucket policy denies deletes. The bucket names and keys are this example's.

## How it works

- **Every request starts denied:** by default every request is denied, an implicit deny; only the account root user is the exception. A request goes through only if some policy explicitly allows it and nothing else stops it.
- **An explicit deny always wins:** AWS first looks through every applicable policy, including SCPs, resource-based policies, identity policies and permissions boundaries, for a Deny that matches. One is enough: the bucket policy's Deny on s3:DeleteObject stops the delete even when the role's policy allows s3:*.
- **Identity policies grant what a role may do:** an identity-based policy attached to the role lists the actions and resources it allows. With s3:GetObject and s3:PutObject on orders-bucket/*, the role can read and write invoices and nothing else: the payroll read finds no Allow.
- **A boundary caps but grants nothing:** a permissions boundary sets the most an identity policy can grant; the effective permissions are the intersection of the two. A boundary of s3:* on orders-bucket/* stops the payroll read even under s3:* on every bucket, and on its own grants nothing.
- **SCPs set the outer limit:** service control policies in AWS Organizations limit what principals in an account can do but never grant anything; with the default FullAWSAccess they allow every action, and evaluation goes on to the other policies.
- **Least privilege names actions and resources:** "Action": "s3:*" on "Resource": "*" lets the orders app read payroll-bucket too. Naming the actions and the bucket the app needs keeps a leaked credential from reaching everything else.

## Try it

1. Press play at the defaults: read and write on orders, no boundary, the delete deny on. The read and the write are allowed, the delete is explicitly denied and the payroll read implicitly denied. **Requests allowed** reads 2, **Explicit denies** 1 and **Implicit denies** 1.
2. Set **Identity policy** to s3:* on every bucket. The payroll file is now readable; the delete is still denied. **Requests allowed** reads 3 and **Payroll file read** yes.
3. Switch on **Permissions boundary**. The payroll read falls outside the boundary. **Requests allowed** reads 2 and **Implicit denies** 1.
4. Switch off **Bucket policy denies DeleteObject**. Nothing else stops s3:* deleting the invoice. **Requests allowed** reads 3 and **Explicit denies** 0.

## Sources

- [Policy evaluation logic (AWS IAM docs)](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_evaluation-logic.html): requests are implicitly denied by default, except for the root user; an explicit deny overrides any allow; evaluation differs within one account and across accounts
- [How AWS enforcement code logic evaluates requests to allow or deny access (AWS IAM docs)](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_evaluation-logic_policy-eval-denyallow.html): deny evaluation across SCPs, RCPs, resource-based, identity-based, permissions boundary and session policies first; then SCPs and RCPs must allow; within one account an Allow in an identity-based or resource-based policy is enough for most resources
- [Permissions boundaries for IAM entities (AWS IAM docs)](https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies_boundaries.html): a boundary sets the maximum permissions an identity-based policy can grant; effective permissions are the intersection; a boundary does not grant access on its own
- [Service control policies (AWS Organizations docs)](https://docs.aws.amazon.com/organizations/latest/userguide/orgs_manage_policies_scps.html): SCPs do not grant permissions; they set limits on what IAM users and roles in member accounts can do; removing FullAWSAccess without a replacement makes every action fail
- [What is IAM? (AWS docs)](https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html): IAM controls who is authenticated and authorised to use AWS resources
