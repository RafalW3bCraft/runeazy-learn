## Overview

A model's weights are usually stored as 16-bit floating-point numbers, 2 bytes each, so an 8-billion-parameter model needs about 16 GB just to hold them. **Quantisation** stores each number instead as a small integer, 8 or 4 bits, together with a scale that says what one step of the integer is worth. Reading the number back multiplies the integer by the scale, and what comes back is close to the original but not equal: the difference is rounding error. This lesson quantises a fixed tensor of 512 numbers exactly as the papers describe and measures that error, the integer codes actually used, and the memory an 8B model's weights would take.

## How it works

- **Scale and round:** absmax quantisation divides every value by a scale S = max|x| / 127 for 8 bits (7 for 4 bits), rounds to the nearest integer, and stores the integer. Multiplying back by S restores the value to within half a step. LLM.int8() calls this the most commonly used technique.
- **Zero points:** absmax wastes the negative codes when every value is positive, as after a ReLU. Zero-point (affine) quantisation maps the range from the minimum to the maximum onto all the codes: r = S(q - Z), where the zero point Z is the integer that stands for 0, as Jacob et al. write it. It uses every code but makes the multiply more complicated.
- **Fewer bits:** 8 bits halve the memory of 16-bit weights and 4 bits quarter it: the Hugging Face guide puts an 8B model at about 16 GB in bf16, 8 GB at 8 bits and 4 to 5 GB at 4 bits. 4 bits leave only 16 codes, so each step is 18 times wider than at 8 bits and the error grows with it: from 0.9% to 15.1% on this tensor.
- **Outliers:** one large value sets the scale for everything quantised with it, and the small values then fall between too few codes. LLM.int8() found that transformers from about 6.7B parameters have a few feature dimensions, about 0.1%, with values up to 20 times larger than the rest, and that they break plain 8-bit quantisation. It keeps those dimensions in 16-bit and the other 99.9% of values in 8-bit.
- **A scale per row:** giving each row, or each block of values, its own scale confines an outlier to its own block. LLM.int8() uses a scale per row of one matrix and per column of the other; 4-bit methods keep a scale for every small block. The scales cost memory: at 2 bytes per 64 weights, 0.25 GB on an 8B model.

## Try it

1. Press play at the defaults: 8 bits, absmax, one scale for the tensor, no outlier, weights. **Weights, 8B model** reads 8 GB, half of 16 GB in fp16, **Mean error** 0.9%, and **Codes used** 156 of 256.
2. Set **Bits** to 4 bits: 16 codes. **Weights, 8B model** reads 4 GB, **Mean error** rises to 15.1%, and **Rounded to zero** to 18.9%.
3. Set **Bits** back to 8 and **Outlier** to one value of 20. **Mean error** rises from 0.9% to 4.6% and **Codes used** falls to 41 of 256.
4. Keep the outlier and set **Bits** to 4. **Mean error** reaches 76.5%, **Rounded to zero** 83.6%, and **Codes used** is 4 of 16: one value spoils all 512.
5. Set **Scales** to one per row of 64. **Mean error** falls to 19.5% and **Weights, 8B model** rises to 4.25 GB for the scales. Only row 0, the outlier's, stays 59.9% off.
6. Set **Outlier** to none, **Scales** to one for the tensor, and **Tensor** to activations after ReLU. **Codes used** is 8 of 16. Then set **Scheme** to zero point: **Codes used** becomes 14 of 16 and **Mean error** falls from 14.9% to 6.9%.

## Model limits

The arithmetic is exact for this tensor, but the tensor is small and its numbers are synthetic, so the error percentages illustrate the effect and do not predict a model's accuracy, which must be measured on real tasks. The memory figure counts weights only, with 2 bytes of scale (and 1 of zero point) per 64 weights. Methods such as GPTQ and AWQ choose their rounding with calibration data and do better than rounding to nearest. Speed is not modelled: whether quantised weights run faster depends on the kernels and the hardware.

## Sources

- [Dettmers et al., LLM.int8(): 8-bit Matrix Multiplication for Transformers at Scale (NeurIPS 2022; arXiv 2208.07339)](https://arxiv.org/abs/2208.07339): abstract; 1 Introduction (outliers from 6.7B parameters, about 0.1% of feature dimensions, up to 20 times larger); 2.1 8-bit Data Types and Quantization (absmax and zeropoint); 3.1 Vector-wise Quantization; 3.2 mixed-precision decomposition (threshold 6.0); Appendix D, Table 5 (speedups)
- [Jacob et al., Quantization and Training of Neural Networks for Efficient Integer-Arithmetic-Only Inference (CVPR 2018; arXiv 1712.05877)](https://arxiv.org/abs/1712.05877): 2.1 Quantization scheme, equation (1), r = S(q - Z), and the zero point
- [Hugging Face Transformers documentation: Quantization overview](https://huggingface.co/docs/transformers/en/quantization/overview): overview (8B model at about 16 GB in bf16, 8 GB at 8 bits, 4 to 5 GB at 4 bits); calibration for GPTQ; GGUF checkpoints dequantised on load
