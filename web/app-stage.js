import { createStage, FRAMES } from './stage.js';
// The sign-in screens reuse the car, turning slowly.
export async function mount(canvas) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const f = { ...FRAMES.hero, d: 8.6, y: 0, my: 0, md: 1.6 };
  const s = await createStage(canvas, { frame: f });
  if (calm) return s.snap(), s;
  s.play(); let az = 38;
  const id = setInterval(() => { if (!canvas.isConnected) { clearInterval(id); s.pause(); return; } az += .55; s.to({ ...f, az }, f, 0); }, 50);
  return s;
}
