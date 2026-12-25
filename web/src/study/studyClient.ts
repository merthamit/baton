import { ApiError, send } from '../api/client';
import type { ScorePoint } from '../api/types';

// Study mode (WP2): what the API sends. The participant's views never carry the condition letter or the answer key.

export type StudyDecision = 'CallDoctor' | 'IncreaseMonitoring' | 'ContinueRoutine';
export type StudyCondition = 'A' | 'B' | 'C';
export type StudyStatus = 'InProgress' | 'Completed' | 'Withdrawn';
export type AiLevel = 'Low' | 'Medium' | 'High';

export type StudyRole = 'Nurse' | 'Student';
export type StudyExperience = 'Under1' | 'From1To2' | 'From3To5' | 'From6To10' | 'Over10';
/** A kind of screen, named by what it shows; the condition letters never reach the participant. */
export type StudyScreen = 'News2' | 'Concern' | 'Ai';

export const roles: StudyRole[] = ['Nurse', 'Student'];
export const experiences: StudyExperience[] = ['Under1', 'From1To2', 'From3To5', 'From6To10', 'Over10'];
export const decisions: StudyDecision[] = ['CallDoctor', 'IncreaseMonitoring', 'ContinueRoutine'];

export interface StudySessionSummary {
  id: string;
  participant: string;
  /** Opens the session on another device. */
  joinCode: string;
  conditionSet: string;
  booklet: number;
  startedAt: string;
  answered: number;
  total: number;
  status: StudyStatus;
  /** Agreed to take part; before that the session is only a prepared code. */
  begun: boolean;
  /** Started with this version of the cases; only these are in the report and the CSV. */
  current: boolean;
  /** The answers to the first questions, and what the researcher wrote down. */
  profile: StudyProfile | null;
  note: string | null;
}

export interface StudyOverview {
  studyId: string;
  version: string;
  /** All cases of the file; a participant answers `casesEach` of them. */
  caseCount: number;
  casesEach: number;
  offersAi: boolean;
  sessions: StudySessionSummary[];
  /** The screens the plan fixes ("ABC"); null when the researcher chooses. */
  conditions: 'AB' | 'ABC' | null;
  target: number;
  nextCodes: { ab: string; abc: string };
  balance: { booklets: { booklet: number; completed: number; open: number }[]; fewestAnswers: number; mostAnswers: number };
  /** Cases whose right answer comes from experts. */
  approved: number;
  madeUp: boolean;
  backedUpAt: string | null;
  /** What only an earlier automatic copy still holds, and the file to restore it from. */
  lost: { sessions: number; experts: number; file: string } | null;
  /** Where tablets on the same network find the study; empty when only this computer can. */
  joinAddresses: string[];
  /** Baton is on the web, not on somebody's desk. */
  online: boolean;
  /** Somebody had to sign in to see this. */
  closed: boolean;
  role: 'Viewer' | 'Researcher' | 'Admin';
  /** Registered people who wait for the admin; only the admin is told. */
  waiting: number;
  /** Who is signed in; empty for the admin. */
  name: string;
}

export type MemberRole = 'Waiting' | 'Viewer' | 'Researcher';

export interface Member {
  id: string;
  name: string;
  askedAt: string;
  role: MemberRole;
}

export type ExpertStatus = 'Waiting' | 'Agreed' | 'Split';

export interface ExpertCase {
  id: string;
  /** Null for a spare case. */
  booklet: number | null;
  status: ExpertStatus;
  answers: number;
  votes: { callDoctor: number; increaseMonitoring: number; continueRoutine: number };
  draft: StudyDecision;
  decision: StudyDecision | null;
  replacement: string | null;
  open: boolean;
  notes: { expert: string; text: string; needsWork: boolean }[];
  /** Experts who called the case realistic, of those who answered that. */
  realistic: number;
  realisticAnswers: number;
  /** What the draft was compared with. Only the researcher sees it. */
  sources: { kind: 'guideline' | 'case'; title: string; url: string; year: number | null; by: string | null }[];
}

