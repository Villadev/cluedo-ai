import { HttpError } from '../utils/http-error.js';

type Task = (signal: AbortSignal) => Promise<void>;
interface Job {
  gameId: string;
  controller: AbortController;
  task?: Task;
  resolve: () => void;
  reject: (error: unknown) => void;
  done: Promise<void>;
}

/** Admission is synchronous; the caller commits only after persisting GENERATING. */
export interface GenerationReservation {
  start(task: Task): Promise<void>;
  cancel(): void;
}

/** Bounded, process-local FIFO. Aborted running work still occupies its slot until settled. */
export class GenerationQueue {
  private readonly current = new Map<string, Job>();
  private readonly waiting: Job[] = [];
  private readonly running = new Set<Job>();

  constructor(private readonly concurrency: number, private readonly maxWaiting: number) {
    if (!Number.isSafeInteger(concurrency) || concurrency < 1 ||
        !Number.isSafeInteger(maxWaiting) || maxWaiting < 0) {
      throw new Error('Invalid generation queue limits');
    }
  }

  public has(gameId: string): boolean { return this.current.has(gameId); }

  public reserve(gameId: string): GenerationReservation {
    if (this.has(gameId)) throw new HttpError(409, 'La partida ja està en generació o en cua.');
    if (this.running.size + this.waiting.length >= this.concurrency + this.maxWaiting) {
      throw new HttpError(429, 'La cua de generació està plena. Torna-ho a provar més endavant.');
    }
    let resolve!: () => void;
    let reject!: (error: unknown) => void;
    const done = new Promise<void>((ok, fail) => { resolve = ok; reject = fail; });
    const job: Job = { gameId, controller: new AbortController(), resolve, reject, done };
    this.current.set(gameId, job);
    this.waiting.push(job);
    return {
      start: task => {
        if (!job.controller.signal.aborted && !job.task) {
          job.task = task;
          this.drain();
        }
        return done;
      },
      cancel: () => this.cancelJob(job)
    };
  }

  public cancel(gameId: string): void {
    const job = this.current.get(gameId);
    if (job) this.cancelJob(job);
  }

  public cancelAll(): void {
    // Remove all waiting work before allowing any further dispatch.
    for (const job of [...this.current.values()]) this.cancelJob(job, false);
  }

  private cancelJob(job: Job, drain = true): void {
    if (this.current.get(job.gameId) === job) this.current.delete(job.gameId);
    job.controller.abort();
    const index = this.waiting.indexOf(job);
    if (index >= 0) {
      this.waiting.splice(index, 1);
      job.resolve();
    }
    if (drain) this.drain();
  }

  private drain(): void {
    while (this.running.size < this.concurrency) {
      const job = this.waiting[0];
      // Maintain FIFO even during admission/persistence and same-game cancellation.
      if (!job?.task || [...this.running].some(active => active.gameId === job.gameId)) return;
      this.waiting.shift();
      this.running.add(job);
      const task = job.task;
      void Promise.resolve().then(() => {
        if (!job.controller.signal.aborted) return task(job.controller.signal);
      }).then(
        () => this.finish(job),
        error => this.finish(job, { error })
      );
    }
  }

  private finish(job: Job, failure?: { error: unknown }): void {
    this.running.delete(job);
    if (this.current.get(job.gameId) === job) this.current.delete(job.gameId);
    if (failure && !job.controller.signal.aborted) job.reject(failure.error);
    else job.resolve();
    this.drain();
  }
}
