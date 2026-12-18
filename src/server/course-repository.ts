import { randomUUID } from "node:crypto";

import { and, desc, eq, sql } from "drizzle-orm";

import { db } from "@/db/client";
import { coursePublications, courseRevisions, courses } from "@/db/schema";
import {
  type CourseDocument,
  assertCourseHedgesWithinLimit,
  parseCourseDocument,
} from "@/game/course/course-document";

export class CourseConflictError extends Error {
  constructor() {
    super("The persisted course changed after the requested base revision.");
    this.name = "CourseConflictError";
  }
}

export class CoursePublicationConflictError extends Error {
  constructor() {
    super("The published course changed after the requested publication base.");
    this.name = "CoursePublicationConflictError";
  }
}

export class CoursePublicationOrderError extends Error {
  constructor() {
    super("A revision older than the published one cannot be published.");
    this.name = "CoursePublicationOrderError";
  }
}

export class CoursePublicationTargetError extends Error {
  constructor() {
    super("The requested course or saved revision does not exist.");
    this.name = "CoursePublicationTargetError";
  }
}

export type PersistedCourseRevision = {
  authorUserId: string;
  courseId: string;
  createdAt: Date;
  document: CourseDocument;
  revision: number;
  schemaVersion: number;
};

export type PersistedCoursePublication = PersistedCourseRevision & {
  publicationId: number;
  publishedAt: Date;
  publishedByUserId: string;
};

export async function loadLatestCourseRevision(
  courseId: string,
): Promise<PersistedCourseRevision | null> {
  const [row] = await db
    .select({
      authorUserId: courseRevisions.authorUserId,
      courseId: courseRevisions.courseId,
      createdAt: courseRevisions.createdAt,
      document: courseRevisions.document,
      revision: courseRevisions.revision,
      schemaVersion: courseRevisions.schemaVersion,
    })
    .from(courses)
    .innerJoin(
      courseRevisions,
      and(
        eq(courseRevisions.courseId, courses.id),
        eq(courseRevisions.revision, courses.currentRevision),
      ),
    )
    .where(eq(courses.id, courseId))
    .limit(1);

  if (!row) {
    return null;
  }

  const document = parseCourseDocument(row.document);

  return { ...row, document, schemaVersion: document.schemaVersion };
}

/** A stored revision's normalized document, or null if it does not exist. */
export async function loadCourseRevisionDocument(
  courseId: string,
  revision: number,
): Promise<CourseDocument | null> {
  const [row] = await db
    .select({ document: courseRevisions.document })
    .from(courseRevisions)
    .where(
      and(
        eq(courseRevisions.courseId, courseId),
        eq(courseRevisions.revision, revision),
      ),
    )
    .limit(1);
  return row ? parseCourseDocument(row.document) : null;
}

/**
 * The newest published revision and the course's name in it, without
 * parsing the whole document as `loadLatestCoursePublication` does.
 */
export async function loadLatestPublishedRevision(courseId: string) {
  const [row] = await db
    .select({
      courseName: sql<string>`${courseRevisions.document} ->> 'name'`,
      revision: coursePublications.revision,
    })
    .from(coursePublications)
    .innerJoin(
      courseRevisions,
      and(
        eq(courseRevisions.courseId, coursePublications.courseId),
        eq(courseRevisions.revision, coursePublications.revision),
      ),
    )
    .where(eq(coursePublications.courseId, courseId))
    .orderBy(desc(coursePublications.id))
    .limit(1);
  return row ?? null;
}

