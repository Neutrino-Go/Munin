const particles = Array.from({ length: 26 }, (_, index) => ({
 phase: (index * .6180339887 + .159) % 1,
 radius: .85 + (index * 11 % 9) / 9
}));

export function composerParticleSpeed(level, accelerated) {
 return (18 + 12 * level) * (accelerated ? 1.5 : 1);
}

function createLane(width, height, phase) {
 const points = [];
 const segments = Math.ceil(width / 3);
 let length = 0;
 for (let index = 0; index <= segments; index++) {
  const x = index * width / segments;
  const y = height / 2 + Math.sin(x / 76 * Math.PI * 2 + phase) * height * .27;
  const previous = points.at(-1);
  if (previous) length += Math.hypot(x - previous.x, y - previous.y);
  points.push({ x, y, length });
 }
 return { points, length };
}

function pointAtDistance({ points, length }, distance) {
 const position = distance % length;
 let low = 0, high = points.length - 1;
 while (high - low > 1) {
  const middle = (low + high) >> 1;
  if (points[middle].length <= position) low = middle;
  else high = middle;
 }
 const start = points[low], end = points[high];
 const part = (position - start.length) / (end.length - start.length);
 return { x: start.x + (end.x - start.x) * part, y: start.y + (end.y - start.y) * part };
}

export function mountComposerParticles(layer) {
 const tracks = [...layer.querySelectorAll('.composer-model-rail')].flatMap(rail => {
  const canvas = rail.querySelector('canvas'), context = canvas.getContext('2d');
  return context ? [{ canvas, context, input: rail.querySelector('input'), distance: 0, width: 0, height: 0 }] : [];
 });
 if (!tracks.length) return;
 const motion = matchMedia('(prefers-reduced-motion: reduce)');
 let animationFrame, previous;

 function draw(track, elapsed) {
  const { canvas, context, input, width, height } = track;
  if (!width || !height) return;
  const scale = devicePixelRatio || 1;
  const pixelWidth = Math.round(width * scale), pixelHeight = Math.round(height * scale);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
   canvas.width = pixelWidth;
   canvas.height = pixelHeight;
  }
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.clearRect(0, 0, width, height);
  const level = input.valueAsNumber;
  const span = width;
  if (track.span !== span || track.laneHeight !== height) {
   track.span = span;
   track.laneHeight = height;
   track.lanes = [createLane(span, height, 0), createLane(span, height, Math.PI)];
  }
  track.distance += elapsed * composerParticleSpeed(level, layer.hasAttribute('data-accelerated'));
  particles.forEach((particle, index) => {
   const lane = track.lanes[index % 2];
   const { x, y } = pointAtDistance(lane, particle.phase * lane.length + track.distance);
   const edge = Math.min(1, x / 4, (span - x) / 4);
   context.globalAlpha = edge * (.58 + particle.phase * .39);
   context.fillStyle = index % 2 ? '#e1eeff' : '#fff';
   context.beginPath();
   context.arc(x, y, particle.radius, 0, Math.PI * 2);
   context.fill();
  });
 }

 function animate(now) {
  const elapsed = previous === undefined ? 0 : Math.min(.045, (now - previous) / 1000);
  previous = now;
  for (const track of tracks) draw(track, elapsed);
  animationFrame = requestAnimationFrame(animate);
 }
 function refreshMotion() {
  cancelAnimationFrame(animationFrame);
  previous = undefined;
  if (motion.matches) for (const track of tracks) draw(track, 0);
  else animationFrame = requestAnimationFrame(animate);
 }
 const resize = new ResizeObserver(entries => {
  for (const { target, contentRect } of entries) {
   const track = tracks.find(item => item.canvas === target);
   track.width = contentRect.width;
   track.height = contentRect.height;
   draw(track, 0);
  }
 });
 function refreshStatic() {
  if (motion.matches) for (const track of tracks) draw(track, 0);
 }
 for (const track of tracks) resize.observe(track.canvas);
 layer.addEventListener('input', refreshStatic);
 motion.addEventListener('change', refreshMotion);
 refreshMotion();
 return () => {
  cancelAnimationFrame(animationFrame);
  resize.disconnect();
  motion.removeEventListener('change', refreshMotion);
  layer.removeEventListener('input', refreshStatic);
 };
}
