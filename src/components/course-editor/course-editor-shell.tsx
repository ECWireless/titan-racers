"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { z } from "zod";

import {
  type CourseDocument,
  type CourseLampKind,
  serializeCourseDocument,
} from "@/game/course/course-document";
import type { EditorControllerViewportHandle } from "@/game/editor/editor-controller-viewport";
import {
  EDITOR_ROTATE_SNAP,
  EDITOR_TRANSLATE_SNAP,
} from "@/game/editor/editor-viewport";
import { EditorControllerAxisIndicator } from "@/components/editor-controller-axis-indicator";
import {
  getEnclosureFrame,
  MIRROR_ANGLE_LIMITS,
} from "@/game/enclosure/island-three";
import {
  type CoursePublicationSummary,
  persistedCoursePublicationSchema,
} from "@/game/course/course-publication";
import { isRaceCourseId } from "@/game/course/course-ids";
import {
  COURSE_OBJECT_PRESETS,
  COURSE_EDITOR_CHECKPOINT_LIMIT,
  COURSE_EDITOR_OBJECT_LIMIT,
  type CourseEditorSelection,
  type CourseEditorSelections,
  type CourseObjectPreset,
  addCourseCheckpoint,
  addCourseObjectPreset,
  collectCourseDocumentIds,
  COURSE_OBJECT_PRESET_LABELS,
  coursePresetLimitReached,
  deleteCourseSelection,
  getCourseEditorTransformRule,
  getSelectionGeometry,
  nudgeObjectSelections,
  nudgeSelection,
  reconcileCourseEditorSelections,
  renameCourseObject,
  scaleSelectionAxis,
  updateCourseEditorSelections,
  updateMirrorAngle,
  updateSelectionArc,
  updateSelectionPlacement,
} from "@/game/editor/course-editor-document";
import type { CourseArc } from "@/game/course/course-arc";
import type { CourseEditorTool } from "@/game/editor/course-editor-scene";
import { CommandHistory } from "@/game/editor/command-history";
import { useEditorController } from "@/game/input/use-editor-controller";

import { EditorToolbarIcon } from "../editor/editor-toolbar-icon";
import {
  type CourseEditorRevision,
  persistedCourseRevisionSchema,
} from "./course-editor-access";
import { CourseEditorCanvas } from "./course-editor-canvas";

type MobilePanel = "course" | "inspector" | null;
type DraftActionState =
  | { status: "idle" }
  | { status: "saving" }
  | { message: string; status: "error" }
  | { status: "conflict" };
type PublicationActionState =
  | { status: "idle" }
  | { status: "publishing" }
  | { revision: number; status: "success" }
  | { message: string; status: "error" };
type RecoveryAction = "exit" | "latest" | "revert" | "sign-out";
type EditorSection =
  | "course-add"
  | "course-environment"
  | "course-outline"
  | "inspector-actions"
  | "inspector-identity"
  | "inspector-rotation"
  | "inspector-position"
  | "inspector-scale";

const DEFAULT_EDITOR_SECTIONS: Record<EditorSection, boolean> = {
  "course-add": true,
  "course-environment": true,
  "course-outline": true,
  "inspector-actions": true,
  "inspector-identity": true,
  "inspector-position": true,
  "inspector-rotation": true,
  "inspector-scale": true,
};
const EDITOR_SECTIONS_STORAGE_KEY = "titan-racers.course-editor.sections.v1";

function selectionIncludes(
  selections: CourseEditorSelections,
  candidate: CourseEditorSelection,
) {
  return selections.some(
    (selection) =>
      selection.kind === candidate.kind && selection.id === candidate.id,
  );
}

