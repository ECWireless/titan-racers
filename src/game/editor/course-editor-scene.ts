import * as pc from "playcanvas";

import { buildCourseLighting } from "../course/build-course-lighting";
import { addCourseLamps } from "../course/course-lamps";
import {
  addCourseTrees,
  createCourseTreeMaterials,
  type CourseTreeMaterials,
} from "../course/course-trees";
import { KIT_OVERHEAD } from "../course/course-building-kit";
import { createRenderOnlyApplication } from "../render/render-only-application";
import { applySceneLook, applyShadowPolicy } from "../render/scene-look";
import {
  addCourseVisual,
  buildRoughCourse,
  createCourseArcMesh,
  createCourseElbowMesh,
  type CourseObjectMesh,
  type CourseObjectProjection,
  type RoughCourseMaterials,
} from "../course/build-rough-course";
import {
  type CourseArc,
  getCourseArcCollisionBoxes,
  getCourseArcMidpoint,
} from "../course/course-arc";
import {
  type CourseDocument,
  isCourseRoundCylinder,
  isDrawnByCourseKit,
} from "../course/course-document";
import { isCourseHedge } from "../course/course-hedge-geometry";
import { getCourseElbowCollisionCylinders } from "../course/course-kits";
import { areCourseModelMeshesLoaded, loadCourseModelMeshes } from "../course/course-model-meshes";
import { createCourseSurfaceMaterials } from "../course/course-surface-materials";
import { loadCourseKitImages, type CourseSurfaceImages } from "../course/course-surface-textures";
import { COURSE_EDITOR_CAMERA_NEAR_CLIP } from "../course/course-visual-policy";
import {
  type CourseEditorGeometry,
  type CourseEditorSelection,
  type CourseEditorSelections,
  getCourseEditorTransformRule,
  getSelectionGeometry,
  updateObjectSelectionPositions,
  updateSelectionGeometry,
} from "./course-editor-document";
import { collectObjectPositionUpdates } from "./course-editor-runtime-transform";
import {
  createEditorTransformGizmos,
  EditorOrbitCamera,
  EditorSelectionRegistry,
  resolveScreenRelativeEditorTranslation,
  type EditorTransformTool,
} from "./editor-viewport";
import type {
  EditorControllerCameraInput,
  EditorControllerDirection,
} from "./editor-controller-viewport";

export type CourseEditorTool = EditorTransformTool;

type CourseEditorSceneOptions = {
  onCameraChange: () => void;
  onDocumentChange: (label: string, document: CourseDocument) => void;
  onSelectionChange: (
    selection: CourseEditorSelection,
    additive: boolean,
  ) => void;
};

type PointerState = {
  button: number;
  currentX: number;
  currentY: number;
  gestureConsumed: boolean;
  moved: boolean;
  pointerType: string;
  previousX: number;
  previousY: number;
  startX: number;
  startY: number;
};

const POINTER_MOVE_THRESHOLD = 5;

export class CourseEditorScene {
  private readonly app: pc.AppBase;
  private readonly camera: pc.Entity;
  private readonly releaseSceneLook: () => void;
  private readonly collisionMaterial = createMaterial(
    new pc.Color(1, 0.38, 0.04),
    0.92,
    true,
    1,
  );
  private readonly checkpointMaterial = createMaterial(
    new pc.Color(0.2, 0.65, 1),
    0.16,
  );
  private readonly gizmoLayer: pc.Layer;
  private readonly materials: RoughCourseMaterials;
  private readonly courseSurfaces: ReturnType<typeof createCourseSurfaceMaterials>;
  private readonly picker: pc.Picker;
  private readonly pointers = new Map<number, PointerState>();
  private readonly resizeObserver: ResizeObserver;
  private readonly rotateGizmo: pc.RotateGizmo;
  private readonly scaleGizmo: pc.ScaleGizmo;
  private readonly selectionMaterial = createMaterial(
    new pc.Color(0.1, 0.82, 0.98),
    0.9,
    true,
  );
  private readonly startMaterial = createMaterial(
    new pc.Color(1, 0.78, 0.18),
    0.45,
  );
  private readonly selectionByNode =
    new EditorSelectionRegistry<CourseEditorSelection>();
  private readonly translateGizmo: pc.TranslateGizmo;
  private activeDocumentRoot: pc.Entity | null = null;
  private activeTransformDocument: CourseDocument | null = null;
  private canvas: HTMLCanvasElement;
  private collisionVisible = false;
  private roofsHidden = false;
  private destroyed = false;
  private currentDocument: CourseDocument;
  private documentEntities = new Map<string, pc.Entity>();
  private readonly editorCamera = new EditorOrbitCamera({
    distance: 34,
    maximumDistance: 90,
    minimumDistance: 8,
    pitch: 62,
    yaw: 42,
  });
  private lastTouchDistance: number | null = null;
  private lastTouchMidpoint: { x: number; y: number } | null = null;
  private options: CourseEditorSceneOptions;
  private pointerCleanup: (() => void) | null = null;
  private lampCleanup: (() => void) | null = null;
  private treeMaterials: CourseTreeMaterials;
  private trees: ReturnType<typeof addCourseTrees> | null = null;
  private loadingModelMeshes = false;
  // Unseen plates that pick each sign between its letters.
  private pickPlates: pc.Entity[] = [];
  private selections: CourseEditorSelections;
  private selectionEntities: pc.Entity[] = [];
  private tool: CourseEditorTool = "translate";

