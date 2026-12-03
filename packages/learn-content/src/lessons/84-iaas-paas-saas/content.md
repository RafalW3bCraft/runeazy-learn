## Overview

Every application runs on a stack: data and settings at the top, then identities, applications, network controls, an operating system, and physical hosts, networks and a building at the bottom. On your own premises you run all of it. Cloud service models hand layers to the provider: **IaaS** takes the physical layers, **PaaS** the operating system too, **SaaS** almost everything. This lesson uses Microsoft's responsibility matrix to follow five events through four models and ask, each time, who has to act.

## How it works

- **Service models:** NIST defines three. With SaaS you use the provider's application; with PaaS you deploy your own application onto the provider's platform; with IaaS you get processing, storage and networks and run any software, including operating systems.
- **IaaS:** the provider runs the physical hosts, network and datacenter. You run the other seven of Microsoft's ten areas, including the operating system: a critical OS patch is yours to apply.
- **PaaS:** the provider also runs the operating system. You run four areas, share two, the application and network controls, and the provider runs four. Heroku updates its OS stacks about twice a month and restarts apps onto them.
- **SaaS:** you use a finished application. You still run three areas and share two, client devices and the application; the provider runs the other five, including network controls.
- **Always yours:** in every model you keep customer data, configurations and settings, and identities and users. A leaked password or a storage bucket left open is your problem even on SaaS.
- **Shared areas:** some areas are split. On PaaS, the provider runs the platform your application runs on, and you own the code you deploy and how you configure it.

## Try it

1. Press play at the defaults: IaaS and a critical OS security patch. **Who must act** reads you and **Areas you run** 7 of 10.
2. Set **Service model** to PaaS. **Who must act** reads the provider; **Areas you run** falls to 4 of 10 and **Areas shared** reads 2.
3. Set **What happens** to Bug in your application. **Who must act** reads you and the provider.
4. Set **What happens** to A password is leaked. **Who must act** reads you.
5. Set **Service model** to SaaS. **Who must act** still reads you, with **Areas you run** at 3 of 10.
6. Set **Service model** to On-premises. **Areas you run** reads 10 of 10.

## Model limits

Each event is placed in exactly one of the ten areas, and each area has one owner per model, as in Microsoft's matrix; real incidents often cross areas, and real services do not fit the three models exactly (a PaaS running your own container image makes its operating system yours again). Microsoft calls its matrix illustrative guidance, not a legal statement of any agreement.

## Sources

- [NIST SP 800-145: The NIST Definition of Cloud Computing](https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-145.pdf): 2 (service models: SaaS, PaaS, IaaS; what the consumer does and does not manage or control in each)
- [Microsoft Learn: Shared responsibility in the cloud](https://learn.microsoft.com/en-us/azure/security/fundamentals/shared-responsibility): responsibility matrix for on-premises, IaaS, PaaS and SaaS across ten areas; responsibilities you always retain (data, endpoints, accounts, access management); IaaS, PaaS and SaaS examples
- [Heroku Dev Center: Stack Update Policy](https://devcenter.heroku.com/articles/stack-update-policy): stack packages updated approximately twice a month, more often for urgent security fixes; running dynos automatically restarted onto the update; container-stack apps must rebuild their image; stacks built from Ubuntu LTS
