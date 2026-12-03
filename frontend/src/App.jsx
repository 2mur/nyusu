import React, { useEffect, useMemo, useState } from 'react';
import { db } from './firebaseConfig';
import { collection, getDocs, query, where } from 'firebase/firestore';
import GraphVisualizer from './components/GraphVisualizer';
import ChainModal from './components/ChainModal';
import { buildDemoDataset } from './data/demoIntel';
import './App.css';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const ARCHIVE_WINDOW_DAYS = 7;

function getUtcDateStr(offsetDays = 0) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - offsetDays);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}_${mm}_${yyyy}`;
}

function parseDateKey(dateStr = '') {
  const parts = String(dateStr).split('_');
  if (parts.length !== 3) return 0;
  const [dd, mm, yyyy] = parts.map(Number);
  return Date.UTC(yyyy, mm - 1, dd);
}

function formatReadableDate(dateStr = '') {
  const ts = parseDateKey(dateStr);
  if (!ts) return dateStr;
  return new Date(ts).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function isWithinLastSevenDays(dateStr, todayTs) {
  const ts = parseDateKey(dateStr);
  if (!ts) return false;
  const ageDays = Math.round((todayTs - ts) / MS_PER_DAY);
  return ageDays >= 1 && ageDays <= ARCHIVE_WINDOW_DAYS;
}

function sortPriorityFirst(list) {
  return [...list].sort((a, b) => {
    if (a.image_url && !b.image_url) return -1;
    if (!a.image_url && b.image_url) return 1;
    return 0;
  });
}

function resolveDomain(item) {
  return item?.domain === 'finance' ? 'finance' : 'geopolitics';
}

export default function App() {
  const todayStr = useMemo(() => getUtcDateStr(0), []);
  const todayTs = useMemo(() => parseDateKey(todayStr), [todayStr]);
  const tomorrowStr = useMemo(() => getUtcDateStr(-1), []);
  const yesterdayStr = useMemo(() => getUtcDateStr(1), []);
  const demoDataset = useMemo(
    () => buildDemoDataset(todayStr, yesterdayStr),
    [todayStr, yesterdayStr]
  );

  // Geopolitics = Red (Light), Finance = Blue (L)
  const [activeDomain, setActiveDomain] = useState('geopolitics');
  const theme = activeDomain === 'finance' ? 'blue' : 'red';

  const [useDemo, setUseDemo] = useState(false);
  const [selectedEdition, setSelectedEdition] = useState('today');

  const [rawArticles, setRawArticles] = useState([]);
  const [availableDates, setAvailableDates] = useState([]);
  const [cache, setCache] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [fallbackDateUsed, setFallbackDateUsed] = useState(null);

  // Single-Article Reader Index + Visited Progression Tracking
  const [currentIndex, setCurrentIndex] = useState(0);
  const [visitedIds, setVisitedIds] = useState(() => new Set());

  // Site-Wide Chain of Events Modal & Daily Takeshi Obata Centerpiece Lightbox
  const [chainOpen, setChainOpen] = useState(false);
  const [chainSeedArticleId, setChainSeedArticleId] = useState(null);
  const [centerpieceOpen, setCenterpieceOpen] = useState(false);

  // Exact 9-day UTC window keys (tomorrow + today + previous 7 days) for indexed Firestore `in` queries
  const windowDateKeys = useMemo(
    () => Array.from({ length: ARCHIVE_WINDOW_DAYS + 2 }, (_, idx) => getUtcDateStr(idx - 1)),
    []
  );

  useEffect(() => {
    document.body.setAttribute('data-theme', theme);
  }, [theme]);

  // Discover past Firestore editions strictly within the last 7 days via exact indexed `date in [...]`
  useEffect(() => {
    if (useDemo) {
      setAvailableDates([todayStr, yesterdayStr]);
      return;
    }

    let cancelled = false;
    const discover = async () => {
      try {
        const snap = await getDocs(
          query(collection(db, 'daily_news'), where('date', 'in', windowDateKeys))
        );
        if (cancelled) return;
        const dates = Array.from(
          new Set(snap.docs.map((d) => d.data()?.date).filter(Boolean))
        )
          .filter((d) => d === todayStr || d === tomorrowStr || isWithinLastSevenDays(d, todayTs))
          .sort((a, b) => parseDateKey(b) - parseDateKey(a));
        setAvailableDates(dates);
      } catch (err) {
        console.warn('Archive lookup skipped:', err);
      }
    };
    discover();
    return () => {
      cancelled = true;
    };
  }, [useDemo, todayStr, tomorrowStr, yesterdayStr, todayTs, windowDateKeys]);

  // Fetch edition articles (Today or last 7 days Archive)
  useEffect(() => {
    let cancelled = false;

    const loadEdition = async () => {
      setError(null);
      setFallbackDateUsed(null);

      if (useDemo) {
        setLoading(false);
        const key = selectedEdition === 'today' ? todayStr : selectedEdition;
        setRawArticles(sortPriorityFirst(demoDataset[key] || demoDataset[todayStr] || []));
        return;
      }

      const cacheKey = `live:${selectedEdition}`;
      if (cache[cacheKey]) {
        setRawArticles(cache[cacheKey].items);
        setFallbackDateUsed(cache[cacheKey].fallbackDate || null);
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        let q;
        if (selectedEdition === 'today') {
          q = query(collection(db, 'daily_news'), where('date', 'in', [todayStr, tomorrowStr]));
        } else {
          q = query(collection(db, 'daily_news'), where('date', '==', selectedEdition));
        }

        const snap = await getDocs(q);
        if (cancelled) return;

        let loaded = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
        let usedFallback = null;

        if (loaded.length === 0 && selectedEdition === 'today') {
          let fbDate =
            availableDates.find((d) => isWithinLastSevenDays(d, todayTs)) || null;
          if (!fbDate) {
            const probe = await getDocs(
              query(collection(db, 'daily_news'), where('date', 'in', windowDateKeys))
            );
            const recentDates = Array.from(
              new Set(probe.docs.map((d) => d.data()?.date).filter(Boolean))
            )
              .filter((d) => isWithinLastSevenDays(d, todayTs))
              .sort((a, b) => parseDateKey(b) - parseDateKey(a));
            if (recentDates.length > 0) {
              setAvailableDates(recentDates);
              fbDate = recentDates[0];
            }
          }
          if (fbDate) {
            const fbSnap = await getDocs(
              query(collection(db, 'daily_news'), where('date', '==', fbDate))
            );
            if (!cancelled) {
              loaded = fbSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
              usedFallback = fbDate;
            }
          }
        }

        if (cancelled) return;
        const sorted = sortPriorityFirst(loaded);
        setRawArticles(sorted);
        setFallbackDateUsed(usedFallback);
        setCache((prev) => ({ ...prev, [cacheKey]: { items: sorted, fallbackDate: usedFallback } }));
      } catch (err) {
        if (!cancelled) {
          console.error('Firestore Error:', err);
          setError('Unable to load briefings from the archive.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadEdition();
    return () => {
      cancelled = true;
    };
  }, [useDemo, selectedEdition, todayStr, tomorrowStr, todayTs, demoDataset, cache, availableDates, windowDateKeys]);

  const domainArticles = useMemo(
    () => rawArticles.filter((a) => resolveDomain(a) === activeDomain),
    [rawArticles, activeDomain]
  );

  const safeIndex =
    domainArticles.length === 0
      ? 0
      : Math.min(currentIndex, domainArticles.length - 1);
  const activeArticle = domainArticles[safeIndex] || null;

  const effectiveVisited = useMemo(() => {
    const next = new Set(visitedIds);
    if (activeArticle?.id) next.add(activeArticle.id);
    return next;
  }, [visitedIds, activeArticle]);

  const selectArticleAt = (index) => {
    if (index < 0 || index >= domainArticles.length) return;
    const currentId = activeArticle?.id;
    const targetId = domainArticles[index]?.id;
    setVisitedIds((prev) => {
      const next = new Set(prev);
      if (currentId) next.add(currentId);
      if (targetId) next.add(targetId);
      return next;
    });
    setCurrentIndex(index);
  };

  useEffect(() => {
    if (chainOpen) return undefined;
    const onKeyDown = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowRight' && safeIndex < domainArticles.length - 1) {
        e.preventDefault();
        selectArticleAt(safeIndex + 1);
      } else if (e.key === 'ArrowLeft' && safeIndex > 0) {
        e.preventDefault();
        selectArticleAt(safeIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // Archive dropdown strictly capped to last 7 days
  const recentArchiveDates = useMemo(
    () =>
      availableDates
        .filter((d) => isWithinLastSevenDays(d, todayTs))
        .slice(0, ARCHIVE_WINDOW_DAYS),
    [availableDates, todayTs]
  );

  const activeDateStr =
    fallbackDateUsed ||
    (selectedEdition === 'today' ? todayStr : selectedEdition);
  const activeDateLabel = formatReadableDate(activeDateStr);
  const domainLabel = activeDomain === 'finance' ? 'Finance' : 'Geopolitics';

  const openChainModal = (articleId = null) => {
    setChainSeedArticleId(articleId);
    setChainOpen(true);
  };

  const handleDomainSwitch = (nextDomain) => {
    setActiveDomain(nextDomain);
    setCurrentIndex(0);
    setChainOpen(false);
  };

  const handleEditionSwitch = (nextEdition) => {
    setSelectedEdition(nextEdition);
    setCurrentIndex(0);
  };

  const hasImage = Boolean(activeArticle?.image_url);
  const editionCenterpieceUrl = useMemo(
    () => domainArticles.find((a) => a.edition_centerpiece_url)?.edition_centerpiece_url || null,
    [domainArticles]
  );

  return (
    <div className="app-container" data-theme={theme}>
      {/* Always-On Subtle CRT Layer */}
      <div className="crt-vignette" aria-hidden="true" />
      <div className="crt-scanlines" aria-hidden="true" />

      {/* Top Header: Brand + Geopolitics/Finance + CoE + Archive (Last 7 Days) */}
      <header className="app-header">
        <div className="header-inner">
          <div className="header-left">
            <h1 className="brand-title">Nyusu</h1>

            <nav className="domain-nav" aria-label="Sections">
              <button
                type="button"
                className={`domain-tab ${activeDomain === 'geopolitics' ? 'active' : ''}`}
                onClick={() => handleDomainSwitch('geopolitics')}
              >
                Geopolitics
              </button>
              <button
                type="button"
                className={`domain-tab ${activeDomain === 'finance' ? 'active' : ''}`}
                onClick={() => handleDomainSwitch('finance')}
              >
                Finance
              </button>
            </nav>
          </div>

          <div className="header-right">
            {domainArticles.length > 0 && (
              <button
                type="button"
                className="chain-trigger-btn"
                onClick={() => openChainModal(activeArticle?.id || domainArticles[0]?.id || null)}
              >
                Chain of Events
              </button>
            )}

            <select
              className="archive-select header-archive-select"
              aria-label="Archive (Last 7 Days)"
              value={selectedEdition}
              onChange={(e) => handleEditionSwitch(e.target.value)}
            >
              <option value="today">Latest ({formatReadableDate(todayStr)})</option>
              {recentArchiveDates.map((d) => (
                <option key={d} value={d}>
                  {formatReadableDate(d)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </header>

      <main className="main-content single-screen-main">
        {/* Compact Single-Line Briefing Heading: "Geopolitical Briefings of December 3, 2026" */}
        <div className="edition-header compact-edition-header">
          <h2 className="edition-title inline-edition-title">
            {activeDomain === 'finance' ? 'Finance Briefings of ' : 'Geopolitical Briefings of '}
            <span className="edition-date-inline">{activeDateLabel}</span>
          </h2>
          {editionCenterpieceUrl && (
            <button
              type="button"
              className="reader-coe-btn"
              onClick={() => setCenterpieceOpen(true)}
            >
              Daily Illustration
            </button>
          )}
        </div>

        {fallbackDateUsed && !useDemo && (
          <div className="quiet-notice">
            <span>
              Today’s edition is not published yet — showing the latest edition from{' '}
              {formatReadableDate(fallbackDateUsed)}.
            </span>
          </div>
        )}

        {useDemo && (
          <div className="quiet-notice">
            <span>Viewing sample {domainLabel.toLowerCase()} briefings.</span>
            <button
              type="button"
              className="quiet-link-btn"
              onClick={() => {
                setUseDemo(false);
                setCurrentIndex(0);
              }}
            >
              Return to live archive
            </button>
          </div>
        )}

        {error && (
          <div className="quiet-notice">
            <span>{error}</span>
            <button
              type="button"
              className="quiet-link-btn"
              onClick={() => {
                setUseDemo(true);
                setCurrentIndex(0);
              }}
            >
              Preview sample briefings
            </button>
          </div>
        )}

        {loading && (
          <div className="state-panel">
            <h3 className="state-title">Loading Briefings</h3>
            <p className="state-text">Retrieving the latest edition from the archive.</p>
          </div>
        )}

        {/* Full-Screen 3-Column Article Spread (Text | Network | Image) + Bottom Progression Row */}
        {!loading && activeArticle && (
          <section className="reader-shell full-viewport-reader" aria-label="Active Briefing">
            <article className="article-card reader-article">
              <div className="article-header compact-article-header article-header-split">
                <div className="article-title-col">
                  <h2 className="article-title reader-title">{activeArticle.title}</h2>
                  {activeArticle.historical_parallel && (
                    <p className="article-parallel-line">{activeArticle.historical_parallel}</p>
                  )}
                </div>

                <div className="edition-nav-right article-header-controls">
                  <span className="reader-counter">
                    <strong>{safeIndex + 1}</strong> / {domainArticles.length}
                  </span>
                  <button
                    type="button"
                    className="reader-coe-btn"
                    onClick={() => openChainModal(activeArticle.id)}
                  >
                    Inspect in the CoE
                  </button>
                  <div className="reader-nav-controls">
                    <button
                      type="button"
                      className="reader-nav-btn"
                      disabled={safeIndex <= 0}
                      onClick={() => selectArticleAt(safeIndex - 1)}
                    >
                      ← Previous
                    </button>
                    <button
                      type="button"
                      className="reader-nav-btn"
                      disabled={safeIndex >= domainArticles.length - 1}
                      onClick={() => selectArticleAt(safeIndex + 1)}
                    >
                      Next →
                    </button>
                  </div>
                </div>
              </div>

              <div className={`reader-three-col ${hasImage ? 'with-image' : 'no-image'}`}>
                {/* Column 1: Text (Summary, Historical Parallel, Strategic Analysis) */}
                <div className="reader-pane reader-pane-text">
                  <div className="data-block">
                    <h3 className="section-label">Summary</h3>
                    <p className="content-paragraph reader-body-copy">{activeArticle.summary}</p>
                  </div>

                  {activeArticle.matched_quote && (
                    <div className="data-block quote-section">
                      <div className="quote-accent-bar" />
                      <h3 className="section-label">Historical Parallel</h3>
                      <blockquote className="quote-text reader-quote">
                        “{activeArticle.matched_quote}”
                      </blockquote>
                      <p className="quote-source">— {activeArticle.source_material}</p>
                    </div>
                  )}

                  {activeArticle.analysis && (
                    <div className="data-block">
                      <h3 className="section-label">Strategic Analysis</h3>
                      <p className="content-paragraph reader-body-copy">
                        {activeArticle.analysis}
                      </p>
                    </div>
                  )}
                </div>

                {/* Column 2 (Middle): Zoomed-In Regional Entity Network */}
                <div className="reader-pane reader-pane-network">
                  <div className="data-block network-fill-block">
                    <div className="reader-block-head">
                      <h3 className="section-label" style={{ margin: 0 }}>
                        Entity Graph
                      </h3>
                      <button
                        type="button"
                        className="article-chain-btn"
                        onClick={() => openChainModal(activeArticle.id)}
                      >
                        Inspect in the CoE
                      </button>
                    </div>
                    {activeArticle.graph?.nodes?.length > 0 ? (
                      <GraphVisualizer
                        key={activeArticle.id}
                        graph={activeArticle.graph}
                        articleTitle={activeArticle.title}
                        articleSummary={activeArticle.summary}
                        theme={theme}
                      />
                    ) : (
                      <div className="empty-pane-note">No entities extracted for this briefing.</div>
                    )}
                  </div>
                </div>

                {/* Column 3 (Right): Visual Synthesis Image */}
                {hasImage && (
                  <div className="reader-pane reader-pane-image">
                    <div className="data-block image-fill-block">
                      <h3 className="section-label">Visual Synthesis</h3>
                      <div className="visual-frame reader-tall-image">
                        <img
                          src={activeArticle.image_url}
                          alt={activeArticle.title}
                          className="generated-image"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </article>

            {/* Bottom Progression Row: Visited Squares Stay Highlighted */}
            <nav className="progression-strip" aria-label="Briefing Progression">
              <div className="progression-squares">
                {domainArticles.map((art, idx) => {
                  const isCurrent = idx === safeIndex;
                  const isVisited = effectiveVisited.has(art.id);
                  return (
                    <button
                      key={art.id}
                      type="button"
                      className={`prog-square ${isVisited ? 'visited' : ''} ${
                        isCurrent ? 'current' : ''
                      }`}
                      onClick={() => selectArticleAt(idx)}
                      title={`${idx + 1}. ${art.title}`}
                      aria-label={`Briefing ${idx + 1}: ${art.title}`}
                      aria-current={isCurrent ? 'step' : undefined}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>
            </nav>
          </section>
        )}

        {!loading && domainArticles.length === 0 && (
          <div className="state-panel">
            <h3 className="state-title">No {domainLabel} Briefings Yet</h3>
            <p className="state-text">
              {activeDomain === 'finance' && !useDemo
                ? 'Live finance stories will appear here once the updated pipeline runs.'
                : 'No briefings were recorded within the last 7 days.'}
            </p>
            {!useDemo && (
              <button
                type="button"
                className="chain-trigger-btn"
                onClick={() => {
                  setUseDemo(true);
                  setCurrentIndex(0);
                }}
              >
                Preview sample {domainLabel.toLowerCase()} briefings
              </button>
            )}
          </div>
        )}
      </main>

      {chainOpen && domainArticles.length > 0 && (
        <ChainModal
          key={`${activeDomain}-${chainSeedArticleId || 'default'}`}
          articles={domainArticles}
          initialArticleId={chainSeedArticleId}
          theme={theme}
          domainLabel={domainLabel}
          editionDateLabel={activeDateLabel}
          onClose={() => setChainOpen(false)}
        />
      )}

      {centerpieceOpen && editionCenterpieceUrl && (
        <div
          className="world-modal-backdrop"
          onClick={() => setCenterpieceOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Daily Edition Illustration"
        >
          <div className="centerpiece-modal" onClick={(e) => e.stopPropagation()}>
            <div className="chain-drawer-header">
              <div>
                <h2 className="chain-drawer-title">{domainLabel} Daily Illustration</h2>
                <p className="chain-drawer-sub">{activeDateLabel}</p>
              </div>
              <button
                type="button"
                className="chain-close-btn"
                onClick={() => setCenterpieceOpen(false)}
              >
                Close
              </button>
            </div>
            <div className="centerpiece-frame">
              <img
                src={editionCenterpieceUrl}
                alt={`${domainLabel} composite illustration for ${activeDateLabel}`}
                className="centerpiece-image"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