export function CourseEditorShell({
  onSignOut,
  revision,
  signOutPending,
}: {
  onSignOut: () => void;
  revision: CourseEditorRevision;
  signOutPending: boolean;
}) {
  const router = useRouter();
  const [history] = useState(
    () => new CommandHistory<CourseDocument>(revision.document),
  );
  const [document, setDocument] = useState(revision.document);
  const [currentRevision, setCurrentRevision] = useState(revision);
  const [draftAction, setDraftAction] = useState<DraftActionState>({
    status: "idle",
  });
  const [publicationAction, setPublicationAction] =
    useState<PublicationActionState>({ status: "idle" });
  const [actionsOpen, setActionsOpen] = useState(false);
  const [operationPending, setOperationPending] = useState(false);
  const [sectionOpen, setSectionOpen] = useState(DEFAULT_EDITOR_SECTIONS);
  const [recoveryAction, setRecoveryAction] =
    useState<RecoveryAction | null>(null);
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [frameRequest, setFrameRequest] = useState(0);
  const [selections, setSelections] = useState<CourseEditorSelections>([
    { id: revision.document.start.id, kind: "start" },
  ]);
  const [additiveSelectionEnabled, setAdditiveSelectionEnabled] =
    useState(false);
  const [chosenTool, setTool] = useState<CourseEditorTool>("translate");
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [collisionVisible, setCollisionVisible] = useState(false);
  const [roofsHidden, setRoofsHidden] = useState(false);
  const [cameraHelpOpen, setCameraHelpOpen] = useState(false);
  const [mobilePanel, setMobilePanel] = useState<MobilePanel>(null);
  const [controllerAxis, setControllerAxis] = useState<"x" | "y" | "z">("x");
  const shellRef = useRef<HTMLElement>(null);
  const viewportControllerRef =
    useRef<EditorControllerViewportHandle>(null);
  const issuedIdsRef = useRef(collectCourseDocumentIds(revision.document));
  const operationPendingRef = useRef(false);
  const actionsButtonRef = useRef<HTMLButtonElement>(null);
  const actionsContainerRef = useRef<HTMLDivElement>(null);
  const recoveryFocusRef = useRef<HTMLElement | null>(null);
  const restoreFocusAfterOperationRef = useRef(false);
  const closePanelButtonRef = useRef<HTMLButtonElement>(null);
  const coursePanelButtonRef = useRef<HTMLButtonElement>(null);
  const inspectorPanelButtonRef = useRef<HTMLButtonElement>(null);
  const selection = selections[0];
  const multipleObjectsSelected = selections.length > 1;
  const selectedGeometry = getSelectionGeometry(document, selection);
  const selectedGroupPosition = multipleObjectsSelected
    ? selections.reduce(
        (position, currentSelection) => {
          const geometry = getSelectionGeometry(document, currentSelection);
          return geometry
            ? {
                x: position.x + geometry.position.x / selections.length,
                y: position.y + geometry.position.y / selections.length,
                z: position.z + geometry.position.z / selections.length,
              }
            : position;
        },
        { x: 0, y: 0, z: 0 },
      )
    : null;
  const selectedObject =
    !multipleObjectsSelected && selection.kind === "object"
      ? document.objects.find(({ id }) => id === selection.id)
      : undefined;
  const courseModalOpen = mobilePanel === "course";
  // Either dialog holds the editor behind it still.
  const modalDialogOpen = recoveryAction !== null || publishDialogOpen;
  const isDirty = history.isDirty;

  function selectCourseItem(
    candidate: CourseEditorSelection,
    additive = false,
  ) {
    const additiveSelection = additive || additiveSelectionEnabled;
    if (additiveSelection && candidate.kind === "object") {
      setTool("translate");
    }
    setSelections((current) =>
      updateCourseEditorSelections(
        current,
        candidate,
        additiveSelection,
      ),
    );
    if (candidate.kind !== "object") {
      setAdditiveSelectionEnabled(false);
    }
  }

  useEffect(() => {
    if (mobilePanel) {
      closePanelButtonRef.current?.focus();
    }
  }, [mobilePanel]);

  useEffect(() => {
    const desktopQuery = window.matchMedia("(min-width: 1024px)");
    const closePanelAtDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setMobilePanel(null);
        setAdditiveSelectionEnabled(false);
      }
    };

    desktopQuery.addEventListener("change", closePanelAtDesktop);
    return () => desktopQuery.removeEventListener("change", closePanelAtDesktop);
  }, []);

  useEffect(() => {
    if (!actionsOpen) {
      return;
    }

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setActionsOpen(false);
        actionsButtonRef.current?.focus();
      }
    };
    const closeOutside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !actionsContainerRef.current?.contains(event.target)
      ) {
        setActionsOpen(false);
      }
    };

    window.addEventListener("keydown", closeOnEscape);
    window.addEventListener("pointerdown", closeOutside);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("pointerdown", closeOutside);
    };
  }, [actionsOpen]);

  useEffect(() => {
    if (!isDirty) {
      return;
    }

    const confirmBrowserExit = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", confirmBrowserExit);
    return () => window.removeEventListener("beforeunload", confirmBrowserExit);
  }, [isDirty]);

  useEffect(() => {
    if (!operationPending && restoreFocusAfterOperationRef.current) {
      restoreFocusAfterOperationRef.current = false;
      restoreRecoveryFocus();
    }
  }, [operationPending]);

  useEffect(() => {
    const restorePreferences = window.setTimeout(() => {
      try {
        const stored = window.localStorage.getItem(EDITOR_SECTIONS_STORAGE_KEY);
        if (!stored) {
          return;
        }
        const decoded: unknown = JSON.parse(stored);
        if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) {
          return;
        }
        const parsed = decoded as Partial<Record<EditorSection, unknown>>;
        setSectionOpen((current) =>
          Object.fromEntries(
            Object.entries(current).map(([key, value]) => [
              key,
              typeof parsed[key as EditorSection] === "boolean"
                ? parsed[key as EditorSection]
                : value,
            ]),
          ) as Record<EditorSection, boolean>,
        );
      } catch {
        // Invalid or unavailable browser preferences fall back to safe defaults.
      }
    }, 0);

    return () => window.clearTimeout(restorePreferences);
  }, []);

  function toggleSection(section: EditorSection) {
    setSectionOpen((current) => {
      const next = { ...current, [section]: !current[section] };
      try {
        window.localStorage.setItem(
          EDITOR_SECTIONS_STORAGE_KEY,
          JSON.stringify(next),
        );
      } catch {
        // The preference is optional; authoring remains available without it.
      }
      return next;
    });
  }

  function commitDocument(label: string, nextDocument: CourseDocument) {
    if (operationPendingRef.current) {
      return false;
    }
    const previousDocument = history.current;
    if (previousDocument === nextDocument) {
      return false;
    }

    const current = history.execute({
      apply: () => nextDocument,
      label,
      revert: () => previousDocument,
    });
    setDocument(current);
    setHistoryVersion((version) => version + 1);
    return true;
  }

  function undo() {
    if (operationPendingRef.current) {
      return;
    }
    const nextDocument = history.undo();
    const nextSelections = reconcileCourseEditorSelections(
      nextDocument,
      selections,
    );
    setDocument(nextDocument);
    setSelections(nextSelections);
    if (nextSelections[0].kind !== "object") {
      setAdditiveSelectionEnabled(false);
    }
    setHistoryVersion((version) => version + 1);
  }

  function redo() {
    if (operationPendingRef.current) {
      return;
    }
    const nextDocument = history.redo();
    const nextSelections = reconcileCourseEditorSelections(
      nextDocument,
      selections,
    );
    setDocument(nextDocument);
    setSelections(nextSelections);
    if (nextSelections[0].kind !== "object") {
      setAdditiveSelectionEnabled(false);
    }
    setHistoryVersion((version) => version + 1);
  }

  function addPreset(preset: CourseObjectPreset) {
    const nextDocument = addCourseObjectPreset(
      document,
      preset,
      issuedIdsRef.current,
    );
    if (nextDocument === document) {
      return;
    }
    const nextObject = nextDocument.objects.at(-1);
    if (!commitDocument(`Add ${preset}`, nextDocument)) {
      return;
    }
    if (nextObject) {
      issuedIdsRef.current.add(nextObject.id);
      setSelections([{ id: nextObject.id, kind: "object" }]);
      setAdditiveSelectionEnabled(false);
      closePanelToViewport();
    }
  }

  function addCheckpoint() {
    const nextDocument = addCourseCheckpoint(document, issuedIdsRef.current);
    if (nextDocument === document) {
      return;
    }
    const checkpoint = nextDocument.checkpoints.at(-1);
    if (!commitDocument("Add checkpoint", nextDocument)) {
      return;
    }
    if (checkpoint) {
      issuedIdsRef.current.add(checkpoint.id);
      setSelections([{ id: checkpoint.id, kind: "checkpoint" }]);
      setAdditiveSelectionEnabled(false);
      closePanelToViewport();
    }
  }

  function deleteSelection() {
    const nextDocument = deleteCourseSelection(document, selection);
    if (nextDocument === document) {
      return;
    }

    if (!commitDocument(`Delete ${selection.id}`, nextDocument)) {
      return;
    }
    setSelections([{ id: nextDocument.start.id, kind: "start" }]);
    setAdditiveSelectionEnabled(false);
    closePanelToViewport();
  }

  function nudge(
    field: "position" | "rotation",
    axis: "x" | "y" | "z",
    delta: number,
  ) {
    if (multipleObjectsSelected) {
      if (field !== "position") {
        return;
      }
      commitDocument(
        `Move ${selections.length} objects`,
        nudgeObjectSelections(document, selections, axis, delta),
      );
      return;
    }
    commitDocument(
      `${field === "position" ? "Move" : "Rotate"} ${selection.id}`,
      nudgeSelection(document, selection, field, axis, delta),
    );
  }

  function renameObject(label: string) {
    commitDocument(
      `Rename ${selection.id}`,
      renameCourseObject(document, selection, label),
    );
  }

  function scaleAxis(axis: "x" | "y" | "z", multiplier: number) {
    commitDocument(
      `Scale ${selection.id}`,
      scaleSelectionAxis(document, selection, axis, multiplier),
    );
  }

  // The start has no size, a curve is sized by its Arc controls, and a
  // bicycle, a park piece, or a modelled object keeps its real size.
  const curveSelected = selectedObject?.visual.shape === "arc";
  const realSizeSelected = Boolean(
    selectedObject?.bicycle || selectedObject?.park || selectedObject?.model,
  );
  const transformRule = getCourseEditorTransformRule(selectedObject);
  const scaleUnavailable =
    selection.kind === "start" || curveSelected || realSizeSelected;
  // Scale falls back to Move while it is unavailable rather than stranding
  // the selection without handles.
  const tool =
    scaleUnavailable && chosenTool === "scale" ? "translate" : chosenTool;
  const selectedPlacement = selectedObject
    ? {
        indoors: Boolean(selectedObject.indoors),
        lamp: selectedObject.lamp ?? null,
        overhead: Boolean(selectedObject.overhead),
        boxShaped: selectedObject.visual.shape === "box",
        supportsKarts: selectedObject.collision?.role === "drivable-surface",
      }
    : null;

  function placeObject(placement: { indoors: boolean; overhead: boolean }) {
    commitDocument(
      `Place ${selection.id}`,
      updateSelectionPlacement(document, selection, placement),
    );
  }

  function resizeArc(arc: CourseArc) {
    commitDocument(
      `Resize ${selection.id}`,
      updateSelectionArc(document, selection, arc),
    );
  }

  function commitMirrorAngle(mirrorAngle: number) {
    commitDocument("Edit mirror angle", updateMirrorAngle(document, mirrorAngle));
  }

  function resetLighting() {
    commitDocument(
      "Reset lighting",
      updateMirrorAngle(document, currentRevision.document.enclosure.mirrorAngle),
    );
  }

  async function saveDraft() {
    if (operationPendingRef.current || !history.isDirty) {
      return;
    }
    operationPendingRef.current = true;
    setOperationPending(true);
    setActionsOpen(false);
    setDraftAction({ status: "saving" });

    try {
      const response = await fetch(
        `/api/admin/courses/${currentRevision.courseId}`,
        {
          body: JSON.stringify({
            document,
            expectedRevision: currentRevision.revision,
          }),
          credentials: "include",
          headers: { "content-type": "application/json" },
          method: "PUT",
        },
      );

      if (response.status === 409) {
        setDraftAction({ status: "conflict" });
        return;
      }

      if (!response.ok) {
        throw new Error("The draft could not be saved.");
      }

      const savedRevision = persistedCourseRevisionSchema.parse(
        await response.json(),
      );
      history.markClean();
      setCurrentRevision(savedRevision);
      setHistoryVersion((version) => version + 1);
      setDraftAction({ status: "idle" });
    } catch {
      setDraftAction({
        message: "The draft could not be saved. Your local changes are intact.",
        status: "error",
      });
    } finally {
      operationPendingRef.current = false;
      setOperationPending(false);
    }
  }

  async function loadLatestDraft() {
    if (operationPendingRef.current) {
      return;
    }
    operationPendingRef.current = true;
    setOperationPending(true);
    setRecoveryAction(null);
    setActionsOpen(false);

    try {
      const response = await fetch(
        `/api/admin/courses/${currentRevision.courseId}`,
        { cache: "no-store", credentials: "include" },
      );
      if (!response.ok) {
        throw new Error("The latest draft could not be loaded.");
      }
      const latestRevision = persistedCourseRevisionSchema.parse(
        await response.json(),
      );
      setDocument(history.reload(latestRevision.document));
      setCurrentRevision(latestRevision);
      issuedIdsRef.current = collectCourseDocumentIds(latestRevision.document);
      setSelections([
        { id: latestRevision.document.start.id, kind: "start" },
      ]);
      setAdditiveSelectionEnabled(false);
      setHistoryVersion((version) => version + 1);
      setDraftAction({ status: "idle" });
    } catch {
      setDraftAction({
        message:
          "The latest draft could not be loaded. Your local changes are intact.",
        status: "error",
      });
    } finally {
      operationPendingRef.current = false;
      restoreFocusAfterOperationRef.current = true;
      setOperationPending(false);
    }
  }

  function revertChanges() {
    setRecoveryAction(null);
    setActionsOpen(false);
    const reverted = history.resetToLoaded();
    setDocument(reverted);
    setSelections([{ id: reverted.start.id, kind: "start" }]);
    setAdditiveSelectionEnabled(false);
    setHistoryVersion((version) => version + 1);
    setDraftAction({ status: "idle" });
  }

  function requestRecovery(action: RecoveryAction) {
    if (history.isDirty) {
      recoveryFocusRef.current =
        window.document.activeElement instanceof HTMLElement
          ? window.document.activeElement
          : null;
      setRecoveryAction(action);
      setActionsOpen(false);
      return;
    }
    if (action === "latest") {
      void loadLatestDraft();
    } else {
      revertChanges();
    }
  }

  function restoreRecoveryFocus() {
    const target = recoveryFocusRef.current;
    recoveryFocusRef.current = null;
    requestAnimationFrame(() => {
      // Publishing disables the Publish button it was opened from.
      if (target?.isConnected && !target.matches(":disabled")) {
        target.focus();
      } else {
        actionsButtonRef.current?.focus();
      }
    });
  }

  function cancelRecovery() {
    setRecoveryAction(null);
    restoreRecoveryFocus();
  }

  function requestExit() {
    if (history.isDirty) {
      requestRecovery("exit");
      return;
    }
    router.push("/");
  }

  function requestSignOut() {
    if (history.isDirty) {
      requestRecovery("sign-out");
      return;
    }
    onSignOut();
  }

  function confirmRecovery() {
    const action = recoveryAction;
    if (!action) {
      return;
    }
    if (action === "latest") {
      void loadLatestDraft();
    } else if (action === "revert") {
      revertChanges();
      restoreRecoveryFocus();
    } else if (action === "exit") {
      setRecoveryAction(null);
      router.push("/");
    } else {
      setRecoveryAction(null);
      onSignOut();
    }
  }

  function downloadBackup() {
    setActionsOpen(false);
    const url = URL.createObjectURL(
      new Blob([serializeCourseDocument(document)], {
        type: "application/json",
      }),
    );
    const link = window.document.createElement("a");
    link.download = `${document.courseId}.draft-r${currentRevision.revision}.json`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
  }

  function summarizePublication(
    publication: ReturnType<typeof persistedCoursePublicationSchema.parse>,
  ): CoursePublicationSummary {
    return {
      publicationId: publication.publicationId,
      publishedAt: publication.publishedAt,
      publishedByUserId: publication.publishedByUserId,
      revision: publication.revision,
    };
  }

  /**
   * Publishing a course with a leaderboard asks first whether to keep it;
   * its first publication always starts one, and the sandbox has none.
   */
  function requestPublish() {
    if (
      isRaceCourseId(currentRevision.courseId) &&
      currentRevision.publication
    ) {
      recoveryFocusRef.current =
        window.document.activeElement instanceof HTMLElement
          ? window.document.activeElement
          : null;
      setActionsOpen(false);
      setPublishDialogOpen(true);
      return;
    }
    void publishDraft();
  }

  function closePublishDialog() {
    setPublishDialogOpen(false);
    restoreRecoveryFocus();
  }

  async function publishDraft(newLeaderboard?: boolean) {
    setPublishDialogOpen(false);
    if (
      operationPendingRef.current ||
      history.isDirty ||
      currentRevision.publication?.revision === currentRevision.revision
    ) {
      if (restoreFocusAfterOperationRef.current) {
        restoreFocusAfterOperationRef.current = false;
        restoreRecoveryFocus();
      }
      return;
    }
    operationPendingRef.current = true;
    setOperationPending(true);
    setPublicationAction({ status: "publishing" });
    setActionsOpen(false);

    try {
      const response = await fetch(
        `/api/admin/courses/${currentRevision.courseId}/publication`,
        {
          body: JSON.stringify({
            expectedPublicationId:
              currentRevision.publication?.publicationId ?? null,
            newLeaderboard,
            revision: currentRevision.revision,
          }),
          credentials: "include",
          headers: { "content-type": "application/json" },
          method: "POST",
        },
      );

      if (response.status === 409) {
        setPublicationAction({
          message:
            "Another administrator published this course first. Reload the latest draft status before publishing again.",
          status: "error",
        });
        return;
      }
      if (!response.ok) {
        throw new Error("The draft could not be published.");
      }

      const publication = persistedCoursePublicationSchema.parse(
        await response.json(),
      );
      setCurrentRevision((current) => ({
        ...current,
        publication: summarizePublication(publication),
      }));
      setPublicationAction({ revision: publication.revision, status: "success" });
    } catch {
      setPublicationAction({
        message: "The saved draft could not be published. It remains private.",
        status: "error",
      });
    } finally {
      operationPendingRef.current = false;
      setOperationPending(false);
    }
  }

  function closeMobilePanel() {
    const trigger =
      mobilePanel === "course"
        ? coursePanelButtonRef.current
        : inspectorPanelButtonRef.current;

    setMobilePanel(null);
    requestAnimationFrame(() => trigger?.focus());
  }

  function closePanelToViewport() {
    if (!mobilePanel) {
      return;
    }

    setMobilePanel(null);
    requestAnimationFrame(() => {
      window.document
        .querySelector<HTMLCanvasElement>("[data-testid='course-editor-canvas']")
        ?.focus();
    });
  }

  function handleMobilePanelKeyDown(
    event: React.KeyboardEvent<HTMLDivElement>,
  ) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeMobilePanel();
      return;
    }

    if (event.key !== "Tab") {
      return;
    }

    const focusable = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (focusable.length === 0) {
      event.preventDefault();
      event.currentTarget.focus();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && window.document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && window.document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const canDelete =
    !multipleObjectsSelected &&
    (selection.kind === "object" ||
      (selection.kind === "checkpoint" && document.checkpoints.length > 1));
  void historyVersion;

  const { controllerConnected, viewportEngaged } = useEditorController({
    contextKey: [
      actionsOpen ? "actions" : "",
      cameraHelpOpen ? "help" : "",
      mobilePanel ?? "",
      recoveryAction ?? "",
      publishDialogOpen ? "publish" : "",
    ].join(":"),
    disabled: operationPending || signOutPending,
    onAxisCycle: (direction) => {
      const axes = ["x", "y", "z"] as const;
      setControllerAxis((axis) => {
        const index = axes.indexOf(axis);
        return axes[(index + direction + axes.length) % axes.length];
      });
    },
    onBack: () => {
      if (actionsOpen) {
        setActionsOpen(false);
        actionsButtonRef.current?.focus();
        return true;
      }
      if (cameraHelpOpen) {
        setCameraHelpOpen(false);
        return true;
      }
      if (mobilePanel) {
        closeMobilePanel();
        return true;
      }
      return false;
    },
    onFrame: () => setFrameRequest((request) => request + 1),
    onHelp: () => setCameraHelpOpen((open) => !open),
    onToolCycle: (direction) => {
      const tools: CourseEditorTool[] = multipleObjectsSelected
        ? ["translate"]
        : scaleUnavailable
          ? ["translate", "rotate"]
          : ["translate", "rotate", "scale"];
      setTool((current) => {
        const index = Math.max(0, tools.indexOf(current));
        return tools[(index + direction + tools.length) % tools.length];
      });
    },
    onTransformDirection: (direction) => {
      if (tool === "translate") {
        const step =
          viewportControllerRef.current?.resolveTranslationStep(direction);
        if (!step) return;
        setControllerAxis(step.axis);
        nudge("position", step.axis, step.sign * EDITOR_TRANSLATE_SNAP);
      } else if (tool === "rotate" && !multipleObjectsSelected) {
        const sign = direction === "right" || direction === "up" ? 1 : -1;
        nudge("rotation", controllerAxis, sign * EDITOR_ROTATE_SNAP);
      } else if (
        tool === "scale" &&
        !multipleObjectsSelected &&
        !scaleUnavailable
      ) {
        const grow = direction === "right" || direction === "up";
        scaleAxis(controllerAxis, grow ? 1.1 : 1 / 1.1);
      }
    },
    shellRef,
    viewportRef: viewportControllerRef,
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable) ||
        mobilePanel
      ) {
        return;
      }

      if (operationPendingRef.current || modalDialogOpen) {
        return;
      }

      const commandKey = event.ctrlKey || event.metaKey;
      if (commandKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (history.isDirty) {
          void saveDraft();
        }
        return;
      } else if (commandKey && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) {
          redo();
        } else {
          undo();
        }
        return;
      } else if (commandKey && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redo();
        return;
      }

      const unmodifiedShortcut =
        !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
      if (unmodifiedShortcut && event.key === "1") {
        setTool("translate");
        return;
      } else if (
        unmodifiedShortcut &&
        event.key === "2" &&
        !multipleObjectsSelected
      ) {
        setTool("rotate");
        return;
      } else if (
        unmodifiedShortcut &&
        event.key === "3" &&
        !multipleObjectsSelected &&
        !scaleUnavailable
      ) {
        setTool("scale");
        return;
      }

      const viewportFocused =
        target instanceof HTMLCanvasElement &&
        target.dataset.testid === "course-editor-canvas";
      if (!viewportFocused) {
        return;
      }

      if (unmodifiedShortcut && event.key.toLowerCase() === "f") {
        setFrameRequest((request) => request + 1);
      } else if ((event.key === "Delete" || event.key === "Backspace") && canDelete) {
        event.preventDefault();
        deleteSelection();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // The handler intentionally rebinds with the current document/history state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    canDelete,
    document,
    history,
    mobilePanel,
    multipleObjectsSelected,
    modalDialogOpen,
    selection,
    selections,
  ]);

  return (
    <main
      className="grid h-[100dvh] min-h-0 w-full min-w-0 max-w-full grid-rows-[auto_auto_minmax(0,1fr)] overflow-hidden bg-titan-black font-mono text-titan-ice"
      data-testid="course-editor-shell"
      ref={shellRef}
    >
      <header
        className="relative z-50 flex min-h-14 items-center gap-1 border-b border-titan-ice/15 bg-titan-panel px-2 py-2 sm:gap-2 sm:px-4"
        data-editor-controller-region="header"
        inert={courseModalOpen || modalDialogOpen}
      >
        <button
          aria-label="Exit course editor"
          className="mr-1 shrink-0 border border-titan-ice/20 px-2 py-2 text-[0.68rem] font-bold uppercase tracking-[0.12em] text-titan-ice/74 hover:border-titan-hazard hover:text-titan-hazard focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-titan-hazard sm:px-3"
          disabled={operationPending}
          type="button"
          onClick={requestExit}
        >
          <span aria-hidden="true" className="sm:hidden">←</span>
          <span className="hidden sm:inline">Exit</span>
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[0.65rem] font-bold uppercase tracking-[0.18em] text-titan-hazard">
            Course Editor
          </p>
          <p className="truncate text-sm font-bold text-titan-ice">
            {document.name}
          </p>
        </div>
        <span
          className="hidden border border-titan-ice/15 bg-titan-black/40 px-3 py-2 text-[0.65rem] font-bold uppercase tracking-[0.12em] text-titan-muted sm:inline-flex"
          data-testid="editor-revision"
        >
          Draft r{currentRevision.revision} · Published {currentRevision.publication
            ? `r${currentRevision.publication.revision}`
            : "none"}
        </span>
        <button
          aria-label="Undo"
          className="editor-tool-button"
          disabled={!history.canUndo || operationPending}
          type="button"
          onClick={undo}
        >
          ↶
        </button>
        <button
          aria-label="Redo"
          className="editor-tool-button"
          disabled={!history.canRedo || operationPending}
          type="button"
          onClick={redo}
        >
          ↷
        </button>
        <span
          className={`hidden text-[0.65rem] font-bold uppercase tracking-[0.12em] lg:inline ${
            history.isDirty ? "text-titan-hazard" : "text-titan-muted"
          }`}
        >
          {history.isDirty ? "Unsaved changes" : "Draft saved"}
        </span>
        <ToolbarIconButton
          disabled={!history.isDirty || operationPending}
          label="Save draft"
          tooltip={
            draftAction.status === "saving"
              ? "Saving draft…"
              : history.isDirty
                ? "Save private draft (Ctrl/Cmd+S)"
                : "Draft is saved"
          }
          onClick={() => void saveDraft()}
        >
          <EditorToolbarIcon name="save" />
        </ToolbarIconButton>
        <div className="hidden sm:block">
          <ToolbarIconButton
            disabled={
              history.isDirty ||
              operationPending ||
              currentRevision.publication?.revision === currentRevision.revision
            }
            label="Publish saved draft"
            tooltip={
              publicationAction.status === "publishing"
                ? `Publishing draft r${currentRevision.revision}…`
                : history.isDirty
                  ? "Save the draft before publishing"
                  : currentRevision.publication?.revision ===
                      currentRevision.revision
                    ? `Draft r${currentRevision.revision} is published`
                    : `Publish draft r${currentRevision.revision} to the guest course`
            }
            onClick={requestPublish}
          >
            <EditorToolbarIcon name="publish" />
          </ToolbarIconButton>
        </div>
        <div className="relative" ref={actionsContainerRef}>
          <button
            aria-controls="course-actions-list"
            aria-expanded={actionsOpen}
            aria-label="Course actions"
            className="editor-tool-button"
            disabled={operationPending}
            ref={actionsButtonRef}
            type="button"
            onClick={() => setActionsOpen((open) => !open)}
          >
            ⋯
          </button>
          {actionsOpen ? (
            <div
              className="absolute right-0 top-[calc(100%+0.5rem)] z-40 grid w-56 border border-titan-ice/20 bg-titan-black/98 p-1 shadow-[0_18px_55px_rgb(0_0_0/0.65)]"
              id="course-actions-list"
            >
              <CourseAction
                label="Revert changes"
                onClick={() => requestRecovery("revert")}
              />
              <CourseAction
                label="Load latest draft"
                onClick={() => requestRecovery("latest")}
              />
              <CourseAction label="Download backup" onClick={downloadBackup} />
              <div className="sm:hidden">
                <CourseAction
                  disabled={
                    history.isDirty ||
                    currentRevision.publication?.revision ===
                      currentRevision.revision
                  }
                  description={
                    history.isDirty
                      ? "Save the draft before publishing"
                      : currentRevision.publication?.revision ===
                          currentRevision.revision
                        ? `Draft r${currentRevision.revision} is already live`
                        : `Make draft r${currentRevision.revision} the guest course`
                  }
                  label={
                    history.isDirty
                      ? "Save before publishing"
                      : currentRevision.publication?.revision ===
                          currentRevision.revision
                        ? `Draft r${currentRevision.revision} is published`
                        : "Publish saved draft"
                  }
                  onClick={requestPublish}
                />
                <CourseAction
                  disabled={signOutPending}
                  label={signOutPending ? "Signing out…" : "Sign out"}
                  onClick={requestSignOut}
                />
              </div>
            </div>
          ) : null}
        </div>
        <button
          className="hidden border border-titan-ice/20 px-3 py-2 text-[0.65rem] font-bold uppercase tracking-[0.12em] text-titan-ice/72 hover:border-titan-hazard hover:text-titan-hazard focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-titan-hazard sm:inline-flex"
          disabled={signOutPending || operationPending}
          type="button"
          onClick={requestSignOut}
        >
          {signOutPending ? "Signing out..." : "Sign out"}
        </button>
      </header>

      <div
        className="min-w-0 max-w-full overflow-hidden"
        data-editor-controller-region="toolbar"
        data-testid="editor-toolbar-shell"
        inert={courseModalOpen || modalDialogOpen || operationPending}
      >
        <EditorToolbar
          additiveSelectionEnabled={additiveSelectionEnabled}
          realSizeSelected={realSizeSelected}
          collisionVisible={collisionVisible}
          curveSelected={curveSelected}
          cameraHelpOpen={cameraHelpOpen}
          controllerAxis={controllerAxis}
          controllerConnected={controllerConnected}
          multipleObjectsSelected={multipleObjectsSelected}
          selection={selection}
          snapEnabled={snapEnabled}
          tool={tool}
          roofsHidden={roofsHidden}
          onCollisionToggle={() => setCollisionVisible((visible) => !visible)}
          onRoofsToggle={() => setRoofsHidden((hidden) => !hidden)}
          onCameraHelpToggle={() => setCameraHelpOpen((open) => !open)}
          onAdditiveSelectionToggle={() =>
            setAdditiveSelectionEnabled((enabled) => !enabled)
          }
          onFrame={() => setFrameRequest((request) => request + 1)}
          onSnapToggle={() => setSnapEnabled((enabled) => !enabled)}
          onToolChange={setTool}
        />
      </div>

      <div
        className={`editor-mobile-workspace relative flex min-h-0 w-full min-w-0 max-w-full flex-col overflow-hidden lg:grid lg:grid-cols-[17rem_minmax(0,1fr)_20rem] lg:grid-rows-1 ${
          mobilePanel === "inspector"
            ? "editor-mobile-workspace-inspector"
            : ""
        }`}
        inert={modalDialogOpen || operationPending}
      >
        <EditorPanel
          className="hidden border-r lg:flex"
          controllerRegion="course"
          inert={courseModalOpen}
          title="Course"
        >
          <CoursePanel
            document={document}
            selections={selections}
            onAddCheckpoint={addCheckpoint}
            onAddPreset={addPreset}
            onLightingReset={resetLighting}
            onMirrorAngleChange={commitMirrorAngle}
            onSectionToggle={toggleSection}
            sectionOpen={sectionOpen}
            onSelect={selectCourseItem}
          />
        </EditorPanel>

        <section
          className="relative min-h-0 min-w-0 flex-1 overflow-hidden"
          data-editor-controller-region="viewport"
          inert={courseModalOpen}
        >
          <CourseEditorCanvas
            collisionVisible={collisionVisible}
            document={document}
            frameRequest={frameRequest}
            roofsHidden={roofsHidden}
            selections={selections}
            snapEnabled={snapEnabled}
            tool={tool}
            onDocumentChange={commitDocument}
            onSelectionChange={selectCourseItem}
            ref={viewportControllerRef}
          />

          {controllerConnected ? (
            <div
              className="pointer-events-none absolute bottom-16 left-1/2 z-10 -translate-x-1/2 border border-titan-blue/45 bg-titan-black/88 px-3 py-2 text-center text-[0.6rem] font-bold uppercase tracking-[0.1em] text-titan-ice/82 shadow-[0_10px_35px_rgb(0_0_0/0.45)] lg:bottom-3"
              data-testid="course-controller-status"
            >
              {viewportEngaged
                ? `Controller viewport · ${tool} ${controllerAxis.toUpperCase()} · B exits`
                : "Controller ready · focus viewport and press A"}
            </div>
          ) : null}
          {viewportEngaged ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-1/2 z-10 h-5 w-5 -translate-x-1/2 -translate-y-1/2 before:absolute before:left-1/2 before:top-0 before:h-full before:w-px before:-translate-x-1/2 before:bg-titan-hazard/80 after:absolute after:left-0 after:top-1/2 after:h-px after:w-full after:-translate-y-1/2 after:bg-titan-hazard/80"
              data-testid="course-controller-reticle"
            />
          ) : null}

          {cameraHelpOpen ? (
            <section
              aria-label="Camera controls"
              className="absolute left-3 top-3 z-10 grid w-[min(19rem,calc(100%-1.5rem))] gap-3 border border-titan-ice/24 bg-titan-black/92 p-3 text-[0.68rem] shadow-[0_16px_50px_rgb(0_0_0/0.55)] backdrop-blur"
              id="camera-controls-help"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-bold uppercase tracking-[0.14em] text-titan-hazard">
                  Camera controls
                </h2>
                <button
                  aria-label="Close camera controls"
                  className="grid h-8 w-8 place-items-center border border-titan-ice/20 text-titan-ice/78 hover:border-titan-hazard hover:text-titan-hazard"
                  data-controller-default="true"
                  data-editor-controller-back="true"
                  type="button"
                  onClick={() => setCameraHelpOpen(false)}
                >
                  ×
                </button>
              </div>
              <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-titan-ice/82">
                <span className="font-bold uppercase text-titan-muted">Touch</span>
                <span>1 finger orbit · 2 finger pan · pinch zoom</span>
                <span className="font-bold uppercase text-titan-muted">Mouse</span>
                <span>Right-drag orbit · Shift-drag pan · wheel zoom</span>
                <span className="font-bold uppercase text-titan-muted">Pad</span>
                <span>
                  A engage/select · sticks pan/orbit · triggers zoom · LB/RB
                  tool · X axis · Y frame · D-pad transform · B exit
                </span>
              </div>
              <p className="text-titan-muted">
                Controller input is best-effort for spatial editing; use pointer
                or numeric fields for precise freeform changes.
              </p>
            </section>
          ) : null}

          <div className="absolute bottom-3 left-16 right-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:left-3 lg:hidden">
            <button
              className="editor-mobile-panel-button min-w-0 overflow-hidden text-ellipsis whitespace-nowrap !px-2"
              ref={coursePanelButtonRef}
              type="button"
              onClick={() => setMobilePanel("course")}
            >
              Course
            </button>
            <span className="whitespace-nowrap border border-titan-ice/15 bg-titan-black/78 px-2 py-2 text-[0.58rem] font-bold uppercase tracking-[0.08em] text-titan-muted backdrop-blur">
              {history.isDirty
                ? "Unsaved"
                : `D${currentRevision.revision} · P${currentRevision.publication?.revision ?? "—"}`}
            </span>
            <button
              aria-label={mobilePanel === "inspector" ? "Hide inspector" : "Inspector"}
              className="editor-mobile-panel-button min-w-0 overflow-hidden text-ellipsis whitespace-nowrap !px-2"
              ref={inspectorPanelButtonRef}
              type="button"
              onClick={() => {
                setMobilePanel((panel) =>
                  panel === "inspector" ? null : "inspector",
                );
                requestAnimationFrame(() =>
                  setFrameRequest((request) => request + 1),
                );
              }}
            >
              {mobilePanel === "inspector" ? "Hide" : "Inspect"}
            </button>
          </div>
        </section>

        <EditorPanel
          className="hidden border-l lg:flex"
          controllerRegion="inspector"
          inert={courseModalOpen}
          title="Inspector"
        >
          <Inspector
            canDelete={canDelete}
            geometry={selectedGeometry}
            objectName={selectedObject?.label ?? selectedObject?.id ?? null}
            placement={selectedPlacement}
            arc={
              selectedObject?.visual.shape === "arc"
                ? selectedObject.visual.arc
                : null
            }
            scalable={!realSizeSelected}
            transformRule={transformRule}
            selection={selection}
            selectionCount={selections.length}
            groupPosition={selectedGroupPosition}
            sectionOpen={sectionOpen}
            onDelete={deleteSelection}
            onNudge={nudge}
            onArc={resizeArc}
            onPlace={placeObject}
            onRename={renameObject}
            onScale={scaleAxis}
            onSectionToggle={toggleSection}
          />
        </EditorPanel>

        {mobilePanel === "inspector" ? (
          <aside
            aria-label="Inspector"
            className="editor-mobile-inspector z-10 flex h-[46dvh] min-h-56 min-w-0 shrink-0 flex-col overflow-hidden border-t border-titan-ice/24 bg-titan-panel shadow-[0_-18px_60px_rgb(0_0_0/0.5)] lg:hidden"
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                closeMobilePanel();
              }
            }}
            data-editor-controller-region="inspector"
          >
            <div className="flex min-h-12 shrink-0 items-center justify-between border-b border-titan-ice/15 px-4 py-2">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-[0.18em] text-titan-hazard">
                  Inspector
                </h2>
                <p className="mt-0.5 max-w-[15rem] truncate text-[0.6rem] uppercase tracking-[0.1em] text-titan-muted">
                  Editing {multipleObjectsSelected
                    ? `${selections.length} objects`
                    : selectedObject?.label ?? selection.id}
                </p>
              </div>
              <button
                aria-label="Close panel"
                className="editor-tool-button"
                data-controller-default="true"
                data-editor-controller-back="true"
                ref={closePanelButtonRef}
                type="button"
                onClick={closeMobilePanel}
              >
                ×
              </button>
            </div>
            <div className="min-h-0 min-w-0 flex-1 overscroll-contain overflow-y-auto overflow-x-hidden p-4">
              <Inspector
                canDelete={canDelete}
                geometry={selectedGeometry}
                objectName={selectedObject?.label ?? selectedObject?.id ?? null}
                placement={selectedPlacement}
                arc={
                  selectedObject?.visual.shape === "arc"
                    ? selectedObject.visual.arc
                    : null
                }
                scalable={!realSizeSelected}
                transformRule={transformRule}
                selection={selection}
                selectionCount={selections.length}
                groupPosition={selectedGroupPosition}
                sectionOpen={sectionOpen}
                onDelete={deleteSelection}
                onNudge={nudge}
                onArc={resizeArc}
                onPlace={placeObject}
                onRename={renameObject}
                onScale={scaleAxis}
                onSectionToggle={toggleSection}
              />
            </div>
          </aside>
        ) : null}

        {courseModalOpen ? (
          <>
            <button
              aria-label="Dismiss panel"
              className="fixed inset-0 z-20 cursor-default bg-titan-black/66 lg:hidden"
              type="button"
              onClick={closeMobilePanel}
            />
            <div
              aria-labelledby="mobile-editor-panel-title"
              aria-modal="true"
              className="fixed inset-x-0 bottom-0 z-30 mx-auto flex max-h-[82dvh] min-h-0 w-full min-w-0 max-w-xl flex-col overflow-hidden border-t border-titan-ice/24 bg-titan-panel shadow-[0_-20px_80px_rgb(0_0_0/0.72)] sm:bottom-4 sm:border lg:hidden"
              role="dialog"
              tabIndex={-1}
              data-editor-controller-region="course-dialog"
              onKeyDown={handleMobilePanelKeyDown}
            >
            <div className="flex min-h-14 shrink-0 items-center justify-between border-b border-titan-ice/15 px-4 py-2">
              <h2
                className="text-xs font-bold uppercase tracking-[0.18em] text-titan-hazard"
                id="mobile-editor-panel-title"
              >
                Course
              </h2>
              <button
                aria-label="Close panel"
                className="editor-tool-button"
                data-controller-default="true"
                data-editor-controller-back="true"
                ref={closePanelButtonRef}
                type="button"
                onClick={closeMobilePanel}
              >
                ×
              </button>
            </div>
            <div className="min-h-0 min-w-0 flex-1 overscroll-contain overflow-y-auto overflow-x-hidden p-4">
              <CoursePanel
                document={document}
                selections={selections}
                onAddCheckpoint={addCheckpoint}
                onAddPreset={addPreset}
                onLightingReset={resetLighting}
                onMirrorAngleChange={commitMirrorAngle}
                onSectionToggle={toggleSection}
                sectionOpen={sectionOpen}
                onSelect={(nextSelection, additive) => {
                  selectCourseItem(nextSelection, additive);
                  if (!(additive || additiveSelectionEnabled)) {
                    closePanelToViewport();
                  }
                }}
              />
            </div>
          </div>
          </>
        ) : null}
      </div>

      {(draftAction.status === "conflict" || draftAction.status === "error") &&
      !recoveryAction ? (
        <DraftStatusBanner
          state={draftAction}
          onDismiss={() => setDraftAction({ status: "idle" })}
          onDownload={downloadBackup}
          onLoadLatest={() => requestRecovery("latest")}
        />
      ) : null}

      {publicationAction.status !== "idle" ? (
        <PublicationStatusBanner
          state={publicationAction}
          onDismiss={() => setPublicationAction({ status: "idle" })}
          onReload={() => {
            setPublicationAction({ status: "idle" });
            void loadLatestDraft();
          }}
        />
      ) : null}

      {recoveryAction ? (
        <RecoveryDialog
          action={recoveryAction}
          onCancel={cancelRecovery}
          onConfirm={confirmRecovery}
        />
      ) : null}
      {publishDialogOpen ? (
        <PublishDialog
          courseId={currentRevision.courseId}
          revision={currentRevision.revision}
          onCancel={closePublishDialog}
          onConfirm={(newLeaderboard) => {
            // Focus returns once publishing ends and the toolbar is enabled.
            restoreFocusAfterOperationRef.current = true;
            void publishDraft(newLeaderboard);
          }}
        />
      ) : null}
    </main>
  );
}

