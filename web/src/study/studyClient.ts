import { send } from '../api/client';
import type { ScorePoint } from '../api/types';

// Study mode (WP2): what the API sends. The participant's views never carry the condition letter or the answer key.

export type StudyDecision = 'CallDoctor' | 'IncreaseMonitoring' | 'ContinueRoutine';
export type StudyCondition = 'A' | 'B' | 'C';
export type StudyStatus = 'InProgress' | 'Completed' | 'Withdrawn';
export type AiLevel = 'Low' | 'Medium' | 'High';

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
  caseCount: number;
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
  answered: number;
  total: number;
  consent: string;
  practice: CaseView;
  trials: { index: number; case: CaseView }[];
  sus: string[];
  tlx: { key: string; label: string; low: string; high: string }[];
  glossary: GlossaryEntry[];
}

export interface StudyAnswerBody {
  trialIndex: number;
  decision: StudyDecision;
  confidence: number;
  rtMs: number;
}

export const fetchStudy = (signal?: AbortSignal) => send<StudyOverview>('/api/study', { signal });

export const startStudySession = (participant: string, conditions: StudyCondition[]) =>
  send<{ sessionId: string }>('/api/study/sessions', { method: 'POST', body: JSON.stringify({ participant, conditions }) });

export const fetchStudySession = (id: string, lang: string, signal?: AbortSignal) =>
  send<StudySessionView>(`/api/study/sessions/${encodeURIComponent(id)}?lang=${lang}`, { signal });

export const giveConsent = (id: string, agreed: boolean) =>
  send<void>(`/api/study/sessions/${encodeURIComponent(id)}/consent`, { method: 'POST', body: JSON.stringify({ agreed }) });

export const answerCase = (id: string, body: StudyAnswerBody) =>
  send<void>(`/api/study/sessions/${encodeURIComponent(id)}/answers`, { method: 'POST', body: JSON.stringify(body) });

export const sendQuestionnaires = (id: string, sus: number[], tlx: Record<string, number>) =>
  send<void>(`/api/study/sessions/${encodeURIComponent(id)}/questionnaires`, { method: 'POST', body: JSON.stringify({ sus, tlx }) });

export const deleteStudySession = (id: string) => send<void>(`/api/study/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const exportUrl = '/api/study/export.csv';
