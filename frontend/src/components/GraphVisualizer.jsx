import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { feature } from 'topojson-client';
import worldAtlas from 'world-atlas/countries-110m.json';
import { resolveEntityCountry } from '../utils/geoResolver';

const WIDTH = 520;
const HEIGHT = 480;

const ACCENT_HEX = {
  red: '#d63638',
  blue: '#3b82f6',
};

const WORLD_FEATURES = feature(worldAtlas, worldAtlas.objects.countries).features;
const GRATICULE = d3.geoGraticule10();

/**
 * Zoomed-in regional SVG map + entity constellation for a single article.
 * Automatically frames the geographic region containing the article's entities,
 * rendering country constellations, dashed cluster rings, and fading perimeter edges.
 */
const GraphVisualizer = ({
  graph,
  articleTitle = '',
  articleSummary = '',
  theme = 'red',
}) => {
  const uid = useId().replace(/:/g, '');
  const svgRef = useRef(null);
  const zoomLayerRef = useRef(null);
  const zoomBehaviorRef = useRef(null);
  const [hovered, setHovered] = useState(null);

  const accent = ACCENT_HEX[theme] || ACCENT_HEX.red;

  // Initialize smooth zoom/pan (wheel zoom only with Ctrl/Cmd so page scrolling stays natural)
  useEffect(() => {
    if (!svgRef.current || !zoomLayerRef.current) return;
    const svg = d3.select(svgRef.current);
    const layer = d3.select(zoomLayerRef.current);

    const zoom = d3
      .zoom()
      .scaleExtent([0.65, 4.5])
      .filter((event) => {
        if (event.type === 'wheel' && !event.ctrlKey && !event.metaKey) return false;
        return !event.button;
      })
      .on('zoom', (event) => {
        layer.attr('transform', event.transform);
      });

    svg.call(zoom);
    // Reset zoom cleanly whenever the displayed graph changes
    svg.call(zoom.transform, d3.zoomIdentity);
    zoomBehaviorRef.current = { svg, zoom };

    return () => {
      svg.on('.zoom', null);
    };
  }, [graph]);

  // Compute regional projection, country constellations, and fading outer-radius edges
  const { pathGen, clusters, edges, regionLabel } = useMemo(() => {
    const rawNodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
    const rawEdges = Array.isArray(graph?.edges) ? graph.edges : [];
    const contextText = `${articleTitle} ${articleSummary}`;

    const entityMap = new Map();
    rawNodes.forEach((n) => {
      if (!n?.id) return;
      const id = String(n.id).trim();
      if (!id || entityMap.has(id)) return;
      const anchor = resolveEntityCountry(n, contextText);
      entityMap.set(id, {
        id,
        label: n.label || '',
        country: anchor.name,
        coords: anchor.coords,
      });
    });

    // Collect distinct country coordinates to compute zoomed regional framing
    const countryGroups = new Map();
    entityMap.forEach((ent) => {
      if (!countryGroups.has(ent.country)) {
        countryGroups.set(ent.country, {
          country: ent.country,
          coords: ent.coords,
          entities: [],
        });
      }
      countryGroups.get(ent.country).entities.push(ent);
    });

    const coordList = Array.from(countryGroups.values()).map((c) => c.coords);
    const countryNames = Array.from(countryGroups.keys());

    // Build a zoomed-in projection centered tightly on the story's geographic region
    const projection = d3.geoNaturalEarth1();

    if (coordList.length === 0) {
      projection.scale(150).translate([WIDTH / 2, HEIGHT / 2]);
    } else if (coordList.length === 1) {
      const [lon, lat] = coordList[0];
      // Single-country theater: frame a ~30-degree regional window around the country
      const box = {
        type: 'MultiPoint',
        coordinates: [
          [Math.max(-175, lon - 22), Math.max(-55, lat - 14)],
          [Math.min(175, lon + 22), Math.min(75, lat + 14)],
        ],
      };
      projection.fitExtent(
        [
          [32, 24],
          [WIDTH - 32, HEIGHT - 24],
        ],
        box
      );
    } else {
      const lons = coordList.map((c) => c[0]);
      const lats = coordList.map((c) => c[1]);
      const minLon = Math.min(...lons);
      const maxLon = Math.max(...lons);
      const minLat = Math.min(...lats);
      const maxLat = Math.max(...lats);
      const padLon = Math.max(18, (maxLon - minLon) * 0.28);
      const padLat = Math.max(12, (maxLat - minLat) * 0.35);

      const box = {
        type: 'MultiPoint',
        coordinates: [
          [Math.max(-175, minLon - padLon), Math.max(-58, minLat - padLat)],
          [Math.min(175, maxLon + padLon), Math.min(78, maxLat + padLat)],
        ],
      };
      projection.fitExtent(
        [
          [82, 70],
          [WIDTH - 82, HEIGHT - 70],
        ],
        box
      );
    }

    const pg = d3.geoPath().projection(projection);

    // Position orbital constellations around each country anchor
    const computedClusters = [];
    const byCountry = new Map();
    const nodeLookup = new Map();

    countryGroups.forEach((group) => {
      const [cx, cy] = projection(group.coords) || [WIDTH / 2, HEIGHT / 2];
      const count = group.entities.length;
      const isConstellation = count > 1;
      const orbitR = count <= 3 ? 34 : count <= 5 ? 42 : 50;
      const outerRadius = isConstellation ? orbitR + 14 : 18;

      const positioned = group.entities.map((ent, idx) => {
        let x = cx;
        let y = cy;
        if (isConstellation) {
          const angle = (idx / count) * Math.PI * 2 - Math.PI / 2;
          x = cx + Math.cos(angle) * orbitR;
          y = cy + Math.sin(angle) * orbitR;
        }
        const node = { ...ent, x, y };
        nodeLookup.set(ent.id, node);
        return node;
      });

      const clusterObj = {
        country: group.country,
        cx,
        cy,
        outerRadius,
        isConstellation,
        entities: positioned,
      };
      computedClusters.push(clusterObj);
      byCountry.set(group.country, clusterObj);
    });

    // Build edges (outer-radius fading arcs between countries + delicate internal constellation chords)
    const seen = new Set();
    const pairTotals = new Map();
    const rawValid = [];

    rawEdges.forEach((e) => {
      const srcId = typeof e.source === 'object' ? e.source?.id : e.source;
      const tgtId = typeof e.target === 'object' ? e.target?.id : e.target;
      const relation = (e.relation || '').trim();
      const key = `${srcId}|${tgtId}|${relation}`;
      if (!srcId || !tgtId || srcId === tgtId || seen.has(key)) return;
      const srcNode = nodeLookup.get(srcId);
      const tgtNode = nodeLookup.get(tgtId);
      if (!srcNode || !tgtNode) return;
      seen.add(key);
      const pairKey = [srcNode.country, tgtNode.country].sort().join('::');
      pairTotals.set(pairKey, (pairTotals.get(pairKey) || 0) + 1);
      rawValid.push({ key, srcNode, tgtNode, relation, pairKey });
    });

    const pairSeen = new Map();
    const computedEdges = rawValid.map((edge, idx) => {
      const { srcNode, tgtNode, pairKey } = edge;
      const sameCountry = srcNode.country === tgtNode.country;

      let x1 = srcNode.x;
      let y1 = srcNode.y;
      let x2 = tgtNode.x;
      let y2 = tgtNode.y;
      let ctrlX = (x1 + x2) / 2;
      let ctrlY = (y1 + y2) / 2;

      if (!sameCountry) {
        const cA = byCountry.get(srcNode.country);
        const cB = byCountry.get(tgtNode.country);
        const dx = cB.cx - cA.cx;
        const dy = cB.cy - cA.cy;
        const dist = Math.hypot(dx, dy) || 1;
        const baseAngle = Math.atan2(dy, dx);

        const total = pairTotals.get(pairKey) || 1;
        const seq = pairSeen.get(pairKey) || 0;
        pairSeen.set(pairKey, seq + 1);
        const spread = total > 1 ? (seq - (total - 1) / 2) * 0.24 : 0;

        const aOut = baseAngle + spread;
        const bIn = baseAngle + Math.PI - spread;
        x1 = cA.cx + Math.cos(aOut) * cA.outerRadius;
        y1 = cA.cy + Math.sin(aOut) * cA.outerRadius;
        x2 = cB.cx + Math.cos(bIn) * cB.outerRadius;
        y2 = cB.cy + Math.sin(bIn) * cB.outerRadius;

        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        const nx = -dy / dist;
        const ny = dx / dist;
        const lift = Math.min(62, dist * 0.18) * (seq % 2 === 0 ? 1 : -0.85) + spread * 35;
        ctrlX = mx + nx * lift;
        ctrlY = my + ny * lift;
      } else {
        const dx = x2 - x1;
        const dy = y2 - y1;
        ctrlX = (x1 + x2) / 2 - dy * 0.22;
        ctrlY = (y1 + y2) / 2 + dx * 0.22;
      }

      const midX = 0.25 * x1 + 0.5 * ctrlX + 0.25 * x2;
      const midY = 0.25 * y1 + 0.5 * ctrlY + 0.25 * y2;

      return {
        ...edge,
        sameCountry,
        gradId: `reg-grad-${uid}-${idx}`,
        x1,
        y1,
        x2,
        y2,
        midX,
        midY,
        pathD: `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      };
    });

    return {
      pathGen: pg,
      clusters: computedClusters,
      edges: computedEdges,
      regionLabel: countryNames.join(' · '),
    };
  }, [graph, articleTitle, articleSummary, uid]);

  const handleZoom = (factor) => {
    if (!zoomBehaviorRef.current) return;
    zoomBehaviorRef.current.svg
      .transition()
      .duration(180)
      .call(zoomBehaviorRef.current.zoom.scaleBy, factor);
  };

  const handleReset = () => {
    if (!zoomBehaviorRef.current) return;
    zoomBehaviorRef.current.svg
      .transition()
      .duration(220)
      .call(zoomBehaviorRef.current.zoom.transform, d3.zoomIdentity);
  };

  return (
    <div className="regional-map-shell">
      <div className="graph-controls" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="graph-ctrl-btn" title="Zoom in" onClick={() => handleZoom(1.3)}>
          +
        </button>
        <button type="button" className="graph-ctrl-btn" title="Zoom out" onClick={() => handleZoom(0.76)}>
          −
        </button>
        <button type="button" className="graph-ctrl-btn" title="Reset region" onClick={handleReset}>
          ⟲
        </button>
      </div>

      {hovered && (
        <div className="earth-hover-readout">
          <span className="earth-hover-title">{hovered.title}</span>
          {hovered.sub && <span className="earth-hover-sub">{hovered.sub}</span>}
        </div>
      )}

      <svg
        ref={svgRef}
        className="regional-map-svg"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <radialGradient id={`reg-dot-${uid}`}>
            <stop offset="0%" stopColor={accent} stopOpacity="0.95" />
            <stop offset="55%" stopColor={accent} stopOpacity="0.32" />
            <stop offset="100%" stopColor={accent} stopOpacity="0" />
          </radialGradient>

          {edges.map((e) => (
            <linearGradient
              key={e.gradId}
              id={e.gradId}
              gradientUnits="userSpaceOnUse"
              x1={e.x1}
              y1={e.y1}
              x2={e.x2}
              y2={e.y2}
            >
              <stop offset="0%" stopColor={e.sameCountry ? '#eceae4' : accent} stopOpacity="0.08" />
              <stop offset="18%" stopColor={e.sameCountry ? '#eceae4' : accent} stopOpacity={e.sameCountry ? 0.55 : 0.88} />
              <stop offset="82%" stopColor={e.sameCountry ? '#eceae4' : accent} stopOpacity={e.sameCountry ? 0.55 : 0.88} />
              <stop offset="100%" stopColor={e.sameCountry ? '#eceae4' : accent} stopOpacity="0.08" />
            </linearGradient>
          ))}
        </defs>

        <g ref={zoomLayerRef}>
          {/* Subtle graticule */}
          <path
            d={pathGen(GRATICULE) || ''}
            fill="none"
            stroke="rgba(236, 234, 228, 0.045)"
            strokeWidth="0.6"
          />

          {/* Zoomed Regional Landmasses */}
          <g>
            {WORLD_FEATURES.map((geo, idx) => (
              <path
                key={geo.id || idx}
                d={pathGen(geo) || ''}
                fill="#0e0e12"
                stroke="rgba(236, 234, 228, 0.14)"
                strokeWidth="0.65"
              />
            ))}
          </g>

          {/* Outer-radius fading edges & internal constellation relations */}
          <g>
            {edges.map((e) => (
              <g
                key={e.key}
                onMouseEnter={() =>
                  setHovered({
                    title: `${e.srcNode.id} → ${e.tgtNode.id}`,
                    sub: e.relation || `${e.srcNode.country} → ${e.tgtNode.country}`,
                  })
                }
                onMouseLeave={() => setHovered(null)}
              >
                <path d={e.pathD} fill="none" stroke="transparent" strokeWidth="10" />
                <path
                  d={e.pathD}
                  fill="none"
                  stroke={`url(#${e.gradId})`}
                  strokeWidth={e.sameCountry ? 1.1 : 1.55}
                  className="edge-materialize"
                />

                {!e.sameCountry && (
                  <>
                    <circle cx={e.x1} cy={e.y1} r="4.5" fill={`url(#reg-dot-${uid})`} />
                    <circle cx={e.x2} cy={e.y2} r="4.5" fill={`url(#reg-dot-${uid})`} />
                  </>
                )}

                {e.relation && (
                  <text
                    x={e.midX}
                    y={e.midY - 5}
                    textAnchor="middle"
                    fontSize="8.5"
                    fontFamily="IBM Plex Mono, monospace"
                    fill="rgba(236, 234, 228, 0.85)"
                    paintOrder="stroke"
                    stroke="#040405"
                    strokeWidth="3"
                    style={{ pointerEvents: 'none' }}
                  >
                    {e.relation}
                  </text>
                )}
              </g>
            ))}
          </g>

          {/* Country Constellations */}
          <g>
            {clusters.map((cluster) => (
              <g key={cluster.country}>
                <circle
                  cx={cluster.cx}
                  cy={cluster.cy}
                  r={cluster.outerRadius}
                  fill="rgba(4, 4, 6, 0.55)"
                  stroke={cluster.isConstellation ? 'rgba(236, 234, 228, 0.28)' : accent}
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />

                {cluster.isConstellation && (
                  <g opacity="0.55">
                    <line
                      x1={cluster.cx - 4}
                      y1={cluster.cy}
                      x2={cluster.cx + 4}
                      y2={cluster.cy}
                      stroke={accent}
                      strokeWidth="0.9"
                    />
                    <line
                      x1={cluster.cx}
                      y1={cluster.cy - 4}
                      x2={cluster.cx}
                      y2={cluster.cy + 4}
                      stroke={accent}
                      strokeWidth="0.9"
                    />
                  </g>
                )}

                <text
                  x={cluster.cx}
                  y={cluster.cy + cluster.outerRadius + 13}
                  textAnchor="middle"
                  fontSize="8.5"
                  fontFamily="IBM Plex Mono, monospace"
                  letterSpacing="0.08em"
                  fill={accent}
                  paintOrder="stroke"
                  stroke="#040405"
                  strokeWidth="3"
                  style={{ pointerEvents: 'none', textTransform: 'uppercase' }}
                >
                  {cluster.country}
                </text>

                {cluster.entities.map((ent) => (
                  <g
                    key={ent.id}
                    className="node-glitch-in"
                    onMouseEnter={() =>
                      setHovered({
                        title: ent.id,
                        sub: `${ent.country}${ent.label ? ` · ${ent.label}` : ''}`,
                      })
                    }
                    onMouseLeave={() => setHovered(null)}
                  >
                    {cluster.isConstellation && (
                      <line
                        x1={cluster.cx}
                        y1={cluster.cy}
                        x2={ent.x}
                        y2={ent.y}
                        stroke="rgba(236, 234, 228, 0.2)"
                        strokeWidth="0.7"
                      />
                    )}
                    <circle
                      cx={ent.x}
                      cy={ent.y}
                      r="4.5"
                      fill="#eceae4"
                      stroke="#040405"
                      strokeWidth="1.4"
                    />
                    <text
                      x={ent.x + (ent.x >= cluster.cx ? 8 : -8)}
                      y={ent.y + 3}
                      textAnchor={ent.x >= cluster.cx ? 'start' : 'end'}
                      fontSize="9.5"
                      fontFamily="IBM Plex Mono, monospace"
                      fill="#eceae4"
                      paintOrder="stroke"
                      stroke="#040405"
                      strokeWidth="3"
                      style={{ pointerEvents: 'none' }}
                    >
                      {ent.id.length > 22 ? `${ent.id.slice(0, 20)}…` : ent.id}
                    </text>
                  </g>
                ))}
              </g>
            ))}
          </g>
        </g>
      </svg>

      {regionLabel && <div className="earth-caption">{regionLabel}</div>}
    </div>
  );
};

export default React.memo(GraphVisualizer);
