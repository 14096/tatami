import {
  Tree,
  isForward,
  type Arrangement,
  type Direction,
  type Id,
  type Layout,
  type Rect,
} from "./tree.js";

export type Key = string;

class Space {
  tree = new Tree();
  floating: Id[] = [];
}

export class Wm {
  private spaces = new Map<Key, Space>();

  private space(key: Key): Space {
    let space = this.spaces.get(key);
    if (!space) {
      space = new Space();
      this.spaces.set(key, space);
    }
    return space;
  }

  private spaceOf(id: Id): Space | undefined {
    return [...this.spaces.values()].find(
      (s) => s.tree.contains(id) || s.floating.includes(id),
    );
  }

  add(key: Key, id: Id, floating: boolean, portrait: boolean): void {
    this.detach(id);
    const space = this.space(key);
    if (floating) {
      space.floating.push(id);
    } else {
      space.tree.orient(portrait);
      space.tree.insert(id);
    }
  }

  detach(id: Id): void {
    const space = this.spaceOf(id);
    if (space) {
      space.tree.remove(id);
      space.floating = space.floating.filter((w) => w !== id);
    }
    for (const [key, s] of this.spaces) {
      if (s.tree.isEmpty() && !s.floating.length) this.spaces.delete(key);
    }
  }

  remove(id: Id): void {
    this.detach(id);
  }

  focus(id: Id): void {
    const space = this.spaceOf(id);
    if (!space) return;
    if (space.floating.includes(id))
      space.floating = [...space.floating.filter((w) => w !== id), id];
    else space.tree.focus(id);
  }

  focusDir(id: Id, dir: Direction, wrap: boolean): Id | null {
    const space = this.spaceOf(id);
    if (!space) return null;
    if (space.floating.includes(id)) {
      const { floating } = space;
      if (!wrap || floating.length < 2) return null;
      if (isForward(dir)) floating.push(floating.shift()!);
      else floating.unshift(floating.pop()!);
      return floating[floating.length - 1];
    }
    space.tree.focus(id);
    return space.tree.focusDir(dir, wrap) ? space.tree.focused() : null;
  }

  moveDir(id: Id, dir: Direction): boolean {
    const space = this.spaceOf(id);
    if (!space) return false;
    space.tree.focus(id);
    return space.tree.contains(id) && space.tree.moveDir(dir);
  }

  focusParent(id: Id): void {
    this.spaceOf(id)?.tree.focusParent();
  }

  focusChild(id: Id): void {
    this.spaceOf(id)?.tree.focusChild();
  }

  split(key: Key, layout: Layout): void {
    this.space(key).tree.split(layout);
  }

  setLayout(key: Key, layout: Layout): void {
    this.space(key).tree.setLayout(layout);
  }

  toggleSplit(key: Key): void {
    this.space(key).tree.toggleSplit();
  }

  toggleFloating(id: Id): boolean | null {
    const space = this.spaceOf(id);
    if (!space) return null;
    const floating = !space.floating.includes(id);
    if (floating) {
      space.tree.remove(id);
      space.floating.push(id);
    } else {
      space.floating = space.floating.filter((w) => w !== id);
      space.tree.insert(id);
    }
    return floating;
  }

  resize(
    id: Id,
    horizontal: boolean,
    delta: number,
    area: Rect,
    gap: number,
    bar = 0,
  ): boolean {
    const space = this.spaceOf(id);
    if (!space) return true;
    if (!space.tree.contains(id)) return false;
    space.tree.focus(id);
    space.tree.resize(horizontal, delta, area, gap, bar);
    return true;
  }

  swap(a: Id, b: Id): void {
    this.spaceOf(a)?.tree.swap(a, b);
  }

  arrange(key: Key, area: Rect, gap: number, bar: number): Arrangement {
    return (
      this.spaces.get(key)?.tree.arrange(area, gap, bar) ?? {
        windows: [],
        tabs: [],
      }
    );
  }
}
