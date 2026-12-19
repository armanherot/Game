import { useEffect, useRef, useState } from 'react';
import { Hud } from './components/Hud';
import { LoadingScreen } from './components/LoadingScreen';
import { TitleOverlay } from './components/TitleOverlay';
import { sfx } from './game/audio';
import { clearRendererCache, renderKingdom, renderPalaceInterior, screenToPalaceRoom } from './game/renderer';
import { KingdomEngine } from './game/simulation';
import { ActiveDrawer, HudSnapshot } from './game/types';

const LOADING_TIPS = [
  'Tip: Klik warga untuk memberinya pekerjaan seperti merajut, menambang, atau memasak.',
  'Tip: Bangun dua bangunan bersebelahan untuk menggabungkannya secara prosedural.',
  'Tip: Gunakan alat Bongkar (X) untuk merapikan gubuk liar dan jalan tanah warga.',
  'Tip: Harga Pasar Dinamis naik saat permintaan warga atau kafilah meningkat.',
];

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<KingdomEngine | null>(null);
  const [snap, setSnap] = useState<HudSnapshot | null>(null);
  const [drawer, setDrawer] = useState<ActiveDrawer>('none');
  const drawerRef = useRef<ActiveDrawer>('none');
  drawerRef.current = drawer;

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
    const targetSeed = seed || engine.seed;
    setDrawer('none');
    setLoading({ active: true, progress: 8, stage: 'Menyiapkan data dunia & seed...', seed: targetSeed, tip });

    const nextFrame = () => new Promise<void>((res) => requestAnimationFrame(() => res()));
    const pause = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));

    (async () => {
      await nextFrame();
      // Step 1: Load or generate base world state in RAM
      if (mode === 'continue') {
        engine.loadWorld();
      } else {
        engine.initNewWorld(targetSeed, true);
      }
      engine.mode = 'PAUSED';
      setLoading((s) => ({ ...s, progress: 28, seed: engine.seed, stage: 'Memuat peta & bioma awal...' }));
      await pause(120);

      // Step 2: Pre-warm surrounding infinite chunks across frames (mobile-friendly!)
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

      // Step 3: Warm up audio context
      sfx.unlock();
      setLoading((s) => ({ ...s, progress: 74, stage: 'Menyiapkan efek audio & suara...' }));
      await pause(130);

      // Step 4: Pre-render initial frame into canvas memory
      if (canvas) {
        const ctx = canvas.getContext('2d', { alpha: false });
        if (ctx) {
          renderKingdom(ctx, engine, window.innerWidth, window.innerHeight);
        }
      }
      setLoading((s) => ({ ...s, progress: 92, stage: 'Mengaktifkan warga & pasar dinamis...' }));
      await pause(150);

      engine.mode = 'PLAYING';
      // Push a history guard so Android Back button opens Pause instead of closing the app
      window.history.pushState({ takhtaGuard: true }, '');
      engine.emitSnapshot(true);
      setLoading((s) => ({ ...s, progress: 100, stage: 'Siap dimainkan!' }));
      await pause(180);
      setLoading((s) => ({ ...s, active: false }));
    })();
  };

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
    let avgFrameMs = 16.7;
    let rafId = 0;
    let lastTs = performance.now();
    let lastDrawTs = 0;
    const MIN_FRAME_INTERVAL_MS = 15.5; // Caps 90/120Hz phones smoothly at ~60fps to avoid thermal throttling
    const heldKeys = new Set<string>();

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      clearRendererCache();
    };
    resize();
    window.addEventListener('resize', resize);

    // Drag-to-pan vs click detection
    let dragging = false;
    let pointerDown = false;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;

    const onPointerDown = (e: PointerEvent) => {
      if (engine.mode !== 'PLAYING' || e.button !== 0) return;
      pointerDown = true;
      dragging = false;
      startX = e.clientX;
      startY = e.clientY;
      lastX = e.clientX;
      lastY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const world = engine.screenToWorld(e.clientX, e.clientY, w, h);
      engine.hoverTile = { x: Math.floor(world.wx), y: Math.floor(world.wy) };

      if (!pointerDown || engine.mode !== 'PLAYING') return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (!dragging && Math.hypot(e.clientX - startX, e.clientY - startY) > 6) {
        dragging = true;
      }
      if (dragging && engine.viewMode === 'world') {
        const scale = 40 * engine.zoom;
        engine.camX -= dx / scale;
        engine.camY -= dy / scale;
      }
      lastX = e.clientX;
      lastY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!pointerDown) return;
      pointerDown = false;
      if (!dragging && engine.mode === 'PLAYING') {
        const w = window.innerWidth;
        const h = window.innerHeight;
        if (engine.viewMode === 'palace') {
          const room = screenToPalaceRoom(e.clientX, e.clientY, w, h);
          const hit = engine.handlePalaceClick(room.rx, room.ry);
          if (hit) setDrawer('npc');
        } else {
          const world = engine.screenToWorld(e.clientX, e.clientY, w, h);
          let clickedNpc = false;
          if (engine.activeToolMode === 'inspect') {
            clickedNpc = engine.npcs.some((n) => Math.hypot(n.x - world.wx, n.y - world.wy + 0.15) < 0.65);
          }
          engine.handleWorldClick(Math.floor(world.wx), Math.floor(world.wy), world.wx, world.wy);
          if (clickedNpc && engine.selectedNpcId) {
            setDrawer('npc');
          }
        }
      }
      dragging = false;
    };

    const onWheel = (e: WheelEvent) => {
      if (engine.mode !== 'PLAYING' || engine.viewMode === 'palace') return;
      e.preventDefault();
      const factor = e.deltaY > 0 ? 0.9 : 1.1;
      engine.zoom = Math.max(0.58, Math.min(2.15, engine.zoom * factor));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      const k = e.key.toLowerCase();
      if (engine.mode === 'TITLE_MENU' && (k === 'enter' || k === ' ')) {
        e.preventDefault();
        engine.startFromTitle();
        return;
      }
      if (k === 'escape') {
        e.preventDefault();
        if (drawerRef.current !== 'none') {
          setDrawer('none');
        } else if (engine.viewMode === 'palace') {
          engine.exitPalace();
        } else if (engine.mode === 'PLAYING' || engine.mode === 'PAUSED') {
          engine.togglePause();
        }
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
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      heldKeys.delete(e.key.toLowerCase());
    };

    const onBlur = () => {
      heldKeys.clear();
      pointerDown = false;
      dragging = false;
    };

    const onPopState = () => {
      if (engine.mode === 'TITLE_MENU') return;
      if (drawerRef.current !== 'none') {
        setDrawer('none');
      } else if (engine.viewMode === 'palace') {
        engine.exitPalace();
      } else if (engine.mode === 'PLAYING') {
        engine.togglePause();
      } else if (engine.mode === 'PAUSED') {
        engine.togglePause();
      }
      window.history.pushState({ takhtaGuard: true }, '');
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        heldKeys.clear();
        pointerDown = false;
        dragging = false;
        sfx.suspend();
      } else {
        lastTs = performance.now();
        if (!sfx.isMuted()) sfx.unlock();
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('popstate', onPopState);
    document.addEventListener('visibilitychange', onVisibilityChange);

    const frame = (ts: number) => {
      rafId = requestAnimationFrame(frame);
      if (document.hidden) return;
      // Frame pacing lock: prevent 90/120Hz displays from overdriving GPU & throttling
      if (ts - lastDrawTs < MIN_FRAME_INTERVAL_MS) return;
      const rawDt = Math.max(0, (ts - lastTs) / 1000);
      const frameMs = ts - lastDrawTs;
      lastDrawTs = ts;
      lastTs = ts;
      const dt = Math.min(rawDt, 0.05);

      // Adaptive quality scaler: gracefully downgrade DPR & shadows if sustained slow frames occur
      if (frameMs > 0 && frameMs < 120) {
        avgFrameMs = avgFrameMs * 0.92 + frameMs * 0.08;
        if (avgFrameMs > 28 && dprCap > 1) {
          dprCap = 1;
          lowQuality = true;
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
      if (engine.viewMode === 'palace') {
        renderPalaceInterior(ctx, engine, window.innerWidth, window.innerHeight);
      } else {
        renderKingdom(ctx, engine, window.innerWidth, window.innerHeight, lowQuality);
      }
    };
    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('popstate', onPopState);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      engine.resetTransientBuffers();
      clearRendererCache();
      sfx.suspend();
    };
  }, []);

  const engine = engineRef.current;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#26536b]">
      {/* Isolated 60fps Game Canvas */}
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
