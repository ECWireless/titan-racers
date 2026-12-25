import * as pc from "playcanvas";

import type { CameraRailLine } from "../camera/camera-rail";
import { glslFloat } from "../enclosure/habitat-glsl";
import type { Vector3 } from "../enclosure/island-three";
import { PHYSICS_GROUP, PHYSICS_MASK } from "../physics/collision-groups";
import { createJoinedSolids } from "./course-joined-solids";
import type { RigidTurn } from "../physics/rigid-turn";
import { fromOtherMouth, fromPipe, isBeforeMouth, isInBore, passesPipe, PIPE_INSIDE, type PipeFrame, pipeEnd, pipeSolids, toPipe, turnPipe } from "./course-pipe";

// The pipe's inside (course-pipe.ts), drawn and lit. A camera in the dark
// opens to it as an eye does, so everything is drawn brighter and the mouths
// go white; over the last meters before its own mouth it closes down again,
// and the real view comes up in the white. Nothing is ever drawn over the
// whole picture. The bore is lit only by what the two mouths let in, worked
// out in its own shader, and the kart's own finishes take the same share.

/** How long the eye takes to open to the dark, going in, and at least takes to close, in seconds. */
const OPEN_SECONDS = 0.6;
const CLOSE_SECONDS = 0.2;
/** How far in, going in, it has opened, in meters. */
const DARK_BY = 2;
/** How many times brighter than daylight's the dark's exposure is. */
const DARK_EXPOSURE = 14;
/** How far from the mouth the white starts to give way to the view, going out, and has gone, in meters. */
const CLEAR = { from: 8, to: 2.5 } as const;
/** The same for a view turned away from the mouth, which has nothing bright in it until it is out. */
const CLEAR_TURNED = { from: 2.5, to: 0.2 } as const;
/** The rail's height over the bore's axis, in meters: as high as the chase view stands over a kart on the bed. */
const RAIL_HEIGHT = 0.26;
/** How far in from an open end the white in it stands, in meters: at the very end, so no strip of wall past it shows. */
const CARD_IN = 0.02;
/** Daylight on the ground outside in scene units, at the exposure a race by day is drawn at (scene-look.ts). */
const DAYLIGHT = 0.5;
/** How much less of it there is at dusk, as drawn, chosen by eye: an eye opened to the dark makes it up. */
const DUSK = 0.5;
/** Light bounced about the whole bore, as a share of daylight, chosen by eye. */
const BOUNCED = 0.017;
/** Where the bore starts to go black to a camera outside, and is, in meters from the first section's edge: a meter before the last section it is shown ends. */
const DUSKY = { from: 1, to: PIPE_INSIDE.outside * PIPE_INSIDE.section - 1 } as const;
/** The inside is drawn for a camera outside only this near its mouth, in meters. */
const SEEN = 150;
/** How many frames it is drawn once made, wherever the camera is, so the first drive in waits for no shader. */
const WARM_FRAMES = 20;

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (value: number) => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};

/** The one section, moved along the pipe by its instance's number, the first of them its `uFirst`th. */
const SECTION_VS = /* glsl */ `
attribute vec3 vertex_position;
uniform float uFirst;
uniform mat4 matrix_model;
uniform mat4 matrix_viewProjection;
varying vec3 vAt;
void main(void) {
  // From the model's middle to the bore's axis, and to its place in the pipe.
  vAt = vertex_position + vec3(0.0, 0.01, ${glslFloat(PIPE_INSIDE.section)} * (uFirst + float(gl_InstanceID) + 0.5));
  gl_Position = matrix_viewProjection * matrix_model * vec4(vAt, 1.0);
}
`;

const PLACED_VS = /* glsl */ `
attribute vec3 vertex_position;
uniform mat4 matrix_model;
uniform mat4 matrix_viewProjection;
void main(void) {
  gl_Position = matrix_viewProjection * matrix_model * vec4(vertex_position, 1.0);
}
`;

