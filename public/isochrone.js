// A Chronotrains-style travel-time surface.
//
// Instead of colouring one dot per station, every reachable station spreads its travel time over
// the land around it: the time grows with distance from the station, and each point on the map
// keeps the smallest time any station can give it. The result is a smooth warm blanket over the
// network, drawn on a canvas that covers the map.

// Hour bands and their colours, closest first.
export const BANDS = [1, 2, 3, 4, 6, 8, 12, 18, 24, 36];
export const COLORS = [
  '#800026', '#a50f15', '#cb181d', '#ef3b2c', '#fc4e2a',
  '#fd8d3c', '#feb24c', '#fed976', '#ffeda0', '#ffffcc',
];
export const bandIndex = (min) => {
  const i = BANDS.findIndex((h) => min <= h * 60);
  return i === -1 ? COLORS.length - 1 : i;
};
export const bandColor = (min) => COLORS[bandIndex(min)];

const CELL = 4;              // grid resolution in screen pixels
const SPREAD_KM = 55;        // how far a station's time reaches across the land
const SPREAD_MINUTES = 80;   // time added at the far edge of that reach
const ALPHA = 0.78;

const rgb = COLORS.map((hex) => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
]);

// The bands give the colours, but the surface blends between them: a travel time halfway
// between two bands gets a colour halfway between theirs, so there are no hard rings.
function rampColor(minutes) {
  const hours = minutes / 60;
  let i = BANDS.findIndex((h) => hours <= h);
  if (i === -1) return rgb[rgb.length - 1];
  if (i === 0) {
    const f = Math.max(0, Math.min(1, hours / BANDS[0]));
    return mix(rgb[0], rgb[0], f);
  }
  const lo = BANDS[i - 1], hi = BANDS[i];
  return mix(rgb[i - 1], rgb[i], (hours - lo) / (hi - lo));
}

function mix(a, b, f) {
  const g = Math.max(0, Math.min(1, f));
  return [a[0] + (b[0] - a[0]) * g, a[1] + (b[1] - a[1]) * g, a[2] + (b[2] - a[2]) * g];
}

export function createSurface(L, map) {
  const canvas = L.DomUtil.create('canvas', 'iso-surface');
  canvas.style.position = 'absolute';
  canvas.style.pointerEvents = 'none';
  canvas.style.willChange = 'transform';
  map.getPanes().overlayPane.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  // The grid is painted small and stretched back up, which blurs the band edges just enough.
  const grid = document.createElement('canvas');
  const gridCtx = grid.getContext('2d');

  let stations = [], times = null, maxMin = 0, frame = null;

  function draw() {
    frame = null;
    const size = map.getSize();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== size.x * dpr || canvas.height !== size.y * dpr) {
      canvas.width = size.x * dpr;
      canvas.height = size.y * dpr;
      canvas.style.width = `${size.x}px`;
      canvas.style.height = `${size.y}px`;
    }
    // Keep the canvas over the viewport while Leaflet moves the pane underneath it.
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);
    if (!times || !maxMin) return;

    const cols = Math.ceil(size.x / CELL), rows = Math.ceil(size.y / CELL);
    const best = new Float32Array(cols * rows).fill(Infinity);

    // Metres per pixel at this latitude and zoom, so the spread is a real distance on the ground.
    const centre = map.getCenter();
    const mpp = (40075016.686 * Math.cos((centre.lat * Math.PI) / 180)) / Math.pow(2, map.getZoom() + 8);
    const spreadPx = (SPREAD_KM * 1000) / mpp;
    const spread = Math.max(2, spreadPx / CELL); // in grid cells
    const margin = spread + 2;

    for (let i = 0; i < stations.length; i++) {
      const t = times[i];
      if (t < 0 || t > maxMin) continue;
      const s = stations[i];
      if (s[2] === null || s[3] === null) continue;
      const p = map.latLngToContainerPoint([s[3], s[2]]);
      const cx = p.x / CELL, cy = p.y / CELL;
      if (cx < -margin || cy < -margin || cx > cols + margin || cy > rows + margin) continue;
      const x0 = Math.max(0, Math.floor(cx - spread)), x1 = Math.min(cols - 1, Math.ceil(cx + spread));
      const y0 = Math.max(0, Math.floor(cy - spread)), y1 = Math.min(rows - 1, Math.ceil(cy + spread));
      for (let y = y0; y <= y1; y++) {
        const dy = y - cy;
        const row = y * cols;
        for (let x = x0; x <= x1; x++) {
          const dx = x - cx;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d > spread) continue;
          const value = t + (d / spread) * SPREAD_MINUTES;
          if (value < best[row + x]) best[row + x] = value;
        }
      }
    }

    if (grid.width !== cols || grid.height !== rows) { grid.width = cols; grid.height = rows; }
    const image = gridCtx.createImageData(cols, rows);
    const data = image.data;
    for (let i = 0, p = 0; i < best.length; i++, p += 4) {
      const v = best[i];
      if (v > maxMin) continue; // beyond the slider: leave the basemap bare
      const [r, g, b] = rampColor(v);
      data[p] = r; data[p + 1] = g; data[p + 2] = b;
      // Fade the last tenth of the range out, so the edge of the reachable area is soft.
      const edge = Math.min(1, (maxMin - v) / Math.max(30, maxMin * 0.12));
      data[p + 3] = Math.round(ALPHA * 255 * edge);
    }
    gridCtx.putImageData(image, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(grid, 0, 0, cols, rows, 0, 0, cols * CELL, rows * CELL);
  }

  function schedule() {
    if (frame === null) frame = requestAnimationFrame(draw);
  }

  map.on('move zoom moveend zoomend resize', schedule);
  map.on('zoomanim', () => { canvas.style.opacity = '0'; });
  map.on('zoomend', () => { canvas.style.opacity = '1'; });

  return {
    // `stationList` is the shared [code, name, lon, lat] array; `travelTimes` holds minutes or -1.
    update(stationList, travelTimes, maxMinutes) {
      stations = stationList;
      times = travelTimes;
      maxMin = maxMinutes;
      schedule();
    },
    redraw: schedule,
  };
}
