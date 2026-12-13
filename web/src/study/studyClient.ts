import { send } from '../api/client';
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
  conditionSet: string;
  startedAt: string;
  answered: number;
  total: number;
  status: StudyStatus;
}

export interface StudyOverview {
  studyId: string;
  version: string;
  /** All cases of the file; a participant answers `casesEach` of them. */
  caseCount: number;
  casesEach: number;
  offersAi: boolean;
  sessions: StudySessionSummary[];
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
  canAnalyse: boolean;
  /** The sessions are invented; nothing here is a finding. */
  madeUp: boolean;
}

export interface ReportTally {
  condition: StudyCondition;
  answers: number;
  correct: number;
}

/** The tests of research/analysis/R/tests.R. */
export type StudyTestId =
  | 'main' | 'decision' | 'worry' | 'time' | 'cues' | 'following' | 'confidence' | 'ranking' | 'perceived' | 'case_type' | 'order' | 'long' | 'people'
  | 'residuals' | 'experience' | 'trust' | 'forms' | 'changes';
export type StudyTestLabel = 'primary' | 'secondary' | 'robustness' | 'exploratory' | 'described';
export type StudyEffectKind =
  | 'odds_ratio' | 'ratio_of_odds_ratios' | 'time_ratio' | 'share_first' | 'ranks' | 'points' | 'kendall_w' | 'check' | 'share' | 'mean' | 'sd' | 'r2';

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
}

export const runAnalysis = () => send<StudyAnalysis>('/api/study/analysis', { method: 'POST' });

export const fetchReport = (signal?: AbortSignal) => send<StudyReport>('/api/study/report', { signal });

/** The kind of screen behind a condition letter. */
export const screenOf = (condition: StudyCondition): StudyScreen => (condition === 'A' ? 'News2' : condition === 'B' ? 'Concern' : 'Ai');

export const exportUrl = '/api/study/export.csv';
