import { layout, type DeskObject } from "../layout";

/** What "Add" offers besides a second one of anything on the table. Plain shapes here until each has its model. */
const MORE: Omit<DeskObject, "at">[] = [
  { name: "mug", r: 0.042, h: 0.095 },
  { name: "loose lens", r: 0.038, h: 0.08 },
  { name: "hard drive", size: [0.085, 0.02, 0.13] },
  { name: "phone", size: [0.075, 0.009, 0.155] },
  { name: "memory card case", size: [0.1, 0.02, 0.07] },
  { name: "light meter", size: [0.065, 0.03, 0.13] },
  { name: "film canister", r: 0.016, h: 0.05 },
  { name: "shot list", size: [0.21, 0.004, 0.297] },
];

const plain = (name: string) => name.replace(/ \d+$/, "");
export const catalog = () => {
  const have = layout.objects.map(({ name, size, r, h }) => ({ name: plain(name), ...(size ? { size } : { r, h }) }));
  const all = [...have, ...MORE];
  return all.filter((o, i) => all.findIndex((p) => p.name === o.name) === i).sort((a, b) => a.name.localeCompare(b.name));
};

/** "pen cup", then "pen cup 2": every object keeps a name of its own, here and in Blender. */
export const freshName = (name: string) => {
  const taken = new Set(layout.objects.map((o) => o.name));
  const base = plain(name);
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
};
