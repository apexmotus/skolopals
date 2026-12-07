import { test } from "node:test";
import assert from "node:assert/strict";
import { learnerLoginEmail, normaliseStudentId, signInEmailFor } from "./student-id.ts";

test("normalises a Student ID however it is typed", () => {
  for (const input of ["SK26-0042", "sk260042", " sk26 0042 ", "SK-26-0042"]) {
    assert.equal(normaliseStudentId(input), "SK26-0042");
  }
  for (const input of ["SK26-42", "SK2026-0042", "thabo", ""]) {
    assert.equal(normaliseStudentId(input), null);
  }
});

test("a Student ID signs in as its synthetic address; an email as itself", () => {
  assert.equal(learnerLoginEmail("SK26-0042"), "sk26-0042@id.skolopalsedu.co.za");
  assert.equal(signInEmailFor("sk26 0042"), "sk26-0042@id.skolopalsedu.co.za");
  assert.equal(signInEmailFor(" Thabo@Example.com "), "thabo@example.com");
  assert.equal(signInEmailFor("thabo"), null);
});
