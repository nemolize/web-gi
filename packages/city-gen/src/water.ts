import { SEA_LEVEL, type Terrain } from "./terrain";

/** River surface height per row: never above either bank, never rising downstream. */
export const riverLevels = ({
  cells,
  side,
  coastRow,
  leftBank,
  rightBank,
  heights,
}: Terrain): Float32Array => {
  const levels = new Float32Array(side).fill(SEA_LEVEL);
  let level = Infinity;
  for (let row = cells; row > coastRow; row--) {
    level = Math.min(
      level,
      heights[row * side + leftBank] ?? 0,
      heights[row * side + rightBank] ?? 0,
    );
    levels[row] = Math.max(SEA_LEVEL, level);
  }
  return levels;
};
