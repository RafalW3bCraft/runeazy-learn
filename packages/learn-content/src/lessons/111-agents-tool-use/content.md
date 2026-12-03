## Overview

An **agent** is a language model used in a loop. Given a task, it writes an action; a tool carries the action out and returns an **observation**; the model reads it and writes the next action, until it decides it is done. In 2022 researchers at Princeton and Google tested PaLM-540B this way, with only one or two example runs in its prompt. Letting it write a short **thought** before acting, an approach they called ReAct, raised success from 45% to 71% in household tasks. This lesson uses their results.

## How it works

- **The loop:** the agent repeats think, act, observe. Every observation is added to the prompt, so the model always sees the whole history of the task so far.
- **Tools and actions:** the agent can only do what its actions allow. For questions it had search, lookup and finish on Wikipedia; in a simulated house, commands such as go to, take and put.
- **Thinking between actions:** a thought lets the agent break the goal into steps, track progress and decide what to do next. Acting alone, it loses track more often.
- **Grounding in observations:** looking facts up keeps reasoning tied to evidence. In checked question-answering failures, ReAct's reasoning never relied on a made-up fact, while chain-of-thought's did in 56% of failures.
- **Stopping and budgets:** an agent needs a limit. The authors capped question answering at 7 steps and fact checking at 5, finding more steps did not help, and fell back to another method when the agent ran out.
- **Learning from few examples:** one or two example runs in the prompt beat agents trained on thousands of examples: by 34 points in the house tasks and 10 in shopping.

## Try it

1. Press play at the defaults: household tasks, an agent that only acts. **Tasks completed** reads 60 of 134.
2. Set **Agent** to ReAct: think, then act. **Tasks completed** rises to 95.
3. Set **Task** to WebShop: shopping. **Tasks completed** reads 200 of 500.
4. Set **Agent** to Act only. **Tasks completed** falls to 151.
5. Set **Task** to ALFWorld: household. **Tasks completed** is back to 60.
6. Set **Agent** to ReAct: think, then act again. **Tasks completed** reads 95, against 37% for the trained agent.

## Model limits

Success rates are the paper's published results: ALFWorld uses the best of six prompts for both methods, WebShop the success rate on 500 instructions. Counts are those rates applied to the test sets and rounded. The animated steps and trajectories are illustrative.

## Sources

- [Yao et al., ReAct: Synergizing Reasoning and Acting in Language Models (arXiv 2210.03629)](https://arxiv.org/abs/2210.03629): frozen PaLM-540B prompted with one or two in-context examples; thoughts interleaved with actions and observations; Wikipedia API with search, lookup and finish; ALFWorld 134 unseen games, Act (best of 6) 45%, ReAct (best of 6) 71%, BUTLER 37% trained on 10^5 expert trajectories; WebShop 500 test instructions, Act 30.1%, ReAct 40.0%, IL 29.1% trained on 1,012 human trajectories, IL+RL 28.7%; +34 and +10 points over trained methods; HotpotQA failure analysis: hallucination 0% for ReAct vs 56% for CoT, search result errors 23%, reasoning errors 47% including repetitive loops; 7 steps for HotpotQA and 5 for FEVER, then back off to CoT-SC