// The sections' concrete, by its place in the bore (vAt: x across, y up from
// the axis, z along it, between its two ends, `uEnds`): every section a slightly
// different shade, a dark line and a damp band at each joint, the old water
// line, and silt on the bed. Each line and grain fades before it is thinner
// than a pixel, so far joints never shimmer.
const SECTION_PS = /* glsl */ `
#include "gammaPS"
#include "tonemappingPS"
varying vec3 vAt;
uniform vec2 uEnds;
uniform float uFromFirst;
uniform float uDark;
uniform float uDaylight;
uniform float uIn;
const float SECTION = ${glslFloat(PIPE_INSIDE.section)};
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
// Smooth noise that comes round again every \`around\` grains across.
float noise(vec2 p, float around) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 x = mod(vec2(i.x, i.x + 1.0), around);
  return mix(
    mix(hash(vec2(x.x, i.y)), hash(vec2(x.y, i.y)), f.x),
    mix(hash(vec2(x.x, i.y + 1.0)), hash(vec2(x.y, i.y + 1.0)), f.x), f.y);
}
// Daylight reaching the wall d meters in from an open mouth, as a share of
// what falls on the ground outside: F, how much of its view the mouth
// fills, is exact for a round pipe; the rest, light bounced from wall to
// wall, is chosen by eye.
float mouthLight(float d) {
  float x = max(d, 0.0) / ${glslFloat(PIPE_INSIDE.radius * 2)};
  float F = (x * x + 0.5) / sqrt(x * x + 1.0) - x;
  return F + 0.07 * exp(-max(d, 0.0) / 1.5) + 0.035 * exp(-max(d, 0.0) / 6.0);
}
// A line at each whole number of \`at\`, \`wide\` across; where that is less than a pixel, a pixel wide and as much fainter.
float line(float at, float wide) {
  float pixel = max(fwidth(at), 1.0e-5);
  float across = max(wide, pixel);
  return (1.0 - smoothstep(across * 0.5, across * 0.5 + pixel, abs(fract(at + 0.5) - 0.5))) * wide / across;
}
// Noise with \`around\` grains round the pipe, as long as they are wide, gone to its mean where they are under a pixel.
float grain(vec2 at, float around, float pixel) {
  float fine = around / ${glslFloat(PIPE_INSIDE.radius * 2 * Math.PI)};
  return mix(noise(at * fine, around), 0.5, smoothstep(0.35, 1.0, pixel * fine));
}
void main(void) {
  float along = vAt.z;
  bool bed = vAt.y < ${glslFloat(-PIPE_INSIDE.bed + 0.0015)};
  // Meters round the wall, or across the bed, and along it.
  vec2 at = bed ? vec2(vAt.x + 1.0, along + 90.0) : vec2(atan(vAt.x, -vAt.y) * ${glslFloat(PIPE_INSIDE.radius)} + 1.885, along);
  float pixel = length(fwidth(vAt));
  // Each section's seal lies in the first 15 mm of it.
  float joints = (along - 0.0075) / SECTION;
  float section = floor(joints);
  float tone = 0.36 * (0.88 + 0.24 * hash(vec2(section, 3.0)));
  tone *= 0.8 + 0.4 * grain(at + vec2(0.0, section * 7.0), 8.0, pixel);
  tone *= 0.84 + 0.32 * grain(at, 37.0, pixel);
  tone *= 0.8 + 0.4 * grain(at, 171.0, pixel);
  // Air holes left in the casting.
  tone *= 1.0 - 0.3 * smoothstep(0.88, 0.96, grain(at + 3.0, 290.0, pixel));
  // The first section's seal, at a headwall's ring, is mortared over: dark, it would show past the ring's corners.
  float joint = 0.85 * line(joints, 0.016 / SECTION) * step(0.5, joints - uEnds.x / SECTION);
  float damp = 0.22 * smoothstep(0.12, 0.0, abs(fract(joints + 0.5) - 0.5) * SECTION);
  if (bed) {
    // Silt over the floor, its joints faint through it, and a dark line down it where water has run.
    float off = (vAt.x - 0.1 * (noise(vec2(along * 0.6, 2.0), 1.0e4) - 0.5)) / 0.085;
    tone *= 1.12 * (1.0 - 0.34 * exp(-off * off)) * (1.0 - 0.4 * smoothstep(0.05, 0.0, ${glslFloat(PIPE_INSIDE.bedHalf)} - abs(vAt.x)));
    joint *= 0.5;
  } else {
    // Darker up to where water once stood, and again at its foot.
    tone *= 1.0 - 0.2 * smoothstep(0.03, 0.0, vAt.y + 0.36 + 0.03 * noise(vec2(along * 1.5, 9.0), 1.0e4))
      - 0.2 * smoothstep(0.04, 0.0, vAt.y + ${glslFloat(PIPE_INSIDE.bed)});
  }
  tone *= (1.0 - joint) * (1.0 - damp);
  float light = mouthLight(along - uEnds.x) + mouthLight(uEnds.y - along) + ${glslFloat(BOUNCED)};
  // To an eye opened to the dark the wall next to the white burns out with it, softly.
  float near = max(min(along - uEnds.x, uEnds.y - along) - ${glslFloat(CARD_IN)}, 0.0);
  light += uDark * (1.6 * exp(-near / 0.22) + 0.2 * exp(-near / 0.8));
  // To a camera outside the last section it is shown fades into the black that closes it.
  light *= mix(1.0 - smoothstep(${glslFloat(DUSKY.from)}, ${glslFloat(DUSKY.to)}, mix(uEnds.y - along, along - uEnds.x, uFromFirst)), 1.0, uIn);
  vec3 color = tone * vec3(1.0, 0.97, 0.91) * light * uDaylight;
  // So its dark gradients do not band.
  float dither = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  gl_FragColor = vec4(gammaCorrectOutput(toneMap(color)) + dither, 1.0);
}
`;