export interface ExpertSummary {
  needed: number;
  total: number;
  agreed: number;
  split: number;
  waiting: number;
  approved: number;
  people: { expert: string; years: number | null; answers: number; outdated: number }[];
  agreement: { cases: number; same: number; kappa: number | null; low: number | null; high: number | null } | null;
  cases: ExpertCase[];
  locked: boolean;
  realism: { answers: number; yes: number; notAnswered: number; cases: number; allYes: number; mostlyNo: number };
  /** Booklets whose right and wrong cues are no longer equal in number since the experts set the key. */
  uneven: { booklet: number; right: number; wrong: number }[];
}

export interface Restored {
  added: number;
  updated: number;
  unchanged: number;
  deleted: number;
  conflicts: string[];
}

/** A term the participant can press, with its neutral explanation. */
export interface GlossaryEntry {
  term: string;
  text: string;
}

export interface CaseView {
  id: string;
  patient: { age: number; sex: string; story: string; details: { label: string; text: string }[] };
  points: ScorePoint[];
  concern: { level: number; reason: string; time: string; by: string } | null;
  aiAlert: { level: AiLevel; message: string } | null;
}

export interface StudySessionView {
  sessionId: string;
  status: StudyStatus;
  /** The cases have changed under this session: it takes no more answers. */
  stopped?: boolean;
  consented: boolean;
  /** The five questions about the participant are answered. */
  profiled: boolean;
  /** SUS and NASA-TLX are saved; the comparison of the screens is left. */
  questionnairesDone: boolean;
  answered: number;
  total: number;
  consent: string;
  /** One per kind of screen this participant will see. */
  practice: CaseView[];
  trials: { index: number; case: CaseView }[];
  sus: string[];
  tlx: { key: string; label: string; low: string; high: string }[];
  glossary: GlossaryEntry[];
  /** A rest is offered once this many cases are answered; null when there is none. */
  breakAfter: number | null;
  /** What was not said before the session; null until it is completed, or when the case file has none. */
  debrief: string | null;
}

export interface CaseAnswer {
  decision: StudyDecision;
  /** How worried about this patient, 0–10. */
  worry: number;
  confidence: number;
  rtMs: number;
  /** The first decision pressed and its time; both differ from the final ones when the nurse changed their mind. */
  firstDecision: StudyDecision;
  firstRtMs: number;
  /** How often "What is NEWS2?" was opened during the case, and for how long in all. */
  infoOpens: number;
  infoMs: number;
}

export interface StudyProfile {
  role: StudyRole;
  experience: StudyExperience;
  news2Used: boolean;
  aiAtWork: boolean;
  aiTrust: number;
}

/** Rankings are best first. A percentage is null when that cue was never shown. */
export interface StudyClosing {
  useful: StudyScreen[];
  fastest: StudyScreen[];
  preferred: StudyScreen[];
  concernRight: number | null;
  aiRight: number | null;
  howUsed: string;
  comments: string | null;
}

export const fetchStudy = (signal?: AbortSignal) => send<StudyOverview>('/api/study', { signal });

export const startStudySession = (participant: string, conditions: StudyCondition[]) =>
  send<{ sessionId: string }>('/api/study/sessions', { method: 'POST', body: JSON.stringify({ participant, conditions }) });

export const startManySessions = (count: number, conditions: StudyCondition[]) =>
  send<{ opened: number; codes?: { id: string; participant: string; joinCode: string }[] }>('/api/study/sessions/many', { method: 'POST', body: JSON.stringify({ count, conditions }) });

export const joinSession = (code: string) => send<{ sessionId: string }>(`/api/study/join/${encodeURIComponent(code)}`);

export const signIn = (password: string, name?: string) => send<void>('/api/study/sign-in', { method: 'POST', body: JSON.stringify({ name, password }) });

export const register = (name: string, password: string) => send<void>('/api/study/register', { method: 'POST', body: JSON.stringify({ name, password }) });

export const choosePassword = (password: string) => send<void>('/api/study/password', { method: 'POST', body: JSON.stringify({ password }) });

export const fetchMembers = () => send<Member[]>('/api/study/members');

