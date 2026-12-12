import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NAME_PATTERN,
  PHONE_PATTERN,
  ageOn,
  isValidEmail,
  isValidName,
  isValidSaIdNumber,
  normaliseAnyPhone,
  normalisePhone,
  ANY_PHONE_PATTERN,
} from "./validation.ts";

/** What the browser does with a `pattern` attribute. */
const matchesPattern = (pattern: string, value: string) => new RegExp(`^(?:${pattern})$`, "v").test(value);

test("normalises South African phone numbers however they are typed", () => {
  for (const input of ["0821234567", "082 123 4567", "+27 82 123 4567", "27821234567", "(082) 123-4567"]) {
    assert.equal(normalisePhone(input), "082 123 4567");
  }
  assert.equal(normalisePhone("011 555 1234"), "011 555 1234");
  for (const input of ["082123456", "08212345678", "0921234567", "abc", "", "+44 20 7946 0958"]) {
    assert.equal(normalisePhone(input), null);
  }
});

test("the phone pattern accepts what the server accepts", () => {
  for (const input of ["0821234567", "082 123 4567", "+27 82 123 4567", "+27821234567"]) {
    assert.ok(matchesPattern(PHONE_PATTERN, input), input);
    assert.ok(normalisePhone(input), input);
  }
  for (const input of ["082123456", "phone", "0921234567"]) {
    assert.ok(!matchesPattern(PHONE_PATTERN, input), input);
  }
});

test("names allow letters, spaces, hyphens and apostrophes only", () => {
  for (const input of ["Nomvula", "O’Brien", "Janse van Rensburg", "Ntšhepiso", "Mary-Jane", "D'Arcy"]) {
    assert.ok(isValidName(input), input);
    assert.ok(matchesPattern(NAME_PATTERN, input), input);
  }
  for (const input of ["", "   ", "Thabo2", "-Thabo", "Th@bo", "x".repeat(81)]) {
    assert.ok(!isValidName(input), input);
  }
});

test("emails", () => {
  assert.ok(isValidEmail("naledi@example.co.za"));
  assert.ok(!isValidEmail("naledi@example"));
  assert.ok(!isValidEmail("naledi example.com"));
});

test("South African ID numbers: date, citizenship and Luhn check digit", () => {
  assert.ok(isValidSaIdNumber("8001015009087"));
  assert.ok(!isValidSaIdNumber("8001015009088")); // wrong check digit
  assert.ok(!isValidSaIdNumber("8013015009087")); // month 13
  assert.ok(!isValidSaIdNumber("800101500908")); // 12 digits
});

test("age on a date", () => {
  const on = new Date("2026-12-12T12:00:00");
  assert.equal(ageOn("2010-11-11", on), 16);
  assert.equal(ageOn("2010-12-13", on), 15);
  assert.equal(ageOn("not a date", on), null);
});

test("any phone: South African, or a foreign number with its country code", () => {
  assert.equal(normaliseAnyPhone("072 123 4567"), "072 123 4567");
  assert.equal(normaliseAnyPhone("+44 7700 900123"), "+447700900123");
  assert.equal(normaliseAnyPhone("7700 900123"), null);
  assert.ok(matchesPattern(ANY_PHONE_PATTERN, "+44 7700 900123"));
  assert.ok(matchesPattern(ANY_PHONE_PATTERN, "072 123 4567"));
  assert.ok(!matchesPattern(ANY_PHONE_PATTERN, "call me"));
});