/** The white in the pipe's own mouth: how much of it is left. */
const MOUTH_PS = /* glsl */ `
uniform float uWhite;
void main(void) { gl_FragColor = vec4(1.0, 1.0, 1.0, uWhite); }
`;
/** Its far end, which nothing is seen past: white, but black to a camera outside. */
const END_PS = /* glsl */ `
uniform float uWhite;
void main(void) { gl_FragColor = vec4(vec3(uWhite), 1.0); }
`;

type SectionMesh = { indices: ArrayLike<number>; positions: ArrayLike<number> };

/** A section drawn plain, for a model that has not come or never does: the same round wall and flat bed, in the model's own places, without its seal. */
export function plainPipeSection(): SectionMesh {
  const { bed, radius, section } = PIPE_INSIDE;
  const sides = 50;
  const limit = Math.acos(bed / radius);
  const edge = Array.from({ length: sides + 1 }, (_, k) => {
    // Round the wall from one edge of the bed over the top to the other.
    const angle = limit + ((2 * Math.PI - 2 * limit) * k) / sides;
    return [Math.sin(angle) * radius, -Math.cos(angle) * radius - 0.01] as const;
  });
  const positions: number[] = [];
  const indices: number[] = [];
  // The bed closes the ring, from its last corner to its first.
  [...edge, edge[0]!].forEach(([x, y]) => positions.push(x, y, -section / 2, x, y, section / 2));
  for (let k = 0; k <= sides; k++) {
    const at = 2 * k;
    // Facing in.
    indices.push(at, at + 1, at + 3, at, at + 3, at + 2);
  }
  return { indices, positions };
}

/**
 * The shader text a kart's finish is tone mapped by while a pipe is open:
 * the engine's own chunk (`neutral`, with the race's grading), its exposure
 * taken times the kart's share of daylight. Nothing in the chunk is
 * replaced; null if it no longer reads the exposure as it did.
 */