function CourseAction({
  description,
  disabled = false,
  label,
  onClick,
}: {
  description?: string;
  disabled?: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      className="grid min-h-10 gap-0.5 px-3 py-2 text-left text-[0.65rem] font-bold uppercase tracking-[0.08em] text-titan-ice/78 hover:bg-titan-ice/8 hover:text-titan-hazard disabled:cursor-not-allowed disabled:text-titan-muted/55 disabled:hover:bg-transparent"
      disabled={disabled}
      type="button"
      onClick={onClick}
    >
      <span>{label}</span>
      {description ? (
        <span className="text-[0.56rem] normal-case tracking-normal text-titan-muted/80">
          {description}
        </span>
      ) : null}
    </button>
  );
}

function PublicationStatusBanner({
  onDismiss,
  onReload,
  state,
}: {
  onDismiss: () => void;
  onReload: () => void;
  state: Exclude<PublicationActionState, { status: "idle" }>;
}) {
  const isError = state.status === "error";
  return (
    <section
      className={`fixed inset-x-3 bottom-20 z-[60] mx-auto grid max-w-2xl gap-3 border bg-titan-black/98 p-4 shadow-[0_18px_70px_rgb(0_0_0/0.75)] sm:grid-cols-[1fr_auto] lg:bottom-3 ${
        isError ? "border-titan-rust/70" : "border-titan-hazard/60"
      }`}
      data-testid="publication-status"
      role={isError ? "alert" : "status"}
    >
      <div>
        <p
          className={`font-mono text-xs font-bold uppercase tracking-[0.12em] ${
            isError ? "text-titan-rust" : "text-titan-hazard"
          }`}
        >
          {state.status === "publishing"
            ? "Publishing course"
            : state.status === "success"
              ? "Course published"
              : "Publication failed"}
        </p>
        <p className="mt-1 text-sm text-titan-ice/78">
          {state.status === "publishing"
            ? "Making the saved draft available to guest racing…"
            : state.status === "success"
              ? `Draft r${state.revision} is now available to guest racing.`
              : state.message}
        </p>
      </div>
      {state.status !== "publishing" ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {isError ? (
            <button
              className="min-h-10 border border-titan-ice/22 px-3 font-mono text-[0.65rem] font-bold uppercase tracking-[0.08em] text-titan-ice/78 hover:border-titan-hazard hover:text-titan-hazard"
              type="button"
              onClick={onReload}
            >
              Reload status
            </button>
          ) : null}
          <button
            aria-label="Dismiss publication message"
            className="editor-tool-button"
            type="button"
            onClick={onDismiss}
          >
            ×
          </button>
        </div>
      ) : null}
    </section>
  );
}

