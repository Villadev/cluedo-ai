import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { auditTime, catchError, filter, finalize, map, merge, of, Subject, switchMap } from 'rxjs';
import { ChatViewComponent } from '../../components/chat-view/chat-view.component';
import { GameApiService } from '../../services/game-api.service';
import { WebSocketService } from '../../services/websocket.service';

interface TrackingSnapshot {
  state: string;
  roundNumber: number;
  game: { maxRounds: number };
  players: { id: string; nickname: string; type: string; askedThisRound: boolean; accusedThisRound: boolean; isEliminated?: boolean }[];
  clues: { id: string; text: string; roundNumber: number; publication?: { roundNumber: number; sequenceId?: number } }[];
}

@Component({
  selector: 'app-chat-history-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ChatViewComponent],
  template: `
    <div class="history-page">
      <header>
        <h1>Seguiment de partida</h1>
        <a routerLink="/control-center">Tornar al centre de control</a>
      </header>
      @if (gameId(); as id) {
        @if (snapshot(); as game) {
          <section class="surface-panel panel round" aria-labelledby="round-title">
            <h2 id="round-title">Ronda {{ game.roundNumber }} de {{ game.game.maxRounds }}</h2>
            @if (game.state === 'PLAYING') {
              <details>
                <summary>{{ actedCount() }} de {{ activePlayers().length }} participants han actuat</summary>
                <ul>
                  @for (player of activePlayers(); track player.id) {
                    <li>{{ player.nickname }} · {{ player.accusedThisRound ? 'Ha fet una acusació' : player.askedThisRound ? 'Ha preguntat' : 'Pendent' }}</li>
                  }
                </ul>
              </details>
              <button type="button" (click)="forceRound(id)" [disabled]="advancing() || publishingClueId() !== null">
                {{ advancing() ? 'Avançant…' : game.roundNumber >= game.game.maxRounds ? 'Finalitzar partida' : 'Forçar ronda' }}
              </button>
            }
            @if (actionError()) { <p role="alert">{{ actionError() }}</p> }
          </section>
        } @else if (snapshot() === null) {
          <p role="alert">No s’ha pogut carregar el seguiment de la partida.</p>
          <button type="button" (click)="refresh.next()">Tornar-ho a provar</button>
        }
        <nav class="view-switch" aria-label="Vista de seguiment">
          <button type="button" [attr.aria-pressed]="view() === 'chat'" (click)="view.set('chat')">Xat</button>
          <button type="button" [attr.aria-pressed]="view() === 'clues'" (click)="view.set('clues')">Pistes</button>
        </nav>
        <div class="columns" [class.show-clues]="view() === 'clues'">
          <div class="chat"><app-chat-view [gameId]="id" /></div>
          <section class="surface-panel panel clues" aria-labelledby="clues-title" tabindex="0">
            <h2 id="clues-title">Pistes</h2>
            @if (clueError()) { <p class="text-red-600" role="alert">{{ clueError() }}</p> }
            @for (group of clueGroups(); track group.round) {
              <h3>Ronda {{ group.round }}</h3>
              <ol>
                @for (clue of group.entries; track clue.id) {
                  <li>
                    <strong>
                      @if (clue.publication; as publication) {
                        Publicada a la ronda {{ publication.roundNumber }}
                      } @else {
                        Pendent
                      }
                    </strong>
                    <p>{{ clue.text }}</p>
                    @if (!clue.publication && snapshot()?.state === 'PLAYING') {
                      <button type="button" class="publish-clue"
                        (click)="publishClue(id, clue.id)" [disabled]="publishingClueId() !== null || advancing()">
                        {{ publishingClueId() === clue.id ? 'Enviant…' : 'Enviar ara' }}
                      </button>
                    }
                  </li>
                }
              </ol>
            } @empty {
              <p>Encara no hi ha pistes preparades.</p>
            }
          </section>
        </div>
      } @else {
        <p>No hi ha cap partida activa.</p>
      }
    </div>
  `,
  styles: [`
    .history-page { max-width: 1250px; margin: auto; padding: clamp(1rem, 3vw, 2.5rem); }
    header { margin-bottom: 1rem; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 1rem; }
    h1 { margin: 0; }
    h2 { margin-top: 0; font-size: 1.15rem; }
    .panel { min-width: 0; padding: 1rem; }
    .round { margin-bottom: 1rem; border-top: 2px solid var(--primary-color); }
    summary { cursor: pointer; margin-bottom: .75rem; }
    .columns { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 1rem; align-items: start; }
    .clues { max-height: 80vh; overflow: auto; overscroll-behavior: contain; overflow-wrap: anywhere; }
    .clues ol { list-style: none; padding: 0; }
    .clues li { padding: .7rem; border: 1px solid var(--surface-border); border-radius: .65rem; background: var(--surface-overlay); }
    .clues li + li { margin-top: .55rem; }
    .clues strong { color: var(--brand-accent-text); font-family: var(--brand-mono); font-size: .8rem; }
    .clues p { margin: .25rem 0; }
    .publish-clue { margin-top: .5rem; min-height: 44px; }
    button.publish-clue { color: var(--brand-accent-text); }
    button.publish-clue:enabled:hover { background: var(--brand-accent-surface); }
    button:disabled { opacity: .6; cursor: default; }
    button { border: 1px solid var(--surface-border); border-radius: .6rem; padding: .65rem 1rem; background: var(--surface-hover); color: var(--master-blue); cursor: pointer; }
    button[aria-pressed='true'] { background: var(--primary-color); color: var(--primary-color-text); }
    .view-switch { display: none; }
    @media (max-width: 760px) {
      .view-switch { display: flex; gap: .5rem; margin-bottom: 1rem; }
      .columns { display: block; }
      .columns:not(.show-clues) .clues, .show-clues .chat { display: none; }
    }
  `]
})
export class ChatHistoryPageComponent {
  private readonly api = inject(GameApiService);
  private readonly socket = inject(WebSocketService);
  protected readonly gameId = this.api.gameId;
  protected readonly view = signal<'chat' | 'clues'>('chat');
  protected readonly advancing = signal(false);
  protected readonly actionError = signal('');
  protected readonly clueError = signal('');
  protected readonly publishingClueId = signal<string | null>(null);
  protected readonly refresh = new Subject<void>();
  protected readonly snapshot = toSignal(toObservable(this.gameId).pipe(
    switchMap(id => {
      if (!id) return of(null);
      this.socket.connect(id);
      return merge(
        of(null),
        this.refresh,
        this.socket.events$.pipe(
          filter(({ event, payload }) =>
            ['game_state_update', 'game_state_updated', 'resync_data'].includes(event) ||
            (event === 'chat_message' && payload?.type === 'clue')
          ),
          auditTime(100)
        )
      ).pipe(switchMap(() => this.api.getDebug(id).pipe(
        map(response => response.success ? response.data as TrackingSnapshot : null),
        catchError(() => of(null))
      )));
    })
  ));
  protected readonly activePlayers = computed(() =>
    this.snapshot()?.players.filter(player => player.type === 'real' && !player.isEliminated) ?? []
  );
  protected readonly actedCount = computed(() =>
    this.activePlayers().filter(player => player.askedThisRound || player.accusedThisRound).length
  );

