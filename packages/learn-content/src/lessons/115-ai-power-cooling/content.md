## Overview

Almost every watt an AI cluster draws ends up as heat. A DGX H100 server draws up to 10.2 kW, so racks must be built to deliver that power and carry that heat away, and the building adds its own overhead for cooling and power delivery on top, measured by its **PUE**. This lesson follows a 16,384-GPU cluster, the scale of Llama 3 405B's training, from server to rack to facility, and asks how many racks it needs, how much power it draws, and how much energy it uses in a day.

## How it works

- **Server power:** an NVIDIA DGX H100 has 8 H100 GPUs and six power supplies, and draws up to 10.2 kW. Llama 3 ran its H100s at 700 W each, so the 8 GPUs are 5.6 kW of that; CPUs, memory, network cards and fans are the rest.
- **Rack power budget:** a rack's power shelves, cabling and cooling are built for a maximum. Meta's 2022 Open Rack v3 power shelves supported 30 kW racks, room for two 10.2 kW servers; Llama 3's racks held 16 GPUs in two servers. More servers than the budget allows is not an option.
- **Liquid cooling:** liquid carries heat away far better than air, so liquid-cooled racks can be built for much more power. Meta's Catalina rack supports up to 140 kW and is liquid-cooled; NVIDIA's GB200 NVL72 puts 72 GPUs in one liquid-cooled rack. Denser racks mean fewer racks and shorter links between GPUs.
- **PUE:** power usage effectiveness is total facility energy divided by IT equipment energy. 2.0 means a watt of overhead for every watt of IT; Google's fleet averaged 1.09 in 2025, against 1.54 in the Uptime Institute's 2025 survey.
- **Power and energy:** power is a rate, in kW or MW; energy is power over time, in kWh or MWh. 22.8 MW for a day is 546 MWh. Grids, transformers and racks are sized for power; bills and emissions follow energy.
- **Power swings:** a synchronous training job's GPUs change their draw together. Llama 3 reports data-centre power fluctuations of tens of megawatts when all GPUs wait for a checkpoint or a collective, or when the job starts or stops.

## Try it

1. Press play at the defaults: 16,384 GPUs, 30 kW racks, 2 servers per rack, PUE 1.09. **Rack power** reads 20.4 kW, **IT power** 20.9 MW and **Facility power** 22.8 MW.
2. Set **Servers per rack** to 4. **Rack power** reads 40.8 kW and **Fits the rack** reads no: the rack was built for 30.
3. Set **Rack** to 140 kW, liquid-cooled. **Fits the rack** reads yes and **Racks needed** halves to 512.
4. Set **Servers per rack** to 8. **Rack power** is 81.6 kW and **Racks needed** falls to 256; **IT power** stays 20.9 MW.
5. Set **Facility PUE** to 1.54. **Facility power** rises to 32.2 MW and **Cooling and losses** to 11.3 MW, against 1.9 MW at 1.09.
6. Set **GPUs** to 1,024. **IT power** is 1.3 MW, **Facility power** 2.0 MW and **Energy per day** 48 MWh.

## Model limits

Every server is assumed to draw its 10.2 kW maximum continuously; real draw varies with load and is often capped. Network switches, storage and losses inside the rack are not counted separately, and PUE is applied as one number although it changes with the weather and the load. The rack budgets are two of Meta's designs; other racks and sites differ, and air-cooled limits depend on the room as well as the rack. Costs and emissions depend on local prices and the grid, and are not modelled.

## Sources

- [NVIDIA DGX H100/H200 User Guide: Introduction to the DGX H100](https://docs.nvidia.com/dgx/dgxh100-user-guide/introduction-to-dgxh100.html): power specifications (six power supplies; 10.2 kW max); 8 H100 GPUs; 8U rackmount
- [Google Data Centers: Power usage effectiveness](https://datacenters.google/efficiency/): 2025 fleet average PUE 1.09, trailing twelve months, all seasons and all overhead; PUE of 2.0 means a watt of overhead per watt of IT; Uptime Institute 2025 survey average 1.54; overhead includes substations, transformers and water treatment (2013 change: 1.06 or less without them); seasonal effects
- [Llama Team, AI @ Meta, The Llama 3 Herd of Models (arXiv 2407.21783)](https://arxiv.org/abs/2407.21783): 3.3.1 (H100 at 700 W TDP; 8 GPUs per server; 16 GPUs per rack in two servers); 3.3.4 (diurnal 1 to 2% throughput variation from temperature; power fluctuations of tens of megawatts)
- [Meta Engineering: OCP Summit 2022, Grand Teton and Open Rack v3](https://engineering.fb.com/2022/10/18/open-source/ocp-summit-2022-grand-teton/): ORv3 power shelves, multiple shelves to support 30 kW racks; liquid-cooling options
- [Meta Engineering: Meta's open AI hardware vision (2024)](https://engineering.fb.com/2024/10/15/data-infrastructure/metas-open-ai-hardware-vision/): Catalina, ORv3 high-power rack up to 140 kW, liquid-cooled
- [NVIDIA GB200 NVL72](https://www.nvidia.com/en-us/data-center/gb200-nvl72/): 36 Grace CPUs and 72 Blackwell GPUs in a rack-scale, liquid-cooled design; liquid cooling increases compute density and reduces floor space
