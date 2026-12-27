import * as pc from "playcanvas";

import type { ShaderLinks } from "./shader-links";

/** Whether a mesh casts a shadow, or does nothing but cast. */
export type Casts = boolean | "only";

type ShaderParams = Parameters<pc.MeshInstance["getShaderInstance"]>[3];
type EngineCamera = { shaderParams: ShaderParams };
type SunParts = { castShadows: boolean; getRenderData(camera: EngineCamera, face: number): { shadowCamera: EngineCamera } };
type LayerParts = { getLightHash(clustered: boolean): number; splitLights: SunParts[][] };
type ViewFormats = { viewBindGroupFormat: pc.BindGroupFormat; viewUniformFormat: pc.UniformBufferFormat };
type RendererParts = ViewFormats & { shadowRenderer: ViewFormats & { getShadowPass(light: SunParts): number } };

/**
 * Asks, for the race's camera and in the light there is now, for the shader a
 * mesh is drawn with, and the one it casts with, just as the engine's
 * renderer does before it draws one (forward-renderer.js, shadow-renderer.js)
 * and with nothing drawn. Each is made at once, and linked when its turn
 * comes (ShaderLinks' `ahead`), or, with no `links`, as the engine links
 * any: begun at once and waited for only if it is drawn before it is done.
 * Gives them.
 */
export function askForShaders(app: pc.AppBase, links: Pick<ShaderLinks, "ahead"> | null, camera: pc.Entity, instance: pc.MeshInstance, casts: Casts = false) {
  const asked: pc.Shader[] = [];
  const make = (shader: () => pc.Shader) => (links ? links.ahead(shader) : shader());
  // One in no scene has none, and the engine's debug build (`pnpm dev`) reads its name.
  instance.node ??= new pc.GraphNode();
  const { scene } = app;
  const layer = scene.layers.getLayerById(pc.LAYERID_WORLD) as unknown as LayerParts;
  const renderer = (app as unknown as { renderer: RendererParts }).renderer;
  const seenBy = (camera.camera as unknown as { camera: EngineCamera }).camera;
  if (casts !== "only") {
    const lights = layer.getLightHash(scene.clusteredLightingEnabled);
    asked.push(make(() => instance.getShaderInstance(pc.SHADER_FORWARD, lights, scene, seenBy.shaderParams, renderer.viewUniformFormat, renderer.viewBindGroupFormat, layer.splitLights).shader!));
  }
  const sun = casts && layer.splitLights[pc.LIGHTTYPE_DIRECTIONAL]?.find((light) => light.castShadows);
  if (!sun) return asked;
  const { shadowRenderer } = renderer;
  const { shaderParams } = sun.getRenderData(seenBy, 0).shadowCamera;
  asked.push(make(() => instance.getShaderInstance(shadowRenderer.getShadowPass(sun), 0, scene, shaderParams, shadowRenderer.viewUniformFormat, shadowRenderer.viewBindGroupFormat).shader!));
  return asked;
}
