"use client";

import type { ComponentProps, FormEvent } from "react";
import {
  ID_LAST4_PATTERN,
  NAME_HINT,
  NAME_MAX,
  NAME_PATTERN,
  PHONE_HINT,
  PHONE_PATTERN,
} from "@skolopals/shared/validation";
import { cx, inputClass } from "./button-styles";

function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cx(inputClass, className)} {...props} />;
}

/** Drops the characters `disallowed` matches as they are typed or pasted, keeping the caret in place. */
function strip(disallowed: RegExp) {
  return (event: FormEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const cleaned = input.value.replace(disallowed, "");
    if (cleaned === input.value) return;
    const caret = (input.selectionStart ?? cleaned.length) - (input.value.length - cleaned.length);
    input.value = cleaned;
    input.setSelectionRange(caret, caret);
  };
}

type InputProps = Omit<ComponentProps<"input">, "type">;

/** South African phone number: digits, spaces and a leading +27 only. Server side: `normalisePhone`. */
export function PhoneInput(props: InputProps) {
  return (
    <Input
      type="tel"
      inputMode="tel"
      autoComplete="tel"
      pattern={PHONE_PATTERN}
      maxLength={16}
      placeholder="082 123 4567"
      title={PHONE_HINT}
      onInput={strip(/[^\d+ ]/g)}
      {...props}
    />
  );
}

/** A person's first or last name: no digits or symbols. Server side: `isValidName`. */
export function NameInput(props: InputProps) {
  return (
    <Input
      type="text"
      pattern={NAME_PATTERN}
      maxLength={NAME_MAX}
      title={NAME_HINT}
      autoCapitalize="words"
      onInput={strip(/[0-9@#$%^&*()_+=[\]{};:"\\|<>/?!~`,]/g)}
      {...props}
    />
  );
}

/** A fixed number of digits, e.g. the last four of an ID number. */
export function DigitsInput({ digits = 4, ...props }: InputProps & { digits?: number }) {
  return (
    <Input
      type="text"
      inputMode="numeric"
      pattern={digits === 4 ? ID_LAST4_PATTERN : `[0-9]{${digits}}`}
      maxLength={digits}
      title={`${digits} digits`}
      onInput={strip(/\D/g)}
      {...props}
    />
  );
}

/** Rand amount: digits with an optional decimal part ("750", "1250.50"). */
export function AmountInput(props: InputProps) {
  return (
    <Input
      type="text"
      inputMode="decimal"
      pattern="[0-9]+([.,][0-9]{1,2})?"
      title="An amount in Rand, e.g. 750 or 1250.50"
      onInput={strip(/[^\d.,]/g)}
      {...props}
    />
  );
}

/** A whole number such as a year or a capacity. */
export function WholeNumberInput(props: InputProps) {
  return <Input type="text" inputMode="numeric" pattern="[0-9]+" title="Whole numbers only" onInput={strip(/\D/g)} {...props} />;
}
