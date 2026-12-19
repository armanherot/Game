import { useEffect, useRef, useState } from 'react';
import { Hud } from './components/Hud';
import { LoadingScreen } from './components/LoadingScreen';
import { TitleOverlay } from './components/TitleOverlay';
import { sfx } from './game/audio';
import { clearRendererCache, renderKingdom, renderPalaceInterior, screenToPalaceRoom } from './game/renderer';
import { KingdomEngine } from './game/simulation';
import { ActiveDrawer, HudSnapshot, TILE_PX } from './game/types';

const LOADING_TIPS = [
  'Tip: Ketuk warga untuk memberinya pekerjaan seperti merajut, menambang, atau memasak.',
  'Tip: Bangun dua bangunan bersebelahan untuk menggabungkannya secara prosedural.',
  'Tip: Gunakan alat Bongkar (X) untuk merapikan gubuk liar dan jalan tanah warga.',
  'Tip: Cubit layar dengan dua jari untuk memperbesar atau memperkecil peta.',
  'Tip: Harga Pasar Dinamis naik saat permintaan warga atau kafilah meningkat.',
];

function getViewportSize(): { w: number; h: number } {
  const vv = window.visualViewport;
  return {
    w: Math.max(1, Math.round(vv?.width || window.innerWidth)),
    h: Math.max(1, Math.round(vv?.height || window.innerHeight)),
  };
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<KingdomEngine | null>(null);
  const lowQualityRef = useRef(false);
  const historyGuardedRef = useRef(false);
  const runStagedLoadRef = useRef<(mode: 'new' | 'continue', seed?: string) => void>(() => {});
  const [snap, setSnap] = useState<HudSnapshot | null>(null);
  const [drawer, setDrawer] = useState<ActiveDrawer>('none');
  const drawerRef = useRef<ActiveDrawer>('none');
  drawerRef.current = drawer;
  const [uiHidden, setUiHidden] = useState(false);
  const uiHiddenRef = useRef(false);
  uiHiddenRef.current = uiHidden;

  const [loading, setLoading] = useState<{
    active: boolean;
    progress: number;
    stage: string;
    seed: string;
    tip: string;
  }>({
    active: false,
    progress: 0,
    stage: 'Menyiapkan dunia...',
    seed: '',
    tip: LOADING_TIPS[0],
  });

  const runStagedLoad = (mode: 'new' | 'continue', seed?: string) => {
    const engine = engineRef.current;
    const canvas = canvasRef.current;
    if (!engine) return;
    const tip = LOADING_TIPS[Math.floor(Math.random() * LOADING_TIPS.length)];
    const targetSeed = (seed || engine.seed).trim().toUpperCase().slice(0, 18) || engine.seed;
    setDrawer('none');
    setLoading({ active: true, progress: 8, stage: 'Menyiapkan data dunia & seed...', seed: targetSeed, tip });

    const nextFrame = () => new Promise<void>((res) => requestAnimationFrame(() => res()));
    const pause = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));

    (async () => {
      try {
        await nextFrame();
        // Step 1: Load or generate base world state in RAM
        if (mode === 'continue') {
          const ok = engine.loadWorld();
          if (!ok) {
            engine.initNewWorld(targetSeed, true);
          }
        } else {
          engine.initNewWorld(targetSeed, true);
        }
        engine.mode = 'PAUSED';
        setLoading((s) => ({ ...s, progress: 28, seed: engine.seed, stage: 'Memuat peta & bioma awal...' }));
        await pause(100);

        // Step 2: Pre-warm surrounding infinite chunks across frames (mobile-friendly)
        const chunkCoords: Array<[number, number]> = [];
        for (let cx = -2; cx <= 2; cx++) {
          for (let cy = -2; cy <= 2; cy++) {
            chunkCoords.push([cx, cy]);
          }
        }
        for (let i = 0; i < chunkCoords.length; i++) {
          const [cx, cy] = chunkCoords[i];
          engine.warmChunkSlice(cx, cy);
          if (i % 4 === 0) {
            const pct = 28 + Math.round(((i + 1) / chunkCoords.length) * 34);
            setLoading((s) => ({ ...s, progress: pct, stage: 'Menyusun medan & sumber daya...' }));
            await nextFrame();
          }
        }

        // Step 3: Warm up audio context safely
        sfx.unlock();
        setLoading((s) => ({ ...s, progress: 74, stage: 'Menyiapkan efek audio & suara...' }));
        await pause(100);

        // Step 4: Pre-render initial frame into canvas memory
        if (canvas) {
          const ctx = canvas.getContext('2d', { alpha: false });
          if (ctx) {
            const { w, h } = getViewportSize();
            renderKingdom(ctx, engine, w, h, lowQualityRef.current);
          }
        }
        setLoading((s) => ({ ...s, progress: 92, stage: 'Mengaktifkan warga & pasar dinamis...' }));
        await pause(120);

        engine.mode = 'PLAYING';
        // Push one history guard so browser/Android Back opens Pause instead of closing the app
        if (!historyGuardedRef.current) {
          try {
            window.history.pushState({ takhtaGuard: true }, '');
            historyGuardedRef.current = true;
          } catch {
            // Ignore restricted WebView history errors
          }
        }
        engine.emitSnapshot(true);
        setLoading((s) => ({ ...s, progress: 100, stage: 'Siap dimainkan!' }));
        await pause(140);
      } catch {
        engine.mode = 'PLAYING';
        engine.emitSnapshot(true);
      } finally {
        setLoading((s) => ({ ...s, active: false }));
      }
    })();
  };

  runStagedLoadRef.current = runStagedLoad;

  useEffect(() => {
    const engine = new KingdomEngine((nextSnap) => {
      setSnap(nextSnap);
    });
    engineRef.current = engine;
    setSnap(engine.getSnapshot());

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const isMobile =
      typeof window.matchMedia === 'function' &&
      (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768);
    let dprCap = isMobile ? 1.5 : 2;
    let lowQuality = isMobile;
    lowQualityRef.current = lowQuality;
    let avgFrameMs = 16.7;
    let rafId = 0;
    let orientTimer: ReturnType<typeof setTimeout> | null = null;
    let lastTs = performance.now();
    let lastDrawTs = 0;
    const MIN_FRAME_INTERVAL_MS = 15.5; // Smoothly caps 90/120Hz phones at ~60fps to prevent throttling
    const heldKeys = new Set<string>();

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
      const { w, h } = getViewportSize();
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      clearRendererCache();
    };
    resize();

    const onOrientationChange = () => {
      if (orientTimer) clearTimeout(orientTimer);
      orientTimer = setTimeout(resize, 160);
    };

    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', onOrientationChange);
    window.visualViewport?.addEventListener('resize', resize);

    // Multi-touch pointer tracker (supports tap, 1-finger drag pan, and 2-finger pinch zoom)
    const activePointers = new Map<number, { x: number; y: number }>();
    let dragging = false;
    let pinching = false;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;
    let lastPinchDist = 0;
    let lastPinchMidX = 0;
    let lastPinchMidY = 0;

    const getPinchMetrics = () => {
      const pts = Array.from(activePointers.values());
      const dx = pts[1].x - pts[0].x;
      const dy = pts[1].y - pts[0].y;
      return {
        dist: Math.max(1, Math.hypot(dx, dy)),
        midX: (pts[0].x + pts[1].x) * 0.5,
        midY: (pts[0].y + pts[1].y) * 0.5,
      };
    };

    const resetPointers = () => {
      activePointers.clear();
      dragging = false;
      pinching = false;
      lastPinchDist = 0;
    };

    const onPointerDown = (e: PointerEvent) => {
      sfx.unlock();
      if (engine.mode !== 'PLAYING') return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors on older WebViews
      }
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePointers.size === 1) {
        dragging = false;
        pinching = false;
        startX = e.clientX;
        startY = e.clientY;
        lastX = e.clientX;
        lastY = e.clientY;
      } else if (activePointers.size === 2) {
        pinching = true;
        dragging = true;
        const m = getPinchMetrics();
        lastPinchDist = m.dist;
        lastPinchMidX = m.midX;
        lastPinchMidY = m.midY;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const { w, h } = getViewportSize();
      const world = engine.screenToWorld(e.clientX, e.clientY, w, h);
      engine.hoverTile = { x: Math.floor(world.wx), y: Math.floor(world.wy) };

      if (!activePointers.has(e.pointerId) || engine.mode !== 'PLAYING') return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePointers.size >= 2 && engine.viewMode === 'world') {
        pinching = true;
        dragging = true;
        const m = getPinchMetrics();
        if (lastPinchDist > 0) {
          const prevScale = TILE_PX * engine.zoom;
          const midWorldX = (m.midX - w / 2) / prevScale + engine.camX;
          const midWorldY = (m.midY - h / 2) / prevScale + engine.camY;

          const ratio = m.dist / lastPinchDist;
          engine.zoom = Math.max(0.58, Math.min(2.15, engine.zoom * ratio));

          const nextScale = TILE_PX * engine.zoom;
          // Anchor pinch point and allow simultaneous two-finger pan
          engine.camX = midWorldX - (m.midX - w / 2) / nextScale - (m.midX - lastPinchMidX) / nextScale;
          engine.camY = midWorldY - (m.midY - h / 2) / nextScale - (m.midY - lastPinchMidY) / nextScale;
        }
        lastPinchDist = m.dist;
        lastPinchMidX = m.midX;
        lastPinchMidY = m.midY;
        return;
      }

      if (activePointers.size === 1 && !pinching) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        if (!dragging && Math.hypot(e.clientX - startX, e.clientY - startY) > 7) {
          dragging = true;
        }
        if (dragging && engine.viewMode === 'world') {
          const scale = TILE_PX * engine.zoom;
          engine.camX -= dx / scale;
          engine.camY -= dy / scale;
        }
        lastX = e.clientX;
        lastY = e.clientY;
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!activePointers.has(e.pointerId)) return;
      const wasOnlyPointer = activePointers.size === 1;
      activePointers.delete(e.pointerId);

      if (activePointers.size === 0) {
        if (wasOnlyPointer && !dragging && !pinching && engine.mode === 'PLAYING') {
          const { w, h } = getViewportSize();
          if (engine.viewMode === 'palace') {
            const room = screenToPalaceRoom(e.clientX, e.clientY, w, h);
            const hit = engine.handlePalaceClick(room.rx, room.ry);
            if (hit) setDrawer('npc');
          } else {
            const world = engine.screenToWorld(e.clientX, e.clientY, w, h);
            let clickedNpc = false;
            if (engine.activeToolMode === 'inspect') {
              clickedNpc = engine.npcs.some((n) => Math.hypot(n.x - world.wx, n.y - world.wy + 0.15) < 0.7);
            }
            engine.handleWorldClick(Math.floor(world.wx), Math.floor(world.wy), world.wx, world.wy);
            if (clickedNpc && engine.selectedNpcId) {
              setDrawer('npc');
            }
          }
        }
        dragging = false;
        pinching = false;
        lastPinchDist = 0;
      } else if (activePointers.size === 1) {
        const remaining = Array.from(activePointers.values())[0];
        lastX = remaining.x;
        lastY = remaining.y;
        lastPinchDist = 0;
        // Keep pinching=true until all fingers lift so releasing 2nd finger won't accidentally build
      }
    };

    const onPointerCancel = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size === 0) {
        dragging = false;
        pinching = false;
        lastPinchDist = 0;
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (engine.mode !== 'PLAYING' || engine.viewMode === 'palace') return;
      e.preventDefault();
      const factor = e.deltaY > 0 ? 0.9 : 1.1;
      engine.zoom = Math.max(0.58, Math.min(2.15, engine.zoom * factor));
    };

    const handleBackPress = () => {
      if (engine.mode === 'TITLE_MENU') return;
      if (uiHiddenRef.current) {
        setUiHidden(false);
      } else if (drawerRef.current !== 'none') {
        setDrawer('none');
      } else if (engine.viewMode === 'palace') {
        engine.exitPalace();
      } else if (engine.mode === 'PLAYING' || engine.mode === 'PAUSED') {
        engine.togglePause();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      const k = e.key.toLowerCase();
      if (engine.mode === 'TITLE_MENU' && (k === 'enter' || k === ' ')) {
        e.preventDefault();
        runStagedLoadRef.current('new', engine.seed);
        return;
      }
      if (k === 'escape') {
        e.preventDefault();
        handleBackPress();
        return;
      }
      heldKeys.add(k);

      if (engine.mode === 'PLAYING') {
        if (k === '1') engine.setToolMode('inspect');
        else if (k === '2' && engine.tools[0]) engine.setToolMode(engine.tools[0].kind, engine.tools[0].id);
        else if (k === '3' && engine.tools[1]) engine.setToolMode(engine.tools[1].kind, engine.tools[1].id);
        else if (k === '4' && engine.tools[2]) engine.setToolMode(engine.tools[2].kind, engine.tools[2].id);
        else if (k === 'r') engine.rotateBuild();
        else if (k === 'x') engine.setToolMode('demolish');
        else if (k === 'm') setDrawer((d) => (d === 'market' ? 'none' : 'market'));
        else if (k === 'c') engine.centerCamera();
        else if (k === 'h') setUiHidden((v) => !v);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      heldKeys.delete(e.key.toLowerCase());
    };

    const onBlur = () => {
      heldKeys.clear();
      resetPointers();
    };

    const onPopState = () => {
      if (engine.mode === 'TITLE_MENU') return;
      handleBackPress();
      try {
        window.history.pushState({ takhtaGuard: true }, '');
      } catch {
        // Ignore restricted WebView history errors
      }
    };

    const onNativeBack = () => {
      handleBackPress();
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        heldKeys.clear();
        resetPointers();
        if (engine.mode === 'PLAYING' || engine.mode === 'PAUSED') {
          engine.saveWorld(true);
        }
        sfx.suspend();
      } else {
        lastTs = performance.now();
        lastDrawTs = 0;
        if (!sfx.isMuted()) sfx.unlock();
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('popstate', onPopState);
    window.addEventListener('takhta:back', onNativeBack);
    document.addEventListener('visibilitychange', onVisibilityChange);

    const frame = (ts: number) => {
      rafId = requestAnimationFrame(frame);
      if (document.hidden) return;
      // Frame pacing lock: prevent 90/120Hz displays from overdriving GPU & throttling
      if (lastDrawTs > 0 && ts - lastDrawTs < MIN_FRAME_INTERVAL_MS) return;
      const rawDt = Math.max(0, (ts - lastTs) / 1000);
      const frameMs = lastDrawTs > 0 ? ts - lastDrawTs : 16.7;
      lastDrawTs = ts;
      lastTs = ts;
      const dt = Math.min(rawDt, 0.05);

      // Adaptive quality scaler: gracefully downgrade DPR & shadows if sustained slow frames occur
      if (frameMs > 0 && frameMs < 120) {
        avgFrameMs = avgFrameMs * 0.92 + frameMs * 0.08;
        if (avgFrameMs > 28 && dprCap > 1) {
          dprCap = 1;
          lowQuality = true;
          lowQualityRef.current = true;
          resize();
        }
      }

      // Continuous WASD / arrow camera pan (world mode only)
      if (engine.mode === 'PLAYING' && engine.viewMode === 'world') {
        const panSpeed = 9.5 / Math.max(0.7, engine.zoom);
        if (heldKeys.has('w') || heldKeys.has('arrowup')) engine.camY -= panSpeed * dt;
        if (heldKeys.has('s') || heldKeys.has('arrowdown')) engine.camY += panSpeed * dt;
        if (heldKeys.has('a') || heldKeys.has('arrowleft')) engine.camX -= panSpeed * dt;
        if (heldKeys.has('d') || heldKeys.has('arrowright')) engine.camX += panSpeed * dt;
      }

      engine.update(dt);
      const { w, h } = getViewportSize();
      if (engine.viewMode === 'palace') {
        renderPalaceInterior(ctx, engine, w, h);
      } else {
        renderKingdom(ctx, engine, w, h, lowQuality);
      }
    };
    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      if (orientTimer) clearTimeout(orientTimer);
      window.removeEventListener('resize', resize);
      window.removeEventListener('orientationchange', onOrientationChange);
      window.visualViewport?.removeEventListener('resize', resize);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('takhta:back', onNativeBack);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      engine.resetTransientBuffers();
      clearRendererCache();
      sfx.suspend();
    };
  }, []);

  const engine = engineRef.current;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#26536b]">
      {/* Isolated 60fps GPU-accelerated Game Canvas */}
      <canvas ref={canvasRef} className="block w-full h-full cursor-pointer touch-none gpu-canvas" />

      {snap && engine && snap.mode === 'TITLE_MENU' && !loading.active && (
        <TitleOverlay
          initialSeed={snap.seed}
          hasSavedWorld={snap.hasSavedWorld}
          onStart={(seed) => runStagedLoad('new', seed)}
          onContinue={() => runStagedLoad('continue')}
        />
      )}

      {snap && engine && snap.mode !== 'TITLE_MENU' && !loading.active && (
        <Hud
          snap={snap}
          engine={engine}
          drawer={drawer}
          setDrawer={setDrawer}
          uiHidden={uiHidden}
          onToggleUiHidden={() => setUiHidden((v) => !v)}
          onNewWorld={(seed) => runStagedLoad('new', seed)}
        />
      )}

      {loading.active && (
        <LoadingScreen
          progress={loading.progress}
          stageText={loading.stage}
          tipText={loading.tip}
          seed={loading.seed}
        />
      )}
    </div>
  );
}
