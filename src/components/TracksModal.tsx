import { X, Star, Play } from 'lucide-react';
import { TRACK_LIST } from '../game/tracks';
import { BIOMES } from '../game/palettes';
import type { PlayerProgress } from '../game/types';

interface TracksModalProps {
  open: boolean;
  currentTrackId: string;
  progress: PlayerProgress;
  onSelectTrack: (trackId: string) => void;
  onClose: () => void;
}

function TrackMiniPreview({ trackId, biome }: { trackId: string; biome: keyof typeof BIOMES }) {
  const palette = BIOMES[biome];
  const paths: Record<string, string> = {
    'mesa-warmup': 'M 6 44 L 38 44 Q 58 60 76 44 Q 98 24 118 42 L 138 30 M 150 40 Q 170 28 190 42 L 214 42',
    'sunset-loop': 'M 6 28 L 40 46 L 68 46 A 18 18 0 1 0 67.9 46 L 106 46 L 132 30 M 148 36 Q 175 56 214 44',
    'broken-halo': 'M 6 30 L 42 48 L 66 26 M 78 18 A 17 17 0 1 1 112 30 M 96 48 L 136 48 A 15 15 0 1 0 135.9 48 L 214 46',
    'double-vortex': 'M 6 26 L 34 48 L 64 48 A 16 16 0 1 0 63.9 48 L 114 48 A 17 17 0 1 0 113.9 48 L 164 34 M 176 44 L 214 44',
    'skyline-bridges': 'M 6 38 L 36 28 M 52 34 L 90 26 M 106 44 A 15 15 0 1 0 105.9 44 L 154 34 M 170 46 L 214 44',
    'canyon-finale': 'M 6 22 L 40 50 L 66 50 A 16 16 0 1 0 65.9 50 L 96 32 M 112 18 A 14 14 0 1 1 138 30 M 136 50 A 16 16 0 1 0 135.9 50 L 214 44',
  };

  return (
    <div
      className="relative h-20 w-full overflow-hidden rounded-xl"
      style={{
        background: `linear-gradient(180deg, ${palette.skyStops[0]} 0%, ${palette.skyStops[2]} 72%, ${palette.nearMesa} 100%)`,
      }}
    >
      <svg viewBox="0 0 220 66" className="h-full w-full" aria-hidden="true">
        <path
          d={paths[trackId] || paths['sunset-loop']}
          fill="none"
          stroke={palette.railOuter}
          strokeWidth="6.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d={paths[trackId] || paths['sunset-loop']}
          fill="none"
          stroke={palette.railCore}
          strokeWidth="3.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d={paths[trackId] || paths['sunset-loop']}
          fill="none"
          stroke={palette.railHighlight}
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

export function TracksModal({
  open,
  currentTrackId,
  progress,
  onSelectTrack,
  onClose,
}: TracksModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A0D0A]/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tracks-modal-title"
    >
      <div className="animate-panel-in flex max-h-[88vh] w-full max-w-4xl flex-col rounded-2xl bg-[#2B1712]/96 border border-[#F5C431]/25 p-6 shadow-2xl text-[#FFF8EC]">
        <div className="flex items-start justify-between gap-4 pb-5 border-b border-white/10">
          <div>
            <h2 id="tracks-modal-title" className="font-display text-2xl font-bold tracking-tight">
              Choose a Canyon Track
            </h2>
            <p className="mt-1 text-sm text-[#E5C9B0]">
              Complete tracks fast to earn all 3 stars on every run.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tracks"
            className="rounded-full p-2 text-[#E5C9B0] hover:bg-white/10 hover:text-white transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="canyon-scroll mt-5 grid grid-cols-1 gap-4 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
          {TRACK_LIST.map((track) => {
            const rec = progress[track.id];
            const earnedStars = rec?.stars || 0;
            const isSelected = track.id === currentTrackId;
            return (
              <button
                key={track.id}
                type="button"
                onClick={() => onSelectTrack(track.id)}
                className={`group flex flex-col text-left rounded-2xl p-3.5 transition-all border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C431] ${
                  isSelected
                    ? 'bg-white/10 border-[#F5C431]/70'
                    : 'bg-black/22 border-white/10 hover:bg-white/8 hover:border-[#F5C431]/40'
                }`}
              >
                <TrackMiniPreview trackId={track.id} biome={track.biome} />

                <div className="mt-3 flex items-center justify-between gap-2">
                  <span className="font-display text-base font-bold text-[#FFF8EC] truncate">
                    {track.index}. {track.name}
                  </span>
                  <div className="flex items-center gap-0.5 shrink-0" aria-label={`${earnedStars} of 3 stars`}>
                    {[1, 2, 3].map((n) => (
                      <Star
                        key={n}
                        className={`h-3.5 w-3.5 ${
                          n <= earnedStars ? 'fill-[#F5C431] text-[#F5C431]' : 'text-white/25'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                <div className="mt-1 flex items-center gap-1.5 text-xs text-[#D7B69B]">
                  <span>{track.difficulty}</span>
                  <span aria-hidden="true">·</span>
                  <span>{BIOMES[track.biome].label}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {rec ? `${rec.bestTime.toFixed(2)}s` : `${track.parTimes[2].toFixed(1)}s par`}
                  </span>
                </div>

                <p className="mt-2 text-xs leading-relaxed text-[#E5C9B0]/85 line-clamp-2">
                  {track.description}
                </p>

                <div className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-[#F5C431] group-hover:translate-x-0.5 transition-transform">
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>{isSelected ? 'Play Again' : 'Ride Track'}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
