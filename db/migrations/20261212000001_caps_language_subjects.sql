-- Every official language as a subject, and every official language as a
-- medium of instruction.
--
-- The centre now teaches each official language as a subject (Home or First
-- Additional Language, Grade R to 12), and a subject's medium follows CAPS and
-- the Language in Education Policy rather than a fixed list of three:
--
--   * a language subject is taught in that language;
--   * Foundation Phase content subjects may be taught in any official language;
--   * from Grade 4 content subjects are taught in English or Afrikaans.
--
-- That rule lives in packages/shared/src/media.ts, which every medium picker
-- uses. is_instruction_medium stays as the centre's on/off switch for a
-- language it can't staff; this migration switches every language on.
--
-- A language subject's code is the language's code, so the rule can match
-- them without a mapping table.

update public.languages set is_instruction_medium = true;

-- Languages first in subject lists, as on a CAPS report: move the content
-- subjects down to make room, then add the missing languages.
update public.subjects set sort_order = sort_order + 9 where not is_language;

insert into public.subjects (code, name, description, is_language, sort_order) values
  ('sesotho',    'Sesotho',                     'Home or First Additional Language', true,  4),
  ('isizulu',    'isiZulu',                     'Home or First Additional Language', true,  5),
  ('isixhosa',   'isiXhosa',                    'Home or First Additional Language', true,  6),
  ('sepedi',     'Sepedi',                      'Home or First Additional Language', true,  7),
  ('isindebele', 'isiNdebele',                  'Home or First Additional Language', true,  8),
  ('siswati',    'siSwati',                     'Home or First Additional Language', true,  9),
  ('tshivenda',  'Tshivenda',                   'Home or First Additional Language', true, 10),
  ('xitsonga',   'Xitsonga',                    'Home or First Additional Language', true, 11),
  ('sasl',       'South African Sign Language', 'Home Language',                     true, 12)
on conflict (code) do update set
  name = excluded.name, description = excluded.description,
  is_language = excluded.is_language, sort_order = excluded.sort_order;

-- Offered at every grade, like English, Afrikaans and Setswana.
insert into public.subject_offerings (subject_code, grade_code)
select s.code, g.code
from public.subjects s
cross join public.grades g
where s.code in ('sesotho', 'isizulu', 'isixhosa', 'sepedi', 'isindebele', 'siswati', 'tshivenda', 'xitsonga', 'sasl')
on conflict do nothing;

comment on column public.languages.is_instruction_medium is
  'True when the centre can teach in this language. Which of these a subject may '
  'be taught in at a grade is decided by the CAPS rule in packages/shared/src/media.ts.';
