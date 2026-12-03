## Overview

A neural network is built from one simple part repeated: a unit that multiplies its inputs by weights, adds them up and bends the result. Stack units in layers, and the network can draw curved boundaries no single unit can. Training finds the weights by nudging every one of them, over and over, in whatever direction makes the errors smaller. This lesson trains a real network of up to 33 weights, in your browser, on 200 points it must separate, then looks at AlexNet, the 60-million-weight network that made the same idea famous in 2012.

## How it works

- **Neurons:** each unit computes a weighted sum of its inputs plus a bias, then passes it through a nonlinearity such as tanh or a sigmoid. A single unit can only separate classes with a straight line.
- **Hidden layers:** units between input and output let the network bend its boundary. On XOR, where opposite corners share a class, no straight line works: a single unit stays near 50%, two hidden units reach 72.5%, eight reach 99.5%.
- **Loss:** a loss function scores how wrong the outputs are; here cross-entropy, near 0.69 for coin-flip guesses and near 0 when the network is confidently right.
- **Gradient descent:** training computes how the loss changes with each weight, by backpropagating gradients from the output to the input, and moves every weight a small step downhill. Repeat for many steps.
- **Capacity:** more units mean more weights and more shapes the network can draw: 3 weights with no hidden layer, 9 with two hidden units, 33 with eight. Too much capacity can memorise training points instead of learning the pattern.
- **Scale:** AlexNet applied the same recipe to 1.2 million images: 60 million parameters, five convolutional and three fully connected layers, trained for five to six days on two GPUs. It won ILSVRC-2012 with a 15.3% top-5 error, against 26.2% for the next entry.

## Try it

1. Press play at the defaults: XOR points, no hidden units, 500 training steps. **Accuracy** reads 49.5% and **Loss** 0.688.
2. Set **Hidden units** to 2. **Accuracy** rises to 72.5%.
3. Set **Hidden units** to 8. **Accuracy** reads 99.5% and **Loss** 0.078.
4. Set **Training steps** to 50. **Accuracy** falls to 88%: the network has not finished learning.
5. Set **Training steps** to 3,000. **Accuracy** reads 99.5% and **Loss** falls to 0.033.
6. Set **Points** to Two rings. **Accuracy** reads 100% and **Loss** 0.005.

## Model limits

The network is trained and scored on the same 200 points, so these accuracies measure fitting, not how well it would do on new points. It uses fixed starting weights, full-batch gradient descent with learning rate 0.5 and no regularisation; different starting weights give somewhat different results. Real networks use many more layers, better optimisers and held-out test data.

## Sources

- [Krizhevsky, Sutskever and Hinton, ImageNet Classification with Deep Convolutional Neural Networks (NeurIPS 2012)](https://proceedings.neurips.cc/paper_files/paper/2012/file/c399862d3b9d6b76c8436e924a68c45b-Paper.pdf): abstract (1.2 million images, 1,000 classes; 60 million parameters and 650,000 neurons; five convolutional and three fully connected layers; dropout; ILSVRC-2012 top-5 error 15.3% against 26.2%); 3.1 (ReLUs train several times faster than tanh units); 5 (stochastic gradient descent, batch size 128; about 90 passes over the data in five to six days on two GTX 580 3GB GPUs)
