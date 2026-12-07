/**
 * Compare two pictures of one story, pixel by pixel. A pixel differs when
 * any of its colour channels is more than CHANNEL_LIMIT apart, which lets
 * the small shifts in how text edges are drawn pass. The pictures are the
 * same when at most SHARE_LIMIT of their pixels differ.
 */

/** A decoded picture: RGBA bytes, four per pixel, row by row. */
export interface Picture {
  width: number;
  height: number;
  data: Uint8Array;
}

/** How far apart one colour channel of a pixel may be, out of 255. */
export const CHANNEL_LIMIT = 32;

/** The largest share of pixels that may differ. */
export const SHARE_LIMIT = 0.0005;

export interface Comparison {
  same: boolean;
  /** Why the pictures are not the same, for the report. */
  reason?: string;
  /** How many pixels differ. */
  different: number;
  /** The share of pixels that differ, from 0 to 1. */
  share: number;
  /** The new picture, dimmed, with each differing pixel in red. */
  marked?: Picture;
}

/**
 * Compare a saved picture with a new one.
 * @param saved The picture in the repository.
 * @param fresh The picture just taken.
 * @returns Whether they are the same, and what differs.
 */
export function compare(saved: Picture, fresh: Picture): Comparison {
  if (saved.width !== fresh.width || saved.height !== fresh.height)
    return {
      different: 0,
      reason: `size changed from ${saved.width}x${saved.height} to ${fresh.width}x${fresh.height}`,
      same: false,
      share: 1,
    };

  const marked = new Uint8Array(fresh.data.length);
  let different = 0;
  for (let i = 0; i < saved.data.length; i += 4) {
    let apart = 0;
    for (let c = 0; c < 4; c++)
      apart = Math.max(
        apart,
        Math.abs(saved.data[i + c]! - fresh.data[i + c]!),
      );
    if (apart > CHANNEL_LIMIT) {
      different++;
      marked.set([255, 0, 0, 255], i);
    } else {
      // Dimmed towards white, so the red pixels stand out.
      for (let c = 0; c < 3; c++)
        marked[i + c] = 255 - Math.round((255 - fresh.data[i + c]!) / 4);
      marked[i + 3] = 255;
    }
  }

  const share = different / (saved.width * saved.height || 1);
  const same = share <= SHARE_LIMIT;
  return {
    different,
    marked: { data: marked, height: fresh.height, width: fresh.width },
    reason: same
      ? undefined
      : `${different} pixels differ (${(share * 100).toFixed(3)}%)`,
    same,
    share,
  };
}

/**
 * Compare two sets of pictures by story.
 * @param saved The names of the saved pictures.
 * @param fresh The names of the new pictures.
 * @returns The stories that have no saved picture, and the saved pictures that have no story.
 */
export function unmatched(
  saved: string[],
  fresh: string[],
): { missing: string[]; extra: string[] } {
  return {
    extra: saved.filter((name) => !fresh.includes(name)).sort(),
    missing: fresh.filter((name) => !saved.includes(name)).sort(),
  };
}
