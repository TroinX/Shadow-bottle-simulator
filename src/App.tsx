import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SimulationHUD } from './components/SimulationHUD';
import { SimulationParams, computeOpticsMetrics } from './physics/optics';
import { CameraPresetId, OpticsSceneManager } from './scene/OpticsSceneManager';

const DEFAULT_PARAMS: SimulationParams = {
  lightPos: { x: 1.65, y: 1.65, z: 2.35 },
  flashlightOn: true,
  autoAim: true,
  manualYaw: 0,
  manualPitch: 0,
  beamAngleDeg: 28,
  waterLevel: 0.82,
  refractiveIndex: 1.333,
  showRays: true,
  showRuler: true,
  showScreen: true,
  bottleStyle: 'opaque',
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const sceneManagerRef = useRef<OpticsSceneManager | null>(null);

  const [params, setParams] = useState<SimulationParams>(DEFAULT_PARAMS);
  const [dragMode, setDragMode] = useState<'none' | 'body' | 'height'>('none');
  const [dragPlaneMode, setDragPlaneMode] = useState<'xz' | 'y'>('xz');
  const [contextLost, setContextLost] = useState(false);

  // Mount Three.js WebGL scene once in isolated ref container
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const manager = new OpticsSceneManager(container, DEFAULT_PARAMS, {
      onLightPosChange: (pos) => {
        setParams((prev) => ({
          ...prev,
          lightPos: pos,
        }));
      },
      onDragStateChange: (mode) => {
        setDragMode(mode);
      },
      onContextLost: (lost) => {
        setContextLost(lost);
      },
    });

    sceneManagerRef.current = manager;

    return () => {
      manager.dispose();
      sceneManagerRef.current = null;
    };
  }, []);

  const handleUpdateParams = useCallback((patch: Partial<SimulationParams>) => {
    setParams((prev) => {
      const next: SimulationParams = {
        ...prev,
        ...patch,
        lightPos: patch.lightPos ? { ...patch.lightPos } : prev.lightPos,
      };
      sceneManagerRef.current?.applyParams(next);
      return next;
    });
  }, []);

  const handleSetDragPlaneMode = useCallback((mode: 'xz' | 'y') => {
    setDragPlaneMode(mode);
    sceneManagerRef.current?.setDragPlaneMode(mode);
  }, []);

  const handleAnimateLight = useCallback((pos: { x: number; y: number; z: number }) => {
    sceneManagerRef.current?.animateLightTo(pos);
  }, []);

  const handleSelectCamera = useCallback((id: CameraPresetId) => {
    sceneManagerRef.current?.animateCameraPreset(id);
  }, []);

  const handleReset = useCallback(() => {
    const resetState: SimulationParams = {
      ...DEFAULT_PARAMS,
      lightPos: { ...DEFAULT_PARAMS.lightPos },
    };
    setParams(resetState);
    setDragPlaneMode('xz');
    sceneManagerRef.current?.setDragPlaneMode('xz');
    sceneManagerRef.current?.applyParams(resetState);
    sceneManagerRef.current?.animateCameraPreset('three-quarter');
  }, []);

  const metrics = useMemo(() => computeOpticsMetrics(params), [params]);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#090d14]">
      {/* Isolated WebGL Viewport Container */}
      <div
        ref={canvasMountRef}
        className="h-full w-full"
        aria-label="Interactive 3D Flashlight and Water Bottle Refraction Simulation"
      />

      {/* Graceful WebGL Context Loss Fallback */}
      {contextLost && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#090d14]/95 p-6 text-center">
          <div className="max-w-md rounded-xl border border-slate-700 bg-slate-900 p-6">
            <h2 className="font-display text-lg font-semibold text-white">
              3D Graphics Context Paused
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              WebGL rendering was temporarily interrupted by your browser. Reload or restore the
              graphics context to resume the optical simulation.
            </p>
          </div>
        </div>
      )}

      {/* Semantic DOM HUD Overlay */}
      <SimulationHUD
        params={params}
        metrics={metrics}
        dragMode={dragMode}
        dragPlaneMode={dragPlaneMode}
        onSetDragPlaneMode={handleSetDragPlaneMode}
        onUpdateParams={handleUpdateParams}
        onAnimateLight={handleAnimateLight}
        onSelectCamera={handleSelectCamera}
        onReset={handleReset}
      />
    </main>
  );
}
