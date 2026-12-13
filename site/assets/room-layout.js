const inch = 2.54;
const door = { left: 6 * inch, size: 32 * inch };
const round = (n) => Math.round(n * 100) / 100;
function initial(kind, imperial, gap) {
  const bed = kind === "bedroom";
  const w = imperial ? (bed ? 144 : 168) * inch : bed ? 360 : 420;
  const h = imperial ? 144 * inch : 360;
  const piece = (type, width, depth, x, y, rotation = 0) => ({ type, width: round(width), depth: round(depth), x: round(x), y: round(y), rotation });
  return { kind, imperial, width: round(w), depth: round(h), pieces: bed ? [
    piece("bed_double", 60 * inch, 80 * inch, gap !== void 0 ? (gap + 30) * inch : (w - 24 * inch) / 2, 40 * inch),
    piece("wardrobe", 72 * inch, 24 * inch, w - 12 * inch, 36 * inch, 90)
  ] : [
    piece("sofa", 84 * inch, 36 * inch, w / 2, 18 * inch),
    piece("coffee_table", 48 * inch, 24 * inch, w / 2, (48 + (gap ?? 18)) * inch),
    piece("tv_stand", 60 * inch, 16 * inch, w / 2, h - 8 * inch, 180)
  ] };
}
function bounds(p) {
  const w = (p.rotation % 180 ? p.depth : p.width) / 2;
  const h = (p.rotation % 180 ? p.width : p.depth) / 2;
  return { left: p.x - w, right: p.x + w, top: p.y - h, bottom: p.y + h };
}
const overlaps = (a, b) => a.right > b.left + 1e-3 && b.right > a.left + 1e-3 && a.bottom > b.top + 1e-3 && b.bottom > a.top + 1e-3;
function fits(room) {
  const boxes = room.pieces.map(bounds);
  const entry = { left: door.left, right: door.left + door.size, bottom: room.depth, top: room.depth - door.size };
  return boxes.every((b, i) => b.left >= -1e-3 && b.top >= -1e-3 && b.right <= room.width + 1e-3 && b.bottom <= room.depth + 1e-3 && !overlaps(b, entry) && boxes.every((other, j) => i === j || !overlaps(b, other)));
}
function encodeRoom(room) {
  return [
    "v1",
    room.kind,
    room.imperial ? "in" : "cm",
    room.width,
    room.depth,
    ...room.pieces.flatMap((p) => [p.x, p.y, p.rotation, p.width, p.depth])
  ].join(",");
}
function decodeRoom(value) {
  if (value.length > 200) return null;
  const [v, kind, units, ...fields] = value.split(",");
  if (v !== "v1" || kind !== "bedroom" && kind !== "living" || units !== "in" && units !== "cm") return null;
  const template = initial(kind, units === "in");
  if (fields.length !== 2 + 5 * template.pieces.length || fields.some((n) => !/^\d{1,4}(?:\.\d{1,2})?$/.test(n))) return null;
  const [width, depth, ...values] = fields.map(Number);
  if (width < 180 || width > 1e3 || depth < 180 || depth > 1e3) return null;
  const pieces = template.pieces.map(({ type }, i) => {
    const [x, y, rotation, width2, depth2] = values.slice(i * 5, i * 5 + 5);
    return { type, x, y, rotation, width: width2, depth: depth2 };
  });
  if (pieces.some((p) => ![0, 90, 180, 270].includes(p.rotation) || p.width < 30 || p.depth < 30 || p.width > 350 || p.depth > 350)) return null;
  const room = { ...template, width, depth, pieces };
  return fits(room) ? room : null;
}
export {
  bounds,
  decodeRoom,
  door,
  encodeRoom,
  fits,
  inch,
  initial,
  round
};
