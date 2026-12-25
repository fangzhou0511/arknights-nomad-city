/** The short name the entrepreneur tables use for a picture, front and back. */
export function expertFace(front: string, back?: string) {
  const own = /^\/assets\/oripathy\/(\w+)\.webp$/.exec(front)?.[1];
  if (own) return own;
  const [a, b] = [front, back ?? front].map(
    (v) => /^\/assets\/fan\/([\w-]+)\.webp$/.exec(v)?.[1],
  );
  return a && b ? `fan/${a}/${b}` : undefined;
}
