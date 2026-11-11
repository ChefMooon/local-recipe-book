import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const electronMocks = vi.hoisted(() => ({ getPath: vi.fn() }));
vi.mock("electron", () => ({ app: { getPath: electronMocks.getPath } }));

import {
  deleteMealPhotoFile,
  readMealPhotoFile,
  saveMealPhotoDataUrl,
} from "./meal-photo-storage";

let userDataDir: string;

beforeEach(async () => {
  userDataDir = await mkdtemp(join(tmpdir(), "meal-photo-storage-"));
  electronMocks.getPath.mockReturnValue(userDataDir);
});

afterEach(async () => {
  await rm(userDataDir, { recursive: true, force: true });
  vi.clearAllMocks();
});

describe("meal photo storage paths", () => {
  it("keeps identical display filenames on distinct physical files", async () => {
    const first = await saveMealPhotoDataUrl({
      mealId: "meal-one",
      photoDataUrl: "data:image/png;base64,AQID",
      photoFileName: "Sunday Roast.PNG",
    });
    const second = await saveMealPhotoDataUrl({
      mealId: "meal-two",
      photoDataUrl: "data:image/png;base64,BAUG",
      photoFileName: "Sunday Roast.PNG",
    });

    expect(first.photoPath).not.toBe(second.photoPath);
    expect(first.photoFileName).toBe("Sunday Roast.PNG");
    expect(second.photoFileName).toBe("Sunday Roast.PNG");
    expect((await readMealPhotoFile(first.photoPath)).data).toEqual(Buffer.from([1, 2, 3]));
    expect((await readMealPhotoFile(second.photoPath)).data).toEqual(Buffer.from([4, 5, 6]));
  });

  it("keeps a replacement photo safe when the previous photo is removed", async () => {
    const previous = await saveMealPhotoDataUrl({
      mealId: "same-meal",
      photoDataUrl: "data:image/png;base64,AQID",
      photoFileName: "family-photo.png",
    });
    const replacement = await saveMealPhotoDataUrl({
      mealId: "same-meal",
      photoDataUrl: "data:image/png;base64,BAUG",
      photoFileName: "family-photo.png",
    });

    expect(replacement.photoPath).not.toBe(previous.photoPath);
    expect(replacement.photoFileName).toBe("family-photo.png");
    await deleteMealPhotoFile(previous.photoPath);

    await expect(readFile(join(userDataDir, "data", "meal-photos", replacement.photoPath.split("/").at(-1)!)))
      .resolves.toEqual(Buffer.from([4, 5, 6]));
  });
});
