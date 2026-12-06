import { expect, type Page } from "@playwright/test";

/**
 * Walks home's steps into a solo race: Time Trial, a course and a kart (the
 * ones already chosen unless named). Choosing the kart starts the race.
 */
export async function startSoloRace(
  page: Page,
  kartName?: string,
  courseName?: string,
) {
  await page.getByRole("button", { exact: true, name: "Time Trial" }).click();
  await chooseCourse(page, courseName);
  await chooseKart(page, kartName);
  // A first race's setup can hold the page for seconds under software WebGL.
  await expect(page.getByTestId("solo-time-trial-canvas")).toBeAttached({
    timeout: 30_000,
  });
}

/** From the course step, picks a course (the one chosen unless named). */
export async function chooseCourse(page: Page, courseName?: string) {
  const courses = page
    .getByRole("group", { name: "Course selection" })
    .getByRole("button");
  await (
    courseName
      ? courses.filter({ hasText: courseName })
      : courses.and(page.locator('[aria-pressed="true"]'))
  ).click();
}

/** The kart step's chosen kart, whose card starts a race. */
export function chosenKart(page: Page) {
  return page
    .getByRole("group", { name: "Official kart selection" })
    .getByRole("button")
    .and(page.locator('[aria-pressed="true"]'));
}

/** From the kart step, picks a kart (the one chosen unless named). */
export async function chooseKart(page: Page, kartName?: string) {
  await (
    kartName
      ? page
          .getByRole("group", { name: "Official kart selection" })
          .getByRole("button")
          .filter({ hasText: kartName })
      : chosenKart(page)
  ).click();
}
