export const wgslConstant = (source: string, name: string): number => {
  const match = new RegExp(`const ${name}: [fu]32 = ([0-9.e+-]+)u?;`).exec(
    source,
  );
  if (match?.[1] === undefined) throw new Error(`${name} not found`);
  return Number(match[1]);
};
