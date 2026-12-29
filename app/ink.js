// Draws the shapes that stay on the screen, stroke by stroke, as if by hand.
const strokeGap = 160;
let ink,
  readyAt = 0;
const svgNode = (name) =>
  document.createElementNS("http://www.w3.org/2000/svg", name);
// All white edges lie below all strokes, or one stroke would cut another.
function inkLayers() {
  if (ink?.root.isConnected) return ink;
  const root = svgNode("svg"),
    edges = svgNode("g"),
    lines = svgNode("g");
  root.setAttribute("class", "ink");
  root.setAttribute("aria-hidden", "true");
  edges.setAttribute("class", "edge");
  root.append(edges, lines);
  document.body.append(root);
  return (ink = { root, edges, lines });
}
const fixed = (n) => String(Math.round(n * 10) / 10);
const at = ([x, y]) => fixed(x) + " " + fixed(y);
// Where a line bends gently it becomes a curve. A sharp corner stays one, so a
// circle of a few points is round and a square is still a square.
function smooth(points) {
  const last = points.length - 1;
  // A line that ends where it began goes on around.
  const [first, end] = [points[0], points[last]];
  const closed =
    last > 2 && Math.hypot(first[0] - end[0], first[1] - end[1]) < 3;
  const turn = points.map((point, i) => {
    const before = points[i - 1] ?? (closed && points[last - 1]),
      after = points[i + 1] ?? (closed && points[1]);
    if (!before || !after) return null;
    const a = Math.atan2(point[1] - before[1], point[0] - before[0]),
      b = Math.atan2(after[1] - point[1], after[0] - point[0]);
    const angle = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
    return angle > 1.2
      ? null
      : [(after[0] - before[0]) / 6, (after[1] - before[1]) / 6];
  });
  let d = "M" + at(points[0]);
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1],
      to = points[i];
    const [ax, ay] = turn[i - 1] ?? [0, 0],
      [bx, by] = turn[i] ?? [0, 0];
    d +=
      "C" +
      [[from[0] + ax, from[1] + ay], [to[0] - bx, to[1] - by], to]
        .map(at)
        .join(" ");
  }
  return d;
}
// Around the target, and a little further than it began, as by hand.
function loopPath(x, y, w, h) {
  const rx = (w / 2) * 1.08 + 12,
    ry = (h / 2) * 1.08 + 9;
  const points = [...Array(41)].map((_, i) => {
    const angle = ((-115 + i * 9.6) * Math.PI) / 180,
      grow = 0.96 + i * 0.002;
    return [
      x + w / 2 + Math.cos(angle) * rx * grow,
      y + h / 2 + Math.sin(angle) * ry * grow,
    ];
  });
  return "M" + points.map(at).join("L");
}
// Two points become a slight bend, so it looks drawn and stays off the words
// in between. The two short lines at its tip follow the last direction.
function arrowPaths(points) {
  let line = points;
  if (points.length === 2) {
    const [[x1, y1], [x2, y2]] = points;
    const long = Math.hypot(x2 - x1, y2 - y1) || 1,
      bend = Math.min(40, long * 0.12);
    line = [
      points[0],
      [
        (x1 + x2) / 2 - ((y2 - y1) / long) * bend,
        (y1 + y2) / 2 + ((x2 - x1) / long) * bend,
      ],
      points[1],
    ];
  }
  const tip = line.at(-1),
    before = line.at(-2);
  const angle = Math.atan2(tip[1] - before[1], tip[0] - before[0]);
  const side = (turn) => [
    tip[0] - 17 * Math.cos(angle + turn),
    tip[1] - 17 * Math.sin(angle + turn),
  ];
  return {
    line,
    paths: [smooth(line), `M${at(side(0.55))}L${at(tip)}L${at(side(-0.55))}`],
  };
}
function drawPaths(paths) {
  const { edges, lines } = inkLayers();
  const now = performance.now();
  readyAt = Math.max(readyAt, now);
  for (const d of paths) {
    for (const layer of [edges, lines]) {
      const path = svgNode("path");
      path.setAttribute("d", d);
      path.setAttribute("pathLength", "1");
      path.style.animationDelay = Math.round(readyAt - now) + "ms";
      layer.append(path);
    }
    readyAt += strokeGap;
  }
}
function words(text, left, top) {
  const el = document.createElement("div");
  el.className = "mark words";
  const label = bubble(text);
  el.append(label);
  document.body.append(el);
  const w = label.offsetWidth,
    h = label.offsetHeight;
  const [x, y] = [left(w, h), top(w, h)];
  el.style.left = inside(x, innerWidth - w) + "px";
  el.style.top = inside(y, innerHeight - h) + "px";
}
// Under what was drawn, or above it near the bottom of the screen.
function wordsBelow(text, { left, top, right, bottom }) {
  words(
    text,
    (w) => (left + right) / 2 - w / 2,
    (_, h) => (bottom + 14 + h <= innerHeight - 8 ? bottom + 14 : top - 14 - h),
  );
}
function drawShape(step) {
  const place = ([x, y]) => [(x * innerWidth) / 1000, (y * innerHeight) / 1000];
  if (step.action === "circle") {
    const [x, y] = place([step.x, step.y]),
      [w, h] = place([step.w, step.h]);
    drawPaths([loopPath(x, y, w, h)]);
    if (step.text)
      wordsBelow(step.text, {
        left: x,
        right: x + w,
        top: y - 9,
        bottom: y + h + 9,
      });
    return;
  }
  const strokes = step.path
    .split("|")
    .filter((line) => line.trim())
    .map((line) =>
      line
        .trim()
        .replace(/\s*,\s*/g, ",")
        .split(/[\s;]+/)
        .map((point) => place(point.split(",").map(Number))),
    );
  if (step.action === "arrow") {
    const { line, paths } = arrowPaths(strokes[0]);
    drawPaths(paths);
    if (!step.text) return;
    // Beside the middle, on the side it bends to.
    const middle = line[Math.floor((line.length - 1) / 2 + 0.5)];
    const [start, end] = [line[0], line.at(-1)];
    const off = [
      middle[0] - (start[0] + end[0]) / 2,
      middle[1] - (start[1] + end[1]) / 2,
    ];
    const long = Math.hypot(...off);
    const [nx, ny] = long > 1 ? off.map((n) => n / long) : [0, 1];
    return words(
      step.text,
      (w, h) => {
        const away = 12 + (Math.abs(nx) * w) / 2 + (Math.abs(ny) * h) / 2;
        return middle[0] + nx * away - w / 2;
      },
      (w, h) => {
        const away = 12 + (Math.abs(nx) * w) / 2 + (Math.abs(ny) * h) / 2;
        return middle[1] + ny * away - h / 2;
      },
    );
  }
  drawPaths(strokes.map(smooth));
  if (!step.text) return;
  const all = strokes.flat();
  const xs = all.map(([x]) => x),
    ys = all.map(([, y]) => y);
  wordsBelow(step.text, {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  });
}
