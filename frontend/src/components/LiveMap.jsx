import { useCallback, useMemo, useRef, useState } from 'react';

/**
 * A dependency-free OpenStreetMap view. It projects latitude/longitude onto a
 * fixed SVG canvas and paints the surrounding 256px raster tiles, so we get a
 * real map with every participant marked without an API key or a map SDK.
 *
 * The map is interactive: zoom buttons, double-click zoom, drag to pan and a
 * "centre on courier" button. When the rider moves, the view follows them while
 * the customer has not panned away, and their marker pulses so movement is
 * obvious even before the next poll lands.
 */

const TILE = 256;
const WIDTH = 640;
const HEIGHT = 280;
const MIN_ZOOM = 4;
const MAX_ZOOM = 19;

const DEFAULT_STYLES = {
  restaurant: { color: '#B8862B', label: 'Restaurant' },
  courier: { color: '#2563EB', label: 'Courier' },
  customer: { color: '#15803D', label: 'You' },
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function project(latitude, longitude) {
  const lat = clamp(Number(latitude), -85.05112878, 85.05112878);
  const lng = Number(longitude);
  const sin = Math.sin((lat * Math.PI) / 180);
  return {
    x: (lng + 180) / 360,
    y: 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI),
  };
}

function unproject(x, y) {
  const lng = x * 360 - 180;
  const n = Math.PI - 2 * Math.PI * y;
  const lat = (180 / Math.PI) * Math.atan(Math.sinh(n));
  return { latitude: lat, longitude: lng };
}

function chooseZoom(points) {
  if (points.length < 2) return 15;
  for (let zoom = 17; zoom >= 8; zoom -= 1) {
    const world = TILE * 2 ** zoom;
    const xs = points.map((point) => project(point.latitude, point.longitude).x * world);
    const ys = points.map((point) => project(point.latitude, point.longitude).y * world);
    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanY = Math.max(...ys) - Math.min(...ys);
    if (spanX <= WIDTH * 0.62 && spanY <= HEIGHT * 0.55) return zoom;
  }
  return 8;
}

function midpoint(points) {
  const latitudes = points.map((point) => Number(point.latitude));
  const longitudes = points.map((point) => Number(point.longitude));
  return {
    latitude: (Math.min(...latitudes) + Math.max(...latitudes)) / 2,
    longitude: (Math.min(...longitudes) + Math.max(...longitudes)) / 2,
  };
}