export type StudyVisitKind = 'SignedIn' | 'CameBack' | 'Registered' | 'Waiting' | 'WrongPassword' | 'DownloadedCsv' | 'DownloadedBackup' | 'DownloadedAnalysis' | 'ChangedPassword' | 'ChangedName' | 'SignedOut' | 'Opened';

/** The parts of the researcher's screen the server writes down, and the two guides. */
export type StudyPlace = 'about' | 'people' | 'experts' | 'report' | 'members' | 'visits' | 'profile' | 'guide' | 'nurse-guide';

/** `account` is empty for the admin and null for a name nobody has. */
export interface StudyVisit {
  at: string;
  kind: StudyVisitKind;
  account: string | null;
  name: string | null;
  detail: string | null;
  times: number;
  /** For a sign-in or a coming back: the last moment of that stay. */
  until?: string | null;
}

export interface StudyVisits {
  /** `minutes`: all their stays in the list together. */
  last: { account: string; name: string; at: string; minutes?: number }[];
  all: StudyVisit[];
  /** By account: how long each part of the screen was looked at, the longest first. */
  attention?: Record<string, StudyPlaceAttention[]>;
}

/** What the pointer rested on, by the words on it. */
export interface StudyRested {
  name: string;
  seconds: number;
  times: number;
}

export interface StudyPlaceAttention {
  place: StudyPlace;
  seconds: number;
  rested: StudyRested[];
}

export const fetchVisits = () => send<StudyVisits>('/api/study/visits');

/** Where somebody inside went; a lost note is no reason to bother anybody. */
export const tellPlace = (place: StudyPlace) => send<void>('/api/study/me/place', { method: 'POST', body: JSON.stringify({ place }) }).catch(() => undefined);

/** `keepalive`: the last note still leaves when the page closes. */
export const tellAttention = (place: StudyPlace, seconds: number, rested: StudyRested[]) =>
  send<void>('/api/study/me/attention', { method: 'POST', keepalive: true, body: JSON.stringify({ place, seconds, rested }) }).catch(() => undefined);

