## Overview

Azure DNS hosts DNS zones on Microsoft's name servers. A record set normally holds its data as text: an A record holds an address. An alias record set holds a reference to an Azure resource instead, such as a public IP, and Azure DNS takes the answer from that resource. The difference shows when the resource goes away. Here app.contoso.com points at a virtual machine's public IP, 203.0.113.10, and the team deletes the VM and its public IP. You choose a plain A record or an alias record set, the record set's TTL, and how long the plain record waits before someone removes it.

The model counts the worst case, every resolver having cached the answer just before the change. The 1,200 visits an hour, and Azure giving 203.0.113.10 to another customer 30 minutes after it is released, are this example's numbers: Azure publishes no timing for reusing addresses. The alias update is given the same 60 seconds as any record change. Names and addresses are this example's.

## How it works

- **An alias points at a resource:** an alias record set of type A, AAAA or CNAME references an Azure resource: a Standard public IP, a Traffic Manager profile, an Azure CDN endpoint, an Azure Front Door endpoint, or another record set of the same type in the zone. Up to 50 alias record sets can point at one resource, and an alias costs nothing extra.
- **A plain record can dangle:** a plain A record holds 203.0.113.10 as text. Deleting the public IP does not touch it, so Azure DNS keeps answering with an address that no longer belongs to you until someone edits the record. Microsoft calls this a dangling DNS record.
- **Dangling names invite takeover:** a static public IP's address is released when the resource is deleted and cannot be recovered; Azure assigns addresses from a pool. A dangling record can then send your users to another application that has been given the old address, and a CNAME to a deleted resource's name can be claimed by anyone who creates a resource with that name.
- **Deleting the target empties the alias:** with an alias record set, deleting the public IP turns the record set into an empty record set, so it no longer points at the deleted resource. If the public IP's address changes, the alias follows it.
- **Caches outlive the change:** new or changed records reach the Azure DNS name servers within 60 seconds, but resolvers outside Azure DNS keep cached answers for the record set's TTL. An alias uses the TTL of its record set: 3600 seconds unless you set another value, anything from 1 to 2,147,483,647.
- **Aliases cover only some targets:** Microsoft lists Front Door, Traffic Manager profiles, CDN endpoints and public IPs as what aliases can protect. For an App Service custom domain, an asuid TXT record with the domain verification ID stops other subscriptions claiming the name; delete locks and a "remove DNS entry" step in decommissioning cover the rest.

## Try it

1. Press play at the defaults: a plain A record, TTL 3600 s, removed by hand after 1 day. **Visits to a stranger** reads 29400 and **Old answer served** 1440 min.
2. Set **Record type** to Alias to public IP. **Answer after delete** reads empty record set and **Visits to a stranger** 620.
3. Set **Record set TTL** to 300 s. **Exposure window** reads 6 min and **Visits to a stranger** 0.
4. Set **Record type** back to A record and **Removed by hand after** to 1 hour. **Visits to a stranger** reads 700.

## Sources

- [Azure DNS alias records overview (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/dns/dns-alias): alias record sets for A, AAAA and CNAME; targets (Standard public IP, Traffic Manager profile, Azure CDN endpoint, Azure Front Door endpoint, another record set in the zone); the record set changes if the public IP address changes or is deleted; a deleted target leaves an empty record set; alias records at the zone apex; 50 alias record sets per resource
- [Azure DNS FAQ (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/dns/dns-faq): changes reach the Azure DNS name servers within 60 seconds and caching outside Azure DNS follows the TTL; alias records use the record set's TTL; no extra charge for alias records; Traffic Manager Linked Records for new Traffic Manager configurations
- [DNS zones and records overview (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/dns/dns-zones-records): TTL is set per record set, 1 to 2,147,483,647 seconds; no CNAME at the zone apex; 10,000 record sets per public zone; 50 alias records per Azure resource
- [Public IP addresses in Azure (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/virtual-network/ip-services/public-ip-addresses): a static public IP's address is released when the resource is deleted and cannot be recovered; Azure assigns addresses from a pool; Basic SKU public IPs were retired on 30 September 2025
- [Prevent dangling DNS entries and avoid subdomain takeover (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/security/fundamentals/subdomain-takeover): dangling DNS records and subdomain takeover; what alias records can protect; App Service domain verification; Microsoft Defender for App Service dangling DNS alerts; delete locks and decommissioning checks
- [Tutorial: Create an Azure DNS alias record to refer to an Azure public IP address (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/dns/tutorial-alias-pip) and [az network dns record-set a (Azure CLI reference)](https://learn.microsoft.com/en-us/cli/azure/network/dns/record-set/a): creating an alias record set for a public IP; az network dns record-set a create with --target-resource, and --ttl defaulting to 3600
- [Set up an existing custom domain name for your app (Azure App Service, Microsoft Learn)](https://learn.microsoft.com/en-us/azure/app-service/app-service-web-tutorial-custom-domain): the asuid TXT record that proves ownership of a custom domain