export default function LiveMap({ points = [], height = 260, caption = '' }) {
  const [zoom, setZoom] = useState(null);
  const [manualCenter, setManualCenter] = useState(null);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef(null);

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

  const courierPoint = useMemo(
    () => validPoints.find((point) => point.kind === 'courier') || null,
    [validPoints]
  );

  const autoZoom = useMemo(
    () => (validPoints.length ? chooseZoom(validPoints) : 15),
    [validPoints]
  );

  const layout = useMemo(() => {
    if (!validPoints.length) return null;

    const effectiveZoom = clamp(zoom ?? autoZoom, MIN_ZOOM, MAX_ZOOM);
    const world = TILE * 2 ** effectiveZoom;

    // Centre on the courier once the customer interacts with zoom, so the
    // rider stays in frame as they move. A manual pan overrides both.
    const autoCenter =
      courierPoint && (zoom !== null || effectiveZoom > autoZoom)
        ? { latitude: courierPoint.latitude, longitude: courierPoint.longitude }
        : midpoint(validPoints);
    const center = manualCenter || autoCenter;
    const centerProjected = project(center.latitude, center.longitude);
    const offsetX = centerProjected.x * world - WIDTH / 2;
    const offsetY = centerProjected.y * world - HEIGHT / 2;

    const projected = validPoints.map((point) => {
      const raw = project(point.latitude, point.longitude);
      return { ...point, px: raw.x * world, py: raw.y * world };
    });

    const tiles = [];
    const firstTileX = Math.floor(offsetX / TILE);
    const lastTileX = Math.floor((offsetX + WIDTH) / TILE);
    const firstTileY = Math.floor(offsetY / TILE);
    const lastTileY = Math.floor((offsetY + HEIGHT) / TILE);
    const tileCount = 2 ** effectiveZoom;

    for (let x = firstTileX; x <= lastTileX; x += 1) {
      for (let y = firstTileY; y <= lastTileY; y += 1) {
        if (y < 0 || y >= tileCount) continue;
        const wrappedX = ((x % tileCount) + tileCount) % tileCount;
        tiles.push({
          key: `${effectiveZoom}-${x}-${y}`,
          url: `https://tile.openstreetmap.org/${effectiveZoom}/${wrappedX}/${y}.png`,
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

    return { zoom: effectiveZoom, center, tiles, markers };
  }, [validPoints, courierPoint, autoZoom, zoom, manualCenter]);

  const changeZoom = useCallback(
    (delta) => {
      setZoom((current) => clamp((current ?? autoZoom) + delta, MIN_ZOOM, MAX_ZOOM));
    },
    [autoZoom]
  );

  const focusCourier = useCallback(() => {
    if (!courierPoint) return;
    // Clearing the manual centre lets the view keep following the rider as new
    // locations arrive, while the zoom stays at street level.
    setManualCenter(null);
    setZoom((current) => clamp(Math.max(current ?? autoZoom, 15), 15, MAX_ZOOM));
  }, [courierPoint, autoZoom]);

  const resetView = useCallback(() => {
    setManualCenter(null);
    setZoom(null);
  }, []);

  const onPointerDown = (event) => {
    if (!layout || event.button !== 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      center: layout.center,
      zoom: layout.zoom,
      width: event.currentTarget.getBoundingClientRect().width || WIDTH,
      moved: false,
    };
    setDragging(true);
  };

  const onPointerMove = (event) => {
    const drag = dragRef.current;
    if (!drag || !layout) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    drag.moved = true;

    const world = TILE * 2 ** drag.zoom;
    const centerProjected = project(drag.center.latitude, drag.center.longitude);
    const scale = WIDTH / drag.width;
    const nextX = centerProjected.x - (dx * scale) / world;
    const nextY = centerProjected.y - (dy * scale) / world;
    setManualCenter(unproject(nextX, nextY));
  };

  const endDrag = (event) => {
    if (dragRef.current?.pointerId === event.pointerId) {
      dragRef.current = null;
      setDragging(false);
    }
  };

  if (!layout) return null;

  const hasRoute = layout.markers.length > 1;

  return (
    <div className="live-map" style={{ '--live-map-height': `${height}px` }}>
      <svg
        className={`live-map-canvas${dragging ? ' is-dragging' : ''}`}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="xMidYMid slice"
        role="img"
        aria-label="Live delivery map. Drag to pan, use the zoom buttons to zoom."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => changeZoom(1)}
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
        {hasRoute && (
          <polyline
            className="live-map-route"
            points={layout.markers.map((marker) => `${marker.x},${marker.y}`).join(' ')}
            fill="none"
            stroke="#2563EB"
            strokeWidth="2.5"
            strokeDasharray="6 6"
            strokeLinecap="round"
            opacity="0.55"
          />
        )}
        {layout.markers.map((marker) => {
          const style = DEFAULT_STYLES[marker.kind] || DEFAULT_STYLES.courier;
          const isCourier = marker.kind === 'courier';
          return (
            <g key={marker.key} transform={`translate(${marker.x} ${marker.y})`}>
              {isCourier && <circle className="live-map-pulse" r="12" fill={style.color} />}
              <circle r="11" fill={style.color} opacity="0.18" />
              <circle r="5.5" fill={style.color} stroke="#FFFFFF" strokeWidth="2">
                <title>{marker.label}</title>
              </circle>
            </g>
          );
        })}
      </svg>

      <div className="live-map-controls" role="group" aria-label="Map controls">
        <button
          type="button"
          className="live-map-control"
          aria-label="Zoom in"
          title="Zoom in"
          onClick={() => changeZoom(1)}
        >
          +
        </button>
        <button
          type="button"
          className="live-map-control"
          aria-label="Zoom out"
          title="Zoom out"
          onClick={() => changeZoom(-1)}
        >
          −
        </button>
        {courierPoint && (
          <button
            type="button"
            className="live-map-control live-map-control-locate"
            aria-label="Centre on courier"
            title="Centre on courier"
            onClick={focusCourier}
          >
            ◎
          </button>
        )}
        <button
          type="button"
          className="live-map-control live-map-control-reset"
          aria-label="Reset map view"
          title="Reset map view"
          onClick={resetView}
        >
          ⟲
        </button>
      </div>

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
      <span className="live-map-zoom-level" aria-hidden="true">
        z{layout.zoom}
      </span>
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

// End of LiveMap.jsx
