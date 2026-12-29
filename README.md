# Fieldform

Fieldform is a custom outdoor gear studio. A customer describes the piece they imagine, the studio designs that piece, and they can order it.

Typed requests go through a model that writes a geometry recipe: boxes, cylinders, curves, cuts, holes, folds, hinges, panels, joins, materials, and the features the customer named. The recipe is not a lookup of catalog products. Starting-point chips only fill the prompt.

## Run

```bash
npm install
npm run dev
```

The buyer page is at [http://127.0.0.1:5173](http://127.0.0.1:5173). The API server listens on port 8787.

Production:

```bash
npm run build
npm start
```

Then open [http://127.0.0.1:8787](http://127.0.0.1:8787).

## Model key

Design, whole-design follow-ups, and part edits call Claude through Anthropic's Messages API only when someone presses **Design**, **Revise**, or **Apply**. The key stays on the server.

Set this environment variable:

```bash
export ANTHROPIC_API_KEY=your_key_here
```

`ANTHROPIC_API_KEY` is a Claude API key from the [Claude Console](https://console.anthropic.com). The default model is `claude-sonnet-5-6`. Optional override: `ANTHROPIC_MODEL`.

A Design request stops at 270 seconds and returns JSON if Claude or geometry runs long. The published functions request `maxDuration` 300. Claude is asked for a detailed recipe, with `max_tokens` 8000 and `effort` medium. An invalid first reply gets one short repair pass if time remains. The Designing card shows streamed progress, including how many parts have been drafted. Open the page with `?diag=1` to run Ping, Geometry, Claude, Slow, Slow 90, and Slow 150. Slow streams for 45 seconds by default. `{"diagnostic":"slow","seconds":150}` streams for 150 seconds so the host time limit can be checked.

If `ANTHROPIC_API_KEY` is missing, Fieldform does **not** fall back to presets. The page says that design is unavailable right now.

## What you can do

- Describe a custom piece and press Design
- After a design exists, use Change this design to revise the whole piece, undo a follow-up, or start a New design
- Rotate the studio shot and click a part to change it
- Change color, material, and quantity
- Read a short shopping description, weight, size, and price
- Place a prototype order with no payment
- Download STL for printed or molded parts, or DXF for sheet, CNC, or sewn patterns

## Tests

```bash
npm test
```

The tests build meshes from geometry recipes, including a hexagonal lantern with folding legs, a cooler with mountain engraving, and a cargo insert with a drawer and fold-out stove deck.
