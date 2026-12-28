import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  Star,
  Trophy,
  LogOut,
  ChevronLeft,
  ChevronRight,
  ArrowUp,
  ArrowDown,
  Map,
  Bike,
} from 'lucide-react';
import {
  loadBikeSkinId,
  loadLocalProgress,
  recordTrackResult,
  saveBikeSkinId,
  saveLocalProgress,
  signOutUser,
  subscribeToAuth,
  toAppUser,
  type AppUser,
} from './firebase';
import { soundEngine } from './game/audio';
import { ExplorarGameEngine } from './game/engine';
import { TRACK_LIST } from './game/tracks';
import type { HudSnapshot, PlayerProgress } from './game/types';
import { AuthModal } from './components/AuthModal';
import { TracksModal } from './components/TracksModal';
import { LeaderboardModal } from './components/LeaderboardModal';
import { GarageModal } from './components/GarageModal';

const INITIAL_HUD: HudSnapshot = {
  phase: 'MENU',
  time: 0,
  speedKmh: 0,
  flips: 0,
  coinsCollected: 0,
  totalCoins: 0,
  progress: 0,
  earnedStars: 0,
  isNewBest: false,
  bestTime: null,
  callout: null,
  calloutKey: 0,
};

const DEFAULT_TRACK_ID = 'level-1';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<ExplorarGameEngine | null>(null);

  const [user, setUser] = useState<AppUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const [trackId, setTrackId] = useState<string>(DEFAULT_TRACK_ID);
  const [skinId, setSkinId] = useState<string>(() => loadBikeSkinId());
  const [progress, setProgress] = useState<PlayerProgress>(() => loadLocalProgress());
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [muted, setMuted] = useState(false);

  const [authOpen, setAuthOpen] = useState(false);
  const [pendingPlayAfterAuth, setPendingPlayAfterAuth] = useState(false);
  const [tracksOpen, setTracksOpen] = useState(false);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [garageOpen, setGarageOpen] = useState(false);

  const userRef = useRef<AppUser | null>(user);
  const trackIdRef = useRef<string>(trackId);
  const progressRef = useRef<PlayerProgress>(progress);

  useEffect(() => {
    userRef.current = user;
  }, [user]);
  useEffect(() => {
    trackIdRef.current = trackId;
  }, [trackId]);
  useEffect(() => {
    progressRef.current = progress;
  }, [progress]);

  const currentTrackMeta = TRACK_LIST.find((t) => t.id === trackId) || TRACK_LIST[0];

  // Subscribe to Firebase Auth session
  useEffect(() => {
    const unsub = subscribeToAuth((fbUser) => {
      if (fbUser) {
        setUser(toAppUser(fbUser));
      } else {
        setUser((prev) => (prev?.isGuest ? prev : null));
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Initialize 2D Canvas Game Engine once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const initialBest = progressRef.current[trackIdRef.current]?.bestTime ?? null;
    const engine = new ExplorarGameEngine({
      canvas,
      trackId: trackIdRef.current,
      skinId: loadBikeSkinId(),
      bestTime: initialBest,
      onHudUpdate: (snapshot) => {
        setHud(snapshot);
      },
      onFinish: ({ time, flips, stars }) => {
        const activeTrack = trackIdRef.current;
        setProgress((prev) => {
          const existing = prev[activeTrack];
          const updated: PlayerProgress = {
            ...prev,
            [activeTrack]: {
              bestTime: existing ? Math.min(existing.bestTime, time) : time,
              stars: existing ? Math.max(existing.stars, stars) : stars,
              bestFlips: existing ? Math.max(existing.bestFlips, flips) : flips,
            },
          };
          saveLocalProgress(updated);
          return updated;
        });

        const currentUser = userRef.current;
        if (currentUser) {
          recordTrackResult(currentUser, activeTrack, time, stars, flips).catch(() => {});
        }
      },
    });

    engineRef.current = engine;
    engine.start();

    const onResize = () => engine.handleResize();
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  const startTrack = useCallback(
    (targetTrackId: string) => {
      soundEngine.unlock();
      setTrackId(targetTrackId);
      setTracksOpen(false);
      setLeaderboardOpen(false);
      setGarageOpen(false);
      setUserMenuOpen(false);
      const best = progressRef.current[targetTrackId]?.bestTime ?? null;
      engineRef.current?.loadTrack(targetTrackId, best, true);
    },
    []
  );

  const handlePlayRequest = useCallback(
    (targetTrackId?: string) => {
      soundEngine.unlock();
      const chosen = targetTrackId || trackId;
      if (!user) {
        setTrackId(chosen);
        setPendingPlayAfterAuth(true);
        setAuthOpen(true);
        return;
      }
      startTrack(chosen);
    },
    [trackId, user, startTrack]
  );

  const handlePauseToggle = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (hud.phase === 'PLAYING') {
      engine.setPhase('PAUSED');
    } else if (hud.phase === 'PAUSED') {
      soundEngine.unlock();
      engine.setPhase('PLAYING');
    }
  }, [hud.phase]);

  const handleRestart = useCallback(() => {
    soundEngine.unlock();
    const best = progressRef.current[trackIdRef.current]?.bestTime ?? null;
    engineRef.current?.restart(best);
  }, []);

  const handleBackToMenu = useCallback(() => {
    setUserMenuOpen(false);
    engineRef.current?.setPhase('MENU');
    engineRef.current?.loadTrack(trackIdRef.current, progressRef.current[trackIdRef.current]?.bestTime ?? null, false);
  }, []);

  const handleNextTrack = useCallback(() => {
    const idx = TRACK_LIST.findIndex((t) => t.id === trackIdRef.current);
    const next = TRACK_LIST[(idx + 1) % TRACK_LIST.length];
    startTrack(next.id);
  }, [startTrack]);

  // Keyboard controls
  useEffect(() => {
    const setControl = (code: string, pressed: boolean) => {
      const engine = engineRef.current;
      if (!engine) return false;
      switch (code) {
        case 'ArrowUp':
        case 'KeyW':
          engine.setInput({ gas: pressed });
          return true;
        case 'ArrowDown':
        case 'KeyS':
          engine.setInput({ brake: pressed });
          return true;
        case 'ArrowLeft':
        case 'KeyA':
          engine.setInput({ tiltLeft: pressed });
          return true;
        case 'ArrowRight':
        case 'KeyD':
          engine.setInput({ tiltRight: pressed });
          return true;
        default:
          return false;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.code === 'Space' || e.code === 'KeyR') {
        if (hud.phase === 'PLAYING' || hud.phase === 'CRASHED' || hud.phase === 'PAUSED' || hud.phase === 'FINISHED') {
          e.preventDefault();
          handleRestart();
        }
        return;
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (tracksOpen || leaderboardOpen || garageOpen || authOpen) {
          setTracksOpen(false);
          setLeaderboardOpen(false);
          setGarageOpen(false);
          setAuthOpen(false);
          return;
        }
        if (hud.phase === 'PLAYING' || hud.phase === 'PAUSED') {
          e.preventDefault();
          handlePauseToggle();
        }
        return;
      }

      if (hud.phase === 'PLAYING') {
        if (setControl(e.code, true)) {
          e.preventDefault();
          soundEngine.unlock();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      setControl(e.code, false);
    };

    const onBlur = () => {
      engineRef.current?.setInput({ gas: false, brake: false, tiltLeft: false, tiltRight: false });
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [hud.phase, handlePauseToggle, handleRestart, tracksOpen, leaderboardOpen, garageOpen, authOpen]);

  const handleToggleMute = () => {
    soundEngine.unlock();
    setMuted(soundEngine.toggleMute());
  };

  const handleAuthenticated = (appUser: AppUser) => {
    setUser(appUser);
    setAuthOpen(false);
    if (pendingPlayAfterAuth) {
      setPendingPlayAfterAuth(false);
      startTrack(trackId);
    }
  };

  const handleContinueGuest = () => {
    const guestId = `guest_${Date.now().toString(36)}`;
    const guestUser: AppUser = {
      uid: guestId,
      displayName: 'Guest Rider',
      email: null,
      photoURL: null,
      isGuest: true,
    };
    setUser(guestUser);
    setAuthOpen(false);
    if (pendingPlayAfterAuth) {
      setPendingPlayAfterAuth(false);
      startTrack(trackId);
    }
  };

  const handleSignOut = async () => {
    setUserMenuOpen(false);
    if (user && !user.isGuest) {
      try {
        await signOutUser();
      } catch {
        // Ignore sign out errors
      }
    }
    setUser(null);
    handleBackToMenu();
  };

  const handleSelectSkin = (nextSkinId: string) => {
    setSkinId(nextSkinId);
    saveBikeSkinId(nextSkinId);
    engineRef.current?.setSkin(nextSkinId);
  };

  const bindTouchControl = (control: 'gas' | 'brake' | 'tiltLeft' | 'tiltRight') => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      soundEngine.unlock();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      engineRef.current?.setInput({ [control]: true });
    },
    onPointerUp: (e: React.PointerEvent) => {
      e.preventDefault();
      engineRef.current?.setInput({ [control]: false });
    },
    onPointerCancel: () => {
      engineRef.current?.setInput({ [control]: false });
    },
    onPointerLeave: () => {
      engineRef.current?.setInput({ [control]: false });
    },
  });

  const isMenu = hud.phase === 'MENU';
  const isPlaying = hud.phase === 'PLAYING';
  const isPaused = hud.phase === 'PAUSED';
  const isCrashed = hud.phase === 'CRASHED';
  const isFinished = hud.phase === 'FINISHED';

  const totalStars = Object.values(progress).reduce((sum, r) => sum + r.stars, 0);
  const maxStars = TRACK_LIST.length * 3;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#231410]">
      {/* Full-viewport live 2D Canyon Stunt Bike Canvas */}
      <canvas ref={canvasRef} className="block h-full w-full" />

      {/* Soft top & bottom gradient scrims on Menu for WCAG legibility */}
      {isMenu && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(35,20,16,0.44) 0%, rgba(35,20,16,0.08) 28%, rgba(35,20,16,0.08) 65%, rgba(35,20,16,0.52) 100%)',
          }}
        />
      )}

      {/* ==================== MENU VIEW ==================== */}
      {isMenu && (
        <div className="pointer-events-none fixed inset-0 z-20 flex flex-col">
          {/* 3-Zone Top Bar Contract */}
          <header className="pointer-events-auto flex items-center justify-between gap-8 px-6 py-4 sm:px-10">
            {/* Zone 1: Single-line Brand Wordmark */}
            <button
              type="button"
              onClick={() => {
                setTracksOpen(false);
                setLeaderboardOpen(false);
                setGarageOpen(false);
              }}
              className="font-display text-2xl font-extrabold tracking-tight text-[#FFF8EC] drop-shadow-sm whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C431] rounded"
            >
              explorar
            </button>

            {/* Zone 2: Clean single-line navigation links */}
            <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#FFF8EC]/90">
              <button
                type="button"
                onClick={() => handlePlayRequest()}
                className="hover:text-[#F5C431] transition-colors whitespace-nowrap shrink-0"
              >
                Play
              </button>
              <button
                type="button"
                onClick={() => setTracksOpen(true)}
                className="hover:text-[#F5C431] transition-colors whitespace-nowrap shrink-0"
              >
                Levels
              </button>
              <button
                type="button"
                onClick={() => setLeaderboardOpen(true)}
                className="hover:text-[#F5C431] transition-colors whitespace-nowrap shrink-0"
              >
                Leaderboard
              </button>
              <button
                type="button"
                onClick={() => setGarageOpen(true)}
                className="hover:text-[#F5C431] transition-colors whitespace-nowrap shrink-0"
              >
                Bikes
              </button>
            </nav>

            {/* Zone 3: Single primary auth action */}
            <div className="relative shrink-0">
              {user ? (
                <>
                  <button
                    type="button"
                    onClick={() => setUserMenuOpen((v) => !v)}
                    className="flex items-center gap-2 rounded-full bg-[#2B1712]/78 border border-[#F5C431]/45 px-4 py-2 text-sm font-semibold text-[#FFF8EC] backdrop-blur-md hover:bg-[#2B1712]/95 transition-colors whitespace-nowrap shrink-0"
                  >
                    <span className="max-w-[130px] truncate">{user.displayName}</span>
                  </button>
                  {userMenuOpen && (
                    <div className="animate-panel-in absolute right-0 mt-2 w-48 rounded-xl bg-[#2B1712]/96 border border-[#F5C431]/25 p-1.5 shadow-xl text-sm">
                      <div className="px-3 py-2 text-xs text-[#D7B69B] border-b border-white/10">
                        <div className="font-semibold text-[#FFF8EC] truncate">{user.displayName}</div>
                        <div className="mt-0.5 truncate">{user.isGuest ? 'Guest session' : user.email}</div>
                      </div>
                      {user.isGuest && (
                        <button
                          type="button"
                          onClick={() => {
                            setUserMenuOpen(false);
                            setAuthOpen(true);
                          }}
                          className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[#F5C431] hover:bg-white/10 transition-colors"
                        >
                          Sign In to Sync
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[#FFF8EC] hover:bg-white/10 transition-colors"
                      >
                        <LogOut className="h-4 w-4" />
                        <span>{user.isGuest ? 'Exit Guest' : 'Sign Out'}</span>
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setPendingPlayAfterAuth(false);
                    setAuthOpen(true);
                  }}
                  className="rounded-full bg-[#FFF8EC] px-5 py-2 text-sm font-semibold text-[#231410] shadow-md hover:bg-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C431]"
                >
                  {authReady ? 'Sign In' : 'Sign In'}
                </button>
              )}
            </div>
          </header>

          {/* Center Hero Action */}
          <main className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            <h1
              className="font-display font-extrabold tracking-tight text-[#FFF8EC] drop-shadow-[0_4px_18px_rgba(60,14,17,0.45)]"
              style={{ fontSize: 'clamp(3rem, 7vw, 5.2rem)', lineHeight: 1.02 }}
            >
              explorar
            </h1>
            <p className="mt-3 max-w-md text-base sm:text-lg font-medium text-[#FFF8EC]/92 drop-shadow-[0_2px_10px_rgba(60,14,17,0.5)]">
              Ride the canyon loops, pull off flips, and race the clock.
            </p>

            <div className="pointer-events-auto mt-7 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => handlePlayRequest()}
                className="flex items-center gap-2.5 rounded-full bg-[#D63333] px-8 py-3.5 font-display text-base font-bold text-white shadow-[0_10px_28px_rgba(60,14,17,0.4)] hover:bg-[#E03F3F] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C431]"
              >
                <Play className="h-5 w-5 fill-current" />
                <span>{user ? `Play ${currentTrackMeta.name}` : 'Sign In to Play'}</span>
              </button>

              {user ? (
                <button
                  type="button"
                  onClick={() => setTracksOpen(true)}
                  className="flex items-center gap-2 rounded-full bg-[#2B1712]/72 border border-[#F5C431]/40 px-6 py-3.5 text-sm font-semibold text-[#FFF8EC] backdrop-blur-md hover:bg-[#2B1712]/90 transition-colors whitespace-nowrap shrink-0"
                >
                  <Map className="h-4 w-4 text-[#F5C431]" />
                  <span>Levels</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    handleContinueGuest();
                    startTrack(trackId);
                  }}
                  className="rounded-full bg-[#2B1712]/72 border border-[#FFF8EC]/35 px-6 py-3.5 text-sm font-semibold text-[#FFF8EC] backdrop-blur-md hover:bg-[#2B1712]/90 transition-colors whitespace-nowrap shrink-0"
                >
                  Play as Guest
                </button>
              )}
            </div>
          </main>

          {/* Quiet Footer Info & Mobile Quick Links */}
          <footer className="pointer-events-auto flex flex-col items-center gap-2 px-6 pb-5 text-xs text-[#FFF8EC]/85 sm:flex-row sm:justify-between sm:px-10">
            <div className="flex items-center gap-2 drop-shadow-sm">
              <span>{currentTrackMeta.name}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{totalStars}/{maxStars} stars</span>
            </div>

            <div className="flex items-center gap-4 md:hidden">
              <button type="button" onClick={() => setTracksOpen(true)} className="hover:text-[#F5C431] transition-colors">
                Levels
              </button>
              <button type="button" onClick={() => setLeaderboardOpen(true)} className="hover:text-[#F5C431] transition-colors">
                Leaderboard
              </button>
              <button type="button" onClick={() => setGarageOpen(true)} className="hover:text-[#F5C431] transition-colors">
                Bikes
              </button>
            </div>

            <div className="hidden sm:block text-[#FFF8EC]/80 drop-shadow-sm">
              Arrow keys or WASD to ride · R to restart
            </div>
          </footer>
        </div>
      )}

      {/* ==================== ACTIVE GAMEPLAY HUD ==================== */}
      {(isPlaying || isPaused || isCrashed || isFinished) && (
        <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between">
          {/* Top HUD Row */}
          <div className="flex items-start justify-between gap-4 p-4 sm:p-5">
            {/* Minimal translucent race stats */}
            <div className="flex flex-col gap-1.5 rounded-2xl bg-[#2B1712]/62 border border-[#F5C431]/28 px-4 py-2.5 backdrop-blur-md text-[#FFF8EC] shadow-lg">
              <div className="flex items-center gap-2.5 text-sm">
                <span className="font-display font-bold tracking-tight">{currentTrackMeta.name}</span>
                <span aria-hidden="true" className="text-[#F5C431]/60">·</span>
                <span className="font-mono tabular-nums font-bold text-[#F5C431]">
                  {hud.time.toFixed(2)}s
                </span>
                {hud.flips > 0 && (
                  <>
                    <span aria-hidden="true" className="text-[#F5C431]/60">·</span>
                    <span className="font-mono tabular-nums text-xs text-[#FFF8EC]">
                      {hud.flips} {hud.flips === 1 ? 'flip' : 'flips'}
                    </span>
                  </>
                )}
              </div>
              <div className="h-1 w-44 sm:w-56 overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full bg-[#F5C431] transition-[width] duration-75"
                  style={{ width: `${Math.round(hud.progress * 100)}%` }}
                />
              </div>
            </div>

            {/* Right controls — signature golden circular Pause button from screenshot! */}
            <div className="pointer-events-auto flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleToggleMute}
                aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-[#2B1712]/50 border border-[#F5C431]/40 text-[#FFF8EC] backdrop-blur-sm hover:bg-[#2B1712]/78 transition-colors"
              >
                {muted ? <VolumeX className="h-4.5 w-4.5" /> : <Volume2 className="h-4.5 w-4.5" />}
              </button>
              <button
                type="button"
                onClick={handleRestart}
                aria-label="Restart level"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-[#2B1712]/50 border border-[#F5C431]/40 text-[#FFF8EC] backdrop-blur-sm hover:bg-[#2B1712]/78 transition-colors"
              >
                <RotateCcw className="h-4.5 w-4.5" />
              </button>
              <button
                type="button"
                onClick={handlePauseToggle}
                aria-label={isPaused ? 'Resume game' : 'Pause game'}
                className="flex h-13 w-13 items-center justify-center rounded-full bg-[#F5C431]/28 border-2 border-[#FFF8EC]/85 text-[#FFF8EC] shadow-[0_4px_18px_rgba(60,14,17,0.28)] backdrop-blur-sm hover:bg-[#F5C431]/42 transition-colors"
              >
                {isPaused ? <Play className="h-6 w-6 fill-current ml-0.5" /> : <Pause className="h-6 w-6 fill-current" />}
              </button>
            </div>
          </div>

          {/* Flip Callout Pop */}
          {hud.callout && isPlaying && (
            <div
              key={hud.calloutKey}
              className="animate-panel-in fixed left-1/2 top-24 -translate-x-1/2 font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-[#FFF8EC] drop-shadow-[0_4px_12px_rgba(60,14,17,0.55)]"
            >
              {hud.callout}
            </div>
          )}

          {/* On-Screen Pedals / Touch Controls (clean translucent corner pads) */}
          {isPlaying && (
            <div className="flex items-end justify-between p-4 sm:p-6">
              {/* Left side: Lean / Flip controls */}
              <div className="pointer-events-auto flex items-center gap-3">
                <button
                  type="button"
                  aria-label="Lean back"
                  {...bindTouchControl('tiltLeft')}
                  className="game-control flex h-14 w-14 sm:h-15 sm:w-15 items-center justify-center rounded-full bg-[#2B1712]/42 border-2 border-[#FFF8EC]/55 text-[#FFF8EC] backdrop-blur-sm active:scale-95 active:bg-[#F5C431]/65 active:text-[#231410] transition-transform"
                >
                  <ChevronLeft className="h-7 w-7" />
                </button>
                <button
                  type="button"
                  aria-label="Lean forward"
                  {...bindTouchControl('tiltRight')}
                  className="game-control flex h-14 w-14 sm:h-15 sm:w-15 items-center justify-center rounded-full bg-[#2B1712]/42 border-2 border-[#FFF8EC]/55 text-[#FFF8EC] backdrop-blur-sm active:scale-95 active:bg-[#F5C431]/65 active:text-[#231410] transition-transform"
                >
                  <ChevronRight className="h-7 w-7" />
                </button>
              </div>

              {/* Right side: Brake & Gas pedals */}
              <div className="pointer-events-auto flex items-center gap-3">
                <button
                  type="button"
                  aria-label="Brake"
                  {...bindTouchControl('brake')}
                  className="game-control flex h-14 w-14 sm:h-15 sm:w-15 items-center justify-center rounded-full bg-[#2B1712]/42 border-2 border-[#FFF8EC]/55 text-[#FFF8EC] backdrop-blur-sm active:scale-95 active:bg-[#DC3232]/75 transition-transform"
                >
                  <ArrowDown className="h-6 w-6" />
                </button>
                <button
                  type="button"
                  aria-label="Accelerate"
                  {...bindTouchControl('gas')}
                  className="game-control flex h-16 w-16 sm:h-18 sm:w-18 items-center justify-center rounded-full bg-[#D63333]/78 border-2 border-[#FFF8EC]/80 text-white shadow-lg backdrop-blur-sm active:scale-95 active:bg-[#E03F3F] transition-transform"
                >
                  <ArrowUp className="h-7 w-7" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== PAUSE MODAL ==================== */}
      {isPaused && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#1A0D0A]/58 backdrop-blur-sm p-4">
          <div className="animate-panel-in w-full max-w-sm rounded-2xl bg-[#2B1712]/96 border border-[#F5C431]/28 p-6 text-center shadow-2xl text-[#FFF8EC]">
            <h2 className="font-display text-2xl font-bold">Paused</h2>
            <p className="mt-1 text-sm text-[#D7B69B]">
              {currentTrackMeta.name} · <span className="font-mono tabular-nums">{hud.time.toFixed(2)}s</span>
            </p>
            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handlePauseToggle}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F5C431] py-2.5 text-sm font-bold text-[#231410] hover:bg-[#FFD355] transition-colors"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Resume</span>
              </button>
              <button
                type="button"
                onClick={handleRestart}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-white/10 py-2.5 text-sm font-semibold text-[#FFF8EC] hover:bg-white/18 transition-colors"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Restart</span>
              </button>
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setTracksOpen(true)}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-black/25 py-2.5 text-xs font-semibold text-[#E5C9B0] hover:text-white hover:bg-white/10 transition-colors"
                >
                  <Map className="h-3.5 w-3.5" />
                  <span>Levels</span>
                </button>
                <button
                  type="button"
                  onClick={() => setGarageOpen(true)}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-black/25 py-2.5 text-xs font-semibold text-[#E5C9B0] hover:text-white hover:bg-white/10 transition-colors"
                >
                  <Bike className="h-3.5 w-3.5" />
                  <span>Bikes</span>
                </button>
              </div>
              <button
                type="button"
                onClick={handleBackToMenu}
                className="mt-1 py-2 text-xs font-medium text-[#C7A78F] hover:text-white transition-colors"
              >
                Back to Home
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== CRASH OVERLAY ==================== */}
      {isCrashed && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#1A0D0A]/45 backdrop-blur-[2px] p-4">
          <div className="animate-panel-in w-full max-w-xs rounded-2xl bg-[#2B1712]/94 border border-[#DC3232]/50 p-6 text-center shadow-2xl text-[#FFF8EC]">
            <h2 className="font-display text-2xl font-extrabold text-[#FF9B85]">Crashed!</h2>
            <p className="mt-1 text-xs text-[#E5C9B0]">Press Space or R for an instant retry.</p>
            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleRestart}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#D63333] py-2.5 text-sm font-bold text-white hover:bg-[#E03F3F] transition-colors"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Try Again</span>
              </button>
              <button
                type="button"
                onClick={() => setTracksOpen(true)}
                className="rounded-xl bg-white/10 py-2 text-xs font-semibold text-[#E5C9B0] hover:bg-white/18 hover:text-white transition-colors"
              >
                Choose Level
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== FINISH MODAL ==================== */}
      {isFinished && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#1A0D0A]/58 backdrop-blur-sm p-4">
          <div className="animate-panel-in w-full max-w-sm rounded-2xl bg-[#2B1712]/96 border border-[#F5C431]/40 p-6 text-center shadow-2xl text-[#FFF8EC]">
            <div className="flex items-center justify-center gap-2">
              {[1, 2, 3].map((n) => (
                <Star
                  key={n}
                  className={`h-9 w-9 transition-transform ${
                    n <= hud.earnedStars
                      ? 'fill-[#F5C431] text-[#F5C431] scale-105 drop-shadow-[0_0_12px_rgba(245,196,49,0.5)]'
                      : 'text-white/20'
                  }`}
                />
              ))}
            </div>

            <h2 className="mt-3 font-display text-2xl font-extrabold tracking-tight">
              Level Complete
            </h2>
            <p className="mt-1 text-sm text-[#D7B69B]">
              {currentTrackMeta.name}
              {hud.isNewBest && ' · New Best'}
            </p>

            <div className="mt-5 grid grid-cols-3 gap-2 rounded-xl bg-black/28 p-3.5 text-center">
              <div>
                <div className="text-[11px] text-[#C7A78F]">Time</div>
                <div className="mt-0.5 font-mono tabular-nums text-lg font-bold text-[#F5C431]">
                  {hud.time.toFixed(2)}s
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#C7A78F]">Flips</div>
                <div className="mt-0.5 font-mono tabular-nums text-lg font-bold text-white">
                  {hud.flips}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#C7A78F]">Coins</div>
                <div className="mt-0.5 font-mono tabular-nums text-lg font-bold text-white">
                  {hud.coinsCollected}/{hud.totalCoins}
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleNextTrack}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F5C431] py-2.5 text-sm font-bold text-[#231410] hover:bg-[#FFD355] transition-colors"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>{currentTrackMeta.index < TRACK_LIST.length ? `Next: Level ${currentTrackMeta.index + 1}` : 'Replay from Level 1'}</span>
              </button>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleRestart}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-white/10 py-2.5 text-xs font-semibold text-[#FFF8EC] hover:bg-white/18 transition-colors"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Play Again</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLeaderboardOpen(true)}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-white/10 py-2.5 text-xs font-semibold text-[#FFF8EC] hover:bg-white/18 transition-colors"
                >
                  <Trophy className="h-3.5 w-3.5 text-[#F5C431]" />
                  <span>Leaderboard</span>
                </button>
              </div>
              <button
                type="button"
                onClick={handleBackToMenu}
                className="mt-1 py-1.5 text-xs font-medium text-[#C7A78F] hover:text-white transition-colors"
              >
                Back to Home
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODALS ==================== */}
      <AuthModal
        open={authOpen}
        onClose={() => {
          setAuthOpen(false);
          setPendingPlayAfterAuth(false);
        }}
        onAuthenticated={handleAuthenticated}
        onContinueGuest={handleContinueGuest}
      />
      <TracksModal
        open={tracksOpen}
        currentTrackId={trackId}
        progress={progress}
        onSelectTrack={(id) => handlePlayRequest(id)}
        onClose={() => setTracksOpen(false)}
      />
      <LeaderboardModal
        open={leaderboardOpen}
        initialTrackId={trackId}
        currentUid={user?.uid ?? null}
        onClose={() => setLeaderboardOpen(false)}
      />
      <GarageModal
        open={garageOpen}
        selectedSkinId={skinId}
        onSelectSkin={handleSelectSkin}
        onClose={() => setGarageOpen(false)}
      />
    </div>
  );
}