  constructor(
    canvas: HTMLCanvasElement,
    document: CourseDocument,
    selections: CourseEditorSelections,
    options: CourseEditorSceneOptions,
  ) {
    this.canvas = canvas;
    this.currentDocument = document;
    this.selections = selections;
    this.options = options;
    // Editors draw only; a kart test drive races in its own application.
    this.app = createRenderOnlyApplication(canvas, { alpha: false, antialias: true });
    this.app.setCanvasResolution(pc.RESOLUTION_AUTO);
    this.app.setCanvasFillMode(pc.FILLMODE_NONE);

    this.camera = new pc.Entity("course-editor-camera");
    this.camera.addComponent("camera", {
      clearColor: new pc.Color(0.025, 0.03, 0.035),
      farClip: 500,
      nearClip: COURSE_EDITOR_CAMERA_NEAR_CLIP,
    });
    this.app.root.addChild(this.camera);

    this.courseSurfaces = createCourseSurfaceMaterials(this.app.graphicsDevice);
    this.materials = this.courseSurfaces.materials;
    // Trees stand bare until the leaf sprays load with the scans.
    this.treeMaterials = createCourseTreeMaterials(this.app.graphicsDevice, null);
    this.gizmoLayer = pc.Gizmo.createLayer(this.app, "Course Editor Gizmos");
    const cameraComponent = this.camera.camera;
    if (!cameraComponent) {
      throw new Error("Course editor camera is unavailable.");
    }
    this.releaseSceneLook = applySceneLook(this.app, cameraComponent);

    const gizmos = createEditorTransformGizmos(
      cameraComponent,
      this.gizmoLayer,
      {
        onTransformEnd: () => this.commitRuntimeTransform(),
        onTransformStart: () => {
          this.activeTransformDocument = this.currentDocument;
        },
      },
    );
    this.translateGizmo = gizmos.translate;
    this.rotateGizmo = gizmos.rotate;
    this.scaleGizmo = gizmos.scale;
    this.collisionMaterial.depthTest = false;
    this.collisionMaterial.update();

    this.picker = new pc.Picker(this.app, 1, 1);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement ?? canvas);
    this.attachPointerControls();
    this.rebuildDocument();
    this.frameSelection();
    this.app.start();
    this.resize();
  }

  destroy() {
    this.destroyed = true;
    this.resizeObserver.disconnect();
    this.pointerCleanup?.();
    this.pointerCleanup = null;
    this.lampCleanup?.();
    this.lampCleanup = null;
    this.trees?.destroy();
    this.trees = null;
    this.treeMaterials.destroy();
    this.translateGizmo.destroy();
    this.rotateGizmo.destroy();
    this.scaleGizmo.destroy();
    this.picker.destroy();
    this.courseSurfaces.destroy();
    this.checkpointMaterial.destroy();
    this.collisionMaterial.destroy();
    this.selectionMaterial.destroy();
    this.startMaterial.destroy();
    this.releaseSceneLook();
    this.app.destroy();
  }

  frameSelection() {
    const geometries = this.selections
      .map((selection) => getSelectionGeometry(this.currentDocument, selection))
      .filter((geometry): geometry is CourseEditorGeometry => Boolean(geometry));
    if (geometries.length === 0) {
      return;
    }

    this.editorCamera.pivot.set(
      geometries.reduce((sum, geometry) => sum + geometry.position.x, 0) /
        geometries.length,
      geometries.reduce((sum, geometry) => sum + geometry.position.y, 0) /
        geometries.length,
      geometries.reduce((sum, geometry) => sum + geometry.position.z, 0) /
        geometries.length,
    );
    this.updateCamera();
  }

  applyControllerCamera(
    input: EditorControllerCameraInput,
    deltaSeconds: number,
  ) {
    if (
      this.editorCamera.applyControllerInput(input, deltaSeconds, 0.0018)
    ) {
      this.updateCamera();
    }
  }

  getSelectionCanvasPoint(selection: CourseEditorSelection) {
    const entity = this.documentEntities.get(selectionKey(selection));
    const cameraComponent = this.camera.camera;
    if (!entity || !cameraComponent) {
      return null;
    }

    // An arc turns about an origin off its surface; aim at its top instead.
    const visual =
      selection.kind === "object"
        ? this.currentDocument.objects.find(({ id }) => id === selection.id)
            ?.visual
        : undefined;
    const middle = visual?.shape === "arc" && getCourseArcMidpoint(visual.arc);
    const point = middle
      ? entity
          .getWorldTransform()
          .transformPoint(new pc.Vec3(middle.x, middle.y, middle.z))
      : entity.getPosition();
    const screen = cameraComponent.worldToScreen(point);
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: screen.x / (this.canvas.width / rect.width),
      y: screen.y / (this.canvas.height / rect.height),
    };
  }

  getTranslateGizmoCanvasPoints(axis: "x" | "y" | "z") {
    const head = this.translateGizmo.root.findByName(`head:${axis}`);
    if (!head) {
      return null;
    }

    return {
      head: this.worldToCanvasPoint(head.getPosition()),
      origin: this.worldToCanvasPoint(this.translateGizmo.root.getPosition()),
    };
  }

  getScaleGizmoCanvasPoints(axis: "x" | "y" | "z") {
    const handle = this.scaleGizmo.root.findByName(`box:${axis}`);
    if (!handle) {
      return null;
    }

    return {
      handle: this.worldToCanvasPoint(handle.getPosition()),
      origin: this.worldToCanvasPoint(this.scaleGizmo.root.getPosition()),
    };
  }

  setCollisionVisible(visible: boolean) {
    if (this.collisionVisible === visible) {
      return;
    }

    this.collisionVisible = visible;
    const collisionVisuals =
      this.activeDocumentRoot?.findByTag("collision-visual") ?? [];
    if (visible && this.activeDocumentRoot && collisionVisuals.length === 0) {
      this.createCollisionVisuals(
        this.activeDocumentRoot,
        this.currentDocument,
      );
      return;
    }

    collisionVisuals.forEach((entity) => {
      this.selectionByNode.delete(entity);
      entity.destroy();
    });
  }

  /**
   * Cuts away overhead objects, such as a tunnel's roof, and their collision
   * shapes, so what lies beneath them can be seen and picked.
   */
  setRoofsHidden(hidden: boolean) {
    if (this.roofsHidden === hidden) {
      return;
    }

    this.roofsHidden = hidden;
    this.showRoofs();
    this.refreshSelectionPresentation();
    if (this.collisionVisible && this.activeDocumentRoot) {
      this.activeDocumentRoot
        .findByTag("collision-visual")
        .forEach((entity) => {
          this.selectionByNode.delete(entity);
          entity.destroy();
        });
      this.createCollisionVisuals(
        this.activeDocumentRoot,
        this.currentDocument,
      );
    }
  }

  private showRoofs() {
    this.currentDocument.objects.forEach((object) => {
      if (!object.overhead) return;
      const entity = this.documentEntities.get(
        selectionKey({ id: object.id, kind: "object" }),
      );
      if (entity) entity.enabled = !this.roofsHidden;
    });
    // An overhead kit piece's drawing, which course-trees.ts adds apart.
    this.trees?.root.children.forEach((child) => {
      if (child.name.startsWith("course-kit-") && child.name.endsWith(KIT_OVERHEAD)) child.enabled = !this.roofsHidden;
    });
  }

  useCourseSurfaceScans(images: CourseSurfaceImages) {
    this.courseSurfaces.useScans(images);
    this.trees?.destroy();
    this.treeMaterials.destroy();
    this.treeMaterials = createCourseTreeMaterials(
      this.app.graphicsDevice,
      images.leaves,
    );
    const boughs = this.treeMaterials.boughs;
    if (boughs) this.courseSurfaces.useHedgeLeaves(boughs.diffuseMap!, boughs.opacityMap!);
    this.plantTrees();
    // Replanting redraws the kit's overhead pieces: hide them again if roofs are hidden.
    this.showRoofs();
  }

  private plantTrees() {
    this.trees?.destroy();
    const drawsKit = this.currentDocument.objects.some(isDrawnByCourseKit);
    if (drawsKit) {
      void loadCourseKitImages().then((images) => {
        if (images && !this.destroyed) this.courseSurfaces.useKitScans(images);
      });
    }
    // The kit's buildings and modelled objects stand once their mesh files load.
    const kitStands = drawsKit && areCourseModelMeshesLoaded();
    if (drawsKit && !kitStands) this.loadModelMeshes();
    this.trees = addCourseTrees(this.app, this.currentDocument, {
      colliders: false,
      kit: kitStands ? this.courseSurfaces.kitMaterials() : undefined,
      materials: this.treeMaterials,
      surfaces: this.materials,
    });
  }

  /** Loads the mesh files, then replants; after a failure, the next planting asks again. */
  private loadModelMeshes() {
    if (this.loadingModelMeshes) return;
    this.loadingModelMeshes = true;
    loadCourseModelMeshes().then(
      () => {
        this.loadingModelMeshes = false;
        if (this.destroyed) return;
        this.plantTrees();
        this.showRoofs();
      },
      (error: unknown) => {
        this.loadingModelMeshes = false;
        console.error("Unable to load the modelled objects' meshes", error);
      },
    );
  }

  setDocument(document: CourseDocument) {
    if (this.currentDocument === document) {
      return;
    }

    this.currentDocument = document;
    this.rebuildDocument();
  }

  setOptions(options: CourseEditorSceneOptions) {
    this.options = options;
  }

  setSelections(selections: CourseEditorSelections) {
    if (sameSelections(this.selections, selections)) {
      return;
    }

    this.selections = selections;
    this.refreshSelectionPresentation();
  }

  setSnapEnabled(enabled: boolean) {
    this.translateGizmo.snap = enabled;
    this.rotateGizmo.snap = enabled;
    this.scaleGizmo.snap = enabled;
  }

  getSelectionMappingCount() {
    return this.selectionByNode.size;
  }

  selectAtCenter() {
    const rect = this.canvas.getBoundingClientRect();
    this.pickSelection(rect.width / 2, rect.height / 2, false);
  }

  resolveControllerTranslation(direction: EditorControllerDirection) {
    const cameraComponent = this.camera.camera;
    return cameraComponent
      ? resolveScreenRelativeEditorTranslation(
          cameraComponent,
          this.editorCamera.pivot,
          direction,
        )
      : null;
  }

  setTool(tool: CourseEditorTool) {
    this.tool = tool;
    this.refreshGizmo();
  }

  private attachPointerControls() {
    const onContextMenu = (event: MouseEvent) => event.preventDefault();
    const onPointerDown = (event: PointerEvent) => {
      if (event.defaultPrevented) {
        return;
      }

      if (event.isTrusted) {
        this.canvas.setPointerCapture(event.pointerId);
      }
      if (event.pointerType === "mouse") {
        const isPan =
          event.button === 1 || (event.button === 0 && event.shiftKey);
        const isOrbit = event.button === 2;
        this.canvas.style.cursor = isPan
          ? "move"
          : isOrbit
            ? "grabbing"
            : "default";
      }
      this.pointers.set(event.pointerId, {
        button: event.button,
        currentX: event.offsetX,
        currentY: event.offsetY,
        gestureConsumed: false,
        moved: false,
        pointerType: event.pointerType,
        previousX: event.offsetX,
        previousY: event.offsetY,
        startX: event.offsetX,
        startY: event.offsetY,
      });

      if (event.pointerType === "touch" && this.touchPointers().length === 2) {
        this.consumeTouchGesture();
        this.rememberTouchGesture();
      }
    };
    const onPointerMove = (event: PointerEvent) => {
      const pointer = this.pointers.get(event.pointerId);
      if (!pointer) {
        return;
      }

      pointer.previousX = pointer.currentX;
      pointer.previousY = pointer.currentY;
      pointer.currentX = event.offsetX;
      pointer.currentY = event.offsetY;
      pointer.moved ||=
        Math.hypot(
          pointer.currentX - pointer.startX,
          pointer.currentY - pointer.startY,
        ) >= POINTER_MOVE_THRESHOLD;

      const touches = this.touchPointers();
      if (event.pointerType === "touch" && touches.length >= 2) {
        this.consumeTouchGesture();
        this.updateTwoFingerGesture(touches);
        event.preventDefault();
        return;
      }

      const xDelta = pointer.currentX - pointer.previousX;
      const yDelta = pointer.currentY - pointer.previousY;
      const orbit =
        (event.pointerType === "mouse" && pointer.button === 2) ||
        (event.pointerType === "touch" && pointer.moved);
      const pan =
        event.pointerType === "mouse" &&
        (pointer.button === 1 || (pointer.button === 0 && event.shiftKey));

      if (orbit) {
        this.editorCamera.orbit(-xDelta * 0.28, yDelta * 0.28);
        this.updateCamera();
      } else if (pan) {
        this.panCamera(xDelta, yDelta);
      }
    };
    const finishPointer = (event: PointerEvent, allowPick: boolean) => {
      const pointer = this.pointers.get(event.pointerId);
      this.pointers.delete(event.pointerId);
      if (this.canvas.hasPointerCapture(event.pointerId)) {
        this.canvas.releasePointerCapture(event.pointerId);
      }
      if (event.pointerType === "mouse") {
        this.canvas.style.cursor = "default";
      }
      this.rememberTouchGesture();

      if (
        pointer &&
        allowPick &&
        !pointer.gestureConsumed &&
        !pointer.moved &&
        (pointer.pointerType === "touch" || pointer.button === 0)
      ) {
        this.pickSelection(
          pointer.currentX,
          pointer.currentY,
          pointer.pointerType === "mouse" && event.shiftKey,
        );
      }
    };
    const onPointerUp = (event: PointerEvent) => finishPointer(event, true);
    const onPointerCancel = (event: PointerEvent) => finishPointer(event, false);
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      this.editorCamera.zoom(event.deltaY * 0.025);
      this.updateCamera();
    };

    this.canvas.addEventListener("contextmenu", onContextMenu);
    this.canvas.addEventListener("pointerdown", onPointerDown);
    this.canvas.addEventListener("pointermove", onPointerMove);
    this.canvas.addEventListener("pointerup", onPointerUp);
    this.canvas.addEventListener("pointercancel", onPointerCancel);
    this.canvas.addEventListener("wheel", onWheel, { passive: false });
    this.pointerCleanup = () => {
      this.canvas.style.cursor = "";
      this.canvas.removeEventListener("contextmenu", onContextMenu);
      this.canvas.removeEventListener("pointerdown", onPointerDown);
      this.canvas.removeEventListener("pointermove", onPointerMove);
      this.canvas.removeEventListener("pointerup", onPointerUp);
      this.canvas.removeEventListener("pointercancel", onPointerCancel);
      this.canvas.removeEventListener("wheel", onWheel);
    };
  }

  private commitRuntimeTransform() {
    const before = this.activeTransformDocument;
    this.activeTransformDocument = null;
    if (!before) {
      return;
    }

    if (this.selections.length > 1) {
      const updates = collectObjectPositionUpdates(
        this.selections,
        (selection) => this.entityForSelection(selection),
      );
      if (!updates) {
        this.rebuildDocument();
        return;
      }
      const next = updateObjectSelectionPositions(before, updates);
      if (JSON.stringify(before) !== JSON.stringify(next)) {
        this.options.onDocumentChange(
          `Move ${this.selections.length} objects`,
          next,
        );
      }
      return;
    }

    const entity = this.entityForSelection();
    if (!entity) {
      return;
    }

    const position = entity.getPosition();
    const rotation = entity.getEulerAngles();
    const scale = entity.getLocalScale();
    const selection = this.primarySelection;
    const geometry: CourseEditorGeometry = {
      position: { x: position.x, y: position.y, z: position.z },
      rotation: { x: rotation.x, y: rotation.y, z: rotation.z },
      ...(selection.kind === "start"
        ? {}
        : { scale: { x: scale.x, y: scale.y, z: scale.z } }),
    };
    const next = updateSelectionGeometry(before, selection, geometry);
    if (JSON.stringify(before) !== JSON.stringify(next)) {
      this.options.onDocumentChange(`Transform ${selection.id}`, next);
    } else if (
      changesGeometry(getSelectionGeometry(before, selection), geometry)
    ) {
      // A transform the course's rules refuse, such as one planting too
      // many trees, snaps back.
      this.rebuildDocument();
    }
  }

  private createCollisionVisuals(
    root: pc.Entity,
    document: CourseDocument,
  ) {
    document.objects.forEach((object) => {
      const collision = object.collision;
      if (!collision || (object.overhead && this.roofsHidden)) {
        return;
      }

      const transformRoot = new pc.Entity(`${object.id}-collision-root`);
      transformRoot.tags.add("collision-visual");
      transformRoot.enabled = this.collisionVisible;
      transformRoot.setPosition(
        object.transform.position.x,
        object.transform.position.y,
        object.transform.position.z,
      );
      transformRoot.setEulerAngles(
        object.transform.rotation.x,
        object.transform.rotation.y,
        object.transform.rotation.z,
      );
      if (object.editable) {
        this.selectionByNode.set(transformRoot, {
          id: object.id,
          kind: "object",
        });
      }
      root.addChild(transformRoot);

      if (collision.shape === "arc") {
        if (object.visual.shape !== "arc") return;
        getCourseArcCollisionBoxes(object.visual.arc).forEach((box, index) => {
          const part = createVisualEntity(
            "box",
            `${object.id}-collision-shape-${index + 1}`,
            boxSize(box.halfExtents),
            this.collisionMaterial,
            true,
          );
          part.setLocalPosition(box.center.x, box.center.y, box.center.z);
          part.setLocalEulerAngles(0, box.yaw, 0);
          transformRoot.addChild(part);
        });
        return;
      }
      if (collision.shape === "elbow") {
        if (object.visual.shape === "arc") return;
        getCourseElbowCollisionCylinders(object.visual.scale.x).forEach(
          (cylinder, index) => {
            const part = createVisualEntity(
              "cylinder",
              `${object.id}-collision-shape-${index + 1}`,
              {
                x: cylinder.radius * 2,
                y: cylinder.height,
                z: cylinder.radius * 2,
              },
              this.collisionMaterial,
              true,
            );
            part.setLocalPosition(
              cylinder.center.x,
              cylinder.center.y,
              cylinder.center.z,
            );
            part.setLocalEulerAngles(0, 0, cylinder.roll);
            transformRoot.addChild(part);
          },
        );
        return;
      }

      const offset = new pc.Entity(`${object.id}-collision-offset`);
      offset.setLocalPosition(
        collision.offset.position.x,
        collision.offset.position.y,
        collision.offset.position.z,
      );
      offset.setLocalEulerAngles(
        collision.offset.rotation.x,
        collision.offset.rotation.y,
        collision.offset.rotation.z,
      );
      transformRoot.addChild(offset);

      const shape = new pc.Entity(`${object.id}-collision-shape`);
      shape.addComponent("model", { type: collision.shape });
      shape.model?.meshInstances?.forEach((meshInstance) => {
        meshInstance.material = this.collisionMaterial;
        meshInstance.renderStyle = pc.RENDERSTYLE_WIREFRAME;
      });
      if (collision.shape === "box") {
        shape.setLocalScale(
          collision.halfExtents.x * 2,
          collision.halfExtents.y * 2,
          collision.halfExtents.z * 2,
        );
      } else if (collision.shape === "sphere") {
        shape.setLocalScale(
          collision.radius * 2,
          collision.radius * 2,
          collision.radius * 2,
        );
      } else {
        shape.setLocalScale(
          collision.radius * 2,
          collision.height,
          collision.radius * 2,
        );
        if (collision.axis === 0) {
          shape.setLocalEulerAngles(0, 0, 90);
        } else if (collision.axis === 2) {
          shape.setLocalEulerAngles(90, 0, 0);
        }
      }
      offset.addChild(shape);
    });
  }

  private createMarkerEntities(root: pc.Entity, document: CourseDocument) {
    const start = new pc.Entity("start-position-transform");
    start.setPosition(
      document.start.position.x,
      document.start.position.y,
      document.start.position.z,
    );
    start.setEulerAngles(
      document.start.rotation.x,
      document.start.rotation.y,
      document.start.rotation.z,
    );
    // The selectable start sits on the gate; its marker shows the kart spawn.
    const startVisual = createVisualEntity(
      "start",
      "start-position-marker",
      { x: 1.8, y: 0.18, z: 1.2 },
      this.startMaterial,
    );
    startVisual.setLocalPosition(0, 0.09, document.start.spawnDistance);
    start.addChild(startVisual);
    this.documentEntities.set(selectionKey({ id: document.start.id, kind: "start" }), start);
    this.selectionByNode.set(start, { id: document.start.id, kind: "start" });
    root.addChild(start);

    document.checkpoints.forEach((checkpoint) => {
      const entity = createVisualEntity(
        "box",
        checkpoint.id,
        {
          x: checkpoint.halfExtents.x * 2,
          y: checkpoint.halfExtents.y * 2,
          z: checkpoint.halfExtents.z * 2,
        },
        this.checkpointMaterial,
      );
      entity.setPosition(
        checkpoint.position.x,
        checkpoint.position.y,
        checkpoint.position.z,
      );
      entity.setEulerAngles(
        checkpoint.rotation.x,
        checkpoint.rotation.y,
        checkpoint.rotation.z,
      );
      const selection = { id: checkpoint.id, kind: "checkpoint" } as const;
      this.documentEntities.set(selectionKey(selection), entity);
      this.selectionByNode.set(entity, selection);
      root.addChild(entity);
    });
  }

  private get primarySelection() {
    return this.selections[0];
  }

  private entityForSelection(selection = this.primarySelection) {
    return this.documentEntities.get(selectionKey(selection)) ?? null;
  }

  private frameDocumentStart() {
    this.editorCamera.pivot.set(
      this.currentDocument.start.position.x,
      this.currentDocument.start.position.y,
      this.currentDocument.start.position.z,
    );
    this.updateCamera();
  }

  private panCamera(xDelta: number, yDelta: number) {
    this.editorCamera.pan(xDelta, yDelta);
    this.updateCamera();
  }

  /** Selection boxes for bicycles, the permanent park kit, and what the kit draws, parts too. */
  private pieceBoxes() {
    return this.currentDocument.objects.flatMap((object) => {
      const entity = object.bicycle || object.park || isDrawnByCourseKit(object) || object.part
        ? this.documentEntities.get(
            selectionKey({ id: object.id, kind: "object" }),
          )
        : undefined;
      const visual = entity?.render ?? entity?.model;
      return visual ? [visual] : [];
    });
  }

  private pickSelection(x: number, y: number, additive: boolean) {
    const cameraComponent = this.camera.camera;
    if (!cameraComponent) {
      return;
    }

    // Planting, bicycles, and park pieces are drawn, not picked: their
    // beds or unseen boxes are. A sign or a hedge picks by an unseen
    // plate its box's size: letters leave gaps, and a hedge's box draws
    // only the core inside its leaves.
    const pickBoxes = [...this.pieceBoxes(), ...this.pickPlates];
    if (this.trees) this.trees.root.enabled = false;
    pickBoxes.forEach((box) => (box.enabled = true));
    try {
      this.picker.prepare(cameraComponent, this.app.scene);
    } finally {
      pickBoxes.forEach((box) => (box.enabled = false));
      if (this.trees) this.trees.root.enabled = true;
    }
    const picked = this.picker.getSelection(x, y);
    for (const meshInstance of picked) {
      if (!("node" in meshInstance)) {
        continue;
      }

      let node: pc.GraphNode | null = meshInstance.node;
      while (node) {
        const selection = this.selectionByNode.get(node);
        if (selection) {
          this.options.onSelectionChange(selection, additive);
          return;
        }
        node = node.parent;
      }
    }
  }

  private rebuildDocument() {
    this.activeDocumentRoot?.destroy();
    this.activeDocumentRoot = new pc.Entity("course-editor-document");
    this.app.root.addChild(this.activeDocumentRoot);
    this.documentEntities.clear();
    this.selectionByNode.clear();

    const { courseEntities } = buildRoughCourse(this.app, {
      createEntity: createProjectionEntity,
      posters: this.courseSurfaces.posters,
      signs: this.courseSurfaces.signs,
      topFaces: this.courseSurfaces.topFaces,
      document: this.currentDocument,
      materials: this.materials,
    });
    // The editor shows lamps switched off, as by day.
    this.lampCleanup?.();
    this.lampCleanup = addCourseLamps(courseEntities, this.currentDocument, {
      lampsOn: 0,
      steel: this.materials.steel,
    });
    this.plantTrees();
    courseEntities.forEach((entity, id) => {
      const selection = { id, kind: "object" } as const;
      this.activeDocumentRoot?.addChild(entity);
      this.documentEntities.set(selectionKey(selection), entity);
      if (this.currentDocument.objects.find((object) => object.id === id)?.editable) {
        this.selectionByNode.set(entity, selection);
      }
    });
    // Bicycle and park selection boxes stay present but unseen in the editor.
    this.currentDocument.objects.forEach((object) => {
      if (!object.bicycle && !object.park) return;
      const entity = this.documentEntities.get(
        selectionKey({ id: object.id, kind: "object" }),
      );
      if (entity) entity.enabled = true;
    });
    this.pieceBoxes().forEach((box) => (box.enabled = false));
    this.pickPlates = this.currentDocument.objects.flatMap((object) => {
      const entity =
        (object.sign !== undefined || isCourseHedge(object)) &&
        this.documentEntities.get(selectionKey({ id: object.id, kind: "object" }));
      if (!entity) return [];
      const plate = new pc.Entity(`${object.id}-pick-plate`);
      plate.addComponent("model", { type: "box" });
      plate.enabled = false;
      entity.addChild(plate);
      return [plate];
    });
    this.showRoofs();
    const lights = buildCourseLighting(this.app, { document: this.currentDocument });
    lights.forEach((entity) => {
      if (entity.light?.castShadows) applyShadowPolicy(entity.light);
      this.activeDocumentRoot?.addChild(entity);
    });
    this.createMarkerEntities(this.activeDocumentRoot, this.currentDocument);
    if (this.collisionVisible) {
      this.createCollisionVisuals(this.activeDocumentRoot, this.currentDocument);
    }

    if (!this.entityForSelection()) {
      const fallback = {
        id: this.currentDocument.start.id,
        kind: "start",
      } as const;
      this.selections = [fallback];
      this.options.onSelectionChange(fallback, false);
    }
    this.refreshSelectionPresentation();
  }

  private refreshGizmo() {
    this.translateGizmo.detach();
    this.rotateGizmo.detach();
    this.scaleGizmo.detach();
    // A roof cut away is not handled in the viewport.
    const entities = this.selections
      .map((selection) => this.entityForSelection(selection))
      .filter((entity): entity is pc.Entity => Boolean(entity?.enabled));
    if (entities.length !== this.selections.length) {
      return;
    }

    if (this.tool === "translate") {
      this.translateGizmo.attach(entities);
    } else if (this.selections.length > 1) {
      return;
    } else if (this.tool === "rotate") {
      // What stands upright (a crowd barrier, a park piece, a kit building,
      // a standing modelled object) turns only about Y.
      const upright = getCourseEditorTransformRule(this.selectedObject() ?? undefined).turns.length === 1;
      (["x", "z", "f", "xyz"] as const).forEach((shape) =>
        this.rotateGizmo.enableShape(shape, !upright),
      );
      this.rotateGizmo.attach(entities);
    } else if (
      this.primarySelection.kind !== "start" &&
      // Arcs resize by their dimensions in the inspector instead, and a
      // bicycle, park piece, or modelled object keeps its real size.
      this.selectedObject()?.visual.shape !== "arc" &&
      !this.selectedObject()?.bicycle &&
      !this.selectedObject()?.park &&
      !this.selectedObject()?.model
    ) {
      this.configureScaleGizmo();
      this.scaleGizmo.attach(entities);
    }
  }

  private selectedObject() {
    return this.primarySelection.kind === "object"
      ? this.currentDocument.objects.find(
          ({ id }) => id === this.primarySelection.id,
        )
      : null;
  }

  private configureScaleGizmo() {
    const selectedObject = this.selectedObject();
    const cylinderAxis =
      selectedObject && isCourseRoundCylinder(selectedObject)
        ? 1
        : selectedObject?.collision?.shape === "cylinder"
          ? selectedObject.collision.axis
          : null;
    const cylinder = cylinderAxis !== null;
    // A crowd barrier scales only along its length; a sign keeps its
    // thickness; an elbow scales only as a whole; a turret's Z follows its X.
    const kit = selectedObject?.kit === "crowd-barrier";
    const sign = selectedObject?.sign !== undefined;
    const elbow = selectedObject?.kit === "elbow";
    const turret = selectedObject?.kit === "turret";

    this.scaleGizmo.uniform = cylinder;
    (["x", "y", "z"] as const).forEach((axis, index) =>
      this.scaleGizmo.enableShape(
        axis,
        kit
          ? axis === "x"
          : sign || turret
            ? axis !== "z"
            : !elbow && (!cylinder || index === cylinderAxis),
      ),
    );
    this.scaleGizmo.enableShape("xyz", !kit && !sign);
    const radialPlane =
      cylinderAxis === 0 ? "yz" : cylinderAxis === 1 ? "xz" : "xy";
    (["xy", "xz", "yz"] as const).forEach((plane) =>
      this.scaleGizmo.enableShape(
        plane,
        !elbow && cylinder && plane === radialPlane,
      ),
    );
  }

  private refreshSelectionPresentation() {
    this.selectionEntities.forEach((entity) => entity.destroy());
    this.selectionEntities = [];
    this.selections.forEach((selection) => {
      const entity = this.entityForSelection(selection);
      const geometry = getSelectionGeometry(this.currentDocument, selection);
      if (!entity?.enabled || !geometry) {
        return;
      }

      const sourceObject =
        selection.kind === "object"
          ? this.currentDocument.objects.find(({ id }) => id === selection.id)
          : undefined;
      const sourceVisual = sourceObject?.visual;
      const scale = geometry.scale ?? { x: 1.9, y: 0.22, z: 2.7 };
      const grown = { x: scale.x * 1.04, y: scale.y * 1.04, z: scale.z * 1.04 };
      const outline =
        sourceVisual?.shape === "arc"
          ? this.createArcOutline(selection.id, sourceVisual.arc)
          : sourceObject?.kit === "elbow"
            ? this.createElbowOutline(selection.id, grown)
            : sourceObject?.kit === "crowd-barrier" &&
                sourceObject.collision?.shape === "box"
              ? this.createBarrierOutline(selection.id, sourceObject.collision)
              : createVisualEntity(
                sourceVisual?.shape ?? "box",
                `course-editor-selection-${selection.id}`,
                grown,
                this.selectionMaterial,
                true,
              );
      outline.setPosition(
        geometry.position.x,
        geometry.position.y,
        geometry.position.z,
      );
      outline.setEulerAngles(
        geometry.rotation.x,
        geometry.rotation.y,
        geometry.rotation.z,
      );
      this.app.root.addChild(outline);
      this.selectionEntities.push(outline);
    });
    this.refreshGizmo();
  }

  // An arc's outline is its own surface, grown 2 cm all round, its ends
  // included, so no line lies on the arc's own faces.
  private createArcOutline(id: string, arc: CourseArc) {
    const outline = new pc.Entity(`course-editor-selection-${id}`);
    const grown = new pc.Entity(`course-editor-selection-${id}-arc`);
    const extra =
      (0.02 / (arc.innerRadius + arc.width + 0.02)) * (180 / Math.PI);
    const sweep = Math.min(360, arc.sweep + 2 * extra);
    grown.setLocalEulerAngles(0, -(sweep - arc.sweep) / 2, 0);
    grown.addComponent("render", {
      castShadows: false,
      meshInstances: [
        new pc.MeshInstance(
          createCourseArcMesh(this.app.graphicsDevice, {
            height: arc.height + 0.02,
            innerRadius: arc.innerRadius - 0.02,
            sweep,
            width: arc.width + 0.04,
          }),
          this.selectionMaterial,
        ),
      ],
      // The component applies its style to the instances it is given.
      renderStyle: pc.RENDERSTYLE_WIREFRAME,
    });
    outline.addChild(grown);
    return outline;
  }

  // A crowd barrier's outline is its collider, which holds the whole panel
  // its frame draws about the plank, grown 4%.
  private createBarrierOutline(
    id: string,
    collision: {
      halfExtents: { x: number; y: number; z: number };
      offset: {
        position: { x: number; y: number; z: number };
        rotation: { x: number; y: number; z: number };
      };
    },
  ) {
    const outline = new pc.Entity(`course-editor-selection-${id}`);
    const { halfExtents, offset } = collision;
    const panel = createVisualEntity(
      "box",
      `course-editor-selection-${id}-panel`,
      { x: halfExtents.x * 2.08, y: halfExtents.y * 2.08, z: halfExtents.z * 2.08 },
      this.selectionMaterial,
      true,
    );
    panel.setLocalPosition(offset.position.x, offset.position.y, offset.position.z);
    panel.setLocalEulerAngles(offset.rotation.x, offset.rotation.y, offset.rotation.z);
    outline.addChild(panel);
    return outline;
  }

  // An elbow's outline is its own bend, grown 4% about its corner.
  private createElbowOutline(id: string, scale: { x: number; y: number; z: number }) {
    const outline = new pc.Entity(`course-editor-selection-${id}`);
    outline.addComponent("render", {
      castShadows: false,
      meshInstances: [
        new pc.MeshInstance(
          createCourseElbowMesh(this.app.graphicsDevice, scale),
          this.selectionMaterial,
        ),
      ],
      renderStyle: pc.RENDERSTYLE_WIREFRAME,
    });
    outline.setLocalScale(scale.x, scale.y, scale.z);
    return outline;
  }

  private rememberTouchGesture() {
    const touches = this.touchPointers();
    if (touches.length !== 2) {
      this.lastTouchDistance = null;
      this.lastTouchMidpoint = null;
      return;
    }

    this.lastTouchDistance = Math.hypot(
      touches[0].currentX - touches[1].currentX,
      touches[0].currentY - touches[1].currentY,
    );
    this.lastTouchMidpoint = {
      x: (touches[0].currentX + touches[1].currentX) / 2,
      y: (touches[0].currentY + touches[1].currentY) / 2,
    };
  }

  private resize() {
    const container = this.canvas.parentElement ?? this.canvas;
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.app.resizeCanvas(width, height);
    this.picker.resize(width, height);
  }

  private touchPointers() {
    return [...this.pointers.values()].filter(
      ({ pointerType }) => pointerType === "touch",
    );
  }

  private consumeTouchGesture() {
    this.touchPointers().forEach((pointer) => {
      pointer.gestureConsumed = true;
    });
  }

  private updateCamera() {
    this.editorCamera.apply(this.camera);
    this.options.onCameraChange();
  }

  private updateTwoFingerGesture(touches: PointerState[]) {
    const distance = Math.hypot(
      touches[0].currentX - touches[1].currentX,
      touches[0].currentY - touches[1].currentY,
    );
    const midpoint = {
      x: (touches[0].currentX + touches[1].currentX) / 2,
      y: (touches[0].currentY + touches[1].currentY) / 2,
    };

    if (this.lastTouchDistance !== null) {
      this.editorCamera.zoom(
        -(distance - this.lastTouchDistance) * 0.08,
      );
    }
    if (this.lastTouchMidpoint) {
      this.panCamera(
        midpoint.x - this.lastTouchMidpoint.x,
        midpoint.y - this.lastTouchMidpoint.y,
      );
    }
    this.lastTouchDistance = distance;
    this.lastTouchMidpoint = midpoint;
    this.updateCamera();
  }

  private worldToCanvasPoint(position: pc.Vec3) {
    const cameraComponent = this.camera.camera;
    if (!cameraComponent) {
      return null;
    }

    const screen = cameraComponent.worldToScreen(position);
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: screen.x / (this.canvas.width / rect.width),
      y: screen.y / (this.canvas.height / rect.height),
    };
  }
}

