import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import WorldChainMap from './WorldChainMap';
import { audioNarrator, VOICE_OPTIONS } from '../utils/audioNarrator';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const AUDIO_WINDOW_DAYS = 7;

function parseDateKey(dateStr = '') {
  const parts = String(dateStr).split('_');
  if (parts.length !== 3) return 0;
  const [dd, mm, yyyy] = parts.map(Number);
  return Date.UTC(yyyy, mm - 1, dd);
}

function isWithinSevenDayWindow(dateStr) {
  const ts = parseDateKey(dateStr);
  if (!ts) return false;
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const ageDays = Math.round((todayUtc - ts) / MS_PER_DAY);
  return ageDays >= -1 && ageDays <= AUDIO_WINDOW_DAYS;
}

function isPreUpdateArticle(article) {
  if (!article) return true;
  const hasBeats = Array.isArray(article.narration_beats) && article.narration_beats.length > 0;
  const hasAudio = Boolean(article.narration_audio_url);
  if (hasBeats || hasAudio) return false;
  return !isWithinSevenDayWindow(article.date);
}

/**
 * Build one cohesive, natural narration script so the summary is spoken *along with*
 * the animated graph choreography (Subject A -> Subject B -> Action Edge -> Zoom Out),
 * rather than as a separate afterthought.
 */
