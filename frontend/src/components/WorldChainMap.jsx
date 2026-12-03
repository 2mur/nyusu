import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { feature } from 'topojson-client';
import worldAtlas from 'world-atlas/countries-110m.json';
import { resolveEntityCountry } from '../utils/geoResolver';

const MAP_WIDTH = 1200;
const MAP_HEIGHT = 600;

const ACCENT_MAP = {
  red: '#d63638',
  blue: '#3b82f6',
};

const WORLD_FEATURES = feature(worldAtlas, worldAtlas.objects.countries).features;
const GRATICULE = d3.geoGraticule10();

const PROJECTION = d3
  .geoNaturalEarth1()
  .scale(212)
  .translate([MAP_WIDTH / 2, MAP_HEIGHT / 2 + 16]);

const PATH_GEN = d3.geoPath().projection(PROJECTION);

// Progressive decay curve: active = 100%, age 1 = 44%, age 2 = 20%, age 3+ = 8% ghostly phosphor trace
function decayOpacity(age) {
  if (age <= 0) return 1;
  if (age === 1) return 0.44;
  if (age === 2) return 0.2;
  return 0.08;
}

function buildFocusTransform(points, maxScale = 3.1) {
  if (!points || points.length === 0) return d3.zoomIdentity;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  points.forEach(([x, y]) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  });

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const spanX = Math.max(150, maxX - minX + 180);
  const spanY = Math.max(110, maxY - minY + 150);
  const k = Math.max(1.15, Math.min(maxScale, 0.78 * Math.min(MAP_WIDTH / spanX, MAP_HEIGHT / spanY)));
  const tx = MAP_WIDTH / 2 - cx * k;
  const ty = MAP_HEIGHT / 2 - cy * k;
  return d3.zoomIdentity.translate(tx, ty).scale(k);
}

