import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const courseSlug = 'certificate-ii-security-operations';
const json = (data, init) => Response.json(data, init);
const mocks = { 'server-only': {}, 'next/server': { NextResponse: { json } }, '@/lib/cpp20218': { CPP20218_COURSE_SLUG: courseSlug } };
function load(relativePath, dependencies = {}) {
  const mod = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, {
    module: mod, exports: mod.exports, Request, Response, URL, console,
    require(name) { return Object.hasOwn(dependencies, name) ? dependencies[name] : Object.hasOwn(mocks, name) ? mocks[name] : require(name); },
  }, { filename: relativePath });
  return mod.exports;
}

// Tiny Supabase adapter with the actual eq filters used by the server paths.
function database(state) {
  return {
    from(table) {
      const filters = [];
      const query = {
        select() { return this; },
        eq(key, value) { filters.push([key, value]); return this; },
        order() { return this; },
        then(resolve, reject) {
          const rows = (state[table] ?? []).filter(row => filters.every(([key, value]) => row[key] === value));
          return Promise.resolve({ data: rows, error: state.failTable === table ? { message: 'database unavailable' } : null }).then(resolve, reject);
        },
        maybeSingle: async () => {
          if (state.failTable === table) return { data: null, error: { message: 'database unavailable' } };
          const rows = state[table] ?? [];
          return { data: rows.find(row => filters.every(([key, value]) => row[key] === value)) ?? null, error: null };
        },
      };
      return query;
    },
  };
}
const enrollment = (user, status, slug = courseSlug) => ({ id: `enrol-${user}`, user_key: user, course_slug: slug, status });
const assignment = (key, active = true, slug = courseSlug) => ({ id: key, assignment_key: key, course_slug: slug, is_active: active });
const request = () => new Request('https://ssta.example/submit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stage: 'prepare' }) });

test('access policy permits only active security enrolments and active security assignments', async () => {
  const { hasActiveCpp20218Enrollment, isActiveCpp20218Assignment } = load('../src/lib/cpp20218-access.ts');
  const state = {
    course_enrollments: [enrollment('active', 'active'), enrollment('archived', 'archived'), enrollment('revoked', 'revoked'), enrollment('other-course', 'active', 'another-course')],
    course_assignments: [assignment('assignment-1'), assignment('assignment-2'), assignment('assignment-3'), assignment('inactive', false), assignment('other-course-only', true, 'another-course')],
  };
  const db = database(state);
  assert.equal(await hasActiveCpp20218Enrollment(db, 'active'), true);
  for (const user of ['archived', 'revoked', 'other-course', 'nonenrolled']) assert.equal(await hasActiveCpp20218Enrollment(db, user), false, user);
  for (const key of ['assignment-1', 'assignment-2', 'assignment-3']) assert.equal(await isActiveCpp20218Assignment(db, key), true, key);
  for (const key of ['inactive', 'other-course-only', 'missing']) assert.equal(await isActiveCpp20218Assignment(db, key), false, key);
});


test('active enrolment opens all active cluster rows and student resources; archived and unknown learners stay locked', async () => {
  const access = load('../src/lib/cpp20218-access.ts');
  const state = {
    course_enrollments: [enrollment('active', 'active'), enrollment('archived', 'archived')],
    course_assignments: [assignment('assignment-1'), assignment('assignment-2'), assignment('inactive', false)],
    course_assignment_resources: [
      { id: 'slides-1', course_slug: courseSlug, assignment_key: 'assignment-1', audience: 'student', kind: 'slides', title: 'Slides', preview_bucket: 'resources', preview_path: 'slides.pdf', preview_mime_type: 'application/pdf', downloadable: true },
      { id: 'slides-2', course_slug: courseSlug, assignment_key: 'assignment-2', audience: 'student', kind: 'slides', title: 'Slides 2', preview_bucket: 'resources', preview_path: 'slides2.pdf', preview_mime_type: 'application/pdf', downloadable: true },
      { id: 'inactive-resource', course_slug: courseSlug, assignment_key: 'inactive', audience: 'student', kind: 'slides', title: 'Inactive', preview_bucket: 'resources', preview_path: 'inactive.pdf', preview_mime_type: 'application/pdf', downloadable: true },
      { id: 'admin-resource', course_slug: courseSlug, assignment_key: 'assignment-1', audience: 'admin', kind: 'assessor_key', title: 'Private', preview_bucket: 'resources', preview_path: 'private.pdf', preview_mime_type: 'application/pdf' },
    ],
    assignment_submissions: [{ user_key: 'active', course_slug: courseSlug, assignment_key: 'assignment-2', status: 'satisfactory' }],
  };
  const db = database(state);
  const cpp = load('../src/lib/cpp20218.ts', { 'next/cache': { unstable_noStore() {} }, '@/lib/supabase': { getSupabaseAdmin: () => db }, '@/lib/cpp20218-access': access });
  const available = await cpp.getStudentCppAssignments('active');
  assert.equal(available.length, 2);
  assert.deepEqual(Array.from(available, item => item.unlocked), [true, true]);
  assert.equal(available[1].status, 'satisfactory');
  assert.equal(available[0].resources[0].id, 'slides-1');
  for (const user of ['archived', 'nonenrolled']) {
    const locked = await cpp.getStudentCppAssignments(user);
    assert.equal(locked.length, 2);
    assert.ok(locked.every(item => !item.unlocked && item.resources.length === 0));
  }
  const resource = (userKey, resourceId, mode = 'preview', format = 'pdf') => cpp.getAssignmentResourceForStudent({ userKey, resourceId, mode, format });
  assert.equal((await resource('active', 'slides-1')).path, 'slides.pdf');
  assert.equal((await resource('active', 'slides-2')).path, 'slides2.pdf');
  assert.equal(await resource('archived', 'slides-1'), null);
  assert.equal(await resource('nonenrolled', 'slides-1'), null);
  assert.equal(await resource('active', 'inactive-resource'), null);
  assert.equal(await resource('active', 'admin-resource'), null);
  assert.equal(await resource('active', 'slides-1', 'download', 'docx'), null);
});

test('student submission rejects anonymous, non-enrolled and inactive or missing assignment requests', async () => {
  const access = load('../src/lib/cpp20218-access.ts');
  const state = { user: null, calls: 0, course_enrollments: [enrollment('active', 'active'), enrollment('archived', 'archived')], course_assignments: [assignment('assignment-1'), assignment('assignment-2'), assignment('inactive', false)] };
  const db = database(state);
  const { POST } = load('../src/app/api/student/assignments/[assignmentKey]/submit/route.ts', {
    '@/lib/auth': { getCurrentUser: async () => state.user && { id: state.user } },
    '@/lib/supabase': { getSupabaseAdmin: () => db },
    '@/lib/cpp20218-access': access,
    '@/lib/assignment-upload-server': { processAssignmentUpload: async () => { state.calls++; return { success: true }; } },
  });
  const submit = key => POST(request(), { params: Promise.resolve({ assignmentKey: key }) });
  assert.equal((await submit('assignment-1')).status, 401);
  state.user = 'archived'; assert.equal((await submit('assignment-1')).status, 403);
  state.user = 'nonenrolled'; assert.equal((await submit('assignment-1')).status, 403);
  state.user = 'active'; assert.equal((await submit('inactive')).status, 403);
  assert.equal((await submit('missing')).status, 403);
  assert.equal(state.calls, 0);
  for (const key of ['assignment-1', 'assignment-2']) assert.equal((await submit(key)).status, 200);
  assert.equal(state.calls, 2);
});

test('cluster checkout cannot create another payment', async () => {
  const access = load('../src/lib/cpp20218-access.ts');
  const state = { user: null, calls: 0, course_enrollments: [enrollment('active', 'active'), enrollment('archived', 'archived')], course_assignments: [assignment('assignment-1')] };
  const db = database(state);
  const { POST } = load('../src/app/api/student/assignments/checkout/route.ts', {
    '@/lib/auth': { getCurrentUser: async () => state.user && { id: state.user } },
    '@/lib/supabase': { getSupabaseAdmin: () => db, isSupabaseAuthConfigured: () => true },
    '@/lib/cpp20218-access': access,
    '@/lib/stripe': { isStripeConfigured: () => true, createStripeCheckoutSession: async () => { state.calls++; return {}; }, getStripeUserMessage: error => error.message },
    '@/lib/payments': { createPaymentIntent: async () => { state.calls++; } },
    '@/lib/security-enrollment': { linkSecurityEnrollment: async () => {}, SECURITY_CLUSTER_ONE_AMOUNT: 15000 },
  });
  assert.equal((await POST(request())).status, 401);
  state.user = 'archived'; assert.equal((await POST(request())).status, 403);
  state.user = 'active'; assert.equal((await POST(request())).status, 409);
  assert.equal(state.calls, 0);
});

test('admin upload follows the same active-enrolment and active-cluster policy', async () => {
  const access = load('../src/lib/cpp20218-access.ts');
  const state = { calls: 0, course_enrollments: [enrollment('active', 'active'), enrollment('archived', 'archived')], course_assignments: [assignment('assignment-2'), assignment('inactive', false)] };
  const db = database(state);
  const { POST } = load('../src/app/api/admin/assignments/upload/route.ts', {
    '@/lib/admin': { requireAdmin: async () => ({ email: 'trainer@example.test' }) },
    '@/lib/admin-data': { getAdminSnapshot: async () => ({}) },
    '@/lib/cpp20218-access': access,
    '@/lib/supabase': { getSupabaseAdmin: () => db },
    '@/lib/assignment-upload-server': { processAssignmentUpload: async (_request, _db, user, key, actor) => { state.calls++; return { success: true, user, key, actor }; } },
  });
  const upload = (userKey, assignmentKey) => POST(new Request('https://ssta.example/admin-upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userKey, assignmentKey }) }));
  assert.equal((await upload('archived', 'assignment-2')).status, 403);
  assert.equal((await upload('missing', 'assignment-2')).status, 403);
  assert.equal((await upload('active', 'inactive')).status, 403);
  assert.equal((await upload('active', 'missing')).status, 403);
  assert.equal(state.calls, 0);
  const response = await upload('active', 'assignment-2');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).actor, 'trainer@example.test');
  assert.equal(state.calls, 1);
});
