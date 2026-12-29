// The plan of a maze (helpers/maze.js) in the room builder, drawn on a canvas.
import { CLOSED, OPEN, angleOf, centerOf, cornersOf, isCorner, leadsNowhere, longOf, nextTo, stepOf, toMaze, typeOf } from './maze.js';

let rad = Math.PI / 180, FONT = '600 13px "Barlow Semi Condensed", sans-serif', INK = '#0c2a2b';
// How places come on the canvas: { k, x, y }
export function fitMaze(d, [w, h]) {
  let at = d.rooms.map(r => centerOf(d, r)), xs = at.map(p => p[0]), ys = at.map(p => p[1]), room = d.radius * 3.4, long = [Math.max(...xs) - Math.min(...xs) + room, Math.max(...ys) - Math.min(...ys) + room], k = Math.min(w / long[0], (h - 20) / long[1], 0.11);
  return { k, x: w / 2 - ((Math.max(...xs) + Math.min(...xs)) / 2) * k, y: h / 2 - ((Math.max(...ys) + Math.min(...ys)) / 2) * k };
}
export let spotOn = (fit, [x, y]) => [(x - fit.x) / fit.k, (y - fit.y) / fit.k];
let trace = (ctx, points) => { ctx.beginPath(); points.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y)); ctx.closePath(); };
let mix = (hex, to, much) => `rgb(${[1, 3, 5].map((i, n) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - much) + to[n] * much)).join()})`;

export function drawMaze(ctx, d, { fit, size: [w, h], floor: size2, room: chosen, tool, type, camera, over }) { // floor: the size of a room's own
  let on = ([x, y]) => [x * fit.k + fit.x, y * fit.k + fit.y], R = d.radius * fit.k;
  ctx.fillStyle = INK, ctx.fillRect(0, 0, w, h);
  ctx.lineCap = 'round', ctx.lineJoin = 'round', ctx.textAlign = 'center', ctx.textBaseline = 'middle';
  let empty = ({ q, r }, hot, color) => { let c = centerOf(d, { q, r }), [x, y] = on(c); trace(ctx, cornersOf(d, c, d.radius * 0.86).map(on)); ctx.setLineDash([4, 5]), ctx.lineWidth = 1.5, ctx.strokeStyle = hot ? color : '#4b7f7c', ctx.stroke(), ctx.setLineDash([]); if (hot) ctx.globalAlpha = 0.35, ctx.fillStyle = color, ctx.fill(), ctx.globalAlpha = 1; ctx.fillStyle = hot ? '#ffffff' : '#7fb5b0', ctx.font = `600 ${Math.max(14, Math.min(26, R * 0.6))}px "Barlow Semi Condensed", sans-serif`, ctx.fillText('+', x, y + 1); };
  // Junctions across corners
  for (let r of d.rooms) for (let i = 0; i < d.sides; i++) if (isCorner(d, i) && r.doors[i] === OPEN && !leadsNowhere(d, r, i)) { let c = centerOf(d, r), a = angleOf(d, i) * rad, to = f => on([c[0] + Math.sin(a) * f, c[1] - Math.cos(a) * f]); ctx.lineWidth = d.wide * fit.k, ctx.strokeStyle = '#2f6d66', ctx.lineCap = 'butt', ctx.beginPath(), ctx.moveTo(...to(d.radius)), ctx.lineTo(...to(d.radius * Math.SQRT2)), ctx.stroke(), ctx.lineCap = 'round'; }
  for (let r of d.rooms) {
    let t = typeOf(d, r.type), c = centerOf(d, r), points = cornersOf(d, c, d.radius - 14).map(on), hot = over?.room?.id === r.id;
    trace(ctx, points), (ctx.fillStyle = mix(t.color, [12, 42, 43], hot ? 0.25 : r.id === chosen ? 0.12 : 0.42)), ctx.fill();
    for (let layer of t.layers) if (layer.visible) for (let s of layer.rects) { if (!(s.tall > 12)) continue; let points = [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]].map(([x, y]) => on(toMaze(d, r, [x - size2[0] / 2, y - size2[1] / 2]))); trace(ctx, points), (ctx.fillStyle = 'rgba(8,38,30,.4)'), ctx.fill(); }
    r.doors.forEach((state, i) => {
      let [p, q] = [points[i], points[(i + 1) % d.sides]], half = Math.min(0.42, d.wide / longOf(d) / 2), at = f => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f], line = (a, b, color, wide) => { ctx.beginPath(), ctx.moveTo(...at(a)), ctx.lineTo(...at(b)), (ctx.strokeStyle = color), (ctx.lineWidth = wide), ctx.stroke(); }, wide = Math.max(1.6, R * 0.075);
      let lit = over?.room?.id === r.id && over.door === i && (tool === 'door' || (tool === 'select' && r.id === chosen));
      if (state === CLOSED) line(0, 1, '#f0fdf4', wide); else { line(0, 0.5 - half, '#f0fdf4', wide), line(0.5 + half, 1, '#f0fdf4', wide); if (leadsNowhere(d, r, i)) line(0.5 - half + 0.05, 0.5 + half - 0.05, '#fb923c', wide * 0.7); }
      if (r.portals?.[i]) line(0.5 - half + 0.05, 0.5 + half - 0.05, '#38bdf8', wide * 1.6); // it leads elsewhere
      if (lit) line(0.5 - half, 0.5 + half, '#fde047', wide * 1.6);
    });
    if (r.id === chosen) trace(ctx, cornersOf(d, c, d.radius - 6).map(on)), (ctx.strokeStyle = '#fde047'), (ctx.lineWidth = 3), ctx.stroke();
    if (r.id === d.start.room) { let [x, y] = on(c); ctx.fillStyle = '#0c2a2b', ctx.font = FONT, ctx.fillText('Start', x, y + R * 0.5); }
  }
  let now = d.rooms.find(r => r.id === chosen);
  if (now && tool === 'select') for (let i = 0; i < d.sides; i++) if (!nextTo(d, now, i)) { let [q, r] = stepOf(d, i); empty({ q: now.q + q, r: now.r + r }, over?.plus === i, typeOf(d, now.type).color); }
  if (tool === 'add' && over && !over.room) empty(over, true, type.color);
  if (!camera) return;
  let [x, y] = on([camera.x, camera.y]), a = camera.yaw * rad, s = Math.max(6, Math.min(11, R * 0.3));
  ctx.save(), ctx.translate(x, y), ctx.rotate(a);
  ctx.fillStyle = 'rgba(253,224,71,.25)', ctx.beginPath(), ctx.moveTo(0, 0), ctx.arc(0, 0, s * 3.2, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55), ctx.fill();
  ctx.beginPath(), ctx.moveTo(0, -s), ctx.lineTo(s * 0.7, s * 0.75), ctx.lineTo(0, s * 0.35), ctx.lineTo(-s * 0.7, s * 0.75), ctx.closePath(), (ctx.fillStyle = '#fde047'), (ctx.strokeStyle = INK), (ctx.lineWidth = 2), ctx.stroke(), ctx.fill(), ctx.restore();
}
