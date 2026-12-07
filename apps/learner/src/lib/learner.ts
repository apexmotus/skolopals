import "server-only";
import { createClient } from "@skolopals/shared/supabase/server";

/** RLS limits sessions to the classes this learner is placed in. */
export async function getUpcomingSessions(limit = 10) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("class_sessions")
    .select("*, class_groups(name, delivery_mode, subjects(name), rooms(name))")
    .gte("session_date", new Date().toISOString().slice(0, 10))
    .eq("status", "scheduled")
    .order("starts_at")
    .limit(limit);
  return data ?? [];
}

/** RLS limits this to the learner's own published reports. */
export async function getPublishedReports() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("progress_reports")
    .select("*, terms(year, term_number), progress_report_subjects(*, subjects(name), achievement_levels(label))")
    .not("published_at", "is", null)
    .order("issued_on", { ascending: false });
  return data ?? [];
}

/** Resources shared with this learner. RLS applies the four-way audience check. */
export async function getResources() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("resources")
    .select("*, subjects(name)")
    .order("created_at", { ascending: false });
  return data ?? [];
}

/** The signed-in learner's own record. RLS (`is_learner_self`) returns only theirs. */
export async function getMyLearner() {
  const supabase = await createClient();
  const { data } = await supabase.from("learners").select("id, full_name, student_number, grades(name)").maybeSingle();
  return data;
}