function DraftStatusBanner({
  onDismiss,
  onDownload,
  onLoadLatest,
  state,
}: {
  onDismiss: () => void;
  onDownload: () => void;
  onLoadLatest: () => void;
  state: Extract<DraftActionState, { status: "conflict" | "error" }>;
}) {
  return (
    <section
      className="fixed inset-x-3 bottom-3 z-50 mx-auto grid max-w-2xl gap-3 border border-titan-rust/70 bg-titan-black/98 p-4 shadow-[0_18px_70px_rgb(0_0_0/0.75)] sm:grid-cols-[1fr_auto]"
      role="alert"
    >
      <div>
        <p className="font-mono text-xs font-bold uppercase tracking-[0.12em] text-titan-rust">
          {state.status === "conflict" ? "Newer draft found" : "Draft action failed"}
        </p>
        <p className="mt-1 text-sm text-titan-ice/78">
          {state.status === "conflict"
            ? "Another saved draft exists. Your local changes are intact. Download a backup or load the latest draft."
            : state.message}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button className="min-h-10 border border-titan-ice/22 px-3 font-mono text-[0.65rem] font-bold uppercase tracking-[0.08em] text-titan-ice/78 hover:border-titan-hazard hover:text-titan-hazard" type="button" onClick={onDownload}>
          Download backup
        </button>
        {state.status === "conflict" ? (
          <button className="min-h-10 border border-titan-ice/22 px-3 font-mono text-[0.65rem] font-bold uppercase tracking-[0.08em] text-titan-ice/78 hover:border-titan-hazard hover:text-titan-hazard" type="button" onClick={onLoadLatest}>
            Load latest draft
          </button>
        ) : null}
        <button
          aria-label="Dismiss draft message"
          className="editor-tool-button"
          type="button"
          onClick={onDismiss}
        >
          ×
        </button>
      </div>
    </section>
  );
}

