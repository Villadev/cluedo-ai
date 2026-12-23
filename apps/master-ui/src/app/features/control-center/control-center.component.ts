import { ChangeDetectionStrategy, Component, effect, inject, OnDestroy, OnInit, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { Subscription } from 'rxjs';
import { Difficulty, GameApiService, GameState, GenerationModel, PlayerStatus, SolutionResponse } from '../../services/game-api.service';
import { WebSocketService } from '../../services/websocket.service';
import { GameStateService } from '../../services/game-state.service';
import { GenerationStatusCardComponent } from "../../components/generation-status-card/generation-status-card.component";
import { InputTextModule } from 'primeng/inputtext';
import { CardModule } from 'primeng/card';
import { MessageModule } from 'primeng/message';
import { TooltipModule } from "primeng/tooltip";
import { MessagesModule } from 'primeng/messages';
import { SelectButtonModule } from 'primeng/selectbutton';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ConfirmationService } from 'primeng/api';

interface GenerationProgress {
  phase: string;
  attempt: number;
  elapsedMs: number;
  error?: string;
}

@Component({
  selector: 'app-control-center',
  standalone: true,
  imports: [
    RouterLink,
    GenerationStatusCardComponent,
    CommonModule,
    FormsModule,
    ButtonModule,
    InputTextModule,
    CardModule,
    MessageModule,
    TooltipModule,
    MessagesModule,
    SelectButtonModule,
    ConfirmDialogModule
  ],
  providers: [ConfirmationService],
  templateUrl: './control-center.component.html',
  styleUrls: ['./control-center.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ControlCenterComponent implements OnInit, OnDestroy {
  private readonly gameApiService = inject(GameApiService);
  private readonly websocketService = inject(WebSocketService);
  private readonly gameStateService = inject(GameStateService);
  private readonly router = inject(Router);
  private readonly confirmationService = inject(ConfirmationService);

  private subscriptions = new Subscription();

  readonly gameState = this.gameStateService.state;
  readonly gameId = this.gameApiService.gameId;

  protected readonly loading = signal<boolean>(false);
  protected readonly error = signal<string | null>(null);
  protected readonly playerName = signal<string>('');
  protected readonly newGameName = signal<string>('Misteri');
  protected readonly gameCode = signal<string>('');
  protected readonly currentRound = signal<number>(0);
  protected readonly maxRounds = signal<number>(5);
  protected readonly difficulty = signal<Difficulty>('hard');
  protected readonly generationModel = signal<string>('gpt-6-luna');
  protected readonly generationModelOptions = [
    { label: 'GPT-6 Luna', value: 'gpt-6-luna' },
    { label: 'GPT-6.2 Sol', value: 'gpt-6.2-sol' }
  ] as const;
  protected readonly selectedGenerationModel = computed(() =>
    this.generationModelOptions.find(option => option.value === this.generationModel())
  );
  protected readonly winnerType = signal<string | null>(null);
  protected readonly playerStatus = signal<PlayerStatus[]>([]);
  protected readonly generationProgress = signal<GenerationProgress | null>(null);
  protected readonly generationActive = signal<boolean | undefined>(undefined);
  protected readonly generationError = signal<string | null>(null);
  protected readonly solutionStatus = signal<string>('Pendent de generar');
  protected readonly caseSolution = signal<SolutionResponse | null>(null);
  protected readonly showCopyFeedback = signal<boolean>(false);
  protected readonly playersCount = signal<number>(0);
  protected readonly elapsedTime = signal<number>(0);
  private timerInterval: any;

  protected readonly completedPlayersCount = computed(() => this.playerStatus().filter(player => player.askedThisRound).length);
  protected readonly pendingPlayersCount = computed(() => this.playerStatus().filter(player => !player.askedThisRound).length);
  protected readonly roundProgressPercent = computed(() => this.playerStatus().length
    ? Math.round(this.completedPlayersCount() / this.playerStatus().length * 100)
    : 0);

  protected readonly difficultyOptions = [
    { label: 'Fàcil', value: 'easy' },
    { label: 'Mitjà', value: 'medium' },
    { label: 'Difícil', value: 'hard' },
    { label: 'Extrem', value: 'extreme' }
  ];

  private readonly phaseLabels: Record<string, string> = {
    'QUEUED': 'Esperant un torn de generació',
    'SKELETON': 'Creant esquelet del cas',
    'CHARACTERS': 'Generant personatges',
    'NARRATIVES': 'Escrivint narratives',
    'CLUES': 'Preparant pistes',
    'RECOVERY': 'Finalitzant detalls',
    'DONE': 'Cas generat correctament',
    'FAILED': 'Error en la generació'
  };

  protected readonly progressLabel = computed(() => {
    const p = this.generationProgress();
    if (this.generationActive() === false) return 'Generació interrompuda. Pots reprendre-la.';
    if (!p) return 'Generant Cas...';
    if (p.phase === 'QUEUED') return this.phaseLabels['QUEUED'];
    const label = this.phaseLabels[p.phase] || p.phase;
    return `${label} (Intent ${p.attempt})`;
  });

  constructor() {
    effect(() => {
      const id = this.gameId();
      if (id) {
        this.websocketService.connect(id);
        this.fetchInitialGameData(id);
        this.refreshGameCode(id);
      } else {
        this.websocketService.disconnect();
        this.gameStateService.setState('NONE');
      }
    });

    effect(() => {
      const state = this.gameState();
      if (state === 'GENERATING') {
        this.startTimer();
      } else {
        this.stopTimer();
      }
    });

    this.subscriptions.add(
      this.websocketService.events$.subscribe(event => {
        if (event.event === 'game_state_update') {
          this.handleStateUpdate(event.payload);
        } else if (event.event === 'game_state_updated') {
           if (event.payload && typeof event.payload === 'object' && 'state' in event.payload) {
            this.gameStateService.setState(event.payload.state as GameState);
             const id = this.gameId();
            if (id) this.fetchInitialGameData(id);
          }
        } else if (event.event === 'resync_data') {
          if (event.payload?.gameState) {
            this.handleStateUpdate(event.payload.gameState);
          }
        } else if (event.event === 'generation_progress') {
          this.handleGenerationProgress(event.payload);
        } else if (event.event === 'game_deleted') {
           this.gameApiService.setGameId(null);
           this.router.navigate(['/control-center']);
        }
      })
    );
  }

  ngOnInit(): void {
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    this.websocketService.disconnect();
  }

  private handleStateUpdate(payload: any): void {
    if (!payload || typeof payload !== 'object') return;

    const status = payload.status || payload.state;
    if (status) {
      this.gameStateService.setState(status as GameState);
    }

    if (payload.roundNumber !== undefined) {
      this.currentRound.set(payload.roundNumber);
    }

    if (payload.maxRounds !== undefined) {
      this.maxRounds.set(payload.maxRounds);
    }

    if (payload.difficulty !== undefined) {
      this.difficulty.set(payload.difficulty as Difficulty);
    }

    if (typeof payload.generationModel === 'string') {
      this.generationModel.set(payload.generationModel);
    }

    if (payload.winnerType !== undefined) {
      this.winnerType.set(payload.winnerType);
    }

    if (payload.playerStatus !== undefined) {
      this.playerStatus.set(payload.playerStatus);
    }

    if (payload.generationError !== undefined) {
      this.generationError.set(payload.generationError);
    }

    if (payload.playersCount !== undefined) {
      this.playersCount.set(payload.playersCount);
    }

    if (typeof payload.generationActive === 'boolean') {
      this.generationActive.set(payload.generationActive);
    }

    if (payload.generationPhase !== undefined) {
        this.generationProgress.set({
            phase: payload.generationPhase,
            attempt: payload.generationAttempts || 1,
            elapsedMs: 0
        });
    }

    const id = this.gameId();
    if (id && payload.type === 'STATE_CHANGE' && payload.state !== 'GENERATING') {
       this.fetchInitialGameData(id);
    }
  }

  private handleGenerationProgress(payload: any): void {
      this.generationProgress.set({
          phase: payload.phase,
          attempt: payload.attempt,
          elapsedMs: payload.elapsedMs,
          error: payload.error
      });

      if (payload.error) {
          this.generationError.set(payload.error);
      } else if (payload.phase !== 'FAILED') {
          this.generationError.set(null);
      }
  }

  private fetchInitialGameData(id: string): void {
    this.gameApiService.getGameState(id).subscribe({
      next: (response: any) => {
        if (response.success && response.data) {
          this.gameStateService.setState(response.data.state as GameState);
          this.currentRound.set(response.data.roundNumber);
          this.maxRounds.set(response.data.maxRounds);
          this.difficulty.set(response.data.difficulty);
          if (response.data.generationModel) this.generationModel.set(response.data.generationModel);
          this.winnerType.set(response.data.winnerType);
          this.generationError.set(response.data.generationError || null);
          this.generationActive.set(response.data.generationActive);
          if (response.data.generationPhase) {
            this.generationProgress.set({
              phase: response.data.generationPhase,
              attempt: response.data.generationAttempts ?? 1,
              elapsedMs: 0
            });
          }
          this.playersCount.set(response.data.playersCount || 0);
          if (response.data.playerStatus) {
            this.playerStatus.set(response.data.playerStatus);
          }
        }
      },
      error: () => {
        this.gameStateService.setState('NONE');
      }
    });

    this.gameApiService.getSolution(id).subscribe({
      next: response => {
        if (this.gameId() !== id) return;
        const solution = response.success && response.data && !response.data.message ? response.data : null;
        this.caseSolution.set(solution);
        this.solutionStatus.set(solution ? 'Generada' : 'Pendent de generar');
      },
      error: () => {
        if (this.gameId() !== id) return;
        this.caseSolution.set(null);
        this.solutionStatus.set('No disponible');
      }
    });
  }

  private refreshGameCode(id: string): void {
    this.gameApiService.getGame(id).subscribe({
      next: response => { if (response.success && response.data) this.gameCode.set(response.data.code || response.data.id); },
      error: () => this.gameCode.set(id)
    });
  }

  protected createGame(): void {
    this.loading.set(true);
    this.error.set(null);
    const selectedDifficulty = this.difficulty();
    this.gameApiService.createGame(
      this.maxRounds(), this.newGameName().trim() || 'Misteri', selectedDifficulty, this.selectedGenerationModel()?.value
    ).subscribe({
      next: (response: any) => {
        if (!response.success) {
          this.error.set(response.error || 'Error al crear la partida');
        } else {
          this.gameCode.set(response.data?.code || response.data?.id || '');
          this.difficulty.set(response.data.difficulty);
          if (response.data.generationModel) this.generationModel.set(response.data.generationModel);
        }
        this.loading.set(false);
      },
      error: (err: any) => {
        this.error.set('Error en el servidor al crear la partida');
        this.loading.set(false);
      }
    });
  }

  protected addPlayer(): void {
    const id = this.gameId();
    const name = this.playerName().trim();
    if (!id || !name) return;

    this.loading.set(true);
    this.error.set(null);
    this.gameApiService.joinGame(id, name).subscribe({
      next: (response: any) => {
        if (response.success) {
          this.playerName.set('');
        } else {
          this.error.set(response.error || 'Error en afegir el jugador');
        }
        this.loading.set(false);
      },
      error: (err: any) => {
        this.error.set('Error en el servidor en afegir el jugador');
        this.loading.set(false);
      }
    });
  }

  protected startGame(): void {
    const id = this.gameId();
    if (!id || this.loading()) return;

    this.loading.set(true);
    this.error.set(null);
    this.generationError.set(null);
    this.gameApiService.startGame(id).subscribe({
      next: (response: any) => {
        if (!response.success) {
          this.error.set(response.error || 'Error en iniciar la partida');
        } else {
          this.fetchInitialGameData(id);
        }
        this.loading.set(false);
      },
      error: (err: any) => {
        this.error.set(err.status === 429
          ? 'La cua de generació està plena. Torna-ho a provar més endavant.'
          : 'Error en el servidor en iniciar la partida');
        this.loading.set(false);
      }
    });
  }

  protected cancelGeneration(): void {
    const id = this.gameId();
    if (!id || this.loading()) return;
    this.loading.set(true);
    this.error.set(null);
    this.gameApiService.cancelGeneration(id).subscribe({
      next: response => {
        if (response.success) this.fetchInitialGameData(id);
        else this.error.set(response.error || 'No s’ha pogut cancel·lar la generació.');
        this.loading.set(false);
      },
      error: () => {
        this.error.set('No s’ha pogut cancel·lar la generació. Actualitza l’estat de la partida.');
        this.loading.set(false);
        this.fetchInitialGameData(id);
      }
    });
  }

  protected startPlaying(): void {
    const id = this.gameId();
    if (!id) return;

    this.loading.set(true);
    this.error.set(null);
    this.gameApiService.startPlaying(id).subscribe({
      next: (response: any) => {
        if (!response.success) {
          this.error.set(response.error || 'Error en començar a jugar');
        }
        this.loading.set(false);
      },
      error: (err: any) => {
        this.error.set('Error en el servidor en començar a jugar');
        this.loading.set(false);
      }
    });
  }

  protected forceNextRound(): void {
    const id = this.gameId();
    if (!id) return;

    this.loading.set(true);
    this.error.set(null);
    this.gameApiService.forceNextRound(id).subscribe({
      next: (response: any) => {
        if (!response.success) {
          this.error.set(response.error || 'Error en forçar la següent ronda');
        }
        this.loading.set(false);
      },
      error: (err: any) => {
        this.error.set('Error en el servidor en forçar la següent ronda');
        this.loading.set(false);
      }
    });
  }

  protected cancelGame(): void {
    const id = this.gameId();
    if (!id) {
      this.gameApiService.setGameId(null);
      this.router.navigate(['/control-center']);
      return;
    }

    this.loading.set(true);
    this.error.set(null);
    this.gameApiService.deleteGame(id).subscribe({
      next: (response: any) => {
        if (response.success) {
          this.router.navigate(['/control-center']);
        } else {
          this.error.set(response.error || 'Error en cancel·lar la partida');
        }
        this.loading.set(false);
      },
      error: (err: any) => {
        this.error.set('Error en el servidor en cancel·lar la partida. S\'ha resetat localment.');
        this.gameApiService.setGameId(null);
        this.router.navigate(['/control-center']);
        this.loading.set(false);
      }
    });
  }

  protected confirmCancelGame(): void {
    if (!this.gameId() || this.loading() || this.gameState() === 'GENERATING') return;
    this.confirmationService.confirm({
      message: 'Vols cancel·lar aquesta partida? Tots els participants perdran l\'accés i aquesta acció no es pot desfer.',
      header: 'Cancel·lar la partida',
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Sí, cancel·lar partida',
      rejectLabel: 'Tornar',
      acceptButtonStyleClass: 'p-button-danger',
      accept: () => this.cancelGame()
    });
  }

  protected confirmForceDelete(): void {
    this.confirmationService.confirm({
      message: 'Estàs segur que vols eliminar la partida en curs? Aquesta acció no es pot desfer i afectarà a tots els jugadors.',
      header: 'Confirmació d\u0027eliminació forçada',
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Confirmar',
      rejectLabel: 'Cancel·lar',
      accept: () => {
        this.forceDeleteAll();
      }
    });
  }

  private forceDeleteAll(): void {
    this.loading.set(true);
    this.error.set(null);
    this.gameApiService.deleteAllGames().subscribe({
      next: (response: any) => {
        if (response.success) {
          this.gameStateService.setState('NONE');
          this.router.navigate(['/control-center']);
        } else {
          this.error.set(response.error || 'Error en forçar l\u0027eliminació de la partida');
        }
        this.loading.set(false);
      },
      error: (err: any) => {
        this.error.set('Error en el servidor en forçar l\u0027eliminació de la partida');
        this.loading.set(false);
      }
    });
  }

  protected onPlayerNameChange(value: string): void {
    this.playerName.set(value);
  }

  protected onMaxRoundsChange(value: number): void {
    const val = Number(value);
    if (isNaN(val) || val < 1) return;

    this.maxRounds.set(val);
    const id = this.gameId();
    if (id && this.gameState() === 'LOBBY') {
      this.gameApiService.updateLobbySettings(id, { maxRounds: val }).subscribe({
        error: (err) => this.error.set(err.error?.error || 'Error al guardar les rondes')
      });
    }
  }

  protected onDifficultyChange(value: Difficulty): void {
    if (!value) return;
    this.difficulty.set(value);
    const id = this.gameId();
    if (id && this.gameState() === 'LOBBY') {
      this.gameApiService.updateLobbySettings(id, { difficulty: value }).subscribe({
        next: (response) => {
          if (response.success && response.data) this.difficulty.set(response.data.difficulty);
        },
        error: (err) => this.error.set(err.error?.error || 'Error al guardar la dificultat')
      });
    }
  }

  protected onGenerationModelChange(value: GenerationModel): void {
    if (this.loading() || value === this.generationModel()) return;
    const id = this.gameId();
    if (!id && this.gameState() === 'NONE') {
      this.generationModel.set(value);
      return;
    }
    if (!id || this.gameState() !== 'LOBBY') return;

    const previousModel = this.generationModel();
    this.generationModel.set(value);
    this.loading.set(true);
    this.error.set(null);
    const saveError = 'No s’ha pogut desar el model de generació.';
    this.gameApiService.updateLobbySettings(id, { generationModel: value }).subscribe({
      next: response => {
        if (response.success) {
          this.generationModel.set(response.data?.generationModel ?? value);
        } else {
          this.generationModel.set(previousModel);
          this.error.set(response.error || saveError);
        }
        this.loading.set(false);
      },
      error: () => {
        this.generationModel.set(previousModel);
        this.error.set(saveError);
        this.loading.set(false);
      }
    });
  }

  protected copyGameLink(): void {
    const id = this.gameId();
    if (!id) return;
    const url = `https://player-ui.onrender.com/?gameId=${encodeURIComponent(this.gameCode() || id)}`;
    navigator.clipboard.writeText(url).then(() => {
      this.showCopyFeedback.set(true);
      setTimeout(() => this.showCopyFeedback.set(false), 2000);
    });
  }

  private startTimer() {
    if (this.timerInterval) return;
    const startTime = Date.now();
    this.timerInterval = setInterval(() => {
      this.elapsedTime.set(Date.now() - startTime);
    }, 1000);
  }

  private stopTimer() {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = undefined;
    }
    this.elapsedTime.set(0);
  }

  protected readonly formattedElapsed = computed(() => {
    const ms = this.elapsedTime();
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m.toString().padStart(2, '0')}:${r.toString().padStart(2, '0')}`;
  });
}
