import { describe, expect, it } from "bun:test";

import {
  CHANNEL_LIMIT,
  compare,
  type Picture,
  SHARE_LIMIT,
  unmatched,
} from "../scripts/compare.ts";

/** A picture of one colour. */
const filled = (width: number, height: number, grey: number): Picture => {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([grey, grey, grey, 255], i);
  return { data, height, width };
};

/** The same picture with its first pixels set to another grey. */
const withPixels = (picture: Picture, count: number, grey: number): Picture => {
  const data = new Uint8Array(picture.data);
  for (let i = 0; i < count; i++) data.set([grey, grey, grey, 255], i * 4);
  return { ...picture, data };
};

describe("compare", () => {
  const saved = filled(200, 100, 240);

  it("finds a picture the same as itself", () => {
    expect(compare(saved, filled(200, 100, 240))).toMatchObject({
      different: 0,
      same: true,
      share: 0,
    });
  });

  it("lets a small shift in colour pass, as on the edge of a letter", () => {
    const shifted = filled(200, 100, 240 - CHANNEL_LIMIT);
    expect(compare(saved, shifted)).toMatchObject({ different: 0, same: true });
  });

  it("counts a pixel whose colour moved further than the limit", () => {
    const result = compare(saved, withPixels(saved, 3, 0));
    expect(result.different).toBe(3);
    expect(result.share).toBeCloseTo(3 / 20000);
  });

  it("passes at the share limit and fails above it", () => {
    const most = Math.floor(SHARE_LIMIT * 200 * 100);
    expect(compare(saved, withPixels(saved, most, 0)).same).toBe(true);
    const over = compare(saved, withPixels(saved, most + 1, 0));
    expect(over.same).toBe(false);
    expect(over.reason).toContain(`${most + 1} pixels differ`);
  });

  it("fails when the size changed, and says both sizes", () => {
    expect(compare(saved, filled(200, 101, 240))).toMatchObject({
      reason: "size changed from 200x100 to 200x101",
      same: false,
    });
  });

  it("marks each differing pixel in red and dims the rest", () => {
    const { marked } = compare(saved, withPixels(saved, 1, 0));
    expect([...marked!.data.slice(0, 4)]).toEqual([255, 0, 0, 255]);
    expect([...marked!.data.slice(4, 8)]).toEqual([251, 251, 251, 255]);
  });
});

describe("unmatched", () => {
  it("lists a story with no saved picture and a saved picture with no story", () => {
    expect(unmatched(["a.png", "old.png"], ["a.png", "new.png"])).toEqual({
      extra: ["old.png"],
      missing: ["new.png"],
    });
  });
});