/** Whether a revision was ever published; a race outlives a later republish. */
export async function wasCourseRevisionPublished(
  courseId: string,
  revision: number,
) {
  const rows = await db
    .select({ id: coursePublications.id })
    .from(coursePublications)
    .where(
      and(
        eq(coursePublications.courseId, courseId),
        eq(coursePublications.revision, revision),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export async function saveCourseRevision(input: {
  authorUserId: string;
  document: unknown;
  expectedRevision: number | null;
}): Promise<PersistedCourseRevision> {
  const document = parseCourseDocument(input.document);
  assertCourseHedgesWithinLimit(document);
  const nextRevision = (input.expectedRevision ?? 0) + 1;

  return db.transaction(async (transaction) => {
    if (input.expectedRevision === null) {
      const inserted = await transaction
        .insert(courses)
        .values({
          createdByUserId: input.authorUserId,
          currentRevision: nextRevision,
          id: document.courseId,
        })
        .onConflictDoNothing()
        .returning({ id: courses.id });

      if (inserted.length === 0) {
        throw new CourseConflictError();
      }
    } else {
      const advanced = await transaction
        .update(courses)
        .set({ currentRevision: nextRevision })
        .where(
          and(
            eq(courses.id, document.courseId),
            eq(courses.currentRevision, input.expectedRevision),
          ),
        )
        .returning({ id: courses.id });

      if (advanced.length === 0) {
        throw new CourseConflictError();
      }
    }

    const [revision] = await transaction
      .insert(courseRevisions)
      .values({
        authorUserId: input.authorUserId,
        courseId: document.courseId,
        document,
        id: randomUUID(),
        revision: nextRevision,
        schemaVersion: document.schemaVersion,
      })
      .returning({
        authorUserId: courseRevisions.authorUserId,
        courseId: courseRevisions.courseId,
        createdAt: courseRevisions.createdAt,
        revision: courseRevisions.revision,
        schemaVersion: courseRevisions.schemaVersion,
      });

    return { ...revision, document };
  });
}

/**
 * The newest publication, or the newest of one revision: a room races the
 * revision it chose its course at, even after a newer one is published.
 */
export async function loadLatestCoursePublication(
  courseId: string,
  revision?: number,
): Promise<PersistedCoursePublication | null> {
  const [row] = await db
    .select({
      authorUserId: courseRevisions.authorUserId,
      courseId: courseRevisions.courseId,
      createdAt: courseRevisions.createdAt,
      document: courseRevisions.document,
      publicationId: coursePublications.id,
      publishedAt: coursePublications.createdAt,
      publishedByUserId: coursePublications.publishedByUserId,
      revision: courseRevisions.revision,
      schemaVersion: courseRevisions.schemaVersion,
    })
    .from(coursePublications)
    .innerJoin(
      courseRevisions,
      and(
        eq(courseRevisions.courseId, coursePublications.courseId),
        eq(courseRevisions.revision, coursePublications.revision),
      ),
    )
    .where(
      and(
        eq(coursePublications.courseId, courseId),
        revision === undefined
          ? undefined
          : eq(coursePublications.revision, revision),
      ),
    )
    .orderBy(desc(coursePublications.id))
    .limit(1);

  if (!row) {
    return null;
  }

  const document = parseCourseDocument(row.document);

  return { ...row, document, schemaVersion: document.schemaVersion };
}

/**
 * Publishes a saved revision. It keeps the course's leaderboard unless
 * `newLeaderboard` starts one; a course's first publication always does.
 * Publications only move forward, so each board covers the revisions from
 * its start to the next.
 */
export async function publishCourseRevision(input: {
  courseId: string;
  expectedPublicationId: number | null;
  newLeaderboard?: boolean;
  publishedByUserId: string;
  revision: number;
}): Promise<PersistedCoursePublication> {
  return db.transaction(async (transaction) => {
    const [course] = await transaction
      .select({ id: courses.id })
      .from(courses)
      .where(eq(courses.id, input.courseId))
      .for("update")
      .limit(1);
    if (!course) {
      throw new CoursePublicationTargetError();
    }

    const [latestPublication] = await transaction
      .select({
        publicationId: coursePublications.id,
        publishedAt: coursePublications.createdAt,
        publishedByUserId: coursePublications.publishedByUserId,
        revision: coursePublications.revision,
      })
      .from(coursePublications)
      .where(eq(coursePublications.courseId, input.courseId))
      .orderBy(desc(coursePublications.id))
      .limit(1);
    if (
      (latestPublication?.publicationId ?? null) !==
      input.expectedPublicationId
    ) {
      throw new CoursePublicationConflictError();
    }

    const [revision] = await transaction
      .select({
        authorUserId: courseRevisions.authorUserId,
        courseId: courseRevisions.courseId,
        createdAt: courseRevisions.createdAt,
        document: courseRevisions.document,
        revision: courseRevisions.revision,
        schemaVersion: courseRevisions.schemaVersion,
      })
      .from(courseRevisions)
      .where(
        and(
          eq(courseRevisions.courseId, input.courseId),
          eq(courseRevisions.revision, input.revision),
        ),
      )
      .limit(1);
    if (!revision) {
      throw new CoursePublicationTargetError();
    }
    const document = parseCourseDocument(revision.document);

    if (latestPublication?.revision === input.revision) {
      return {
        ...revision,
        ...latestPublication,
        document,
        schemaVersion: document.schemaVersion,
      };
    }
    if (latestPublication && input.revision < latestPublication.revision) {
      throw new CoursePublicationOrderError();
    }

    const [publication] = await transaction
      .insert(coursePublications)
      .values({
        courseId: input.courseId,
        newLeaderboard: !latestPublication || (input.newLeaderboard ?? false),
        publishedByUserId: input.publishedByUserId,
        revision: input.revision,
      })
      .returning({
        publicationId: coursePublications.id,
        publishedAt: coursePublications.createdAt,
        publishedByUserId: coursePublications.publishedByUserId,
      });

    return {
      ...revision,
      ...publication,
      document,
      schemaVersion: document.schemaVersion,
    };
  });
}