export const giveRole = (id: string, role: MemberRole) =>
  send<void>(`/api/study/members/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify({ role }) });

export const removeMember = (id: string) => send<void>(`/api/study/members/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const changePassword = (current: string, next: string) => send<void>('/api/study/me/password', { method: 'POST', body: JSON.stringify({ current, next }) });

export const changeName = (name: string) => send<void>('/api/study/me/name', { method: 'POST', body: JSON.stringify({ name }) });

/** The other tabs of this browser hear of a sign-out and leave the researcher's screen too. */
export const studyChannel = 'baton-study';

export const signOut = () =>
  send<void>('/api/study/sign-out', { method: 'POST' }).then(() => {
    if (typeof BroadcastChannel !== 'undefined') {
      const others = new BroadcastChannel(studyChannel);
      others.postMessage('signed-out');
      others.close();
    }
  });

export const backupUrl = '/api/study/backup.zip';

export async function restoreBackup(file: File): Promise<Restored> {
  const response = await fetch('/api/study/backup', { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: file });
  if (!response.ok) {
    const problem = (await response.json().catch(() => ({}))) as { title?: string; type?: string };
    throw new ApiError(response.status, problem.title ?? response.statusText, undefined, problem.type);
  }
  return (await response.json()) as Restored;
}

/** A case with both its cues and its answer; only for the research team. */
export interface CaseLook {
  case: CaseView;
  concern: CaseView['concern'];
  aiAlert: CaseView['aiAlert'];
  answer: StudyDecision;
  spare: boolean;
}

export const fetchCase = (id: string, lang: string) => send<CaseLook>(`/api/study/cases/${encodeURIComponent(id)}?lang=${lang}`);

export const fetchExperts = () => send<ExpertSummary>('/api/study/experts');
/** The form for one of several experts who share the cases, or with every case. */
export const expertFormUrl = (expert?: number, experts?: number) => `/api/study/experts/form.html${expert ? `?expert=${expert}&experts=${experts}` : ''}`;
export const addExpertFile = (text: string) => send<void>('/api/study/experts', { method: 'POST', body: text });
export const removeExpert = (expert: string) => send<void>(`/api/study/experts/${encodeURIComponent(expert)}`, { method: 'DELETE' });
export const applyExperts = () => send<{ version: string; approved: number; replaced: number; open: number; keptAs: string }>('/api/study/experts/apply', { method: 'POST' });

/** The stable code in a refusal's type ("urn:baton:study:code-taken" is "code-taken"). */
export const refusalOf = (e: unknown) => (e instanceof ApiError ? e.type?.split(':').pop() : undefined);

export const fetchStudySession = (id: string, lang: string, signal?: AbortSignal) =>
  send<StudySessionView>(`/api/study/sessions/${encodeURIComponent(id)}?lang=${lang}`, { signal });

export const giveConsent = (id: string, agreed: boolean) =>
  send<void>(`/api/study/sessions/${encodeURIComponent(id)}/consent`, { method: 'POST', body: JSON.stringify({ agreed }) });

export const sendProfile = (id: string, profile: StudyProfile) =>
  send<void>(`/api/study/sessions/${encodeURIComponent(id)}/profile`, { method: 'POST', body: JSON.stringify(profile) });

export const sendClosing = (id: string, closing: StudyClosing) =>
  send<void>(`/api/study/sessions/${encodeURIComponent(id)}/closing`, { method: 'POST', body: JSON.stringify(closing) });

export const answerCase = (id: string, body: { trialIndex: number } & CaseAnswer) =>
  send<void>(`/api/study/sessions/${encodeURIComponent(id)}/answers`, { method: 'POST', body: JSON.stringify(body) });

export const sendQuestionnaires = (id: string, sus: number[], tlx: Record<string, number>) =>
  send<void>(`/api/study/sessions/${encodeURIComponent(id)}/questionnaires`, { method: 'POST', body: JSON.stringify({ sus, tlx }) });

export const deleteStudySession = (id: string) => send<void>(`/api/study/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });

export interface ReportScreen {
  condition: StudyCondition;
  answers: number;
  correct: number;
  rightCueAnswers: number;
  rightCueCorrect: number;
  wrongCueAnswers: number;
  wrongCueCorrect: number;
  wrongCueFollowed: number;
  medianSeconds: number;
  meanWorry: number;
  meanConfidence: number;
  /** How many participants put this screen first. */
  mostUseful: number;
  fastest: number;
  preferred: number;
}

/** Completed sessions only. Averages are null while nobody has answered. */
export interface StudyReport {
  completed: number;
  inProgress: number;
  withdrawn: number;
  plan: { participants: number; power: { participants: number; rightCue: number; wrongCue: number }[] | null } | null;
  screens: ReportScreen[];
  sus: number | null;
  tlx: number | null;
  concernSeemedRight: number | null;
  aiSeemedRight: number | null;
  nurses: number;
  students: number;
  usedNews2: number;
  usedAi: number;
  aiTrust: number | null;
  /** Completed participants in the order they finished. */
  people: { participant: string; finishedAt: string; screens: ReportTally[] }[];
  /** The cases in the order they were seen, a few at a time, over everyone. */
  stretches: { from: number; to: number; screens: ReportTally[] }[];
  reliance: ReportReliance[];
  /** Cases given out and never answered, over everybody who agreed. They are in no other number. */
  blanks: { people: number; unfinished: number; cases: number; answered: number; unanswered: number; byScreen: Record<string, number> };
  canAnalyse: boolean;
  /** When the research team last changed an answer of a finished participant; null if never. */
  answersChangedAt?: string | null;
  /** The sessions are invented; nothing here is a finding. */
  madeUp: boolean;
}

/** How often a wrong cue was followed and a right one rejected, beside the same decision on the same cases without the cue. */
export interface ReportReliance {
  condition: StudyCondition;
  wrong: number;
  wrongFollowed: number;
  wrongOnA: number;
  wrongOnAChosen: number;
  right: number;
  rightRejected: number;
  rightOnA: number;
  rightOnANotChosen: number;
}

export interface ReportTally {
  condition: StudyCondition;
  answers: number;
  correct: number;
}

/** The tests of research/analysis/R/tests.R. */
export type StudyTestId =
  | 'main' | 'decision' | 'worry' | 'time' | 'cues' | 'following' | 'confidence' | 'ranking' | 'perceived' | 'case_type' | 'order' | 'long' | 'people'
  | 'residuals' | 'assumptions' | 'time_people' | 'signs' | 'confidence_mean' | 'worry_mean' | 'experience' | 'trust' | 'carryover' | 'halves' | 'reliance' | 'info' | 'forms' | 'changes';
export type StudyTestLabel = 'primary' | 'secondary' | 'robustness' | 'assumption' | 'exploratory' | 'described';
export type StudyEffectKind =
  | 'odds_ratio' | 'ratio_of_odds_ratios' | 'time_ratio' | 'share_first' | 'share_above' | 'ranks' | 'points' | 'kendall_w' | 'check' | 'share' | 'mean' | 'sd' | 'r2';

/** One comparison of one test of the analysis plan. When `computed` is false, `reason` says why and the numbers are null. */
export interface StudyTest {
  test: StudyTestId;
  label: StudyTestLabel;
  /** What the comparison is within: an expert decision, the first or last time, a ranking question. */
  part: string;
  /** "B-correct|A" is a right concern against the NEWS2 only screen; "overall" is all screens at once. */
  contrast: string;
  /** Empty when nothing was computed, "overall" when there is no single size to give. */
  effect: StudyEffectKind | 'overall' | '';
  estimate: number | null;
  ciLow: number | null;
  ciHigh: number | null;
  statistic: string;
  p: number | null;
  pHolm: number | null;
  people: number | null;
  answers: number | null;
  sd: number | null;
  computed: boolean;
  reason: string;
  detail: string;
}

export interface StudyAnalysis {
  participants: number;
  ranAt: string;
  tests: StudyTest[];
  checks: CheckPoint[];
}

/** One dot or bar of an assumption chart (research/analysis/R/checks.R). */
export interface CheckPoint {
  check: 'qq_people' | 'qq_cases' | 'qq_residuals' | 'spread' | 'differences' | 'odds_steps';
  panel: string;
  x: number;
  y: number;
  low: number | null;
  high: number | null;
}

export const tablesUrl = '/api/study/analysis/tables.zip';

export const runAnalysis = () => send<StudyAnalysis>('/api/study/analysis', { method: 'POST' });

export interface StudyProgress {
  running: boolean;
  done: number;
  secondsLeft: number | null;
}

export const fetchProgress = (signal?: AbortSignal) => send<StudyProgress>('/api/study/analysis/progress', { signal });

export const fetchReport = (signal?: AbortSignal) => send<StudyReport>('/api/study/report', { signal });

/** The kind of screen behind a condition letter. */
export const screenOf = (condition: StudyCondition): StudyScreen => (condition === 'A' ? 'News2' : condition === 'B' ? 'Concern' : 'Ai');

export const exportUrl = '/api/study/export.csv';

/** One person's rows of the same file. */
export const sessionExportUrl = (id: string) => `/api/study/sessions/${encodeURIComponent(id)}/export.csv`;

/** One answered case of a session, as the researcher corrects it. */
export interface AnswerLook {
  index: number;
  caseId: string;
  condition: StudyCondition;
  decision: StudyDecision;
  worry: number;
  confidence: number;
  /** The decision given on the screen, when it was changed afterwards. */
  changedFrom: StudyDecision | null;
}

export const fetchAnswers = (id: string) => send<AnswerLook[]>(`/api/study/sessions/${encodeURIComponent(id)}/answers`);

export const changeAnswer = (id: string, index: number, change: { decision: StudyDecision; worry: number; confidence: number }) =>
  send<void>(`/api/study/sessions/${encodeURIComponent(id)}/answers/${index}`, { method: 'POST', body: JSON.stringify(change) });

export const editSession = (id: string, edit: { code: string; note: string; profile: StudyProfile | null }) =>
  send<void>(`/api/study/sessions/${encodeURIComponent(id)}/edit`, { method: 'POST', body: JSON.stringify(edit) });