function buildUnifiedNarration(article) {
  if (!article) return '';
  const summarySentences = String(article.summary || '')
    .split(/(?<=[.!?])\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .join(' ');
  const title = String(article.title || '').trim();
  if (!summarySentences) return title;
  return `${title}. ${summarySentences}`;
}

function resolveChoreoTargets(article) {
  const beats = article?.narration_beats || [];
  const edges = article?.graph?.edges || [];
  const nodes = article?.graph?.nodes || [];
  const primaryEdge = edges[0] || null;

  const beatA = beats.find((b) => b.type === 'subject_a');
  const beatB = beats.find((b) => b.type === 'subject_b');
  const beatAction = beats.find((b) => b.type === 'action');

  const subjectAId =
    beatA?.entity_id ||
    beatAction?.source ||
    (typeof primaryEdge?.source === 'object' ? primaryEdge.source?.id : primaryEdge?.source) ||
    nodes[0]?.id ||
    '';
  const subjectBId =
    beatB?.entity_id ||
    beatAction?.target ||
    (typeof primaryEdge?.target === 'object' ? primaryEdge.target?.id : primaryEdge?.target) ||
    nodes[1]?.id ||
    '';
  const edgeLabel = beatAction?.edge_label || primaryEdge?.relation || '';

  return { subjectAId, subjectBId, edgeLabel };
}

export default function ChainModal({
  articles,
  initialArticleId,
  theme,
  domainLabel,
  editionDateLabel,
  onClose,
}) {
  const [appendedIds, setAppendedIds] = useState(() => {
    if (initialArticleId) return [initialArticleId];
    return articles.length > 0 ? [articles[0].id] : [];
  });
  const [isPlaying, setIsPlaying] = useState(false);
  const [focusedEntity, setFocusedEntity] = useState(null);
  const [activeChoreo, setActiveChoreo] = useState(null);
  const [subtitle, setSubtitle] = useState(null);

  const [voiceId, setVoiceId] = useState(() =>
    articles.some((a) => Boolean(a.narration_audio_url)) ? 'bella_backend' : 'rosie_kitten'
  );
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [roboticModulator, setRoboticModulator] = useState(false);
  const [narrationStatus, setNarrationStatus] = useState('Ready');
  const [isSpeaking, setIsSpeaking] = useState(false);

  const canvasRef = useRef(null);
  const playRunRef = useRef(0);
  const roboticRef = useRef(roboticModulator);
  const voiceIdRef = useRef(voiceId);
  const voiceEnabledRef = useRef(voiceEnabled);

  useEffect(() => {
    roboticRef.current = roboticModulator;
  }, [roboticModulator]);

  useEffect(() => {
    voiceIdRef.current = voiceId;
  }, [voiceId]);

  useEffect(() => {
    voiceEnabledRef.current = voiceEnabled;
  }, [voiceEnabled]);

  // Stop audio cleanly on unmount or Escape
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        audioNarrator.stop();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      playRunRef.current += 1;
      audioNarrator.stop();
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [onClose]);

  const appendedArticles = useMemo(() => {
    const byId = new Map(articles.map((a) => [a.id, a]));
    return appendedIds.map((id) => byId.get(id)).filter(Boolean);
  }, [articles, appendedIds]);

  const remainingArticles = useMemo(() => {
    const set = new Set(appendedIds);
    return articles.filter((a) => !set.has(a.id));
  }, [articles, appendedIds]);

  const latestArticle = appendedArticles[appendedArticles.length - 1] || null;
  const latestIsPreUpdate = isPreUpdateArticle(latestArticle);
  const latestCanHear =
    !latestIsPreUpdate &&
    (voiceId === 'bella_backend'
      ? Boolean(latestArticle?.narration_audio_url)
      : true);

  // Live Web Audio Oscilloscope — ONLY runs rAF while actively speaking
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx2d = canvas.getContext('2d');
    const { width, height } = canvas;
    const strokeColor = theme === 'blue' ? '#3b82f6' : '#d63638';

    if (!isSpeaking) {
      ctx2d.clearRect(0, 0, width, height);
      ctx2d.lineWidth = 1.2;
      ctx2d.strokeStyle = 'rgba(236, 234, 228, 0.22)';
      ctx2d.beginPath();
      ctx2d.moveTo(0, height / 2);
      ctx2d.lineTo(width, height / 2);
      ctx2d.stroke();
      return undefined;
    }

    let rafId = null;
    const draw = () => {
      ctx2d.clearRect(0, 0, width, height);
      const analyser = audioNarrator.getAnalyser();
      ctx2d.lineWidth = 1.4;
      ctx2d.strokeStyle = strokeColor;
      ctx2d.beginPath();

      if (analyser) {
        const bufLen = analyser.fftSize;
        const data = new Uint8Array(bufLen);
        analyser.getByteTimeDomainData(data);
        const sliceW = width / bufLen;
        let x = 0;
        for (let i = 0; i < bufLen; i += 1) {
          const v = data[i] / 128.0;
          const y = (v * height) / 2;
          if (i === 0) ctx2d.moveTo(x, y);
          else ctx2d.lineTo(x, y);
          x += sliceW;
        }
      } else {
        ctx2d.moveTo(0, height / 2);
        ctx2d.lineTo(width, height / 2);
      }
      ctx2d.stroke();
      rafId = window.requestAnimationFrame(draw);
    };

    draw();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isSpeaking, theme]);

  const stopPlayback = useCallback(() => {
    playRunRef.current += 1;
    audioNarrator.stop();
    setIsPlaying(false);
    setIsSpeaking(false);
    setActiveChoreo(null);
    setSubtitle(null);
    setNarrationStatus('Paused');
  }, []);

  const prefetchArticleAudio = useCallback((nextArticle) => {
    if (!nextArticle || !voiceEnabledRef.current || isPreUpdateArticle(nextArticle)) return;
    if (voiceIdRef.current === 'bella_backend') {
      if (nextArticle.narration_audio_url) {
        audioNarrator.prefetchUrl(nextArticle.narration_audio_url);
      }
    } else {
      audioNarrator.prefetchKittenText(buildUnifiedNarration(nextArticle), 'Rosie');
    }
  }, []);

  /**
   * Narrate one event with its unified summary woven directly into the 3-stage graph choreography:
   *   0.00–0.28: Subject A materializes & zooms in
   *   0.28–0.56: Subject B materializes & camera pans/zooms
   *   0.56–0.88: Action edge draws, highlights in accent color, and types out its label on top of the link
   *   0.88–1.00: Camera zooms smoothly back out & normalizes to bone-white
   * Simultaneously prefetches the NEXT event's audio in the background so transitions are seamless.
   */
  const playSingleArticleChoreo = async (eventArticle, nextArticle, stepNum, runId) => {
    if (isPreUpdateArticle(eventArticle)) {
      setActiveChoreo(null);
      setSubtitle(null);
      setNarrationStatus('◇ Pre-update era · Audio disabled');
      await new Promise((r) => window.setTimeout(r, 2000));
      return { cancelled: runId !== playRunRef.current };
    }

    const activeVoice = voiceIdRef.current;
    const targets = resolveChoreoTargets(eventArticle);
    const fullText = buildUnifiedNarration(eventArticle);

    if (activeVoice === 'bella_backend' && !eventArticle.narration_audio_url) {
      setActiveChoreo(null);
      setSubtitle(null);
      setNarrationStatus('Bella audio pending · Switch to Rosie');
      await new Promise((r) => window.setTimeout(r, 2000));
      return { cancelled: runId !== playRunRef.current };
    }

    let prefetchedNext = false;
    const handleTimeline = ({ ratio, text }) => {
      if (runId !== playRunRef.current) return;

      // Kick off background synthesis/download for the next event as soon as playback starts
      if (!prefetchedNext && ratio >= 0.02 && nextArticle) {
        prefetchedNext = true;
        prefetchArticleAudio(nextArticle);
      }

      setSubtitle({ text, progress: ratio });

      let stage = 'subject_a';
      let typedProgress = 0;
      if (ratio < 0.28) {
        stage = 'subject_a';
      } else if (ratio < 0.56) {
        stage = 'subject_b';
      } else if (ratio < 0.88) {
        stage = 'action';
        typedProgress = Math.max(0.05, Math.min(1, (ratio - 0.56) / 0.26));
      } else {
        stage = 'context';
        typedProgress = 1;
      }

      setActiveChoreo({
        articleId: eventArticle.id,
        stage,
        ...targets,
        typedProgress,
      });
    };

    // Seed camera on Subject A while the clip starts
    setActiveChoreo({
      articleId: eventArticle.id,
      stage: 'subject_a',
      ...targets,
      typedProgress: 0,
    });
    setSubtitle({ text: fullText, progress: 0.02 });
    setIsSpeaking(true);

    const commonOpts = {
      robotic: roboticRef.current,
      onTimeline: handleTimeline,
      onStatus: (msg) => {
        if (runId === playRunRef.current) setNarrationStatus(msg);
      },
    };

    const result =
      activeVoice === 'bella_backend'
        ? await audioNarrator.playPreRenderedUnified(eventArticle.narration_audio_url, fullText, commonOpts)
        : await audioNarrator.playKittenUnified(fullText, {
            ...commonOpts,
            voice: 'Rosie',
          });

    if (runId === playRunRef.current) {
      setIsSpeaking(false);
      setActiveChoreo({
        articleId: eventArticle.id,
        stage: 'context',
        ...targets,
        typedProgress: 1,
      });
      if (!result?.cancelled && !result?.error) {
        setNarrationStatus(`Step ${stepNum} complete`);
      }
    }
    return result;
  };

  /**
   * Narration-locked progressive chain playback starting from a specific chain state.
   */
  const startSyncedChainFrom = async (seedIds) => {
    const runId = ++playRunRef.current;
    setIsPlaying(true);
    setFocusedEntity(null);

    const byId = new Map(articles.map((a) => [a.id, a]));
    const currentChain = seedIds.map((id) => byId.get(id)).filter(Boolean);
    const seedSet = new Set(seedIds);
    const rest = articles.filter((a) => !seedSet.has(a.id));
    const fullQueue = [...currentChain, ...rest];
    const startIdx = Math.max(0, currentChain.length - 1);

    for (let idx = startIdx; idx < fullQueue.length; idx += 1) {
      if (runId !== playRunRef.current) return;

      const eventArticle = fullQueue[idx];
      const nextArticle = fullQueue[idx + 1] || null;
      const stepNum = idx + 1;

      setAppendedIds((prev) =>
        prev.includes(eventArticle.id) ? prev : [...prev, eventArticle.id]
      );

      if (voiceEnabledRef.current) {
        const res = await playSingleArticleChoreo(eventArticle, nextArticle, stepNum, runId);
        if (runId !== playRunRef.current || res?.cancelled) return;
      } else {
        setActiveChoreo(null);
        setSubtitle({ text: buildUnifiedNarration(eventArticle), progress: 1 });
        setNarrationStatus(`Muted · Step ${stepNum}`);
        await new Promise((r) => window.setTimeout(r, 2200));
        if (runId !== playRunRef.current) return;
      }

      if (idx < fullQueue.length - 1) {
        await new Promise((r) => window.setTimeout(r, 450));
      }
    }

    if (runId === playRunRef.current) {
      setIsPlaying(false);
      setIsSpeaking(false);
      setSubtitle(null);
      setNarrationStatus('Chain complete');
    }
  };

  const handleTogglePlay = () => {
    if (isPlaying) {
      stopPlayback();
    } else {
      audioNarrator.unlockAudio();
      startSyncedChainFrom(appendedIds);
    }
  };

  const handleNarrateCurrentOnly = async () => {
    if (!latestArticle || !latestCanHear) return;
    audioNarrator.unlockAudio();
    stopPlayback();
    const runId = ++playRunRef.current;
    const nextArticle = remainingArticles[0] || null;
    await playSingleArticleChoreo(latestArticle, nextArticle, appendedArticles.length, runId);
    if (runId === playRunRef.current) {
      setIsSpeaking(false);
    }
  };

  // Smoothly advance to Next Event — if Play Chain is active, seamlessly continue narration from the new event!
  const handleNextEvent = () => {
    if (remainingArticles.length === 0) return;
    const wasPlaying = isPlaying;
    const nextIds = [...appendedIds, remainingArticles[0].id];
    playRunRef.current += 1;
    audioNarrator.stop();
    setFocusedEntity(null);
    setAppendedIds(nextIds);

    if (wasPlaying) {
      audioNarrator.unlockAudio();
      startSyncedChainFrom(nextIds);
    } else {
      setIsSpeaking(false);
      setActiveChoreo(null);
      setSubtitle(null);
      setNarrationStatus(`Event ${nextIds.length} ready`);
    }
  };

  const handlePrevEvent = () => {
    if (appendedIds.length <= 1) return;
    const wasPlaying = isPlaying;
    const prevIds = appendedIds.slice(0, -1);
    playRunRef.current += 1;
    audioNarrator.stop();
    setFocusedEntity(null);
    setAppendedIds(prevIds);

    if (wasPlaying) {
      audioNarrator.unlockAudio();
      startSyncedChainFrom(prevIds);
    } else {
      setIsSpeaking(false);
      setActiveChoreo(null);
      setSubtitle(null);
      setNarrationStatus(`Event ${prevIds.length} ready`);
    }
  };

  const handleReset = () => {
    stopPlayback();
    setFocusedEntity(null);
    const firstId = initialArticleId || articles[0]?.id;
    setAppendedIds(firstId ? [firstId] : []);
    setNarrationStatus('Reset to Step 1');
  };

  const selectArticleInSequence = (articleId) => {
    const wasPlaying = isPlaying;
    const idxInAll = articles.findIndex((a) => a.id === articleId);
    if (idxInAll === -1) return;
    // Map cleanly up through the clicked event so progression stays intuitive
    const nextIds = articles.slice(0, idxInAll + 1).map((a) => a.id);

    playRunRef.current += 1;
    audioNarrator.stop();
    setFocusedEntity(null);
    setAppendedIds(nextIds);

    if (wasPlaying) {
      audioNarrator.unlockAudio();
      startSyncedChainFrom(nextIds);
    } else {
      setIsSpeaking(false);
      setActiveChoreo(null);
      setSubtitle(null);
      setNarrationStatus(`Event ${nextIds.length} selected`);
    }
  };

  return (
    <div
      className="world-modal-backdrop"
      onClick={() => {
        stopPlayback();
        onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Global Chain of Events"
    >
      <div className="world-modal" onClick={(e) => e.stopPropagation()}>
        {/* Top Modal Header */}
        <div className="chain-drawer-header">
          <div>
            <h2 className="chain-drawer-title">Chain of Events</h2>
            <p className="chain-drawer-sub">
              {domainLabel} · {editionDateLabel} · Step {appendedArticles.length} of {articles.length}
            </p>
          </div>

          {/* Hybrid Bella / Rosie Narrator + Zero-Slowdown L Voice Strip */}
          <div className="narrator-strip">
            <canvas
              ref={canvasRef}
              width={130}
              height={26}
              className="voice-oscilloscope"
              aria-hidden="true"
            />
            <span className="narrator-status">{narrationStatus}</span>

            <select
              className="archive-select"
              aria-label="Narrator Voice"
              value={voiceId}
              onChange={(e) => setVoiceId(e.target.value)}
            >
              {VOICE_OPTIONS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              className={`chain-btn ${roboticModulator ? 'primary' : ''}`}
              onClick={() => setRoboticModulator((prev) => !prev)}
              title="Toggle Death Note L laptop voice-changer (same playback speed)"
            >
              L Voice: {roboticModulator ? 'On' : 'Off'}
            </button>

            <button
              type="button"
              className={`chain-btn ${!voiceEnabled ? 'primary' : ''}`}
              onClick={() => {
                if (voiceEnabled) audioNarrator.stop();
                setVoiceEnabled((prev) => !prev);
              }}
            >
              {voiceEnabled ? 'Mute' : 'Unmute'}
            </button>

            <button
              type="button"
              className="chain-close-btn"
              onClick={() => {
                stopPlayback();
                onClose();
              }}
            >
              Close
            </button>
          </div>
        </div>

        {/* Progressive Playback Controls */}
        <div className="chain-toolbar">
          <div className="chain-actions">
            <button
              type="button"
              className="chain-btn primary"
              onClick={handleTogglePlay}
            >
              {isPlaying ? 'Pause Chain' : 'Play Chain'}
            </button>
            <button
              type="button"
              className="chain-btn"
              onClick={handleNarrateCurrentOnly}
              disabled={!latestArticle || !voiceEnabled || !latestCanHear}
              title={
                latestIsPreUpdate
                  ? 'Pre-update era article — narration disabled'
                  : !latestCanHear
                    ? 'Bella audio pending — switch to Rosie'
                    : 'Narrate active event with choreographed map zoom'
              }
            >
              {latestIsPreUpdate ? '◇ Pre-update' : 'Narrate Step'}
            </button>
            <button
              type="button"
              className="chain-btn"
              onClick={handlePrevEvent}
              disabled={appendedIds.length <= 1}
            >
              ← Prev Event
            </button>
            <button
              type="button"
              className="chain-btn"
              onClick={handleNextEvent}
              disabled={remainingArticles.length === 0}
            >
              Next Event →
            </button>
            <button
              type="button"
              className="chain-btn"
              onClick={handleReset}
              disabled={appendedIds.length <= 1 && !isPlaying}
            >
              Reset
            </button>
          </div>

          <span className="chain-counter">
            <strong>{appendedArticles.length}</strong> of {articles.length} events mapped
          </span>
        </div>

        {/* Site-Wide Split: Choreographed Earth SVG Map + Compact Event Sequence Rail */}
        <div className="world-modal-body">
          <div className="world-map-column">
            <WorldChainMap
              appendedArticles={appendedArticles}
              latestArticle={latestArticle}
              activeChoreo={activeChoreo}
              subtitle={subtitle}
              theme={theme}
              focusedEntity={focusedEntity}
              onSelectEntity={(id) =>
                setFocusedEntity((prev) => (prev === id ? null : id))
              }
            />
          </div>

          <aside className="world-side-rail">
            {focusedEntity && (
              <div className="chain-active-note">
                <div className="chain-active-top">
                  <p className="chain-active-label">Selected Entity</p>
                  <button
                    type="button"
                    className="quiet-link-btn"
                    onClick={() => setFocusedEntity(null)}
                  >
                    Clear
                  </button>
                </div>
                <h3 className="chain-active-headline">{focusedEntity}</h3>
                <p className="chain-active-summary">
                  Appears in{' '}
                  {
                    appendedArticles.filter((a) =>
                      (a.graph?.nodes || []).some((n) => n.id === focusedEntity)
                    ).length
                  }{' '}
                  event(s) on the map.
                </p>
              </div>
            )}

            <div className="world-sequence-wrap">
              <div className="chain-events-heading">
                <span>Event Sequence</span>
                {latestIsPreUpdate && (
                  <span className="pre-update-badge" title="Pre-update era — narration disabled">
                    ◇ Pre-update era
                  </span>
                )}
              </div>

              <div className="chain-event-list compact">
                {articles.map((art, idx) => {
                  const pos = appendedIds.indexOf(art.id);
                  const isAppended = pos !== -1;
                  const isLatest = pos === appendedIds.length - 1;
                  const preUpdate = isPreUpdateArticle(art);

                  return (
                    <button
                      key={art.id}
                      type="button"
                      className={`chain-event-row compact ${isAppended ? 'appended' : ''} ${
                        isLatest ? 'latest' : ''
                      }`}
                      onClick={() => selectArticleInSequence(art.id)}
                      title={preUpdate ? 'Pre-update era article (audio disabled)' : art.title}
                    >
                      <span className="chain-event-num">
                        {String(idx + 1).padStart(2, '0')}.
                      </span>
                      <span className="chain-event-title compact">
                        {art.title}
                        {preUpdate ? ' ◇' : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
