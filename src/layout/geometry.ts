import {
  Container,
  activeIndex,
  focusedWindow,
  isHorizontal,
  isSplit,
  shownIndices,
  sum,
  type Hidden,
  type TreeNode,
} from "./container.js";
import type { Arrangement, Rect } from "./types.js";

export const minimumSize = (area: Rect) => ({
  w: area.w * 0.05,
  h: area.h * 0.05,
});

type Size = ReturnType<typeof minimumSize>;

export function needed(
  node: TreeNode,
  horizontal: boolean,
  gap: number,
  bar: number,
  min: Size,
  hidden: Hidden,
): number {
  if (!(node instanceof Container)) return horizontal ? min.w : min.h;
  const needs = shownIndices(node, hidden).map((i) =>
    needed(node.children[i].node, horizontal, gap, bar, min, hidden),
  );
  if (isSplit(node.layout)) {
    return isHorizontal(node.layout) === horizontal
      ? sum(needs) + gap * (needs.length - 1)
      : Math.max(...needs);
  }
  const header = node.layout === "stacked" ? bar * needs.length : bar;
  return Math.max(...needs) + (horizontal ? 0 : header);
}

function share(space: number, weights: number[], needs: number[]): number[] {
  const required = sum(needs);
  if (required >= space) return needs.map((need) => (space * need) / required);
  const fixed = new Set<number>();
  for (;;) {
    const free = space - sum(needs.filter((_, i) => fixed.has(i)));
    const total = sum(weights.filter((_, i) => !fixed.has(i)));
    const sizes = weights.map((weight, i) =>
      fixed.has(i) ? needs[i] : (free * weight) / total,
    );
    const small = sizes.flatMap((size, i) =>
      size < needs[i] && !fixed.has(i) ? [i] : [],
    );
    if (!small.length) return sizes;
    small.forEach((i) => fixed.add(i));
  }
}

// One rect for each child that is not hidden.
export function childRects(
  c: Container,
  area: Rect,
  gap: number,
  bar: number,
  min: Size,
  hidden: Hidden,
): Rect[] {
  const children = shownIndices(c, hidden).map((i) => c.children[i]);
  const n = children.length;
  if (!isSplit(c.layout)) {
    const header = c.layout === "stacked" ? bar * n : bar;
    return children.map(() => ({
      ...area,
      y: area.y + header,
      h: Math.max(area.h - header, 1),
    }));
  }
  const horizontal = isHorizontal(c.layout);
  const space = Math.max((horizontal ? area.w : area.h) - gap * (n - 1), 0);
  const sizes = share(
    space,
    children.map((child) => child.weight),
    children.map((child) =>
      needed(child.node, horizontal, gap, bar, min, hidden),
    ),
  );
  let used = 0;
  return sizes.map((size, i) => {
    const start = Math.round(used) + gap * i;
    used += size;
    const length = Math.max(Math.round(used) + gap * i - start, 1);
    return horizontal
      ? { ...area, x: area.x + start, w: length }
      : { ...area, y: area.y + start, h: length };
  });
}

export function arrange(
  node: TreeNode,
  area: Rect,
  visible: boolean,
  gap: number,
  bar: number,
  min: Size,
  hidden: Hidden,
  result: Arrangement,
): void {
  if (!(node instanceof Container)) {
    if (!hidden.has(node)) result.windows.push({ id: node, ...area, visible });
    return;
  }
  const shownChildren = shownIndices(node, hidden);
  const n = shownChildren.length;
  const rects = childRects(node, area, gap, bar, min, hidden);
  const focused = activeIndex(node, hidden);
  shownChildren.forEach((index, i) => {
    const child = node.children[index];
    const active = index === focused;
    const id = focusedWindow(child.node, hidden);
    if (visible && !isSplit(node.layout) && id !== null) {
      const start = Math.trunc((area.w * i) / n);
      const end = Math.trunc((area.w * (i + 1)) / n);
      const rect =
        node.layout === "stacked"
          ? { ...area, y: area.y + bar * i, h: bar }
          : { x: area.x + start, w: end - start, y: area.y, h: bar };
      result.tabs.push({ id, ...rect, active });
    }
    const shown = visible && (isSplit(node.layout) || active);
    arrange(child.node, rects[i], shown, gap, bar, min, hidden, result);
  });
}
