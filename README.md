# electric-guitar-js

A switch and tone simulator for the **Blacklight** ("Tardis") guitar's 2025 wiring upgrade:

- Warman Retro Rocker 4-wire humbuckers, each with an on/on/on mini switch (series / parallel / split to the screw coil)
- Main 3-way 4PDT switch: bridge / combination / neck
- Secondary 4PDT switch, used in combination: parallel in phase / series in phase / series out of phase
- Master volume, neck tone and bridge tone (500k linear)

## Run

```sh
npm start      # http://localhost:8080
npm test
```

No dependencies or build step; it needs only Node 18+. The page uses ES modules, so serve it rather than opening `index.html` directly.

## What it shows

- Which coils are active, with their magnet pole and signal polarity
- Wiring, phase, whether the hum cancels, output level relative to a single bridge coil, and the resonant peak
- The harmonic spectrum of a plucked note at the jack, plus the circuit's load/tone response
- A table comparing every main/secondary switch position
- A schematic of the circuit the switches create, and a lug-by-lug drawing of the main and secondary 4PDT switch wiring, coloured by what each wire carries
- **Play**: an additive-synthesis pluck shaped by the circuit, with optional 50/60 Hz mains hum

## Switch wiring

`src/harness.js` is the lug-level wiring of the two 4PDT switches, transcribed from the doc's "Principal wiring" drawing. `test/harness.test.js` checks that, for all nine switch positions, it connects the pickups exactly as the model does. The mini switches aren't drawn lug by lug: the doc gives only the generic P-Rails wiring for them.

## Model

`src/model.js` treats each coil as a Thevenin source (R + jωL) and builds the series/parallel network the switches make. The tone pots and caps shunt it to ground, and the volume pot, cable and amp load it. Everything is evaluated with complex arithmetic for each harmonic. The coil positions along the string give each pickup its comb filtering, so out-of-phase settings lose their lows naturally.

Assumed values (edit them at the top of `src/model.js`): coil R/L, the bridge tone cap (22 nF), pickup distances from the bridge, scale length, cable capacitance and pick position.

### Hum and magnet polarity

A coil's signal is proportional to magnet × winding, and its hum to winding only, so hum polarity = signal polarity × magnet pole. The Warman spec in the wiring doc gives **both screw coils as north**. With both pickups split to the screw coil:

| Secondary | Hum |
|---|---|
| Parallel in phase | Hums |
| Series in phase | Hums |
| Series out of phase | Cancels |

That is the opposite of the doc's diagram analysis, which assumed BRIDGE = south and NECK = north. Check the actual magnet polarity with a compass before trusting either.
