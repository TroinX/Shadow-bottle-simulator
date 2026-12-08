import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Eye,
  Flashlight,
  RotateCcw,
  Ruler,
  SlidersHorizontal,
  Camera,
  Droplets,
} from 'lucide-react';
import { OpticsMetrics, SimulationParams } from '../physics/optics';
import { CameraPresetId } from '../scene/OpticsSceneManager';

interface SimulationHUDProps {
  params: SimulationParams;
  metrics: OpticsMetrics;
  dragMode: 'none' | 'body' | 'height';
  dragPlaneMode: 'xz' | 'y';
  onSetDragPlaneMode: (mode: 'xz' | 'y') => void;
  onUpdateParams: (patch: Partial<SimulationParams>) => void;
  onAnimateLight: (pos: { x: number; y: number; z: number }) => void;
  onSelectCamera: (id: CameraPresetId) => void;
  onReset: () => void;
}

type DockTab = 'flashlight' | 'optics' | 'camera';

const MEDIUM_PRESETS = [
  { label: 'Air', n: 1.0 },
  { label: 'Water', n: 1.333 },
  { label: 'Glycerol', n: 1.473 },
  { label: 'Flint', n: 1.62 },
];

const SHADOW_PRESETS: Array<{
  label: string;
  pos: { x: number; y: number; z: number };
  beamAngleDeg?: number;
}> = [
  { label: 'Long Shadow (Low)', pos: { x: 1.4, y: 0.72, z: 2.35 }, beamAngleDeg: 28 },
  { label: 'Short Shadow (High)', pos: { x: 0.9, y: 3.55, z: 1.45 }, beamAngleDeg: 28 },
  { label: 'Big Shadow (Close)', pos: { x: 0.85, y: 1.55, z: 1.15 }, beamAngleDeg: 36 },
  { label: 'Small Shadow (Far)', pos: { x: 2.2, y: 1.75, z: 3.35 }, beamAngleDeg: 22 },
];

const GUIDED_EXPERIMENTS = [
  {
    id: 'length',
    title: '01. Shorter vs. Longer Shadows',
    summary:
      'Lower the flashlight near the bench to graze the bottle horizontally: the shadow stretches across the table and climbs the screen. Raise it overhead to shrink the shadow footprint.',
    pos: { x: 1.35, y: 0.68, z: 2.4 },
    patch: { waterLevel: 0.82, refractiveIndex: 1.333, bottleStyle: 'opaque' as const, showRays: true, showRuler: true },
  },
  {
    id: 'size',
    title: '02. Smaller vs. Bigger Shadows',
    summary:
      'Because flashlight rays diverge in a cone, moving closer widens the angle subtended by the bottle, producing a wider umbra. Moving farther away makes rays more parallel and narrows the shadow.',
    pos: { x: 0.75, y: 1.5, z: 1.05 },
    patch: { waterLevel: 0.82, refractiveIndex: 1.333, bottleStyle: 'opaque' as const, showRays: true, showRuler: true },
  },
  {
    id: 'refraction',
    title: '03. Cylindrical Lens Caustics',
    summary:
      'Switch to Clear water (n = 1.33) to turn the round bottle into a converging lens: edge rays bend inward to form a bright focused caustic inside the dark shadow.',
    pos: { x: 1.5, y: 1.65, z: 2.25 },
    patch: { waterLevel: 0.75, refractiveIndex: 1.333, bottleStyle: 'clear' as const, showRays: true, showRuler: false },
  },
];

const MIN_TORCH_Y = 0.45;
const MAX_TORCH_Y = 3.8;

