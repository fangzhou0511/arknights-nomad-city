/** Smooth noise from -1 to 1, the same for the same seed. */
export function noise(seed: number, size: number) {
  const at = (x: number, y: number) => {
    let n = Math.imul(x + 911, 374761393) ^ Math.imul(y + 577, 668265263);
    n = Math.imul(n ^ Math.imul(seed + 1, 1274126177), 1103515245);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 2147483648 - 1;
  };
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number) => {
    const [i, j] = [Math.floor(x / size), Math.floor(y / size)];
    const [u, v] = [ease(x / size - i), ease(y / size - j)];
    const top = at(i, j) * (1 - u) + at(i + 1, j) * u;
    const low = at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u;
    return top * (1 - v) + low * v;
  };
}
