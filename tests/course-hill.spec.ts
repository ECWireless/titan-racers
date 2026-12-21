import { expect, test } from "@playwright/test";

import { getBackRoad } from "../src/game/course/course-back-road";
import longeronCrossing from "../src/game/course/longeron-crossing.v16.json";
import { getCourseLand } from "../src/game/enclosure/course-hill";
import { COURSE_SITES } from "../src/game/enclosure/course-sites";
import {
  glslFloat,
  HABITAT_COURSE_GLSL,
  HABITAT_LAND_GLSL,
  HABITAT_PATTERN_GLSL,
} from "../src/game/enclosure/habitat-glsl";
import { getEnclosureFrame } from "../src/game/enclosure/island-three";
import type { CourseDocument } from "../src/game/course/course-document";

// The CPU's copy of the land's hills (course-hill.ts, habitat-land.ts) is
// held to the shader that draws them: the land's own GLSL, compiled as the
// race compiles it, with the course's flattening (coursesKeep) and the
// uniforms the race gives it, evaluated in a browser at points along the
// back road and across the land around both courses of the valley.

const course = longeronCrossing as unknown as CourseDocument;
const road = getBackRoad(course)!;
const land = getCourseLand(course);
const { definition } = getEnclosureFrame(course.enclosure);
const spacing = 360 / definition.valleyCount;
const valleyCentre = land.place.valley * spacing;

/** The shader's height at each q, in millimetres. */
async function shaderHeights(page: import("@playwright/test").Page, points: Array<[number, number]>) {
  const fragment = /* glsl */ `
precision highp float;
#define RADIUS ${glslFloat(definition.radius)}
#define HALF_LENGTH ${glslFloat(definition.length / 2)}
#define VALLEY_SPACING ${glslFloat(spacing)}
#define OTHER_COURSE
${HABITAT_PATTERN_GLSL}
${HABITAT_LAND_GLSL}
${HABITAT_COURSE_GLSL}
uniform vec2 uPoints[${points.length}];
void main(void) {
  int index = int(floor(gl_FragCoord.x));
  vec2 q = vec2(0.0);
  for (int i = 0; i < ${points.length}; i++) if (i == index) q = uPoints[i];
  float azimuth = ${glslFloat(valleyCentre)} + degrees(q.y / RADIUS);
  float height = hillHeight(q, ${glslFloat(land.seed)}, coursesKeep(q.x, azimuth));
  float mm = floor(height * 1000.0 + 0.5);
  gl_FragColor = vec4(mod(mm, 256.0), mod(floor(mm / 256.0), 256.0), floor(mm / 65536.0), 255.0) / 255.0;
}`;
  return page.evaluate(
    ({ clearing, fragment, otherSpan, points }) => {
      const canvas = document.createElement("canvas");
      canvas.width = points.length;
      canvas.height = 1;
      const gl = canvas.getContext("webgl")!;
      const shader = (type: number, source: string) => {
        const compiled = gl.createShader(type)!;
        gl.shaderSource(compiled, source);
        gl.compileShader(compiled);
        if (!gl.getShaderParameter(compiled, gl.COMPILE_STATUS)) {
          throw new Error(gl.getShaderInfoLog(compiled) ?? "compile failed");
        }
        return compiled;
      };
      const program = gl.createProgram()!;
      gl.attachShader(program, shader(gl.VERTEX_SHADER, "attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }"));
      gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment));
      gl.linkProgram(program);
      gl.useProgram(program);
      gl.uniform2fv(gl.getUniformLocation(program, "uPoints"), points.flat());
      gl.uniform2fv(gl.getUniformLocation(program, "uClearing"), clearing);
      gl.uniform2fv(gl.getUniformLocation(program, "uOtherSpan"), otherSpan);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const pixels = new Uint8Array(points.length * 4);
      gl.readPixels(0, 0, points.length, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return Array.from({ length: points.length }, (_, i) => pixels[i * 4]! + 256 * pixels[i * 4 + 1]! + 65_536 * pixels[i * 4 + 2]!);
    },
    {
      clearing: [course.enclosure.placement.axial, course.enclosure.placement.azimuth],
      fragment,
      otherSpan: land.otherSpan!,
      points,
    },
  );
}

test("holds the CPU's copy of the land's hills equal to the shader's along the back road", async ({ page }) => {
  expect(land.otherSpan).not.toBeNull();
  // Twenty points along the lane, and the band's edges either side.
  const roadPoints: Array<[number, number]> = [];
  for (let k = 0; k < 20; k++) {
    for (const t of [0, -15, 15]) {
      const c = road.clearingAt(k * 41, t);
      roadPoints.push(land.at(c.a, c.s));
    }
  }
  // And the land around both courses and along the vale between them,
  // where the courses' flattening bites.
  const [sx, sy] = land.otherSpan!;
  for (let k = 0; k <= 12; k++) {
    roadPoints.push([land.place.axial + (sx * k) / 12 + 300, land.place.across + (sy * k) / 12 - 200]);
  }
  const drawn = await shaderHeights(page, roadPoints);
  const copied = roadPoints.map(([x, y]) => land.height(x, y));
  // The hills reach tens of metres along the road: they are measured, not
  // flattened away, so the comparison means something.
  expect(Math.max(...copied)).toBeGreaterThan(30);
  copied.forEach((height, index) => {
    // Half a millimetre for the shader's rounding to whole millimetres, and
    // a little for its 32-bit arithmetic, which the copy follows step by
    // step in its noise (habitat-land.ts). A GPU that fuses its multiplies
    // and adds rounds the noise's hash differently, by up to some
    // centimetres on the crest: this test runs on one GPU only.
    expect(Math.abs(height * 1000 - drawn[index]!), `point ${index} at q ${roadPoints[index]!.join(", ")}`).toBeLessThan(3);
  });
});

test("keeps the land's hills for the course site the race draws", () => {
  // The race draws the land around the course's own enclosure, which the
  // course's site pins (course-sites.ts): the copy reads the same.
  const site = COURSE_SITES.find((candidate) => candidate.courseId === course.courseId)!;
  expect(getCourseLand(site).otherSpan).toEqual(land.otherSpan);
  expect(getCourseLand(site).height(12_356, -400)).toBeCloseTo(land.height(12_356, -400), 9);
});