function createMaterial(
  color: pc.Color,
  opacity = 1,
  wireframe = false,
  emissiveStrength = wireframe ? 0.3 : 0,
) {
  const material = new pc.StandardMaterial();
  material.diffuse = color;
  material.emissive = color.clone().mulScalar(emissiveStrength);
  material.opacity = opacity;
  if (opacity < 1) {
    material.blendType = pc.BLEND_NORMAL;
    material.depthWrite = false;
  }
  material.update();
  return material;
}

function createProjectionEntity(
  projection: CourseObjectProjection,
  material: pc.StandardMaterial,
  generated?: CourseObjectMesh,
) {
  const entity = new pc.Entity(projection.id);
  const { visual } = projection;
  addCourseVisual(entity, visual.shape, material, generated);
  if (visual.shape !== "arc") {
    entity.setLocalScale(visual.scale.x, visual.scale.y, visual.scale.z);
  }
  entity.setPosition(
    projection.transform.position.x,
    projection.transform.position.y,
    projection.transform.position.z,
  );
  entity.setEulerAngles(
    projection.transform.rotation.x,
    projection.transform.rotation.y,
    projection.transform.rotation.z,
  );
  return entity;
}

function createVisualEntity(
  shape: "box" | "cylinder" | string,
  name: string,
  scale: { x: number; y: number; z: number },
  material: pc.StandardMaterial,
  wireframe = false,
) {
  const entity = new pc.Entity(name);
  entity.addComponent("model", { type: shape === "start" ? "box" : shape });
  entity.setLocalScale(scale.x, scale.y, scale.z);
  entity.model?.meshInstances?.forEach((meshInstance) => {
    meshInstance.material = material;
    if (wireframe) {
      meshInstance.renderStyle = pc.RENDERSTYLE_WIREFRAME;
    }
  });
  return entity;
}

