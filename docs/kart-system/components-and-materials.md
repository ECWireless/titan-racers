# Builder Components And Materials

## Status

The catalog is implemented as deeply immutable typed registries. This
document explains its shape and choices; registry code remains the only
numerical source of truth. Every entry is freely available and complete
assembly components do not carry progression unlock tiers.

## Catalog Requirements

The initial catalog contains:

- one freely available sealed battery;
- one receiver/speed-controller module;
- one motor;
- one steering module;
- one combined braking system with service-brake and rear-handbrake behavior;
- three transmissions with distinct reduction tradeoffs;
- two suspension units with distinct compliance/travel tradeoffs; and
- three wheel/tire assemblies with distinct radius, mass, inertia, and tire
  compound tradeoffs.

Chassis, bodywork, and structural construction remain authored primitives and
materials rather than sealed functional-component categories. Every required
wheel station receives compatible suspension and wheel/tire instances. These
are miniature unmanned RC karts: there is no driver, seat, or occupant-payload
component. Every catalog entry is freely available; no complete component has
a progression tier.

Every builder-visible component entry documents:

- stable ID and immutable version;
- functional category and compatible attachment points;
- authored construction and materials;
- dimensions, mass inputs, and other physical attributes with units;
- category-specific physical capability inputs;
- placement or instance bounds exposed to assembly; and
- plain-language purpose and tradeoff.

## Initial Component Options

Exact construction, dimensions, mass, ports, bounds, and capability fields live
in the [typed component registry](../../src/game/kart/kart-component-registry.ts)
and its [generated human-readable reference](./generated-catalog.md). The
generated reference includes every nested registry field and is checked byte
for byte in tests; it is not an independently editable numerical source.

| Definition | Human-readable construction and tradeoff |
| --- | --- |
| `battery.lipo-standard@1` — Standard battery | Sealed two-cell baseline supply; shared across the first roster so gearing and construction remain legible. |
| `control.receiver-esc-standard@1` — Standard receiver and controller | Sealed radio/control module connecting battery, motor, steering, and brakes. |
| `motor.brushless-standard@1` — Standard brushless motor | Shared sealed motor; transmission, wheel size, and assembled mass determine its result. |
| `steering.servo-standard@1` — Standard steering servo | Supplies bounded travel and torque; installed wheel/chassis clearance determines final steering lock. |
| `brakes.combined-standard@1` — Standard combined brakes | One sealed system with four-wheel service braking and a separate rear handbrake. |
| `battery.lipo-standard@2`, `control.receiver-esc-standard@2`, `brakes.combined-standard@2` | Version 1 with a `base` mounting point: a footprint under the part that sits, and may slide, on a flat structural face. |
| `motor.brushless-standard@2` — Standard brushless motor | The real 3650 class's 50 mm can (version 1 shortened it to 43 mm) at its published 190 g, mounted only by its drive-end `motor-face`, which bolts to a gearbox's motor plate. |
| `steering.servo-standard@2` — Standard steering servo | The Savox SC-1251MG's proportions and published 44.5 g, with the standard-size servo's end tabs, on a `base` footprint. |
| `transmission.tall-4to1@1` — Tall 4:1 transmission | Favors theoretical speed over unconstrained launch force. |
| `transmission.balanced-5to1@1` — Balanced 5:1 transmission | Moderates both launch force and theoretical speed for the Balanced Kart baseline. |
| `transmission.short-8to1@1` — Short 8:1 transmission | Favors unconstrained launch force over theoretical speed. |
| `transmission.tall-4to1@2`, `transmission.balanced-5to1@2`, `transmission.short-8to1@2` | The laydown gearbox with an aluminium motor plate: the pinion rides on the motor's shaft and meshes with a full-size spur at its front, so the motor sits ahead of the gearbox. Mounting points: a `base` footprint, the `motor-plate`, and a `tower-pad` on the differential housing for a shock tower. Mass is CAD-measured (no real part to weigh). |
| `suspension.firm-short@1` — Firm short-travel suspension | Compact, firmer construction for a calmer, lower-travel assembly. |
| `suspension.firm-short@2` — Firm short-travel suspension | The same unit rated for a 30° installation: stiffer spring and damping and a shorter stroke, so at that angle the wheel matches version 1 under the old tilt-blind derivation. Its default mounts lean 30° inward. |
| `suspension.compliant-long@1` — Compliant long-travel suspension | Historical lightly damped construction retained for immutable saved revisions. |
| `suspension.compliant-long@2` — Compliant long-travel suspension | Preserves long compliant travel with matched damping for controlled rebound. |
| `suspension.compliant-long@3` — Compliant long-travel suspension | Version 2 rated for a 30° installation, in the same way as `suspension.firm-short@2`. |
| `wheel-tire.small-standard@1` — Small wheel and tire | Improves ground-force leverage and keeps rotating construction compact. |
| `wheel-tire.large-standard@1` — Large wheel and tire | Raises theoretical speed while adding radius, mass, and inertia. |
| `wheel-tire.small-soft@1` — Small wheel and soft tire | The small wheel on soft rubber: more grip on pavement for twice the rolling drag there, and no gain or cost on grass. |