export function kartToneMapping(neutral: string | undefined) {
  if (!neutral?.includes("getExposure()")) return null;
  return `uniform float uPipeLight[1];
float getPipeExposure() { return getExposure() * uPipeLight[0]; }
#define getExposure getPipeExposure
${neutral}
#undef getExposure
`;
}

/**
 * Lets the kart be drawn in a pipe's light: how much of daylight its finishes
 * are drawn in (0 to 1), written in place by the pipe's inside each frame,
 * since the kart's batches draw with copies of its finishes, which share the
 * array. The kart's for the whole race, whichever course's pipe it is in, so
 * it is made once, before the kart is first drawn.
 */
export function createKartPipeShare(device: pc.GraphicsDevice, kartFinishes: Iterable<pc.StandardMaterial>) {
  const share = new Float32Array([1]);
  const toneMapping = kartToneMapping(pc.ShaderChunks.get(device, pc.SHADERLANGUAGE_GLSL).get("tonemappingNeutralPS"));
  if (!toneMapping) {
    // Plain but whole: the kart is then drawn in the pipe as it is by day.
    console.error("The engine's tone mapping has changed: the kart is not lit by the pipe (kartToneMapping).");
    return share;
  }
  for (const finish of kartFinishes) {
    finish.shaderChunks.version = "2.20";
    finish.shaderChunks.glsl.set("tonemappingNeutralPS", toneMapping);
    finish.setParameter("uPipeLight[0]", share);
    finish.update();
  }
  return share;
}

/** A world's own mouth of the pipe, made with its back road. */
export type PipeMouth = {
  /** What is drawn across the inside, outside: hidden while the camera is in the pipe. */
  beyond: pc.Entity;
  /** Where the pipe lies in that world. */
  frame: PipeFrame;
  /** The bed's friction, and its and the walls' rolling friction. */
  friction: number;
  rollingFriction: number;
  /** What stands across the inside, outside: gone while a kart is in the pipe or at its mouth. */
  shell: pc.Entity;
  /** The name its bed goes by with that world's surfaces. */
  surface: string;
};

/**
 * The pipe's inside in the race. It is the race's own, made as its kart first
 * nears a back road, in a race whose two courses both have one; that road's
 * scene lays it in its own sliced build (`lay`). The race moves its light
 * each frame (`update`) and tells it where the kart is each step (`holdKart`)
 * and wherever it is set down (`setKart`).
 *
 * It outlasts the course the kart came in from: while that goes and the other
 * is built, it stands where it is, with nothing at its mouth (`leaveMouth`),
 * and is then turned end for end into the other's (`turn`), the kart, its
 * camera, and the same concrete about them with it.
 *
 * Whether the kart is in the pipe is kept here alone (`kartIn`): a state,
 * begun and ended at the mouth's ring or by a set-down, never read from a
 * place. The solids, the view's rail, and the light all follow it.
 */