function boxSize(halfExtents: { x: number; y: number; z: number }) {
  return {
    x: halfExtents.x * 2,
    y: halfExtents.y * 2,
    z: halfExtents.z * 2,
  };
}

function selectionKey(selection: CourseEditorSelection) {
  return `${selection.kind}:${selection.id}`;
}

function sameSelections(
  left: CourseEditorSelections,
  right: CourseEditorSelections,
) {
  return (
    left.length === right.length &&
    left.every(
      (selection, index) =>
        selection.kind === right[index].kind && selection.id === right[index].id,
    )
  );
}

// Editor values round to millimetres and thousandths of a degree, so a
// smaller move changes nothing. Rotations compare as turns, since one turn
// has many Euler angles.
function changesGeometry(
  current: CourseEditorGeometry | null,
  requested: CourseEditorGeometry,
) {
  if (!current) return true;
  const values = ({ position, scale }: CourseEditorGeometry) =>
    [position, scale].flatMap((vector) =>
      vector ? [vector.x, vector.y, vector.z] : [],
    );
  const before = values(current);
  const moved = values(requested).some(
    (value, index) => Math.abs(value - (before[index] ?? value)) >= 0.0005,
  );
  const turn = ({ x, y, z }: CourseEditorGeometry["rotation"]) =>
    new pc.Quat().setFromEulerAngles(x, y, z);
  const [from, to] = [turn(current.rotation), turn(requested.rotation)];
  const cosine = Math.abs(
    from.x * to.x + from.y * to.y + from.z * to.z + from.w * to.w,
  );
  const angle = (2 * Math.acos(Math.min(1, cosine)) * 180) / Math.PI;
  return moved || angle >= 0.0005;
}
