export const PIXEL_BOARD_SIZE = 1024;
export const PIXEL_BATCH_SIZE = 1024;
export type PixelPoint = { x: number; y: number };

/** Walk the cells along a stroke so fast pointer movements leave no gaps. */
export function walkPixelLine(from: PixelPoint, to: PixelPoint, visit: (x: number, y: number) => void) {
  let { x, y } = from;
  const dx = Math.abs(to.x - x), dy = -Math.abs(to.y - y);
  const stepX = x < to.x ? 1 : -1, stepY = y < to.y ? 1 : -1;
  let error = dx + dy;
  for (;;) {
    visit(x, y);
    if (x === to.x && y === to.y) break;
    const doubled = 2 * error;
    if (doubled >= dy) { error += dy; x += stepX; }
    if (doubled <= dx) { error += dx; y += stepY; }
  }
}
