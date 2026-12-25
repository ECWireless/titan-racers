import * as pc from "playcanvas";

import { getHabitatLight } from "../enclosure/habitat-light";
import { PHYSICS_GROUP, PHYSICS_MASK } from "../physics/collision-groups";
import { decodeImage } from "../render/decode-image";
import type { Steps } from "../runtime/frame-jobs";
import { projectCourseLighting } from "./build-course-lighting";
import { getClearingFloor, getClearingGround, getCourseClearingLane } from "./course-clearing";
import type { CourseDocument } from "./course-document";
import { courseLampLux } from "./course-lamps";
import {
  COURSE_ORCHARD_SHADE_SIZE,
  COURSE_ORCHARD_TRUNK,
  getCourseOrchard,
  getCourseOrchardTrunks,
} from "./course-orchard";
import { createLeafTexture } from "./course-trees";
import appleColour from "./tree-textures/apple-tree-colour.jpg";
import appleShape from "./tree-textures/apple-tree-shape.png";

/** The orchard's trunk solids (course-orchard.ts, whose spacing allows for them). */
export { COURSE_ORCHARD_TRUNK };

/** The few Ammo calls the trunks make. */
type AmmoVector3 = object;
type AmmoQuaternion = { normalize(): void };
type AmmoTransform = {
  setIdentity(): void;
  setOrigin(origin: AmmoVector3): void;
  setRotation(rotation: AmmoQuaternion): void;
};
type AmmoApi = {
  btCylinderShape: new (halfExtents: AmmoVector3) => object;
  btQuaternion: new (x: number, y: number, z: number, w: number) => AmmoQuaternion & {
    setValue(x: number, y: number, z: number, w: number): void;
  };
  btTransform: new () => AmmoTransform;
  btVector3: new (x: number, y: number, z: number) => AmmoVector3 & {
    setValue(x: number, y: number, z: number): void;
  };
  destroy(allocation: object): void;
};
type AmmoCompoundShape = { addChildShape(transform: AmmoTransform, shape: object): void };

/** The baked apple tree: its colour, and its shape (normal x, y; coverage). */
export type CourseOrchardImages = { colour: HTMLImageElement; shape: HTMLImageElement };

let loading: Promise<CourseOrchardImages | null> | undefined;

/**
 * Decodes the apple tree's images once per page. Resolves null if they fail,
 * and an orchard then stands without its trees; the next call retries.
 */
export function loadCourseOrchardImages() {
  loading ??= Promise.all([decodeImage(appleColour.src), decodeImage(appleShape.src)]).then(
    ([colour, shape]): CourseOrchardImages => ({ colour, shape }),
    (error: unknown) => {
      console.error("Unable to load the orchard's tree", error);
      loading = undefined;
      return null;
    },
  );
  return loading;
}

// A card's normal, rebuilt from the shape image's normal x and y about the
// card: its right (the image's u), the world's up, and its face toward the
// viewer, from either side. A mirrored card (colour alpha 0) shows the
// image flipped, so its normals' x turns too. The normal map is set only to
// give the shader the shape image and its UVs.
const CARD_NORMAL = `
void getNormal() {
    vec2 slope = texture2DBias({STD_NORMAL_TEXTURE_NAME}, {STD_NORMAL_TEXTURE_UV}, textureBias).rg * 2.0 - 1.0;
    slope.x *= vVertexColor.a > 0.5 ? 1.0 : -1.0;
    vec3 front = dVertexNormalW;
    vec3 right = normalize(cross(front, vec3(0.0, 1.0, 0.0)));
    vec3 facing = gl_FrontFacing ? front : -front;
    float toward = sqrt(max(0.0, 1.0 - dot(slope, slope)));
    dNormalW = normalize(right * slope.x + vec3(0.0, 1.0, 0.0) * slope.y + facing * toward);
}
`;

