## Overview

Amazon ECS runs containers as tasks, described by a task definition, and a service keeps a desired number of them running. On AWS Fargate, ECS also provides the compute for each task, which gets its own network interface. When you update a service to a new image, a rolling deployment replaces the running tasks, and two numbers in the service's deployment configuration decide how. Here a service of 4 tasks behind an Application Load Balancer serves 350 requests a second, 100 per task at most. You choose the minimum healthy percent, the maximum percent, and whether the new image is broken. Each round of replacement takes 2 minutes in this example.

## How it works

- **Two percentages set the batch:** the minimum healthy percent is a lower limit on healthy tasks, as a percent of the desired count, rounded up; the maximum percent is an upper limit on running or pending tasks, rounded down. With 4 tasks, 50% means at least 2 healthy and 200% means at most 8 running.
- **Starting first costs tasks:** the defaults for a service are 100% and 200%: no old task may stop, but 4 new ones may start alongside them. The service briefly runs 8 tasks, and Fargate supplies the capacity; on the EC2 launch type the cluster needs room for them.
- **Stopping first costs capacity:** at 50% and 100% the scheduler stops 2 old tasks before starting 2 new ones. No extra tasks run, but for two rounds only 2 tasks serve, 200 of the 350 requests a second.
- **Some settings cannot move:** at 100% and 100% the scheduler can neither stop nor start a task, and the deployment is stuck. ECS warns that the settings must let it stop or start at least one task.
- **Healthy means passing health checks:** behind a load balancer a new task counts towards the healthy total only once the target group health check passes, and its container health check too if it has one.
- **The circuit breaker rolls back:** the deployment circuit breaker counts tasks replaced for failing health checks. By default its threshold is half the desired count, rounded up, but never below 3 or above 200. When it is reached the deployment fails and, with rollback on, ECS returns to the last completed deployment.

## Try it

1. Press play at the defaults: minimum healthy 100%, maximum 200%. **Dropped per second** reads 0 and **Peak tasks** 8.
2. Set **Maximum percent** to 100%. **Deployment** reads stuck and **Peak tasks** 4.
3. Set **Minimum healthy** to 50%. **Lowest healthy** reads 2 of 4 and **Dropped per second** 150.
4. Set both back to 100% and 200% and switch on **Broken new image**. **Failed new tasks** reads 3, the deployment rolls back, and **Dropped per second** stays 0.

## Sources

- [Deploy Amazon ECS services by replacing tasks (Amazon ECS docs)](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/deployment-type-ecs.html): during a rolling update the scheduler replaces running tasks; minimumHealthyPercent is a lower limit on healthy tasks, rounded up, and maximumPercent an upper limit on running tasks, rounded down; the settings must let the scheduler stop or start at least one task
- [DeploymentConfiguration (Amazon ECS API reference)](https://docs.aws.amazon.com/AmazonECS/latest/APIReference/API_DeploymentConfiguration.html): defaults of 100% and 200% for a replica service; with a load balancer, a task counts towards the minimum once the target group health check returns healthy
- [How the Amazon ECS deployment circuit breaker detects failures (Amazon ECS docs)](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/deployment-circuit-breaker.html): tasks replaced for failing health checks count towards the threshold; the default threshold is 50% of the desired count, rounded up, at least 3 and at most 200; rollback returns to the last completed deployment
- [Amazon ECS task definition differences for Fargate (Amazon ECS docs)](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-tasks-services.html): Fargate tasks require the awsvpc network mode, which gives each task an elastic network interface
- [AWS Fargate for Amazon ECS (Amazon ECS docs)](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/AWS_Fargate.html): Fargate runs tasks without managing servers or clusters of instances