  protected readonly clueGroups = computed(() => {
    const snapshot = this.snapshot();
    if (!snapshot) return [];
    const rounds = [...new Set(snapshot.clues.map(clue => clue.roundNumber))].sort((a, b) => a - b);
    return rounds.map(round => ({
      round,
      entries: snapshot.clues.filter(clue => clue.roundNumber === round).sort((a, b) => {
        if (!!a.publication !== !!b.publication) return a.publication ? -1 : 1;
        return (a.publication?.sequenceId ?? Number.MAX_SAFE_INTEGER)
          - (b.publication?.sequenceId ?? Number.MAX_SAFE_INTEGER);
      })
    }));
  });

  protected publishClue(gameId: string, clueId: string): void {
    if (this.snapshot()?.state !== 'PLAYING' || this.publishingClueId() || this.advancing()) return;

    this.publishingClueId.set(clueId);
    this.clueError.set('');
    const errorMessage = 'No s’ha pogut enviar la pista.';
    this.api.publishClue(gameId, clueId).pipe(
      finalize(() => {
        this.publishingClueId.set(null);
        this.refresh.next();
      })
    ).subscribe({
      next: response => {
        if (!response.success) this.clueError.set(response.error || errorMessage);
      },
      error: error => this.clueError.set(error.error?.error || errorMessage)
    });
  }

  protected forceRound(id: string): void {
    const game = this.snapshot();
    if (!game || game.state !== 'PLAYING' || this.advancing() || this.publishingClueId()) return;
    if (game.roundNumber >= game.game.maxRounds && !window.confirm('Vols finalitzar la partida?')) return;
    this.advancing.set(true);
    this.actionError.set('');
    this.api.forceNextRound(id).subscribe({
      next: response => {
        if (!response.success) this.actionError.set('No s’ha pogut avançar la ronda.');
        this.advancing.set(false);
        this.refresh.next();
      },
      error: () => {
        this.actionError.set('No s’ha pogut avançar la ronda.');
        this.advancing.set(false);
        this.refresh.next();
      }
    });
  }
}