function RecoveryDialog({
  action,
  onCancel,
  onConfirm,
}: {
  action: RecoveryAction;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const actionLabel =
    action === "latest"
      ? "Load latest draft"
      : action === "revert"
        ? "Revert changes"
        : action === "exit"
          ? "Exit editor"
          : "Sign out";
  const description =
    action === "latest"
      ? "Loading the latest saved draft replaces your local unsaved work. Download a backup first if you may need it."
      : action === "revert"
        ? "Reverting restores the last loaded or saved draft and removes your local unsaved work."
        : action === "exit"
          ? "Exiting now removes your local unsaved work. Save a draft or keep editing if you may need it."
          : "Signing out now removes your local unsaved work. Save a draft or keep editing if you may need it.";
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelButtonRef.current?.focus();
  }, []);

  return (
    <div
      className="fixed inset-0 z-[60] grid place-items-center bg-titan-black/74 p-4"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onCancel();
          return;
        }
        if (event.key !== "Tab") {
          return;
        }
        const focusable = Array.from(
          event.currentTarget.querySelectorAll<HTMLButtonElement>(
            "button:not(:disabled)",
          ),
        );
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && window.document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && window.document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
    >
      <section
        aria-labelledby="recovery-dialog-title"
        aria-modal="true"
        className="grid w-full max-w-md gap-5 border border-titan-ice/24 bg-titan-panel p-5 shadow-[0_24px_90px_rgb(0_0_0/0.8)]"
        role="dialog"
      >
        <div>
          <h2
            className="font-mono text-sm font-bold uppercase tracking-[0.12em] text-titan-hazard"
            id="recovery-dialog-title"
          >
            Discard unsaved changes?
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-titan-ice/76">
            {description}
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            className="min-h-10 border border-titan-ice/22 px-3 font-mono text-[0.65rem] font-bold uppercase tracking-[0.08em] text-titan-ice/78 hover:border-titan-hazard hover:text-titan-hazard"
            data-controller-default="true"
            data-editor-controller-back="true"
            ref={cancelButtonRef}
            type="button"
            onClick={onCancel}
          >
            Keep editing
          </button>
          <button
            className="min-h-10 border border-titan-rust/65 bg-titan-rust/8 px-3 font-mono text-[0.65rem] font-bold uppercase tracking-[0.08em] text-titan-rust"
            type="button"
            onClick={onConfirm}
          >
            {actionLabel}
          </button>
        </div>
      </section>
    </div>
  );
}

const currentBoardSchema = z.object({
  leaderboard: z
    .object({ number: z.number().int(), racers: z.number().int() })
    .nullable(),
});

/** Asks whether a publication keeps the course's leaderboard. */
function PublishDialog({
  courseId,
  onCancel,
  onConfirm,
  revision,
}: {
  courseId: string;
  onCancel: () => void;
  onConfirm: (newLeaderboard: boolean) => void;
  revision: number;
}) {
  const [newLeaderboard, setNewLeaderboard] = useState(false);
  const [board, setBoard] = useState<
    | { status: "loading" }
    | { status: "unavailable" }
    | {
        leaderboard: z.infer<typeof currentBoardSchema>["leaderboard"];
        status: "ready";
      }
  >({ status: "loading" });
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const hintId = useId();

  useEffect(() => {
    cancelButtonRef.current?.focus();
    let active = true;
    void fetch(`/api/admin/courses/${courseId}/publication`, {
      cache: "no-store",
      credentials: "include",
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("unavailable");
        const { leaderboard } = currentBoardSchema.parse(await response.json());
        if (active) setBoard({ leaderboard, status: "ready" });
      })
      .catch(() => {
        if (active) setBoard({ status: "unavailable" });
      });
    return () => {
      active = false;
    };
  }, [courseId]);

  const boardNote =
    board.status === "loading"
      ? "Checking the leaderboard…"
      : board.status === "unavailable"
        ? "The leaderboard couldn't be checked."
        : board.leaderboard
          ? `Leaderboard ${board.leaderboard.number} has ${board.leaderboard.racers} ${
              board.leaderboard.racers === 1 ? "racer" : "racers"
            }.`
          : "The leaderboard has no times yet.";

  return (
    <div
      className="fixed inset-0 z-[60] grid place-items-center bg-titan-black/74 p-4"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onCancel();
          return;
        }
        if (event.key !== "Tab") {
          return;
        }
        const focusable = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            "button:not(:disabled), input:not(:disabled)",
          ),
        );
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && window.document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && window.document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
    >
      <section
        aria-describedby="publish-dialog-board"
        aria-labelledby="publish-dialog-title"
        aria-modal="true"
        className="grid w-full max-w-md gap-5 border border-titan-ice/24 bg-titan-panel p-5 shadow-[0_24px_90px_rgb(0_0_0/0.8)]"
        role="dialog"
      >
        <div>
          <h2
            className="font-mono text-sm font-bold uppercase tracking-[0.12em] text-titan-hazard"
            id="publish-dialog-title"
          >
            Publish draft r{revision}?
          </h2>
          <p
            className="mt-2 text-sm leading-relaxed text-titan-ice/76"
            id="publish-dialog-board"
            role="status"
          >
            {boardNote}
          </p>
        </div>
        <label className="grid cursor-pointer grid-cols-[auto_1fr] items-start gap-3">
          <input
            aria-describedby={hintId}
            checked={newLeaderboard}
            className="mt-0.5 size-4 accent-titan-hazard"
            type="checkbox"
            onChange={(event) => setNewLeaderboard(event.target.checked)}
          />
          <span className="grid gap-1">
            <span className="font-mono text-xs font-bold uppercase tracking-[0.1em] text-titan-ice">
              Start a new leaderboard
            </span>
            <span className="text-xs leading-relaxed text-titan-ice/66" id={hintId}>
              {newLeaderboard
                ? "Racers start on an empty leaderboard, and the current one becomes its previous version."
                : "Times on the current leaderboard carry over. Tick this for changes that affect lap times."}
            </span>
          </span>
        </label>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            className="min-h-10 border border-titan-ice/22 px-3 font-mono text-[0.65rem] font-bold uppercase tracking-[0.08em] text-titan-ice/78 hover:border-titan-hazard hover:text-titan-hazard"
            data-controller-default="true"
            data-editor-controller-back="true"
            ref={cancelButtonRef}
            type="button"
            onClick={onCancel}
          >
            Keep editing
          </button>
          <button
            className="min-h-10 border border-titan-hazard/65 bg-titan-hazard/8 px-3 font-mono text-[0.65rem] font-bold uppercase tracking-[0.08em] text-titan-hazard"
            type="button"
            onClick={() => onConfirm(newLeaderboard)}
          >
            Publish draft r{revision}
          </button>
        </div>
      </section>
    </div>
  );
}

