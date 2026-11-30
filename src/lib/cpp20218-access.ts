import type { SupabaseClient } from "@supabase/supabase-js";

export const CPP20218_COURSE_SLUG = "certificate-ii-security-operations";

/** Cluster access follows active enrolment, never the visitor's sign-in alone. */
export async function hasActiveCpp20218Enrollment(db: SupabaseClient, userKey: string) {
  const { data, error } = await db.from("course_enrollments").select("id")
    .eq("user_key", userKey).eq("course_slug", CPP20218_COURSE_SLUG)
    .eq("status", "active").maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}

export async function isActiveCpp20218Assignment(db: SupabaseClient, assignmentKey: string) {
  const { data, error } = await db.from("course_assignments").select("assignment_key")
    .eq("course_slug", CPP20218_COURSE_SLUG).eq("assignment_key", assignmentKey)
    .eq("is_active", true).maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}
