import { useEffect, useState } from 'react';
import { X, Trophy, Star } from 'lucide-react';
import { fetchTrackLeaderboard } from '../firebase';
import { TRACK_LIST } from '../game/tracks';
import type { LeaderboardEntry } from '../game/types';

interface LeaderboardModalProps {
  open: boolean;
  initialTrackId: string;
  currentUid: string | null;
  onClose: () => void;
}

export function LeaderboardModal({
  open,
  initialTrackId,
  currentUid,
  onClose,
}: LeaderboardModalProps) {
  const [selectedTrackId, setSelectedTrackId] = useState(initialTrackId);
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open) {
      setSelectedTrackId(initialTrackId);
    }
  }, [open, initialTrackId]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    fetchTrackLeaderboard(selectedTrackId)
      .then((res) => {
        if (active) {
          setEntries(res.entries);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, selectedTrackId]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A0D0A]/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="leaderboard-modal-title"
    >
      <div className="animate-panel-in flex max-h-[86vh] w-full max-w-2xl flex-col rounded-2xl bg-[#2B1712]/96 border border-[#F5C431]/25 p-6 shadow-2xl text-[#FFF8EC]">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <Trophy className="h-6 w-6 text-[#F5C431] shrink-0" />
            <div>
              <h2 id="leaderboard-modal-title" className="font-display text-2xl font-bold tracking-tight">
                Leaderboard
              </h2>
              <p className="text-sm text-[#E5C9B0]">Fastest completed runs by track</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close leaderboard"
            className="rounded-full p-2 text-[#E5C9B0] hover:bg-white/10 hover:text-white transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Track selector tabs */}
        <div className="mt-4 flex items-center gap-1 overflow-x-auto pb-2">
          {TRACK_LIST.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSelectedTrackId(t.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                selectedTrackId === t.id
                  ? 'bg-[#F5C431] text-[#2B1712]'
                  : 'bg-black/25 text-[#E5C9B0] hover:text-white hover:bg-white/10'
              }`}
            >
              {t.index}. {t.name}
            </button>
          ))}
        </div>

        <div className="canyon-scroll mt-3 flex-1 overflow-y-auto pr-1">
          {loading ? (
            <div className="py-12 text-center text-sm text-[#E5C9B0]">Loading times...</div>
          ) : entries.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-base font-medium text-[#FFF8EC]">No times recorded on this track yet</p>
              <p className="mt-1 text-sm text-[#D7B69B]">Finish a run to claim the top spot.</p>
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-xs text-[#C7A78F]">
                  <th className="py-2.5 pl-2 font-medium w-12">Rank</th>
                  <th className="py-2.5 font-medium">Rider</th>
                  <th className="py-2.5 font-medium text-center">Stars</th>
                  <th className="py-2.5 font-medium text-right">Flips</th>
                  <th className="py-2.5 pr-2 font-medium text-right">Time</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry, idx) => {
                  const isMe = currentUid !== null && entry.uid === currentUid;
                  return (
                    <tr
                      key={entry.id}
                      className={`border-b border-white/6 last:border-b-0 ${
                        isMe ? 'bg-[#F5C431]/12' : ''
                      }`}
                    >
                      <td className="py-3 pl-2 font-mono tabular-nums font-bold text-[#F5C431]">
                        {idx + 1}
                      </td>
                      <td className="py-3 font-medium text-[#FFF8EC]">
                        <span>{entry.playerName}</span>
                        {entry.isGuest && (
                          <span className="ml-2 text-xs text-[#C7A78F]">Guest</span>
                        )}
                      </td>
                      <td className="py-3">
                        <div className="flex items-center justify-center gap-0.5">
                          {[1, 2, 3].map((s) => (
                            <Star
                              key={s}
                              className={`h-3.5 w-3.5 ${
                                s <= entry.stars ? 'fill-[#F5C431] text-[#F5C431]' : 'text-white/20'
                              }`}
                            />
                          ))}
                        </div>
                      </td>
                      <td className="py-3 text-right font-mono tabular-nums text-[#E5C9B0]">
                        {entry.flips}
                      </td>
                      <td className="py-3 pr-2 text-right font-mono tabular-nums font-semibold text-white">
                        {entry.time.toFixed(2)}s
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