export function createPipeInside(
  app: pc.AppBase,
  camera: pc.Entity,
  {
    daylight,
    dusk,
    kartShare,
  }: {
    /** Daylight's brightness as drawn, against a race by day: 1, or for a dimmer habitat, whose exposure is raised, that much less. */
    daylight: () => number;
    /** How far on the habitat's lamps are: 0 by day, 1 at dusk, when the bore is as dim as the ground about it to a camera outside. */
    dusk: () => number;
    /** The kart's share of daylight (createKartPipeShare), 1 again once this is gone. */
    kartShare: Float32Array;
  },
) {
  const device = app.graphicsDevice;
  const root = new pc.Entity("course-pipe");
  const solids = new pc.Entity("course-pipe-solids");
  app.root.addChild(root);
  root.addChild(solids);

  // Where it lies now, and the mouth there, if that course stands.
  let frame: PipeFrame | null = null;
  let mouth: PipeMouth | null = null;
  // What stands and is drawn across it outside there, while that course stands.
  let outside: Pick<PipeMouth, "beyond" | "shell"> | null = null;
  let sections: number = PIPE_INSIDE.sections;
  let end = pipeEnd(sections);
  // Its sections are drawn along a line of their own, numbered from `lowest`,
  // which keep their numbers, and so their look, for the whole race: seen
  // from the mouth it lies in from now they count up (1) or down (−1), and
  // those put on or taken off are at the end away from it.
  let lowest = 0;
  let way: 1 | -1 = 1;
  let joined: ReturnType<typeof createJoinedSolids> | null = null;
  let rail: CameraRailLine | null = null;

  const material = (name: string, vertexGLSL: string, fragmentGLSL: string) =>
    new pc.ShaderMaterial({ attributes: { vertex_position: pc.SEMANTIC_POSITION }, fragmentGLSL, uniqueName: `course-pipe-${name}`, vertexGLSL });
  const concrete = material("section", SECTION_VS, SECTION_PS);
  const white = material("mouth", PLACED_VS, MOUTH_PS);
  white.blendType = pc.BLEND_NORMAL;
  white.depthWrite = false;
  white.cull = pc.CULLFACE_NONE;
  const far = material("end", PLACED_VS, END_PS);
  far.cull = pc.CULLFACE_NONE;
  const materials = [concrete, white, far];
  const meshes: pc.Mesh[] = [];
  let section: pc.MeshInstance | null = null;
  let mouthCard: pc.Entity | null = null;
  let endCard: pc.Entity | null = null;
  const drawn = new pc.Entity("course-pipe-drawn");
  root.addChild(drawn);
  // Drawn before the rest of the course, so what it hides (looking home, the
  // whole village) fails the depth test and costs no shading.
  const first = new pc.Layer({ name: "course-pipe-first" });
  app.scene.layers.insert(first, 0);
  camera.camera!.layers = [first.id, ...camera.camera!.layers];

  const eye = new pc.Vec3();
  const looking = new pc.Vec3();
  const kart = new pc.Vec3();
  // Where the kart is in the pipe's frame, nowhere until it is told; and was a step before.
  const place = { x: 0, y: 0, z: Number.NaN };
  const before = { x: 0, y: 0, z: 0 };
  const { farClip } = camera.camera!;
  // How far the eye has opened: 0 in daylight, 1 in the dark.
  let open = 0;
  // Whether the kart is going out toward the mouth.
  let leaving = false;
  // Whether the kart was set down since the last frame.
  let cut = false;
  // Whether the kart is in the pipe; whether its solids stand for it, there or just before the mouth; and whether the camera came in with it.
  let kartIn = false;
  let kartAt = false;
  let cameraIn = false;
  let warm = WARM_FRAMES;

  const makeMesh = ({ indices, positions }: SectionMesh) => {
    const mesh = new pc.Mesh(device);
    mesh.setPositions(Array.from(positions));
    mesh.setIndices(Array.from(indices));
    mesh.update();
    meshes.push(mesh);
    return mesh;
  };
  const addDrawing = (name: string, mesh: pc.Mesh, finish: pc.Material, layer: number) => {
    const entity = new pc.Entity(name);
    const instance = new pc.MeshInstance(mesh, finish);
    instance.cull = false;
    entity.addComponent("render", { castShadows: false, layers: [layer], meshInstances: [instance], receiveShadows: false });
    drawn.addChild(entity);
    return { entity, instance };
  };
  /** Lays the inside's solids, all of them, for its present length: some forty boxes in three bodies. */
  const laySolids = () => {
    if (!frame || !mouth) return;
    const { friction, rollingFriction, surface } = mouth;
    joined?.destroy();
    // A body is made in the scene, so as if a kart were there.
    solids.enabled = true;
    joined = createJoinedSolids(app, solids);
    for (const { center, forward, halfExtents, kind, name: own, right, up } of pipeSolids(frame, sections)) {
      const drivable = kind === "drivable";
      const name = `course-${own}`;
      const stop = own.endsWith("-stop");
      joined.add({ center, forward, halfExtents, name, right, ...(drivable ? { surface } : {}), up }, drivable ? "bed" : stop ? "stop" : "wall", () => ({
        // No grip on the walls: a nose that rubs one is not caught by it and swung across the bore.
        friction: drivable ? friction : 0,
        group: drivable ? PHYSICS_GROUP.drivableSurface : PHYSICS_GROUP.solidObstacle,
        mask: drivable ? PHYSICS_MASK.drivableSurface : PHYSICS_MASK.solidObstacle,
        name,
        rollingFriction,
        tag: drivable ? "drivable-surface" : "obstacle",
      }));
    }
    solids.enabled = kartAt;
  };
  /** Shows as many sections as the camera may see, and the far end's card behind the last. */
  const showSections = () => {
    if (!section || !endCard) return;
    const count = cameraIn ? sections : PIPE_INSIDE.outside;
    const last = lowest + sections;
    const place = (number: number) => number * PIPE_INSIDE.section;
    section.instancingCount = count;
    concrete.setParameter("uFirst", way > 0 ? lowest : last - count);
    concrete.setParameter("uEnds", [place(lowest), place(last)]);
    concrete.setParameter("uFromFirst", way > 0 ? 1 : 0);
    mouthCard!.setLocalPosition(0, 0, way > 0 ? place(lowest) + CARD_IN : place(last) - CARD_IN);
    endCard.setLocalPosition(0, 0, way > 0 ? place(lowest + count) - CARD_IN : place(last - count) + CARD_IN);
  };
  /** Puts the sections' own line where the pipe lies now: on through its mouth's headwall, or the other way about. */
  const placeDrawn = () => {
    const { forward, right, up } = frame!;
    const { section: long, through } = PIPE_INSIDE;
    const at = fromPipe(frame!, 0, 0, way > 0 ? through - lowest * long : through + (lowest + sections) * long);
    const turn = new pc.Mat4();
    turn.data.set([way * right.x, way * right.y, way * right.z, 0, up.x, up.y, up.z, 0, way * forward.x, way * forward.y, way * forward.z, 0, 0, 0, 0, 1]);
    drawn.setPosition(at.x, at.y, at.z);
    drawn.setRotation(new pc.Quat().setFromMat4(turn));
  };
  const layRail = () => {
    const { forward, origin, right, up } = frame!;
    rail = { forward, height: RAIL_HEIGHT, length: end, origin, reach: PIPE_INSIDE.radius, right, taking: kartAt, up };
  };
  /** Takes the kart as in the pipe or not, at `place`: the inside's solids stand for it, or the shell's do. */
  const takeKart = (now: boolean) => {
    kartIn = now;
    const at = now || isBeforeMouth(place, kartAt);
    if (rail) rail.taking = at;
    if (at === kartAt) return;
    kartAt = at;
    if (joined) solids.enabled = at;
    if (outside) outside.shell.enabled = !at;
  };
  // Whether its model draws it.
  let modelled = false;
  // Whether nothing may be seen of its mouth yet.
  let covered = false;

  return {
    materials,
    /** Whether it is drawn by its model yet (`useModel`). */
    get modelled() {
      return modelled;
    },
    /** The rail its chase view rides (CameraRailLine), once it is laid. */
    get rail() {
      return rail;
    },
    /** Its frame, once it is laid. */
    get frame() {
      return frame;
    },
    /** How far in from the mouth it ends now, in meters. */
    get end() {
      return end;
    },
    /** Whether the camera is in it. */
    get cameraIn() {
      return cameraIn;
    },
    /**
     * The steps that lay it, for the first road's sliced build: its solids,
     * then its drawing, plain until its model comes (`useModel`).
     */
    lay(own: PipeMouth) {
      mouth = outside = own;
      frame = own.frame;
      layRail();
      placeDrawn();
      return [
        laySolids,
        () => {
          const drawing = addDrawing("course-pipe-sections", makeMesh(plainPipeSection()), concrete, first.id);
          section = drawing.instance;
          section.setInstancing(true as never);
          // Each card a disk of the bore's own width.
          const sides = 50;
          const disk = {
            indices: Array.from({ length: sides - 2 }, (_, k) => [0, k + 1, k + 2]).flat(),
            positions: Array.from({ length: sides }, (_, k) => [Math.sin((2 * Math.PI * k) / sides), Math.cos((2 * Math.PI * k) / sides), 0].map((v) => v * (PIPE_INSIDE.radius + 0.005))).flat(),
          };
          mouthCard = addDrawing("course-pipe-mouth-white", makeMesh(disk), white, pc.LAYERID_WORLD).entity;
          endCard = addDrawing("course-pipe-end-white", makeMesh(disk), far, first.id).entity;
          showSections();
        },
      ];
    },
    /** Draws it by its model, pipe-section, once its file has come. */
    useModel(model: SectionMesh) {
      if (!section) return;
      modelled = true;
      const plain = section.mesh;
      section.mesh = makeMesh(model);
      meshes.splice(meshes.indexOf(plain), 1);
      plain.destroy();
    },
    /**
     * Makes it so many sections long, at once: the solids laid again whole,
     * with no seam where it grew, its end and the stop before it moved out
     * with them, and its last sections drawn. For a load that runs late
     * while a kart drives toward the end.
     */
    setSections(count: number) {
      if (count === sections) return;
      // Those at its own mouth keep their numbers.
      if (way < 0) lowest -= count - sections;
      sections = count;
      end = pipeEnd(count);
      if (rail) rail.length = end;
      if (joined) laySolids();
      showSections();
    },
    /** How many sections long it is now. */
    get sections() {
      return sections;
    },
    /** The course at its mouth is going: it touches nothing there any more, and stands on alone. */
    leaveMouth() {
      outside = null;
    },
    /**
     * Whether its own mouth is covered: white, however near the kart is, for
     * nothing beyond it is to be seen yet.
     */
    cover(on: boolean) {
      covered = on;
    },
    /**
     * Lays it, with whatever is in it, in from another course's mouth: end
     * for end, so the one it was going toward is now its own. Returns the
     * move from the one course's coordinates to the other's, for the kart
     * and all else that goes with it; the rail its view rides is a new line.
     */
    turn(own: PipeMouth): RigidTurn {
      const move = turnPipe(frame!, own.frame, end);
      mouth = outside = own;
      frame = own.frame;
      way = way > 0 ? -1 : 1;
      leaving = !leaving;
      place.x = -place.x;
      place.z = fromOtherMouth(place.z, end);
      layRail();
      if (joined) laySolids();
      placeDrawn();
      showSections();
      own.shell.enabled = !kartAt;
      own.beyond.enabled = !cameraIn;
      return move;
    },
    /** Each step: where the kart has gone. Whether it is in the pipe. */
    holdKart(position: Vector3) {
      if (!frame) return false;
      Object.assign(before, place);
      toPipe(frame, position, place);
      takeKart(passesPipe(kartIn, before, place, end));
      return kartIn;
    },
    /**
     * The kart has been set down: in the pipe if that is in the bore, and
     * out of it anywhere else, at once; and the next frame's eye is as open
     * as it should be there. Whether it is in the pipe.
     */
    setKart(position: Vector3) {
      cut = true;
      if (!frame) return false;
      toPipe(frame, position, place);
      takeKart(isInBore(place, end));
      return kartIn;
    },
    /** How far in from the mouth the kart was at the last `holdKart` or `setKart`, in meters. */
    get kartDepth() {
      return place.z;
    },
    /**
     * One frame, once the camera and the kart are placed: lights the bore
     * and the kart, and shows what the camera may see. Returns how many
     * times daylight's exposure to draw the frame at.
     */
    update(seconds: number, kartPosition: pc.Vec3, velocity: pc.Vec3) {
      if (!frame || !section || !mouthCard || !endCard) return 1;
      toPipe(frame, camera.getPosition(), eye);
      toPipe(frame, kartPosition, kart);
      const { forward } = frame;
      // The camera is in it only with a kart that is in it or at its mouth, and then until it is out itself.
      const inside = (cameraIn || kartAt) && eye.z > 0 && eye.z < end && Math.hypot(eye.x, eye.y) < 0.9;
      if (inside !== cameraIn) {
        cameraIn = inside;
        if (outside) outside.beyond.enabled = !inside;
        showSections();
      }
      // Going in, the eye opens as fast as it can from the mouth, but only
      // once the kart is in: a kart backing toward the mouth sends its view
      // in first, and one stopped there is still in daylight. Going out, it
      // closes by place alone, so the view is clear by the time the kart
      // drives into it.
      const outward = -(velocity.x * forward.x + velocity.y * forward.y + velocity.z * forward.z);
      if (!inside) leaving = false;
      else if (Math.abs(outward) > 0.3) leaving = outward > 0;
      looking.copy(camera.forward);
      if (cut) leaving = inside && looking.x * forward.x + looking.y * forward.y + looking.z * forward.z < 0;
      const toMouth = smooth(0.5 - (looking.x * forward.x + looking.y * forward.y + looking.z * forward.z));
      const from = pc.math.lerp(CLEAR_TURNED.from, CLEAR.from, toMouth);
      const to = pc.math.lerp(CLEAR_TURNED.to, CLEAR.to, toMouth);
      const called = !inside ? 0 : covered ? 1 : clamp(leaving ? (eye.z - to) / (from - to) : kartIn ? eye.z / DARK_BY : 0);
      const step = seconds / (called > open ? OPEN_SECONDS : CLOSE_SECONDS);
      open = cut ? called : open + Math.min(step, Math.max(-step, called - open));
      cut = false;
      const dark = smooth(open);
      // The kart sees each mouth as a disk before or behind it, and the bore's own bounced light.
      const mouth = (away: number) => (away <= 0 ? 1 : 1 - away / Math.hypot(away, PIPE_INSIDE.radius));
      kartShare[0] = kartIn ? Math.min(1, mouth(kart.z) + mouth(end - kart.z) + BOUNCED * 1.3) : 1;

      warm = Math.max(0, warm - 1);
      drawn.enabled = warm > 0 || inside || (eye.z < 1 && eye.length() < SEEN);
      concrete.setParameter("uDark", dark);
      concrete.setParameter("uDaylight", DAYLIGHT * daylight() * pc.math.lerp(1 - DUSK * dusk(), 1, dark));
      white.setParameter("uWhite", dark);
      // The mouth's white shows only to a camera on its inner side.
      mouthCard.enabled = warm > 0 || (dark > 0.001 && eye.z > PIPE_INSIDE.through + CARD_IN);
      // The far end is always white, but black from outside, and the bore fades into it: both come up over the first meter in.
      const come = inside ? smooth(eye.z) : 0;
      far.setParameter("uWhite", come);
      concrete.setParameter("uIn", come);
      // While the mouth is wholly white nothing outside is seen, so nothing
      // past the pipe's farther end is drawn.
      camera.camera!.farClip = dark > 0.999 ? Math.max(eye.z, end - eye.z) + 2 : farClip;
      return DARK_EXPOSURE ** dark;
    },
    destroy() {
      if (camera.camera) {
        camera.camera.farClip = farClip;
        camera.camera.layers = camera.camera.layers.filter((id) => id !== first.id);
      }
      kartShare[0] = 1;
      joined?.destroy();
      joined = null;
      root.destroy();
      app.scene?.layers.remove(first);
      meshes.forEach((mesh) => mesh.destroy());
      materials.forEach((made) => made.destroy());
    },
  };
}

export type PipeInside = ReturnType<typeof createPipeInside>;
