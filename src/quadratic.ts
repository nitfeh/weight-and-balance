/** Returns the real roots of a t² + b t + c, one root when a is zero, none when a and b are. */
export function findQuadraticRoots(a: number, b: number, c: number): number[] {
  if (a === 0) {
    return b === 0 ? [] : [-c / b];
  }
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) {
    return [];
  }
  const root = Math.sqrt(discriminant);
  // Written so neither root loses precision when b is much larger than a and c.
  const q = -(b + Math.sign(b || 1) * root) / 2;
  return q === 0 ? [0] : [q / a, c / q];
}