function EditorToolbar({
  additiveSelectionEnabled,
  realSizeSelected,
  cameraHelpOpen,
  collisionVisible,
  controllerAxis,
  controllerConnected,
  curveSelected,
  multipleObjectsSelected,
  onAdditiveSelectionToggle,
  onCameraHelpToggle,
  onCollisionToggle,
  onFrame,
  onRoofsToggle,
  onSnapToggle,
  onToolChange,
  roofsHidden,
  selection,
  snapEnabled,
  tool,
}: {
  additiveSelectionEnabled: boolean;
  realSizeSelected: boolean;
  cameraHelpOpen: boolean;
  collisionVisible: boolean;
  controllerAxis: "x" | "y" | "z";
  controllerConnected: boolean;
  curveSelected: boolean;
  multipleObjectsSelected: boolean;
  onAdditiveSelectionToggle: () => void;
  onCameraHelpToggle: () => void;
  onCollisionToggle: () => void;
  onFrame: () => void;
  onRoofsToggle: () => void;
  onSnapToggle: () => void;
  onToolChange: (tool: CourseEditorTool) => void;
  roofsHidden: boolean;
  selection: CourseEditorSelection;
  snapEnabled: boolean;
  tool: CourseEditorTool;
}) {
  return (
    <div className="flex min-h-12 items-center gap-2 overflow-x-auto border-b border-titan-ice/15 bg-titan-black px-3 py-2">
      {(["translate", "rotate", "scale"] as const).map((candidate) => (
        <ToolbarIconButton
          active={tool === candidate}
          disabled={
            (multipleObjectsSelected && candidate !== "translate") ||
            (candidate === "scale" &&
              (selection.kind === "start" || curveSelected || realSizeSelected))
          }
          key={candidate}
          label={
            candidate === "translate"
              ? "Move"
              : candidate.charAt(0).toUpperCase() + candidate.slice(1)
          }
          tooltip={
            multipleObjectsSelected && candidate !== "translate"
              ? `${candidate === "rotate" ? "Rotation" : "Scaling"} is unavailable for grouped objects`
              : candidate === "translate"
              ? "Move selection (1)"
              : candidate === "rotate"
                ? "Rotate selection (2)"
                : selection.kind === "start"
                  ? "Scale is unavailable for the start position"
                  : curveSelected
                    ? "Size a curve with its Arc controls in the inspector"
                    : realSizeSelected
                      ? "This piece keeps its real size"
                      : "Scale selection by axis (3)"
          }
          onClick={() => onToolChange(candidate)}
        >
          <EditorToolbarIcon name={candidate} />
        </ToolbarIconButton>
      ))}
      {controllerConnected ? (
        <EditorControllerAxisIndicator
          axis={controllerAxis}
          testId="course-controller-axis"
        />
      ) : null}
      <span className="h-7 w-px shrink-0 bg-titan-ice/15 lg:hidden" />
      <span className="lg:hidden">
        <ToolbarIconButton
          active={additiveSelectionEnabled}
          disabled={selection.kind !== "object"}
          label={
            additiveSelectionEnabled
              ? "Done adding to selection"
              : "Add to selection"
          }
          tooltip={
            selection.kind !== "object"
              ? "Select an editable object before building a group"
              : additiveSelectionEnabled
                ? `${multipleObjectsSelected ? "Group selected" : "Select more objects"}; tap Done when finished`
                : "Keep the current object selected and tap more objects to build a group"
          }
          onClick={onAdditiveSelectionToggle}
        >
          <EditorToolbarIcon name="multiSelect" />
        </ToolbarIconButton>
      </span>
      <span className="h-7 w-px shrink-0 bg-titan-ice/15" />
      <ToolbarIconButton
        active={snapEnabled}
        activeClassName="border-titan-blue/60 text-titan-blue"
        label={`Snap ${snapEnabled ? "On" : "Off"}`}
        tooltip={`Snapping ${snapEnabled ? "on" : "off"}: 0.25 m move, 5° rotate, 10% scale`}
        onClick={onSnapToggle}
      >
        <EditorToolbarIcon name="snap" />
        <span
          aria-hidden="true"
          className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full ${
            snapEnabled ? "bg-titan-blue" : "bg-titan-muted/45"
          }`}
        />
      </ToolbarIconButton>
      <ToolbarIconButton
        active={collisionVisible}
        activeClassName="border-titan-orange/60 text-titan-orange"
        label={`${collisionVisible ? "Hide" : "Show"} collision shapes`}
        tooltip={`${collisionVisible ? "Hide" : "Show"} the physics shapes the kart collides with`}
        onClick={onCollisionToggle}
      >
        <EditorToolbarIcon name="collision" />
      </ToolbarIconButton>
      <ToolbarIconButton
        active={roofsHidden}
        activeClassName="border-titan-orange/60 text-titan-orange"
        label={roofsHidden ? "Show roofs" : "Cut away roofs"}
        tooltip={
          roofsHidden
            ? "Show the roofs and other overhead objects again"
            : "Hide roofs and other overhead objects to edit beneath them"
        }
        onClick={onRoofsToggle}
      >
        <EditorToolbarIcon name="cutaway" />
      </ToolbarIconButton>
      <ToolbarIconButton
        label="Frame selection"
        tooltip="Center the camera on the selection (F)"
        onClick={onFrame}
      >
        <EditorToolbarIcon name="frame" />
      </ToolbarIconButton>
      <ToolbarIconButton
        active={cameraHelpOpen}
        controls="camera-controls-help"
        expanded={cameraHelpOpen}
        label="Camera controls"
        tooltip="Camera gestures for mouse and touch"
        onClick={onCameraHelpToggle}
      >
        <EditorToolbarIcon name="help" />
      </ToolbarIconButton>
    </div>
  );
}

function ToolbarIconButton({
  active,
  activeClassName = "border-titan-hazard bg-titan-hazard/10 text-titan-hazard",
  children,
  controls,
  disabled = false,
  expanded,
  label,
  onClick,
  tooltip,
}: {
  active?: boolean;
  activeClassName?: string;
  children: React.ReactNode;
  controls?: string;
  disabled?: boolean;
  expanded?: boolean;
  label: string;
  onClick: () => void;
  tooltip: string;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const tooltipId = useId();
  const [tooltipPosition, setTooltipPosition] = useState<{
    left: number;
    top: number;
  } | null>(null);

  function showTooltip() {
    const bounds = buttonRef.current?.getBoundingClientRect();
    if (!bounds) {
      return;
    }

    setTooltipPosition({
      left: Math.min(
        window.innerWidth - 150,
        Math.max(150, bounds.left + bounds.width / 2),
      ),
      top: bounds.bottom + 8,
    });
  }

  return (
    <>
      <button
        aria-controls={controls}
        aria-describedby={tooltipId}
        aria-disabled={disabled}
        aria-expanded={expanded}
        aria-label={label}
        aria-pressed={active}
        className={`relative grid h-10 w-10 shrink-0 place-items-center border ${
          disabled
            ? "cursor-not-allowed border-titan-ice/12 text-titan-muted/35"
            : active
              ? activeClassName
              : "border-titan-ice/18 text-titan-ice/72 hover:border-titan-ice/40"
        }`}
        ref={buttonRef}
        type="button"
        onBlur={() => setTooltipPosition(null)}
        onClick={() => !disabled && onClick()}
        onFocus={showTooltip}
        onMouseEnter={showTooltip}
        onMouseLeave={() => setTooltipPosition(null)}
      >
        {children}
      </button>
      {tooltipPosition
        ? createPortal(
            <span
              className="pointer-events-none fixed z-[100] w-max max-w-[min(18rem,calc(100vw-1.5rem))] -translate-x-1/2 border border-titan-ice/20 bg-titan-black/96 px-2 py-1.5 text-center text-[0.62rem] font-bold uppercase tracking-[0.08em] text-titan-ice shadow-[0_8px_30px_rgb(0_0_0/0.6)]"
              id={tooltipId}
              role="tooltip"
              style={tooltipPosition}
            >
              {tooltip}
            </span>,
            document.body,
          )
        : (
            <span className="sr-only" id={tooltipId} role="tooltip">
              {tooltip}
            </span>
          )}
    </>
  );
}

function EditorPanel({
  children,
  className,
  controllerRegion,
  inert,
  title,
}: {
  children: React.ReactNode;
  className: string;
  controllerRegion: string;
  inert: boolean;
  title: string;
}) {
  return (
    <aside
      aria-label={title}
      className={`${className} min-h-0 flex-col border-titan-ice/15 bg-titan-panel`}
      data-editor-controller-region={controllerRegion}
      inert={inert}
    >
      <h2 className="border-b border-titan-ice/15 px-4 py-3 text-xs font-bold uppercase tracking-[0.18em] text-titan-hazard">
        {title}
      </h2>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">{children}</div>
    </aside>
  );
}

function CollapsibleSection({
  children,
  open,
  onToggle,
  title,
}: {
  children: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  title: string;
}) {
  const contentId = useId();
  return (
    <section className="grid gap-3 border-b border-titan-ice/10 pb-4">
      <button
        aria-controls={contentId}
        aria-expanded={open}
        className="flex min-h-10 w-full items-center justify-between gap-3 text-left font-bold uppercase tracking-[0.14em] text-titan-muted hover:text-titan-hazard focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-titan-hazard"
        type="button"
        onClick={onToggle}
      >
        <h3>{title}</h3>
        <span
          aria-hidden="true"
          className={`text-base transition-transform ${open ? "rotate-90" : ""}`}
        >
          ›
        </span>
      </button>
      {open ? (
        <div className="grid min-w-0 gap-3" id={contentId}>
          {children}
        </div>
      ) : null}
    </section>
  );
}

// The tree and hedge limits count trees and leaf sprays, not presets, and
// the three indoor lamp kinds (tunnel, work, and household) share one limit.
const PRESET_LIMIT_UNITS: Partial<Record<CourseObjectPreset, string>> = {
  hedge: " leaf sprays",
  "tree-bed": " trees",
  "tunnel-lamp": " indoor lamps",
  "work-light": " indoor lamps",
};

function presetLimitMessage(preset: CourseObjectPreset, limit: number | "rooms") {
  // A course's indoors is a tunnel's or a house's rooms, never both.
  if (limit === "rooms") return `${COURSE_OBJECT_PRESET_LABELS[preset]}: this course's indoors are rooms, lit by household lamps`;
  return `${COURSE_OBJECT_PRESET_LABELS[preset]} limit reached (${limit}${PRESET_LIMIT_UNITS[preset] ?? ""})`;
}

function CoursePanel({
  document,
  onAddCheckpoint,
  onAddPreset,
  onLightingReset,
  onMirrorAngleChange,
  onSectionToggle,
  sectionOpen,
  onSelect,
  selections,
}: {
  document: CourseDocument;
  onAddCheckpoint: () => void;
  onAddPreset: (preset: CourseObjectPreset) => void;
  onLightingReset: () => void;
  onMirrorAngleChange: (mirrorAngle: number) => void;
  onSectionToggle: (section: EditorSection) => void;
  sectionOpen: Record<EditorSection, boolean>;
  onSelect: (selection: CourseEditorSelection, additive?: boolean) => void;
  selections: CourseEditorSelections;
}) {
  const objectLimitReached =
    document.objects.length >= COURSE_EDITOR_OBJECT_LIMIT;
  const objectLimitMessageId = useId();
  const presetLimits = COURSE_OBJECT_PRESETS.map(
    (preset) => [preset, coursePresetLimitReached(document, preset)] as const,
  );
  const reachedLimits = presetLimits.flatMap(([preset, limit]) =>
    limit === null
      ? []
      : [presetLimitMessage(preset, limit)],
  );
  const presetLimitReached = reachedLimits.length > 0;
  const presetLimitMessageId = useId();
  const checkpointLimitReached =
    document.checkpoints.length >= COURSE_EDITOR_CHECKPOINT_LIMIT;
  const checkpointLimitMessageId = useId();
  return (
    <div className="grid min-w-0 gap-5 text-xs">
      <CollapsibleSection
        open={sectionOpen["course-add"]}
        title="Add object"
        onToggle={() => onSectionToggle("course-add")}
      >
        <div className="grid min-w-0 grid-cols-2 gap-2">
          {presetLimits.map(([preset, presetLimit]) => {
            const presetBlocked = presetLimit !== null;
            const label = COURSE_OBJECT_PRESET_LABELS[preset];
            return (
              <button
                aria-describedby={
                  objectLimitReached
                    ? objectLimitMessageId
                    : presetBlocked
                      ? presetLimitMessageId
                      : undefined
                }
                className="min-h-11 border border-titan-ice/15 bg-titan-black/24 px-2 py-2 font-bold uppercase tracking-[0.08em] text-titan-ice/78 hover:border-titan-hazard hover:text-titan-hazard focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-titan-hazard disabled:cursor-not-allowed disabled:opacity-35"
                disabled={objectLimitReached || presetBlocked}
                key={preset}
                title={
                  objectLimitReached
                    ? `Editor object limit reached (${COURSE_EDITOR_OBJECT_LIMIT.toLocaleString("en-US")})`
                    : presetBlocked
                      ? presetLimitMessage(preset, presetLimit)
                      : `Add ${label}`
                }
                type="button"
                onClick={() => onAddPreset(preset)}
              >
                {label}
              </button>
            );
          })}
        </div>
        {objectLimitReached ? (
          <p
            className="text-[0.65rem] font-bold uppercase tracking-[0.08em] text-titan-muted"
            id={objectLimitMessageId}
            role="status"
          >
            Editor object limit reached ({COURSE_EDITOR_OBJECT_LIMIT.toLocaleString("en-US")})
          </p>
        ) : null}
        {!objectLimitReached && presetLimitReached ? (
          <p
            className="text-[0.65rem] font-bold uppercase tracking-[0.08em] text-titan-muted"
            id={presetLimitMessageId}
            role="status"
          >
            {reachedLimits.join(" · ")}
          </p>
        ) : null}
        <button
          aria-describedby={
            checkpointLimitReached ? checkpointLimitMessageId : undefined
          }
          className="min-h-11 border border-titan-blue/40 bg-titan-blue/5 px-3 py-2 font-bold uppercase tracking-[0.08em] text-titan-blue hover:border-titan-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-titan-blue disabled:cursor-not-allowed disabled:opacity-35"
          disabled={checkpointLimitReached}
          title={
            checkpointLimitReached
              ? `Checkpoint limit reached (${COURSE_EDITOR_CHECKPOINT_LIMIT})`
              : "Add checkpoint"
          }
          type="button"
          onClick={onAddCheckpoint}
        >
          Add checkpoint
        </button>
        {checkpointLimitReached ? (
          <p
            className="text-[0.65rem] font-bold uppercase tracking-[0.08em] text-titan-muted"
            id={checkpointLimitMessageId}
            role="status"
          >
            Checkpoint limit reached ({COURSE_EDITOR_CHECKPOINT_LIMIT})
          </p>
        ) : null}
      </CollapsibleSection>

      <EnvironmentControls
        document={document}
        onLightingReset={onLightingReset}
        onMirrorAngleChange={onMirrorAngleChange}
        open={sectionOpen["course-environment"]}
        onToggle={() => onSectionToggle("course-environment")}
      />

      <CollapsibleSection
        open={sectionOpen["course-outline"]}
        title="Course outline"
        onToggle={() => onSectionToggle("course-outline")}
      >
        <SelectionRow
          active={selectionIncludes(selections, {
            id: document.start.id,
            kind: "start",
          })}
          label="Start"
          meta="Spawn"
          onClick={(event) =>
            onSelect(
              { id: document.start.id, kind: "start" },
              event.shiftKey,
            )
          }
        />
        {document.checkpoints.map((checkpoint) => (
          <SelectionRow
            active={selectionIncludes(selections, {
              id: checkpoint.id,
              kind: "checkpoint",
            })}
            key={checkpoint.id}
            label={`Checkpoint ${checkpoint.order}`}
            meta={checkpoint.id}
            onClick={(event) =>
              onSelect(
                { id: checkpoint.id, kind: "checkpoint" },
                event.shiftKey,
              )
            }
          />
        ))}
        {document.objects.map((object) => (
          <SelectionRow
            active={selectionIncludes(selections, {
              id: object.id,
              kind: "object",
            })}
            disabled={!object.editable}
            key={object.id}
            label={object.label ?? object.id}
            meta={
              object.editable
                ? object.label
                  ? `${object.category} · ${object.id}`
                  : object.category
                : "Locked"
            }
            onClick={(event) =>
              onSelect(
                { id: object.id, kind: "object" },
                event.shiftKey,
              )
            }
          />
        ))}
      </CollapsibleSection>
    </div>
  );
}

function EnvironmentControls({
  document,
  onLightingReset,
  onMirrorAngleChange,
  onToggle,
  open,
}: {
  document: CourseDocument;
  onLightingReset: () => void;
  onMirrorAngleChange: (mirrorAngle: number) => void;
  onToggle: () => void;
  open: boolean;
}) {
  return (
    <CollapsibleSection open={open} title="Environment" onToggle={onToggle}>
      <div className="flex justify-end">
        <button
          className="border border-titan-ice/15 px-2 py-1.5 text-[0.58rem] font-bold uppercase tracking-[0.08em] text-titan-ice/72 hover:border-titan-hazard hover:text-titan-hazard"
          type="button"
          onClick={onLightingReset}
        >
          Reset lighting
        </button>
      </div>
      <MirrorAngleControl
        value={document.enclosure.mirrorAngle}
        onChange={onMirrorAngleChange}
      />
      <p className="text-[0.62rem] leading-relaxed text-titan-ice/56">
        Sets the time of day: 45° is noon, lower is morning, higher is
        evening.{" "}
        {getEnclosureFrame(document.enclosure).sunReaches()
          ? "Sunlight reaches this course."
          : "At this angle the mirror's sunlight misses this course."}
      </p>
    </CollapsibleSection>
  );
}

function MirrorAngleControl({
  onChange,
  value,
}: {
  onChange: (value: number) => void;
  value: number;
}) {
  // Commit once on Enter or blur: clamping each keystroke would turn a
  // partly typed "30" into the 5° minimum.
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    const next = Number(draft);
    if (draft.trim() === "" || !Number.isFinite(next)) return;
    const clamped = Math.min(
      MIRROR_ANGLE_LIMITS.max,
      Math.max(MIRROR_ANGLE_LIMITS.min, next),
    );
    if (clamped !== value) onChange(clamped);
  };

  return (
    <label className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-center gap-3 font-bold uppercase tracking-[0.08em] text-titan-muted">
      Mirror angle
      <input
        aria-label="Mirror angle"
        className="min-h-10 min-w-0 border border-titan-ice/18 bg-titan-black px-2 text-right text-titan-ice outline-none focus:border-titan-hazard"
        max={MIRROR_ANGLE_LIMITS.max}
        min={MIRROR_ANGLE_LIMITS.min}
        step="any"
        type="number"
        value={draft ?? value}
        onBlur={commit}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
      />
    </label>
  );
}

