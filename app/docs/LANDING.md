# Landing page

What a first-time visitor sees before the 3D world. It is part of this app (address `#/welcome`), and everything
on it is drawn live in code: no film, no generated images, no downloaded models.

## Concept: powers of ten

One zoom, driven by the scroll, that never cuts. It starts on the whole planet, seen from space, and zooms in
through every scale of computing until it is closer than the eye can see, on the transistors of a chip. Each
scale is shown as what it is, with its plain name. The page shows that it is all one thing, from the internet
down to a switch; the app then lets the learner go into any part of it.

The journey first ran the other way, from the transistor out to the planet. It was reversed on request: world
first, transistor last.

An earlier concept ("the board is a city", a stylised miniature in the app's navy) was turned down: the metaphor,
the stylised hardware, the words and the colours were all to change. A generated film was also considered and
dropped in favour of real-time 3D.

## The journey

| Stop | What is on screen | Words |
|---|---|---|
| World | The whole planet at night, small in the dark, its data centers linked | See how computers really work. |
| Data and big data | The planet in a cloud of data points | See where data is kept, copied, split and searched when one machine is not enough. |
| Cloud | The planet at night, data centers linked across it | See data centers around the world work as one computer you rent by the second. |
| Data center | The hall: rows of racks, cable trays, cooling, a tiled raised floor | See thousands of servers share one job, and what they do when one fails. |
| Network | The switches at the top of the rack and their patch cables | See how one machine finds another and how a message gets there. |
| Rack server | A server drawn out of the rack and opened: tall heatsink, fan wall, eight disks | See a computer made flat, with no screen, stacked by the dozen and never switched off. |
| Small computer | A small desktop on a desk in front of the rack, cover off, with its screen (showing code), keyboard and mouse | See the same machine in the shape you know: the board, its power, its cooling and its disks. |
| Hard disk | A disk with its cover off: the platter and the arm seeking across it | See how data stays put with the power off: a spinning platter and an arm that reads it. |
| Motherboard | The whole board, with its tracks and printed labels | See how the processor, memory and storage are joined, and what travels between them. |
| RAM | Four memory sticks in their slots: chips, gold contacts, clips | See where running programs keep their work, and why it is all gone when the power goes off. |
| GPU | The graphics card in its slot: fans, fins, copper heat pipes | See why thousands of small cores beat a few fast ones at pictures and at AI. |
| CPU | The processor in its socket, its etched lid opening over the die | See how billions of switches run one instruction after another. |
| Transistor | FinFET transistors on the chip's surface, their gates switching | See the switch everything you just passed is made of: no moving parts, only on or off. |

The first stop's name is the page's headline; the list of stops at the right calls it "World". A stop whose
subject the app teaches links into that topic ("Start with DNS"). The hardware stops (small computer, hard disk,
motherboard, RAM, GPU, CPU, transistor) say "Coming to the world", because the app does not teach them yet.

A read-out follows the scroll with how wide the view is in real units, from 38,000 kilometres down to 300
nanometres.

## Under the journey

1. **Then read the code.** A whole small cache in 23 lines, with three of them explained, and a way into the
   caching topic's look inside.
2. **One place, five depths.** The app's five depths as steps going down, with its real counts.
3. **Start anywhere.** What is built, what is coming, and the way into the world.

## Look

Black and white: black `#0a0a0b`, white `#f5f5f2`, grey `#a8abb2`, and no accent colour. The only colour on the
page is the hardware: green solder mask, gold contacts, copper, aluminium, the small lights of real machines, and
the planet's city lights. Type is Inter, with the name of the thing as a very large headline.

## How it is built

- `src/lib/landing.ts`: the arithmetic. Levels nest by ratio; the scroll maps to a zoom (inward only) that rests at each stop;
  the camera glides between the stops' views; lengths are formatted for the read-out. Tested in
  `tests/landing.test.ts`.
- `src/ui/landing/kit.tsx`: materials and helpers (many boxes in one draw call, rounded slabs, cables, fans, lids
  that fade in). Metals carry brushed streaks and plastics a fine grain, painted in code.
- `src/ui/landing/Hardware.tsx`: the models from the transistors to the data hall. Printed surfaces (the
  processor's etched lid, the board's tracks and labels, power-supply labels, floor tiles) are painted in code.
- `src/ui/landing/Planet.tsx`: the planet, painted from rough outlines of the continents, with the cloud's sites,
  links and data.
- `src/ui/landing/Journey.tsx`: the 3D canvas, the three lights, the camera, and the finish that makes it read as
  photographed: ambient occlusion, a glow round lights, darker corners and a little grain (left out on a phone;
  the occlusion and the glow are also off while the planet is in view).
- `src/ui/Landing.tsx`, `src/styles/landing.css`: the page.

## Behaviour

- A visitor who has never entered the world starts here; entering is remembered. The mark in the header leads from
  the world back here.
- Arrow keys and Page Up/Down step between stops; the ticks at the right jump to one.
- With reduced motion asked for, the scroll still drives the zoom, but nothing moves by itself.
- On a phone the picture sits in the upper half with the words under it, and shadows are off.
