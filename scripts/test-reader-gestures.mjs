import assert from "node:assert/strict";
import { register } from "node:module";
register("./test-typescript-loader.mjs", import.meta.url);
const { readerSwipeDirection, bindReaderSwipe } = await import("../lib/reader-gestures.ts");
const gesture = { dx: -150, dy: 8, maxY: 8, elapsed: 180, selected: false };
assert.equal(readerSwipeDirection(gesture), 1);
assert.equal(readerSwipeDirection({ ...gesture, dx: 150 }), -1);
for (const override of [{ dx: 20 }, { dy: 150 }, { maxY: 160 }, { elapsed: 1000 }, { selected: true }]) {
  assert.equal(readerSwipeDirection({ ...gesture, ...override }), null);
}
class Surface extends EventTarget {
  nodeType = 9;
  selected = "";
  getSelection() { return { toString: () => this.selected }; }
}
const surface = new Surface(), turns = [];
let enabled = true;
const cleanup = bindReaderSwipe(surface, () => enabled, direction => turns.push(direction));
const emit = (type, properties = {}) => {
  const event = new Event(type, { cancelable: true });
  Object.assign(event, { pointerId: 1, isPrimary: true, button: 0, clientX: 200, clientY: 100, ...properties });
  surface.dispatchEvent(event); return event;
};
emit("pointerdown"); emit("pointerup", { clientX: 30 });
assert.deepEqual(turns, [1]);
assert.equal(emit("click", { detail: 1 }).defaultPrevented, true);
assert.equal(emit("click", { detail: 0 }).defaultPrevented, false); // keyboard activation retained
emit("pointerdown"); emit("pointercancel"); emit("pointerup", { clientX: 30 });
emit("pointerdown"); emit("pointerdown", { pointerId: 2, isPrimary: false }); emit("pointerup", { clientX: 30 });
surface.selected = "selected text"; emit("pointerdown"); emit("pointerup", { clientX: 30 }); surface.selected = "";
enabled = false; emit("pointerdown"); emit("pointerup", { clientX: 30 }); enabled = true;
assert.deepEqual(turns, [1]);
cleanup(); emit("pointerdown"); emit("pointerup", { clientX: 30 });
assert.deepEqual(turns, [1]);
console.log("PASS: swipe directions, taps, vertical scroll, selection, long press, cancellation, multitouch, duplicate clicks and cleanup");