export const SimulationHUD: React.FC<SimulationHUDProps> = ({
  params,
  metrics,
  dragMode,
  dragPlaneMode,
  onSetDragPlaneMode,
  onUpdateParams,
  onAnimateLight,
  onSelectCamera,
  onReset,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<DockTab>('flashlight');
  const [activeExperiment, setActiveExperiment] = useState<string>('length');

  const latestLightPosRef = useRef(params.lightPos);
  latestLightPosRef.current = params.lightPos;
  const holdTimerRef = useRef<number | null>(null);

  const stopHoldHeight = () => {
    if (holdTimerRef.current !== null) {
      window.clearInterval(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopHoldHeight();
  }, []);

  const stepHeightBy = (delta: number) => {
    const cur = latestLightPosRef.current;
    const nextY = Math.min(MAX_TORCH_Y, Math.max(MIN_TORCH_Y, cur.y + delta));
    onUpdateParams({
      lightPos: { ...cur, y: nextY },
    });
  };

  const startHoldHeight = (delta: number) => {
    stopHoldHeight();
    stepHeightBy(delta);
    holdTimerRef.current = window.setInterval(() => {
      stepHeightBy(delta);
    }, 55);
  };

  const yawDeg = Math.round((params.manualYaw * 180) / Math.PI);
  const pitchDeg = Math.round((params.manualPitch * 180) / Math.PI);

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-5">
      {/* Top Bar: Clean 3-zone header without pill badges or backdrop-blur */}
      <header className="pointer-events-auto flex items-center justify-between gap-6 rounded-xl border border-slate-700/60 bg-[#0d131f]/92 px-5 py-3 shadow-lg">
        <div className="flex items-center gap-4 shrink-0">
          <h1 className="font-display text-lg font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
            RefractLab 3D
          </h1>
        </div>

        {/* Unboxed tabular telemetry strip with typographic separators */}
        <div className="hidden lg:flex items-center gap-3 text-xs text-slate-300 font-mono-tabular whitespace-nowrap overflow-hidden">
          <span>
            <span className="text-slate-400">Dist </span>
            {metrics.horizontalDistCm.toFixed(1)} cm
          </span>
          <span className="text-slate-600" aria-hidden="true">
            ·
          </span>
          <span>
            <span className="text-slate-400">Height </span>
            {metrics.lightHeightCm.toFixed(1)} cm
          </span>
          <span className="text-slate-600" aria-hidden="true">
            ·
          </span>
          <span>
            <span className="text-slate-400">Shadow Len </span>
            {metrics.shadowInfiniteOnFloor
              ? 'Screen Wall'
              : `${metrics.shadowLengthCm.toFixed(1)} cm`}
          </span>
          <span className="text-slate-600" aria-hidden="true">
            ·
          </span>
          <span>
            <span className="text-slate-400">Shadow Width </span>
            {metrics.shadowWidthAt15Cm.toFixed(1)} cm
          </span>
          <span className="text-slate-600" aria-hidden="true">
            ·
          </span>
          <span>
            <span className="text-slate-400">Focus f </span>
            {Number.isFinite(metrics.focalLengthCm)
              ? `${metrics.focalLengthCm.toFixed(1)} cm`
              : 'None'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onUpdateParams({ showRays: !params.showRays })}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 ${
              params.showRays
                ? 'bg-sky-500 text-slate-950 hover:bg-sky-400'
                : 'border border-slate-700 bg-slate-800/90 text-slate-200 hover:bg-slate-700'
            }`}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{params.showRays ? 'Hide Rays' : 'Show Rays'}</span>
          </button>

          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/90 px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      </header>

      {/* Active 3D Drag Contextual Guidance (subtle bottom-above-dock single line) */}
      <div className="pointer-events-none flex flex-col items-center">
        {dragMode !== 'none' && (
          <div className="mb-2 rounded-lg border border-sky-500/40 bg-[#0d131f]/95 px-3.5 py-1.5 text-xs font-medium text-sky-200 font-mono-tabular">
            {dragMode === 'height'
              ? `Adjusting Height: ${metrics.lightHeightCm.toFixed(1)} cm`
              : `Moving Position · Distance: ${metrics.horizontalDistCm.toFixed(1)} cm`}
          </div>
        )}

        {/* Collapsible Unified Bottom Control Dock */}
        <div
          className="pointer-events-auto relative w-full transition-transform duration-200 ease-out"
          style={{
            maxWidth: 'min(940px, 94vw)',
            transform: collapsed ? 'translateY(calc(100% + 22px))' : 'translateY(0)',
          }}
        >
          {/* Collapse / Expand Toggle Handle on top edge of dock */}
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              className="inline-flex items-center gap-1.5 rounded-t-lg border border-b-0 border-slate-700/70 bg-[#0d131f]/95 px-4 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:text-white whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
              aria-expanded={!collapsed}
            >
              {collapsed ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Show Controls</span>
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Hide Controls</span>
                </>
              )}
            </button>
          </div>

          {/* Dock Surface */}
          <div className="rounded-xl border border-slate-700/70 bg-[#0d131f]/94 p-4 shadow-2xl">
            {/* Dock Navigation Tabs + Drag Mode Quick Switch */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-1 rounded-lg bg-slate-900/90 p-1">
                <button
                  type="button"
                  onClick={() => setActiveTab('flashlight')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeTab === 'flashlight'
                      ? 'bg-slate-700 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Flashlight className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Flashlight &amp; Shadow</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('optics')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeTab === 'optics'
                      ? 'bg-slate-700 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Droplets className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Water &amp; Refraction</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('camera')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeTab === 'camera'
                      ? 'bg-slate-700 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Camera &amp; Experiments</span>
                </button>
              </div>

              {/* Direct 3D Grasp Mode Selector */}
              <div className="flex items-center gap-3 text-xs text-slate-400">
                <span className="hidden lg:inline whitespace-nowrap">
                  3D Touch Drag:
                </span>
                <div className="flex items-center gap-1 rounded-lg bg-slate-900/90 p-1">
                  <button
                    type="button"
                    onClick={() => onSetDragPlaneMode('xz')}
                    className={`min-h-[38px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      dragPlaneMode === 'xz'
                        ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Floor XZ
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetDragPlaneMode('y')}
                    className={`min-h-[38px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      dragPlaneMode === 'y'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Height Y
                  </button>
                </div>
              </div>
            </div>

            {/* Persistent Tablet-Friendly Vertical Height Bar (Always Visible Across All Tabs) */}
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 border-b border-slate-800/80 py-3">
              <div className="flex items-center justify-between sm:justify-start gap-2 shrink-0 w-full sm:w-auto">
                <label
                  htmlFor="torch-height-tablet"
                  className="text-xs font-medium text-slate-200 whitespace-nowrap"
                >
                  Torch Height
                </label>
                <span className="font-mono-tabular text-xs font-semibold text-amber-300 whitespace-nowrap sm:hidden">
                  {metrics.lightHeightCm.toFixed(1)} cm
                </span>
              </div>

              <div className="flex flex-1 items-center gap-2.5 min-w-[220px]">
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    startHoldHeight(-0.08);
                  }}
                  onPointerUp={stopHoldHeight}
                  onPointerLeave={stopHoldHeight}
                  onPointerCancel={stopHoldHeight}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      stepHeightBy(-0.12);
                    }
                  }}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-800/90 px-3 text-xs font-medium text-slate-100 transition-colors active:bg-amber-500/25 hover:border-amber-400/50 hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer select-none touch-none"
                  aria-label="Lower flashlight"
                >
                  <ArrowDown className="h-4 w-4 text-amber-300" aria-hidden="true" />
                  <span className="hidden sm:inline">Lower</span>
                </button>

                <input
                  id="torch-height-tablet"
                  type="range"
                  min={MIN_TORCH_Y}
                  max={MAX_TORCH_Y}
                  step={0.02}
                  value={params.lightPos.y}
                  onChange={(e) =>
                    onUpdateParams({
                      lightPos: { ...params.lightPos, y: parseFloat(e.target.value) },
                    })
                  }
                  className="lab-slider lab-slider-touch flex-1"
                />

                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    startHoldHeight(0.08);
                  }}
                  onPointerUp={stopHoldHeight}
                  onPointerLeave={stopHoldHeight}
                  onPointerCancel={stopHoldHeight}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      stepHeightBy(0.12);
                    }
                  }}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-800/90 px-3 text-xs font-medium text-slate-100 transition-colors active:bg-amber-500/25 hover:border-amber-400/50 hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer select-none touch-none"
                  aria-label="Raise flashlight"
                >
                  <ArrowUp className="h-4 w-4 text-amber-300" aria-hidden="true" />
                  <span className="hidden sm:inline">Raise</span>
                </button>
              </div>

              <span className="hidden sm:inline-block min-w-[66px] text-right font-mono-tabular text-xs font-semibold text-amber-300 whitespace-nowrap shrink-0">
                {metrics.lightHeightCm.toFixed(1)} cm
              </span>
            </div>

            {/* Tab 1: Flashlight & Shadow Controls */}
            {activeTab === 'flashlight' && (
              <div className="pt-3.5 space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-center">
                  {/* Bottle Material Quick Selector */}
                  <div className="space-y-1.5">
                    <span className="block text-xs text-slate-300 font-medium">Bottle Surface</span>
                    <div className="flex items-center gap-1 rounded-lg bg-slate-900 p-1">
                      {(['opaque', 'frosted', 'clear'] as const).map((style) => (
                        <button
                          key={style}
                          type="button"
                          onClick={() => onUpdateParams({ bottleStyle: style })}
                          className={`min-h-[36px] flex-1 rounded-md px-2 py-1 text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            params.bottleStyle === style
                              ? 'bg-sky-500 text-slate-950'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          {style}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Beam Spread Slider */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="beam-angle" className="text-slate-300 font-medium">
                        Beam Spread
                      </label>
                      <span className="font-mono-tabular text-sky-300">
                        {params.beamAngleDeg.toFixed(0)}°
                      </span>
                    </div>
                    <input
                      id="beam-angle"
                      type="range"
                      min={14}
                      max={40}
                      step={1}
                      value={params.beamAngleDeg}
                      onChange={(e) =>
                        onUpdateParams({ beamAngleDeg: parseFloat(e.target.value) })
                      }
                      className="lab-slider w-full"
                    />
                  </div>

                  {/* Aim Mode & Power */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onUpdateParams({ flashlightOn: !params.flashlightOn })}
                      className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        params.flashlightOn
                          ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                          : 'border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {params.flashlightOn ? 'Torch On' : 'Torch Off'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateParams({
                          autoAim: !params.autoAim,
                          manualYaw: 0,
                          manualPitch: 0,
                        })
                      }
                      className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        params.autoAim
                          ? 'bg-slate-700 text-white'
                          : 'border border-sky-500/50 bg-sky-500/15 text-sky-300'
                      }`}
                    >
                      {params.autoAim ? 'Auto-Aim' : 'Free Aim'}
                    </button>
                  </div>

                  {/* Manual Aim or Ruler Toggle */}
                  {!params.autoAim ? (
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] text-slate-400 font-mono-tabular">
                          <span>Yaw</span>
                          <span>{yawDeg}°</span>
                        </div>
                        <input
                          type="range"
                          min={-0.75}
                          max={0.75}
                          step={0.02}
                          value={params.manualYaw}
                          onChange={(e) =>
                            onUpdateParams({ manualYaw: parseFloat(e.target.value) })
                          }
                          className="lab-slider w-full"
                          aria-label="Manual Aim Yaw"
                        />
                      </div>
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] text-slate-400 font-mono-tabular">
                          <span>Pitch</span>
                          <span>{pitchDeg}°</span>
                        </div>
                        <input
                          type="range"
                          min={-0.55}
                          max={0.55}
                          step={0.02}
                          value={params.manualPitch}
                          onChange={(e) =>
                            onUpdateParams({ manualPitch: parseFloat(e.target.value) })
                          }
                          className="lab-slider w-full"
                          aria-label="Manual Aim Pitch"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onUpdateParams({ showRuler: !params.showRuler })}
                        className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          params.showRuler
                            ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                            : 'border border-slate-700 bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        <Ruler className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Ruler</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateParams({ showScreen: !params.showScreen })}
                        className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          params.showScreen
                            ? 'bg-slate-700 text-white'
                            : 'border border-slate-700 bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {params.showScreen ? 'Screen On' : 'Screen Off'}
                      </button>
                    </div>
                  )}
                </div>

                {/* Quick Shadow Size & Length Presets */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-xs text-slate-400 mr-1 whitespace-nowrap">
                    Shadow Presets:
                  </span>
                  {SHADOW_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        if (preset.beamAngleDeg) {
                          onUpdateParams({ beamAngleDeg: preset.beamAngleDeg, autoAim: true });
                        }
                        onAnimateLight(preset.pos);
                      }}
                      className="rounded-lg border border-slate-700/80 bg-slate-800/75 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-sky-500/50 hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Tab 2: Water & Refraction Controls */}
            {activeTab === 'optics' && (
              <div className="pt-3.5 space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-center">
                  {/* Water Fill Level */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="water-level" className="text-slate-300 font-medium">
                        Water Level
                      </label>
                      <span className="font-mono-tabular text-sky-300">
                        {Math.round(params.waterLevel * 100)}% ({metrics.waterHeightCm.toFixed(1)} cm)
                      </span>
                    </div>
                    <input
                      id="water-level"
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={params.waterLevel}
                      onChange={(e) =>
                        onUpdateParams({ waterLevel: parseFloat(e.target.value) })
                      }
                      className="lab-slider w-full"
                    />
                  </div>

                  {/* Refractive Index n */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="ior-slider" className="text-slate-300 font-medium">
                        Refractive Index (n)
                      </label>
                      <span className="font-mono-tabular text-sky-300">
                        n = {params.refractiveIndex.toFixed(3)}
                      </span>
                    </div>
                    <input
                      id="ior-slider"
                      type="range"
                      min={1.0}
                      max={1.65}
                      step={0.01}
                      value={params.refractiveIndex}
                      onChange={(e) =>
                        onUpdateParams({ refractiveIndex: parseFloat(e.target.value) })
                      }
                      className="lab-slider w-full"
                    />
                  </div>

                  {/* Liquid Medium Presets */}
                  <div className="space-y-1.5">
                    <span className="block text-xs text-slate-400">Medium Preset</span>
                    <div className="flex items-center gap-1 rounded-lg bg-slate-900 p-1">
                      {MEDIUM_PRESETS.map((m) => {
                        const active = Math.abs(params.refractiveIndex - m.n) < 0.015;
                        return (
                          <button
                            key={m.label}
                            type="button"
                            onClick={() =>
                              onUpdateParams({
                                refractiveIndex: m.n,
                                bottleStyle: 'clear',
                              })
                            }
                            className={`flex-1 rounded-md px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              active
                                ? 'bg-sky-500 text-slate-950'
                                : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Bottle Material Style */}
                  <div className="space-y-1.5">
                    <span className="block text-xs text-slate-400">Bottle Surface</span>
                    <div className="flex items-center gap-1 rounded-lg bg-slate-900 p-1">
                      {(['clear', 'frosted', 'opaque'] as const).map((style) => (
                        <button
                          key={style}
                          type="button"
                          onClick={() => onUpdateParams({ bottleStyle: style })}
                          className={`flex-1 rounded-md px-2 py-1 text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            params.bottleStyle === style
                              ? 'bg-slate-700 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {style}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Live Optics Readout Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-slate-300 font-mono-tabular">
                  <div className="flex flex-wrap items-center gap-3">
                    <span>
                      <span className="text-slate-400">Caustic Focus behind bottle: </span>
                      {Number.isFinite(metrics.causticFocusDistCm)
                        ? `${metrics.causticFocusDistCm.toFixed(1)} cm`
                        : 'Diverging (No Focus)'}
                    </span>
                    <span className="text-slate-600" aria-hidden="true">
                      ·
                    </span>
                    <span>
                      <span className="text-slate-400">Shadow Cone Angle: </span>
                      {metrics.shadowAngularWidthDeg.toFixed(1)}°
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-sans">
                    <span className="inline-flex items-center gap-1.5 text-amber-300">
                      <span className="inline-block h-1.5 w-3 bg-amber-300" />
                      Incident
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-sky-400">
                      <span className="inline-block h-1.5 w-3 bg-sky-400" />
                      Refracted
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-orange-400">
                      <span className="inline-block h-1.5 w-3 bg-orange-400" />
                      Shadow Edge
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 3: Camera & Guided Experiments */}
            {activeTab === 'camera' && (
              <div className="pt-3.5 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-slate-400 mr-1 whitespace-nowrap">
                      Camera Views:
                    </span>
                    {(
                      [
                        { id: 'three-quarter', label: '3/4 Bench' },
                        { id: 'side', label: 'Side Profile' },
                        { id: 'top', label: 'Top-Down Shadow' },
                        { id: 'screen', label: 'Screen View' },
                      ] as Array<{ id: CameraPresetId; label: string }>
                    ).map((cam) => (
                      <button
                        key={cam.id}
                        type="button"
                        onClick={() => onSelectCamera(cam.id)}
                        className="rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-sky-500/50 hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {cam.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => onUpdateParams({ showScreen: !params.showScreen })}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{params.showScreen ? 'Hide Back Screen' : 'Show Back Screen'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {GUIDED_EXPERIMENTS.map((exp) => {
                    const selected = activeExperiment === exp.id;
                    return (
                      <button
                        key={exp.id}
                        type="button"
                        onClick={() => {
                          setActiveExperiment(exp.id);
                          onUpdateParams({ ...exp.patch, autoAim: true, flashlightOn: true });
                          onAnimateLight(exp.pos);
                        }}
                        className={`text-left rounded-lg border p-3 transition-colors cursor-pointer ${
                          selected
                            ? 'border-sky-500/60 bg-sky-500/10'
                            : 'border-slate-800 bg-slate-900/70 hover:border-slate-700'
                        }`}
                      >
                        <div className="text-xs font-semibold text-slate-100">{exp.title}</div>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                          {exp.summary}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
