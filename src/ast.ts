export type FieldKey =
  | "memory"
  | "emotion"
  | "colour"
  | "tone"
  | "intensity"
  | "pulse";

export interface RawField {
  key: FieldKey;
  value: string | string[] | number;
  line: number;
  column: number;
}

export interface SigilAst {
  name: string;
  line: number;
  column: number;
  fields: RawField[];
}