Every required category therefore has at least one component option. Choice is
concentrated where the current derivation and solver represent a meaningful
physical tradeoff.

## Materials And Contact Definitions

Exact densities and contact coefficients live in the
[typed material registry](../../src/game/kart/kart-material-registry.ts) and the
[generated human-readable reference](./generated-catalog.md).

| Definition | Human-readable role |
| --- | --- |
| `material.structural-aluminum@1` — Structural aluminum | Light, stiff chassis rails, plates, and mounts. |
| `material.steel@1` — Steel | Dense compact mounts and protective guards. |
| `material.engineering-polymer@1` — Engineering polymer | Low-mass flexible brackets and electronics trays. |
| `material.polycarbonate-shell@1` — Polycarbonate shell | Thin impact-resistant bodywork. |
| `tire-compound.standard-rubber@1` — Standard rubber | Shared sealed tire construction for the initial wheel options. |
| `tire-compound.soft-rubber@1` — Soft rubber | A softer sealed tire: 30% more grip on pavement, peak and sliding alike, and twice the rolling drag there, which costs the Handling Kart about 2% of its top speed. |
| `surface.standard-course@1` — Standard course surface | Baseline dry Demo v1 contact surface. |
| `surface.short-grass@1` — Short grass | Dry, closely mown grass over firm soil. |
| `surface.lawn-grass@1` — Lawn grass | Dry, longer uncut lawn grass over firm soil. |
| `surface.sand@1` — Sand | Dry, loose play sand a wheel sinks into: the least grip of any surface. |
| `surface.meadow-grass@1` — Meadow grass | Uncut meadow grass taller than a kart, over firm soil: its stems drag at the wheels (`stemDragCoefficient`), bogging a kart down to a crawl within a few metres. |

The approved interactions are
`tire-compound.standard-rubber@1 × surface.standard-course@1 / derivation 1`,
`tire-compound.standard-rubber@1 × surface.short-grass@1 / derivation 1`,
`tire-compound.standard-rubber@1 × surface.lawn-grass@1 / derivation 1`,
`tire-compound.standard-rubber@1 × surface.sand@1 / derivation 1`,
`tire-compound.standard-rubber@1 × surface.meadow-grass@1 / derivation 1`,
`tire-compound.soft-rubber@1 × surface.standard-course@1 / derivation 1`,
`tire-compound.soft-rubber@1 × surface.short-grass@1 / derivation 1`,
`tire-compound.soft-rubber@1 × surface.lawn-grass@1 / derivation 1`,
`tire-compound.soft-rubber@1 × surface.sand@1 / derivation 1`, and
`tire-compound.soft-rubber@1 × surface.meadow-grass@1 / derivation 1`.
On grass the soil gives way before the rubber, and on sand the sand does, so
both compounds share one set of values on each. A kart on soft rubber still
turns in a little harder on grass and sand below about 5 m/s, because the
steering request follows the kart's pavement tires on every surface. A kart's
wheels share one compound, which its resolved snapshot names and the race reads
for every surface.
Material compatibility and shell thickness are validated from construction;
contact values are resolved evidence, not editable kart statistics.

## Source Of Truth And Completeness

`kart-component-registry.ts` and `kart-material-registry.ts` are the executable
source of truth. Component schemas require stable IDs, immutable versions,
construction evidence, dimensions, mass inputs, ports, assembly bounds,
capabilities, and a plain-language tradeoff. Material/contact schemas require
stable versioned identities or reference pairs plus their physical inputs.
Tests completeness-check registry entries and the documented derived, runtime,
environment, and presentation references. Human documentation may not
independently define registry numbers.

A published `id@version` is immutable. `tests/kart-registry-immutability.spec.ts`
pins a content fingerprint for every approved component, material, and
tire/surface interaction version; change behavior by adding a new version and
pinning it, never by editing an existing entry.

## Component Engineering Boundary

Required Phase 3 assembly selects and places approved components. Editing motor
internals, tire compounds, spring cartridges, or other component engineering is
outside Phase 3 and belongs to a separately planned later phase.
Community-kart authorization does not automatically authorize component
engineering.

## Progression Boundary

Progression does not unlock complete components from the Phase 3 assembly
catalog. A separately planned component-engineering phase may define tiered
internal parts. Each engineered component then derives its required tier from
the highest-tier part used in its construction. That tier is deterministic and
cannot be edited or overridden on the component or kart.