// A card turned edge-on to the viewer fades out, rather than drawing as a
// dark streak up the tree; the other two, at least 60° from it, carry the
// crown. Turned is measured level, so a crown seen from above keeps all three.
const CARD_OPACITY = `
uniform float material_opacity;
uniform float material_alphaDitherScale;
void getOpacity() {
    dAlpha = material_opacity
        * texture2DBias({STD_OPACITY_TEXTURE_NAME}, {STD_OPACITY_TEXTURE_UV}, textureBias).{STD_OPACITY_TEXTURE_CHANNEL};
#ifdef LIT_NEEDS_NORMAL
    vec2 level = dViewDirW.xz;
    float facing = abs(dot(normalize(dVertexNormalW.xz), level)) / max(length(level), 1e-4);
    dAlpha *= smoothstep(0.12, 0.45, facing);
#endif
}
`;

// Light through the leaves, which a card's own lighting cannot give: looking
// toward the sun through a crown, its leaves glow warm yellow-green, most
// near the sun's line, and a crown's shaded side passes some of the sun
// through; nowhere is a crown darker than the habitat's fill would leave a
// leaf. Bark and apples are told from leaves by their colour, red against
// green, and pass no light.
const CARD_COMBINE = `
uniform vec3 courseOrchardToSun;
uniform vec3 courseOrchardSun;
uniform vec3 courseOrchardFill;
vec3 combineColor(vec3 albedo, vec3 sheenSpecularity, float clearcoatSpecularity) {
    vec3 ret = albedo * dDiffuseLight;
#ifdef LIT_SPECULAR
    ret += dSpecularLight;
#endif
#ifdef LIT_REFLECTIONS
    ret += dReflection.rgb * dReflection.a;
#endif
    float leaf = clamp((albedo.g - albedo.r) / max(albedo.g, 1e-4) * 4.0, 0.0, 1.0);
    float behind = max(0.0, -dot(dNormalW, courseOrchardToSun));
    float toward = max(0.0, -dot(dViewDirW, courseOrchardToSun));
    float through = 0.35 * behind + 0.5 * pow(toward, 3.0);
    ret += leaf * through * albedo * vec3(1.1, 1.05, 0.55) * courseOrchardSun;
    return max(ret, albedo * courseOrchardFill * mix(0.35, 0.65, leaf));
}
`;

/** What an orchard's cards are drawn in, given the baked apple tree's two images. */
export function createOrchardCardFinish(document: CourseDocument, colour: pc.Texture, shape: pc.Texture) {
  const material = new pc.StandardMaterial();
  material.diffuseMap = colour;
  // Colours carry each tree's tint and its crown's shade.
  material.diffuseVertexColor = true;
  material.normalMap = shape;
  material.opacityMap = shape;
  material.opacityMapChannel = "b";
  // A low cut keeps far crowns, their leaves sub-pixel, as full as near
  // ones; alpha to coverage softens every edge.
  material.alphaTest = 0.35;
  material.alphaToCoverage = true;
  material.cull = pc.CULLFACE_NONE;
  material.useMetalness = true;
  material.metalness = 0;
  material.gloss = 0.25;
  material.shaderChunks.version = "2.20";
  material.shaderChunks.glsl.set("normalMapPS", CARD_NORMAL);
  material.shaderChunks.glsl.set("combinePS", CARD_COMBINE);
  material.shaderChunks.glsl.set("opacityPS", CARD_OPACITY);
  // The sun as the course's light draws it, and the fill as its
  // environment does, brightened as eyes adapt.
  const sun = projectCourseLighting(document).directionalLights[0];
  const toSun = new pc.Vec3(0, 1, 0);
  if (sun) {
    new pc.Quat().setFromEulerAngles(sun.rotation.x, sun.rotation.y, sun.rotation.z).transformVector(toSun, toSun);
  }
  const habitat = getHabitatLight(document.enclosure, courseLampLux(document));
  material.setParameter("courseOrchardToSun", [toSun.x, toSun.y, toSun.z]);
  material.setParameter("courseOrchardSun", sun
    ? [sun.color.r * sun.intensity, sun.color.g * sun.intensity, sun.color.b * sun.intensity]
    : [0, 0, 0]);
  material.setParameter("courseOrchardFill",
    [habitat.fill.r, habitat.fill.g, habitat.fill.b].map((value) => value * habitat.adaptation));
  material.update();
  return material;
}

