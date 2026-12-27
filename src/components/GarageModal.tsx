import { X, Check } from 'lucide-react';
import { BIKE_SKINS } from '../game/palettes';
import type { BikeSkin } from '../game/types';

interface GarageModalProps {
  open: boolean;
  selectedSkinId: string;
  onSelectSkin: (skinId: string) => void;
  onClose: () => void;
}

function BikeIllustration({ skin }: { skin: BikeSkin }) {
  return (
    <svg viewBox="0 0 180 100" className="h-24 w-full" aria-hidden="true">
      {/* Ground glow shadow */}
      <ellipse cx="90" cy="84" rx="54" ry="7" fill="rgba(0,0,0,0.28)" />
      {/* Wheels */}
      <g>
        <circle cx="54" cy="70" r="17" fill="#1D1A19" />
        <circle cx="54" cy="70" r="10.5" fill="rgba(255,235,190,0.3)" stroke="#3B3331" strokeWidth="2.4" />
        <circle cx="54" cy="70" r="3.5" fill="#E5E0DC" />
        <circle cx="126" cy="70" r="17" fill="#1D1A19" />
        <circle cx="126" cy="70" r="10.5" fill="rgba(255,235,190,0.3)" stroke="#3B3331" strokeWidth="2.4" />
        <circle cx="126" cy="70" r="3.5" fill="#E5E0DC" />
      </g>
      {/* Frame & forks */}
      <path d="M54 70 L84 61 L106 42 M126 70 L108 42" stroke="#231816" strokeWidth="5" strokeLinecap="round" fill="none" />
      <rect x="78" y="54" width="22" height="14" rx="4" fill="#3B3432" stroke="#1D1412" strokeWidth="2.5" />
      {/* Rear & front fenders + tank */}
      <path d="M74 52 Q52 38 36 24 Q52 32 68 42 L86 48 Z" fill={skin.bikePrimary} stroke="#231410" strokeWidth="2.8" strokeLinejoin="round" />
      <path d="M106 46 Q128 45 140 58 Q124 51 108 52 Z" fill={skin.bikePrimary} stroke="#231410" strokeWidth="2.8" strokeLinejoin="round" />
      <path d="M74 50 Q92 36 108 42 L100 58 L76 58 Z" fill={skin.bikePrimary} stroke="#231410" strokeWidth="2.8" strokeLinejoin="round" />
      {/* Rider */}
      <path d="M76 41 L92 52 L88 64" stroke={skin.riderShade} strokeWidth="7" strokeLinecap="round" fill="none" />
      <path d="M76 40 L94 28 L108 37" stroke={skin.riderSuit} strokeWidth="8.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      {/* Helmet */}
      <circle cx="109" cy="21" r="11" fill={skin.helmet} stroke="#231410" strokeWidth="2.8" />
      <path d="M101 16 A10 10 0 0 1 118 17 L109 21 Z" fill={skin.helmetStripe} />
      <ellipse cx="115" cy="22" rx="4.5" ry="3" fill="#332C2A" />
    </svg>
  );
}

export function GarageModal({ open, selectedSkinId, onSelectSkin, onClose }: GarageModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A0D0A]/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="garage-modal-title"
    >
      <div className="animate-panel-in w-full max-w-2xl rounded-2xl bg-[#2B1712]/96 border border-[#F5C431]/25 p-6 shadow-2xl text-[#FFF8EC]">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-white/10">
          <div>
            <h2 id="garage-modal-title" className="font-display text-2xl font-bold tracking-tight">
              Choose Your Bike
            </h2>
            <p className="mt-1 text-sm text-[#E5C9B0]">Pick a paint scheme for your canyon runs.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close garage"
            className="rounded-full p-2 text-[#E5C9B0] hover:bg-white/10 hover:text-white transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {BIKE_SKINS.map((skin) => {
            const active = skin.id === selectedSkinId;
            return (
              <button
                key={skin.id}
                type="button"
                onClick={() => onSelectSkin(skin.id)}
                className={`flex flex-col items-center rounded-2xl p-4 transition-all border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C431] ${
                  active
                    ? 'bg-[#F5C431]/14 border-[#F5C431]'
                    : 'bg-black/22 border-white/10 hover:bg-white/8 hover:border-white/25'
                }`}
              >
                <BikeIllustration skin={skin} />
                <div className="mt-2 flex items-center gap-1.5 font-display text-base font-bold">
                  <span>{skin.name}</span>
                  {active && <Check className="h-4 w-4 text-[#F5C431]" />}
                </div>
                <span className="mt-1 text-xs text-[#D7B69B]">
                  {active ? 'Equipped' : 'Select'}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
