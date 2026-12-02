import { useMemo } from 'react';

/**
 * A dependency-free OpenStreetMap view. It projects latitude/longitude onto a
 * fixed SVG canvas and paints the surrounding 256px raster tiles, so we get a
 * real map with every participant marked without an API key or a map SDK.
 */

const TILE = 256;
const WIDTH = 640;
const HEIGHT = 280;

const DEFAULT_STYLES = {
  restaurant: { color: '#B8862B', label: 'Restaurant' },
  courier: { color: '#2563EB', label: 'Courier' },
  customer: { color: '#15803D', label: 'You' },
};

function project(latitude, longitude) {
  const lat = Math.max(-85.05112878, Math.min(85.05112878, Number(latitude)));
  const lng = Number(longitude);
  const sin = Math.sin((lat * Math.PI) / 180);
  return {
    x: (lng + 180) / 360,
    y: 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI),
  };
}

function chooseZoom(points) {
  if (points.length < 2) return 14;
  for (let zoom = 16; zoom >= 8; zoom -= 1) {
    const world = TILE * 2 ** zoom;
    const xs = points.map((point) => project(point.latitude, point.longitude).x * world);
    const ys = points.map((point) => project(point.latitude, point.longitude).y * world);
    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanY = Math.max(...ys) - Math.min(...ys);
    if (spanX <= WIDTH * 0.62 && spanY <= HEIGHT * 0.55) return zoom;
  }
  return 8;
}

export default function LiveMap({ points = [], height = 260, caption = '' }) {
  const validPoints = useMemo(
    () =>
      points
        .map((point) => ({
          ...point,
          latitude: Number(point.latitude),
          longitude: Number(point.longitude),
        }))
        .filter(
          (point) =>
            Number.isFinite(point.latitude) &&
            Number.isFinite(point.longitude) &&
            Math.abs(point.latitude) <= 90 &&
            Math.abs(point.longitude) <= 180
        ),
    [points]
  );

  const layout = useMemo(() => {
    if (!validPoints.length) return null;

    const zoom = chooseZoom(validPoints);
    const world = TILE * 2 ** zoom;
    const projected = validPoints.map((point) => {
      const raw = project(point.latitude, point.longitude);
      return { ...point, px: raw.x * world, py: raw.y * world };
    });

    const minX = Math.min(...projected.map((point) => point.px));
    const maxX = Math.max(...projected.map((point) => point.px));
    const minY = Math.min(...projected.map((point) => point.py));
    const maxY = Math.max(...projected.map((point) => point.py));

    const offsetX = (minX + maxX) / 2 - WIDTH / 2;
    const offsetY = (minY + maxY) / 2 - HEIGHT / 2;

    const tiles = [];
    const firstTileX = Math.floor(offsetX / TILE);
    const lastTileX = Math.floor((offsetX + WIDTH) / TILE);
    const firstTileY = Math.floor(offsetY / TILE);
    const lastTileY = Math.floor((offsetY + HEIGHT) / TILE);
    const tileCount = 2 ** zoom;

    for (let x = firstTileX; x <= lastTileX; x += 1) {
      for (let y = firstTileY; y <= lastTileY; y += 1) {
        if (y < 0 || y >= tileCount) continue;
        const wrappedX = ((x % tileCount) + tileCount) % tileCount;
        tiles.push({
          key: `${zoom}-${x}-${y}`,
          url: `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${y}.png`,
          x: x * TILE - offsetX,
          y: y * TILE - offsetY,
        });
      }
    }

    const markers = projected.map((point, index) => ({
      key: `${point.kind || 'point'}-${index}`,
      x: point.px - offsetX,
      y: point.py - offsetY,
      kind: point.kind || 'courier',
      label: point.label || DEFAULT_STYLES[point.kind]?.label || 'Location',
      updatedAt: point.updatedAt || null,
    }));

    return { zoom, tiles, markers };
  }, [validPoints]);

  if (!layout) return null;

  return (
    <div className="live-map" style={{ '--live-map-height': `${height}px` }}>
      <svg
        className="live-map-canvas"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="xMidYMid slice"
        role="img"
        aria-label="Live delivery map"
      >
        <rect width={WIDTH} height={HEIGHT} fill="#E8E2D6" />
        {layout.tiles.map((tile) => (
          <image
            key={tile.key}
            href={tile.url}
            x={tile.x}
            y={tile.y}
            width={TILE}
            height={TILE}
            preserveAspectRatio="none"
          />
        ))}
        {layout.markers.map((marker) => {
          const style = DEFAULT_STYLES[marker.kind] || DEFAULT_STYLES.courier;
          return (
            <g key={marker.key} transform={`translate(${marker.x} ${marker.y})`}>
              <circle r="11" fill={style.color} opacity="0.18" />
              <circle r="5.5" fill={style.color} stroke="#FFFFFF" strokeWidth="2">
                <title>{marker.label}</title>
              </circle>
            </g>
          );
        })}
      </svg>
      <div className="live-map-legend">
        {Object.entries(DEFAULT_STYLES).map(([kind, style]) => {
          const present = layout.markers.some((marker) => marker.kind === kind);
          if (!present) return null;
          return (
            <span className="live-map-legend-item" key={kind}>
              <span className="live-map-dot" style={{ background: style.color }} />
              {style.label}
            </span>
          );
        })}
      </div>
      {caption && <div className="live-map-caption">{caption}</div>}
      <a
        className="live-map-attribution"
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noreferrer"
      >
        © OpenStreetMap
      </a>
    </div>
  );
}