function SelectionRow({
  active,
  disabled = false,
  label,
  meta,
  onClick,
}: {
  active: boolean;
  disabled?: boolean;
  label: string;
  meta: string;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      aria-pressed={active}
      className={`grid min-h-12 w-full gap-1 border px-3 py-2 text-left ${
        active
          ? "border-titan-hazard bg-titan-hazard/8 text-titan-hazard"
          : "border-titan-ice/10 bg-titan-black/24 text-titan-ice/72 hover:border-titan-ice/30"
      } disabled:cursor-not-allowed disabled:opacity-42`}
      disabled={disabled}
      type="button"
      onClick={onClick}
    >
      <span className="truncate font-bold">{label}</span>
      <span className="truncate text-[0.58rem] uppercase tracking-[0.08em] text-titan-muted">
        {meta}
      </span>
    </button>
  );
}

function Inspector({
  arc,
  canDelete,
  geometry,
  groupPosition,
  objectName,
  onArc,
  onDelete,
  onNudge,
  onPlace,
  onRename,
  onScale,
  onSectionToggle,
  placement,
  scalable,
  sectionOpen,
  selection,
  selectionCount,
  transformRule,
}: {
  arc: CourseArc | null;
  canDelete: boolean;
  geometry: ReturnType<typeof getSelectionGeometry>;
  groupPosition: { x: number; y: number; z: number } | null;
  objectName: string | null;
  onDelete: () => void;
  onNudge: (
    field: "position" | "rotation",
    axis: "x" | "y" | "z",
    delta: number,
  ) => void;
  onArc: (arc: CourseArc) => void;
  onPlace: (placement: { indoors: boolean; overhead: boolean }) => void;
  onRename: (label: string) => void;
  onScale: (axis: "x" | "y" | "z", multiplier: number) => void;
  onSectionToggle: (section: EditorSection) => void;
  placement: ObjectPlacement | null;
  scalable: boolean;
  transformRule: ReturnType<typeof getCourseEditorTransformRule>;
  sectionOpen: Record<EditorSection, boolean>;
  selection: CourseEditorSelection;
  selectionCount: number;
}) {
  if (selectionCount > 1) {
    return (
      <div className="grid gap-4 text-xs">
        <CollapsibleSection
          open={sectionOpen["inspector-identity"]}
          title="Selection"
          onToggle={() => onSectionToggle("inspector-identity")}
        >
          <div className="grid gap-1">
            <p
              className="text-sm font-bold text-titan-ice"
              data-testid="editor-selection"
            >
              {selectionCount} objects selected
            </p>
            <p className="text-titan-muted">
              Move together while preserving their spacing.
            </p>
          </div>
        </CollapsibleSection>
        {groupPosition ? (
          <CollapsibleSection
            open={sectionOpen["inspector-position"]}
            title="Group position"
            onToggle={() => onSectionToggle("inspector-position")}
          >
            <NudgeGroup
              label="Group position"
              step={0.25}
              values={groupPosition}
              onNudge={(axis, delta) => onNudge("position", axis, delta)}
            />
          </CollapsibleSection>
        ) : null}
      </div>
    );
  }

  if (!geometry) {
    return <p className="text-xs text-titan-muted">Selection unavailable.</p>;
  }

  return (
    <div className="grid gap-4 text-xs">
      <CollapsibleSection
        open={sectionOpen["inspector-identity"]}
        title="Selection"
        onToggle={() => onSectionToggle("inspector-identity")}
      >
      <div className="grid gap-1">
        <p className="font-bold uppercase tracking-[0.12em] text-titan-muted">
          Selected
        </p>
        <p className="break-words text-sm font-bold text-titan-ice" data-testid="editor-selection">
          {selection.id}
        </p>
        <p className="uppercase tracking-[0.1em] text-titan-muted">
          {selection.kind}
        </p>
      </div>
      {selection.kind === "object" && objectName ? (
        <ObjectNameControl
          key={`${selection.id}:${objectName}`}
          name={objectName}
          stableId={selection.id}
          onRename={onRename}
        />
      ) : null}
      {selection.kind === "object" && placement ? (
        <ObjectPlacementControl placement={placement} onPlace={onPlace} />
      ) : null}
      </CollapsibleSection>
      <CollapsibleSection
        open={sectionOpen["inspector-position"]}
        title="Position"
        onToggle={() => onSectionToggle("inspector-position")}
      >
      <NudgeGroup
        label="Position"
        step={0.25}
        values={geometry.position}
        onNudge={(axis, delta) => onNudge("position", axis, delta)}
      />
      </CollapsibleSection>
      <CollapsibleSection
        open={sectionOpen["inspector-rotation"]}
        title="Rotation"
        onToggle={() => onSectionToggle("inspector-rotation")}
      >
      <NudgeGroup
        axes={transformRule.turns}
        label="Rotation"
        step={5}
        values={geometry.rotation}
        onNudge={(axis, delta) => onNudge("rotation", axis, delta)}
      />
      </CollapsibleSection>
      {arc ? (
        <CollapsibleSection
          open={sectionOpen["inspector-scale"]}
          title="Arc"
          onToggle={() => onSectionToggle("inspector-scale")}
        >
          <ArcFields arc={arc} onArc={onArc} />
        </CollapsibleSection>
      ) : null}
      {geometry.scale && scalable ? (
        <CollapsibleSection
          open={sectionOpen["inspector-scale"]}
          title="Scale"
          onToggle={() => onSectionToggle("inspector-scale")}
        >
        <fieldset className="grid gap-2">
          <legend className="mb-1 font-bold uppercase tracking-[0.12em] text-titan-muted">
            Scale by axis
          </legend>
          {transformRule.scales.map((axis) => (
            <div
              className="grid grid-cols-[2.5rem_1fr_2.75rem_2.75rem] items-center gap-2"
              key={axis}
            >
              <span className="font-bold uppercase text-titan-muted">{axis}</span>
              <output
                className="truncate text-right text-titan-ice/86"
                data-testid={`scale-${axis}-value`}
              >
                {geometry.scale?.[axis].toFixed(2)}
              </output>
              <button
                aria-label={`Scale ${axis} decrease`}
                className="h-10 border border-titan-ice/18 text-base hover:border-titan-hazard hover:text-titan-hazard"
                type="button"
                onClick={() => onScale(axis, 1 / 1.1)}
              >
                −
              </button>
              <button
                aria-label={`Scale ${axis} increase`}
                className="h-10 border border-titan-ice/18 text-base hover:border-titan-hazard hover:text-titan-hazard"
                type="button"
                onClick={() => onScale(axis, 1.1)}
              >
                +
              </button>
            </div>
          ))}
          <p className="text-[0.62rem] leading-relaxed text-titan-muted">
            {transformRule.note}
          </p>
        </fieldset>
        </CollapsibleSection>
      ) : null}
      <CollapsibleSection
        open={sectionOpen["inspector-actions"]}
        title="Actions"
        onToggle={() => onSectionToggle("inspector-actions")}
      >
      <button
        className="min-h-11 border border-titan-rust/55 px-3 py-2 font-bold uppercase tracking-[0.1em] text-titan-rust hover:border-titan-rust hover:bg-titan-rust/10 disabled:cursor-not-allowed disabled:opacity-35"
        disabled={!canDelete}
        type="button"
        onClick={onDelete}
      >
        {selection.kind === "start" ? "Start cannot be deleted" : "Delete selected"}
      </button>
      </CollapsibleSection>
    </div>
  );
}

