## Overview

AWS calls it security **of** the cloud and security **in** the cloud. The provider protects the buildings, hardware and virtualization that everything runs on; the customer protects what it builds there: its data, its accounts, its settings and, on IaaS, its servers' operating systems. This lesson attacks one cloud workload four ways and shows, for each, whose control stops it, and what happens when the customer's controls are switched off.

## How it works

- **Security of the cloud:** AWS operates and controls everything from the host operating system and virtualization layer down to the physical security of its facilities. Stealing a disk from a data centre is the provider's to stop.
- **Security in the cloud:** the customer is responsible for what it puts in the cloud and how it configures it: data, identities, settings, and on EC2 the guest operating system, its patches and its firewall rules.
- **It depends on the service:** on IaaS such as EC2 the customer patches the guest OS; for abstracted services such as S3 and DynamoDB, AWS runs the operating system and platform and the customer manages data, encryption options and permissions.
- **Configuration:** a storage bucket readable from the internet is a customer setting. New S3 buckets block public access by default, and since January 2023 S3 encrypts every new object; but users can still change policies and make data public.
- **Identity:** accounts and access are always the customer's. A phished admin password with no multi-factor authentication is a way in no provider control can close.
- **Inherited and shared controls:** customers inherit the provider's physical and environmental controls. Patch and configuration management are shared: AWS patches and configures its infrastructure, the customer its guest OS, databases and applications.

## Try it

1. Press play at the defaults: IaaS, Block Public Access on, MFA on, guest OS patched. **Attacks that succeed** reads 0 of 4.
2. Set **Block Public Access** to off. **Attacks that succeed** reads 1 of 4: **Public bucket read** succeeds.
3. Set **MFA on admin** to off. **Attacks that succeed** reads 2 of 4.
4. Set **Guest OS patched** to no. **Attacks that succeed** reads 3 of 4, and **Gaps in your controls** 3.
5. Set **Service model** to PaaS. **Attacks that succeed** falls to 2 of 4: the provider patches the OS. **Controls you own** reads 2 of 4.
6. Set **Block Public Access** to on. **Attacks that succeed** reads 1 of 4: only the phished login remains.

## Model limits

Each attack either succeeds or is stopped by exactly one control; real attacks chain several weaknesses, and real defences are layered. Disk theft is always stopped here, by the provider's physical security and S3's default encryption. The four attacks are examples, not a threat model; turning Block Public Access off does not by itself make a bucket public, it only allows a policy that does.

## Sources

- [AWS: Shared Responsibility Model](https://aws.amazon.com/compliance/shared-responsibility-model/): security of the cloud (host OS and virtualization down to facilities) and in the cloud (guest OS, applications, security groups); EC2 as IaaS; S3 and DynamoDB as abstracted services; inherited, shared (patch and configuration management) and customer-specific controls
- [Amazon S3 User Guide: Blocking public access to your Amazon S3 storage](https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html): by default, new buckets, access points and objects don't allow public access; users can modify policies to allow it
- [Amazon S3 User Guide: Default encryption FAQ](https://docs.aws.amazon.com/AmazonS3/latest/userguide/default-encryption-faq.html): starting January 5, 2023, all new object uploads to Amazon S3 are automatically encrypted with SSE-S3 (AES-256)
- [Microsoft Learn: Shared responsibility in the cloud](https://learn.microsoft.com/en-us/azure/security/fundamentals/shared-responsibility): responsibilities you always retain: data, endpoints, accounts, access management (RBAC, MFA, conditional access)
