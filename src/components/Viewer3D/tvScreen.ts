// What is on the television: an advert for the app that drew the room.
// Painted once on a canvas (16:9), so it costs no download and no asset.
import * as THREE from 'three';

let screen: THREE.CanvasTexture | null = null;

export function tvScreenTexture(): THREE.CanvasTexture {
  if (screen) return screen;
  const W = 960, H = 540;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;

  // Evening-blue backdrop with a warm corner, like a title card.
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#10243f');
  bg.addColorStop(0.6, '#1b3f66');
  bg.addColorStop(1, '#2d6a8e');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  const warm = g.createRadialGradient(W * 0.2, H * 0.95, 0, W * 0.2, H * 0.95, W * 0.6);
  warm.addColorStop(0, 'rgba(255,170,90,0.42)');
  warm.addColorStop(1, 'rgba(255,170,90,0)');
  g.fillStyle = warm;
  g.fillRect(0, 0, W, H);

  // A floor plan on the left: the product, in a dozen strokes.
  g.save();
  g.translate(70, 120);
  g.lineJoin = 'miter';
  g.strokeStyle = '#ffffff';
  g.lineWidth = 9;
  g.strokeRect(0, 0, 330, 250);
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(190, 0); g.lineTo(190, 96);         // wall with a doorway under it
  g.moveTo(190, 150); g.lineTo(190, 250);
  g.moveTo(0, 150); g.lineTo(96, 150);
  g.moveTo(150, 150); g.lineTo(190, 150);
  g.stroke();
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(255,255,255,0.75)';
  g.beginPath();
  g.arc(190, 96, 54, Math.PI / 2, Math.PI);    // door swing
  g.moveTo(96, 150); g.arc(96, 150, 54, 0, Math.PI / 2);
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.2)';
  g.fillRect(24, 24, 96, 62);                   // a bed, a sofa, a table
  g.fillRect(222, 170, 84, 52);
  g.beginPath(); g.arc(262, 62, 30, 0, Math.PI * 2); g.fill();
  g.restore();

  // The pitch.
  g.fillStyle = '#ffffff';
  g.textBaseline = 'alphabetic';
  g.font = '800 68px system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  g.fillText('HomeDesigner', 450, 196);
  g.font = '500 36px system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  g.fillStyle = 'rgba(255,255,255,0.9)';
  g.fillText('Draw the plan.', 452, 256);
  g.fillText('Walk through it in 3D.', 452, 302);
  // The address, on a pill.
  const label = 'homedesignerapp.com';
  g.font = '700 34px system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  const tw = g.measureText(label).width;
  const px = 450, py = 344, ph = 62, pw = tw + 52;
  g.fillStyle = '#ffb454';
  g.beginPath();
  g.moveTo(px + ph / 2, py);
  g.arcTo(px + pw, py, px + pw, py + ph, ph / 2);
  g.arcTo(px + pw, py + ph, px, py + ph, ph / 2);
  g.arcTo(px, py + ph, px, py, ph / 2);
  g.arcTo(px, py, px + pw, py, ph / 2);
  g.closePath();
  g.fill();
  g.fillStyle = '#16263c';
  g.fillText(label, px + 26, py + 43);
  // Channel furniture: a small "AD" tag and a free-to-try line.
  g.font = '600 22px system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  g.fillStyle = 'rgba(255,255,255,0.7)';
  g.fillText('Free to try on Android and the web', 452, 452);
  g.strokeStyle = 'rgba(255,255,255,0.6)';
  g.lineWidth = 2;
  g.strokeRect(W - 86, 28, 54, 30);
  g.fillText('AD', W - 76, 51);

  screen = new THREE.CanvasTexture(cv);
  screen.colorSpace = THREE.SRGBColorSpace;
  screen.anisotropy = 8;
  return screen;
}
