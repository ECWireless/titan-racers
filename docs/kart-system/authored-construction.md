# Authored Construction

## Responsibility

Authored construction describes what a builder assembled, not how the finished
kart performs. The Phase 3 kart builder may select approved immutable component
versions and edit their allowed transforms, attachment points, mirroring, and
bounded instance configuration. It may not directly edit mass, grip, drive
force, top speed, spring rate, inertia, or other resolved statistics.

Changing a component selection can change component-owned construction and
therefore its derived mass or capability. Moving the same component preserves
its mass and internal capability while changing assembly center of mass and
rotational inertia.

## Miniature RC Scale

Titan Racers karts are unmanned miniature RC machines. There is no driver,
seat, or occupant payload. Use a roughly 1:10-competition-inspired balanced
reference of about 0.45 m overall length and 2 kg total mass when defining the
first component catalog and fixtures. Those values are design targets, not
overrides: every published kart's actual dimensions and mass derive from its
validated construction.

The reference fixture in `kart-reference-construction.ts` preserves the rough
prototype's validated proportions at 0.25 linear scale: `0.4625 m` long and
`1.875 kg`. Its upper housing is structure/electronics bodywork, not a cockpit.
It is no longer a raced kart: the official karts are authored assembly
documents. The fixture remains a deterministic regression example and sizes
shared, kart-independent policy and defaults.

The fixture places `105/120` of its mass in the low body and `15/120` in the
upper housing. The low body is centered; the upper housing has a modest rear
bias. The rigid-body root is the resulting assembled center of mass, so its
upright world height is derived from the chassis datum plus that center-of-mass
offset rather than copied from a visual transform.

## Pre-Authoring Official-Kart Predictions

These predictions guided authoring of the three official karts. Their actual
values come from derivation; see the generated catalog and the official kart
documents. The Handling Kart has since taken the Balanced Kart's 5:1 gearbox
in place of the 8:1 (PR 8.5.2). The two now share peak drive force and
no-load speed; the heavier Handling Kart accelerates a little less (11.97
against 12.58 m/s²) and tops out a little lower (12.2 against 12.6 m/s). The
table stays as the record of what was predicted.

The first catalog uses one battery and one motor. Additional component choices
exist only where the current solver represents their physical tradeoff.

| Assembly | Predicted construction | Predicted behavior |
| --- | --- | --- |
| Speed | Taller reduction such as 4:1, larger wheels, firm suspension, longer wheelbase, moderately narrower track, low-drag structure, low mass placement with modest rear bias | Highest theoretical speed, weakest unconstrained launch, calmest turn-in, and the smallest rollover margin of the three |
| Balanced | Taller reduction with smaller wheels, intermediate wheelbase and track, low centralized mass, and intermediate effective suspension leverage | Middle launch and speed with forgiving, predictable response |
| Handling | 8:1 reduction, smaller wheels, compliant long-travel suspension, shorter wheelbase, wider track, and low centralized mass | Strongest unconstrained launch, lowest theoretical speed, quickest turn-in, and greatest rollover resistance |

These are falsifiable predictions, not target-stat overrides. With similar mass
and no tire-force cap, expected acceleration ranks handling, balanced, then
speed. Controlled fixtures may reveal a derivation, construction, or solver
problem; they may not justify hand-editing the resolved results.

## Document Contract

`kart-assembly-document.ts` owns the portable versioned document. It contains:

- kart identity, name, practical descriptor, and visual colors;
- stable primitive and component instance IDs;
- immutable `{ id, version }` references to approved definitions;
- transforms, primitive construction, collision roles, and materials;
- structural attachments, each naming the mounting point it meets at on
  either part (schema version 3; versions 1 and 2 migrate with none), and
  functional port connections;
- mirroring references; and
- suspension mounting geometry where required.

The document does not contain ownership, permissions, draft revision numbers,
publication state, author identity, timestamps, derived statistics, or resolved
physics. Those server-owned facts live in persistence records.

## Validation Boundary

`kart-assembly-validation.ts` validates the whole assembly before derivation or
save. It requires exactly one battery, controller, motor, steering module,
braking system, and transmission, plus four compatible suspensions and four
compatible wheel/tire assemblies. The current solver requires one suspension
definition and one wheel/tire definition across all four stations.

Validation also enforces a connected structural tree, compatible materials,
valid mirrors, complete functional wiring, two steered front stations, two
driven and handbraked rear stations, four service-braked and suspended stations,
coherent axles, and usable suspension leverage and rest length. Failures report
stable codes and document paths.

Structural and suspension anchors must also stay within the installed
construction's world-space bounds plus the shared `0.075 m` mounting allowance.
This permits bounded brackets and suspension arms without accepting graph-only
connections at arbitrary remote points.

After semantic validation, `kart-derivation.ts` checks resolved mass and
dimensions plus wheel/chassis collision overlap. These checks depend on derived
geometry, so they do not belong to the portable document validator.

## Mounting Points And Fit

Part versions that declare `mounts` in the registry, suspensions, wheels, and
authored boxes and cylinders offer named mounting points, each a position, an
outward direction, and a type. `kart-mounting.ts` lists them and owns the
rules for two to meet: a `base` footprint rests wholly on a structural face,
faces meet faces or a gearbox's `tower-pad`, a `motor-face` meets a
`motor-plate`, a shock's top eye sits on a structural part's `pin`, and a
wheel's `hub` meets its suspension's hub anchor. Validation
accepts an attachment with no names, so older revisions still load and race,
and rejects names that don't meet.

The builder saves more strictly than validation. `kart-assembly-fit.ts`
requires every structural attachment to name its mounting points and no two
parts to clash: solid shapes overlapping at rest, or tie rods and
driveshafts against anything through suspension travel and steering lock,
including a driveshaft leaving its outdrive cup's slots
(`kart-clearance.ts`, measured with `kart-convex-distance.ts`). Linkages are
swept between sampled poses; the two tie rods on a servo are checked against
each other only at the sampled poses, so a clash between them that falls
between samples can be missed. The admin
save route enforces it, and the builder shows the same result as you edit.
Fixtures and the repository are not gated.

## Units

Transforms use metres and degrees. Component construction uses SI units
and explicit material/component identifiers. Bounds and allowed axes belong to
the component definition, not to arbitrary player-entered statistics.

## Versioning

Saved assembly revisions and referenced component versions are immutable. A
builder change creates a new revision. Derivation changes never rewrite stored
evidence; historical snapshot parsers remain pinned to their original version.

## Owning Contracts

- Portable document: `src/game/kart/kart-assembly-document.ts`.
- Semantic validation: `src/game/kart/kart-assembly-validation.ts`.
- Mounting points and fit: `src/game/kart/kart-mounting.ts`,
  `kart-mount-snapping.ts`, `kart-clearance.ts`, and `kart-assembly-fit.ts`.
- Approved definitions: `src/game/kart/kart-component-registry.ts` and
  `src/game/kart/kart-material-registry.ts`.
- Official kart documents: `src/game/kart/official-kart-assembly.ts` and
  `src/game/kart/{balanced,speed,handling}-kart-document.ts`.
- Reference fixture (regression example and shared-policy sizing):
  `src/game/kart/kart-reference-construction.ts`.
- Resolved output: `src/game/kart/kart-physical-profile.ts`.
