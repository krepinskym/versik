import { lessonTasks, type Task } from './exercises';
import { modes, type Mode, type Verse } from './versik';

export const heartRefillPath = '/procvicovani?doplnit=1';
export type PracticeSource = {kind: 'refill'} | {kind: 'study'; mode?: Mode; target?: string};
export type Lesson = {
  id: string;
  source: PracticeSource;
  tasks: Task[];
  index: number;
  results: number[];
  taskStatuses: Partial<Record<Task['id'], 'waiting' | 'success' | 'failed'>>;
};

export function readPracticeRoute(params: URLSearchParams): {source: PracticeSource; autoStart: boolean} {
  if (params.has('doplnit')) return {source: {kind: 'refill'}, autoStart: true};
  const target = params.get('vers') ?? undefined;
  const mode = modes.find(m => m === params.get('rezim'));
  return {source: {kind: 'study', target, mode}, autoStart: params.has('start')};
}

export function createPracticeLesson(verses: Verse[], source: PracticeSource): Lesson | null {
  const tasks = source.kind === 'refill' ? lessonTasks(verses) : lessonTasks(verses, source.mode, source.target);
  return tasks.length ? {id: crypto.randomUUID(), source, tasks, index: 0, results: [], taskStatuses: {}} : null;
}

export function recordLessonResult(lesson: Lesson, score: number, retryTask: Task | null): Lesson {
  const {id} = lesson.tasks[lesson.index];
  return {
    ...lesson,
    tasks: retryTask ? [...lesson.tasks, retryTask] : lesson.tasks,
    results: [...lesson.results, score],
    taskStatuses: {...lesson.taskStatuses, [id]: score === 100 ? 'success' : retryTask ? 'waiting' : 'failed'},
  };
}
