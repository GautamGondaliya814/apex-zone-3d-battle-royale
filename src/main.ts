import './style.css';
import { GameEngine, HudSnapshot } from './game/engine';
import { GameUI } from './game/ui';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLDivElement;

let ui: GameUI;

const engine = new GameEngine(canvas, (snap: HudSnapshot) => {
  ui?.render(snap);
});

ui = new GameUI(uiRoot, engine);

// Kick off initial menu render immediately
engine.updateSettings({});
