export type FieldKey =
  | "memory"
  | "emotion"
  | "colour"
  | "tone"
  | "intensity"
  | "pulse"
  | "reply";

export interface RawField {
  key: FieldKey;
  value: string | string[] | number;
  line: number;
  column: number;
}

export interface GlyphAst {
  name: string;
  line: number;
  column: number;
  fields: RawField[];
}
