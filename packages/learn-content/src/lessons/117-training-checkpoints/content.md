## Overview

Synchronous training is fragile: if one of thousands of GPUs fails, the whole job stops and must restart from its last **checkpoint**, a saved copy of everything needed to continue. During 54 days of Llama 3 405B pre-training on up to 16,384 GPUs, Meta recorded 419 unexpected interruptions, one every 3.1 hours. This lesson uses that failure rate to ask what a checkpoint must hold, how often to write it, and what writing it costs, for a 405B-parameter model.

## How it works

- **What to save:** to continue as if nothing happened, a checkpoint needs the model weights, the optimizer's state (with mixed-precision Adam, fp32 weights, momentum and variance: 12 bytes a parameter), the learning-rate schedule, the position in the data and the random number generators' state. Weights alone let you use the model, not resume its training exactly.
- **Failures at scale:** failures grow with the number of GPUs. Llama 3's run saw 7.8 interruptions a day; 78% were confirmed or suspected hardware issues, and GPU issues alone were 58.7%. Halve the GPUs and, at the same rate per GPU, the failures halve.
- **Checkpoint interval:** each failure loses the work since the last checkpoint, on average half an interval, plus the restart. Saving more often loses less per failure but pauses training more often. To first order the best interval is the square root of 2 x pause x mean time between failures.
- **Checkpoint cost:** a blocking save pauses training for the whole write: checkpoint size divided by storage bandwidth. PyTorch's Distributed Checkpoint writes at least one file per rank in parallel and can reload into a different number of GPUs.
- **Asynchronous saving:** copy the state to host memory, which takes seconds, and write it to storage in the background while training continues. CheckFreq calls the two phases snapshot and persist; PyTorch's async_save stages the state dict to CPU memory and saves in a separate thread. It pays off when the write to storage is much slower than the copy.

## Try it

1. Press play at the defaults: 405B parameters, 16,384 GPUs, a checkpoint every 60 minutes. **Failures per day** reads 7.76, **Lost per failure** 40 min, and **Effective training time** 78.3%.
2. Set **Checkpoint every** to 15 minutes. **Lost per failure** falls to 17.5 min and **Effective training time** rises to 90.2%.
3. Set **Storage write speed** to 200 GB/s. **Pause per checkpoint** grows to 28.4 s, **Effective training time** falls to 87.2%, and **Best interval** reads 13.2 min.
4. Set **Checkpoint every** to 5 minutes. **Effective training time** falls again, to 83.6%: training is paused 9.45% of the time.
5. Set **Save** to asynchronous. **Pause per checkpoint** drops to 3 s and **Effective training time** rises to 92.0%.
6. Set **Checkpoint holds** to weights only. **Checkpoint size** falls to 0.81 TB, but **Resumes exactly** reads no: the optimizer would restart from scratch.

## Model limits

Failures are spread evenly in time at Llama 3's average rate, scaled in proportion to the GPU count; real failures cluster and vary. Every restart is assumed to take 10 minutes plus the time to read the checkpoint back; real restarts depend on scheduling, health checks and job start-up. The overhead uses a first-order formula, ignoring failures during a checkpoint and the cost of losing a checkpoint that was not fully written. The asynchronous copy to host memory is assumed to pause training for 3 seconds, in line with MegaScale's several seconds. Storage bandwidth is assumed to be all the job's.

## Sources

- [Llama Team, AI @ Meta, The Llama 3 Herd of Models (arXiv 2407.21783)](https://arxiv.org/abs/2407.21783): 3.3.1 Storage (Tectonic: 240 PB on 7,500 servers, 2 TB/s sustained and 7 TB/s peak; bursty checkpoint writes; 1 MB to 4 GB per GPU); 3.3.4 and Table 5 (466 interruptions in 54 days, 47 planned and 419 unexpected; about 78% hardware; GPU issues 58.7%; more than 90% effective training time; power swings when all GPUs wait on checkpointing)
- [PyTorch documentation: Distributed Checkpoint, torch.distributed.checkpoint (2.15)](https://docs.pytorch.org/docs/2.15/distributed.checkpoint.html): saving and loading from multiple ranks in parallel; at least one file per rank; load-time resharding; async_save stages to CPU memory and saves in a separate thread; get_state_dict for model and optimizer
- [Mohan, Phanishayee and Chidambaram, CheckFreq: Frequent, Fine-Grained DNN Checkpointing (FAST 2021)](https://www.usenix.org/conference/fast21/presentation/mohan): 1 (model state is weights and optimizer state; checkpoint stalls; snapshot and persist phases; resumable data iterator; up to 13% accuracy drop when iterators miss or repeat data)
- [Jiang et al., MegaScale: Scaling Large Language Model Training to More Than 10,000 GPUs (arXiv 2402.15627)](https://arxiv.org/abs/2402.15627): 4 (checkpoint to host memory, then to HDFS asynchronously; diagnostics in under 10 minutes; over 90% effective training time)
- [Rajbhandari et al., ZeRO: Memory Optimizations Toward Training Trillion Parameter Models (arXiv 1910.02054)](https://arxiv.org/abs/1910.02054): 3.1 (mixed-precision Adam keeps fp32 weights, momentum and variance, 12 bytes a parameter)
