import { Card, CardTitle, DetailRow, EmptyState, PageHeading } from "@skolopals/ui/ui";
import { getSession } from "@skolopals/shared/auth";
import { getMyLearner, getUpcomingSessions } from "@/lib/learner";
import { dateTime, firstName, greeting } from "@skolopals/shared/format";

export default async function LearnerOverview() {
  const [session, upcoming, me] = await Promise.all([getSession(), getUpcomingSessions(5), getMyLearner()]);

  return (
    <>
      <PageHeading
        title={`${greeting()}, ${firstName(session?.profile.full_name ?? "")}`}
        description="Your classes, your reports and your resources."
      />
      <Card>
        <CardTitle>Next classes</CardTitle>
        {upcoming.length === 0 ? (
          <EmptyState title="Nothing scheduled" description="Your classes will appear here once you are placed." />
        ) : (
          <ul className="flex flex-col gap-2">
            {upcoming.map((s) => (
              <li key={s.id} className="flex flex-wrap justify-between gap-2 text-[13px] text-ink">
                <span>{s.class_groups?.name}</span>
                <span className="text-muted">{dateTime(s.starts_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {me?.student_number ? (
        <Card>
          <CardTitle>About you</CardTitle>
          <DetailRow label="Student ID" value={me.student_number} />
          {me.grades?.name ? <DetailRow label="Grade" value={me.grades.name} /> : null}
          <p className="text-[12px] text-muted">You sign in with your Student ID.</p>
        </Card>
      ) : null}
    </>
  );
}
