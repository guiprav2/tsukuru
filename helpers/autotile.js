// Turns a layer's rectangles into autotile outlines, for SVG or Path2D: each color's touching rectangles become one
// shape, set in from the tile grid, with rounded corners. Where two only touch at a corner, a neck connects them.
let MARGIN = 1 / 8, RADIUS = 5 / 16, NECK = 1 / 2; // of a tile; NECK is how far from the corner a neck begins

// rects are { x, y, w, h, color } in a room of width × height, all in pixels. Gives [{ color, d }], bottom to top. If the rectangles leave no
// gaps in the room, the most common color is the ground: it's solid, and the others lie on it.
export function autotile(rects, width, height, tile = 32) {
  // Works on the uneven grid that all the edges make, as rectangles can be off the tile grid.
  let edges = (from, size, end) => [...new Set([0, end, ...rects.flatMap(r => [r[from], r[from] + r[size]])])].sort((a, b) => a - b);
  let xs = edges('x', 'w', width), ys = edges('y', 'h', height), cells = ys.slice(1).map(() => Array(xs.length - 1).fill(null)), areas = {};
  for (let { x, y, w, h, color } of rects) {
    areas[color] = (areas[color] || 0) + w * h;
    let left = xs.indexOf(x), right = xs.indexOf(x + w), bottom = ys.indexOf(y + h);
    for (let j = ys.indexOf(y); j < bottom; j++) cells[j].fill(color, left, right);
  }
  let colors = Object.keys(areas).sort((a, b) => areas[b] - areas[a]);
  let ground = cells.flat().includes(null) ? null : colors[0];
  return colors.map(color => ({ color, d: color === ground ? `M0 0H${width}V${height}H0Z` : outline(cells, xs, ys, color, tile) }));
}

function outline(cells, xs, ys, color, tile) {
  let margin = MARGIN * tile;
  let across = xs.length - 1, down = ys.length - 1;
  let filled = (i, j) => cells[j]?.[i] === color;
  let outside = (i, j) => i < 0 || j < 0 || i >= across || j >= down;

  // How far in an edge goes, for the side of cell i, j that faces (ox, oy). Thin pieces go in less, so they don't vanish.
  // At the room's edge it goes far out instead, as if the shape went on.
  let inset = (i, j, ox, oy) => {
    if (outside(i + ox, j + oy)) return -tile;
    let depth = 0;
    while (filled(i, j)) {
      depth += ox ? xs[i + 1] - xs[i] : ys[j + 1] - ys[j];
      i -= ox;
      j -= oy;
    }
    return outside(i, j) ? margin : Math.min(margin, depth / 4);
  };

  // The sides of cells that face something else, with the shape on their right.
  let starts = new Map(), sides = [];
  let add = (x, y, dx, dy, inset) => {
    let side = { x, y, dx, dy, inset, used: false }, key = x + ',' + y;
    sides.push(side);
    starts.set(key, [...(starts.get(key) || []), side]);
  };
  for (let j = 0; j < down; j++) {
    for (let i = 0; i < across; i++) {
      if (!filled(i, j)) continue;
      if (!filled(i, j - 1)) add(i, j, 1, 0, inset(i, j, 0, -1));
      if (!filled(i + 1, j)) add(i + 1, j, 0, 1, inset(i, j, 1, 0));
      if (!filled(i, j + 1)) add(i + 1, j + 1, -1, 0, inset(i, j, 0, 1));
      if (!filled(i - 1, j)) add(i, j + 1, 0, -1, inset(i, j, -1, 0));
    }
  }

  let d = '';
  for (let first of sides) {
    if (first.used) continue;
    // Follows the sides around, joining straight ones into lines.
    let lines = [], side = first;
    while (!side.used) {
      side.used = true;
      let last = lines.at(-1), x = xs[side.x], y = ys[side.y];
      if (last && last.dx === side.dx && last.dy === side.dy) last.inset = Math.min(last.inset, side.inset);
      else lines.push({ ...side, x, y, neck: side.neck });
      let next = starts.get(side.x + side.dx + ',' + (side.y + side.dy));
      // Two ways on means that two pieces touch at this corner. Turning left crosses over to the other piece.
      let turn = next.length > 1 && next.find(n => n.dx === side.dy && n.dy === -side.dx);
      if (turn) turn.neck = true;
      side = turn || next[0];
    }
    if (lines.length > 1 && lines[0].dx === lines.at(-1).dx && lines[0].dy === lines.at(-1).dy) {
      let last = lines.pop();
      lines[0] = { ...last, inset: Math.min(last.inset, lines[0].inset) };
    } else if (first.neck) lines[0].neck = true;

    let length = i => { let a = lines[i], b = lines[(i + 1) % lines.length]; return Math.abs(b.x - a.x) + Math.abs(b.y - a.y); };
    let points = lines.flatMap((b, i) => {
      let before = (i || lines.length) - 1, a = lines[before]; // the corner where line a meets line b
      let ax = -a.dy * a.inset, ay = a.dx * a.inset, bx = -b.dy * b.inset, by = b.dx * b.inset;
      // On a diagonal run of single tiles, skipping the corners between necks makes a smooth band.
      let turnsRight = b.dx === -a.dy && b.dy === a.dx, short = length(before) <= tile && length(i) <= tile;
      if (!b.neck && turnsRight && short && a.neck && lines[(i + 1) % lines.length].neck) return [];
      if (!b.neck) return [[b.x + ax + bx, b.y + ay + by]];
      let k = Math.min(NECK * tile, length(before) / 2, length(i) / 2);
      return [[b.x + ax - a.dx * k, b.y + ay - a.dy * k], [b.x + bx + b.dx * k, b.y + by + b.dy * k]];
    });
    d += rounded(points, RADIUS * tile);
  }
  return d;
}

function rounded(points, radius) {
  let far = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  points = points.filter((p, i) => far(p, points[(i + 1) % points.length]) > 0.01);
  let at = p => p.map(n => +n.toFixed(2)).join(' ');
  return points.map((p, i) => {
    let toward = q => { let t = Math.min(radius, far(p, q) / 2) / far(p, q); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; };
    return `${i ? 'L' : 'M'}${at(toward(points.at(i - 1)))}Q${at(p)} ${at(toward(points[(i + 1) % points.length]))}`;
  }).join('') + 'Z';
}
