import { edgeAngle, type Vec2 } from "@/gi/lens-flare";

/** The exact, coherent `|F|^2 / (area * wavelength^2)` of a regular polygon aperture, with no pixel average. */
export const exactPolygonPsf = (
  blades: number,
  theta: Vec2,
  wavelength: number,
  pupil: number,
): number => {
  const half = Math.PI / blades;
  const area = (blades / 2) * pupil * pupil * Math.sin(2 * half);
  const length = 2 * pupil * Math.sin(half);
  const apothem = pupil * Math.cos(half);
  const k: Vec2 = [
    (2 * Math.PI * theta[0]) / wavelength,
    (2 * Math.PI * theta[1]) / wavelength,
  ];
  const k2 = k[0] * k[0] + k[1] * k[1];
  let re = 0;
  let im = 0;
  for (let edge = 0; edge < blades; edge++) {
    const angle = edgeAngle(blades, edge);
    const n: Vec2 = [Math.cos(angle), Math.sin(angle)];
    const t: Vec2 = [-n[1], n[0]];
    const kn = k[0] * n[0] + k[1] * n[1];
    const kt = k[0] * t[0] + k[1] * t[1];
    const arg = (kt * length) / 2;
    const sinc = arg === 0 ? 1 : Math.sin(arg) / arg;
    const phase = -kn * apothem;
    const weight = (kn * length * sinc) / k2;
    re += -weight * Math.sin(phase);
    im += weight * Math.cos(phase);
  }
  return (re * re + im * im) / (area * wavelength * wavelength);
};
