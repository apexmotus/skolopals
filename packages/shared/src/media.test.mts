import { test } from "node:test";
import assert from "node:assert/strict";
import { instructionMedia } from "./media.ts";

const offered = ["english", "afrikaans", "setswana", "isizulu", "sasl"].map((code) => ({ code }));
const codes = (list: { code: string }[]) => list.map((l) => l.code);
const maths = { code: "mathematics", isLanguage: false };

test("a language subject is taught in that language, at every grade", () => {
  assert.deepEqual(codes(instructionMedia({ code: "isizulu", isLanguage: true }, ["fet"], offered)), ["isizulu"]);
  assert.deepEqual(codes(instructionMedia({ code: "english", isLanguage: true }, ["foundation"], offered)), ["english"]);
});

test("Foundation Phase content subjects may be taught in any language the centre offers", () => {
  assert.deepEqual(codes(instructionMedia(maths, ["foundation"], offered)), codes(offered));
});

test("from Grade 4, content subjects are taught in English or Afrikaans", () => {
  for (const phase of ["intermediate", "senior", "fet"]) {
    assert.deepEqual(codes(instructionMedia(maths, [phase], offered)), ["english", "afrikaans"]);
  }
});

test("a subject across several grades gets every language one of them allows", () => {
  assert.deepEqual(codes(instructionMedia(maths, ["foundation", "intermediate"], offered)), codes(offered));
});

test("before a grade is chosen, nothing is ruled out", () => {
  assert.deepEqual(codes(instructionMedia(maths, [], offered)), codes(offered));
});
