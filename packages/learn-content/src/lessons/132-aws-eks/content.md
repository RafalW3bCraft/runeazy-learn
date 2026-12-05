## Overview

Amazon EKS runs the Kubernetes control plane for you; your Pods run on nodes, here a managed node group of EC2 instances. The Amazon VPC CNI gives every Pod its own address from the VPC, which makes Pods first-class citizens of the network but ties how many fit on a node to the instance's network interfaces. Here 4 nodes run one Deployment whose Pods each request 50m of CPU and 64 MiB of memory. You choose the instance type, whether prefix delegation is on, and the number of replicas. The Pod sizes are this example's.

## How it works

- **Every Pod takes a VPC address:** the VPC CNI assigns each Pod an IPv4 address from the node's subnet, held on the node's elastic network interfaces. Each interface also needs one address of its own.
- **Network interfaces cap the Pods:** by default a node's maximum Pods is ENIs x (IPs per ENI - 1) + 2, the 2 being the VPC CNI and kube-proxy, which use the node's own address. An m5.large has 3 interfaces of 10 addresses: 3 x 9 + 2 = 29. A t3.medium, 3 x 6, allows 17; an m5.xlarge, 4 x 15, allows 58.
- **Pending with CPU to spare:** 4 m5.large nodes hold 116 Pods, so 34 of 150 stay Pending, while only 75% of the nodes' allocatable CPU is requested.
- **Prefix delegation hands out blocks of 16:** with prefix delegation the CNI assigns /28 prefixes, 16 addresses each, to the same interface slots, so the same m5.large could address hundreds of Pods. Each prefix needs a contiguous block in the subnet.
- **Managed node groups cap at 110:** managed node groups calculate maximum Pods for you and cap it at 110 for instances with fewer than 30 vCPUs, and at 250 above, whether prefix delegation is on or not.
- **Then CPU requests decide:** with addresses no longer short, CPU requests decide. The EKS AMI reserves some CPU for the system, 70m on a 2-vCPU node, leaving 1,930m: 38 Pods of 50m. At 240 replicas, 88 wait for more nodes.

## Try it

1. Press play at the defaults: 4 m5.large nodes, 150 replicas. **Pods pending** reads 34 and **CPU requested** 75%.
2. Switch on **Prefix delegation**. **Max pods per node** reads 110 and **Pods pending** 0.
3. Switch it off and set **Instance type** to t3.medium. **Max pods per node** reads 17 and **Pods pending** 82.
4. Set **Instance type** back to m5.large, switch on **Prefix delegation** and set **Replicas** to 240. **Pods pending** reads 88: now CPU is the limit.

## Sources

- [Choose an optimal Amazon EC2 node instance type (Amazon EKS docs)](https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html): each Pod is assigned its own IP address; the default maxPods is (number of ENIs x (IPs per ENI - 1)) + 2, the 2 being the VPC CNI and kube-proxy; managed node groups cap maxPods at 110 below 30 vCPUs and 250 above
- [Assign more IP addresses to Amazon EKS nodes with prefixes (Amazon EKS docs)](https://docs.aws.amazon.com/eks/latest/userguide/cni-increase-ip-addresses.html): each node needs one address per network interface; nodes can run out of addresses with compute and memory to spare; prefixes assign several addresses at once
- [Assign IP address prefixes to nodes (Amazon EKS docs)](https://docs.aws.amazon.com/eks/latest/userguide/cni-increase-ip-addresses-procedure.html): ENABLE_PREFIX_DELEGATION on the aws-node DaemonSet; managed node groups calculate maximum Pods automatically; the 110 or 250 cap applies whether prefix delegation is enabled or not
- [Prefix mode for Linux (Amazon EKS Best Practices Guide)](https://docs.aws.amazon.com/eks/latest/best-practices/prefix-mode-linux.html): /28 prefixes of 16 addresses; a fragmented subnet without contiguous blocks can make prefix attachment fail
- [General purpose instances, network specifications (Amazon EC2 Instance Types Guide)](https://docs.aws.amazon.com/ec2/latest/instancetypes/gp.html): t3.medium 3 network interfaces x 6 addresses, m5.large 3 x 10, m5.xlarge 4 x 15
- [amazon-eks-ami nodeadm kubelet config (GitHub)](https://github.com/awslabs/amazon-eks-ami/blob/main/nodeadm/internal/kubelet/config.go): CPU reserved for the system, 6% of the first core, 1% of the second, 0.5% up to the fourth, 0.25% above; memory 11 MiB x maxPods + 255 MiB
- [Subnet CIDR blocks (Amazon VPC docs)](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html): the first four and the last address of every subnet are reserved
