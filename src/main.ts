import './style.css';
import { GameEngine, HudSnapshot } from './game/engine';
import { GameUI } from './game/ui';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLDivElement;

try {
  let ui: GameUI;
  const engine = new GameEngine(canvas, (snap: HudSnapshot) => {
    ui?.render(snap);
  });
  ui = new GameUI(uiRoot, engine);
  engine.updateSettings({});
} catch (err) {
  const msg = err instanceof Error ? err.message : 'Unable to initialize 3D WebGL renderer.';
  uiRoot.innerHTML = `
    <div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#0b0f14;color:#f8fafc;padding:24px;text-align:center;font-family:sans-serif;">
      <div style="max-width:480px;background:#111827;border:1px solid #f59e0b;padding:24px;border-radius:8px;">
        <h2 style="margin:0 0 10px;color:#fbbf24;">APEX ZONE — Graphics Not Supported</h2>
        <p style="font-size:14px;line-height:1.5;color:#cbd5e1;">${msg}</p>
        <p style="font-size:12px;color:#94a3b8;">Recommended: latest Chrome, Edge, Firefox, or Safari with hardware acceleration enabled.</p>
      </div>
    </div>
  `;
}