type ObjectPlacement = {
  boxShaped: boolean;
  indoors: boolean;
  lamp: CourseLampKind | null;
  overhead: boolean;
  supportsKarts: boolean;
};

// Indoors objects take only indoor light in the race; overhead objects are
// roofs, cut away in the editor and counting karts beneath them as indoors.
function ObjectPlacementControl({
  onPlace,
  placement,
}: {
  onPlace: (placement: { indoors: boolean; overhead: boolean }) => void;
  placement: ObjectPlacement;
}) {
  const { boxShaped, indoors, lamp, overhead, supportsKarts } = placement;
  // Only a box can be an indoor roof, and an indoor roof never carries
  // karts; an outdoor one, such as a berm over a tunnel, may.
  const options = [
    {
      checked: indoors,
      hint: lamp
        ? (lamp === "floodlight" || lamp === "street")
          ? "Floodlights and street lamps stand outdoors."
          : "Tunnel, work, and household lamps stand indoors."
        : overhead && !boxShaped
          ? "Indoor roofs are boxes."
          : overhead && supportsKarts
            ? "Indoor roofs never carry karts."
            : "Lit only by indoor light in the race.",
      label: "Indoors",
      locked: lamp !== null || (overhead && (!boxShaped || supportsKarts)),
      next: { indoors: !indoors, overhead },
    },
    {
      checked: overhead,
      hint:
        lamp === "street"
          ? "Street lamps stand on columns, never roofs."
          : indoors && supportsKarts
            ? "Indoor roofs never carry karts."
            : indoors && !boxShaped
              ? "Indoor roofs are boxes."
              : "A roof: cut away in the editor; karts beneath an indoor roof count as indoors.",
      label: "Overhead",
      locked: lamp === "street" || (indoors && (supportsKarts || !boxShaped)),
      next: { indoors, overhead: !overhead },
    },
  ];
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 font-bold uppercase tracking-[0.12em] text-titan-muted">
        Placement
      </legend>
      {options.map(({ checked, hint, label, locked, next }) => (
        <label
          className="flex min-h-10 items-start gap-2 text-titan-ice/86"
          key={label}
        >
          <input
            checked={checked}
            className="mt-0.5 h-4 w-4 accent-titan-hazard disabled:opacity-35"
            disabled={locked}
            type="checkbox"
            onChange={() => onPlace(next)}
          />
          <span className="grid gap-0.5">
            <span className="font-bold uppercase tracking-[0.1em]">
              {label}
            </span>
            <span className="text-[0.62rem] leading-relaxed text-titan-muted">
              {hint}
            </span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

// An arc's dimensions, each stepped in its own unit down to its minimum.
const ARC_FIELDS = [
  {
    field: "innerRadius",
    label: "Inner radius",
    min: 0.05,
    step: 0.25,
    unit: "m",
  },
  { field: "width", label: "Width", min: 0.1, step: 0.05, unit: "m" },
  { field: "height", label: "Height", min: 0.05, step: 0.1, unit: "m" },
  { field: "sweep", label: "Sweep", min: 5, step: 5, unit: "°" },
] as const;

function ArcFields({
  arc,
  onArc,
}: {
  arc: CourseArc;
  onArc: (arc: CourseArc) => void;
}) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 font-bold uppercase tracking-[0.12em] text-titan-muted">
        Dimensions
      </legend>
      {ARC_FIELDS.map(({ field, label, min, step, unit }) => (
        <div
          className="grid grid-cols-[5.5rem_1fr_2.75rem_2.75rem] items-center gap-2"
          key={field}
        >
          <span className="font-bold uppercase text-titan-muted">{label}</span>
          <output
            className="truncate text-right text-titan-ice/86"
            data-testid={`arc-${field}-value`}
          >
            {field === "sweep"
              ? `${Math.round(arc.sweep)}°`
              : `${arc[field].toFixed(2)} ${unit}`}
          </output>
          <button
            aria-label={`${label} decrease`}
            className="h-10 border border-titan-ice/18 text-base hover:border-titan-hazard hover:text-titan-hazard"
            type="button"
            onClick={() =>
              onArc({ ...arc, [field]: Math.max(min, arc[field] - step) })
            }
          >
            −
          </button>
          <button
            aria-label={`${label} increase`}
            className="h-10 border border-titan-ice/18 text-base hover:border-titan-hazard hover:text-titan-hazard"
            type="button"
            onClick={() => onArc({ ...arc, [field]: arc[field] + step })}
          >
            +
          </button>
        </div>
      ))}
      <p className="text-[0.62rem] leading-relaxed text-titan-muted">
        The curve bends around its centre point, where its move and rotate
        handles sit; karts hit exactly the wall you see.
      </p>
    </fieldset>
  );
}

function ObjectNameControl({
  name,
  onRename,
  stableId,
}: {
  name: string;
  onRename: (name: string) => void;
  stableId: string;
}) {
  const [draft, setDraft] = useState(name);

  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onRename(draft);
      }}
    >
      <p className="font-bold uppercase tracking-[0.12em] text-titan-muted">
        Object name
      </p>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <input
          aria-label="Object name"
          className="min-h-11 min-w-0 border border-titan-ice/18 bg-titan-black/36 px-3 text-titan-ice outline-none focus:border-titan-hazard"
          maxLength={80}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button
          className="min-h-11 border border-titan-ice/18 px-3 font-bold uppercase tracking-[0.08em] hover:border-titan-hazard hover:text-titan-hazard disabled:cursor-not-allowed disabled:opacity-35"
          disabled={!draft.trim() || draft.trim() === name}
          type="submit"
        >
          Apply
        </button>
      </div>
      <p className="text-[0.62rem] leading-relaxed text-titan-muted">
        Stable ID: {stableId}
      </p>
    </form>
  );
}

function NudgeGroup({
  axes = ["x", "y", "z"],
  label,
  onNudge,
  step,
  values,
}: {
  axes?: readonly ("x" | "y" | "z")[];
  label: string;
  onNudge: (axis: "x" | "y" | "z", delta: number) => void;
  step: number;
  values: { x: number; y: number; z: number };
}) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 font-bold uppercase tracking-[0.12em] text-titan-muted">
        {label}
      </legend>
      {axes.map((axis) => (
        <div className="grid grid-cols-[2.5rem_1fr_2.75rem_2.75rem] items-center gap-2" key={axis}>
          <span className="font-bold uppercase text-titan-muted">{axis}</span>
          <output
            className="truncate text-right text-titan-ice/86"
            data-testid={`${label.toLowerCase()}-${axis}-value`}
          >
            {values[axis].toFixed(2)}
          </output>
          <button
            aria-label={`${label} ${axis} decrease`}
            className="h-10 border border-titan-ice/18 text-base hover:border-titan-hazard hover:text-titan-hazard"
            type="button"
            onClick={() => onNudge(axis, -step)}
          >
            −
          </button>
          <button
            aria-label={`${label} ${axis} increase`}
            className="h-10 border border-titan-ice/18 text-base hover:border-titan-hazard hover:text-titan-hazard"
            type="button"
            onClick={() => onNudge(axis, step)}
          >
            +
          </button>
        </div>
      ))}
    </fieldset>
  );
}
