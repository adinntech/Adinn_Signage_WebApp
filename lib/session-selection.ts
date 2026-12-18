import { dayKeyIST, dayLabel, scopeRuns, type TrackPoint } from "./tracking-playback";

/**
 * Session View selection of the tracking map (Name | Sessions | Days) and its route groups. Pure: no React, no API, no Google Maps, so the
 * rules are unit-tested (tests/unit/session-selection.test.ts).
 *
 * - People are identified by `type:id` (the login user id the server sends), never by display name: two people with the same name stay
 *   two options, and two employees of one vendor company stay two people.
 * - Sessions are identified by their server id; "Session N" is the server's per-person number (never re-numbered here).
 * - Days are Asia/Kolkata calendar days of the drawn points, with the same END-point rule as everywhere else (`scopeRuns`).
 * - The selection only narrows what the SERVER already sent for this project; it never widens access and never sends a request.
 */
export const EVERYONE = "";
export const ALL = "";

export interface SelPerson { id: string; name: string; type: "IN_HOUSE" | "VENDOR"; vendorName?: string | null }
export interface SelSession { id: string; number: number | null; person: SelPerson; startedAt: string }
export interface Selection { person: string; session: string; day: string }
export const EMPTY_SELECTION: Selection = { person: EVERYONE, session: ALL, day: ALL };

export const personKeyOf = (p: Pick<SelPerson, "id" | "type">) => `${p.type}:${p.id}`;
/**
 * What Live Track asks the server: ONLY active sessions, narrowed by Person alone. The Session, Date, Status and Type filters of the
 * Recce Sessions page are deliberately not part of it. `selPerson` is the Session View person key (`type:id` or Everyone); `pagePerson`
 * is the person filter of the page (used when the view still says Everyone).
 */
export function liveQueryFilters(selPerson: string, pagePerson?: string | null): { status: "ACTIVE"; personId?: string } {
  const id = selPerson !== EVERYONE ? selPerson.slice(selPerson.indexOf(":") + 1) : pagePerson ?? "";
  return id ? { status: "ACTIVE", personId: id } : { status: "ACTIVE" };
}
export const sessionName = (s: Pick<SelSession, "number">) => `Session ${s.number ?? "?"}`;

/** One option per person (by id). A name shared by two people gets the team / vendor and a short id so they can be told apart. */
export function personOptions(sessions: SelSession[]) {
  const by = new Map<string, SelPerson>();
  for (const s of sessions) if (!by.has(personKeyOf(s.person))) by.set(personKeyOf(s.person), s.person);
  const list = [...by.entries()].map(([key, p]) => ({ key, person: p }));
  const count = new Map<string, number>();
  for (const x of list) count.set(x.person.name.trim().toLowerCase(), (count.get(x.person.name.trim().toLowerCase()) ?? 0) + 1);
  return list
    .map(({ key, person }) => {
      const team = person.type === "VENDOR" ? `Vendor${person.vendorName ? ` · ${person.vendorName}` : ""}` : "In-house";
      const dup = (count.get(person.name.trim().toLowerCase()) ?? 0) > 1;
      return { key, name: person.name, label: dup ? `${person.name} (${team} · …${person.id.slice(-4)})` : `${person.name} · ${team}` };
    })
    .sort((a, b) => a.label.localeCompare(b.label) || a.key.localeCompare(b.key));
}

/** Sessions of the chosen person ("Session N"), or of everyone ("Name — Session N"), oldest first. */
export function sessionOptions(sessions: SelSession[], person: string) {
  const names = new Map(personOptions(sessions).map((p) => [p.key, p.label]));
  return sessions
    .filter((s) => person === EVERYONE || personKeyOf(s.person) === person)
    .slice()
    .sort((a, b) => (person === EVERYONE ? (names.get(personKeyOf(a.person)) ?? "").localeCompare(names.get(personKeyOf(b.person)) ?? "") : 0) || (a.number ?? 0) - (b.number ?? 0) || a.startedAt.localeCompare(b.startedAt))
    .map((s) => ({ id: s.id, label: person === EVERYONE ? `${s.person.name} — ${sessionName(s)}` : sessionName(s) }));
}

