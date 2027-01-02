import type { Id, Layout } from "./types.js";

export type TreeNode = Id | Container;

export interface Child {
  node: TreeNode;
  weight: number;
}

export type Hidden = ReadonlySet<Id>;

export const isSplit = (layout: Layout) =>
  layout === "splith" || layout === "splitv";
export const isHorizontal = (layout: Layout) =>
  layout === "splith" || layout === "tabbed";
export const sum = (values: number[]) =>
  values.reduce((total, value) => total + value, 0);
const totalWeight = (c: Container) =>
  sum(c.children.map((child) => child.weight));

export class Container {
  children: Child[] = [];
  focused = 0;
  lastSplit: Layout;

  constructor(public layout: Layout) {
    this.lastSplit = isSplit(layout) ? layout : "splith";
  }

  setLayout(layout: Layout): void {
    if (isSplit(layout)) this.lastSplit = layout;
    this.layout = layout;
  }

  insert(index: number, node: TreeNode): void {
    const weight = this.children.length
      ? totalWeight(this) / this.children.length
      : 1;
    this.children.splice(index, 0, { node, weight });
    this.focused = index;
  }

  remove(index: number): TreeNode {
    const [child] = this.children.splice(index, 1);
    if (this.focused > index || this.focused >= this.children.length)
      this.focused = Math.max(this.focused - 1, 0);
    return child.node;
  }

  tidy(): void {
    for (let i = 0; i < this.children.length;) {
      const { node } = this.children[i];
      if (node instanceof Container) {
        node.tidy();
        if (!node.children.length) {
          this.remove(i);
          continue;
        }
      }
      i++;
    }
    const only = this.children.length === 1 ? this.children[0].node : null;
    if (only instanceof Container) {
      this.layout = only.layout;
      this.lastSplit = only.lastSplit;
      this.children = only.children;
      this.focused = only.focused;
    }
  }
}

export const isShown = (node: TreeNode, hidden: Hidden): boolean =>
  node instanceof Container
    ? node.children.some((child) => isShown(child.node, hidden))
    : !hidden.has(node);

export const shownIndices = (c: Container, hidden: Hidden) =>
  c.children.flatMap((child, i) => (isShown(child.node, hidden) ? [i] : []));

// The focused child, or its closest neighbour while it is hidden.
export function activeIndex(c: Container, hidden: Hidden): number {
  const shown = shownIndices(c, hidden);
  return shown.findLast((i) => i <= c.focused) ?? shown[0] ?? c.focused;
}

export function focusedWindow(node: TreeNode, hidden: Hidden): Id | null {
  if (!(node instanceof Container)) return hidden.has(node) ? null : node;
  const child = node.children[activeIndex(node, hidden)];
  return child ? focusedWindow(child.node, hidden) : null;
}
