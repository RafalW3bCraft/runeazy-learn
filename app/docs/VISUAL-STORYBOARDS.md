# Visual storyboards

A storyboard is an interactive idea in a lesson's existing `explain.json`. The learner uses the lesson's Next control. A step can move data along a route, highlight a part, or show a measured result. The motion runs once and leaves the route and result visible. The Teacher reads the step caption from `say`.

Use the picture that fits the concept. Existing sequence, timeline, tree, slot, table, bar and network diagrams still work. Use a storyboard to follow a worked example one action at a time. Use simple icons for software and network roles. Choose a physical board when the function or position of its components explains the idea.

## Author a storyboard

- Set `kind` to `storyboard` and point `idea` to an existing lesson idea.
- Choose `diagram`, `phone`, `world` or `board` for `setup.surface`. The world is schematic. A part can use a `mapAt` coordinate as a location marker separate from its label. The board draws extruded components. The optional hardware details contain the rotation controls.
- In `setup.parts`, give each component an ID, a short label, an explanation, a shape and a centre coordinate. Use a 900 × 440 canvas. Supply `small` coordinates on a 400 × 388 canvas when the layout needs reflow on phones. Include the meaningful changes in the event list or component state so they are readable in either layout and with reduced motion.
- Give each step one heading and one caption that remains correct in every scenario. Optional `focus` and `states` identify what matters. Each item in `moves` names two parts and the message or object that travels between them. A `result` pairs a label with a value.
- Use `setup.comparison` for a single optional change. Set `action` to the button label and `step` to the one-based step where learners can use it. Store alternate frames from that step onward in `beats`, by their one-based step number. Each override replaces the matching fields for that step. The comparison keeps the learner on the same step.
- Keep compared workloads identical except for the chosen input. Show units next to any measured value. Keep the final state readable with motion turned off.

See the DNS, CDN, message queue, GPU memory bandwidth and hardware failure overviews for working examples. `pnpm test tests/explain-json.test.ts tests/visual-story.test.ts` checks the authored data and branching.