/** Sessions in the person + session scope (no day filter). */
export function scopedSessions<S extends SelSession>(sessions: S[], sel: Pick<Selection, "person" | "session">) {
  return sessions.filter((s) => (sel.person === EVERYONE || personKeyOf(s.person) === sel.person) && (sel.session === ALL || s.id === sel.session));
}

/**
 * Options of the Route & Travel "Session" dropdown: every session of the chosen PERSON (all sessions when Everyone), never narrowed by the
 * session already selected. Choosing a session only changes what is shown; it must not remove the other options.
 */
export function sessionsOfPerson<S extends SelSession>(sessions: S[], sel: Pick<Selection, "person">) {
  return scopedSessions(sessions, { person: sel.person, session: ALL });
}

/** Days (IST) that have drawn points (END-point rule) in the given sessions, oldest first. */
export function dayOptions<S extends SelSession>(sessions: S[], pointsOf: (s: S) => TrackPoint[]) {
  const keys = new Set<string>();
  for (const s of sessions) for (const p of pointsOf(s)) keys.add(dayKeyIST(p.endAt ?? p.at));
  return [...keys].sort().map((key) => ({ key, label: dayLabel(key) }));
}

/**
 * The selection made valid for the data: a person who is gone -> Everyone; a session that does not belong to the chosen person (or is
 * gone) -> All sessions; a day the scope has no point on -> All days. Never keeps another person's session id.
 */
export function normalizeSelection<S extends SelSession>(sel: Selection, sessions: S[], pointsOf: (s: S) => TrackPoint[]): Selection {
  const person = sel.person === EVERYONE || sessions.some((s) => personKeyOf(s.person) === sel.person) ? sel.person : EVERYONE;
  const session = sel.session !== ALL && scopedSessions(sessions, { person, session: sel.session }).length ? sel.session : ALL;
  const days = dayOptions(scopedSessions(sessions, { person, session }), pointsOf);
  const day = sel.day !== ALL && days.some((d) => d.key === sel.day) ? sel.day : ALL;
  return person === sel.person && session === sel.session && day === sel.day ? sel : { person, session, day };
}

/** Distinct people of a scope, in option order (the order the confirmation queue asks them). */
export function peopleOf<S extends SelSession>(sessions: S[]) {
  const order = personOptions(sessions).map((p) => p.key);
  const present = new Set(sessions.map((s) => personKeyOf(s.person)));
  return order.filter((k) => present.has(k));
}

/* ------------------------------------------------ route groups + colours ------------------------------------------------ */

export interface RouteGroup<P extends TrackPoint = TrackPoint> {
  /** personKey | sessionId | IST day: the identity of one drawn colour. */
  key: string; personKey: string; sessionId: string; day: string;
  personName: string; sessionLabel: string; dayLabel: string;
  points: P[];
  /** This is the last day part of its session (playback keeps only its marker when finished). */
  lastOfSession: boolean;
}
export const groupKey = (personKey: string, sessionId: string, day: string) => `${personKey}|${sessionId}|${day}`;
export const sessionOfGroup = (key: string) => key.split("|")[1] ?? "";

/**
 * Route groups of the scope: one per session per IST day (END-point rule; a segment is never in two days, a GPS gap is never joined —
 * that stays with the map's own gap split). `day` = one day only, or ALL for every day.
 */
export function routeGroups<S extends SelSession, P extends TrackPoint>(sessions: S[], pointsOf: (s: S) => P[], day: string): RouteGroup<P>[] {
  const out: RouteGroup<P>[] = [];
  for (const s of sessions) {
    const pts = pointsOf(s);
    const days = day !== ALL ? [day] : [...new Set(pts.map((p) => dayKeyIST(p.endAt ?? p.at)))].sort();
    const parts = days.map((d) => ({ d, pts: scopeRuns(pts, d).flat() })).filter((x) => x.pts.length);
    parts.forEach(({ d, pts: gp }, i) => {
      const pk = personKeyOf(s.person);
      out.push({ key: groupKey(pk, s.id, d), personKey: pk, sessionId: s.id, day: d, personName: s.person.name, sessionLabel: sessionName(s), dayLabel: dayLabel(d), points: gp, lastOfSession: i === parts.length - 1 });
    });
  }
  return out;
}