/** Lays an orchard's shade on its grass: its crowns keep sky and sun off the grass beneath them. */
export function shadeOrchardGrass(grass: pc.StandardMaterial, shade: pc.Texture) {
  grass.aoMap = shade;
  grass.aoMapUv = 1;
  grass.aoMapChannel = "r";
  // Typed as a number, read as a flag.
  (grass as unknown as { occludeDirect: boolean }).occludeDirect = true;
  grass.update();
}

/**
 * A village's orchard for a race: its trees as one mesh of cards, and its
 * shade on the orchard grass, and its trunks inside the fence, which stop a
 * kart as the course's own trees do. Without its images it has no trees:
 * no cards, shade, or trunks a kart could hit unseen. Nothing is built
 * until `grow`, which a race calls after its first frame, behind its
 * loading screen, a step or more a call; it returns true once the orchard
 * stands. Null for a course without one.
 */
export function addCourseOrchard(
  app: pc.AppBase,
  document: CourseDocument,
  { grass, images }: { grass: pc.StandardMaterial; images: CourseOrchardImages | null },
) {
  if (!getCourseClearingLane(document.enclosure)) return null;
  const device = app.graphicsDevice;
  const root = new pc.Entity("course-orchard");
  const textures: pc.Texture[] = [];
  const materials: pc.Material[] = [];
  const ammo = (globalThis as typeof globalThis & { Ammo?: AmmoApi }).Ammo;
  let trunk: object | null = null;
  // Its trees, shade, and cards, ready if home worked them out ahead;
  // found in its first step, so a race behind a loading screen looks after
  // its first frame.
  let orchard: ReturnType<typeof getCourseOrchard>;
  // The grass takes its shade image from the start, blank until it grows,
  // so its material compiles once.
  const size = COURSE_ORCHARD_SHADE_SIZE;
  const shade = images
    ? new pc.Texture(device, {
        addressU: pc.ADDRESS_CLAMP_TO_EDGE,
        addressV: pc.ADDRESS_CLAMP_TO_EDGE,
        format: pc.PIXELFORMAT_R8,
        height: size,
        levels: [new Uint8Array(size * size).fill(255)],
        magFilter: pc.FILTER_LINEAR,
        minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR,
        mipmaps: true,
        name: "course-orchard-shade",
        width: size,
      })
    : null;
  if (shade) {
    textures.push(shade);
    shadeOrchardGrass(grass, shade);
  }
  const texture = (name: string, image: HTMLImageElement, format: number) => {
    const result = createLeafTexture(device, name, image, format);
    textures.push(result);
    return result;
  };
  let cardFinish: pc.StandardMaterial | null = null;
  let shape: pc.Texture | null = null;
  const steps = [
    () => {
      orchard = getCourseOrchard(document.enclosure, document.objects);
      orchard.trees();
      app.root.addChild(root);
    },
    () => {
      if (!shade) return;
      (shade.lock() as Uint8Array).set(orchard.shade());
      shade.unlock();
    },
    () => {
      if (images) shape = texture("course-orchard-shape", images.shape, pc.PIXELFORMAT_RGBA8);
    },
    () => {
      if (!images || !shape) return;
      const colour = texture("course-orchard-colour", images.colour, pc.PIXELFORMAT_SRGBA8);
      const material = createOrchardCardFinish(document, colour, shape);
      materials.push(material);
      cardFinish = material;
    },
    () => {
      if (!cardFinish) return;
      const cards = orchard.cards();
      const mesh = new pc.Mesh(device);
      mesh.setPositions(cards.positions);
      mesh.setNormals(cards.normals);
      mesh.setUvs(0, cards.uvs);
      mesh.setColors(cards.colors);
      mesh.setIndices(cards.indices);
      mesh.update();
      const entity = new pc.Entity("course-orchard-trees");
      // Cards cast no shadows, the grass carrying their shade, and take
      // none: a crown's own shade is baked in.
      entity.addComponent("render", {
        castShadows: false,
        meshInstances: [new pc.MeshInstance(mesh, cardFinish)],
        receiveShadows: false,
      });
      root.addChild(entity);
    },
    () => {
      // One static body for every trunk inside the fence, its children all
      // one cylinder, upright on the floor. Named as the course's trees are,
      // so a hit sounds as wood, and untagged, so the camera looks past.
      if (!images || !ammo || !app.systems.rigidbody) return;
      // Upright on the floor's up, standing on the ground (the cards' own).
      const { up } = getClearingFloor(document.enclosure);
      const { ground: floor } = getClearingGround(document.enclosure);
      const { height, radius } = COURSE_ORCHARD_TRUNK;
      const entity = new pc.Entity("course-tree-collider-orchard");
      entity.addComponent("collision", { type: "compound" });
      entity.addComponent("rigidbody", {
        friction: 0.6,
        group: PHYSICS_GROUP.solidObstacle,
        mask: PHYSICS_MASK.solidObstacle,
        restitution: 0,
        type: pc.BODYTYPE_STATIC,
      });
      root.addChild(entity);
      // The compound is filled once its body is in the world: the engine
      // makes it afresh until then.
      const compound = entity.collision!.shape as unknown as AmmoCompoundShape;
      const half = new ammo.btVector3(radius, height / 2, radius);
      trunk = new ammo.btCylinderShape(half);
      ammo.destroy(half);
      const transform = new ammo.btTransform();
      const origin = new ammo.btVector3(0, 0, 0);
      const rotation = new ammo.btQuaternion(0, 0, 0, 1);
      for (const tree of getCourseOrchardTrunks(orchard.trees())) {
        const base = floor(tree.a, tree.s);
        const u = up(tree.a, tree.s);
        transform.setIdentity();
        origin.setValue(base.x + (u.x * height) / 2, base.y + (u.y * height) / 2, base.z + (u.z * height) / 2);
        transform.setOrigin(origin);
        // The turn from straight up to the floor's up.
        rotation.setValue(u.z, 0, -u.x, 1 + u.y);
        rotation.normalize();
        transform.setRotation(rotation);
        compound.addChildShape(transform, trunk);
      }
      [transform, origin, rotation].forEach((allocation) => ammo.destroy(allocation));
      // Its bounds grew with its children.
      const world = app.systems.rigidbody.dynamicsWorld as unknown as { updateSingleAabb?(body: unknown): void };
      world.updateSingleAabb?.(entity.rigidbody!.body);
    },
  ];
  let step = 0;
  return {
    /**
     * Builds the orchard's next step, and more while `budgetMs` lasts;
     * true once it stands.
     */
    grow(budgetMs = Infinity) {
      const start = performance.now();
      do {
        if (step < steps.length) steps[step++]!();
      } while (step < steps.length && performance.now() - start < budgetMs);
      return step >= steps.length;
    },
    /** The same, to its end, a step at a time. */
    *growSteps(): Steps {
      while (step < steps.length) {
        yield `orchard ${step + 1}`;
        steps[step++]!();
      }
    },
    destroy() {
      root.destroy();
      materials.forEach((material) => material.destroy());
      textures.forEach((texture) => texture.destroy());
      // The compound goes with its entity; the cylinder it shares is ours.
      if (trunk) ammo?.destroy(trunk);
    },
  };
}
