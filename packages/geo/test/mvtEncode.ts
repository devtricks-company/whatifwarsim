import { PbfWriter } from "pbf";

/** Test helper: a minimal Mapbox Vector Tile encoder (a `class` property, plus any others, per feature). */
export interface TestFeature {
  /** 2 = line, 3 = polygon. */
  type: 2 | 3;
  cls: string;
  /** More properties: strings, or whole numbers ≥ 0. */
  props?: Record<string, string | number>;
  /** Rings or lines in tile coordinates (0–extent, y down). */
  parts: [number, number][][];
}

export const TEST_EXTENT = 4096;

export function encodeTile(layers: Record<string, TestFeature[]>): Uint8Array {
  const pbf = new PbfWriter();
  for (const [name, features] of Object.entries(layers)) pbf.writeMessage(3, writeLayer, { name, features });
  return pbf.finish();
}

function writeLayer({ name, features }: { name: string; features: TestFeature[] }, pbf: PbfWriter): void {
  const keys: string[] = [];
  const values: (string | number)[] = [];
  const indexOf = <T>(list: T[], item: T) => (list.includes(item) ? list.indexOf(item) : list.push(item) - 1);
  const tags = features.map((f) =>
    Object.entries({ class: f.cls, ...f.props }).flatMap(([k, v]) => [indexOf(keys, k), indexOf(values, v)]),
  );
  pbf.writeVarintField(15, 2);
  pbf.writeStringField(1, name);
  features.forEach((f, i) => pbf.writeMessage(2, writeFeature, { f, tags: tags[i]! }));
  for (const k of keys) pbf.writeStringField(3, k);
  for (const v of values) {
    pbf.writeMessage(4, (value: string | number, p: PbfWriter) => (typeof value === "string" ? p.writeStringField(1, value) : p.writeVarintField(5, value)), v);
  }
  pbf.writeVarintField(5, TEST_EXTENT);
}

function writeFeature({ f, tags }: { f: TestFeature; tags: number[] }, pbf: PbfWriter): void {
  pbf.writePackedVarint(2, tags);
  pbf.writeVarintField(3, f.type);
  pbf.writePackedVarint(4, encodeGeometry(f.parts, f.type === 3));
}

function encodeGeometry(parts: [number, number][][], close: boolean): number[] {
  const command = (id: number, count: number) => (id & 0x7) | (count << 3);
  const zigzag = (n: number) => (n << 1) ^ (n >> 31);
  const out: number[] = [];
  let x = 0;
  let y = 0;
  for (const part of parts) {
    const [first, ...rest] = part;
    if (!first) continue;
    out.push(command(1, 1), zigzag(first[0] - x), zigzag(first[1] - y));
    [x, y] = first;
    out.push(command(2, rest.length));
    for (const [px, py] of rest) {
      out.push(zigzag(px - x), zigzag(py - y));
      x = px;
      y = py;
    }
    if (close) out.push(command(7, 1));
  }
  return out;
}