/** Group keys of the sessions, ordered by the time of the group's first point (then key), for `assignColors`. */
export function groupKeysOldestFirst<S extends SelSession, P extends TrackPoint>(sessions: S[], pointsOf: (s: S) => P[]) {
  return routeGroups(sessions, pointsOf, ALL)
    .map((g) => ({ k: g.key, t: g.points[0] ? new Date(g.points[0].at).getTime() : 0 }))
    .sort((a, b) => a.t - b.t || a.k.localeCompare(b.k))
    .map((x) => x.k);
}

/** Sixteen well separated route colours (no grey: grey is the stationary marker). */
export const GROUP_COLORS = ["#F97316", "#2563EB", "#9333EA", "#0D9488", "#DC2626", "#16A34A", "#DB2777", "#CA8A04", "#4F46E5", "#0891B2", "#65A30D", "#B45309", "#7C3AED", "#BE123C", "#0F766E", "#1D4ED8"];
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

/**
 * Stable colours: a key keeps the colour it already has (`prev`); a new key takes its hash colour, or the next colour not used yet. When all
 * colours are used the hash colour is reused with `dashed` so two groups still look different. New keys are taken in the GIVEN order:
 * callers pass them oldest first (`groupKeysOldestFirst`), so a new day / session only appends and never recolours an existing group, and
 * the same data always gives the same colours whatever is selected or loaded.
 */
export function assignColors(prev: ReadonlyMap<string, { color: string; dashed: boolean }>, keys: string[]) {
  const next = new Map(prev);
  const used = new Set([...next.values()].map((v) => `${v.color}|${v.dashed}`));
  for (const k of new Set(keys)) {
    if (next.has(k)) continue;
    const start = hash(k) % GROUP_COLORS.length;
    let pick: { color: string; dashed: boolean } | null = null;
    for (const dashed of [false, true]) {
      for (let i = 0; i < GROUP_COLORS.length && !pick; i++) { const c = GROUP_COLORS[(start + i) % GROUP_COLORS.length]!; if (!used.has(`${c}|${dashed}`)) pick = { color: c, dashed }; }
      if (pick) break;
    }
    pick ??= { color: GROUP_COLORS[start]!, dashed: true };
    next.set(k, pick);
    used.add(`${pick.color}|${pick.dashed}`);
  }
  return next;
}

/* ------------------------------------------------ person-wise confirmation queue ------------------------------------------------ */

export type QueueOutcome = "LOADED" | "PARTIAL" | "FAILED" | "SKIPPED" | "NOTHING";
export interface LoadQueue { token: number; scope: string; people: string[]; index: number; outcomes: Record<string, QueueOutcome>; cancelled: boolean }

/**
 * The queue of a selection that holds more than one person (the caller decides that; one person loads directly). `people` = the people
 * still to ask, in order: even a single remaining person is asked first. Nobody left -> null.
 */
export function startQueue(token: number, scope: string, people: string[]): LoadQueue | null {
  return people.length ? { token, scope, people: [...new Set(people)], index: 0, outcomes: {}, cancelled: false } : null;
}
/** Records the current person's outcome and moves to the next one. A result for another token / person (late answer) changes nothing. */
export function advanceQueue(q: LoadQueue | null, token: number, person: string, outcome: QueueOutcome): LoadQueue | null {
  if (!q || q.cancelled || q.token !== token || q.people[q.index] !== person) return q;
  return { ...q, index: q.index + 1, outcomes: { ...q.outcomes, [person]: outcome } };
}
export const cancelQueue = (q: LoadQueue | null): LoadQueue | null => (q ? { ...q, cancelled: true } : q);
/** The person waiting for a confirmation, or null when the queue is finished or cancelled. */
export const queuePerson = (q: LoadQueue | null) => (q && !q.cancelled && q.index < q.people.length ? q.people[q.index]! : null);
/** A selection change makes the queue invalid (it was confirmed for another scope). */
export const queueValid = (q: LoadQueue | null, scope: string) => !!q && q.scope === scope;