export default function WorldChainMap({
  appendedArticles,
  latestArticle,
  activeChoreo = null,
  subtitle = null,
  theme = 'red',
  focusedEntity = null,
  onSelectEntity = null,
}) {
  const uid = useId().replace(/:/g, '');
  const svgRef = useRef(null);
  const zoomLayerRef = useRef(null);
  const zoomBehaviorRef = useRef(null);
  const lastCameraKeyRef = useRef('');
  const [hoveredItem, setHoveredItem] = useState(null);

  const accent = ACCENT_MAP[theme] || ACCENT_MAP.red;

  // Initialize zoom & pan on the Earth SVG
  useEffect(() => {
    if (!svgRef.current || !zoomLayerRef.current) return;
    const svg = d3.select(svgRef.current);
    const layer = d3.select(zoomLayerRef.current);

    const zoom = d3
      .zoom()
      .scaleExtent([0.85, 5.5])
      .translateExtent([
        [-180, -120],
        [MAP_WIDTH + 180, MAP_HEIGHT + 120],
      ])
      .on('zoom', (event) => {
        layer.attr('transform', event.transform);
      });

    svg.call(zoom);
    zoomBehaviorRef.current = { svg, zoom };
    return () => {
      svg.on('.zoom', null);
    };
  }, []);

  // Build geographic clusters, orbital constellations, outer-radius edges, and progressive age decay
  const { clusters, nodeLookup, edges, clusterByCountry } = useMemo(() => {
    const latestStepIdx = appendedArticles.length - 1;
    const isChoreoActive =
      Boolean(activeChoreo && latestArticle && activeChoreo.articleId === latestArticle.id);
    const stage = isChoreoActive ? activeChoreo.stage : 'settled';

    const entityMap = new Map();

    appendedArticles.forEach((article, stepIdx) => {
      const isLatestStep = stepIdx === latestStepIdx;
      const contextText = `${article.title || ''} ${article.summary || ''}`;
      const rawNodes = article.graph?.nodes || [];

      rawNodes.forEach((n) => {
        if (!n?.id) return;
        const id = String(n.id).trim();
        if (!id) return;

        // During choreographed playback of the latest article, materialize nodes strictly on cue:
        // - subject_a: only Subject A appears
        // - subject_b / action: Subject A + Subject B appear
        // - context / settled: all nodes of the article appear
        if (isLatestStep && isChoreoActive) {
          const isA = id === activeChoreo.subjectAId;
          const isB = id === activeChoreo.subjectBId;
          if (stage === 'subject_a' && !isA) return;
          if ((stage === 'subject_b' || stage === 'action') && !isA && !isB) return;
        }

        const anchor = resolveEntityCountry(n, contextText);
        if (entityMap.has(id)) {
          const existing = entityMap.get(id);
          existing.weight += 1;
          existing.lastStep = stepIdx;
          if (isLatestStep) existing.isLatest = true;
        } else {
          entityMap.set(id, {
            id,
            label: n.label || '',
            country: anchor.name,
            coords: anchor.coords,
            firstStep: stepIdx,
            lastStep: stepIdx,
            isLatest: isLatestStep,
            weight: 1,
          });
        }
      });
    });

    // Group entities into country constellations
    const byCountry = new Map();
    entityMap.forEach((entity) => {
      if (!byCountry.has(entity.country)) {
        const projected = PROJECTION(entity.coords) || [MAP_WIDTH / 2, MAP_HEIGHT / 2];
        byCountry.set(entity.country, {
          country: entity.country,
          cx: projected[0],
          cy: projected[1],
          entities: [],
          hasLatest: false,
          hasNewNode: false,
          maxLastStep: -1,
        });
      }
      const c = byCountry.get(entity.country);
      c.entities.push(entity);
      if (entity.isLatest) c.hasLatest = true;
      if (entity.firstStep === latestStepIdx) c.hasNewNode = true;
      if (entity.lastStep > c.maxLastStep) c.maxLastStep = entity.lastStep;
    });

    const computedClusters = [];
    const lookup = new Map();

    byCountry.forEach((cluster) => {
      const count = cluster.entities.length;
      const isConstellation = count > 1;
      const innerR = count <= 4 ? 20 : 24;
      const outerOrbitR = 40;
      const outerRadius = !isConstellation ? 13 : count > 6 ? 48 : innerR + 10;
      const clusterAge = Math.max(0, latestStepIdx - cluster.maxLastStep);

      const positionedEntities = cluster.entities.map((ent, idx) => {
        let x = cluster.cx;
        let y = cluster.cy;
        if (isConstellation) {
          if (idx < 6) {
            const ringCount = Math.min(count, 6);
            const angle = (idx / ringCount) * Math.PI * 2 - Math.PI / 2;
            x = cluster.cx + Math.cos(angle) * innerR;
            y = cluster.cy + Math.sin(angle) * innerR;
          } else {
            const outerCount = count - 6;
            const angle = ((idx - 6) / outerCount) * Math.PI * 2 - Math.PI / 3;
            x = cluster.cx + Math.cos(angle) * outerOrbitR;
            y = cluster.cy + Math.sin(angle) * outerOrbitR;
          }
        }
        const entAge = Math.max(0, latestStepIdx - ent.lastStep);
        const positioned = {
          ...ent,
          x,
          y,
          age: entAge,
          isFresh: ent.firstStep === latestStepIdx,
        };
        lookup.set(ent.id, positioned);
        return positioned;
      });

      const finalCluster = {
        ...cluster,
        age: clusterAge,
        outerRadius,
        isConstellation,
        entities: positionedEntities,
      };
      computedClusters.push(finalCluster);
      byCountry.set(cluster.country, finalCluster);
    });

    // Collect edges across appended time steps
    const edgeList = [];
    const seenKeys = new Set();
    const pairTotals = new Map();
    const rawEdges = [];

    appendedArticles.forEach((article, stepIdx) => {
      const isLatestStep = stepIdx === latestStepIdx;
      const articleEdges = article.graph?.edges || [];

      articleEdges.forEach((e, edgeIdx) => {
        const srcId = typeof e.source === 'object' ? e.source?.id : e.source;
        const tgtId = typeof e.target === 'object' ? e.target?.id : e.target;
        const relation = (e.relation || '').trim();
        const key = `${srcId}|${tgtId}|${relation}`;
        if (!srcId || !tgtId || srcId === tgtId || seenKeys.has(key)) return;

        // Choreographed gating on latest step:
        // - subject_a & subject_b: hold edges back until the action beat!
        // - action: reveal ONLY the primary action edge (highlighted & typed out)
        // - context / settled: reveal all edges of the article
        const isPrimaryActionEdge =
          isLatestStep &&
          isChoreoActive &&
          ((srcId === activeChoreo.subjectAId && tgtId === activeChoreo.subjectBId) ||
            (srcId === activeChoreo.subjectBId && tgtId === activeChoreo.subjectAId) ||
            edgeIdx === 0);

        if (isLatestStep && isChoreoActive) {
          if (stage === 'subject_a' || stage === 'subject_b') return;
          if (stage === 'action' && !isPrimaryActionEdge) return;
        }

        const srcNode = lookup.get(srcId);
        const tgtNode = lookup.get(tgtId);
        if (!srcNode || !tgtNode) return;
        seenKeys.add(key);

        const pairKey = [srcNode.country, tgtNode.country].sort().join('::');
        pairTotals.set(pairKey, (pairTotals.get(pairKey) || 0) + 1);
        rawEdges.push({
          key,
          srcNode,
          tgtNode,
          relation,
          stepIdx,
          age: Math.max(0, latestStepIdx - stepIdx),
          isLatest: isLatestStep,
          isPrimaryAction: isPrimaryActionEdge,
          pairKey,
        });
      });
    });

    const pairSeen = new Map();
    rawEdges.forEach((edge, idx) => {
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

        const totalForPair = pairTotals.get(pairKey) || 1;
        const seq = pairSeen.get(pairKey) || 0;
        pairSeen.set(pairKey, seq + 1);
        const spread = totalForPair > 1 ? (seq - (totalForPair - 1) / 2) * 0.24 : 0;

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
        const arcLift = Math.min(85, dist * 0.18) * (seq % 2 === 0 ? 1 : -0.85) + spread * 45;
        ctrlX = mx + nx * arcLift;
        ctrlY = my + ny * arcLift;
      } else {
        const dx = x2 - x1;
        const dy = y2 - y1;
        ctrlX = (x1 + x2) / 2 - dy * 0.24;
        ctrlY = (y1 + y2) / 2 + dx * 0.24;
      }

      const midX = 0.25 * x1 + 0.5 * ctrlX + 0.25 * x2;
      const midY = 0.25 * y1 + 0.5 * ctrlY + 0.25 * y2;

      edgeList.push({
        ...edge,
        gradId: `edge-grad-${uid}-${idx}`,
        sameCountry,
        x1,
        y1,
        x2,
        y2,
        ctrlX,
        ctrlY,
        midX,
        midY,
        pathD: `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      });
    });

    return {
      clusters: computedClusters,
      nodeLookup: lookup,
      edges: edgeList,
      clusterByCountry: byCountry,
    };
  }, [appendedArticles, latestArticle, activeChoreo, uid]);

  // Smooth Beat-Synced Camera Choreography:
  //   subject_a -> zoom into Subject A's region
  //   subject_b -> pan/zoom to Subject B's region
  //   action    -> zoom to frame the connecting link & typed action text
  //   context   -> zoom back out to global overview
  useEffect(() => {
    if (!zoomBehaviorRef.current || !activeChoreo) return;
    const cameraKey = `${activeChoreo.articleId}::${activeChoreo.stage}`;
    if (lastCameraKeyRef.current === cameraKey) return;
    lastCameraKeyRef.current = cameraKey;

    const { svg, zoom } = zoomBehaviorRef.current;
    let targetTransform = d3.zoomIdentity;

    const nodeA = activeChoreo.subjectAId ? nodeLookup.get(activeChoreo.subjectAId) : null;
    const nodeB = activeChoreo.subjectBId ? nodeLookup.get(activeChoreo.subjectBId) : null;

    if (activeChoreo.stage === 'subject_a' && nodeA) {
      const cA = clusterByCountry.get(nodeA.country);
      targetTransform = buildFocusTransform([[cA ? cA.cx : nodeA.x, cA ? cA.cy : nodeA.y]], 3.0);
    } else if (activeChoreo.stage === 'subject_b' && nodeB) {
      const cB = clusterByCountry.get(nodeB.country);
      targetTransform = buildFocusTransform([[cB ? cB.cx : nodeB.x, cB ? cB.cy : nodeB.y]], 3.0);
    } else if (activeChoreo.stage === 'action') {
      const pts = [];
      if (nodeA) pts.push([nodeA.x, nodeA.y]);
      if (nodeB) pts.push([nodeB.x, nodeB.y]);
      const primaryEdge = edges.find((e) => e.isPrimaryAction);
      if (primaryEdge) pts.push([primaryEdge.midX, primaryEdge.midY]);
      targetTransform = pts.length > 0 ? buildFocusTransform(pts, 2.8) : d3.zoomIdentity;
    } else if (activeChoreo.stage === 'context') {
      // Zoom back out to full globe so the settled event returns to normal monochrome scale
      targetTransform = d3.zoomIdentity;
    }

    svg
      .transition()
      .duration(activeChoreo.stage === 'context' ? 950 : 720)
      .ease(d3.easeCubicInOut)
      .call(zoom.transform, targetTransform);
  }, [activeChoreo, nodeLookup, clusterByCountry, edges]);

  const handleZoom = (factor) => {
    if (!zoomBehaviorRef.current) return;
    zoomBehaviorRef.current.svg
      .transition()
      .duration(220)
      .call(zoomBehaviorRef.current.zoom.scaleBy, factor);
  };

  const handleReset = () => {
    if (!zoomBehaviorRef.current) return;
    lastCameraKeyRef.current = '';
    zoomBehaviorRef.current.svg
      .transition()
      .duration(260)
      .call(zoomBehaviorRef.current.zoom.transform, d3.zoomIdentity);
  };

  const latestStepNumber = appendedArticles.length;
  const isSettledContext = activeChoreo?.stage === 'context';

  return (
    <div className="earth-map-shell">
      <div className="graph-controls">
        <button type="button" className="graph-ctrl-btn" title="Zoom in" onClick={() => handleZoom(1.35)}>
          +
        </button>
        <button type="button" className="graph-ctrl-btn" title="Zoom out" onClick={() => handleZoom(0.75)}>
          −
        </button>
        <button type="button" className="graph-ctrl-btn" title="Reset globe view" onClick={handleReset}>
          ⟲
        </button>
      </div>

      {hoveredItem && (
        <div className="earth-hover-readout">
          <span className="earth-hover-title">{hoveredItem.title}</span>
          {hoveredItem.subtitle && (
            <span className="earth-hover-sub">{hoveredItem.subtitle}</span>
          )}
        </div>
      )}

      <svg
        ref={svgRef}
        className="earth-svg"
        viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          {/* Phosphor Glow */}
          <filter id={`map-glow-${uid}`} x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="2.8" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          {/* Fading Radial Edge Endpoint Halos */}
          <radialGradient id={`fade-dot-mono-${uid}`}>
            <stop offset="0%" stopColor="#eceae4" stopOpacity="0.85" />
            <stop offset="55%" stopColor="#eceae4" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#eceae4" stopOpacity="0" />
          </radialGradient>

          <radialGradient id={`fade-dot-accent-${uid}`}>
            <stop offset="0%" stopColor={accent} stopOpacity="1" />
            <stop offset="55%" stopColor={accent} stopOpacity="0.4" />
            <stop offset="100%" stopColor={accent} stopOpacity="0" />
          </radialGradient>

          {/* Per-edge fading linear gradients */}
          {edges.map((e) => {
            const isFocused =
              focusedEntity &&
              (e.srcNode.id === focusedEntity || e.tgtNode.id === focusedEntity);
            const isActionHighlighted =
              activeChoreo?.stage === 'action' && e.isPrimaryAction;
            const isAccent =
              isFocused || isActionHighlighted || (e.isLatest && !isSettledContext && !activeChoreo);
            const strokeColor = isAccent ? accent : '#eceae4';
            const peakOpacity = isAccent ? 0.96 : e.isLatest ? 0.62 : 0.48;
            return (
              <linearGradient
                key={e.gradId}
                id={e.gradId}
                gradientUnits="userSpaceOnUse"
                x1={e.x1}
                y1={e.y1}
                x2={e.x2}
                y2={e.y2}
              >
                <stop offset="0%" stopColor={strokeColor} stopOpacity="0.06" />
                <stop offset="16%" stopColor={strokeColor} stopOpacity={peakOpacity} />
                <stop offset="84%" stopColor={strokeColor} stopOpacity={peakOpacity} />
                <stop offset="100%" stopColor={strokeColor} stopOpacity="0.06" />
              </linearGradient>
            );
          })}
        </defs>

        <g ref={zoomLayerRef}>
          {/* Subtle Lat/Lon Graticule */}
          <path
            d={PATH_GEN(GRATICULE) || ''}
            fill="none"
            stroke="rgba(236, 234, 228, 0.045)"
            strokeWidth="0.6"
          />

          {/* Vector World Landmasses */}
          <g className="earth-land-layer">
            {WORLD_FEATURES.map((geo, idx) => (
              <path
                key={geo.id || idx}
                d={PATH_GEN(geo) || ''}
                fill="#0d0d10"
                stroke="rgba(236, 234, 228, 0.13)"
                strokeWidth="0.55"
              />
            ))}
          </g>

          {/* Outer-Radius Time-Step Edges with Progressive Fade-Out & Typed Action Label */}
          <g className="earth-edges-layer">
            {edges.map((e) => {
              const isFocused =
                focusedEntity &&
                (e.srcNode.id === focusedEntity || e.tgtNode.id === focusedEntity);
              const isActionBeat =
                activeChoreo?.stage === 'action' && e.isPrimaryAction;
              const isAccent =
                isFocused || isActionBeat || (e.isLatest && !isSettledContext && !activeChoreo);

              // Progressive decay down to 8% ghostly trace for older events
              const baseOpacity = isFocused ? 1 : decayOpacity(e.age);
              const groupOpacity = focusedEntity && !isFocused ? 0.08 : baseOpacity;

              // Typed-out action label on top of the link during the action beat
              const rawActionText = (
                (isActionBeat && activeChoreo?.edgeLabel) ||
                e.relation ||
                ''
              ).trim();
              const typedChars = isActionBeat
                ? Math.max(1, Math.ceil(rawActionText.length * Math.max(0.08, activeChoreo.typedProgress || 0)))
                : rawActionText.length;
              const displayedLabel = rawActionText.slice(0, typedChars);
              const showLabel =
                rawActionText &&
                (isActionBeat || isFocused || (e.isLatest && !e.sameCountry));

              return (
                <g
                  key={e.key}
                  style={{ opacity: groupOpacity, transition: 'opacity 0.65s ease' }}
                  onMouseEnter={() =>
                    setHoveredItem({
                      title: `${e.srcNode.id} → ${e.tgtNode.id}`,
                      subtitle: `${e.relation || 'linked'} (${e.srcNode.country} → ${e.tgtNode.country})`,
                    })
                  }
                  onMouseLeave={() => setHoveredItem(null)}
                >
                  <path d={e.pathD} fill="none" stroke="transparent" strokeWidth="10" />

                  <path
                    d={e.pathD}
                    fill="none"
                    stroke={`url(#${e.gradId})`}
                    strokeWidth={isActionBeat ? 2.4 : isAccent ? 1.75 : 1.05}
                    className={e.isLatest ? 'edge-materialize' : ''}
                    filter={isAccent ? `url(#map-glow-${uid})` : undefined}
                  />

                  {!e.sameCountry && (
                    <>
                      <circle
                        cx={e.x1}
                        cy={e.y1}
                        r={isActionBeat ? 6.2 : isAccent ? 5 : 3.4}
                        fill={
                          isAccent
                            ? `url(#fade-dot-accent-${uid})`
                            : `url(#fade-dot-mono-${uid})`
                        }
                      />
                      <circle
                        cx={e.x2}
                        cy={e.y2}
                        r={isActionBeat ? 6.2 : isAccent ? 5 : 3.4}
                        fill={
                          isAccent
                            ? `url(#fade-dot-accent-${uid})`
                            : `url(#fade-dot-mono-${uid})`
                        }
                      />
                    </>
                  )}

                  {showLabel && (
                    <g style={{ pointerEvents: 'none' }}>
                      {isActionBeat && (
                        <rect
                          x={e.midX - Math.max(38, displayedLabel.length * 3.8 + 14)}
                          y={e.midY - 21}
                          width={Math.max(76, displayedLabel.length * 7.6 + 28)}
                          height={18}
                          rx="2"
                          fill="rgba(5, 5, 7, 0.92)"
                          stroke={accent}
                          strokeWidth="1"
                          filter={`url(#map-glow-${uid})`}
                        />
                      )}
                      <text
                        x={e.midX}
                        y={isActionBeat ? e.midY - 9 : e.midY - 6}
                        textAnchor="middle"
                        fontSize={isActionBeat ? '9.5' : '8.5'}
                        fontWeight={isActionBeat ? '600' : '400'}
                        fontFamily="IBM Plex Mono, monospace"
                        letterSpacing={isActionBeat ? '0.06em' : '0.02em'}
                        fill={isActionBeat ? '#ffffff' : isSettledContext ? 'rgba(236, 234, 228, 0.78)' : '#eceae4'}
                        paintOrder="stroke"
                        stroke="#030304"
                        strokeWidth={isActionBeat ? '2' : '3'}
                      >
                        {displayedLabel}
                        {isActionBeat && typedChars < rawActionText.length ? '▍' : ''}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>

          {/* Country Clusters & Glitch-Materializing Orbital Constellations */}
          <g className="earth-clusters-layer">
            {clusters.map((cluster) => {
              const clusterFocused =
                focusedEntity &&
                cluster.entities.some((ent) => ent.id === focusedEntity);
              const clusterOpacity = clusterFocused ? 1 : decayOpacity(cluster.age);
              const isHighlightedCluster =
                clusterFocused ||
                (cluster.hasLatest && !isSettledContext);
              const ringColor = isHighlightedCluster
                ? accent
                : 'rgba(236, 234, 228, 0.25)';

              return (
                <g
                  key={cluster.country}
                  style={{ opacity: clusterOpacity, transition: 'opacity 0.65s ease' }}
                >
                  {/* Expanding CRT scan burst when a new node materializes in this country */}
                  {cluster.hasNewNode && !isSettledContext && (
                    <circle
                      key={`pulse-${cluster.country}-${latestStepNumber}-${activeChoreo?.stage || 'idle'}`}
                      cx={cluster.cx}
                      cy={cluster.cy}
                      r={cluster.outerRadius}
                      fill="none"
                      stroke={accent}
                      strokeWidth="1.2"
                      className="crt-scan-burst"
                    />
                  )}

                  {/* Outer Cluster Boundary Circle */}
                  <circle
                    cx={cluster.cx}
                    cy={cluster.cy}
                    r={cluster.outerRadius}
                    fill={cluster.isConstellation ? 'rgba(5, 5, 7, 0.56)' : 'rgba(5, 5, 7, 0.34)'}
                    stroke={ringColor}
                    strokeWidth={isHighlightedCluster ? 1.15 : 0.75}
                    strokeDasharray={cluster.isConstellation ? '3 3' : '2 2'}
                  />

                  {cluster.isConstellation && (
                    <g opacity="0.55">
                      <line
                        x1={cluster.cx - 4}
                        y1={cluster.cy}
                        x2={cluster.cx + 4}
                        y2={cluster.cy}
                        stroke={isHighlightedCluster ? accent : '#eceae4'}
                        strokeWidth="0.8"
                      />
                      <line
                        x1={cluster.cx}
                        y1={cluster.cy - 4}
                        x2={cluster.cx}
                        y2={cluster.cy + 4}
                        stroke={isHighlightedCluster ? accent : '#eceae4'}
                        strokeWidth="0.8"
                      />
                    </g>
                  )}

                  {/* Country caption ONLY on active or focused clusters (hidden on fading trails) */}
                  {(cluster.age === 0 || clusterFocused) && (
                    <text
                      x={cluster.cx}
                      y={cluster.cy + cluster.outerRadius + 12}
                      textAnchor="middle"
                      fontSize="8"
                      fontFamily="IBM Plex Mono, monospace"
                      letterSpacing="0.08em"
                      fill={isHighlightedCluster ? accent : 'rgba(181, 178, 170, 0.78)'}
                      paintOrder="stroke"
                      stroke="#030304"
                      strokeWidth="2.8"
                      style={{ pointerEvents: 'none', textTransform: 'uppercase' }}
                    >
                      {cluster.country}
                    </text>
                  )}

                  {/* Constellation Nodes orbiting the country center */}
                  {cluster.entities.map((ent) => {
                    const isFocused = focusedEntity === ent.id;
                    const isActiveSubject =
                      activeChoreo &&
                      ((activeChoreo.stage === 'subject_a' && ent.id === activeChoreo.subjectAId) ||
                        (activeChoreo.stage === 'subject_b' && ent.id === activeChoreo.subjectBId) ||
                        (activeChoreo.stage === 'action' &&
                          (ent.id === activeChoreo.subjectAId || ent.id === activeChoreo.subjectBId)));
                    const isAccentNode =
                      isFocused ||
                      isActiveSubject ||
                      (ent.isLatest && !activeChoreo);
                    const showEntityLabel = isFocused || ent.age === 0;

                    return (
                      <g
                        key={`${ent.id}-${ent.isFresh ? latestStepNumber : 'settled'}`}
                        className={ent.isFresh || isActiveSubject ? 'node-glitch-in' : ''}
                        style={{ cursor: 'pointer' }}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onSelectEntity?.(ent.id);
                        }}
                        onMouseEnter={() =>
                          setHoveredItem({
                            title: ent.id,
                            subtitle: `${ent.country}${ent.label ? ` · ${ent.label}` : ''}`,
                          })
                        }
                        onMouseLeave={() => setHoveredItem(null)}
                      >
                        {cluster.isConstellation && (
                          <line
                            x1={cluster.cx}
                            y1={cluster.cy}
                            x2={ent.x}
                            y2={ent.y}
                            stroke={isAccentNode ? accent : 'rgba(236, 234, 228, 0.16)'}
                            strokeWidth="0.65"
                          />
                        )}

                        <circle
                          cx={ent.x}
                          cy={ent.y}
                          r={isFocused || isActiveSubject ? 5.6 : isAccentNode ? 4.6 : 3.4}
                          fill={isAccentNode ? accent : '#eceae4'}
                          stroke="#030304"
                          strokeWidth="1.2"
                          filter={isAccentNode ? `url(#map-glow-${uid})` : undefined}
                        />

                        {showEntityLabel && (
                          <text
                            x={ent.x + (ent.x >= cluster.cx ? 7 : -7)}
                            y={ent.y + 3}
                            textAnchor={ent.x >= cluster.cx ? 'start' : 'end'}
                            fontSize={isActiveSubject ? '9.2' : '8.5'}
                            fontWeight={isActiveSubject ? '600' : '400'}
                            fontFamily="IBM Plex Mono, monospace"
                            fill={isAccentNode ? '#ffffff' : 'rgba(236, 234, 228, 0.84)'}
                            paintOrder="stroke"
                            stroke="#030304"
                            strokeWidth="2.8"
                            style={{ pointerEvents: 'none' }}
                          >
                            {ent.id.length > 22 ? `${ent.id.slice(0, 20)}…` : ent.id}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </g>
        </g>
      </svg>

      {/* Typewriter Spoken Dialogue Subtitles centered at the bottom of the Earth map */}
      {subtitle && subtitle.text && (
        <div className="earth-subtitles" aria-live="polite">
          <p className="earth-subtitles-text">
            {subtitle.text.slice(
              0,
              Math.max(1, Math.ceil(subtitle.text.length * Math.max(0.03, subtitle.progress || 0)))
            )}
            {(subtitle.progress || 0) < 0.99 ? <span className="earth-sub-cursor">▍</span> : null}
          </p>
        </div>
      )}

      {/* Quiet bottom-left geo telemetry */}
      <div className="earth-caption">
        {clusters.length} {clusters.length === 1 ? 'location' : 'locations'} · {nodeLookup.size}{' '}
        entities · {edges.length} connections
        {latestArticle ? ` · Step ${latestStepNumber}` : ''}
      </div>
    </div>
  );
}
